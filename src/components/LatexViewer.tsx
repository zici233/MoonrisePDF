import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import { Sparkles, Copy, Check, Code2, FileText, ZoomIn } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { alignElementToAnchorY } from "../lib/scrollSync";
import { ImageLightboxModal } from "./ImageLightboxModal";
import type { ParagraphBlock } from "../types";

const EMPTY_BLOCKS: ParagraphBlock[] = [];

function highlightQueryInMarkdown(text: string, query: string): string {
  const q = query.trim();
  if (q.length < 2) return text;
  // Avoid breaking math delimiters or URLs with naive replacements
  if (text.includes("$") || text.includes("](")) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(${escaped})`, "gi"), "==$1==");
}

export const LatexViewer: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLElement>>(new Map());
  const blockElsRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const docMeta = useAppStore((s) => s.docMeta);
  const pageBlocksMap = useAppStore((s) => s.pageBlocks);
  const rawPageLatex = useAppStore((s) => s.rawPageLatex);
  const currentPage = useAppStore((s) => s.currentPage);
  const jumpTargetPage = useAppStore((s) => s.jumpTargetPage);
  const scale = useAppStore((s) => s.scale);
  const theme = useAppStore((s) => s.theme);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const hoveredBlockId = useAppStore((s) => s.hoveredBlockId);
  const focusedBlockId = useAppStore((s) => s.focusedBlockId);
  const focusSync = useAppStore((s) => s.focusSync);
  const aiSidebarOpen = useAppStore((s) => s.aiSidebarOpen);

  const setCurrentPage = useAppStore((s) => s.setCurrentPage);
  const requestJumpToPage = useAppStore((s) => s.requestJumpToPage);
  const setScale = useAppStore((s) => s.setScale);
  const setHoveredBlockId = useAppStore((s) => s.setHoveredBlockId);
  const setFocusedBlockId = useAppStore((s) => s.setFocusedBlockId);
  const setAiSidebarOpen = useAppStore((s) => s.setAiSidebarOpen);
  const setActiveAiTab = useAppStore((s) => s.setActiveAiTab);
  const setSelectedQuote = useAppStore((s) => s.setSelectedQuote);

  const [sourcePages, setSourcePages] = useState<Record<number, boolean>>({});
  const [lightbox, setLightbox] = useState<{
    src: string;
    caption: string;
    isTable: boolean;
  } | null>(null);
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const [copiedSelection, setCopiedSelection] = useState(false);

  const numPages = docMeta?.numPages ?? 0;

  const registerPageEl = useCallback((pageNumber: number, el: HTMLElement | null) => {
    if (el) pageElsRef.current.set(pageNumber, el);
    else pageElsRef.current.delete(pageNumber);
  }, []);

  const registerBlockEl = useCallback((blockId: string, el: HTMLDivElement | null) => {
    if (el) blockElsRef.current.set(blockId, el);
    else blockElsRef.current.delete(blockId);
  }, []);

  // Scroll-tracked current page
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const containerRect = container.getBoundingClientRect();
        const anchorY = containerRect.top + containerRect.height * 0.3;

        let bestPage = useAppStore.getState().currentPage;
        let minDist = Infinity;

        for (const [pageNum, el] of pageElsRef.current.entries()) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= anchorY && rect.bottom >= anchorY) {
            bestPage = pageNum;
            break;
          }
          const dist = Math.abs((rect.top + rect.bottom) * 0.5 - anchorY);
          if (dist < minDist) {
            minDist = dist;
            bestPage = pageNum;
          }
        }

        if (bestPage !== useAppStore.getState().currentPage) {
          setCurrentPage(bestPage);
        }
      });
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [numPages, setCurrentPage]);

  // Programmatic page jumps from toolbar / outline
  useEffect(() => {
    if (jumpTargetPage === null) return;
    const el = pageElsRef.current.get(jumpTargetPage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      setCurrentPage(jumpTargetPage);
    }
    requestJumpToPage(null);
  }, [jumpTargetPage, requestJumpToPage, setCurrentPage]);

  // Align clicked right-side block to the exact eye-line Y coordinate on left LaTeX viewer
  useEffect(() => {
    if (!focusSync || focusSync.source !== "right") return;
    const container = containerRef.current;
    const el = blockElsRef.current.get(focusSync.blockId);
    if (!container || !el) return;

    const cRect = container.getBoundingClientRect();
    const desiredTop =
      focusSync.anchorTop !== null ? focusSync.anchorTop : cRect.top + cRect.height * 0.25;
    const { actualTop, reachedAnchor } = alignElementToAnchorY(
      container,
      el.getBoundingClientRect().top,
      desiredTop
    );

    if (!reachedAnchor && !focusSync.isBounceBack) {
      setFocusedBlockId(focusSync.blockId, {
        source: "left",
        anchorTop: actualTop,
        isBounceBack: true,
      });
    }
  }, [focusSync, setFocusedBlockId]);

  // Ctrl + Wheel zoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        setScale(useAppStore.getState().scale + delta);
      }
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [setScale]);

  const handleMouseUp = () => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() || "";
    if (text.length < 3) {
      setSelectionPopup(null);
      return;
    }
    const range = sel?.getRangeAt(0);
    if (!range) return;
    const rect = range.getBoundingClientRect();
    setSelectionPopup({
      text: text.slice(0, 1200),
      x: rect.left + rect.width / 2,
      y: Math.max(56, rect.top - 44),
    });
    setCopiedSelection(false);
  };

  const handleAskSelection = () => {
    if (!selectionPopup) return;
    setSelectedQuote(selectionPopup.text);
    setAiSidebarOpen(true);
    setActiveAiTab("chat");
    setSelectionPopup(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleCopySelection = async () => {
    if (!selectionPopup) return;
    await navigator.clipboard.writeText(selectionPopup.text);
    setCopiedSelection(true);
    setTimeout(() => setSelectionPopup(null), 650);
  };

  const togglePageSource = (pageNum: number) => {
    setSourcePages((prev) => ({ ...prev, [pageNum]: !prev[pageNum] }));
  };

  const zoomRatio = Math.max(0.7, Math.min(1.8, scale / 1.2));
  const pages = Array.from({ length: numPages }, (_, i) => i + 1);
  const queryLower = searchQuery.trim().toLowerCase();

  return (
    <div
      ref={containerRef}
      onMouseUp={handleMouseUp}
      onMouseDown={() => setSelectionPopup(null)}
      className="relative flex-1 h-full overflow-auto px-6 py-4"
      style={{ backgroundColor: "var(--bg-canvas-area)" }}
    >
      <div
        className="mx-auto space-y-5 pb-[45vh]"
        style={{ maxWidth: `${Math.round(780 * zoomRatio)}px` }}
      >
        {pages.map((pageNum) => {
          const blocks = pageBlocksMap[pageNum] ?? EMPTY_BLOCKS;
          const showSource = sourcePages[pageNum] ?? false;

          return (
            <article
              key={pageNum}
              ref={(el) => registerPageEl(pageNum, el)}
              data-latex-page={pageNum}
              className="rounded-md border shadow-md overflow-hidden transition-colors"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
                fontSize: `${Math.round(14 * zoomRatio * 10) / 10}px`,
              }}
            >
              {/* Subtle page header bar */}
              <div
                className="px-6 py-2 border-b flex items-center justify-between text-[11px] select-none"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor:
                    theme === "dark"
                      ? "rgba(15, 23, 42, 0.35)"
                      : theme === "sepia"
                      ? "rgba(180, 140, 80, 0.08)"
                      : "rgba(241, 245, 249, 0.65)",
                }}
              >
                <span className="opacity-60 font-medium tabular-nums">
                  第 {pageNum} 页 / 共 {numPages} 页
                  {pageNum === 1 && docMeta?.mainTexFile && (
                    <span className="ml-2 font-mono opacity-75">{docMeta.mainTexFile}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => togglePageSource(pageNum)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 opacity-75 hover:opacity-100 cursor-pointer"
                  title={showSource ? "切换回排版视图" : "查看本页 LaTeX 源码"}
                >
                  {showSource ? (
                    <>
                      <FileText className="w-3 h-3" />
                      排版视图
                    </>
                  ) : (
                    <>
                      <Code2 className="w-3 h-3" />
                      查看源码
                    </>
                  )}
                </button>
              </div>

              {showSource ? (
                <pre
                  className="p-6 overflow-x-auto text-xs leading-relaxed font-mono whitespace-pre-wrap break-words select-text"
                  style={{
                    backgroundColor:
                      theme === "dark" ? "rgba(2, 6, 23, 0.45)" : "rgba(248, 250, 252, 0.85)",
                  }}
                >
                  {rawPageLatex[pageNum] || "% (空页)"}
                </pre>
              ) : (
                <div
                  className="px-10 py-8 space-y-4 select-text"
                  style={{
                    fontFamily:
                      '"Times New Roman", "Cambria", "Noto Serif", "PingFang SC", "Microsoft YaHei UI", serif',
                  }}
                >
                  {blocks.map((block) => {
                    const isHovered = hoveredBlockId === block.id;
                    const isFocused = focusedBlockId === block.id;
                    const matchesSearch =
                      queryLower.length >= 2 &&
                      block.text.toLowerCase().includes(queryLower);

                    const imgs =
                      block.figureSnapshots && block.figureSnapshots.length > 0
                        ? block.figureSnapshots
                        : block.figureSnapshot
                        ? [block.figureSnapshot]
                        : [];

                    const highlightStyle: React.CSSProperties | undefined = isFocused
                      ? {
                          backgroundColor: "rgba(59, 130, 246, 0.09)",
                          boxShadow: "0 0 0 2px rgba(59, 130, 246, 0.65)",
                        }
                      : isHovered
                      ? {
                          backgroundColor: "rgba(59, 130, 246, 0.05)",
                          boxShadow: "0 0 0 1px rgba(96, 165, 250, 0.55)",
                        }
                      : matchesSearch
                      ? {
                          backgroundColor: "rgba(250, 204, 21, 0.16)",
                          boxShadow: "0 0 0 1px rgba(234, 179, 8, 0.45)",
                        }
                      : undefined;

                    const typographyClass =
                      block.kind === "heading"
                        ? block.headingLevel === 1
                          ? block.align === "center"
                            ? "text-[1.48em] font-bold leading-[1.35] text-center mb-1"
                            : "text-[1.22em] font-bold leading-[1.4] mt-3 pb-1 border-b border-slate-200/70 dark:border-slate-700/70"
                          : block.headingLevel === 3
                          ? "text-[1.03em] font-semibold leading-[1.45] mt-1"
                          : "text-[1.12em] font-semibold leading-[1.45] mt-2"
                        : block.kind === "caption"
                        ? "text-[0.88em] leading-[1.6] opacity-80 border-l-2 border-blue-400/50 pl-3"
                        : block.isFootnote
                        ? "text-[0.85em] leading-[1.6] opacity-75"
                        : "text-[1em] leading-[1.72] text-justify";

                    const renderContent =
                      block.kind === "math"
                        ? block.text
                        : queryLower.length >= 2 && matchesSearch
                        ? highlightQueryInMarkdown(block.text, searchQuery)
                        : block.text;

                    return (
                      <div
                        key={block.id}
                        ref={(el) => registerBlockEl(block.id, el)}
                        onMouseEnter={() => setHoveredBlockId(block.id)}
                        onMouseLeave={() => setHoveredBlockId(null)}
                        onClick={(e) => {
                          const anchorTop = e.currentTarget.getBoundingClientRect().top;
                          if (block.pageNumber !== useAppStore.getState().currentPage) {
                            setCurrentPage(block.pageNumber);
                          }
                          setFocusedBlockId(block.id, { source: "left", anchorTop });
                        }}
                        className="group relative rounded-md px-2.5 py-1 -mx-2.5 transition-all cursor-pointer"
                        style={highlightStyle}
                      >
                        {/* Margin anchor dot synced with right AI translation pane */}
                        {aiSidebarOpen && (
                          <span
                            title="点击定位右侧译文"
                            className={`absolute -left-5 top-2.5 w-2.5 h-2.5 rounded-full transition-all ${
                              isFocused
                                ? "bg-blue-600 scale-125 opacity-100"
                                : isHovered
                                ? "bg-blue-400 opacity-100"
                                : "bg-blue-400/55 opacity-0 group-hover:opacity-100"
                            }`}
                          />
                        )}

                        {/* Figure images placed above caption */}
                        {block.kind === "caption" &&
                          block.figurePosition === "above" &&
                          imgs.length > 0 && (
                            <div
                              className={`my-2.5 grid gap-2 ${
                                imgs.length > 1 ? "grid-cols-2" : "grid-cols-1"
                              }`}
                            >
                              {imgs.map((src, i) => (
                                <div
                                  key={`${block.id}-fig-${i}`}
                                  role="button"
                                  tabIndex={0}
                                  title="点击放大查看插图原图"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLightbox({
                                      src,
                                      caption: block.text,
                                      isTable: false,
                                    });
                                  }}
                                  className="group/img relative rounded-md border p-2 flex justify-center overflow-hidden cursor-zoom-in hover:shadow-md transition-shadow"
                                  style={{
                                    borderColor: "var(--border-subtle)",
                                    backgroundColor:
                                      theme === "dark" ? "rgba(255, 255, 255, 0.93)" : "#ffffff",
                                  }}
                                >
                                  <img
                                    src={src}
                                    alt={block.text}
                                    className="max-w-full max-h-[380px] object-contain"
                                    style={
                                      theme === "dark" ? { filter: "brightness(0.95)" } : undefined
                                    }
                                  />
                                  <span
                                    className="opacity-0 group-hover/img:opacity-100 absolute right-2 top-2 p-1 rounded text-white transition-opacity pointer-events-none"
                                    style={{ backgroundColor: "rgba(15, 23, 42, 0.65)" }}
                                  >
                                    <ZoomIn className="w-3.5 h-3.5" />
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                        {/* Main block content (headings, paragraphs, KaTeX math, captions) */}
                        <div
                          className={`replica-markdown ${typographyClass} ${
                            block.align === "center" ? "text-center" : ""
                          } ${block.kind === "math" ? "overflow-x-auto py-1 text-center" : ""}`}
                        >
                          <ReactMarkdown
                            remarkPlugins={[remarkMath, remarkGfm]}
                            rehypePlugins={[rehypeKatex]}
                          >
                            {renderContent}
                          </ReactMarkdown>
                        </div>

                        {/* LaTeX tabular converted to GFM Markdown table below caption */}
                        {block.kind === "caption" && block.tableMarkdown && (
                          <div
                            className="mt-2.5 overflow-x-auto rounded-md border p-2 text-[0.86em]"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            <div className="ai-markdown">
                              <ReactMarkdown
                                remarkPlugins={[remarkMath, remarkGfm]}
                                rehypePlugins={[rehypeKatex]}
                              >
                                {block.tableMarkdown}
                              </ReactMarkdown>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Floating text-selection quick action bar */}
      {selectionPopup && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-50 -translate-x-1/2 flex items-center gap-1 px-2 py-1 rounded-lg shadow-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs"
          style={{ left: selectionPopup.x, top: selectionPopup.y }}
        >
          <button
            type="button"
            onClick={handleAskSelection}
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-blue-50 dark:hover:bg-blue-900/40 text-blue-600 dark:text-blue-400 font-medium cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI 精读解释
          </button>
          <div className="w-px h-3.5 bg-slate-200 dark:bg-slate-700" />
          <button
            type="button"
            onClick={handleCopySelection}
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            {copiedSelection ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedSelection ? "已复制" : "复制"}
          </button>
        </div>
      )}

      {lightbox && (
        <ImageLightboxModal
          src={lightbox.src}
          caption={lightbox.caption}
          isTable={lightbox.isTable}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};
