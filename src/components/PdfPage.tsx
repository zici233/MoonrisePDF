import React, { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/types/src/display/api";
import { parsePageLayout } from "../lib/layoutParser";
import { cropTrimmedRegionFromCanvas } from "../lib/canvasCrop";
import { useAppStore } from "../store/useAppStore";
import type { HighlightColor, NormalizedBBox, PageDimensions } from "../types";

const HIGHLIGHT_COLORS: Record<HighlightColor, { light: string; dark: string }> = {
  yellow: { light: "#fef08a", dark: "rgba(250, 204, 21, 0.32)" },
  green: { light: "#bbf7d0", dark: "rgba(74, 222, 128, 0.30)" },
  blue: { light: "#bfdbfe", dark: "rgba(96, 165, 250, 0.32)" },
  pink: { light: "#fbcfe8", dark: "rgba(244, 114, 182, 0.32)" },
};

function applySearchHighlights(container: HTMLDivElement | null, query: string) {
  if (!container) return;
  const q = query.trim().toLowerCase();
  const spans = container.querySelectorAll("span");
  spans.forEach((span) => {
    if (q && span.textContent && span.textContent.toLowerCase().includes(q)) {
      span.style.backgroundColor = "rgba(250, 204, 21, 0.45)";
      span.style.borderRadius = "2px";
    } else {
      span.style.backgroundColor = "";
    }
  });
}

/** Merge small adjacent DOMRect slices on the same line into clean continuous highlight bands */
function mergeLineRects(rects: NormalizedBBox[]): NormalizedBBox[] {
  if (rects.length <= 1) return rects;
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const merged: NormalizedBBox[] = [];

  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (
      last &&
      Math.abs(r.y - last.y) <= Math.max(r.h, last.h) * 0.45 &&
      r.x <= last.x + last.w + 0.015
    ) {
      const xMin = Math.min(last.x, r.x);
      const yMin = Math.min(last.y, r.y);
      const xMax = Math.max(last.x + last.w, r.x + r.w);
      const yMax = Math.max(last.y + last.h, r.y + r.h);
      last.x = xMin;
      last.y = yMin;
      last.w = xMax - xMin;
      last.h = yMax - yMin;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

interface PdfPageProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  isNearViewport: boolean;
  defaultDim: PageDimensions;
  searchQuery: string;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export const PdfPage: React.FC<PdfPageProps> = React.memo(
  ({
    pdfDoc,
    pageNumber,
    scale,
    isNearViewport,
    defaultDim,
    searchQuery,
    registerPageEl,
  }) => {
    const pageContainerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const textLayerRef = useRef<HTMLDivElement | null>(null);
    const renderTaskRef = useRef<RenderTask | null>(null);
    const dragStartRef = useRef<{ x: number; y: number } | null>(null);
    const [pageDim, setPageDim] = useState<PageDimensions>(defaultDim);
    const [dragPreview, setDragPreview] = useState<NormalizedBBox | null>(null);

    const aiSidebarOpen = useAppStore((s) => s.aiSidebarOpen);
    const theme = useAppStore((s) => s.theme);
    const blocks = useAppStore((s) => s.pageBlocks[pageNumber]);
    const hoveredBlockId = useAppStore((s) => s.hoveredBlockId);
    const focusedBlockId = useAppStore((s) => s.focusedBlockId);
    const annotationTool = useAppStore((s) => s.annotationTool);
    const highlightColor = useAppStore((s) => s.highlightColor);
    const allHighlights = useAppStore((s) => s.highlights);

    const setCurrentPage = useAppStore((s) => s.setCurrentPage);
    const setHoveredBlockId = useAppStore((s) => s.setHoveredBlockId);
    const setFocusedBlockId = useAppStore((s) => s.setFocusedBlockId);
    const setPageBlocks = useAppStore((s) => s.setPageBlocks);
    const updateBlockSnapshot = useAppStore((s) => s.updateBlockSnapshot);
    const updateBlockFigureSnapshot = useAppStore((s) => s.updateBlockFigureSnapshot);
    const addHighlight = useAppStore((s) => s.addHighlight);
    const removeHighlight = useAppStore((s) => s.removeHighlight);

    const pageHighlights = useMemo(
      () => allHighlights.filter((h) => h.pageNumber === pageNumber),
      [allHighlights, pageNumber]
    );

    const displayWidth = Math.round(pageDim.width * scale);
    const displayHeight = Math.round(pageDim.height * scale);

    useEffect(() => {
      if (!isNearViewport) {
        // Release GPU canvas memory when scrolled far outside viewport
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (textLayerRef.current) {
          textLayerRef.current.innerHTML = "";
        }
        return;
      }

      let cancelled = false;

      const render = async () => {
        try {
          const page = await pdfDoc.getPage(pageNumber);
          if (cancelled) return;

          const baseViewport = page.getViewport({ scale: 1 });
          setPageDim((prev) =>
            Math.abs(prev.width - baseViewport.width) > 1 ||
            Math.abs(prev.height - baseViewport.height) > 1
              ? { width: baseViewport.width, height: baseViewport.height }
              : prev
          );

          const viewport = page.getViewport({ scale });
          const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

          const canvas = canvasRef.current;
          if (!canvas || cancelled) return;

          // Cancel any in-flight render
          if (renderTaskRef.current) {
            renderTaskRef.current.cancel();
            renderTaskRef.current = null;
          }

          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          const ctx = canvas.getContext("2d", { alpha: false });
          if (!ctx) return;

          const renderTask = page.render({
            canvasContext: ctx,
            viewport,
            transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
          });
          renderTaskRef.current = renderTask;
          await renderTask.promise;
          if (cancelled) return;

          // Extract text content once for TextLayer + Academic Layout Parser
          const textContent = await page.getTextContent();
          if (cancelled) return;

          // Render selectable TextLayer
          const textDiv = textLayerRef.current;
          if (textDiv) {
            textDiv.innerHTML = "";
            textDiv.style.setProperty("--scale-factor", String(scale));
            const textLayer = new pdfjsLib.TextLayer({
              textContentSource: textContent,
              container: textDiv,
              viewport,
            });
            await textLayer.render();
            if (!cancelled) {
              applySearchHighlights(textDiv, useAppStore.getState().searchQuery);
            }
          }

          // Parse academic layout blocks if not yet parsed for this page
          const existingBlocks = useAppStore.getState().pageBlocks[pageNumber];
          let parsed = existingBlocks;
          if (!parsed) {
            parsed = parsePageLayout(
              textContent,
              baseViewport.width,
              baseViewport.height,
              pageNumber
            );
            setPageBlocks(pageNumber, parsed);
          }

          // Crop crisp formula image snapshots for display-math blocks (with generous padding for radicals/fractions)
          if (parsed && canvas.width > 0 && canvas.height > 0) {
            const padPxX = Math.round(8 * dpr);
            const padPxY = Math.round(6 * dpr);
            for (const b of parsed) {
              if (b.kind === "math" && !b.mathSnapshot) {
                try {
                  const sx = Math.max(0, Math.floor(b.bbox.x * canvas.width) - padPxX);
                  const sy = Math.max(0, Math.floor(b.bbox.y * canvas.height) - padPxY);
                  const ex = Math.min(canvas.width, Math.ceil((b.bbox.x + b.bbox.w) * canvas.width) + padPxX);
                  const ey = Math.min(canvas.height, Math.ceil((b.bbox.y + b.bbox.h) * canvas.height) + padPxY);
                  const sw = ex - sx;
                  const sh = ey - sy;
                  if (sw > 12 && sh > 10) {
                    const cropCanvas = document.createElement("canvas");
                    cropCanvas.width = sw;
                    cropCanvas.height = sh;
                    const cropCtx = cropCanvas.getContext("2d");
                    if (cropCtx) {
                      cropCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
                      updateBlockSnapshot(pageNumber, b.id, cropCanvas.toDataURL("image/png"));
                    }
                  }
                } catch {
                  // ignore snapshot failure
                }
              } else if (b.kind === "caption" && b.figureBox && !b.figureSnapshot) {
                const figUrl = cropTrimmedRegionFromCanvas(canvas, b.figureBox, dpr);
                if (figUrl) {
                  updateBlockFigureSnapshot(pageNumber, b.id, figUrl);
                }
              }
            }
          }
        } catch (err: unknown) {
          // Ignore expected RenderingCancelledException during fast scroll/zoom
          if (err && typeof err === "object" && "name" in err && err.name === "RenderingCancelledException") {
            return;
          }
        }
      };

      render();

      return () => {
        cancelled = true;
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }
      };
    }, [pdfDoc, pageNumber, scale, isNearViewport, setPageBlocks, updateBlockSnapshot, updateBlockFigureSnapshot]);

    // Highlight search matches in TextLayer spans
    useEffect(() => {
      applySearchHighlights(textLayerRef.current, searchQuery);
    }, [searchQuery, isNearViewport, scale]);

    const handleHighlightMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      if (annotationTool !== "highlighter" || e.button !== 0) return;
      const el = pageContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      dragStartRef.current = {
        x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
      };
      setDragPreview(null);
    };

    const handleHighlightMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (annotationTool !== "highlighter" || !dragStartRef.current || e.buttons !== 1) return;
      // Only show freehand box preview if user isn't actively selecting text
      const selText = window.getSelection()?.toString().trim();
      if (selText && selText.length > 0) {
        if (dragPreview) setDragPreview(null);
        return;
      }
      const el = pageContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const cy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const sx = dragStartRef.current.x;
      const sy = dragStartRef.current.y;
      const w = Math.abs(cx - sx);
      const h = Math.abs(cy - sy);
      if (w > 0.012 || h > 0.008) {
        setDragPreview({
          x: Math.min(sx, cx),
          y: Math.min(sy, cy),
          w: Math.max(w, 0.006),
          h: Math.max(h, 0.014),
        });
      }
    };

    const handleHighlightMouseUp = () => {
      if (annotationTool !== "highlighter") return;
      const el = pageContainerRef.current;
      const start = dragStartRef.current;
      const preview = dragPreview;
      dragStartRef.current = null;
      setDragPreview(null);

      if (!el) return;
      const pageRect = el.getBoundingClientRect();

      // 1. Primary path: snap cleanly to selected PDF text lines
      const sel = window.getSelection();
      const selText = sel?.toString().trim() || "";
      if (sel && sel.rangeCount > 0 && selText.length > 0) {
        const range = sel.getRangeAt(0);
        const clientRects = Array.from(range.getClientRects());
        const normRects: NormalizedBBox[] = [];

        for (const cr of clientRects) {
          if (cr.width < 2 || cr.height < 2) continue;
          // Ensure rect falls inside this page
          const overlapX = Math.min(cr.right, pageRect.right) - Math.max(cr.left, pageRect.left);
          const overlapY = Math.min(cr.bottom, pageRect.bottom) - Math.max(cr.top, pageRect.top);
          if (overlapX <= 0 || overlapY <= 0) continue;

          const x = Math.max(0, (cr.left - pageRect.left) / pageRect.width);
          const y = Math.max(0, (cr.top - pageRect.top) / pageRect.height);
          const w = Math.min(1 - x, cr.width / pageRect.width);
          const h = Math.min(1 - y, cr.height / pageRect.height);
          if (w > 0.002 && h > 0.002) {
            normRects.push({ x, y, w, h });
          }
        }

        if (normRects.length > 0) {
          addHighlight({
            id: `hl-${pageNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pageNumber,
            color: highlightColor,
            rects: mergeLineRects(normRects),
            text: selText.slice(0, 300),
            createdAt: Date.now(),
          });
          sel.removeAllRanges();
          return;
        }
      }

      // 2. Fallback path: freehand box highlight (great for equations, figures, or scanned pages)
      if (start && preview && (preview.w > 0.014 || preview.h > 0.014)) {
        addHighlight({
          id: `hl-${pageNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pageNumber,
          color: highlightColor,
          rects: [preview],
          createdAt: Date.now(),
        });
      }
    };

    return (
      <div
        ref={(el) => {
          pageContainerRef.current = el;
          registerPageEl(pageNumber, el);
        }}
        data-page-number={pageNumber}
        onMouseDown={handleHighlightMouseDown}
        onMouseMove={handleHighlightMouseMove}
        onMouseUp={handleHighlightMouseUp}
        className={`relative mx-auto my-3 shadow-md bg-white transition-shadow ${
          annotationTool === "highlighter"
            ? "cursor-text"
            : annotationTool === "eraser"
            ? "cursor-cell select-none"
            : ""
        }`}
        style={{ width: displayWidth, height: displayHeight }}
      >
        {isNearViewport ? (
          <>
            <canvas ref={canvasRef} className="block" />
            <div
              ref={textLayerRef}
              className={`textLayer ${annotationTool === "eraser" ? "pointer-events-none" : ""}`}
            />

            {/* User Highlighter Annotations Layer: blend directly against PDF canvas so ink stays 100% crisp black */}
            {(pageHighlights.length > 0 || dragPreview) && (
              <div
                className={`absolute inset-0 pointer-events-none ${
                  theme === "dark" ? "mix-blend-lighten" : "mix-blend-multiply"
                }`}
              >
                {pageHighlights.map((hl) =>
                  hl.rects.map((r, rIdx) => (
                    <div
                      key={`${hl.id}-${rIdx}`}
                      onMouseDown={
                        annotationTool === "eraser"
                          ? (e) => {
                              e.stopPropagation();
                              removeHighlight(hl.id);
                            }
                          : undefined
                      }
                      onMouseEnter={
                        annotationTool === "eraser"
                          ? (e) => {
                              if (e.buttons === 1) {
                                removeHighlight(hl.id);
                              }
                            }
                          : undefined
                      }
                      title={annotationTool === "eraser" ? "点击或滑过擦除此高亮" : undefined}
                      className={`absolute rounded-[2px] transition-opacity ${
                        annotationTool === "eraser"
                          ? "pointer-events-auto cursor-pointer hover:ring-2 hover:ring-red-500/80 hover:opacity-45"
                          : "pointer-events-none"
                      }`}
                      style={{
                        left: `${r.x * 100}%`,
                        top: `${r.y * 100}%`,
                        width: `${r.w * 100}%`,
                        height: `${r.h * 100}%`,
                        backgroundColor:
                          theme === "dark"
                            ? HIGHLIGHT_COLORS[hl.color].dark
                            : HIGHLIGHT_COLORS[hl.color].light,
                      }}
                    />
                  ))
                )}

                {dragPreview && (
                  <div
                    className="absolute rounded-[2px] pointer-events-none"
                    style={{
                      left: `${dragPreview.x * 100}%`,
                      top: `${dragPreview.y * 100}%`,
                      width: `${dragPreview.w * 100}%`,
                      height: `${dragPreview.h * 100}%`,
                      backgroundColor:
                        theme === "dark"
                          ? HIGHLIGHT_COLORS[highlightColor].dark
                          : HIGHLIGHT_COLORS[highlightColor].light,
                    }}
                  />
                )}
              </div>
            )}

            {/* Bidirectional Paragraph Highlight Overlay (only active when AI sidebar is open) */}
            {aiSidebarOpen && blocks && blocks.length > 0 && (
              <div className="pointer-events-none absolute inset-0 z-10">
                {blocks.map((block) => {
                  const isHovered = hoveredBlockId === block.id;
                  const isFocused = focusedBlockId === block.id;
                  if (!isHovered && !isFocused) return null;
                  return (
                    <div
                      key={block.id}
                      className="absolute rounded-sm transition-all duration-150"
                      style={{
                        left: `${block.bbox.x * 100}%`,
                        top: `${block.bbox.y * 100}%`,
                        width: `${block.bbox.w * 100}%`,
                        height: `${block.bbox.h * 100}%`,
                        backgroundColor: isFocused
                          ? "rgba(59, 130, 246, 0.16)"
                          : "rgba(96, 165, 250, 0.12)",
                        boxShadow: isFocused
                          ? "0 0 0 2px rgba(59, 130, 246, 0.72)"
                          : "0 0 0 1px rgba(96, 165, 250, 0.58)",
                      }}
                    />
                  );
                })}
              </div>
            )}

            {/* Subtle left-margin clickable anchor dots when AI sidebar is open */}
            {aiSidebarOpen && blocks && blocks.length > 0 && (
              <div className="pointer-events-none absolute inset-0 z-20">
                {blocks
                  .filter((b) => b.kind !== "table")
                  .map((block) => {
                  const isActive =
                    hoveredBlockId === block.id || focusedBlockId === block.id;
                  return (
                    <button
                      key={`dot-${block.id}`}
                      type="button"
                      title="点击定位右侧对应译文"
                      onMouseEnter={() => setHoveredBlockId(block.id)}
                      onMouseLeave={() => setHoveredBlockId(null)}
                      onClick={(e) => {
                        const pageEl = pageContainerRef.current;
                        const anchorTop = pageEl
                          ? pageEl.getBoundingClientRect().top + block.bbox.y * pageEl.clientHeight
                          : e.currentTarget.getBoundingClientRect().top;
                        if (pageNumber !== useAppStore.getState().currentPage) {
                          setCurrentPage(pageNumber);
                        }
                        setFocusedBlockId(block.id, { source: "left", anchorTop });
                      }}
                      className={`pointer-events-auto absolute -left-3 w-2 h-2 rounded-full transition-all cursor-pointer ${
                        isActive
                          ? "bg-blue-500 scale-125 opacity-100"
                          : "bg-slate-400/50 opacity-40 hover:opacity-100 hover:bg-blue-500"
                      }`}
                      style={{
                        top: `${(block.bbox.y + block.bbox.h * 0.15) * 100}%`,
                      }}
                    />
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs select-none">
            第 {pageNumber} 页
          </div>
        )}
      </div>
    );
  }
);
