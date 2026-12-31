import type { TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import type { BlockKind, NormalizedBBox, ParagraphBlock } from "../types";

interface RawWord {
  str: string;
  x: number; // normalized [0..1]
  y: number; // normalized [0..1] top-left
  w: number;
  h: number;
  fontSize: number;
  fontName: string;
  isMathFont: boolean;
  isBold: boolean;
}

interface VisualLine {
  words: RawWord[];
  text: string;
  xMin: number;
  xMax: number;
  yTop: number;
  yBottom: number;
  avgFontSize: number;
  mathRatio: number;
  boldRatio: number;
  column: 0 | 1 | 2;
}

const MATH_FONT_REGEX = /(cmmi|cmsy|cmex|msbm|msam|eufm|math|symbol|stix|cambria.*math)/i;
const BOLD_FONT_REGEX =
  /(bold|bx\d|demi|semi|medium|heavy|black|heiti|simhei|msyhbd|pingfang.*semi|noto.*bold)/i;
const CAPTION_REGEX = /^(Fig(?:ure)?\.?|Table|Tab\.?|Algorithm|Listing|图|表|算法)\s*\d+/i;
const NUMBERED_HEADING_REGEX =
  /^(?:(?:\d+(?:\.\d+)*\.?|[IVX]+\.)\s+(?:[A-Z][a-zA-Z]{2,}|[\u4e00-\u9fff]{2,})|第[一二三四五六七八九十\d]+[章节])/;
const STANDALONE_SECTION_REGEX =
  /^(?:Abstract|Introduction|Related\s+Work|Background|Method(?:ology|s)?|Experiments?|Evaluation|Results?|Discussion|Limitations?|Conclusion(?:s)?|References|Appendix|Acknowledgments?|摘要|引言|绪论|相关工作|方法|实验|结论|参考文献)\s*[:：.]?$/i;

function isHeadingText(text: string): boolean {
  const t = text.trim();
  if (t.length === 0 || t.length >= 95) return false;
  // Reject IEEE-style run-in prose like "Abstract—The task of ..." or "Index Terms—..."
  if (/^[A-Za-z\s]{3,20}[—–-]{1,2}\s*[A-Za-z]/.test(t) && t.length > 26) {
    return false;
  }
  return STANDALONE_SECTION_REGEX.test(t) || NUMBERED_HEADING_REGEX.test(t);
}
const LIST_ITEM_REGEX = /^(?:[•●▪◦‣–—-]\s+|\(\d+\)\s+|\d+\)\s+|[a-z]\)\s+|\[\d+\]\s+)/;
const SENTENCE_END_REGEX = /[.!?。！？:"”)\]]$/;
const STRAY_CHART_LABEL_REGEX = /^(?:[+-]?\d+(?:\.\d+)?%?|[-–—]|[a-zA-Z]|\([a-z0-9]\))$/;

function isTextItem(item: unknown): item is TextItem {
  return (
    typeof item === "object" &&
    item !== null &&
    "str" in item &&
    "transform" in item
  );
}

/**
 * Academic PDF Geometric Layout Parser:
 * 1. Filters running headers, footers, page numbers, and rotated arXiv margin stamps.
 * 2. Groups scattered PDF glyphs/spans into clean visual lines using accurate baseline metrics.
 * 3. Detects single-column vs two-column layouts via center-gutter occupancy analysis (XY-cut).
 * 4. Merges lines into tight, accurate paragraphs using adaptive line-gap thresholds,
 *    column right-edge short-line detection, list markers, and bold heading transitions.
 * 5. Tags headings, captions, tables, and math-heavy display regions with tight normalized BBoxes.
 */
export function parsePageLayout(
  textContent: TextContent,
  pageWidth: number,
  pageHeight: number,
  pageNumber: number
): ParagraphBlock[] {
  if (!pageWidth || !pageHeight) return [];

  const words: RawWord[] = [];

  for (const raw of textContent.items) {
    if (!isTextItem(raw)) continue;
    const str = raw.str;
    if (!str || !str.trim()) continue;

    // transform = [scaleX, skewY, skewX, scaleY, tx, ty]
    const [a, b, , d, tx, ty] = raw.transform;

    // Filter vertical / rotated margin stamps (e.g., arXiv:2401.xxxxx)
    if (Math.abs(b) > Math.abs(a) * 0.5 && Math.abs(b) > 1) {
      continue;
    }

    const fontSize = Math.max(Math.hypot(a, b), Math.abs(d), raw.height || 8);
    const x = tx / pageWidth;
    const w = Math.max(raw.width / pageWidth, 0.002);

    // Accurate PDF baseline -> top-left bbox conversion (ascent ~0.88, descent ~0.24)
    const ascent = fontSize * 0.88;
    const descent = fontSize * 0.24;
    const h = (ascent + descent) / pageHeight;
    const y = 1 - (ty + ascent) / pageHeight;

    // Filter running headers & footers (top 4.2% and bottom 4.5%)
    if (y < 0.042 || y + h > 0.955) {
      continue;
    }

    // Filter isolated page numbers near top/bottom margins
    if ((y < 0.08 || y > 0.91) && /^\d{1,4}$/.test(str.trim())) {
      continue;
    }

    const fontName = raw.fontName || "";
    const isMathFont =
      MATH_FONT_REGEX.test(fontName) || /[∑∫∏√∞≈≠≤≥∈∉∀∃∂∇λμσθαβγδε]/.test(str);
    const isBold = BOLD_FONT_REGEX.test(fontName);

    words.push({
      str,
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
      w: Math.min(1 - Math.max(0, x), w),
      h: Math.max(0.005, h),
      fontSize,
      fontName,
      isMathFont,
      isBold,
    });
  }

  if (words.length === 0) return [];

  // Step 1: Detect two-column layout and exact center gutter X dynamically (handles off-center arXiv margins)
  const gutterX = detectTwoColumnGutter(words);
  const isTwoColumn = gutterX !== null;
  const lines = groupWordsIntoLines(words, isTwoColumn, gutterX ?? 0.5);

  if (lines.length === 0) return [];

  // Estimate body font size (median of line font sizes)
  const sortedSizes = lines.map((l) => l.avgFontSize).sort((a, b) => a - b);
  const bodyFontSize = sortedSizes[Math.floor(sortedSizes.length * 0.5)] || 10;

  // Step 2: Order lines in true academic reading order
  const orderedLines = sortLinesInReadingOrder(lines, isTwoColumn);

  // Step 3: Merge consecutive lines into stable ParagraphBlocks with uniform line-spacing threshold
  const blocks: ParagraphBlock[] = [];
  let currentLines: VisualLine[] = [];

  const flushParagraph = () => {
    if (currentLines.length === 0) return;
    const block = buildParagraphBlock(currentLines, pageNumber, blocks.length, bodyFontSize);
    if (block && block.text.trim().length > 0) {
      blocks.push(block);
    }
    currentLines = [];
  };

  for (const line of orderedLines) {
    if (currentLines.length === 0) {
      currentLines.push(line);
      continue;
    }

    const prev = currentLines[currentLines.length - 1];
    const shouldBreak = shouldStartNewParagraph(prev, line, bodyFontSize);

    if (shouldBreak) {
      flushParagraph();
    }
    currentLines.push(line);
  }
  flushParagraph();

  // Step 4: Remove interior diagram labels (above Fig. captions) and table cells (below Table captions)
  const cleaned = filterFigureAndTableInteriorBlocks(blocks, bodyFontSize, isTwoColumn);

  // Re-index cleanly after filtering
  return cleaned.map((b, idx) => ({
    ...b,
    id: `p-${pageNumber}-${idx}`,
    index: idx,
  }));
}

/**
 * Strips text fragments embedded inside figures (directly above Fig./Figure/图 captions)
 * and inside tables (directly below Table/Tab./表 captions), while preserving real body prose.
 */
function filterFigureAndTableInteriorBlocks(
  blocks: ParagraphBlock[],
  bodyFontSize: number,
  isTwoColumn: boolean
): ParagraphBlock[] {
  const toDrop = new Set<number>();
  const colExpectedWidth = isTwoColumn ? 0.41 : 0.78;

  const isInteriorLabelLike = (b: ParagraphBlock): boolean => {
    if (b.kind === "table") return true;
    if (b.kind === "caption") return false;
    if (b.kind === "heading" && isHeadingText(b.text)) return false;

    const isSmallFont = b.avgFontSize < bodyFontSize * 0.94;
    const isNarrow = b.bbox.w < colExpectedWidth * 0.76;
    const isShortNonProse = b.text.length < 75 && !SENTENCE_END_REGEX.test(b.text);
    const isRealBodyProse =
      b.kind === "paragraph" &&
      b.bbox.w >= colExpectedWidth * 0.78 &&
      b.avgFontSize >= bodyFontSize * 0.94 &&
      b.text.length >= 90;

    if (isRealBodyProse) return false;
    return isSmallFont || isNarrow || isShortNonProse;
  };

  const sameColumnOrSpan = (a: ParagraphBlock, b: ParagraphBlock): boolean =>
    a.column === b.column || a.column === 0 || b.column === 0;

  for (let i = 0; i < blocks.length; i++) {
    const cap = blocks[i];
    if (cap.kind !== "caption") continue;

    const isFigCaption = /^(?:Fig(?:ure)?\.?|图)\s*\d+/i.test(cap.text);
    const isTableCaption = /^(?:Table|Tab\.?|表)\s*\d+/i.test(cap.text);

    // Figure interior text sits ABOVE a Fig. caption
    if (isFigCaption) {
      for (let j = i - 1; j >= 0; j--) {
        const cand = blocks[j];
        if (!sameColumnOrSpan(cap, cand)) continue;
        if (cap.bbox.y - (cand.bbox.y + cand.bbox.h) > 0.55) break;
        if (isInteriorLabelLike(cand)) {
          toDrop.add(j);
        } else {
          // Hit normal body prose or section heading -> stop upward scan
          break;
        }
      }
    }

    // Table interior text sits BELOW a Table caption
    if (isTableCaption) {
      for (let j = i + 1; j < blocks.length; j++) {
        const cand = blocks[j];
        if (!sameColumnOrSpan(cap, cand)) continue;
        if (cand.bbox.y - (cap.bbox.y + cap.bbox.h) > 0.55) break;
        if (isInteriorLabelLike(cand)) {
          toDrop.add(j);
        } else {
          // Hit normal body prose or section heading -> stop downward scan
          break;
        }
      }
    }
  }

  return blocks.filter((_, idx) => !toDrop.has(idx));
}

/**
 * Dynamically searches [0.44, 0.56] for the cleanest vertical gutter with minimal word crossings.
 * Returns the gutter X coordinate if the page is two-column, or null if single-column.
 */
function detectTwoColumnGutter(words: RawWord[]): number | null {
  if (words.length < 25) return null;

  let bestGutter = 0.5;
  let bestCross = Infinity;
  let bestLeft = 0;
  let bestRight = 0;

  for (let gx = 0.45; gx <= 0.55; gx += 0.005) {
    let left = 0;
    let right = 0;
    let cross = 0;

    for (const w of words) {
      const xEnd = w.x + w.w;
      if (w.x < gx - 0.006 && xEnd > gx + 0.006) {
        cross++;
      } else if (w.x + w.w * 0.5 < gx) {
        left++;
      } else {
        right++;
      }
    }

    if (cross < bestCross || (cross === bestCross && Math.abs(gx - 0.5) < Math.abs(bestGutter - 0.5))) {
      bestCross = cross;
      bestGutter = gx;
      bestLeft = left;
      bestRight = right;
    }
  }

  const total = bestLeft + bestRight + bestCross;
  if (total < 25) return null;

  const hasBalancedSides = bestLeft > total * 0.22 && bestRight > total * 0.22;
  const lowCrossing = bestCross < total * 0.08;
  return hasBalancedSides && lowCrossing ? bestGutter : null;
}

function groupWordsIntoLines(
  words: RawWord[],
  isTwoColumn: boolean,
  gutterX: number
): VisualLine[] {
  // Estimate typical body font size upfront so we can identify sub/superscript glyphs accurately
  const sortedFontSizes = words.map((w) => w.fontSize).sort((a, b) => a - b);
  const medianFont = sortedFontSizes[Math.floor(sortedFontSizes.length * 0.5)] || 10;

  // Group main-body words first, then attach smaller subscript/superscript words to their closest line
  const mainWords: RawWord[] = [];
  const scriptWords: RawWord[] = [];

  for (const w of words) {
    if (w.fontSize < medianFont * 0.82 && w.str.trim().length <= 12) {
      scriptWords.push(w);
    } else {
      mainWords.push(w);
    }
  }

  const sortedMain = [...mainWords].sort((a, b) => a.y - b.y || a.x - b.x);
  const rawLines: RawWord[][] = [];

  for (const word of sortedMain) {
    const wordMidY = word.y + word.h * 0.5;
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = rawLines.length - 1; i >= Math.max(0, rawLines.length - 8); i--) {
      const candidate = rawLines[i];
      const ref = candidate[0];
      const refMidY = ref.y + ref.h * 0.5;
      const dist = Math.abs(wordMidY - refMidY);
      const yTol = Math.max(ref.h, word.h) * 0.52;
      if (dist <= yTol && dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      rawLines[bestIdx].push(word);
    } else {
      rawLines.push([word]);
    }
  }

  // Attach inline subscript & superscript spans to their nearest parent line (same column side)
  const orphanScripts: RawWord[] = [];
  for (const sw of scriptWords) {
    const swMidY = sw.y + sw.h * 0.5;
    const swSide = !isTwoColumn ? 0 : sw.x + sw.w * 0.5 < gutterX ? 1 : 2;
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      const ref = line[0];
      // Check column compatibility if two-column
      if (isTwoColumn) {
        const hasSameSide = line.some((lw) => {
          const lSide = lw.x + lw.w * 0.5 < gutterX ? 1 : 2;
          return lSide === swSide;
        });
        if (!hasSameSide) continue;
      }
      const lineTop = Math.min(...line.map((lw) => lw.y));
      const lineBottom = Math.max(...line.map((lw) => lw.y + lw.h));
      const lineH = Math.max(lineBottom - lineTop, ref.h);
      const lineMidY = (lineTop + lineBottom) * 0.5;
      const dist = Math.abs(swMidY - lineMidY);

      // Subscripts sit slightly below lineBottom; superscripts sit slightly above lineTop
      if (
        swMidY >= lineTop - lineH * 0.45 &&
        swMidY <= lineBottom + lineH * 0.55 &&
        dist < bestDist
      ) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      rawLines[bestIdx].push(sw);
    } else {
      orphanScripts.push(sw);
    }
  }

  // Group any remaining standalone small-font lines (e.g., footnotes or captions)
  if (orphanScripts.length > 0) {
    orphanScripts.sort((a, b) => a.y - b.y || a.x - b.x);
    const extraLines: RawWord[][] = [];
    for (const word of orphanScripts) {
      let placed = false;
      for (let i = extraLines.length - 1; i >= Math.max(0, extraLines.length - 6); i--) {
        const ref = extraLines[i][0];
        const yTol = Math.max(ref.h, word.h) * 0.55;
        if (Math.abs(word.y - ref.y) <= yTol) {
          extraLines[i].push(word);
          placed = true;
          break;
        }
      }
      if (!placed) extraLines.push([word]);
    }
    rawLines.push(...extraLines);
  }

  const result: VisualLine[] = [];

  for (const lineWords of rawLines) {
    lineWords.sort((a, b) => a.x - b.x);

    if (!isTwoColumn) {
      result.push(finalizeLine(lineWords, 0));
      continue;
    }

    const leftSide: RawWord[] = [];
    const rightSide: RawWord[] = [];
    let spansGutter = false;

    for (const w of lineWords) {
      const xEnd = w.x + w.w;
      if (w.x < gutterX - 0.012 && xEnd > gutterX + 0.012) {
        spansGutter = true;
        break;
      }
      if (w.x + w.w * 0.5 < gutterX) {
        leftSide.push(w);
      } else {
        rightSide.push(w);
      }
    }

    if (spansGutter) {
      result.push(finalizeLine(lineWords, 0));
      continue;
    }

    if (leftSide.length > 0 && rightSide.length > 0) {
      const leftEnd = Math.max(...leftSide.map((w) => w.x + w.w));
      const rightStart = Math.min(...rightSide.map((w) => w.x));
      if (rightStart - leftEnd < 0.01) {
        result.push(finalizeLine(lineWords, 0));
      } else {
        result.push(finalizeLine(leftSide, 1));
        result.push(finalizeLine(rightSide, 2));
      }
    } else if (leftSide.length > 0) {
      const lineWidth = Math.max(...leftSide.map((w) => w.x + w.w)) - leftSide[0].x;
      const col = lineWidth > 0.52 ? 0 : 1;
      result.push(finalizeLine(leftSide, col));
    } else if (rightSide.length > 0) {
      result.push(finalizeLine(rightSide, 2));
    }
  }

  return result;
}

function finalizeLine(words: RawWord[], column: 0 | 1 | 2): VisualLine {
  let text = "";
  let mathChars = 0;
  let boldChars = 0;
  let totalChars = 0;
  let fontSizeSum = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (i > 0) {
      const prev = words[i - 1];
      const gap = w.x - (prev.x + prev.w);
      const spaceThreshold = Math.max(0.0025, prev.h * 0.13);
      if (gap > spaceThreshold && !text.endsWith(" ") && !w.str.startsWith(" ")) {
        text += " ";
      }
    }
    text += w.str;
    const len = w.str.trim().length || 1;
    totalChars += len;
    if (w.isMathFont) mathChars += len;
    if (w.isBold) boldChars += len;
    fontSizeSum += w.fontSize;
  }

  const xMin = Math.min(...words.map((w) => w.x));
  const xMax = Math.max(...words.map((w) => w.x + w.w));
  const yTop = Math.min(...words.map((w) => w.y));
  const yBottom = Math.max(...words.map((w) => w.y + w.h));

  return {
    words,
    text: text.replace(/\s+/g, " ").trim(),
    xMin,
    xMax,
    yTop,
    yBottom,
    avgFontSize: fontSizeSum / words.length,
    mathRatio: totalChars > 0 ? mathChars / totalChars : 0,
    boldRatio: totalChars > 0 ? boldChars / totalChars : 0,
    column,
  };
}

function sortLinesInReadingOrder(lines: VisualLine[], isTwoColumn: boolean): VisualLine[] {
  if (!isTwoColumn) {
    return [...lines].sort((a, b) => a.yTop - b.yTop);
  }

  const colLines = lines.filter((l) => l.column === 1 || l.column === 2);
  const firstColY = colLines.length > 0 ? Math.min(...colLines.map((l) => l.yTop)) : 1;

  const topFull = lines
    .filter((l) => l.column === 0 && l.yTop <= firstColY + 0.01)
    .sort((a, b) => a.yTop - b.yTop);
  const leftCol = lines.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop);
  const rightCol = lines.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop);
  const bottomFull = lines
    .filter((l) => l.column === 0 && l.yTop > firstColY + 0.01)
    .sort((a, b) => a.yTop - b.yTop);

  return [...topFull, ...leftCol, ...rightCol, ...bottomFull];
}

function shouldStartNewParagraph(
  prev: VisualLine,
  curr: VisualLine,
  bodyFontSize: number
): boolean {
  // Different column always breaks paragraph
  if (prev.column !== curr.column) return true;

  // Non-overlapping horizontal regions (e.g. side-by-side labels)
  if (curr.xMax < prev.xMin - 0.015 || curr.xMin > prev.xMax + 0.015) {
    return true;
  }

  const lineHeight = Math.max(prev.yBottom - prev.yTop, 0.01);
  const verticalGap = curr.yTop - prev.yBottom;

  // Uniform, stable paragraph gap threshold
  if (verticalGap > lineHeight * 0.62) return true;

  // Backwards jump (e.g. crossing from figure back to text)
  if (verticalGap < -lineHeight * 0.35) return true;

  // Clear font size jump (heading <-> body)
  const prevIsLarge = prev.avgFontSize > bodyFontSize * 1.15;
  const currIsLarge = curr.avgFontSize > bodyFontSize * 1.15;
  if (prevIsLarge !== currIsLarge) return true;

  // Explicit section heading, figure/table caption, or list item start
  if (isHeadingText(curr.text)) return true;
  if (CAPTION_REGEX.test(curr.text)) return true;
  if (LIST_ITEM_REGEX.test(curr.text)) return true;

  // Previous line was a short heading
  if (isHeadingText(prev.text) && !/[.,;]$/.test(prev.text)) {
    return true;
  }

  // First-line paragraph indentation detection (with previous line ending in sentence punctuation)
  const indent = curr.xMin - prev.xMin;
  if (indent > 0.012 && SENTENCE_END_REGEX.test(prev.text)) {
    return true;
  }

  // Math display equation transition
  const prevIsMath = prev.mathRatio > 0.45 && prev.text.length < 80;
  const currIsMath = curr.mathRatio > 0.45 && curr.text.length < 80;
  if (prevIsMath !== currIsMath) return true;

  return false;
}

function isTableLikeLines(lines: VisualLine[], merged: string): boolean {
  if (CAPTION_REGEX.test(merged)) return false;

  // Check if lines have repeated wide internal column gaps (typical of multi-column tables)
  let tabularGapLines = 0;
  for (const line of lines) {
    let wideGaps = 0;
    for (let i = 1; i < line.words.length; i++) {
      const prev = line.words[i - 1];
      const curr = line.words[i];
      const gap = curr.x - (prev.x + prev.w);
      if (gap > Math.max(0.025, prev.h * 1.8)) {
        wideGaps++;
      }
    }
    if (wideGaps >= 2) tabularGapLines++;
  }
  if (lines.length >= 2 && tabularGapLines / lines.length >= 0.45) {
    return true;
  }

  // Check high density of numeric/metric tokens (e.g., "82.4 ±0.3 91.2% 1.05")
  const tokens = merged.split(/\s+/).filter(Boolean);
  if (tokens.length >= 4) {
    let metricTokens = 0;
    for (const tok of tokens) {
      if (/^[+-]?\d+(?:[.,:/]\d+)*%?$|^±\d|^[-–—✓✗×†‡*]+$/.test(tok)) {
        metricTokens++;
      }
    }
    if (metricTokens / tokens.length >= 0.36) {
      return true;
    }
  }

  return false;
}

function buildParagraphBlock(
  lines: VisualLine[],
  pageNumber: number,
  index: number,
  bodyFontSize: number
): ParagraphBlock | null {
  // Join lines & fix end-of-line hyphenation (e.g., "trans-\nformer" -> "transformer")
  let merged = "";
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].text;
    if (i === 0) {
      merged = t;
    } else if (merged.endsWith("-") && /^[a-z]/.test(t)) {
      merged = merged.slice(0, -1) + t;
    } else {
      merged += " " + t;
    }
  }

  const trimmed = merged.trim();
  if (!trimmed) return null;

  // Skip tiny isolated chart axis ticks / single-char plot labels so figures stay clean
  if (lines.length === 1 && STRAY_CHART_LABEL_REGEX.test(trimmed)) {
    return null;
  }

  const xMin = Math.min(...lines.map((l) => l.xMin));
  const xMax = Math.max(...lines.map((l) => l.xMax));
  const yTop = Math.min(...lines.map((l) => l.yTop));
  const yBottom = Math.max(...lines.map((l) => l.yBottom));
  const avgFontSize = lines.reduce((s, l) => s + l.avgFontSize, 0) / lines.length;
  const avgMathRatio = lines.reduce((s, l) => s + l.mathRatio, 0) / lines.length;
  const avgBoldRatio = lines.reduce((s, l) => s + l.boldRatio, 0) / lines.length;

  // Skip small-font short diagram/figure/table interior labels (not captions or headings)
  if (
    lines.length === 1 &&
    avgFontSize < bodyFontSize * 0.86 &&
    trimmed.length < 32 &&
    !CAPTION_REGEX.test(trimmed) &&
    !isHeadingText(trimmed)
  ) {
    return null;
  }

  let kind: BlockKind = "paragraph";
  let headingLevel: 1 | 2 | 3 | undefined;

  if (CAPTION_REGEX.test(trimmed)) {
    kind = "caption";
  } else if (isTableLikeLines(lines, trimmed)) {
    kind = "table";
  } else if (
    (avgFontSize > bodyFontSize * 1.14 && trimmed.length < 180) ||
    (isHeadingText(trimmed) && lines.length <= 2) ||
    (avgBoldRatio >= 0.8 && trimmed.length < 85 && lines.length <= 2 && !SENTENCE_END_REGEX.test(trimmed))
  ) {
    kind = "heading";
    if (avgFontSize > bodyFontSize * 1.32 || (pageNumber === 1 && yTop < 0.25 && avgFontSize > bodyFontSize * 1.18)) {
      headingLevel = 1;
    } else if (/^(?:[A-Z]|\d+)\.\d+\.\d+/.test(trimmed)) {
      headingLevel = 3;
    } else if (/^(?:[A-Z]|\d+)\.\d+|^[A-Z]\.\s+/.test(trimmed)) {
      headingLevel = 2;
    } else if (avgFontSize > bodyFontSize * 1.14 || /^(?:[IVX]+\.|\d+\.?\s+|Abstract|Introduction|Related|Method|Experiment|Result|Discussion|Conclusion|References)/i.test(trimmed)) {
      headingLevel = 1;
    } else {
      headingLevel = 2;
    }
  } else if (avgMathRatio > 0.42 && trimmed.length < 140) {
    kind = "math";
  }

  const isFootnote =
    kind === "paragraph" &&
    ((avgFontSize < bodyFontSize * 0.91 && yTop > 0.65) ||
      /^(?:\[\d+\]\s+|Manuscript\s+received|Digital\s+Object\s+Identifier|This\s+work\s+was\s+supported|Corresponding\s+author)/i.test(
        trimmed
      ) ||
      (yTop > 0.72 && /\b(?:is\s+with|are\s+with|e-?mail:|university|institute)\b/i.test(trimmed)));

  const centerX = (xMin + xMax) / 2;
  const boxW = xMax - xMin;
  const align: "left" | "center" =
    lines[0].column === 0 && Math.abs(centerX - 0.5) < 0.055 && boxW < 0.72
      ? "center"
      : "left";

  // Tight padding so hover highlight & replica overlay hug exact glyph boundaries cleanly
  const padX = 0.0025;
  const padY = 0.002;
  const bbox: NormalizedBBox = {
    x: Math.max(0, xMin - padX),
    y: Math.max(0, yTop - padY),
    w: Math.min(1 - Math.max(0, xMin - padX), xMax - xMin + padX * 2),
    h: Math.min(1 - Math.max(0, yTop - padY), yBottom - yTop + padY * 2),
  };

  return {
    id: `p-${pageNumber}-${index}`,
    pageNumber,
    index,
    kind,
    text: trimmed,
    bbox,
    column: lines[0].column,
    avgFontSize,
    align,
    headingLevel,
    isFootnote,
    hasMathFont: avgMathRatio > 0.15,
  };
}
