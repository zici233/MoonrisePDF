import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import { Loader2, RefreshCw, ZoomIn } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { translateSingleBlock } from "../lib/llmClient";
import { ImageLightboxModal } from "./ImageLightboxModal";

interface TranslatedReplicaPageProps {
  pageNumber: number;
  isNearViewport: boolean;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
  registerBlockEl: (blockId: string, el: HTMLDivElement | null) => void;
}

export const TranslatedReplicaPage: React.FC<TranslatedReplicaPageProps> = React.memo(
  ({ pageNumber, isNearViewport, registerPageEl, registerBlockEl }) => {
    const rawBlocks = useAppStore((s) => s.pageBlocks[pageNumber]);
    const theme = useAppStore((s) => s.theme);
    const translations = useAppStore((s) => s.translations);
    const hoveredBlockId = useAppStore((s) => s.hoveredBlockId);
    const focusedBlockId = useAppStore((s) => s.focusedBlockId);
    const setHoveredBlockId = useAppStore((s) => s.setHoveredBlockId);
    const setFocusedBlockId = useAppStore((s) => s.setFocusedBlockId);
    const [lightbox, setLightbox] = useState<{
      src: string;
      caption: string;
      isTable: boolean;
    } | null>(null);

    // Display clean prose (headings, paragraphs, captions) plus cropped original display-math snapshots
    const blocks = rawBlocks?.filter(
      (b) =>
        b.kind === "heading" ||
        b.kind === "paragraph" ||
        b.kind === "caption" ||
        b.kind === "math"
    );

    return (
      <article
        ref={(el) => registerPageEl(pageNumber, el as HTMLDivElement | null)}
        data-replica-page={pageNumber}
        className="mx-auto my-4 w-full max-w-[760px] rounded-md border shadow-sm transition-colors"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        {/* Clean Document-Flow Content (Zero Overlap, Zero Clipping, Zero Table/Image Noise) */}
        <div
          className="px-8 py-6 space-y-3.5 select-text"
          style={{
            fontFamily:
              '"PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", system-ui, sans-serif',
          }}
        >
          {!blocks || blocks.length === 0 ? (
            <div className="py-12 text-center text-xs opacity-50">
              {isNearViewport
                ? "正在解析本页正文（或本页仅含图表）..."
                : `第 ${pageNumber} 页`}
            </div>
          ) : (
            blocks.map((block) => {
              const rawEntry = translations[block.id];
              // Guard against stale cache from earlier layout versions
              const entry = rawEntry && rawEntry.sourceText === block.text ? rawEntry : undefined;
              const translated = entry?.translatedText?.trim();
              const isHovered = hoveredBlockId === block.id;
              const isFocused = focusedBlockId === block.id;
              const isStreaming = entry?.status === "streaming";
              const isQueued = entry?.status === "queued";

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
                : undefined;

              // Structural typography & semantic color hierarchy based on content role
              const typographyClass =
                block.kind === "heading"
                  ? block.headingLevel === 1
                    ? "text-[18.5px] font-bold leading-[1.4] text-slate-900 dark:text-slate-50 mt-2.5 pb-1 border-b border-slate-200/70 dark:border-slate-700/70"
                    : block.headingLevel === 3
                    ? "text-[14.5px] font-semibold leading-[1.5] text-slate-800 dark:text-slate-200 mt-1"
                    : "text-[16px] font-semibold leading-[1.45] text-blue-950 dark:text-blue-200 mt-1.5"
                  : block.kind === "caption"
                  ? "text-[12.5px] leading-[1.65] text-slate-500 dark:text-slate-400 border-l-2 border-blue-400/50 pl-3"
                  : block.isFootnote
                  ? "text-[12px] leading-[1.62] text-slate-500 dark:text-slate-400"
                  : "text-[14px] leading-[1.82] text-slate-800 dark:text-slate-200 text-justify";

              const renderFigureSnapshot = () => {
                if (block.kind !== "caption") return null;
                const isTable = block.figurePosition === "below";
                const imgs =
                  block.figureSnapshots && block.figureSnapshots.length > 0
                    ? block.figureSnapshots
                    : block.figureSnapshot
                    ? [block.figureSnapshot]
                    : [];

                if (imgs.length === 0) {
                  if (isTable && block.tableMarkdown) {
                    return (
                      <div
                        className="my-2 overflow-x-auto rounded-md border p-2 text-xs"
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
                    );
                  }
                  return null;
                }

                const captionLabel = translated || block.text;
                return (
                  <div
                    className={`my-2 grid gap-2 ${
                      imgs.length > 1 ? "grid-cols-2" : "grid-cols-1"
                    }`}
                  >
                    {imgs.map((src, i) => (
                      <div
                        key={`${block.id}-snap-${i}`}
                        role="button"
                        tabIndex={0}
                        title={isTable ? "点击放大查看表格原图" : "点击放大查看插图原图"}
                        onClick={(e) => {
                          e.stopPropagation();
                          setLightbox({
                            src,
                            caption: captionLabel,
                            isTable,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            setLightbox({
                              src,
                              caption: captionLabel,
                              isTable,
                            });
                          }
                        }}
                        className={`group/img relative rounded-md border p-2 flex justify-center overflow-hidden cursor-zoom-in transition-shadow hover:shadow-md ${
                          isTable ? "" : "shadow-xs"
                        }`}
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: isTable
                            ? "transparent"
                            : theme === "dark"
                            ? "rgba(255, 255, 255, 0.93)"
                            : "#ffffff",
                        }}
                      >
                        <img
                          src={src}
                          alt={isTable ? "表格原图" : "插图原图"}
                          className="max-w-full max-h-[340px] object-contain"
                          style={
                            isTable
                              ? theme === "dark"
                                ? { filter: "invert(0.88) hue-rotate(180deg)", mixBlendMode: "screen" }
                                : { mixBlendMode: "multiply" }
                              : theme === "dark"
                              ? { filter: "brightness(0.95)" }
                              : undefined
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
                );
              };

              return (
                <div
                  key={block.id}
                  ref={(el) => registerBlockEl(block.id, el)}
                  onMouseEnter={() => setHoveredBlockId(block.id)}
                  onMouseLeave={() => setHoveredBlockId(null)}
                  onClick={(e) => {
                    const anchorTop = e.currentTarget.getBoundingClientRect().top;
                    setFocusedBlockId(block.id, { source: "right", anchorTop });
                  }}
                  className="group relative rounded-md pl-2.5 pr-7 py-1.5 -mx-2.5 transition-all cursor-pointer"
                  style={highlightStyle}
                >
                  {block.kind === "caption" &&
                    block.figurePosition === "above" &&
                    renderFigureSnapshot()}

                  {block.kind === "math" && block.mathSnapshot ? (
                    <div className="my-2 py-1.5 flex justify-center overflow-x-auto">
                      <img
                        src={block.mathSnapshot}
                        alt="公式原图"
                        className="max-h-28 object-contain"
                        style={
                          theme === "dark"
                            ? { filter: "invert(0.88) hue-rotate(180deg)", mixBlendMode: "screen" }
                            : { mixBlendMode: "multiply" }
                        }
                      />
                    </div>
                  ) : block.kind === "math" && block.text.trim().startsWith("$$") ? (
                    <div className="replica-markdown my-2 py-1 overflow-x-auto text-center">
                      <ReactMarkdown
                        remarkPlugins={[remarkMath, remarkGfm]}
                        rehypePlugins={[rehypeKatex]}
                      >
                        {block.text}
                      </ReactMarkdown>
                    </div>
                  ) : translated ? (
                    <div
                      className={`replica-markdown ${typographyClass} ${
                        block.align === "center" ? "text-center" : ""
                      }`}
                    >
                      <ReactMarkdown
                        remarkPlugins={[remarkMath, remarkGfm]}
                        rehypePlugins={[rehypeKatex]}
                      >
                        {translated}
                      </ReactMarkdown>
                    </div>
                  ) : isStreaming || isQueued ? (
                    <div className="flex items-center gap-2 text-xs opacity-60 py-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500 shrink-0" />
                      <span className="truncate">{block.text}</span>
                    </div>
                  ) : (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        const anchorTop = e.currentTarget.getBoundingClientRect().top;
                        setFocusedBlockId(block.id, { source: "right", anchorTop });
                        translateSingleBlock(block, false);
                      }}
                      title="点击立即翻译此段"
                      className="text-[13px] leading-[1.7] opacity-55 hover:opacity-85 transition-opacity"
                    >
                      {block.text}
                    </div>
                  )}

                  {block.kind === "caption" &&
                    block.figurePosition === "below" &&
                    renderFigureSnapshot()}

                  {/* Subtle hover re-translate button in reserved right gutter */}
                  {translated && !isStreaming && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        translateSingleBlock(block, true);
                      }}
                      title="重新翻译此段"
                      className="opacity-0 group-hover:opacity-75 hover:!opacity-100 absolute right-1.5 top-1.5 p-1 rounded bg-slate-200/80 dark:bg-slate-700/80 transition-opacity cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {lightbox && (
          <ImageLightboxModal
            src={lightbox.src}
            caption={lightbox.caption}
            isTable={lightbox.isTable}
            onClose={() => setLightbox(null)}
          />
        )}
      </article>
    );
  }
);
