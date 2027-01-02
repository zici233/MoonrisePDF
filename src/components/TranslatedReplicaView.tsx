import React, { useCallback, useEffect, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { TranslatedReplicaPage } from "./TranslatedReplicaPage";
import { useAppStore } from "../store/useAppStore";
import { alignElementToAnchorY } from "../lib/scrollSync";

interface TranslatedReplicaViewProps {
  pdfDoc: PDFDocumentProxy | null;
}

export const TranslatedReplicaView: React.FC<TranslatedReplicaViewProps> = ({ pdfDoc }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const blockElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastSyncedPageRef = useRef<number>(0);

  const currentPage = useAppStore((s) => s.currentPage);
  const focusSync = useAppStore((s) => s.focusSync);
  const setFocusedBlockId = useAppStore((s) => s.setFocusedBlockId);
  const docNumPages = useAppStore((s) => s.docMeta?.numPages ?? 0);

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) pageElsRef.current.set(pageNumber, el);
    else pageElsRef.current.delete(pageNumber);
  }, []);

  const registerBlockEl = useCallback((blockId: string, el: HTMLDivElement | null) => {
    if (el) blockElsRef.current.set(blockId, el);
    else blockElsRef.current.delete(blockId);
  }, []);

  // Smoothly scroll the Chinese document to match left PDF's currentPage
  // (skipped when a block-level focusSync already targets a block on this page)
  useEffect(() => {
    if (lastSyncedPageRef.current === currentPage) return;
    lastSyncedPageRef.current = currentPage;
    if (focusSync?.blockId?.startsWith(`p-${currentPage}-`)) return;
    const el = pageElsRef.current.get(currentPage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [currentPage, focusSync]);

  // Align clicked left-side block vertically to the exact eye-line Y coordinate on replica view
  useEffect(() => {
    if (!focusSync || focusSync.source !== "left") return;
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
        source: "right",
        anchorTop: actualTop,
        isBounceBack: true,
      });
    }
  }, [focusSync, setFocusedBlockId]);

  const numPages = docNumPages || pdfDoc?.numPages || 0;
  const pages = Array.from({ length: numPages }, (_, i) => i + 1);

  return (
    <div
      ref={containerRef}
      className="relative flex-1 h-full overflow-y-auto px-5 pt-3 pb-[45vh]"
      style={{ backgroundColor: "var(--bg-canvas-area)" }}
    >
      {pages.map((pageNum) => {
        const isNearViewport = Math.abs(pageNum - currentPage) <= 2;
        return (
          <TranslatedReplicaPage
            key={pageNum}
            pageNumber={pageNum}
            isNearViewport={isNearViewport}
            registerPageEl={registerPageEl}
            registerBlockEl={registerBlockEl}
          />
        );
      })}
    </div>
  );
};
