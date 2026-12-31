import React, { useCallback, useEffect, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { TranslatedReplicaPage } from "./TranslatedReplicaPage";
import { useAppStore } from "../store/useAppStore";

interface TranslatedReplicaViewProps {
  pdfDoc: PDFDocumentProxy;
}

export const TranslatedReplicaView: React.FC<TranslatedReplicaViewProps> = ({ pdfDoc }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const blockElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastSyncedPageRef = useRef<number>(0);

  const currentPage = useAppStore((s) => s.currentPage);
  const focusedBlockId = useAppStore((s) => s.focusedBlockId);

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) pageElsRef.current.set(pageNumber, el);
    else pageElsRef.current.delete(pageNumber);
  }, []);

  const registerBlockEl = useCallback((blockId: string, el: HTMLDivElement | null) => {
    if (el) blockElsRef.current.set(blockId, el);
    else blockElsRef.current.delete(blockId);
  }, []);

  // Smoothly scroll the Chinese document to match left PDF's currentPage
  useEffect(() => {
    if (lastSyncedPageRef.current === currentPage) return;
    lastSyncedPageRef.current = currentPage;
    const el = pageElsRef.current.get(currentPage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [currentPage]);

  // Smoothly scroll to the exact paragraph when clicked from the left PDF
  useEffect(() => {
    if (!focusedBlockId) return;
    const el = blockElsRef.current.get(focusedBlockId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focusedBlockId]);

  const pages = Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1);

  return (
    <div
      ref={containerRef}
      className="relative flex-1 h-full overflow-y-auto px-5 py-3"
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
