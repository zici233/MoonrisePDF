import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, TextItem } from "pdfjs-dist/types/src/display/api";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import {
  Sparkles,
  Copy,
  Check,
  Download,
  Loader2,
  RefreshCw,
  StopCircle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { parsePageLayout } from "../lib/layoutParser";
import { generatePaperSummary } from "../lib/llmClient";
import { exportMarkdownFile } from "../lib/platform";
import {
  SUMMARY_PRESETS,
  SUMMARY_SECTIONS,
  type SummarySectionId,
} from "../lib/paperReadingSkill";

interface SummaryTabProps {
  pdfDoc: PDFDocumentProxy | null;
}

const PREFS_STORAGE_KEY = "moonrise_pdf_summary_prefs_v1";

interface SavedSummaryPrefs {
  selectedSections: SummarySectionId[];
  researchField: string;
  researchTopic: string;
}

function loadSavedPrefs(): SavedSummaryPrefs {
  const defaultSections = SUMMARY_PRESETS[1].sections; // 默认：综述精读
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        selectedSections: defaultSections,
        researchField: "",
        researchTopic: "",
      };
    }
    const parsed = JSON.parse(raw);
    const validIds = new Set(SUMMARY_SECTIONS.map((s) => s.id));
    const filtered = Array.isArray(parsed.selectedSections)
      ? (parsed.selectedSections.filter((id: string) =>
          validIds.has(id as SummarySectionId)
        ) as SummarySectionId[])
      : defaultSections;
    return {
      selectedSections: filtered.length > 0 ? filtered : defaultSections,
      researchField: typeof parsed.researchField === "string" ? parsed.researchField : "",
      researchTopic: typeof parsed.researchTopic === "string" ? parsed.researchTopic : "",
    };
  } catch {
    return {
      selectedSections: defaultSections,
      researchField: "",
      researchTopic: "",
    };
  }
}

export const SummaryTab: React.FC<SummaryTabProps> = ({ pdfDoc }) => {
  const docMeta = useAppStore((s) => s.docMeta);
  const summaryMarkdown = useAppStore((s) => s.summaryMarkdown);
  const summaryStatus = useAppStore((s) => s.summaryStatus);
  const summaryError = useAppStore((s) => s.summaryError);

  const initialPrefs = useRef<SavedSummaryPrefs>(loadSavedPrefs()).current;
  const [selectedSections, setSelectedSections] = useState<SummarySectionId[]>(
    initialPrefs.selectedSections
  );
  const [researchField, setResearchField] = useState(initialPrefs.researchField);
  const [researchTopic, setResearchTopic] = useState(initialPrefs.researchTopic);
  const [configExpanded, setConfigExpanded] = useState(!summaryMarkdown);

  const [copied, setCopied] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Persist user's checkbox selections and research field/topic
  useEffect(() => {
    try {
      const payload: SavedSummaryPrefs = {
        selectedSections,
        researchField,
        researchTopic,
      };
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [selectedSections, researchField, researchTopic]);

  const toggleSection = (id: SummarySectionId) => {
    setSelectedSections((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const applyPreset = (sections: SummarySectionId[]) => {
    setSelectedSections([...sections]);
  };

  /**
   * Full-paper structured text extraction for `paper-reading` Skill:
   * Extracts clean reading-order text across all pages (up to 36,000 chars)
   * with explicit `--- Page X ---` markers so the LLM can cite exact sections,
   * page numbers, figures/tables, and verifiable references without hallucination.
   */
  const extractDigestText = async (): Promise<string> => {
    const state = useAppStore.getState();
    const parts: string[] = [];
    let charBudget = 36000;

    // LaTeX mode: assemble directly from structured parsed blocks
    if (!pdfDoc) {
      const total = state.docMeta?.numPages ?? 0;
      for (let p = 1; p <= total && charBudget > 0; p++) {
        const blocks = state.pageBlocks[p] ?? [];
        const pageText = blocks.map((b) => b.text).join("\n");
        if (!pageText.trim()) continue;
        const slice = pageText.slice(0, charBudget);
        parts.push(`--- Page ${p} ---\n${slice}`);
        charBudget -= slice.length;
      }
      return parts.join("\n\n");
    }

    const total = pdfDoc.numPages;
    const includeRawRefs = selectedSections.includes("references");
    const includeMeta = selectedSections.includes("metadata");

    for (let p = 1; p <= total && charBudget > 0; p++) {
      const page = await pdfDoc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();

      let pageText = "";
      // On page 1 (metadata/DOI/headers) or last 2 pages (references), include raw text fallback so DOI/citations aren't stripped by header/footer filters
      if ((p === 1 && includeMeta) || (p >= total - 1 && includeRawRefs)) {
        const rawLines: string[] = [];
        for (const item of tc.items) {
          if (typeof item === "object" && item !== null && "str" in item) {
            const s = (item as TextItem).str.trim();
            if (s) rawLines.push(s);
          }
        }
        pageText = rawLines.join(" ");
      } else {
        const blocks = parsePageLayout(tc, vp.width, vp.height, p);
        pageText = blocks.map((b) => b.text).join("\n");
      }

      if (!pageText.trim()) continue;
      const slice = pageText.slice(0, charBudget);
      parts.push(`--- Page ${p} ---\n${slice}`);
      charBudget -= slice.length;
    }

    return parts.join("\n\n");
  };

  const handleGenerate = async () => {
    if (selectedSections.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setConfigExpanded(false);
    setExtracting(true);
    try {
      const digest = await extractDigestText();
      setExtracting(false);
      await generatePaperSummary(
        digest,
        {
          selectedSections,
          researchField,
          researchTopic,
        },
        controller.signal
      );
    } catch {
      setExtracting(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleCopy = async () => {
    if (!summaryMarkdown) return;
    await navigator.clipboard.writeText(summaryMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleExport = async () => {
    if (!summaryMarkdown || !docMeta) return;
    const baseName = docMeta.fileName.replace(/\.(pdf|tex|zip|tar\.gz|tgz|tar|gz)$/i, "");
    await exportMarkdownFile(`${baseName}_精读报告.md`, summaryMarkdown);
  };

  const isBusy = extracting || summaryStatus === "streaming";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Sub-header */}
      <div
        className="px-4 py-2 border-b flex items-center justify-between text-xs shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="font-semibold">Paper-Reading 文献精读</span>
        <div className="flex items-center gap-1.5">
          {summaryMarkdown && !isBusy && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer"
                title="复制 Markdown"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? "已复制" : "复制"}</span>
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer"
                title="导出为 .md 精读笔记"
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出 MD</span>
              </button>
            </>
          )}

          {isBusy ? (
            <button
              type="button"
              onClick={handleStop}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-red-500/12 text-red-500 hover:bg-red-500/20 font-medium cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" />
              停止
            </button>
          ) : (
            <button
              type="button"
              disabled={selectedSections.length === 0}
              onClick={handleGenerate}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 font-medium cursor-pointer disabled:opacity-40"
            >
              {summaryMarkdown ? (
                <RefreshCw className="w-3 h-3" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{summaryMarkdown ? "按勾选项重生成" : "按勾选项总结"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Skill Section Selector Drawer */}
      <div
        className="border-b shrink-0 text-xs"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={() => setConfigExpanded((v) => !v)}
          className="w-full px-4 py-2 flex items-center justify-between hover:bg-slate-200/40 dark:hover:bg-slate-700/40 transition-colors cursor-pointer select-none"
        >
          <span className="flex items-center gap-1.5 font-medium opacity-85">
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-500" />
            <span>精读模块选择</span>
            <span className="px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-600 dark:text-blue-400 text-[10px] font-semibold">
              已选 {selectedSections.length}/{SUMMARY_SECTIONS.length}
            </span>
          </span>
          {configExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 opacity-60" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 opacity-60" />
          )}
        </button>

        {configExpanded && (
          <div className="px-4 pb-3 pt-1 space-y-2.5">
            {/* Quick presets */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1 flex-wrap">
                {SUMMARY_PRESETS.map((preset) => {
                  const isMatch =
                    preset.sections.length === selectedSections.length &&
                    preset.sections.every((id) => selectedSections.includes(id));
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.sections)}
                      className={`px-2 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
                        isMatch
                          ? "border-blue-500 bg-blue-500/14 text-blue-600 dark:text-blue-400 font-medium"
                          : "border-slate-300/70 dark:border-slate-700 opacity-75 hover:opacity-100"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() =>
                  setSelectedSections(
                    selectedSections.length === SUMMARY_SECTIONS.length
                      ? []
                      : SUMMARY_SECTIONS.map((s) => s.id)
                  )
                }
                className="text-[11px] opacity-60 hover:opacity-100 hover:underline cursor-pointer"
              >
                {selectedSections.length === SUMMARY_SECTIONS.length ? "清空" : "全选"}
              </button>
            </div>

            {/* 11 Selectable Checkboxes */}
            <div className="grid grid-cols-2 gap-1.5">
              {SUMMARY_SECTIONS.map((sec) => {
                const checked = selectedSections.includes(sec.id);
                return (
                  <label
                    key={sec.id}
                    title={sec.shortDesc}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-[11px] cursor-pointer transition-colors select-none ${
                      checked
                        ? "border-blue-500/50 bg-blue-500/8 text-blue-700 dark:text-blue-300 font-medium"
                        : "border-slate-300/60 dark:border-slate-700/80 opacity-70 hover:opacity-100"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSection(sec.id)}
                      className="rounded accent-blue-600 shrink-0"
                    />
                    <span className="truncate">{sec.label}</span>
                  </label>
                );
              })}
            </div>

            {/* Optional Research Field & Topic inputs (for review relevance & highlights) */}
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <input
                type="text"
                value={researchField}
                onChange={(e) => setResearchField(e.target.value)}
                placeholder="所属领域（可选，如：多媒体取证）"
                className="px-2.5 py-1.5 rounded-md border bg-transparent text-[11px] outline-none focus:border-blue-500"
                style={{ borderColor: "var(--border-subtle)" }}
              />
              <input
                type="text"
                value={researchTopic}
                onChange={(e) => setResearchTopic(e.target.value)}
                placeholder="综述/研究方向（可选，留空则泛读）"
                className="px-2.5 py-1.5 rounded-md border bg-transparent text-[11px] outline-none focus:border-blue-500"
                style={{ borderColor: "var(--border-subtle)" }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Report Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 select-text">
        {summaryError && (
          <div className="mb-3 p-3 rounded-lg border border-red-400/40 bg-red-500/10 text-red-500 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{summaryError}</span>
          </div>
        )}

        {extracting ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs opacity-70">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
            <span>正在提取论文全文、页码定位与图表元数据...</span>
          </div>
        ) : summaryMarkdown ? (
          <div className="ai-markdown">
            <ReactMarkdown
              remarkPlugins={[remarkMath, remarkGfm]}
              rehypePlugins={[rehypeKatex]}
            >
              {summaryMarkdown}
            </ReactMarkdown>
            {summaryStatus === "streaming" && (
              <span className="inline-block w-2 h-4 bg-blue-500 animate-pulse ml-1 align-middle" />
            )}
          </div>
        ) : (
          <div className="py-10 flex flex-col items-center text-center px-4">
            <div className="w-10 h-10 rounded-xl bg-purple-500/12 text-purple-500 flex items-center justify-center mb-3">
              <Sparkles className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold mb-1.5">
              已内置 Paper-Reading 学术精读 Skill
            </h3>
            <p className="text-xs opacity-65 leading-relaxed mb-4 max-w-xs">
              勾选上方需要的分析模块，严格遵循零编造、原文页码定位与事实/【AI评价】分离规范生成精读报告。
            </p>
            <button
              type="button"
              disabled={selectedSections.length === 0}
              onClick={handleGenerate}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-sm cursor-pointer disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" />
              开始生成精读报告（{selectedSections.length} 项）
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
