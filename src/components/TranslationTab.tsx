import React, { useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import {
  RefreshCw,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  Play,
  Settings,
  ZoomIn,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import {
  abortPageTranslationsExcept,
  translatePageBlocks,
  translateSingleBlock,
} from "../lib/llmClient";
import { TranslatedReplicaView } from "./TranslatedReplicaView";
import { ImageLightboxModal } from "./ImageLightboxModal";
import { alignElementToAnchorY } from "../lib/scrollSync";
import type { ParagraphBlock, TranslationViewMode } from "../types";

const EMPTY_BLOCKS: ParagraphBlock[] = [];

interface TranslationTabProps {
  pdfDoc: PDFDocumentProxy | null;
  mode: TranslationViewMode;
}

export const TranslationTab: React.FC<TranslationTabProps> = ({ pdfDoc, mode }) => {
  const currentPage = useAppStore((s) => s.currentPage);
  const theme = useAppStore((s) => s.theme);
  const rawBlocks = useAppStore((s) => s.pageBlocks[currentPage] ?? EMPTY_BLOCKS);
  // Memoize filtered prose + display-math blocks so streaming deltas do not recreate `blocks`
  const blocks = useMemo(
    () =>
      rawBlocks.filter(
        (b) =>
          b.kind === "heading" ||
          b.kind === "paragraph" ||
          b.kind === "caption" ||
          b.kind === "math"
      ),
    [rawBlocks]
  );
  const translations = useAppStore((s) => s.translations);
  const llmConfig = useAppStore((s) => s.llmConfig);
  const hoveredBlockId = useAppStore((s) => s.hoveredBlockId);
  const focusedBlockId = useAppStore((s) => s.focusedBlockId);
  const focusSync = useAppStore((s) => s.focusSync);

  const setHoveredBlockId = useAppStore((s) => s.setHoveredBlockId);
  const setFocusedBlockId = useAppStore((s) => s.setFocusedBlockId);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const [revealedSource, setRevealedSource] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<{
    src: string;
    caption: string;
    isTable: boolean;
  } | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const listContainerRef = useRef<HTMLDivElement | null>(null);

  // Auto-translate current visible page with 350ms scroll debounce
  useEffect(() => {
    if (!llmConfig.autoTranslateVisible || blocks.length === 0) return;
    const hasKeyOrLocal =
      llmConfig.apiKey.trim().length > 0 ||
      llmConfig.baseUrl.includes("localhost") ||
      llmConfig.baseUrl.includes("127.0.0.1");
    if (!hasKeyOrLocal) return;

    const timer = setTimeout(() => {
      abortPageTranslationsExcept(currentPage);
      translatePageBlocks(blocks, false);
    }, 350);

    return () => clearTimeout(timer);
  }, [currentPage, blocks, llmConfig.autoTranslateVisible, llmConfig.apiKey, llmConfig.baseUrl]);

  // Align right card vertically to the exact eye-line Y coordinate clicked on the left document
  useEffect(() => {
    if (mode !== "cards" || !focusSync || focusSync.source !== "left") return;
    const container = listContainerRef.current;
    const el = cardRefs.current.get(focusSync.blockId);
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
        source: "right",
        anchorTop: actualTop,
        isBounceBack: true,
      });
    }
  }, [focusSync, blocks, mode, setFocusedBlockId]);

  const hasApiReady =
    llmConfig.apiKey.trim().length > 0 ||
    llmConfig.baseUrl.includes("localhost") ||
    llmConfig.baseUrl.includes("127.0.0.1");

  const toggleSource = (id: string) => {
    setRevealedSource((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Sub-header controls */}
      <div
        className="px-4 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold truncate">
            {mode === "replica" ? `第 ${currentPage} 页原版对照` : `第 ${currentPage} 页对照`}
          </span>
          <span className="opacity-50 shrink-0">· {blocks.length} 个语义段</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={blocks.length === 0}
            onClick={() => translatePageBlocks(blocks, false)}
            className="flex items-center gap-1 px-2 py-1 rounded bg-blue-500/12 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 font-medium cursor-pointer disabled:opacity-40"
            title="翻译当前页未翻译段落"
          >
            <Play className="w-3 h-3" />
            翻译本页
          </button>
          <button
            type="button"
            disabled={blocks.length === 0}
            onClick={() => translatePageBlocks(blocks, true)}
            className="p-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-40"
            title="强制重新翻译本页"
          >
            <RefreshCw className="w-3.5 h-3.5 opacity-70" />
          </button>
        </div>
      </div>

      {/* API Key missing prompt */}
      {!hasApiReady && (
        <div className="mx-3 mt-3 p-3 rounded-lg border border-amber-400/40 bg-amber-500/10 text-xs flex items-center justify-between gap-2">
          <span className="leading-relaxed">
            尚未配置大模型 API Key，请先配置后开启实时流式翻译。
          </span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white font-medium hover:bg-amber-700 cursor-pointer"
          >
            <Settings className="w-3 h-3" />
            去配置
          </button>
        </div>
      )}

      {/* Main Content: Streaming Cards vs In-Place Visual Replica */}
      {mode === "replica" ? (
        <TranslatedReplicaView pdfDoc={pdfDoc} />
      ) : (
        <div
          ref={listContainerRef}
          className="flex-1 overflow-y-auto px-3 pt-3 pb-[45vh] space-y-2.5 select-text"
        >
        {blocks.length === 0 ? (
          <div className="py-16 text-center text-xs opacity-55">
            正在解析当前页学术版面（或当前页为纯图片/扫描页）...
          </div>
        ) : (
          blocks.map((block) => {
            const rawEntry = translations[block.id];
            const entry = rawEntry && rawEntry.sourceText === block.text ? rawEntry : undefined;
            const isHovered = hoveredBlockId === block.id;
            const isFocused = focusedBlockId === block.id;
            const showSource = revealedSource[block.id] ?? false;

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

              const captionLabel = entry?.translatedText?.trim() || block.text;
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
                      className="group/img relative rounded-md border p-2 flex justify-center overflow-hidden cursor-zoom-in transition-shadow hover:shadow-md"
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
                        className="max-w-full max-h-[260px] object-contain"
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
                ref={(el) => {
                  if (el) cardRefs.current.set(block.id, el);
                  else cardRefs.current.delete(block.id);
                }}
                onMouseEnter={() => setHoveredBlockId(block.id)}
                onMouseLeave={() => setHoveredBlockId(null)}
                onClick={(e) => {
                  const anchorTop = e.currentTarget.getBoundingClientRect().top;
                  setFocusedBlockId(block.id, { source: "right", anchorTop });
                }}
                className={`group rounded-lg border p-3 transition-all cursor-pointer ${
                  isFocused
                    ? "border-blue-500 shadow-sm"
                    : isHovered
                    ? "border-blue-400/70"
                    : "border-transparent hover:border-slate-300/70 dark:hover:border-slate-700"
                }`}
                style={{
                  backgroundColor: isFocused
                    ? "rgba(59, 130, 246, 0.08)"
                    : isHovered
                    ? "rgba(59, 130, 246, 0.05)"
                    : "rgba(148, 163, 184, 0.06)",
                }}
              >
                {/* Card Header */}
                <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px] opacity-60">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700/70 font-medium">
                      {block.kind === "heading"
                        ? "标题"
                        : block.kind === "caption"
                        ? block.figurePosition === "below"
                          ? "表格说明"
                          : block.figurePosition === "above"
                          ? "插图说明"
                          : "图表说明"
                        : block.kind === "math"
                        ? "公式块"
                        : block.kind === "table"
                        ? "表格"
                        : `段落 ${block.index + 1}`}
                    </span>
                    {entry?.status === "streaming" && (
                      <span className="flex items-center gap-1 text-blue-500">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        翻译中
                      </span>
                    )}
                    {entry?.status === "queued" && (
                      <span className="opacity-70">排队中...</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSource(block.id);
                      }}
                      className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                      title={showSource ? "隐藏原文" : "查看提取的英文原文"}
                    >
                      {showSource ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        translateSingleBlock(block, true);
                      }}
                      className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                      title="重新翻译此段"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Cropped figure snapshot positioned above its caption */}
                {block.kind === "caption" &&
                  block.figurePosition === "above" &&
                  renderFigureSnapshot()}

                {/* Display math cropped image snapshot (zero-hallucination formula preview) */}
                {block.mathSnapshot && (
                  <div
                    className="my-1.5 p-2.5 rounded-md border flex justify-center overflow-x-auto"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor:
                        theme === "dark" ? "rgba(15, 23, 42, 0.45)" : "transparent",
                    }}
                  >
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
                )}

                {/* Translation content */}
                {entry?.status === "error" ? (
                  <div className="flex items-start gap-1.5 text-xs text-red-500">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{entry.error}</span>
                  </div>
                ) : entry?.translatedText ? (
                  <div
                    className={`ai-markdown ${
                      block.kind === "heading" ? "font-semibold text-base" : ""
                    }`}
                  >
                    <ReactMarkdown
                      remarkPlugins={[remarkMath, remarkGfm]}
                      rehypePlugins={[rehypeKatex]}
                    >
                      {entry.translatedText}
                    </ReactMarkdown>
                  </div>
                ) : entry?.status === "streaming" || entry?.status === "queued" ? (
                  <div className="space-y-1.5 py-1 animate-pulse">
                    <div className="h-3 bg-slate-300/60 dark:bg-slate-700/60 rounded w-11/12" />
                    <div className="h-3 bg-slate-300/60 dark:bg-slate-700/60 rounded w-4/5" />
                  </div>
                ) : block.kind === "math" && block.mathSnapshot ? null : block.kind === "math" && block.text.trim().startsWith("$$") ? (
                  <div className="ai-markdown overflow-x-auto text-center">
                    <ReactMarkdown
                      remarkPlugins={[remarkMath, remarkGfm]}
                      rehypePlugins={[rehypeKatex]}
                    >
                      {block.text}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="text-xs opacity-60 leading-relaxed line-clamp-3">
                    {block.text}
                  </div>
                )}

                {/* Cropped table snapshot positioned below its caption */}
                {block.kind === "caption" &&
                  block.figurePosition === "below" &&
                  renderFigureSnapshot()}

                {/* Optional expandable English source text */}
                {showSource && (
                  <div
                    className="mt-2.5 pt-2 border-t text-xs opacity-70 leading-relaxed font-serif"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    {block.text}
                  </div>
                )}
              </div>
            );
          })
        )}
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
