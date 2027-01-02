import React, { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { Toolbar } from "./components/Toolbar";
import { OutlineSidebar } from "./components/OutlineSidebar";
import { PdfViewer } from "./components/PdfViewer";
import { LatexViewer } from "./components/LatexViewer";
import { AiSidebar } from "./components/AiSidebar";
import { EmptyState } from "./components/EmptyState";
import { SettingsModal } from "./components/SettingsModal";
import { UpdateModal } from "./components/UpdateModal";
import { useAppStore } from "./store/useAppStore";
import { computePdfHash } from "./lib/fileHash";
import { abortAllLLMRequests } from "./lib/llmClient";
import { extractArchiveFiles, isSupportedLatexFileName } from "./lib/archiveExtract";
import { parseLatexProject } from "./lib/latexParser";
import { resolveLatexFigureAssets } from "./lib/latexAssets";
import {
  checkLatestRelease,
  loadUpdatePrefs,
  type ReleaseInfo,
} from "./lib/updateChecker";
import { detectOutlineFromPdf } from "./lib/outlineDetector";
import {
  getLaunchPdfFile,
  loadCachedSummary,
  loadCachedTranslations,
  pickDocumentFile,
  pickLatexFolder,
  type OpenedDocumentFile,
} from "./lib/platform";
import type { OutlineItem } from "./types";

// Configure PDF.js worker using Vite ESM asset URL
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

async function resolveOutlineItems(
  pdfDoc: PDFDocumentProxy,
  rawItems: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>
): Promise<OutlineItem[]> {
  if (!rawItems) return [];
  const results: OutlineItem[] = [];
  for (const item of rawItems) {
    let pageNumber: number | null = null;
    try {
      let dest = item.dest;
      if (typeof dest === "string") {
        dest = await pdfDoc.getDestination(dest);
      }
      if (Array.isArray(dest) && dest[0]) {
        const idx = await pdfDoc.getPageIndex(dest[0]);
        pageNumber = idx + 1;
      }
    } catch {
      pageNumber = null;
    }

    const children = item.items?.length
      ? await resolveOutlineItems(pdfDoc, item.items)
      : [];

    results.push({
      title: item.title,
      pageNumber,
      items: children,
    });
  }
  return results;
}

export const App: React.FC = () => {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("正在高速加载文档...");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [availableRelease, setAvailableRelease] = useState<ReleaseInfo | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const outlineAbortRef = useRef<AbortController | null>(null);
  const docLoadSeqRef = useRef(0);

  const runAutoOutlineDetection = useCallback(async (doc: PDFDocumentProxy) => {
    outlineAbortRef.current?.abort();
    const controller = new AbortController();
    outlineAbortRef.current = controller;

    useAppStore.getState().setOutlineDetecting(true);
    try {
      const detected = await detectOutlineFromPdf(doc, { signal: controller.signal });
      if (controller.signal.aborted) return;
      useAppStore
        .getState()
        .setOutline(detected, detected.length > 0 ? "auto" : "none");
    } catch {
      if (!controller.signal.aborted) {
        useAppStore.getState().setOutline([], "none");
      }
    } finally {
      if (!controller.signal.aborted) {
        useAppStore.getState().setOutlineDetecting(false);
      }
    }
  }, []);

  const theme = useAppStore((s) => s.theme);
  const docMeta = useAppStore((s) => s.docMeta);
  const outlineOpen = useAppStore((s) => s.outlineOpen);
  const aiSidebarOpen = useAppStore((s) => s.aiSidebarOpen);

  // Sync theme class on document root
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "sepia");
    if (theme === "dark") root.classList.add("dark");
    else if (theme === "sepia") root.classList.add("sepia");
  }, [theme]);

  const loadPdfBytes = useCallback(
    async (fileName: string, bytes: Uint8Array, filePath?: string) => {
      const seq = ++docLoadSeqRef.current;
      setLoadingLabel("正在高速加载 PDF 文档...");
      setLoadingPdf(true);
      setLoadError(null);
      abortAllLLMRequests();
      outlineAbortRef.current?.abort();

      try {
        // Destroy previous PDFDocumentProxy cleanly
        if (pdfDocRef.current) {
          await pdfDocRef.current.destroy();
          pdfDocRef.current = null;
        }

        const fileHash = await computePdfHash(bytes);
        // Pass a copy because PDF.js transfers the ArrayBuffer to the WebWorker
        const task = pdfjsLib.getDocument({ data: bytes.slice() });
        const doc = await task.promise;
        if (docLoadSeqRef.current !== seq) {
          await doc.destroy().catch(() => {});
          return;
        }
        pdfDocRef.current = doc;
        setPdfDoc(doc);

        useAppStore.getState().setDocument({
          fileName,
          filePath,
          fileHash,
          numPages: doc.numPages,
          docType: "pdf",
        });

        // Hydrate cached translations & literature summary in parallel
        const [cachedTrans, cachedSummary, rawOutline] = await Promise.all([
          loadCachedTranslations(fileHash),
          loadCachedSummary(fileHash),
          doc.getOutline().catch(() => null),
        ]);

        if (Object.keys(cachedTrans).length > 0) {
          useAppStore.getState().hydrateTranslations(cachedTrans);
        }
        if (cachedSummary) {
          useAppStore.getState().setSummaryMarkdown(cachedSummary);
          useAppStore.getState().setSummaryStatus("done", null);
        }
        let hasEmbeddedOutline = false;
        if (rawOutline && rawOutline.length > 0) {
          const parsedOutline = await resolveOutlineItems(doc, rawOutline);
          if (parsedOutline.length > 0) {
            useAppStore.getState().setOutline(parsedOutline, "embedded");
            hasEmbeddedOutline = true;
          }
        }
        if (!hasEmbeddedOutline) {
          // Non-blocking background heading detection when PDF has no embedded bookmarks
          void runAutoOutlineDetection(doc);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(`无法打开 PDF 文件：${msg}`);
      } finally {
        setLoadingPdf(false);
      }
    },
    [runAutoOutlineDetection]
  );

  const loadLatexProjectFiles = useCallback(
    async (
      displayName: string,
      files: Map<string, Uint8Array>,
      hashSourceBytes: Uint8Array,
      filePath?: string,
      preferredMainFile?: string
    ) => {
      const seq = ++docLoadSeqRef.current;
      setLoadingLabel("正在解析 LaTeX 源码与排版结构...");
      setLoadingPdf(true);
      setLoadError(null);
      abortAllLLMRequests();
      outlineAbortRef.current?.abort();

      try {
        if (pdfDocRef.current) {
          await pdfDocRef.current.destroy();
          pdfDocRef.current = null;
        }
        setPdfDoc(null);

        const parsed = parseLatexProject(files, preferredMainFile);
        const hashBytes =
          hashSourceBytes.byteLength > 0
            ? hashSourceBytes
            : new TextEncoder().encode(
                Array.from(files.keys()).sort().join("|") +
                  ":" +
                  parsed.title +
                  ":" +
                  parsed.rawPageLatex[1]?.slice(0, 512)
              );
        const fileHash = await computePdfHash(hashBytes);

        if (docLoadSeqRef.current !== seq) return;

        const store = useAppStore.getState();
        store.setDocument({
          fileName: displayName,
          filePath,
          fileHash,
          numPages: parsed.numPages,
          title: parsed.title,
          docType: "latex",
          mainTexFile: parsed.mainFile,
          sourceFileCount: files.size,
        });
        store.setAllPageBlocks(parsed.pages);
        store.setRawPageLatex(parsed.rawPageLatex);
        store.setOutline(parsed.outline, parsed.outline.length > 0 ? "latex" : "none");

        // Hydrate cached translations & literature summary in parallel
        const [cachedTrans, cachedSummary] = await Promise.all([
          loadCachedTranslations(fileHash),
          loadCachedSummary(fileHash),
        ]);
        if (docLoadSeqRef.current !== seq) return;
        if (Object.keys(cachedTrans).length > 0) {
          useAppStore.getState().hydrateTranslations(cachedTrans);
        }
        if (cachedSummary) {
          useAppStore.getState().setSummaryMarkdown(cachedSummary);
          useAppStore.getState().setSummaryStatus("done", null);
        }

        // Resolve figure images (PNG/JPG/SVG/vector PDFs) asynchronously so text renders immediately
        if (Object.keys(parsed.figureAssetRefs).length > 0) {
          void resolveLatexFigureAssets(files, parsed.figureAssetRefs).then((resolved) => {
            if (docLoadSeqRef.current !== seq) return;
            const s = useAppStore.getState();
            for (const [blockId, snapshots] of Object.entries(resolved)) {
              const m = blockId.match(/^p-(\d+)-/);
              if (!m) continue;
              s.updateBlockFigureSnapshots(Number(m[1]), blockId, snapshots);
            }
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(`无法解析 LaTeX 源码：${msg}`);
      } finally {
        setLoadingPdf(false);
      }
    },
    []
  );

  const loadOpenedDocument = useCallback(
    async (opened: OpenedDocumentFile) => {
      if (opened.kind === "pdf") {
        await loadPdfBytes(opened.fileName, opened.bytes, opened.filePath);
        return;
      }
      if (opened.kind === "latex-folder" && opened.projectFiles) {
        await loadLatexProjectFiles(
          opened.fileName,
          opened.projectFiles,
          opened.bytes,
          opened.filePath,
          opened.preferredMainFile
        );
        return;
      }
      try {
        setLoadingLabel("正在解压 LaTeX 源码包...");
        setLoadingPdf(true);
        setLoadError(null);
        const extracted = await extractArchiveFiles(opened.fileName, opened.bytes);
        await loadLatexProjectFiles(
          opened.fileName,
          extracted,
          opened.bytes,
          opened.filePath,
          opened.preferredMainFile
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(`无法打开 LaTeX 压缩包：${msg}`);
        setLoadingPdf(false);
      }
    },
    [loadLatexProjectFiles, loadPdfBytes]
  );

  const handleOpenFile = useCallback(async () => {
    const opened = await pickDocumentFile();
    if (!opened) return;
    await loadOpenedDocument(opened);
  }, [loadOpenedDocument]);

  const handleOpenLatexFolder = useCallback(async () => {
    const opened = await pickLatexFolder();
    if (!opened) return;
    await loadOpenedDocument(opened);
  }, [loadOpenedDocument]);

  const handleDropFile = useCallback(
    async (file: File) => {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      await loadOpenedDocument({
        fileName: file.name,
        bytes,
        kind: isSupportedLatexFileName(file.name) ? "latex-file" : "pdf",
      });
    },
    [loadOpenedDocument]
  );

  // Check if launched via Windows double-click on a .pdf or LaTeX file
  useEffect(() => {
    getLaunchPdfFile().then((opened) => {
      if (opened) {
        void loadOpenedDocument(opened);
      }
    });
  }, [loadOpenedDocument]);

  // Global keyboard shortcuts (Ctrl+O open, Ctrl+F search, Ctrl+\ toggle AI sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        handleOpenFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        useAppStore.getState().setSearchOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        const curr = useAppStore.getState().aiSidebarOpen;
        useAppStore.getState().setAiSidebarOpen(!curr);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenFile]);

  // Keep AI sidebar width clamped proportionally when window shrinks
  useEffect(() => {
    const onResize = () => {
      const { aiSidebarOpen: isOpen, aiSidebarWidth: w, setAiSidebarWidth } =
        useAppStore.getState();
      if (isOpen && w > window.innerWidth * 0.65) {
        setAiSidebarWidth(w);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Optional silent check for new GitHub Release after startup
  useEffect(() => {
    const prefs = loadUpdatePrefs();
    if (!prefs.autoCheck) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      checkLatestRelease(controller.signal)
        .then((res) => {
          if (
            res.hasUpdate &&
            res.latest &&
            res.latest.version !== loadUpdatePrefs().ignoredVersion
          ) {
            setAvailableRelease(res.latest);
          }
        })
        .catch(() => {
          // Silent failure on network / API rate limit
        });
    }, 2500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  // Allow dropping a PDF or LaTeX source file/archive anywhere on the app window
  const handleWindowDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = Array.from(e.dataTransfer.files).find((f) => {
      const low = f.name.toLowerCase();
      return low.endsWith(".pdf") || isSupportedLatexFileName(low);
    });
    if (file) void handleDropFile(file);
  };

  const isLatexOpen = docMeta?.docType === "latex";

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleWindowDrop}
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-app)", color: "var(--text-primary)" }}
    >
      <Toolbar onOpenFile={handleOpenFile} />

      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        {loadingPdf && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/20 backdrop-blur-[1px]">
            <div className="px-4 py-2.5 rounded-lg bg-white dark:bg-slate-800 shadow-lg text-xs font-medium">
              {loadingLabel}
            </div>
          </div>
        )}

        {loadError && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-red-600 text-white text-xs shadow-lg">
            {loadError}
          </div>
        )}

        {pdfDoc ? (
          <>
            {outlineOpen && (
              <OutlineSidebar
                onRedetectOutline={() => void runAutoOutlineDetection(pdfDoc)}
              />
            )}
            <PdfViewer pdfDoc={pdfDoc} />
            {aiSidebarOpen && <AiSidebar pdfDoc={pdfDoc} />}
          </>
        ) : isLatexOpen ? (
          <>
            {outlineOpen && <OutlineSidebar />}
            <LatexViewer />
            {aiSidebarOpen && <AiSidebar pdfDoc={null} />}
          </>
        ) : (
          <EmptyState
            onOpenFile={handleOpenFile}
            onOpenLatexFolder={handleOpenLatexFolder}
            onDropFile={handleDropFile}
          />
        )}
      </main>

      <SettingsModal onUpdateAvailable={setAvailableRelease} />
      <UpdateModal
        release={availableRelease}
        onClose={() => setAvailableRelease(null)}
      />
    </div>
  );
};

export default App;
