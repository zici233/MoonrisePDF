import React, { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { Sparkles, Copy, Check } from "lucide-react";
import { PdfPage } from "./PdfPage";
import { useAppStore } from "../store/useAppStore";
import { alignElementToAnchorY } from "../lib/scrollSync";
import type { PageDimensions } from "../types";

interface PdfViewerProps {
  pdfDoc: PDFDocumentProxy;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({ pdfDoc }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [defaultDim, setDefaultDim] = useState<PageDimensions>({ width: 595, height: 842 });
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const [copiedSelection, setCopiedSelection] = useState(false);

  const currentPage = useAppStore((s) => s.currentPage);
  const jumpTargetPage = useAppStore((s) => s.jumpTargetPage);
  const scale = useAppStore((s) => s.scale);
  const theme = useAppStore((s) => s.theme);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const focusSync = useAppStore((s) => s.focusSync);
  const annotationTool = useAppStore((s) => s.annotationTool);

  const setCurrentPage = useAppStore((s) => s.setCurrentPage);
  const setFocusedBlockId = useAppStore((s) => s.setFocusedBlockId);
  const requestJumpToPage = useAppStore((s) => s.requestJumpToPage);
  const setScale = useAppStore((s) => s.setScale);
  const setAiSidebarOpen = useAppStore((s) => s.setAiSidebarOpen);
  const setActiveAiTab = useAppStore((s) => s.setActiveAiTab);
  const setSelectedQuote = useAppStore((s) => s.setSelectedQuote);
  const setAnnotationTool = useAppStore((s) => s.setAnnotationTool);

  // Press Escape to exit Highlighter / Eraser mode cleanly
  useEffect(() => {
    if (annotationTool === "none") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAnnotationTool("none");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [annotationTool, setAnnotationTool]);

  // Measure page 1 dimensions for virtualized placeholders
  useEffect(() => {
    let cancelled = false;
    pdfDoc.getPage(1).then((p) => {
      if (cancelled) return;
      const vp = p.getViewport({ scale: 1 });
      setDefaultDim({ width: vp.width, height: vp.height });
    });
    return () => {
      cancelled = true;
    };
  }, [pdfDoc]);

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElsRef.current.set(pageNumber, el);
    } else {
      pageElsRef.current.delete(pageNumber);
    }
  }, []);

  // Track visible page via scroll position (lightweight & accurate)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const containerRect = container.getBoundingClientRect();
        const anchorY = containerRect.top + containerRect.height * 0.35;

        let bestPage = currentPage;
        let minDist = Infinity;

        for (const [pageNum, el] of pageElsRef.current.entries()) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= anchorY && rect.bottom >= anchorY) {
            bestPage = pageNum;
            break;
          }
          const center = (rect.top + rect.bottom) / 2;
          const dist = Math.abs(center - anchorY);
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
  }, [currentPage, setCurrentPage]);

  // Handle programmatic page jumps (from toolbar input or outline click)
  useEffect(() => {
    if (jumpTargetPage === null) return;
    const el = pageElsRef.current.get(jumpTargetPage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      setCurrentPage(jumpTargetPage);
    }
    requestJumpToPage(null);
  }, [jumpTargetPage, requestJumpToPage, setCurrentPage]);

  // Align left PDF block vertically to the exact eye-line Y coordinate clicked on the right sidebar
  useEffect(() => {
    if (!focusSync || focusSync.source !== "right") return;
    const match = focusSync.blockId.match(/^p-(\d+)-/);
    if (!match) return;
    const targetPage = Number(match[1]);
    const pageEl = pageElsRef.current.get(targetPage);
    const blocks = useAppStore.getState().pageBlocks[targetPage];
    const block = blocks?.find((b) => b.id === focusSync.blockId);
    const container = containerRef.current;

    if (!pageEl || !block || !container) return;

    const cRect = container.getBoundingClientRect();
    const blockTopClientY =
      pageEl.getBoundingClientRect().top + block.bbox.y * pageEl.clientHeight;
    const desiredTop =
      focusSync.anchorTop !== null ? focusSync.anchorTop : cRect.top + cRect.height * 0.25;

    const { actualTop, reachedAnchor } = alignElementToAnchorY(
      container,
      blockTopClientY,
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

  // Ctrl + Wheel zoom support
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

  // Floating selection toolbar for quick Ask AI / Copy (disabled during Highlighter/Eraser mode)
  const handleMouseUp = () => {
    if (useAppStore.getState().annotationTool !== "none") {
      setSelectionPopup(null);
      return;
    }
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

  const filterClass =
    theme === "dark"
      ? "pdf-filter-dark"
      : theme === "sepia"
      ? "pdf-filter-sepia"
      : "";

  const pages = Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1);

  return (
    <div
      ref={containerRef}
      onMouseUp={handleMouseUp}
      onMouseDown={() => setSelectionPopup(null)}
      className={`relative flex-1 h-full overflow-auto px-6 pt-4 pb-[45vh] ${filterClass}`}
      style={{ backgroundColor: "var(--bg-canvas-area)" }}
    >
      {pages.map((pageNum) => {
        const isNearViewport = Math.abs(pageNum - currentPage) <= 2;
        return (
          <PdfPage
            key={pageNum}
            pdfDoc={pdfDoc}
            pageNumber={pageNum}
            scale={scale}
            isNearViewport={isNearViewport}
            defaultDim={defaultDim}
            searchQuery={searchQuery}
            registerPageEl={registerPageEl}
          />
        );
      })}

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
            复制
          </button>
        </div>
      )}
    </div>
  );
};
