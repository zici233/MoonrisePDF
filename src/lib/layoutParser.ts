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
const CAPTION_START_REGEX =
  /^(?:(?:Fig(?:ure)?\.?|Table|Tab\.?|Algorithm|Listing)\s+(?:\d+\b|[IVX]+\b|[A-Z]\d+\b)|(?:Fig\.|Tab\.)\s*\d+\b|(?:图|表|算法)\s*\d+)/i;
const CAPTION_PROSE_VERB_REGEX =
  /^(?:Fig(?:ure)?\.?|Table|Tab\.?|Algorithm|Listing)\s*(?:\d+|[IVX]+|[A-Z]\d+)(?:\([a-z0-9]+\))?\s+(?:and\b|or\b|in\b|on\b|of\b|to\b|for\b|with\b|shows?\b|summarizes?\b|illustrates?\b|compares?\b|presents?\b|lists?\b|reports?\b|demonstrates?\b|depicts?\b|plots?\b|gives?\b|provides?\b|indicates?\b|reveals?\b|confirms?\b|highlights?\b|describes?\b|outlines?\b|details?\b|is\b|are\b|was\b|were\b|has\b|have\b|can\b|will\b|may\b)/i;

function isCaptionText(text: string): boolean {
  const t = text.trim();
  if (!CAPTION_START_REGEX.test(t)) return false;
  if (CAPTION_PROSE_VERB_REGEX.test(t)) return false;
  return true;
}

const NUMBERED_HEADING_REGEX =
  /^(?:(?:\d{1,2}(?:\.\d{1,2})*\.?|[IVX]{1,5}\.|[A-Z]\.\d{1,2}(?:\.\d{1,2})*\.?)\s+(?:[A-Z][a-zA-Z0-9-]{1,}|[\u4e00-\u9fff]{2,})|[A-Z]\.?\s+[A-Z][a-zA-Z]{2,}(?:\s+\S+){0,9}|第[一二三四五六七八九十\d]+[章节])/;
const STANDALONE_SECTION_REGEX =
  /^(?:Abstract|Introduction|Related\s+Work|Background|Method(?:ology|s)?|Experiments?|Evaluation|Results?|Discussion|Limitations?|Conclusion(?:s)?|References|Appendix|Acknowledgments?|CCS\s+Concepts|Keywords?|ACM\s+Reference\s+Format|摘要|引言|绪论|相关工作|方法|实验|结论|参考文献)\s*[:：.]?$/i;
const TABLE_METRIC_HEADER_REGEX =
  /\b(?:F1|ACC|AUC|IoU|B-IoU|P-IoU|mAP|BLEU|ROUGE|PSNR|SSIM|RMSE|MAE|FLOPs)\b.*\b(?:F1|ACC|AUC|IoU|B-IoU|P-IoU|mAP|BLEU|ROUGE|PSNR|SSIM|RMSE|MAE|FLOPs)\b/;

function isHeadingText(text: string): boolean {
  const t = text.trim();
  if (t.length === 0 || t.length >= 95) return false;
  // Reject IEEE-style run-in prose like "Abstract—The task of ..." or "Index Terms—..."
  if (/^[A-Za-z\s]{3,20}[—–-]{1,2}\s*[A-Za-z]/.test(t) && t.length > 26) {
    return false;
  }
  // Guard single-letter IEEE subsection ("A. Title") or Appendix heading ("A Overview") against prose/authors
  if (/^[A-Z]\.?\s+/.test(t) && !/^[IVX]{1,5}\.\s+[A-Z]{2,}/.test(t) && !/^[A-Z]\.\d/.test(t)) {
    const rest = t.replace(/^[A-Z]\.?\s+/, "");
    if (
      t.includes(",") ||
      t.includes("@") ||
      /\b[A-Z]\.\s*[A-Z]/.test(rest) ||
      /\b(?:is|are|was|were|we|this|that|these|those|has|have|can|will)\b/i.test(rest) ||
      t.endsWith(".") ||
      t.length > 68
    ) {
      return false;
    }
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
    if ((y < 0.068 || y > 0.915) && /^\d{1,4}$/.test(str.trim())) {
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
  const rawVisualLines = groupWordsIntoLines(words, isTwoColumn, gutterX ?? 0.5);

  if (rawVisualLines.length === 0) return [];

  // Estimate body font size from genuine prose lines (excluding numeric/metric table rows)
  const proseCandidateLines = rawVisualLines.filter((l) => {
    if (l.text.length < 24) return false;
    const lowerWords = l.text.match(/\b[a-z]{3,}\b/g)?.length ?? 0;
    const cjkChars = l.text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
    if (lowerWords < 3 && cjkChars < 6) return false;
    let wideGaps = 0;
    for (let i = 1; i < l.words.length; i++) {
      const prev = l.words[i - 1];
      const curr = l.words[i];
      if (curr.x - (prev.x + prev.w) > Math.max(0.025, prev.h * 1.8)) wideGaps++;
    }
    return wideGaps < 2;
  });
  const sortedSizes = proseCandidateLines.map((l) => l.avgFontSize).sort((a, b) => a - b);
  const fallbackSizes = rawVisualLines
    .filter((l) => l.text.length >= 12)
    .map((l) => l.avgFontSize)
    .sort((a, b) => a - b);
  const bodyFontSize =
    sortedSizes[Math.floor(sortedSizes.length * 0.5)] ||
    fallbackSizes[Math.floor(fallbackSizes.length * 0.65)] ||
    10;

  // Filter running headers & footers that sit inside the top ~8.8% / bottom ~8% margin strip on inner pages
  let headerBottomLimit = 0.048;
  let footerTopLimit = 0.945;
  const lines = rawVisualLines.filter((l) => {
    if (
      pageNumber >= 2 &&
      l.yTop < 0.088 &&
      !isCaptionText(l.text) &&
      !isHeadingText(l.text) &&
      !/^\[\d+\]/.test(l.text)
    ) {
      // Never mistake small diagram labels sitting beside top-of-page body prose for a running header
      const sharesBandWithBodyProse = rawVisualLines.some(
        (o) => o !== l && o.avgFontSize >= bodyFontSize * 0.92 && Math.abs(o.yTop - l.yTop) < 0.014
      );
      if (!sharesBandWithBodyProse) {
        const nextBelow = rawVisualLines
          .filter((o) => o !== l && o.yTop > l.yBottom)
          .sort((a, b) => a.yTop - b.yTop)[0];
        const hasHeaderGap = !nextBelow || nextBelow.yTop - l.yBottom >= 0.014 || l.yTop < 0.055;
        if (l.avgFontSize < bodyFontSize * 0.88 && hasHeaderGap) {
          headerBottomLimit = Math.max(headerBottomLimit, l.yBottom + 0.008);
          return false;
        }
        // Handle 7pt References pages where bodyFontSize is also 7pt: check clear margin gap below header line
        if (l.yTop < 0.084 && l.avgFontSize <= 8.2 && nextBelow && nextBelow.yTop - l.yBottom >= 0.016) {
          headerBottomLimit = Math.max(headerBottomLimit, l.yBottom + 0.008);
          return false;
        }
      }
    }
    if (l.yBottom > 0.925 && l.avgFontSize < bodyFontSize * 0.86 && l.text.length < 110) {
      footerTopLimit = Math.min(footerTopLimit, l.yTop - 0.008);
      return false;
    }
    return true;
  });

  if (lines.length === 0) return [];

  // Estimate left margin X for each column track (0, 1, 2) to distinguish flush-left prose from indented display equations
  const colLeftMargin = estimateColumnLeftMargins(lines);

  // Step 2: Order lines in true academic reading order
  const orderedLines = sortLinesInReadingOrder(lines, isTwoColumn, pageNumber);

  // Step 3: Merge consecutive lines into stable ParagraphBlocks with uniform line-spacing threshold
  const blocks: ParagraphBlock[] = [];
  let currentLines: VisualLine[] = [];

  const flushParagraph = () => {
    if (currentLines.length === 0) return;
    const block = buildParagraphBlock(
      currentLines,
      pageNumber,
      blocks.length,
      bodyFontSize,
      colLeftMargin
    );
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
    const shouldBreak = shouldStartNewParagraph(prev, line, bodyFontSize, colLeftMargin);

    if (shouldBreak) {
      flushParagraph();
    }
    currentLines.push(line);
  }
  flushParagraph();

  // Step 4: Normalize page-1 front-matter, merge multi-line display equations, and strip figure/table interiors
  const normalized = normalizePage1FrontMatter(blocks, pageNumber, bodyFontSize);
  const mathMerged = mergeAdjacentMathBlocks(normalized);
  const cleaned = filterFigureAndTableInteriorBlocks(
    mathMerged,
    bodyFontSize,
    isTwoColumn,
    gutterX ?? 0.5,
    headerBottomLimit,
    footerTopLimit
  );

  // Re-index cleanly after filtering
  return cleaned.map((b, idx) => ({
    ...b,
    id: `p-${pageNumber}-${idx}`,
    index: idx,
  }));
}

/**
 * On Page 1, keeps only the main paper title as an H1 heading above Abstract / Section 1,
 * and formats author / affiliation / top license metadata cleanly without section underlines or table tags.
 */
function normalizePage1FrontMatter(
  blocks: ParagraphBlock[],
  pageNumber: number,
  bodyFontSize: number
): ParagraphBlock[] {
  if (pageNumber !== 1 || blocks.length === 0) return blocks;

  const bodyStartIdx = blocks.findIndex(
    (b) =>
      /^(?:Abstract|摘要)\b/i.test(b.text) ||
      /^(?:1\.?\s+Introduction|I\.\s+INTRODUCTION)\b/i.test(b.text) ||
      b.bbox.y >= 0.46
  );

  const limit = bodyStartIdx === -1 ? Math.min(blocks.length, 6) : bodyStartIdx;
  if (limit <= 0) return blocks;

  // Find the main paper title (largest font block in front-matter)
  let titleIdx = -1;
  let maxFs = 0;
  for (let i = 0; i < limit; i++) {
    const b = blocks[i];
    if (b.avgFontSize > maxFs && b.avgFontSize >= bodyFontSize * 1.2) {
      maxFs = b.avgFontSize;
      titleIdx = i;
    }
  }

  return blocks.map((b, idx) => {
    if (idx >= limit || idx === titleIdx) return b;
    if (b.kind === "caption") return b;

    const isAffiliationOrLicense =
      /@/.test(b.text) ||
      /\b(?:University|Institute|Laboratory|Lab|Department|School|College|Academy|Hospital|grants\s+permission|arXiv)\b/i.test(
        b.text
      );

    return {
      ...b,
      kind: "paragraph",
      headingLevel: undefined,
      isFootnote: isAffiliationOrLicense ? true : b.isFootnote,
    };
  });
}

/**
 * Strips text fragments embedded inside figures (directly above Fig./Figure/图 captions)
 * and inside tables (directly below Table/Tab./表 captions), while preserving real body prose.
 */
function filterFigureAndTableInteriorBlocks(
  blocks: ParagraphBlock[],
  bodyFontSize: number,
  isTwoColumn: boolean,
  gutterX: number,
  headerBottomLimit: number,
  footerTopLimit: number
): ParagraphBlock[] {
  const toDrop = new Set<number>();
  const colExpectedWidth = isTwoColumn ? 0.41 : 0.78;

  const isInteriorLabelLike = (b: ParagraphBlock): boolean => {
    if (b.kind === "table") return true;
    if (b.kind === "caption") return false;
    // Genuine section headings stop table/figure scanning, EXCEPT tiny/unnumbered single-word headers like "Method"
    if (
      b.kind === "heading" &&
      isHeadingText(b.text) &&
      (NUMBERED_HEADING_REGEX.test(b.text.trim()) || b.avgFontSize >= bodyFontSize * 1.04)
    ) {
      return false;
    }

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

  for (let i = 0; i < blocks.length; i++) {
    const cap = blocks[i];
    if (cap.kind !== "caption") continue;

    const isFigCaption = /^(?:Fig(?:ure)?\.?|图)\s*(?:\d+|[IVX]+|[A-Z]\d+)/i.test(cap.text);
    const isTableCaption = /^(?:Table|Tab\.?|表)\s*(?:\d+|[IVX]+|[A-Z]\d+)/i.test(cap.text);

    // When a caption spans both columns (col=0) on a two-column page, scan col=1 and col=2 tracks independently
    const tracks: Array<Array<0 | 1 | 2>> =
      cap.column === 0 && isTwoColumn ? [[0, 1], [0, 2]] : [[cap.column]];

    // Figure interior text sits ABOVE a Fig. caption (scan all blocks positioned vertically above cap)
    if (isFigCaption) {
      for (const allowedCols of tracks) {
        const trackIndices: number[] = [];
        for (let j = 0; j < blocks.length; j++) {
          if (j === i) continue;
          const cand = blocks[j];
          if (!allowedCols.includes(cand.column)) continue;
          if (cand.bbox.y + cand.bbox.h <= cap.bbox.y + 0.015) {
            trackIndices.push(j);
          }
        }
        trackIndices.sort(
          (a, b) =>
            blocks[b].bbox.y + blocks[b].bbox.h - (blocks[a].bbox.y + blocks[a].bbox.h)
        );

        for (const j of trackIndices) {
          const cand = blocks[j];
          if (cap.bbox.y - (cand.bbox.y + cand.bbox.h) > 0.55) break;
          if (isInteriorLabelLike(cand)) {
            toDrop.add(j);
          } else {
            break;
          }
        }
      }
    }

    // Table interior text sits BELOW a Table caption (Scan all blocks positioned vertically below cap)
    if (isTableCaption) {
      for (const allowedCols of tracks) {
        // Order candidates below cap in vertical top-to-bottom order within this column track
        const trackIndices: number[] = [];
        for (let j = 0; j < blocks.length; j++) {
          if (j === i) continue;
          const cand = blocks[j];
          if (!allowedCols.includes(cand.column)) continue;
          if (cand.bbox.y >= cap.bbox.y + cap.bbox.h * 0.5) {
            trackIndices.push(j);
          }
        }
        trackIndices.sort((a, b) => blocks[a].bbox.y - blocks[b].bbox.y);

        for (const j of trackIndices) {
          const cand = blocks[j];
          if (cand.bbox.y - (cap.bbox.y + cap.bbox.h) > 0.55) break;
          if (isInteriorLabelLike(cand)) {
            toDrop.add(j);
          } else {
            break;
          }
        }
      }
    }
  }

  // Compute safe page horizontal content bounds from kept blocks (ignoring left-margin arXiv stamps)
  const keptIndices: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (!toDrop.has(i)) keptIndices.push(i);
  }
  const keptSafe = keptIndices
    .map((idx) => blocks[idx])
    .filter((b) => b.bbox.x >= 0.052);
  const pageLeft =
    keptSafe.length > 0
      ? Math.max(0.055, Math.min(...keptSafe.map((b) => b.bbox.x)))
      : 0.07;
  const pageRight =
    keptSafe.length > 0
      ? Math.min(0.955, Math.max(...keptSafe.map((b) => b.bbox.x + b.bbox.w)))
      : 0.93;

  // Attach normalized search figureBox & position for every kept Figure/Table caption
  const result: ParagraphBlock[] = [];
  for (const i of keptIndices) {
    const cap = blocks[i];
    if (cap.kind !== "caption") {
      result.push(cap);
      continue;
    }

    const isFigCaption = /^(?:Fig(?:ure)?\.?|图)\s*(?:\d+|[IVX]+|[A-Z]\d+)/i.test(cap.text);
    const isTableCaption = /^(?:Table|Tab\.?|表)\s*(?:\d+|[IVX]+|[A-Z]\d+)/i.test(cap.text);
    if (!isFigCaption && !isTableCaption) {
      result.push(cap);
      continue;
    }

    let figLeft: number;
    let figRight: number;
    const capCenter = cap.bbox.x + cap.bbox.w * 0.5;
    if (!isTwoColumn) {
      figLeft = Math.max(0.055, pageLeft - 0.035);
      figRight = Math.min(0.955, pageRight + 0.035);
    } else if (cap.column === 0 || Math.abs(capCenter - gutterX) < 0.06) {
      figLeft = Math.max(0.055, pageLeft - 0.008);
      figRight = Math.min(0.955, pageRight + 0.008);
    } else if (cap.column === 1) {
      figLeft = Math.max(0.055, Math.min(pageLeft, cap.bbox.x) - 0.008);
      figRight = gutterX - 0.006;
    } else {
      figLeft = gutterX + 0.006;
      figRight = Math.min(0.955, Math.max(pageRight, cap.bbox.x + cap.bbox.w) + 0.008);
    }

    const overlapsX = (k: ParagraphBlock): boolean =>
      k.bbox.x + k.bbox.w > figLeft + 0.015 && k.bbox.x < figRight - 0.015;

    let figTop: number;
    let figBottom: number;
    if (isFigCaption) {
      figBottom = Math.max(0, cap.bbox.y - 0.004);
      let nearestAbove = headerBottomLimit;
      for (const kIdx of keptIndices) {
        if (kIdx === i) continue;
        const k = blocks[kIdx];
        if (!overlapsX(k)) continue;
        const kBottom = k.bbox.y + k.bbox.h;
        if (kBottom <= cap.bbox.y + 0.008 && kBottom > nearestAbove) {
          nearestAbove = kBottom;
        }
      }
      figTop = Math.max(headerBottomLimit, nearestAbove === headerBottomLimit ? headerBottomLimit : nearestAbove + 0.004);
      if (figBottom - figTop > 0.58) {
        figTop = figBottom - 0.58;
      }
    } else {
      figTop = Math.min(1, cap.bbox.y + cap.bbox.h + 0.004);
      let nearestBelow = footerTopLimit;
      for (const kIdx of keptIndices) {
        if (kIdx === i) continue;
        const k = blocks[kIdx];
        if (!overlapsX(k)) continue;
        if (k.bbox.y >= cap.bbox.y + cap.bbox.h - 0.008 && k.bbox.y < nearestBelow) {
          nearestBelow = k.bbox.y;
        }
      }
      figBottom = Math.min(footerTopLimit, nearestBelow === footerTopLimit ? footerTopLimit : nearestBelow - 0.004);
      if (figBottom - figTop > 0.56) {
        figBottom = figTop + 0.56;
      }
    }

    const figW = figRight - figLeft;
    const figH = figBottom - figTop;
    if (figW >= 0.14 && figH >= 0.035) {
      result.push({
        ...cap,
        figureBox: {
          x: figLeft,
          y: figTop,
          w: figW,
          h: figH,
        },
        figurePosition: isFigCaption ? "above" : "below",
      });
    } else {
      result.push(cap);
    }
  }

  // Post-pass: cleanly split stacked TABLE (below) + FIG (above) pairs that share a region with no kept prose between them
  const isTabularRow = (b: ParagraphBlock): boolean =>
    b.kind === "table" || /\d+\.\d+|[✓✗±%]/.test(b.text);

  for (let a = 0; a < result.length; a++) {
    const tab = result[a];
    if (tab.kind !== "caption" || tab.figurePosition !== "below" || !tab.figureBox) continue;
    const tb = tab.figureBox;
    for (let b = 0; b < result.length; b++) {
      if (a === b) continue;
      const fig = result[b];
      if (fig.kind !== "caption" || fig.figurePosition !== "above" || !fig.figureBox) continue;
      const fb = fig.figureBox;
      const xOverlap = tb.x + tb.w > fb.x + 0.02 && tb.x < fb.x + fb.w - 0.02;
      const tabAboveFig = tab.bbox.y + tab.bbox.h < fig.bbox.y;
      const yOverlap = tb.y + tb.h > fb.y + 0.01 && tb.y < fb.y + fb.h - 0.01;
      if (!xOverlap || !tabAboveFig || !yOverlap) continue;

      const spanTop = tab.bbox.y + tab.bbox.h;
      const spanBottom = fig.bbox.y;
      const droppedBetween = blocks
        .filter((cand, idx) => {
          if (!toDrop.has(idx)) return false;
          const cxOverlap = cand.bbox.x + cand.bbox.w > Math.min(tb.x, fb.x) + 0.01 && cand.bbox.x < Math.max(tb.x + tb.w, fb.x + fb.w) - 0.01;
          return cxOverlap && cand.bbox.y >= spanTop - 0.005 && cand.bbox.y + cand.bbox.h <= spanBottom + 0.005;
        })
        .sort((u, v) => u.bbox.y - v.bbox.y);

      let lastTableBottom = spanTop;
      let splitY: number | null = null;
      let seenTableRow = false;
      for (const cand of droppedBetween) {
        const tabular = isTabularRow(cand);
        const gap = cand.bbox.y - lastTableBottom;
        const lowerWords = cand.text.match(/\b[a-z]{3,}\b/g)?.length ?? 0;
        if (seenTableRow && !tabular && (gap >= 0.015 || lowerWords >= 4)) {
          splitY = (lastTableBottom + cand.bbox.y) * 0.5;
          break;
        }
        if (tabular) seenTableRow = true;
        const cBot = cand.bbox.y + cand.bbox.h;
        if (cBot > lastTableBottom) lastTableBottom = cBot;
      }

      if (splitY !== null && splitY - tb.y >= 0.04 && fb.y + fb.h - splitY >= 0.04) {
        tb.h = splitY - 0.003 - tb.y;
        const oldBottom = fb.y + fb.h;
        fb.y = splitY + 0.003;
        fb.h = oldBottom - fb.y;
      }
    }
  }

  return result;
}

/**
 * Dynamically searches [0.44, 0.56] for the cleanest vertical gutter using horizontal row bands.
 * Using row-band split analysis prevents title / 3-column author blocks or spanning figures
 * on page 1 from tricking a two-column academic paper into single-column mode.
 */
function detectTwoColumnGutter(words: RawWord[]): number | null {
  if (words.length < 10) return null;

  // Group words into coarse horizontal bands (height ~0.014 of page)
  const bucketHeight = 0.014;
  const buckets = new Map<number, RawWord[]>();
  for (const w of words) {
    const key = Math.floor((w.y + w.h * 0.5) / bucketHeight);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(w);
  }

  let bestGutter = 0.5;
  let bestSplitRows = 0;
  let bestScore = -Infinity;
  let bestGapSum = -1;

  for (let gx = 0.44; gx <= 0.56; gx += 0.002) {
    let splitRows = 0;
    let crossRows = 0;
    let leftWords = 0;
    let rightWords = 0;
    let gapSum = 0;

    for (const rowWords of buckets.values()) {
      let hasLeft = false;
      let hasRight = false;
      let crosses = false;
      let leftMax = 0;
      let rightMin = 1;

      for (const w of rowWords) {
        const xEnd = w.x + w.w;
        if (w.x < gx - 0.005 && xEnd > gx + 0.005) {
          crosses = true;
        } else if (w.x + w.w * 0.5 < gx) {
          hasLeft = true;
          leftWords++;
          if (xEnd > leftMax) leftMax = xEnd;
        } else {
          hasRight = true;
          rightWords++;
          if (w.x < rightMin) rightMin = w.x;
        }
      }

      if (crosses) {
        crossRows++;
      } else if (hasLeft && hasRight && rightMin - leftMax >= 0.017) {
        splitRows++;
        // Measure how centered gx is within this row's actual gutter gap
        const marginToLeft = gx - leftMax;
        const marginToRight = rightMin - gx;
        gapSum += Math.min(marginToLeft, marginToRight);
      }
    }

    const totalWords = leftWords + rightWords;
    if (totalWords < 10) continue;
    const balanced = leftWords > totalWords * 0.18 && rightWords > totalWords * 0.18;
    if (!balanced) continue;

    // Score favors maximum clean split rows, then most centered gutter clearance
    const score = splitRows * 3 - crossRows;
    if (
      score > bestScore ||
      (score === bestScore && gapSum > bestGapSum)
    ) {
      bestScore = score;
      bestGapSum = gapSum;
      bestSplitRows = splitRows;
      bestGutter = gx;
    }
  }

  // Require at least 6 genuinely split horizontal bands (left + right with clean >=1.7% center gutter)
  if (bestSplitRows < 6) return null;

  // Verify the winning gutter is respected by the majority of content bands (prevents side-by-side Algorithm boxes on single-col pages from triggering 2-col)
  let finalCross = 0;
  for (const rowWords of buckets.values()) {
    const crosses = rowWords.some(
      (w) => w.x < bestGutter - 0.006 && w.x + w.w > bestGutter + 0.006
    );
    if (crosses) finalCross++;
  }

  const splitRatio = bestSplitRows / Math.max(1, bestSplitRows + finalCross);
  return splitRatio >= 0.45 ? bestGutter : null;
}

function groupWordsIntoLines(
  words: RawWord[],
  isTwoColumn: boolean,
  gutterX: number
): VisualLine[] {
  // Estimate typical body font size upfront so we can identify sub/superscript glyphs accurately
  const sortedFontSizes = words.map((w) => w.fontSize).sort((a, b) => a - b);
  const medianFont = sortedFontSizes[Math.floor(sortedFontSizes.length * 0.5)] || 10;

  // Group main-body words first, then attach genuinely tiny inline sub/superscript glyphs (1-3 chars)
  // Keep Small-Caps words (e.g., IEEE "NTRODUCTION" at ~0.8x body font) in mainWords so headings stay intact
  const mainWords: RawWord[] = [];
  const scriptWords: RawWord[] = [];

  for (const w of words) {
    if (w.fontSize < medianFont * 0.78 && w.str.trim().length <= 3) {
      scriptWords.push(w);
    } else {
      mainWords.push(w);
    }
  }

  const wordColumnSide = (w: RawWord): 0 | 1 | 2 => {
    if (!isTwoColumn) return 0;
    if (w.x < gutterX - 0.015 && w.x + w.w > gutterX + 0.015) return 0;
    return w.x + w.w * 0.5 < gutterX ? 1 : 2;
  };

  const sortedMain = [...mainWords].sort((a, b) => a.y - b.y || a.x - b.x);
  const rawLines: Array<{ side: 0 | 1 | 2; words: RawWord[] }> = [];

  for (const word of sortedMain) {
    const wordMidY = word.y + word.h * 0.5;
    const wSide = wordColumnSide(word);
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = rawLines.length - 1; i >= Math.max(0, rawLines.length - 14); i--) {
      const candidate = rawLines[i];
      // Isolate left/right/spanning column tracks during Y clustering so staggered adjacent columns never hijack baselines
      if (isTwoColumn && candidate.side !== wSide) continue;
      const ref = candidate.words[0];
      const refMidY = ref.y + ref.h * 0.5;
      const dist = Math.abs(wordMidY - refMidY);
      const yTol = Math.max(ref.h, word.h) * 0.55;
      if (dist <= yTol && dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      rawLines[bestIdx].words.push(word);
    } else {
      rawLines.push({ side: wSide, words: [word] });
    }
  }

  // Attach inline subscript & superscript spans to their nearest parent line (same column side)
  const orphanScripts: RawWord[] = [];
  for (const sw of scriptWords) {
    const swMidY = sw.y + sw.h * 0.5;
    const swSide = wordColumnSide(sw);
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < rawLines.length; i++) {
      const entry = rawLines[i];
      if (isTwoColumn && entry.side !== swSide && entry.side !== 0) continue;
      const line = entry.words;
      const ref = line[0];
      const lineTop = Math.min(...line.map((lw) => lw.y));
      const lineBottom = Math.max(...line.map((lw) => lw.y + lw.h));
      const lineH = Math.max(lineBottom - lineTop, ref.h);
      const lineMidY = (lineTop + lineBottom) * 0.5;
      const dist = Math.abs(swMidY - lineMidY);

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
      rawLines[bestIdx].words.push(sw);
    } else {
      orphanScripts.push(sw);
    }
  }

  // Group any remaining standalone small-font lines (e.g., footnotes or captions)
  if (orphanScripts.length > 0) {
    orphanScripts.sort((a, b) => a.y - b.y || a.x - b.x);
    const extraLines: Array<{ side: 0 | 1 | 2; words: RawWord[] }> = [];
    for (const word of orphanScripts) {
      const wSide = wordColumnSide(word);
      let placed = false;
      for (let i = extraLines.length - 1; i >= Math.max(0, extraLines.length - 8); i--) {
        if (isTwoColumn && extraLines[i].side !== wSide) continue;
        const ref = extraLines[i].words[0];
        const yTol = Math.max(ref.h, word.h) * 0.55;
        if (Math.abs(word.y - ref.y) <= yTol) {
          extraLines[i].words.push(word);
          placed = true;
          break;
        }
      }
      if (!placed) extraLines.push({ side: wSide, words: [word] });
    }
    rawLines.push(...extraLines);
  }

  const result: VisualLine[] = [];

  // Re-unify multi-span full-width lines where one span straddled gutterX (side === 0)
  // and absorbed left/right spans sit on the exact same baseline
  const used = new Uint8Array(rawLines.length);
  for (let i = 0; i < rawLines.length; i++) {
    if (used[i]) continue;
    const entry = rawLines[i];
    if (isTwoColumn && entry.side === 0) {
      const mergedWords = [...entry.words];
      const ref = entry.words[0];
      const refMidY = ref.y + ref.h * 0.5;
      for (let j = 0; j < rawLines.length; j++) {
        if (j === i || used[j]) continue;
        const other = rawLines[j];
        const oRef = other.words[0];
        const oMidY = oRef.y + oRef.h * 0.5;
        if (Math.abs(oMidY - refMidY) <= Math.max(ref.h, oRef.h) * 0.48) {
          mergedWords.push(...other.words);
          used[j] = 1;
        }
      }
      used[i] = 1;
      mergedWords.sort((a, b) => a.x - b.x);
      result.push(finalizeLine(mergedWords, 0));
    }
  }

  for (let i = 0; i < rawLines.length; i++) {
    if (used[i]) continue;
    const entry = rawLines[i];
    const lineWords = entry.words;
    lineWords.sort((a, b) => a.x - b.x);

    if (!isTwoColumn) {
      result.push(finalizeLine(lineWords, 0));
      continue;
    }

    if (entry.side === 0) {
      result.push(finalizeLine(lineWords, 0));
    } else if (entry.side === 1) {
      const lineWidth = Math.max(...lineWords.map((w) => w.x + w.w)) - lineWords[0].x;
      result.push(finalizeLine(lineWords, lineWidth > 0.52 ? 0 : 1));
    } else {
      result.push(finalizeLine(lineWords, 2));
    }
  }

  // Promote trailing short last line of a full-width (col=0) paragraph/caption from col=1 to col=0
  if (isTwoColumn) {
    result.sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
    const col2Lines = result.filter((l) => l.column === 2);
    for (let i = 1; i < result.length; i++) {
      const prev = result[i - 1];
      const curr = result[i];
      if (prev.column === 0 && curr.column === 1 && prev.xMax - prev.xMin > 0.55) {
        const lineH = Math.max(prev.yBottom - prev.yTop, 0.01);
        const vGap = curr.yTop - prev.yBottom;
        const hasRightNeighbor = col2Lines.some(
          (r) => r.yBottom > curr.yTop - 0.002 && r.yTop < curr.yBottom + 0.002
        );
        if (
          !hasRightNeighbor &&
          vGap >= -lineH * 0.1 &&
          vGap <= lineH * 0.48 &&
          Math.abs(curr.xMin - prev.xMin) < 0.018 &&
          Math.abs(curr.avgFontSize - prev.avgFontSize) <= 0.8
        ) {
          curr.column = 0;
        }
      }
    }
  }

  return result;
}

function finalizeLine(words: RawWord[], column: 0 | 1 | 2): VisualLine {
  let text = "";
  let mathChars = 0;
  let boldChars = 0;
  let totalChars = 0;
  let weightedFontSizeSum = 0;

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
    const len = Math.max(1, w.str.trim().length);
    totalChars += len;
    if (w.isMathFont) mathChars += len;
    if (w.isBold) boldChars += len;
    weightedFontSizeSum += w.fontSize * len;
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
    avgFontSize: totalChars > 0 ? weightedFontSizeSum / totalChars : words[0].fontSize,
    mathRatio: totalChars > 0 ? mathChars / totalChars : 0,
    boldRatio: totalChars > 0 ? boldChars / totalChars : 0,
    column,
  };
}

/**
 * Band-based XY-cut reading order for two-column pages:
 * Splits the page vertically at full-width / gutter-spanning lines (column === 0),
 * and within each vertical band reads the entire left column (column === 1)
 * top-to-bottom before the right column (column === 2).
 */
function sortLinesInReadingOrder(
  lines: VisualLine[],
  isTwoColumn: boolean,
  pageNumber = 1
): VisualLine[] {
  if (!isTwoColumn) {
    return [...lines].sort((a, b) => a.yTop - b.yTop);
  }

  // On Page 1, if there is a multi-column author block above Abstract / Section 1,
  // read all front-matter lines above Abstract top-to-bottom before starting two-column body
  if (pageNumber === 1) {
    const bodyAnchor = lines.find(
      (l) =>
        l.yTop >= 0.16 &&
        l.yTop <= 0.52 &&
        (/^(?:Abstract|摘要)\b/i.test(l.text) ||
          /^(?:1\.?\s+Introduction|I\.\s+INTRODUCTION)\b/i.test(l.text))
    );
    if (bodyAnchor) {
      const splitY = bodyAnchor.yTop - 0.004;
      const frontLines = lines
        .filter((l) => l.yTop < splitY)
        .sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
      // Merge same-row front-matter author/affiliation segments back into clean horizontal rows
      const mergedFront: VisualLine[] = [];
      for (const fl of frontLines) {
        const last = mergedFront[mergedFront.length - 1];
        if (
          last &&
          Math.abs((fl.yTop + fl.yBottom) * 0.5 - (last.yTop + last.yBottom) * 0.5) <=
            Math.max(last.yBottom - last.yTop, fl.yBottom - fl.yTop) * 0.5
        ) {
          const allWords = [...last.words, ...fl.words].sort((a, b) => a.x - b.x);
          mergedFront[mergedFront.length - 1] = finalizeLine(allWords, 0);
        } else {
          mergedFront.push({ ...fl, column: 0 });
        }
      }
      const bodyLines = lines.filter((l) => l.yTop >= splitY);
      return [...mergedFront, ...sortLinesInReadingOrder(bodyLines, true, 0)];
    }
  }

  const fullLines = lines
    .filter((l) => l.column === 0)
    .sort((a, b) => a.yTop - b.yTop);
  const colLines = lines.filter((l) => l.column === 1 || l.column === 2);

  if (fullLines.length === 0) {
    const left = colLines.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop);
    const right = colLines.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop);
    return [...left, ...right];
  }

  // Merge consecutive full-width lines that sit close together into contiguous spanning bands
  const ordered: VisualLine[] = [];
  let bandStartY = -Infinity;

  for (let i = 0; i < fullLines.length; i++) {
    const fl = fullLines[i];
    const bandCols = colLines.filter(
      (l) => l.yTop >= bandStartY && l.yTop < fl.yTop - 0.002
    );
    if (bandCols.length > 0) {
      const left = bandCols.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop);
      const right = bandCols.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop);
      ordered.push(...left, ...right);
    }
    ordered.push(fl);
    bandStartY = fl.yTop - 0.002;
  }

  // Remaining two-column lines below the last full-width line
  const tailCols = colLines.filter((l) => l.yTop >= bandStartY);
  if (tailCols.length > 0) {
    const left = tailCols.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop);
    const right = tailCols.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop);
    ordered.push(...left, ...right);
  }

  return ordered;
}

const MATH_NON_PROSE_WORDS = new Set([
  "softmax",
  "argmin",
  "argmax",
  "log",
  "ln",
  "exp",
  "sin",
  "cos",
  "tan",
  "tanh",
  "sigmoid",
  "relu",
  "gelu",
  "max",
  "min",
  "sup",
  "inf",
  "lim",
  "det",
  "diag",
  "tr",
  "trace",
  "kl",
  "var",
  "cov",
  "const",
  "where",
  "with",
  "and",
  "subject",
  "for",
  "if",
  "otherwise",
]);

function estimateColumnLeftMargins(lines: VisualLine[]): Record<0 | 1 | 2, number> {
  const margins: Record<0 | 1 | 2, number> = { 0: 0.1, 1: 0.08, 2: 0.51 };
  for (const col of [0, 1, 2] as const) {
    const xs = lines
      .filter((l) => l.column === col && l.text.length >= 20)
      .map((l) => l.xMin)
      .sort((a, b) => a - b);
    if (xs.length > 0) {
      // 15th percentile gives the true flush-left column margin (ignoring indented lines)
      margins[col] = xs[Math.floor(xs.length * 0.15)];
    }
  }
  return margins;
}

function countGenuineProseWords(text: string): number {
  const matches = text.match(/\b[A-Za-z]{4,}\b/g);
  if (!matches) return 0;
  let count = 0;
  for (const w of matches) {
    if (!MATH_NON_PROSE_WORDS.has(w.toLowerCase())) count++;
  }
  return count;
}

function isDisplayMathLine(
  line: VisualLine,
  bodyFontSize: number,
  colLeftMargin: Record<0 | 1 | 2, number>
): boolean {
  const t = line.text.trim();
  if (!t || t.length >= 165) return false;
  if (isCaptionText(t) || isHeadingText(t) || LIST_ITEM_REGEX.test(t)) return false;
  if (/[\u4e00-\u9fff]{2,}/.test(t)) return false;
  const proseWords = countGenuineProseWords(t);
  if (proseWords >= 3) return false;

  // Reject table-like metric rows (e.g. "Method 82.4 91.2 79.6")
  if (/\b\d+\.\d{2,}\b.*\b\d+\.\d{2,}\b/.test(t)) return false;

  const leftEdge = colLeftMargin[line.column] ?? 0.1;
  const isIndentedFromMargin = line.xMin > leftEdge + 0.024;
  const isCenteredOrDeepIndented = line.xMin > leftEdge + 0.045;
  const hasEqNumber = /\(\d{1,2}(?:\.\d{1,2})?\)$/.test(t);
  const hasTallMathOp = /[∑∏∫√︸︷∥‖\u2200-\u22FF]/.test(t);

  // Reject bibliography / citation trailing fragments like "(2025).", "71–80.", "12, 4 (2017), 809–824.", "abs/2408.00714"
  if (
    t.endsWith(".") ||
    /\((?:19|20)\d{2}\)/.test(t) ||
    /\b\d{1,5}[–—-]\d{1,5}\.?$/.test(t) ||
    /(?:abs\/|doi:|arxiv|cvpr|iccv|eccv|neurips|icml|iclr)\d*/i.test(t)
  ) {
    if (!hasEqNumber && !/[=≤≥≈≠∑∏∫√]/.test(t)) {
      return false;
    }
  }

  // Flush-left lines without an equation number or tall sum/integral operator are inline math in prose (e.g. "Pdrop = 0.1." or "predictor, and Vtd = ...")
  if (!isIndentedFromMargin && !hasEqNumber && !hasTallMathOp) {
    return false;
  }

  // Flush-left prose lines ending with a period (without equation number) are trailing paragraph lines
  if (!isCenteredOrDeepIndented && t.endsWith(".") && !hasEqNumber) {
    return false;
  }

  if (line.mathRatio > 0.35 && proseWords <= 2) return true;

  const hasEquationSyntax =
    /(?:=|:=|≤|≥|≈|≠|∈|∉|∑|∏|∫|√|∞|∂|∇|‖|∥|︸|︷|[\u2200-\u22FF])/.test(t) || hasEqNumber;
  if (hasEquationSyntax && proseWords <= 1) return true;

  // Short centered/indented numerator, denominator, radical, or bracket fragment (e.g. "QKT", "[ ∥ ( ) ∥2]", "1 - \bar{\alpha}_t")
  if (
    (isCenteredOrDeepIndented || hasTallMathOp) &&
    proseWords === 0 &&
    t.length <= 48 &&
    line.avgFontSize <= bodyFontSize * 1.12 &&
    !/@|https?:/.test(t) &&
    (/^[A-Za-z0-9\s()[\]{}+-=*/^_.,|‖∥∑∏∫√¯˜ˆ∗⊤α-ωΑ-Ω−–—\u2200-\u22FF]+$/.test(t) || hasTallMathOp)
  ) {
    return true;
  }

  return false;
}

function mergeAdjacentMathBlocks(blocks: ParagraphBlock[]): ParagraphBlock[] {
  if (blocks.length <= 1) return blocks;
  const out: ParagraphBlock[] = [];

  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.kind === "math" &&
      b.kind === "math" &&
      prev.column === b.column &&
      b.bbox.y >= prev.bbox.y - 0.01 &&
      b.bbox.y - (prev.bbox.y + prev.bbox.h) <= 0.036
    ) {
      const xMin = Math.min(prev.bbox.x, b.bbox.x);
      const yMin = Math.min(prev.bbox.y, b.bbox.y);
      const xMax = Math.max(prev.bbox.x + prev.bbox.w, b.bbox.x + b.bbox.w);
      const yMax = Math.max(prev.bbox.y + prev.bbox.h, b.bbox.y + b.bbox.h);
      prev.text = `${prev.text} ${b.text}`.replace(/\s+/g, " ").trim();
      prev.bbox = {
        x: xMin,
        y: yMin,
        w: xMax - xMin,
        h: yMax - yMin,
      };
      continue;
    }
    out.push({ ...b, bbox: { ...b.bbox } });
  }
  return out;
}

function shouldStartNewParagraph(
  prev: VisualLine,
  curr: VisualLine,
  bodyFontSize: number,
  colLeftMargin: Record<0 | 1 | 2, number>
): boolean {
  // Different column always breaks paragraph
  if (prev.column !== curr.column) return true;

  // Non-overlapping horizontal regions (e.g. side-by-side labels)
  if (curr.xMax < prev.xMin - 0.015 || curr.xMin > prev.xMax + 0.015) {
    return true;
  }

  const lineHeight = Math.max(prev.yBottom - prev.yTop, 0.01);
  const verticalGap = curr.yTop - prev.yBottom;

  // IEEE two-line table caption header (e.g. "TABLE III" followed immediately by its centered title line)
  if (
    /^(?:TABLE|Table|TAB\.?)\s+(?:\d+|[IVX]+)\.?$/.test(prev.text.trim()) &&
    verticalGap >= 0 &&
    verticalGap <= lineHeight * 1.45 &&
    Math.abs(curr.avgFontSize - prev.avgFontSize) <= 1.2 &&
    !isTableLikeLines([curr], curr.text)
  ) {
    return false;
  }

  // Uniform, stable paragraph gap threshold
  if (verticalGap > lineHeight * 0.62) return true;

  // Backwards jump (e.g. crossing from figure back to text)
  if (verticalGap < -lineHeight * 0.35) return true;

  // Clear font size jump (title <-> authors, heading <-> body, or body <-> small footnote)
  const prevIsLarge = prev.avgFontSize > bodyFontSize * 1.15;
  const currIsLarge = curr.avgFontSize > bodyFontSize * 1.15;
  if (prevIsLarge !== currIsLarge) return true;

  if (
    Math.abs(prev.avgFontSize - curr.avgFontSize) >
    Math.max(prev.avgFontSize, curr.avgFontSize) * 0.14
  ) {
    return true;
  }

  const prevIsSmall = prev.avgFontSize < bodyFontSize * 0.85;
  const currIsSmall = curr.avgFontSize < bodyFontSize * 0.85;
  if (prevIsSmall !== currIsSmall) {
    if (
      verticalGap > lineHeight * 0.25 ||
      SENTENCE_END_REGEX.test(prev.text) ||
      /^[*†‡§\d\[]/.test(curr.text)
    ) {
      return true;
    }
  }

  // Explicit section heading, figure/table caption, or list item start
  if (isHeadingText(curr.text) && curr.avgFontSize >= bodyFontSize * 0.8) return true;
  if (isCaptionText(curr.text)) return true;
  if (LIST_ITEM_REGEX.test(curr.text)) return true;

  // Previous line was a short heading
  if (isHeadingText(prev.text) && prev.avgFontSize >= bodyFontSize * 0.8 && !/[.,;]$/.test(prev.text)) {
    return true;
  }

  // First-line paragraph indentation detection (skip hanging-indent list & bibliography items!)
  const indent = curr.xMin - prev.xMin;
  if (indent > 0.012 && SENTENCE_END_REGEX.test(prev.text) && !LIST_ITEM_REGEX.test(prev.text)) {
    return true;
  }

  // Math display equation transition (separates numerators/denominators cleanly from surrounding prose)
  const prevIsMath = isDisplayMathLine(prev, bodyFontSize, colLeftMargin);
  const currIsMath = isDisplayMathLine(curr, bodyFontSize, colLeftMargin);
  if (prevIsMath !== currIsMath) return true;

  return false;
}

function isTableLikeLines(lines: VisualLine[], merged: string): boolean {
  if (isCaptionText(merged)) return false;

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
  bodyFontSize: number,
  colLeftMargin: Record<0 | 1 | 2, number>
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
    !isCaptionText(trimmed) &&
    !(isHeadingText(trimmed) && NUMBERED_HEADING_REGEX.test(trimmed))
  ) {
    return null;
  }

  let kind: BlockKind = "paragraph";
  let headingLevel: 1 | 2 | 3 | undefined;

  const isNumberedHeading = isHeadingText(trimmed) && NUMBERED_HEADING_REGEX.test(trimmed);
  const isStandaloneHeading =
    isHeadingText(trimmed) &&
    STANDALONE_SECTION_REGEX.test(trimmed) &&
    avgFontSize >= bodyFontSize * 0.96;
  const isBoldSubheading =
    avgBoldRatio >= 0.8 &&
    avgFontSize >= bodyFontSize * 0.96 &&
    trimmed.length >= 3 &&
    trimmed.length < 85 &&
    lines.length <= 2 &&
    !SENTENCE_END_REGEX.test(trimmed) &&
    !TABLE_METRIC_HEADER_REGEX.test(trimmed) &&
    !/^(?:Method|Methods|Model|Models|Dataset|Datasets|Metric|Metrics|Setting|Settings|Baseline|Baselines)$/i.test(
      trimmed
    );

  const isTableHeaderToken =
    TABLE_METRIC_HEADER_REGEX.test(trimmed) ||
    /^(?:Method|Methods|Model|Models|Dataset|Datasets|Metric|Metrics|Setting|Settings|Baseline|Baselines)$/i.test(
      trimmed
    );

  const allMathLines = lines.every((l) => isDisplayMathLine(l, bodyFontSize, colLeftMargin));

  if (isCaptionText(trimmed)) {
    kind = "caption";
  } else if (
    allMathLines ||
    (avgMathRatio > 0.42 && trimmed.length < 150 && countGenuineProseWords(trimmed) <= 2)
  ) {
    kind = "math";
  } else if (isTableLikeLines(lines, trimmed)) {
    kind = "table";
  } else if (
    (!isTableHeaderToken && avgFontSize > bodyFontSize * 1.14 && trimmed.length < 180) ||
    (isNumberedHeading && lines.length <= 2 && avgFontSize >= bodyFontSize * 0.78) ||
    (!isTableHeaderToken && isStandaloneHeading && lines.length <= 2) ||
    isBoldSubheading
  ) {
    kind = "heading";
    if (avgFontSize > bodyFontSize * 1.32 || (pageNumber === 1 && yTop < 0.25 && avgFontSize > bodyFontSize * 1.18)) {
      headingLevel = 1;
    } else if (/^(?:[A-Z]|\d+)\.\d+\.\d+/.test(trimmed)) {
      headingLevel = 3;
    } else if (/^[IVX]{1,5}\.\s+[A-Z]{2,}/.test(trimmed) || /^[A-Z]\s+[A-Z][a-zA-Z]{2,}/.test(trimmed)) {
      headingLevel = 1;
    } else if (/^(?:[A-Z]|\d+)\.\d+|^[A-Z]\.\s+/.test(trimmed)) {
      headingLevel = 2;
    } else if (avgFontSize > bodyFontSize * 1.14 || /^(?:[IVX]+\.\s+|\d+\.?\s+|Abstract|Introduction|Related|Method|Experiment|Result|Discussion|Conclusion|References)/i.test(trimmed)) {
      headingLevel = 1;
    } else {
      headingLevel = 2;
    }
  }

  const isFootnote =
    kind === "paragraph" &&
    ((avgFontSize < bodyFontSize * 0.88 && yTop > 0.72) ||
      /^(?:[*†‡§]\s*\S|\d{1,2}[A-Z][a-z]+|\[\d+\]\s+|Manuscript\s+received|Digital\s+Object\s+Identifier|This\s+work\s+(?:was\s+supported|is\s+licensed)|Corresponding\s+author)/i.test(
        trimmed
      ) ||
      (yTop > 0.7 &&
        avgFontSize < bodyFontSize * 0.93 &&
        /\b(?:is\s+with|are\s+with|e-?mail:|university|institute)\b/i.test(trimmed)));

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
