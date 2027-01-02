import type { OutlineItem, ParagraphBlock } from "../types";
import { normalizeArchivePath } from "./archiveExtract";

export interface ParsedLatexDocument {
  mainFile: string;
  title: string;
  pages: Record<number, ParagraphBlock[]>;
  rawPageLatex: Record<number, string>;
  numPages: number;
  outline: OutlineItem[];
  /** blockId -> resolved archive file keys for figure assets */
  figureAssetRefs: Record<string, string[]>;
  stats: {
    texFiles: number;
    figureCount: number;
    tableCount: number;
    mathCount: number;
    citationCount: number;
  };
}

interface RawBlock {
  kind: ParagraphBlock["kind"];
  text: string;
  rawLatex: string;
  align?: "left" | "center";
  headingLevel?: 1 | 2 | 3;
  isFootnote?: boolean;
  figurePosition?: "above" | "below";
  assetRefs?: string[];
  tableMarkdown?: string;
}

interface BibEntry {
  key: string;
  raw: string;
  text: string;
}

interface BalancedResult {
  content: string;
  end: number; // index right after closing brace/bracket
}

const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif", ".pdf"];

const DISPLAY_MATH_ENVS = new Set([
  "equation",
  "equation*",
  "align",
  "align*",
  "alignat",
  "alignat*",
  "gather",
  "gather*",
  "multline",
  "multline*",
  "eqnarray",
  "eqnarray*",
  "flalign",
  "flalign*",
  "math",
  "displaymath",
]);

const FIGURE_ENVS = new Set(["figure", "figure*", "wrapfigure", "SCfigure"]);
const TABLE_ENVS = new Set(["table", "table*", "wraptable", "SCtable"]);
const LIST_ENVS = new Set(["itemize", "enumerate", "description"]);
const CALLOUT_ENVS = new Set([
  "theorem",
  "lemma",
  "proposition",
  "corollary",
  "definition",
  "remark",
  "assumption",
  "example",
  "proof",
  "algorithm",
  "algorithmic",
]);

const CALLOUT_TITLES: Record<string, string> = {
  theorem: "Theorem",
  lemma: "Lemma",
  proposition: "Proposition",
  corollary: "Corollary",
  definition: "Definition",
  remark: "Remark",
  assumption: "Assumption",
  example: "Example",
  proof: "Proof",
  algorithm: "Algorithm",
  algorithmic: "Algorithm",
};

const KNOWN_LATEX_SKIP_COMMANDS = new Set([
  "label",
  "index",
  "pagestyle",
  "thispagestyle",
  "bibliographystyle",
  "bibliography",
  "addbibresource",
  "centering",
  "raggedright",
  "raggedleft",
  "small",
  "footnotesize",
  "scriptsize",
  "tiny",
  "normalsize",
  "large",
  "Large",
  "LARGE",
  "huge",
  "Huge",
  "noindent",
  "indent",
  "medskip",
  "smallskip",
  "bigskip",
  "vspace",
  "hspace",
  "vspace*",
  "hspace*",
  "newpage",
  "clearpage",
  "cleardoublepage",
  "pagebreak",
  "linebreak",
  "allowdisplaybreaks",
  "setlength",
  "addtolength",
  "setcounter",
  "addtocounter",
  "maketitle",
  "tableofcontents",
  "listoffigures",
  "listoftables",
  "frontmatter",
  "mainmatter",
  "backmatter",
  "floatbarrier",
  "FloatBarrier",
  "balance",
  "flushend",
  "onecolumn",
  "twocolumn",
  "icmltitle",
  "icmlsetsymbol",
  "icmlkeywords",
  "printAffiliationsAndNotice",
  "pageref",
  "hrule",
  "vfill",
  "hfill",
  "relax",
  "strut",
  "phantom",
  "hphantom",
  "vphantom",
]);

function decodeText(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return utf8.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function getDirName(filePath: string): string {
  const norm = normalizeArchivePath(filePath);
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? "" : norm.slice(0, idx);
}

function joinPosix(dir: string, rel: string): string {
  const combined = dir ? `${dir}/${rel}` : rel;
  const parts = normalizeArchivePath(combined).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length > 0) out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

function countBackslashesBefore(src: string, idx: number): number {
  let count = 0;
  let i = idx - 1;
  while (i >= 0 && src[i] === "\\") {
    count++;
    i--;
  }
  return count;
}

function isEscaped(src: string, idx: number): boolean {
  return countBackslashesBefore(src, idx) % 2 === 1;
}

/**
 * Strips unescaped `%` comments to end of line while preserving `\%`, `\\\%`,
 * and skipping content inside `\begin{verbatim}...\end{verbatim}` or `\begin{comment}...\end{comment}`.
 */
export function stripLatexComments(src: string): string {
  const lines = src.split("\n");
  const out: string[] = [];
  let inCommentEnv = false;
  let inVerbatim = false;

  for (const line of lines) {
    if (inCommentEnv) {
      if (/\\end\{comment\}/.test(line)) inCommentEnv = false;
      continue;
    }
    if (!inVerbatim && /\\begin\{comment\}/.test(line)) {
      inCommentEnv = true;
      continue;
    }
    if (inVerbatim) {
      out.push(line);
      if (/\\end\{(verbatim|lstlisting|minted)\}/.test(line)) inVerbatim = false;
      continue;
    }
    if (/\\begin\{(verbatim|lstlisting|minted)\}/.test(line)) {
      inVerbatim = true;
      out.push(line);
      continue;
    }

    let cut = -1;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === "%" && !isEscaped(line, i)) {
        cut = i;
        break;
      }
    }
    out.push(cut === -1 ? line : line.slice(0, cut));
  }

  // Strip simple \iffalse ... \fi blocks (nested-safe)
  return stripIfFalseBlocks(out.join("\n"));
}

function stripIfFalseBlocks(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const idx = src.indexOf("\\iffalse", i);
    if (idx === -1) {
      out += src.slice(i);
      break;
    }
    // Make sure \iffalse is not a prefix of another command name
    const nextChar = src[idx + 8] || "";
    if (/[a-zA-Z]/.test(nextChar) || isEscaped(src, idx)) {
      out += src.slice(i, idx + 8);
      i = idx + 8;
      continue;
    }
    out += src.slice(i, idx);

    let depth = 1;
    let j = idx + 8;
    let elsePos = -1;
    while (j < src.length && depth > 0) {
      if (src[j] === "\\" && !isEscaped(src, j)) {
        const m = src.slice(j).match(/^\\(if[a-zA-Z]+|else|fi)(?![a-zA-Z])/);
        if (m) {
          const tok = m[1];
          if (tok.startsWith("if")) {
            depth++;
          } else if (tok === "fi") {
            depth--;
            if (depth === 0) {
              if (elsePos !== -1) {
                out += src.slice(elsePos + 5, j);
              }
              j += tok.length + 1;
              break;
            }
          } else if (tok === "else" && depth === 1 && elsePos === -1) {
            elsePos = j;
          }
          j += tok.length + 1;
          continue;
        }
      }
      j++;
    }
    i = j;
  }
  return out;
}

function skipWhitespace(src: string, idx: number): number {
  let i = idx;
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
}

function readBalancedGroup(
  src: string,
  idx: number,
  openChar = "{",
  closeChar = "}"
): BalancedResult | null {
  const start = skipWhitespace(src, idx);
  if (src[start] !== openChar) return null;
  let depth = 1;
  let i = start + 1;
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) depth--;
    i++;
  }
  if (depth !== 0) return null;
  return { content: src.slice(start + 1, i - 1), end: i };
}

function readOptionalGroup(src: string, idx: number): BalancedResult | null {
  return readBalancedGroup(src, idx, "[", "]");
}

function findMatchingEndEnv(src: string, startIdx: number, envName: string): number {
  const escaped = envName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tokenRe = new RegExp(`\\\\(begin|end)\\s*\\{${escaped}\\}`, "g");
  tokenRe.lastIndex = startIdx;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(src)) !== null) {
    if (isEscaped(src, m.index)) continue;
    if (m[1] === "begin") depth++;
    else {
      depth--;
      if (depth === 0) return m.index;
    }
  }
  return -1;
}

function detectMainTexFile(
  files: Map<string, Uint8Array>,
  preferredMainFile?: string
): string {
  const texEntries = Array.from(files.keys()).filter((k) =>
    k.toLowerCase().endsWith(".tex")
  );
  if (texEntries.length === 0) {
    throw new Error("未在导入的文件/压缩包中找到任何 `.tex` 源码文件");
  }

  if (preferredMainFile) {
    const normPref = normalizeArchivePath(preferredMainFile);
    if (files.has(normPref)) return normPref;
  }

  if (texEntries.length === 1) return texEntries[0];

  let bestFile = texEntries[0];
  let bestScore = -Infinity;

  for (const path of texEntries) {
    const raw = stripLatexComments(decodeText(files.get(path)!));
    const base = path.split("/").pop()!.toLowerCase();
    const depth = path.split("/").length - 1;
    let score = 0;

    if (/\\documentclass\b/.test(raw)) score += 100;
    if (/\\begin\{document\}/.test(raw)) score += 100;
    if (/\\end\{document\}/.test(raw)) score += 40;
    if (/\\title\s*[\[{]/.test(raw)) score += 20;
    if (/\\begin\{abstract\}/.test(raw)) score += 15;
    if (/^(main|paper|ms|article|manuscript|draft)\.tex$/.test(base)) score += 25;
    if (/^(supp|supplement|supplementary|appendix|rebuttal)/.test(base)) score -= 45;
    const sectionCount = (raw.match(/\\(?:sub)*section\*?\s*[\[{]/g) || []).length;
    score += Math.min(30, sectionCount * 3);
    const inputCount = (raw.match(/\\(?:input|include|subfile)\s*\{/g) || []).length;
    score += Math.min(25, inputCount * 4);
    score -= depth * 8;
    score += Math.min(20, raw.length / 2000);

    if (score > bestScore) {
      bestScore = score;
      bestFile = path;
    }
  }

  return bestFile;
}

function resolveTexPath(
  files: Map<string, Uint8Array>,
  currentFile: string,
  rootDir: string,
  targetRaw: string
): string | null {
  const clean = targetRaw.trim().replace(/^["']|["']$/g, "");
  if (!clean) return null;

  const currentDir = getDirName(currentFile);
  const candidates = [
    joinPosix(currentDir, clean),
    joinPosix(rootDir, clean),
    normalizeArchivePath(clean),
  ];

  const expanded: string[] = [];
  for (const c of candidates) {
    expanded.push(c);
    if (!c.toLowerCase().endsWith(".tex")) expanded.push(`${c}.tex`);
  }

  for (const c of expanded) {
    if (files.has(c)) return c;
  }

  // Case-insensitive fallback
  const lowerMap = new Map<string, string>();
  for (const k of files.keys()) lowerMap.set(k.toLowerCase(), k);
  for (const c of expanded) {
    const found = lowerMap.get(c.toLowerCase());
    if (found) return found;
  }
  return null;
}

function expandTexIncludes(
  files: Map<string, Uint8Array>,
  currentFile: string,
  rootDir: string,
  visited: Set<string>,
  depth: number,
  includedTexFiles: Set<string>
): string {
  if (depth > 12 || visited.has(currentFile)) return "";
  const bytes = files.get(currentFile);
  if (!bytes) return "";

  visited.add(currentFile);
  includedTexFiles.add(currentFile);

  let content = stripLatexComments(decodeText(bytes));

  // Replace \input{...}, \include{...}, \subfile{...} and \input foo (bare form)
  // Word boundary (?![a-zA-Z]) prevents matching \includegraphics!
  const re = /\\(input|include|subfile)(?![a-zA-Z])\s*(?:\{([^}]+)\}|([^\s%{}]+))/g;
  content = content.replace(re, (full, cmd: string, braced?: string, bare?: string) => {
    const target = (braced ?? bare ?? "").trim();
    if (!target || target.includes("#")) return full;
    const resolved = resolveTexPath(files, currentFile, rootDir, target);
    if (!resolved || !resolved.toLowerCase().endsWith(".tex")) return "";
    const inner = expandTexIncludes(
      files,
      resolved,
      rootDir,
      new Set(visited),
      depth + 1,
      includedTexFiles
    );
    // Strip \begin{document}..\end{document} if \subfile was used
    if (cmd === "subfile") {
      const bm = inner.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
      return bm ? bm[1] : inner;
    }
    return `\n${inner}\n`;
  });

  return content;
}

function extractGraphicsPaths(preamble: string): string[] {
  const paths: string[] = [];
  let idx = 0;
  while ((idx = preamble.indexOf("\\graphicspath", idx)) !== -1) {
    const outer = readBalancedGroup(preamble, idx + 13);
    if (!outer) {
      idx += 13;
      continue;
    }
    let p = 0;
    while (p < outer.content.length) {
      const inner = readBalancedGroup(outer.content, p);
      if (!inner) break;
      const dir = normalizeArchivePath(inner.content.trim());
      if (dir) paths.push(dir.replace(/\/+$/, ""));
      p = inner.end;
    }
    idx = outer.end;
  }
  return paths;
}

function resolveImagePath(
  files: Map<string, Uint8Array>,
  rootDir: string,
  graphicsPaths: string[],
  targetRaw: string
): string | null {
  const clean = targetRaw.trim().replace(/^["']|["']$/g, "");
  if (!clean) return null;

  const baseDirs = new Set<string>([rootDir, "", ...graphicsPaths]);
  for (const gp of graphicsPaths) {
    if (rootDir) baseDirs.add(joinPosix(rootDir, gp));
  }

  const candidateBases: string[] = [];
  for (const d of baseDirs) {
    candidateBases.push(joinPosix(d, clean));
  }
  candidateBases.push(normalizeArchivePath(clean));

  const lowerMap = new Map<string, string>();
  for (const k of files.keys()) lowerMap.set(k.toLowerCase(), k);

  for (const base of candidateBases) {
    if (files.has(base)) return base;
    const exactLower = lowerMap.get(base.toLowerCase());
    if (exactLower) return exactLower;

    // Try standard extensions in preferred raster-then-vector order
    for (const ext of IMAGE_EXTS) {
      const withExt = `${base}${ext}`;
      if (files.has(withExt)) return withExt;
      const ci = lowerMap.get(withExt.toLowerCase());
      if (ci) return ci;
    }
  }

  return null;
}

function collectZeroArgMacros(preamble: string): Map<string, string> {
  const macros = new Map<string, string>();
  const skipNames = new Set([
    "title",
    "author",
    "date",
    "abstract",
    "section",
    "subsection",
    "subsubsection",
    "paragraph",
    "figure",
    "table",
    "equation",
    "align",
    "cite",
    "ref",
    "label",
    "includegraphics",
    "input",
    "include",
    "textbf",
    "textit",
    "emph",
    "texttt",
    "url",
    "href",
    "caption",
    "item",
    "begin",
    "end",
    "frac",
    "sqrt",
    "sum",
    "prod",
    "int",
    "left",
    "right",
    "mathbb",
    "mathcal",
    "mathrm",
    "mathbf",
    "bm",
  ]);

  let i = 0;
  const cmdRe = /\\(newcommand|renewcommand|providecommand)\*?\s*/g;
  let m: RegExpExecArray | null;
  while ((m = cmdRe.exec(preamble)) !== null) {
    let pos = skipWhitespace(preamble, m.index + m[0].length);
    let name = "";
    if (preamble[pos] === "{") {
      const g = readBalancedGroup(preamble, pos);
      if (!g) continue;
      name = g.content.trim().replace(/^\\/, "");
      pos = g.end;
    } else if (preamble[pos] === "\\") {
      const nm = preamble.slice(pos + 1).match(/^[a-zA-Z]+/);
      if (!nm) continue;
      name = nm[0];
      pos += 1 + name.length;
    }
    if (!name || skipNames.has(name)) continue;

    pos = skipWhitespace(preamble, pos);
    // Skip macros taking arguments ([1], [2], ...)
    if (preamble[pos] === "[") continue;
    const body = readBalancedGroup(preamble, pos);
    if (!body || body.content.length > 180) continue;
    if (body.content.includes("#")) continue;
    macros.set(name, body.content.trim());
    i = body.end;
    if (i > cmdRe.lastIndex) cmdRe.lastIndex = i;
  }

  // \DeclareMathOperator{\name}{text}
  const mathOpRe = /\\DeclareMathOperator\*?\s*\{\\([a-zA-Z]+)\}\s*/g;
  while ((m = mathOpRe.exec(preamble)) !== null) {
    const name = m[1];
    if (skipNames.has(name)) continue;
    const body = readBalancedGroup(preamble, m.index + m[0].length);
    if (body) {
      macros.set(name, `\\operatorname{${body.content.trim()}}`);
    }
  }

  // Simple \def\foo{bar} (0-arg only)
  const defRe = /\\def\\([a-zA-Z]+)\s*\{/g;
  while ((m = defRe.exec(preamble)) !== null) {
    const name = m[1];
    if (skipNames.has(name) || macros.has(name)) continue;
    const body = readBalancedGroup(preamble, m.index + m[0].length - 1);
    if (body && body.content.length <= 160 && !body.content.includes("#")) {
      macros.set(name, body.content.trim());
    }
  }

  return macros;
}

function expandZeroArgMacros(src: string, macros: Map<string, string>): string {
  if (macros.size === 0) return src;
  const keys = Array.from(macros.keys()).sort((a, b) => b.length - a.length);
  // Build fast single-pass regex
  const re = new RegExp(`\\\\(${keys.join("|")})(?![a-zA-Z])`, "g");
  let out = src;
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    out = out.replace(re, (full, name: string, offset: number, str: string) => {
      if (isEscaped(str, offset)) return full;
      const rep = macros.get(name);
      if (rep === undefined || rep === full) return full;
      changed = true;
      return rep;
    });
    if (!changed) break;
  }
  return out;
}

function parseBibFiles(files: Map<string, Uint8Array>): Map<string, BibEntry> {
  const bibMap = new Map<string, BibEntry>();

  for (const [path, bytes] of files.entries()) {
    const lower = path.toLowerCase();
    if (!lower.endsWith(".bib") && !lower.endsWith(".bbl")) continue;
    const content = decodeText(bytes);

    if (lower.endsWith(".bib")) {
      const entryRe = /@\w+\s*\{\s*([^,\s]+)\s*,/g;
      let m: RegExpExecArray | null;
      while ((m = entryRe.exec(content)) !== null) {
        const key = m[1].trim();
        const openBrace = content.indexOf("{", m.index);
        const body = readBalancedGroup(content, openBrace);
        if (!body) continue;

        const fieldVal = (field: string): string => {
          const fre = new RegExp(`\\b${field}\\s*=\\s*`, "i");
          const fm = fre.exec(body.content);
          if (!fm) return "";
          const p = skipWhitespace(body.content, fm.index + fm[0].length);
          if (body.content[p] === "{") {
            return readBalancedGroup(body.content, p)?.content.trim() || "";
          }
          if (body.content[p] === '"') {
            const endQ = body.content.indexOf('"', p + 1);
            return endQ === -1 ? "" : body.content.slice(p + 1, endQ).trim();
          }
          const bare = body.content.slice(p).match(/^[^,\s}]+/);
          return bare ? bare[0] : "";
        };

        const title = cleanInlineLatex(fieldVal("title").replace(/[{}]/g, ""));
        const author = cleanInlineLatex(fieldVal("author").replace(/[{}]/g, ""));
        const year = fieldVal("year").replace(/[{}]/g, "");
        const venue = cleanInlineLatex(
          (fieldVal("booktitle") || fieldVal("journal") || fieldVal("publisher")).replace(/[{}]/g, "")
        );

        const parts = [author, title ? `"${title}"` : "", venue, year].filter(Boolean);
        bibMap.set(key, {
          key,
          raw: body.content,
          text: parts.join(", ") || key,
        });
      }
    } else if (lower.endsWith(".bbl")) {
      // Also parse compiled arXiv .bbl \bibitem entries
      const parts = content.split(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/);
      for (let i = 1; i + 1 < parts.length; i += 2) {
        const key = parts[i].trim();
        let body = parts[i + 1];
        const endIdx = body.indexOf("\\end{thebibliography}");
        if (endIdx !== -1) body = body.slice(0, endIdx);
        if (!bibMap.has(key)) {
          bibMap.set(key, {
            key,
            raw: body.trim(),
            text: cleanInlineLatex(body.replace(/\s+/g, " ").trim()),
          });
        }
      }
    }
  }

  return bibMap;
}

function parseBibitemsFromTex(src: string, bibMap: Map<string, BibEntry>): void {
  const envStart = src.indexOf("\\begin{thebibliography}");
  if (envStart === -1) return;
  const braceEnd = src.indexOf("}", envStart + 23);
  const envEnd = src.indexOf("\\end{thebibliography}", braceEnd !== -1 ? braceEnd : envStart);
  if (envEnd === -1) return;

  const block = src.slice(braceEnd !== -1 ? braceEnd + 1 : envStart, envEnd);
  const parts = block.split(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const key = parts[i].trim();
    const body = parts[i + 1].trim();
    if (!bibMap.has(key)) {
      bibMap.set(key, {
        key,
        raw: body,
        text: cleanInlineLatex(body.replace(/\s+/g, " ").trim()),
      });
    }
  }
}

function extractCommandArg(src: string, cmdName: string): string | null {
  const re = new RegExp(`\\\\${cmdName}\\*?(?![a-zA-Z])\\s*(?:\\[[^\\]]*\\])?\\s*\\{`);
  const m = re.exec(src);
  if (!m) return null;
  const g = readBalancedGroup(src, m.index + m[0].length - 1);
  return g ? g.content.trim() : null;
}

function normalizeDisplayMath(envName: string, body: string): string {
  let clean = body
    .replace(/\\label\s*\{[^}]*\}/g, "")
    .replace(/\\(?:nonumber|notag|intertext\{[^}]*\}|tag\*?\{[^}]*\})/g, "")
    .replace(/\\allowdisplaybreaks/g, "")
    .trim();

  if (!clean) return "";

  const baseEnv = envName.replace(/\*$/, "");
  const needsAligned =
    baseEnv === "align" ||
    baseEnv === "alignat" ||
    baseEnv === "eqnarray" ||
    baseEnv === "flalign" ||
    baseEnv === "gather" ||
    baseEnv === "multline";

  if (needsAligned && !/\\begin\{aligned\}/.test(clean)) {
    // Strip leading alignment count argument on alignat{n}
    if (baseEnv === "alignat") {
      const g = readBalancedGroup(clean, 0);
      if (g) clean = clean.slice(g.end).trim();
    }
    if (baseEnv === "gather" || baseEnv === "multline") {
      clean = `\\begin{gathered}\n${clean}\n\\end{gathered}`;
    } else {
      clean = `\\begin{aligned}\n${clean}\n\\end{aligned}`;
    }
  }

  return `$$\n${clean}\n$$`;
}

function replaceAccents(src: string): string {
  return src
    .replace(/\\[`'"^~=.uvHcdbkr]\{([a-zA-Z])\}/g, "$1")
    .replace(/\\['`^~"=.]([a-zA-Z])/g, "$1")
    .replace(/\\(?:ss)(?![a-zA-Z])/g, "ß")
    .replace(/\\(?:ae)(?![a-zA-Z])/g, "æ")
    .replace(/\\(?:oe)(?![a-zA-Z])/g, "œ")
    .replace(/\\(?:o)(?![a-zA-Z])/g, "ø")
    .replace(/\\(?:l)(?![a-zA-Z])/g, "ł");
}

function convertInlineCommands(
  input: string,
  refMap: Map<string, string>,
  citeFn: (rawKeys: string) => string
): string {
  let out = input;

  // Normalize \( ... \) inline math first
  out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => `$${inner.trim()}$`);

  // Temporarily shield inline math `$ ... $` from prose formatting transforms
  const mathSlots: string[] = [];
  let shielded = "";
  let i = 0;
  while (i < out.length) {
    if (out[i] === "$" && !isEscaped(out, i)) {
      if (out[i + 1] === "$") {
        const end = out.indexOf("$$", i + 2);
        if (end !== -1) {
          const slot = mathSlots.length;
          mathSlots.push(out.slice(i, end + 2));
          shielded += `\u0000M${slot}\u0000`;
          i = end + 2;
          continue;
        }
      } else {
        let j = i + 1;
        while (j < out.length) {
          if (out[j] === "$" && !isEscaped(out, j)) break;
          j++;
        }
        if (j < out.length) {
          const slot = mathSlots.length;
          mathSlots.push(out.slice(i, j + 1));
          shielded += `\u0000M${slot}\u0000`;
          i = j + 1;
          continue;
        }
      }
    }
    shielded += out[i++];
  }

  let s = shielded;

  // Citations
  s = s.replace(
    /\\(?:cite[a-zA-Z]*|Cite[a-zA-Z]*|parencite|textcite|autocite)\*?(?:\[[^\]]*\]){0,2}\s*\{([^}]+)\}/g,
    (_, keys: string) => citeFn(keys)
  );

  // Cross-references
  const formatRef = (prefix: string, rawKeys: string) => {
    const keys = rawKeys.split(",").map((k) => k.trim()).filter(Boolean);
    const resolved = keys.map((k) => {
      const val = refMap.get(k);
      if (val) return val;
      return k.replace(/^(sec|fig|tab|eq|alg|thm|lem|app)[:_-]/i, "");
    });
    if (prefix === "eq") {
      return resolved.map((r) => (r.startsWith("(") ? r : `(${r})`)).join(", ");
    }
    return resolved.join(", ");
  };

  s = s.replace(/\\eqref\s*\{([^}]+)\}/g, (_, k: string) => formatRef("eq", k));
  s = s.replace(/\\(?:autoref|cref|Cref|ref)\s*\{([^}]+)\}/g, (_, k: string) =>
    formatRef("", k)
  );

  // Handle \href{url}{text} and \url{url}
  s = s.replace(/\\href\s*\{([^}]+)\}\s*\{([^}]+)\}/g, "[$2]($1)");
  s = s.replace(/\\url\s*\{([^}]+)\}/g, "$1");

  // Formatting macros (iterative for simple nesting)
  for (let pass = 0; pass < 3; pass++) {
    let pos = 0;
    let built = "";
    let changed = false;
    while (pos < s.length) {
      if (s[pos] === "\\" && !isEscaped(s, pos)) {
        const m = s
          .slice(pos)
          .match(/^\\(textbf|mathbf|bm|textit|emph|textsl|texttt|underline|textsc|textrm|textsf|textnormal|textup|mbox|hbox|footnote|thanks|text)\s*\{/);
        if (m) {
          const cmd = m[1];
          const grp = readBalancedGroup(s, pos + m[0].length - 1);
          if (grp) {
            changed = true;
            const inner = grp.content;
            if (cmd === "textbf" || cmd === "mathbf" || cmd === "bm") {
              built += `**${inner}**`;
            } else if (cmd === "textit" || cmd === "emph" || cmd === "textsl") {
              built += `*${inner}*`;
            } else if (cmd === "texttt") {
              built += `\`${inner}\``;
            } else if (cmd === "footnote" || cmd === "thanks") {
              built += ` (${inner})`;
            } else {
              built += inner;
            }
            pos = grp.end;
            continue;
          }
        }
        // \textcolor{color}{text} / \color{...}
        const cm = s.slice(pos).match(/^\\textcolor\s*\{[^}]*\}\s*\{/);
        if (cm) {
          const grp = readBalancedGroup(s, pos + cm[0].length - 1);
          if (grp) {
            changed = true;
            built += grp.content;
            pos = grp.end;
            continue;
          }
        }
      }
      built += s[pos++];
    }
    s = built;
    if (!changed) break;
  }

  // Strip residual skip/style commands with optional args
  for (const cmd of KNOWN_LATEX_SKIP_COMMANDS) {
    const escaped = cmd.replace("*", "\\*");
    if (
      cmd === "vspace" ||
      cmd === "hspace" ||
      cmd === "vspace*" ||
      cmd === "hspace*" ||
      cmd === "label" ||
      cmd === "index" ||
      cmd === "pagestyle" ||
      cmd === "thispagestyle" ||
      cmd === "bibliographystyle" ||
      cmd === "bibliography" ||
      cmd === "addbibresource" ||
      cmd === "pageref" ||
      cmd === "phantom" ||
      cmd === "hphantom" ||
      cmd === "vphantom" ||
      cmd === "icmltitle" ||
      cmd === "icmlkeywords" ||
      cmd === "printAffiliationsAndNotice"
    ) {
      s = s.replace(new RegExp(`\\\\${escaped}\\s*(?:\\[[^\\]]*\\])?\\s*\\{[^}]*\\}`, "g"), "");
    } else if (
      cmd === "setlength" ||
      cmd === "addtolength" ||
      cmd === "setcounter" ||
      cmd === "addtocounter" ||
      cmd === "icmlsetsymbol"
    ) {
      s = s.replace(new RegExp(`\\\\${escaped}\\s*\\{[^}]*\\}\\s*\\{[^}]*\\}`, "g"), "");
    } else {
      s = s.replace(new RegExp(`\\\\${escaped}(?![a-zA-Z])`, "g"), "");
    }
  }

  // Remove old-style font switches {\bf foo}, {\em foo}, {\it foo}, {\tt foo} and bare switches (\bf, \it, etc.)
  s = s.replace(/\{\\(?:bf|bfseries)\s+([^{}]+)\}/g, "**$1**");
  s = s.replace(/\{\\(?:em|it|itshape|sl)\s+([^{}]+)\}/g, "*$1*");
  s = s.replace(/\{\\(?:tt|ttfamily)\s+([^{}]+)\}/g, "`$1`");
  s = s.replace(/\\(?:bfseries|itshape|ttfamily|rmfamily|sffamily|scshape|bf|it|rm|sf|tt|sl|sc|em)(?![a-zA-Z])/g, "");

  // Common table/layout noise commands & dingbat glyphs found in real IEEE/ACM/NeurIPS arXiv papers
  s = s
    .replace(/\\rule\s*(?:\[[^\]]*\])?\s*\{[^}]*\}\s*\{[^}]*\}/g, "")
    .replace(/\\cellcolor\s*(?:\[[^\]]*\])?\s*\{[^}]*\}/g, "")
    .replace(/\\rowcolor\s*(?:\[[^\]]*\])?\s*\{[^}]*\}/g, "")
    .replace(/\\bigstrut\s*(?:\[[^\]]*\])?/g, "")
    .replace(/\\Xhline\s*\{[^}]*\}/g, "")
    .replace(/\\ding\s*\{51\}/g, "✓")
    .replace(/\\ding\s*\{52\}/g, "✓")
    .replace(/\\ding\s*\{55\}/g, "✗")
    .replace(/\\ding\s*\{56\}/g, "✗")
    .replace(/\\ding\s*\{[^}]*\}/g, "");

  // Escaped symbols & typography
  s = replaceAccents(s);
  s = s
    .replace(/\\(?:ldots|dots)(?![a-zA-Z])/g, "…")
    .replace(/\\(?:textendash)(?![a-zA-Z])/g, "–")
    .replace(/\\(?:textemdash)(?![a-zA-Z])/g, "—")
    .replace(/\\(?:textbackslash)(?![a-zA-Z])/g, "\\")
    .replace(/\\(?:LaTeX)(?![a-zA-Z])/g, "LaTeX")
    .replace(/\\(?:TeX)(?![a-zA-Z])/g, "TeX")
    .replace(/\\(?:ie|i\.e\.)(?![a-zA-Z])/g, "i.e.")
    .replace(/\\(?:eg|e\.g\.)(?![a-zA-Z])/g, "e.g.")
    .replace(/\\(?:etal|et\s+al\.)(?![a-zA-Z])/g, "et al.")
    .replace(/\\(?:vs|vs\.)(?![a-zA-Z])/g, "vs.")
    .replace(/\\(?:wrt|w\.r\.t\.)(?![a-zA-Z])/g, "w.r.t.")
    .replace(/\\(?:checkmark)(?![a-zA-Z])/g, "✓")
    .replace(/\\(?:times)(?![a-zA-Z])/g, "×")
    .replace(/\\(?:pm)(?![a-zA-Z])/g, "±")
    .replace(/\\(?:rightarrow|to)(?![a-zA-Z])/g, "→")
    .replace(/\\(?:leftarrow)(?![a-zA-Z])/g, "←")
    .replace(/\\(?:newline|linebreak)(?![a-zA-Z])/g, " ")
    .replace(/\\\\(?:\[[^\]]*\])?/g, " ")
    .replace(/\\([%&#_${}])/g, "$1")
    .replace(/~+/g, " ")
    .replace(/\\ /g, " ")
    .replace(/``/g, "“")
    .replace(/''/g, "”")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/\\,/g, " ")
    .replace(/\\;/g, " ")
    .replace(/\\:/g, " ")
    .replace(/\\!/g, "")
    .replace(/\\quad\b/g, " ")
    .replace(/\\qquad\b/g, "  ");

  // Drop empty or stray wrapping braces produced by removed commands
  s = s.replace(/\{([^{}]*)\}/g, "$1");

  // Restore shielded math slots
  s = s.replace(/\u0000M(\d+)\u0000/g, (_, idxStr: string) => mathSlots[Number(idxStr)] || "");

  // Clean whitespace
  return s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function cleanInlineLatex(input: string): string {
  return convertInlineCommands(input, new Map(), (k) => `[${k.trim()}]`);
}

function cleanAuthorText(raw: string): string {
  let s = raw
    .replace(/\\thanks\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, "")
    .replace(/\\(?:inst|affil|affiliation|address|email|orcidlink|IEEEauthorblockA)\s*(?:\[[^\]]*\])?\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, "")
    .replace(/\\IEEEauthorblockN\s*\{/g, "{")
    .replace(/\\(?:and|AND)(?![a-zA-Z])/g, ", ")
    .replace(/\\\\(?:\[[^\]]*\])?/g, ", ")
    .replace(/\\(?:footnotemark|fnsymbol|textsuperscript)\s*(?:\[[^\]]*\])?\s*(?:\{[^}]*\})?/g, "");
  return cleanInlineLatex(s)
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/^[\s,]+|[\s,]+$/g, "");
}

function splitLatexTableRows(tabularBody: string): string[] {
  const rows: string[] = [];
  let cur = "";
  let braceDepth = 0;
  let inMath = false;
  let i = 0;
  while (i < tabularBody.length) {
    const ch = tabularBody[i];
    if (ch === "\\" && i + 1 < tabularBody.length) {
      const next = tabularBody[i + 1];
      if (next === "\\" && braceDepth === 0 && !inMath) {
        rows.push(cur);
        cur = "";
        i += 2;
        // Skip optional spacing like \\[2pt]
        const ws = skipWhitespace(tabularBody, i);
        if (tabularBody[ws] === "[") {
          const opt = readOptionalGroup(tabularBody, ws);
          if (opt) i = opt.end;
        }
        continue;
      }
      cur += ch + next;
      i += 2;
      continue;
    }
    if (ch === "$" && !isEscaped(tabularBody, i)) {
      inMath = !inMath;
    } else if (!inMath) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    }
    cur += ch;
    i++;
  }
  if (cur.trim()) rows.push(cur);
  return rows;
}

function splitLatexTableCells(row: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let braceDepth = 0;
  let inMath = false;
  let i = 0;
  while (i < row.length) {
    const ch = row[i];
    if (ch === "\\" && i + 1 < row.length) {
      cur += ch + row[i + 1];
      i += 2;
      continue;
    }
    if (ch === "$" && !isEscaped(row, i)) {
      inMath = !inMath;
    } else if (!inMath) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
      else if (ch === "&" && braceDepth === 0) {
        cells.push(cur.trim());
        cur = "";
        i++;
        continue;
      }
    }
    cur += ch;
    i++;
  }
  cells.push(cur.trim());
  return cells;
}

function convertTabularToMarkdown(
  tableBody: string,
  refMap: Map<string, string>,
  citeFn: (rawKeys: string) => string
): string | undefined {
  const startMatch = tableBody.match(/\\begin\{(tabular\*?|tabularx|longtable)\}/);
  if (!startMatch || startMatch.index === undefined) return undefined;

  const envName = startMatch[1];
  let pos = startMatch.index + startMatch[0].length;
  // Skip optional width arg for tabularx/tabular* and alignment spec
  pos = skipWhitespace(tableBody, pos);
  if (envName === "tabular*" || envName === "tabularx") {
    const w = readBalancedGroup(tableBody, pos);
    if (w) pos = skipWhitespace(tableBody, w.end);
  }
  if (tableBody[pos] === "[") {
    const opt = readOptionalGroup(tableBody, pos);
    if (opt) pos = skipWhitespace(tableBody, opt.end);
  }
  const colSpec = readBalancedGroup(tableBody, pos);
  if (colSpec) pos = colSpec.end;

  const endIdx = findMatchingEndEnv(tableBody, pos, envName);
  if (endIdx === -1) return undefined;

  const inner = tableBody.slice(pos, endIdx);
  const rawRows = splitLatexTableRows(inner);
  const parsedRows: string[][] = [];

  for (let rawRow of rawRows) {
    rawRow = rawRow
      .replace(/\\(?:toprule|midrule|bottomrule|hline|endhead|endfirsthead|endfoot|endlastfoot)(?:\[[^\]]*\])?/g, "")
      .replace(/\\(?:cmidrule|cline)(?:\([^)]*\))?(?:\[[^\]]*\])?\s*\{[^}]*\}/g, "")
      .replace(/\\(?:Xhline|Xhlines)\s*\{[^}]*\}/g, "")
      .replace(/\\rowcolor(?:\[[^\]]*\])?\s*\{[^}]*\}/g, "")
      .replace(/\\cellcolor(?:\[[^\]]*\])?\s*\{[^}]*\}/g, "")
      .replace(/\\arrayrulecolor\s*\{[^}]*\}/g, "")
      .replace(/\\bigstrut\s*(?:\[[^\]]*\])?/g, "")
      .replace(/\\rule\s*(?:\[[^\]]*\])?\s*\{[^}]*\}\s*\{[^}]*\}/g, "")
      .replace(/\\specialrule\{[^}]*\}\{[^}]*\}\{[^}]*\}/g, "")
      .replace(/\\addlinespace(?:\[[^\]]*\])?/g, "")
      .trim();

    if (!rawRow) continue;

    const rawCells = splitLatexTableCells(rawRow);
    const rowCells: string[] = [];

    for (const rawCell of rawCells) {
      let cell = rawCell.trim();
      let span = 1;

      const mcMatch = cell.match(/^\\multicolumn\s*\{(\d+)\}\s*\{[^}]*\}\s*\{/);
      if (mcMatch) {
        span = Math.max(1, Math.min(12, parseInt(mcMatch[1], 10) || 1));
        const grp = readBalancedGroup(cell, mcMatch[0].length - 1);
        cell = grp ? grp.content.trim() : cell;
      }

      // Supports both \multirow{n}{w}{text} and \multirow{n}[bigstruts]{w}[vmove]{text}
      const mrMatch = cell.match(/^\\multirow\s*(?:\[[^\]]*\])?\s*\{[^}]*\}\s*(?:\[[^\]]*\])?\s*(?:\{[^}]*\}|\*)\s*(?:\[[^\]]*\])?\s*\{/);
      if (mrMatch) {
        const grp = readBalancedGroup(cell, mrMatch[0].length - 1);
        cell = grp ? grp.content.trim() : cell;
      }

      const cleaned = convertInlineCommands(cell, refMap, citeFn)
        .replace(/\|/g, "\\|")
        .replace(/\n+/g, " ")
        .trim();

      rowCells.push(cleaned);
      for (let s = 1; s < span; s++) rowCells.push("");
    }

    if (rowCells.some((c) => c.length > 0)) {
      parsedRows.push(rowCells);
    }
  }

  if (parsedRows.length === 0) return undefined;

  const numCols = Math.max(...parsedRows.map((r) => r.length));
  if (numCols < 1) return undefined;

  const padRow = (r: string[]) => {
    const out = r.slice(0, numCols);
    while (out.length < numCols) out.push("");
    return `| ${out.join(" | ")} |`;
  };

  const lines: string[] = [
    padRow(parsedRows[0]),
    `| ${Array.from({ length: numCols }, () => "---").join(" | ")} |`,
  ];
  for (let i = 1; i < parsedRows.length; i++) {
    lines.push(padRow(parsedRows[i]));
  }
  return lines.join("\n");
}

function parseListEnv(
  envName: string,
  body: string,
  refMap: Map<string, string>,
  citeFn: (rawKeys: string) => string
): string {
  const ordered = envName === "enumerate";
  const segments = body.split(/\\item(?![a-zA-Z])/);
  const lines: string[] = [];
  let counter = 1;

  for (let i = 1; i < segments.length; i++) {
    let seg = segments[i].trim();
    if (!seg) continue;

    let labelPrefix = "";
    const opt = readOptionalGroup(seg, 0);
    if (opt) {
      labelPrefix = convertInlineCommands(opt.content, refMap, citeFn);
      seg = seg.slice(opt.end).trim();
    }

    const itemText = convertInlineCommands(seg, refMap, citeFn).replace(/\n+/g, " ").trim();
    if (!itemText) continue;

    if (labelPrefix) {
      lines.push(`- **${labelPrefix}** ${itemText}`);
    } else if (ordered) {
      lines.push(`${counter++}. ${itemText}`);
    } else {
      lines.push(`- ${itemText}`);
    }
  }

  return lines.join("\n");
}

function preScanLabels(body: string): Map<string, string> {
  const refMap = new Map<string, string>();
  let sec = 0;
  let sub = 0;
  let subsub = 0;
  let eq = 0;
  let fig = 0;
  let tab = 0;
  let inAppendix = false;

  const formatSec = () =>
    inAppendix ? String.fromCharCode(64 + Math.max(1, sec)) : String(sec);

  const re =
    /\\(appendix|section|subsection|subsubsection|label)\*?(?:\[[^\]]*\])?\s*(?:\{([^}]*)\})?|\\begin\{(figure\*?|table\*?|equation|align|gather|multline|eqnarray)\}/g;

  let lastAnchor = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    if (isEscaped(body, m.index)) continue;
    const cmd = m[1];
    const arg = (m[2] || "").trim();
    const env = m[3];

    if (cmd === "appendix") {
      inAppendix = true;
      sec = 0;
      sub = 0;
      subsub = 0;
    } else if (cmd === "section") {
      sec++;
      sub = 0;
      subsub = 0;
      lastAnchor = formatSec();
    } else if (cmd === "subsection") {
      sub++;
      subsub = 0;
      lastAnchor = `${formatSec()}.${sub}`;
    } else if (cmd === "subsubsection") {
      subsub++;
      lastAnchor = `${formatSec()}.${sub}.${subsub}`;
    } else if (env) {
      if (env.startsWith("figure")) {
        fig++;
        lastAnchor = String(fig);
      } else if (env.startsWith("table")) {
        tab++;
        lastAnchor = String(tab);
      } else {
        eq++;
        lastAnchor = String(eq);
      }
    } else if (cmd === "label" && arg && lastAnchor) {
      refMap.set(arg, lastAnchor);
    }
  }
  return refMap;
}

/**
 * Parses a LaTeX paper project (single file, extracted archive, or directory Map)
 * into MoonrisePDF's unified paginated ParagraphBlock + OutlineItem model.
 */
export function parseLatexProject(
  files: Map<string, Uint8Array>,
  preferredMainFile?: string
): ParsedLatexDocument {
  const mainFile = detectMainTexFile(files, preferredMainFile);
  const rootDir = getDirName(mainFile);
  const includedTexFiles = new Set<string>();

  const expandedFull = expandTexIncludes(
    files,
    mainFile,
    rootDir,
    new Set(),
    0,
    includedTexFiles
  );

  // Split preamble vs document body
  const beginDocIdx = expandedFull.indexOf("\\begin{document}");
  const endDocIdx = expandedFull.lastIndexOf("\\end{document}");
  const preamble = beginDocIdx !== -1 ? expandedFull.slice(0, beginDocIdx) : "";
  let body =
    beginDocIdx !== -1
      ? expandedFull.slice(
          beginDocIdx + 16,
          endDocIdx !== -1 && endDocIdx > beginDocIdx ? endDocIdx : expandedFull.length
        )
      : expandedFull;

  // Extract \graphicspath & 0-arg macros from preamble
  const graphicsPaths = extractGraphicsPaths(preamble);
  const macros = collectZeroArgMacros(preamble);
  body = expandZeroArgMacros(body, macros);

  // Bibliography entries from .bib/.bbl + inline \bibitem
  const bibMap = parseBibFiles(files);
  parseBibitemsFromTex(body, bibMap);

  // Citation numbering resolver (preserves order of first appearance)
  const citeOrder = new Map<string, number>();
  const citeFn = (rawKeys: string): string => {
    const keys = rawKeys
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    if (keys.length === 0) return "";
    const labels = keys.map((k) => {
      if (bibMap.has(k) || citeOrder.has(k)) {
        let num = citeOrder.get(k);
        if (!num) {
          num = citeOrder.size + 1;
          citeOrder.set(k, num);
        }
        return String(num);
      }
      return k;
    });
    return `[${labels.join(", ")}]`;
  };

  // Pre-scan \label{...} for clean \ref / \eqref resolution
  const refMap = preScanLabels(body);

  // Strip thebibliography from main scan and render formatted References at end
  const rawBlocks: RawBlock[] = [];

  // Title & Authors (may sit in preamble or inside \begin{document})
  const titleRaw = extractCommandArg(preamble, "title") || extractCommandArg(body, "title");
  const titleText = titleRaw
    ? convertInlineCommands(expandZeroArgMacros(titleRaw, macros), refMap, citeFn)
        .replace(/\n+/g, " ")
        .trim()
    : mainFile.split("/").pop()?.replace(/\.tex$/i, "") || "LaTeX Paper";

  if (titleRaw) {
    rawBlocks.push({
      kind: "heading",
      headingLevel: 1,
      align: "center",
      text: titleText,
      rawLatex: `\\title{${titleRaw}}`,
    });
  }

  const authorRaw = extractCommandArg(preamble, "author") || extractCommandArg(body, "author");
  if (authorRaw) {
    const authorClean = cleanAuthorText(expandZeroArgMacros(authorRaw, macros));
    if (authorClean) {
      rawBlocks.push({
        kind: "paragraph",
        align: "center",
        isFootnote: true,
        text: authorClean,
        rawLatex: `\\author{${authorRaw}}`,
      });
    }
  }

  // Remove \title{...}, \author{...}, \date{...} from body so they aren't duplicated
  body = removeCommandWithBalancedArg(body, "title");
  body = removeCommandWithBalancedArg(body, "author");
  body = removeCommandWithBalancedArg(body, "date");

  // Extract inline bibliography if present, then remove raw block from body scan
  const bibEnvStart = body.indexOf("\\begin{thebibliography}");
  if (bibEnvStart !== -1) {
    const bibEnvEnd = body.indexOf("\\end{thebibliography}", bibEnvStart);
    if (bibEnvEnd !== -1) {
      body = body.slice(0, bibEnvStart) + body.slice(bibEnvEnd + 21);
    }
  }

  let secNum = 0;
  let subNum = 0;
  let subsubNum = 0;
  let figNum = 0;
  let tabNum = 0;
  let mathCount = 0;
  let inAppendix = false;

  const formatSec = () =>
    inAppendix ? String.fromCharCode(64 + Math.max(1, secNum)) : String(secNum);

  let paragraphBuffer = "";
  const flushParagraph = () => {
    const raw = paragraphBuffer.trim();
    paragraphBuffer = "";
    if (!raw) return;
    const chunks = raw.split(/\n\s*\n+/);
    for (const chunk of chunks) {
      const cleaned = convertInlineCommands(chunk, refMap, citeFn);
      if (cleaned && cleaned.length >= 2) {
        rawBlocks.push({
          kind: "paragraph",
          text: cleaned,
          rawLatex: chunk.trim(),
        });
      }
    }
  };

  let pos = 0;
  while (pos < body.length) {
    // 1. Display math $$ ... $$
    if (body[pos] === "$" && body[pos + 1] === "$" && !isEscaped(body, pos)) {
      const end = body.indexOf("$$", pos + 2);
      if (end !== -1) {
        flushParagraph();
        const inner = body.slice(pos + 2, end);
        const norm = normalizeDisplayMath("equation", inner);
        if (norm) {
          mathCount++;
          rawBlocks.push({
            kind: "math",
            text: norm,
            rawLatex: body.slice(pos, end + 2),
          });
        }
        pos = end + 2;
        continue;
      }
    }

    // 2. Display math \[ ... \]
    if (body[pos] === "\\" && body[pos + 1] === "[" && !isEscaped(body, pos)) {
      const end = body.indexOf("\\]", pos + 2);
      if (end !== -1) {
        flushParagraph();
        const inner = body.slice(pos + 2, end);
        const norm = normalizeDisplayMath("equation", inner);
        if (norm) {
          mathCount++;
          rawBlocks.push({
            kind: "math",
            text: norm,
            rawLatex: body.slice(pos, end + 2),
          });
        }
        pos = end + 2;
        continue;
      }
    }

    // 3. Environments \begin{env} ... \end{env}
    if (body[pos] === "\\" && !isEscaped(body, pos) && body.startsWith("\\begin{", pos)) {
      const envMatch = body.slice(pos).match(/^\\begin\{([^}]+)\}/);
      if (envMatch) {
        const envName = envMatch[1].trim();
        const innerStart = pos + envMatch[0].length;
        const endIdx = findMatchingEndEnv(body, innerStart, envName);
        if (endIdx !== -1) {
          const envBody = body.slice(innerStart, endIdx);
          const fullEnd = endIdx + `\\end{${envName}}`.length;
          const rawEnv = body.slice(pos, fullEnd);

          if (envName === "abstract") {
            flushParagraph();
            rawBlocks.push({
              kind: "heading",
              headingLevel: 2,
              text: "Abstract",
              rawLatex: "\\begin{abstract}",
            });
            const absText = convertInlineCommands(envBody, refMap, citeFn);
            if (absText) {
              rawBlocks.push({
                kind: "paragraph",
                text: absText,
                rawLatex: rawEnv,
              });
            }
            pos = fullEnd;
            continue;
          }

          if (DISPLAY_MATH_ENVS.has(envName)) {
            flushParagraph();
            const norm = normalizeDisplayMath(envName, envBody);
            if (norm) {
              mathCount++;
              rawBlocks.push({
                kind: "math",
                text: norm,
                rawLatex: rawEnv,
              });
            }
            pos = fullEnd;
            continue;
          }

          if (FIGURE_ENVS.has(envName)) {
            flushParagraph();
            figNum++;
            const assetRefs: string[] = [];
            const igRe = /\\includegraphics\*?\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g;
            let igm: RegExpExecArray | null;
            while ((igm = igRe.exec(envBody)) !== null) {
              const resolved = resolveImagePath(files, rootDir, graphicsPaths, igm[1]);
              if (resolved && !assetRefs.includes(resolved)) {
                assetRefs.push(resolved);
              }
            }
            const capRaw = extractCommandArg(envBody, "caption");
            const capClean = capRaw
              ? convertInlineCommands(capRaw, refMap, citeFn).replace(/\n+/g, " ").trim()
              : "";
            rawBlocks.push({
              kind: "caption",
              figurePosition: "above",
              text: capClean ? `Figure ${figNum}: ${capClean}` : `Figure ${figNum}`,
              rawLatex: rawEnv,
              assetRefs: assetRefs.length > 0 ? assetRefs : undefined,
            });
            pos = fullEnd;
            continue;
          }

          if (TABLE_ENVS.has(envName)) {
            flushParagraph();
            tabNum++;
            const capRaw = extractCommandArg(envBody, "caption");
            const capClean = capRaw
              ? convertInlineCommands(capRaw, refMap, citeFn).replace(/\n+/g, " ").trim()
              : "";
            const tableMarkdown = convertTabularToMarkdown(envBody, refMap, citeFn);
            rawBlocks.push({
              kind: "caption",
              figurePosition: "below",
              text: capClean ? `Table ${tabNum}: ${capClean}` : `Table ${tabNum}`,
              rawLatex: rawEnv,
              tableMarkdown,
            });
            pos = fullEnd;
            continue;
          }

          if (LIST_ENVS.has(envName)) {
            flushParagraph();
            const listMd = parseListEnv(envName, envBody, refMap, citeFn);
            if (listMd) {
              rawBlocks.push({
                kind: "paragraph",
                text: listMd,
                rawLatex: rawEnv,
              });
            }
            pos = fullEnd;
            continue;
          }

          if (envName === "tabular" || envName === "tabular*" || envName === "tabularx") {
            flushParagraph();
            const tableMarkdown = convertTabularToMarkdown(rawEnv, refMap, citeFn);
            if (tableMarkdown) {
              rawBlocks.push({
                kind: "caption",
                figurePosition: "below",
                text: `Table ${++tabNum}`,
                rawLatex: rawEnv,
                tableMarkdown,
              });
            }
            pos = fullEnd;
            continue;
          }

          if (envName === "verbatim" || envName === "lstlisting" || envName === "minted") {
            flushParagraph();
            const code = envBody.trim();
            if (code) {
              rawBlocks.push({
                kind: "paragraph",
                text: `\`\`\`\n${code}\n\`\`\``,
                rawLatex: rawEnv,
              });
            }
            pos = fullEnd;
            continue;
          }

          if (CALLOUT_ENVS.has(envName)) {
            flushParagraph();
            let innerBody = envBody.trim();
            let optTitle = "";
            const opt = readOptionalGroup(innerBody, 0);
            if (opt) {
              optTitle = ` (${convertInlineCommands(opt.content, refMap, citeFn)})`;
              innerBody = innerBody.slice(opt.end).trim();
            }
            const label = CALLOUT_TITLES[envName] || envName;
            const text = convertInlineCommands(innerBody, refMap, citeFn);
            if (text) {
              rawBlocks.push({
                kind: "paragraph",
                text: `**${label}${optTitle}.** ${text}`,
                rawLatex: rawEnv,
              });
            }
            pos = fullEnd;
            continue;
          }

          // Ignore layout wrapper environments (center, minipage, flushleft, etc.) — recurse text inside
          if (
            envName === "center" ||
            envName === "flushleft" ||
            envName === "flushright" ||
            envName === "minipage" ||
            envName === "quote" ||
            envName === "quotation" ||
            envName === "adjustbox"
          ) {
            flushParagraph();
            const innerClean = convertInlineCommands(envBody, refMap, citeFn);
            if (innerClean) {
              rawBlocks.push({
                kind: "paragraph",
                text: innerClean,
                rawLatex: rawEnv,
              });
            }
            pos = fullEnd;
            continue;
          }

          // Unknown environment: fall back to advancing past end
          pos = fullEnd;
          continue;
        }
      }
    }

    // 4. \appendix toggle
    if (body[pos] === "\\" && body.startsWith("\\appendix", pos) && !isEscaped(body, pos)) {
      const next = body[pos + 9] || "";
      if (!/[a-zA-Z]/.test(next)) {
        inAppendix = true;
        secNum = 0;
        subNum = 0;
        subsubNum = 0;
        pos += 9;
        continue;
      }
    }

    // 5. Section headings (\section, \subsection, \subsubsection, \paragraph)
    if (body[pos] === "\\" && !isEscaped(body, pos)) {
      const hm = body
        .slice(pos)
        .match(/^\\(section|subsection|subsubsection|paragraph)(\*?)\s*/);
      if (hm) {
        const cmd = hm[1];
        const starred = hm[2] === "*";
        let cursor = pos + hm[0].length;
        const opt = readOptionalGroup(body, cursor);
        if (opt) cursor = opt.end;
        const grp = readBalancedGroup(body, cursor);
        if (grp) {
          flushParagraph();
          const titleClean = convertInlineCommands(grp.content, refMap, citeFn)
            .replace(/\n+/g, " ")
            .trim();
          if (titleClean) {
            if (cmd === "section") {
              if (!starred) {
                secNum++;
                subNum = 0;
                subsubNum = 0;
              }
              rawBlocks.push({
                kind: "heading",
                headingLevel: 1,
                text: starred ? titleClean : `${formatSec()} ${titleClean}`,
                rawLatex: body.slice(pos, grp.end),
              });
            } else if (cmd === "subsection") {
              if (!starred) {
                subNum++;
                subsubNum = 0;
              }
              rawBlocks.push({
                kind: "heading",
                headingLevel: 2,
                text: starred ? titleClean : `${formatSec()}.${subNum} ${titleClean}`,
                rawLatex: body.slice(pos, grp.end),
              });
            } else if (cmd === "subsubsection") {
              if (!starred) subsubNum++;
              rawBlocks.push({
                kind: "heading",
                headingLevel: 3,
                text: starred
                  ? titleClean
                  : `${formatSec()}.${subNum}.${subsubNum} ${titleClean}`,
                rawLatex: body.slice(pos, grp.end),
              });
            } else {
              rawBlocks.push({
                kind: "paragraph",
                text: `**${titleClean}.** `,
                rawLatex: body.slice(pos, grp.end),
              });
            }
          }
          pos = grp.end;
          continue;
        }
      }
    }

    paragraphBuffer += body[pos++];
  }
  flushParagraph();

  // Merge bold "\paragraph{Foo.}" heading snippet with the immediately following paragraph
  const mergedBlocks: RawBlock[] = [];
  for (let i = 0; i < rawBlocks.length; i++) {
    const cur = rawBlocks[i];
    if (
      cur.kind === "paragraph" &&
      /^\*\*[^*]+\.\*\*\s*$/.test(cur.text) &&
      i + 1 < rawBlocks.length &&
      rawBlocks[i + 1].kind === "paragraph"
    ) {
      mergedBlocks.push({
        kind: "paragraph",
        text: `${cur.text.trim()} ${rawBlocks[i + 1].text}`,
        rawLatex: `${cur.rawLatex}\n${rawBlocks[i + 1].rawLatex}`,
      });
      i++;
    } else {
      mergedBlocks.push(cur);
    }
  }

  // Append formatted References block if any citations were resolved from .bib / .bbl / \bibitem
  if (citeOrder.size > 0) {
    mergedBlocks.push({
      kind: "heading",
      headingLevel: 1,
      text: "References",
      rawLatex: "\\begin{thebibliography}",
    });
    const refLines: string[] = [];
    const sorted = Array.from(citeOrder.entries()).sort((a, b) => a[1] - b[1]);
    for (const [key, num] of sorted) {
      const entry = bibMap.get(key);
      if (entry) {
        refLines.push(`[${num}] ${entry.text}`);
      }
    }
    if (refLines.length > 0) {
      mergedBlocks.push({
        kind: "paragraph",
        isFootnote: true,
        text: refLines.join("\n\n"),
        rawLatex: refLines.join("\n"),
      });
    }
  }

  // Logical pagination (~2800 chars/page, preferring breaks before level-1 headings)
  const pages: Record<number, ParagraphBlock[]> = {};
  const rawPageLatex: Record<number, string> = {};
  const figureAssetRefs: Record<string, string[]> = {};
  const outline: OutlineItem[] = [];
  let currentH1: OutlineItem | null = null;
  let currentH2: OutlineItem | null = null;

  let pageNum = 1;
  let pageBlocks: ParagraphBlock[] = [];
  let pageChars = 0;
  let pageLatexParts: string[] = [];

  const TARGET_PAGE_CHARS = 2800;

  const commitPage = () => {
    if (pageBlocks.length === 0) return;
    // Assign sequential normalized bbox so scroll-sync & focus highlight work identically to PDF
    const count = pageBlocks.length;
    const step = 0.88 / Math.max(1, count);
    pages[pageNum] = pageBlocks.map((b, idx) => ({
      ...b,
      bbox: {
        x: 0.06,
        y: 0.06 + idx * step,
        w: 0.88,
        h: Math.max(0.03, step - 0.01),
      },
    }));
    rawPageLatex[pageNum] = pageLatexParts.join("\n\n");
    pageNum++;
    pageBlocks = [];
    pageChars = 0;
    pageLatexParts = [];
  };

  for (let i = 0; i < mergedBlocks.length; i++) {
    const rb = mergedBlocks[i];
    const shouldBreak =
      pageBlocks.length > 0 &&
      ((rb.kind === "heading" && rb.headingLevel === 1 && (pageChars >= 900 || pageBlocks.length >= 4)) ||
        pageChars + rb.text.length > TARGET_PAGE_CHARS);

    if (shouldBreak) {
      commitPage();
    }

    const blockIdx = pageBlocks.length;
    const blockId = `p-${pageNum}-${blockIdx}`;

    const block: ParagraphBlock = {
      id: blockId,
      pageNumber: pageNum,
      index: blockIdx,
      kind: rb.kind,
      text: rb.text,
      bbox: { x: 0.06, y: 0.06, w: 0.88, h: 0.06 },
      column: 0,
      avgFontSize: rb.headingLevel === 1 ? 16 : rb.headingLevel === 2 ? 13 : 10,
      align: rb.align,
      headingLevel: rb.headingLevel,
      isFootnote: rb.isFootnote,
      figurePosition: rb.figurePosition,
      tableMarkdown: rb.tableMarkdown,
      rawLatex: rb.rawLatex,
    };

    if (rb.assetRefs && rb.assetRefs.length > 0) {
      figureAssetRefs[blockId] = rb.assetRefs;
    }

    // Build hierarchical outline from headings (excluding paper title at very top)
    if (rb.kind === "heading" && !(i === 0 && rb.align === "center")) {
      const node: OutlineItem = {
        title: rb.text,
        pageNumber: pageNum,
        items: [],
      };
      if (rb.headingLevel === 1) {
        outline.push(node);
        currentH1 = node;
        currentH2 = null;
      } else if (rb.headingLevel === 2) {
        if (currentH1) {
          currentH1.items.push(node);
        } else {
          outline.push(node);
        }
        currentH2 = node;
      } else if (rb.headingLevel === 3) {
        if (currentH2) {
          currentH2.items.push(node);
        } else if (currentH1) {
          currentH1.items.push(node);
        } else {
          outline.push(node);
        }
      }
    }

    pageBlocks.push(block);
    pageChars += Math.max(120, rb.text.length);
    pageLatexParts.push(rb.rawLatex);
  }
  commitPage();

  const totalPages = Math.max(1, pageNum - 1);
  if (totalPages === 1 && !pages[1]) {
    pages[1] = [];
    rawPageLatex[1] = "";
  }

  return {
    mainFile,
    title: titleText,
    pages,
    rawPageLatex,
    numPages: totalPages,
    outline,
    figureAssetRefs,
    stats: {
      texFiles: includedTexFiles.size,
      figureCount: figNum,
      tableCount: tabNum,
      mathCount,
      citationCount: citeOrder.size,
    },
  };
}

function removeCommandWithBalancedArg(src: string, cmdName: string): string {
  const re = new RegExp(`\\\\${cmdName}\\*?(?![a-zA-Z])\\s*(?:\\[[^\\]]*\\])?\\s*\\{`);
  let out = src;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = re.exec(out)) !== null && guard < 10) {
    guard++;
    const grp = readBalancedGroup(out, m.index + m[0].length - 1);
    if (!grp) break;
    out = out.slice(0, m.index) + out.slice(grp.end);
  }
  return out;
}
