import type { PDFDocumentProxy, TextItem } from "pdfjs-dist/types/src/display/api";
import type { OutlineItem } from "../types";

interface RawSpan {
  str: string;
  x: number; // normalized [0..1]
  y: number; // normalized [0..1] top-left
  w: number;
  h: number;
  fontSize: number;
  fontName: string;
  isBold: boolean;
  isMath: boolean;
}

interface DetectedLine {
  text: string;
  xMin: number;
  xMax: number;
  yTop: number;
  yBottom: number;
  fontSize: number;
  isBold: boolean;
  mathRatio: number;
  column: 0 | 1 | 2;
}

interface HeadingCandidate {
  title: string;
  pageNumber: number;
  level: 1 | 2 | 3;
  fontSize: number;
}

const MATH_FONT_RE = /(cmmi|cmsy|cmex|msbm|msam|eufm|math|symbol|stix|cambria.*math)/i;
const BOLD_FONT_RE = /(bold|bx\d|demi|semi|medium|heavy|black|heiti|simhei|msyhbd|pingfang.*sc.*semi|noto.*bold)/i;

// Lines that should never be treated as section headings
const CAPTION_RE = /^(?:Fig(?:ure)?\.?|Table|Tab\.?|Algorithm|Listing|Equation|Eq\.?|Theorem|Lemma|Proposition|Corollary|Definition|Proof|Remark|图|表|算法|定理|引理|定义)\s*\d*/i;
const TOC_DOT_LEADER_RE = /(?:\.{3,}|…{2,}|·{3,})\s*\d{1,4}\s*$/;
const URL_OR_EMAIL_RE = /(https?:\/\/|www\.|@[\w.-]+\.[a-z]{2,}|arxiv:\s*\d|doi:\s*10\.)/i;
const SENTENCE_END_RE = /[。！？!?;；,，:：]$/;

// Numbered section heading patterns (supports Arabic, Roman IEEE Small-Caps, IEEE Letter subsections, and CJK)
const LEVEL3_NUM_RE = /^(?:[A-Z]|\d{1,2})\.\d{1,2}\.\d{1,2}\.?\s+\S+/;
const LEVEL2_NUM_RE =
  /^(?:(?:[A-Z]|\d{1,2})\.\d{1,2}\.?\s+\S+|[A-Z]\.\s+[A-Z][A-Za-z0-9-]{2,}(?:\s+\S+){0,9}|（[一二三四五六七八九十]+）\s*\S+|\([一二三四五六七八九十]+\)\s*\S+)/;
const LEVEL1_NUM_RE =
  /^(?:(?:Chapter|CHAPTER|Part|PART|Section|SECTION|Appendix|APPENDIX)\s+[A-Z0-9IVX]+(?:[\s.:：-]+\S.*)?|第[一二三四五六七八九十百零\d]+[章部分篇]\s*\S*|[一二三四五六七八九十]+、\s*\S+|[IVX]{1,5}\.\s+[A-Z][\w\s,&:/-]{1,80}|\d{1,2}\.?\s+(?:[A-Z\u4e00-\u9fff][\S ]{1,80}))$/;
const IEEE_ROMAN_L1_RE = /^[IVX]{1,5}\.\s+[A-Z][A-Z\s,&:/-]{2,80}$/;

// Standard unnumbered academic / thesis section titles
const STANDARD_L1_RE =
  /^(?:abstract|introduction|related\s+work|literature\s+review|background|preliminaries|problem\s+(?:statement|formulation|setup)|method(?:ology|s)?|approach|proposed\s+(?:method|approach|framework)|framework|architecture|model|implementation(?:\s+details)?|experiments?|experimental\s+(?:setup|results|evaluation)|evaluation|results?(?:\s+and\s+discussion)?|ablation\s+stud(?:y|ies)|analysis|discussion|limitations?|broader\s+impact|ethics\s+statement|conclusion(?:s)?(?:\s+and\s+future\s+work)?|future\s+work|acknowledgm?ents?|references|bibliography|appendix|supplementary\s+material|摘要|目录|引言|绪论|研究背景|相关工作|文献综述|理论基础|研究方法|系统设计|方法介绍|模型架构|实验设计|实验与分析|实验结果|结果与讨论|讨论|局限性|结论|总结与展望|展望|致谢|参考文献|附录)$/i;

function isTextItem(item: unknown): item is TextItem {
  return (
    typeof item === "object" &&
    item !== null &&
    "str" in item &&
    "transform" in item
  );
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function extractPageSpans(
  items: unknown[],
  pageWidth: number,
  pageHeight: number
): RawSpan[] {
  const spans: RawSpan[] = [];
  for (const raw of items) {
    if (!isTextItem(raw)) continue;
    const str = raw.str;
    if (!str || !str.trim()) continue;

    const [a, b, , d, tx, ty] = raw.transform;
    // Skip rotated text (e.g. arXiv margin stamp)
    if (Math.abs(b) > Math.abs(a) * 0.5 && Math.abs(b) > 1) continue;

    const fontSize = Math.max(Math.hypot(a, b), Math.abs(d), raw.height || 8);
    const x = tx / pageWidth;
    const w = Math.max(raw.width / pageWidth, 0.002);
    const h = fontSize / pageHeight;
    const y = 1 - (ty + fontSize * 0.85) / pageHeight;

    // Filter running header/footer strips
    if (y < 0.045 || y + h > 0.948) continue;
    if ((y < 0.068 || y > 0.912) && /^\d{1,4}$/.test(str.trim())) continue;

    const fontName = raw.fontName || "";
    const isMath =
      MATH_FONT_RE.test(fontName) || /[∑∫∏√∞≈≠≤≥∈∉∀∃∂∇]/.test(str);
    const isBold = BOLD_FONT_RE.test(fontName);

    spans.push({
      str,
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
      w: Math.min(1 - Math.max(0, x), w),
      h: Math.max(0.005, h),
      fontSize,
      fontName,
      isBold,
      isMath,
    });
  }
  return spans;
}

function detectTwoColumnGutter(spans: RawSpan[]): number | null {
  if (spans.length < 10) return null;

  const bucketHeight = 0.014;
  const buckets = new Map<number, RawSpan[]>();
  for (const s of spans) {
    const key = Math.floor((s.y + s.h * 0.5) / bucketHeight);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(s);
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

    for (const rowSpans of buckets.values()) {
      let hasLeft = false;
      let hasRight = false;
      let crosses = false;
      let leftMax = 0;
      let rightMin = 1;

      for (const s of rowSpans) {
        const xEnd = s.x + s.w;
        if (s.x < gx - 0.005 && xEnd > gx + 0.005) {
          crosses = true;
        } else if (s.x + s.w * 0.5 < gx) {
          hasLeft = true;
          leftWords++;
          if (xEnd > leftMax) leftMax = xEnd;
        } else {
          hasRight = true;
          rightWords++;
          if (s.x < rightMin) rightMin = s.x;
        }
      }

      if (crosses) {
        crossRows++;
      } else if (hasLeft && hasRight && rightMin - leftMax >= 0.017) {
        splitRows++;
        gapSum += Math.min(gx - leftMax, rightMin - gx);
      }
    }

    const total = leftWords + rightWords;
    if (total < 10) continue;
    if (leftWords <= total * 0.18 || rightWords <= total * 0.18) continue;

    const score = splitRows * 3 - crossRows;
    if (score > bestScore || (score === bestScore && gapSum > bestGapSum)) {
      bestScore = score;
      bestGapSum = gapSum;
      bestSplitRows = splitRows;
      bestGutter = gx;
    }
  }

  if (bestSplitRows < 6) return null;

  let finalCross = 0;
  for (const rowSpans of buckets.values()) {
    if (rowSpans.some((s) => s.x < bestGutter - 0.005 && s.x + s.w > bestGutter + 0.005)) {
      finalCross++;
    }
  }
  const splitRatio = bestSplitRows / Math.max(1, bestSplitRows + finalCross);
  return splitRatio >= 0.45 ? bestGutter : null;
}

function buildLine(spans: RawSpan[], column: 0 | 1 | 2): DetectedLine {
  let text = "";
  let totalChars = 0;
  let boldChars = 0;
  let mathChars = 0;
  let weightedFontSize = 0;

  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    if (i > 0) {
      const prev = spans[i - 1];
      const gap = s.x - (prev.x + prev.w);
      const spaceThreshold = Math.max(0.0025, prev.h * 0.14);
      if (gap > spaceThreshold && !text.endsWith(" ") && !s.str.startsWith(" ")) {
        text += " ";
      }
    }
    text += s.str;
    const len = s.str.trim().length || 1;
    totalChars += len;
    if (s.isBold) boldChars += len;
    if (s.isMath) mathChars += len;
    weightedFontSize += s.fontSize * len;
  }

  return {
    text: text.replace(/\s+/g, " ").trim(),
    xMin: Math.min(...spans.map((s) => s.x)),
    xMax: Math.max(...spans.map((s) => s.x + s.w)),
    yTop: Math.min(...spans.map((s) => s.y)),
    yBottom: Math.max(...spans.map((s) => s.y + s.h)),
    fontSize: totalChars > 0 ? weightedFontSize / totalChars : spans[0].fontSize,
    isBold: totalChars > 0 && boldChars / totalChars >= 0.6,
    mathRatio: totalChars > 0 ? mathChars / totalChars : 0,
    column,
  };
}

function groupSpansIntoOrderedLines(spans: RawSpan[]): DetectedLine[] {
  if (spans.length === 0) return [];
  const gutterX = detectTwoColumnGutter(spans);
  const twoCol = gutterX !== null;
  const gx = gutterX ?? 0.5;
  const spanColumnSide = (s: RawSpan): 0 | 1 | 2 => {
    if (!twoCol) return 0;
    if (s.x < gx - 0.015 && s.x + s.w > gx + 0.015) return 0;
    return s.x + s.w * 0.5 < gx ? 1 : 2;
  };

  const sorted = [...spans].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Array<{ side: 0 | 1 | 2; spans: RawSpan[] }> = [];

  for (const span of sorted) {
    const spanMidY = span.y + span.h * 0.5;
    const sSide = spanColumnSide(span);
    let placed = false;
    for (let i = rows.length - 1; i >= Math.max(0, rows.length - 14); i--) {
      if (twoCol && rows[i].side !== sSide) continue;
      const ref = rows[i].spans[0];
      const refMidY = ref.y + ref.h * 0.5;
      const yTol = Math.max(ref.h, span.h) * 0.55;
      if (Math.abs(spanMidY - refMidY) <= yTol) {
        rows[i].spans.push(span);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push({ side: sSide, spans: [span] });
  }

  const lines: DetectedLine[] = [];
  for (const entry of rows) {
    const row = entry.spans;
    row.sort((a, b) => a.x - b.x);
    if (!twoCol || entry.side === 0) {
      lines.push(buildLine(row, 0));
    } else if (entry.side === 1) {
      const width = Math.max(...row.map((s) => s.x + s.w)) - row[0].x;
      lines.push(buildLine(row, width > 0.52 ? 0 : 1));
    } else {
      lines.push(buildLine(row, 2));
    }
  }

  if (!twoCol) {
    return lines.sort((a, b) => a.yTop - b.yTop);
  }

  // Band-based XY-cut reading order
  const fullLines = lines.filter((l) => l.column === 0).sort((a, b) => a.yTop - b.yTop);
  const colLines = lines.filter((l) => l.column === 1 || l.column === 2);
  if (fullLines.length === 0) {
    return [
      ...colLines.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop),
      ...colLines.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop),
    ];
  }

  const ordered: DetectedLine[] = [];
  let bandStartY = -Infinity;
  for (const fl of fullLines) {
    const bandCols = colLines.filter((l) => l.yTop >= bandStartY && l.yTop < fl.yTop - 0.002);
    if (bandCols.length > 0) {
      ordered.push(
        ...bandCols.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop),
        ...bandCols.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop)
      );
    }
    ordered.push(fl);
    bandStartY = fl.yTop - 0.002;
  }
  const tailCols = colLines.filter((l) => l.yTop >= bandStartY);
  if (tailCols.length > 0) {
    ordered.push(
      ...tailCols.filter((l) => l.column === 1).sort((a, b) => a.yTop - b.yTop),
      ...tailCols.filter((l) => l.column === 2).sort((a, b) => a.yTop - b.yTop)
    );
  }
  return ordered;
}

function estimateBodyFontSize(pageLineSets: DetectedLine[][]): number {
  const buckets = new Map<number, number>();
  for (const lines of pageLineSets) {
    for (const line of lines) {
      if (line.text.length < 15) continue;
      // Round font size to 0.5pt buckets, weighted by character length
      const bucket = Math.round(line.fontSize * 2) / 2;
      buckets.set(bucket, (buckets.get(bucket) || 0) + line.text.length);
    }
  }
  let bestSize = 10;
  let bestWeight = -1;
  for (const [size, weight] of buckets.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight;
      bestSize = size;
    }
  }
  return bestSize;
}

function classifyHeading(
  line: DetectedLine,
  prevLine: DetectedLine | null,
  bodyFontSize: number,
  pageNumber: number
): 1 | 2 | 3 | null {
  const text = line.text.trim();
  if (text.length < 2 || text.length > 105) return null;

  // Reject noise
  if (TOC_DOT_LEADER_RE.test(text)) return null;
  if (URL_OR_EMAIL_RE.test(text)) return null;
  if (CAPTION_RE.test(text)) return null;
  if (line.mathRatio > 0.35) return null;
  if (/^[\d\s.,\-–—()[\]%+=/*<>]+$/.test(text)) return null;
  if (SENTENCE_END_RE.test(text)) return null;
  // Reject normal sentences / numbered list items ending with a period
  if (text.endsWith(".")) return null;
  // Reject bibliography entries like "[1] Author..."
  if (/^\[\d+\]/.test(text)) return null;

  // Skip page 1 top title/author/affiliation area unless it matches a real section heading
  const isPage1TopMeta = pageNumber === 1 && line.yTop < 0.36;

  const sizeRatio = line.fontSize / Math.max(bodyFontSize, 6);
  const hasVerticalGap =
    !prevLine ||
    prevLine.column !== line.column ||
    line.yTop - prevLine.yBottom > Math.max(prevLine.yBottom - prevLine.yTop, 0.01) * 0.45;

  // 1. Standard academic / thesis unnumbered headings (Abstract, Introduction, 摘要, 参考文献...)
  // Require sizeRatio >= 1.02 or bold + sizeRatio >= 0.98 + clear vertical gap to reject small table headers like "Methods"
  if (STANDARD_L1_RE.test(text)) {
    if (hasVerticalGap && sizeRatio >= 0.98 && (sizeRatio >= 1.05 || line.isBold)) {
      return 1;
    }
  }

  // 2. Explicit numbered hierarchy (3-level -> 2-level -> 1-level)
  if (LEVEL3_NUM_RE.test(text)) {
    if (sizeRatio >= 0.95 && (sizeRatio >= 1.02 || line.isBold || hasVerticalGap)) {
      return 3;
    }
  }

  if (LEVEL2_NUM_RE.test(text)) {
    // Guard IEEE letter subsection "A. Title" against author names like "A. Vaswani, N. Shazeer"
    if (/^[A-Z]\.\s+/.test(text) && (text.includes(",") || /\band\b/i.test(text))) {
      return null;
    }
    if (sizeRatio >= 0.94 && (sizeRatio >= 1.02 || line.isBold || hasVerticalGap)) {
      return 2;
    }
  }

  // IEEE Small-Caps Roman numeral L1 headings (e.g. "I. INTRODUCTION", weighted sizeRatio ~0.82 due to small-caps)
  if (IEEE_ROMAN_L1_RE.test(text)) {
    if (sizeRatio >= 0.78 && hasVerticalGap) {
      return 1;
    }
  }

  if (LEVEL1_NUM_RE.test(text)) {
    // Guard against numbered list items in body text: require prominence or clear vertical separation
    // and avoid long lowercase-heavy sentences
    const looksLikeSentence = text.length > 68 && /\b(the|that|which|where|because|however|therefore)\b/i.test(text);
    if (!looksLikeSentence && sizeRatio >= 0.98 && (sizeRatio >= 1.06 || line.isBold || hasVerticalGap)) {
      return 1;
    }
  }

  // 3. Visual prominence fallback (for unnumbered headings with clearly larger font size)
  if (!isPage1TopMeta && hasVerticalGap && text.length <= 75) {
    // Avoid catching single-word table headers, plot axis labels (e.g. "Input-Input Layer5"), or short codes
    const hasLettersOrCJK = /[A-Za-z\u4e00-\u9fff]{2,}/.test(text);
    const looksLikePlotLabel = /\b[A-Za-z]+\d+\b/.test(text) || /^([A-Za-z]+)-\1\b/i.test(text);
    if (hasLettersOrCJK && !looksLikePlotLabel) {
      if (sizeRatio >= 1.32) return 1;
      if (sizeRatio >= 1.16 && (line.isBold || text.length <= 55)) return 2;
    }
  }

  return null;
}

function buildOutlineTree(candidates: HeadingCandidate[]): OutlineItem[] {
  const roots: OutlineItem[] = [];
  const stack: Array<{ level: number; node: OutlineItem }> = [];

  for (const c of candidates) {
    const node: OutlineItem = {
      title: c.title,
      pageNumber: c.pageNumber,
      items: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].level >= c.level) {
      stack.pop();
    }

    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].node.items.push(node);
    }
    stack.push({ level: c.level, node });
  }

  return roots;
}

/**
 * Automatically detects a hierarchical Table of Contents from a PDF's text layer
 * when the PDF does not contain embedded bookmarks/outline.
 */
export async function detectOutlineFromPdf(
  pdfDoc: PDFDocumentProxy,
  options?: { signal?: AbortSignal; maxPages?: number }
): Promise<OutlineItem[]> {
  const signal = options?.signal;
  const maxPages = Math.min(pdfDoc.numPages, options?.maxPages ?? 250);
  if (maxPages <= 0) return [];

  // Step 1: Sample up to 12 evenly distributed pages to calibrate global body font size
  const sampleCount = Math.min(maxPages, 12);
  const sampleIndices = new Set<number>();
  for (let i = 0; i < sampleCount; i++) {
    const p = Math.max(1, Math.min(maxPages, Math.round(1 + (i * (maxPages - 1)) / Math.max(1, sampleCount - 1))));
    sampleIndices.add(p);
  }

  const pageLinesCache = new Map<number, DetectedLine[]>();
  const sampleLineSets: DetectedLine[][] = [];

  for (const pageNum of sampleIndices) {
    if (signal?.aborted) return [];
    try {
      const page = await pdfDoc.getPage(pageNum);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const spans = extractPageSpans(tc.items, vp.width, vp.height);
      const lines = groupSpansIntoOrderedLines(spans);
      pageLinesCache.set(pageNum, lines);
      sampleLineSets.push(lines);
    } catch {
      // Skip unreadable page
    }
  }

  const bodyFontSize = estimateBodyFontSize(sampleLineSets);

  // Step 2: Scan all pages (reusing cached sample pages) and collect heading candidates
  const rawCandidates: HeadingCandidate[] = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    if (signal?.aborted) return [];

    let lines = pageLinesCache.get(pageNum);
    if (!lines) {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        const spans = extractPageSpans(tc.items, vp.width, vp.height);
        lines = groupSpansIntoOrderedLines(spans);
      } catch {
        continue;
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const prevLine = i > 0 ? lines[i - 1] : null;
      const level = classifyHeading(line, prevLine, bodyFontSize, pageNum);
      if (level !== null) {
        // Merge a wrapped second line if it has the same fontSize, same column, and very tight spacing
        let title = line.text;
        const nextLine = i + 1 < lines.length ? lines[i + 1] : null;
        if (
          nextLine &&
          nextLine.column === line.column &&
          Math.abs(nextLine.fontSize - line.fontSize) <= 0.6 &&
          nextLine.yTop - line.yBottom <= Math.max(line.yBottom - line.yTop, 0.01) * 0.45 &&
          classifyHeading(nextLine, line, bodyFontSize, pageNum) === null &&
          !SENTENCE_END_RE.test(nextLine.text) &&
          !CAPTION_RE.test(nextLine.text) &&
          title.length + nextLine.text.length <= 105 &&
          line.fontSize >= bodyFontSize * 1.12
        ) {
          title = `${title} ${nextLine.text}`.replace(/\s+/g, " ").trim();
          i++;
        }

        rawCandidates.push({
          title,
          pageNumber: pageNum,
          level,
          fontSize: line.fontSize,
        });
      }
    }

    // Yield periodically to keep scrolling/rendering smooth
    if (pageNum % 8 === 0) {
      await yieldToMain();
    }
  }

  if (signal?.aborted) return [];

  // Step 3: Filter out running headers that slipped past margin check (exact same title on >= 3 distinct pages)
  const titlePages = new Map<string, Set<number>>();
  for (const c of rawCandidates) {
    const key = c.title.toLowerCase();
    if (!titlePages.has(key)) titlePages.set(key, new Set());
    titlePages.get(key)!.add(c.pageNumber);
  }

  const filtered = rawCandidates.filter((c) => {
    const pages = titlePages.get(c.title.toLowerCase());
    if (pages && pages.size >= 3) return false;
    return true;
  });

  // Deduplicate immediate consecutive duplicates
  const deduped: HeadingCandidate[] = [];
  for (const c of filtered) {
    const last = deduped[deduped.length - 1];
    if (last && last.title.toLowerCase() === c.title.toLowerCase() && last.pageNumber === c.pageNumber) {
      continue;
    }
    deduped.push(c);
  }

  return buildOutlineTree(deduped);
}
