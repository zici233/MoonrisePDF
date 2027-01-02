import React, { useState, useEffect } from "react";
import {
  FolderOpen,
  PanelLeft,
  PanelRight,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  BookOpenText,
  Settings,
  Search,
  X,
  Languages,
  Highlighter,
  Eraser,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { HighlightColor, ReadingTheme } from "../types";

const HIGHLIGHT_SWATCHES: Array<{ id: HighlightColor; label: string; hex: string }> = [
  { id: "yellow", label: "荧光黄", hex: "#fde047" },
  { id: "green", label: "薄荷绿", hex: "#86efac" },
  { id: "blue", label: "天空蓝", hex: "#93c5fd" },
  { id: "pink", label: "浅粉红", hex: "#f9a8d4" },
];

interface ToolbarProps {
  onOpenFile: () => void;
}

const THEME_CYCLE: ReadingTheme[] = ["light", "sepia", "dark"];
const THEME_LABELS: Record<ReadingTheme, string> = {
  light: "浅色模式",
  sepia: "护眼纸张",
  dark: "深色模式",
};

export const Toolbar: React.FC<ToolbarProps> = ({ onOpenFile }) => {
  const docMeta = useAppStore((s) => s.docMeta);
  const currentPage = useAppStore((s) => s.currentPage);
  const scale = useAppStore((s) => s.scale);
  const theme = useAppStore((s) => s.theme);
  const outlineOpen = useAppStore((s) => s.outlineOpen);
  const aiSidebarOpen = useAppStore((s) => s.aiSidebarOpen);
  const searchOpen = useAppStore((s) => s.searchOpen);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const annotationTool = useAppStore((s) => s.annotationTool);
  const highlightColor = useAppStore((s) => s.highlightColor);

  const requestJumpToPage = useAppStore((s) => s.requestJumpToPage);
  const setScale = useAppStore((s) => s.setScale);
  const setTheme = useAppStore((s) => s.setTheme);
  const setOutlineOpen = useAppStore((s) => s.setOutlineOpen);
  const setAiSidebarOpen = useAppStore((s) => s.setAiSidebarOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setSearchOpen = useAppStore((s) => s.setSearchOpen);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const setAnnotationTool = useAppStore((s) => s.setAnnotationTool);
  const setHighlightColor = useAppStore((s) => s.setHighlightColor);

  const [pageInput, setPageInput] = useState(String(currentPage));

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docMeta) return;
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(1, Math.min(docMeta.numPages, parsed));
      requestJumpToPage(clamped);
    } else {
      setPageInput(String(currentPage));
    }
  };

  const cycleTheme = () => {
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
    setTheme(next);
  };

  return (
    <header
      className="h-12 shrink-0 px-3 border-b flex items-center justify-between gap-2 select-none z-30"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Left: File & Outline */}
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenFile}
          title="打开 PDF / LaTeX 源码 (Ctrl+O)"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer shrink-0"
        >
          <FolderOpen className="w-4 h-4 text-blue-500" />
          <span>打开</span>
        </button>

        {docMeta && (
          <>
            <button
              type="button"
              onClick={() => setOutlineOpen(!outlineOpen)}
              title="切换目录大纲"
              className={`p-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                outlineOpen
                  ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                  : "hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <span
              className="text-xs font-medium truncate opacity-80 ml-1 max-w-[260px]"
              title={docMeta.title || docMeta.fileName}
            >
              {docMeta.fileName}
            </span>
            {docMeta.docType === "latex" && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                LaTeX
              </span>
            )}
          </>
        )}
      </div>

      {/* Center: Pagination & Zoom */}
      {docMeta && (
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5 rounded-md px-1 py-0.5 bg-slate-100/80 dark:bg-slate-800/80">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => requestJumpToPage(Math.max(1, currentPage - 1))}
              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
              title="上一页"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <form onSubmit={handlePageSubmit} className="flex items-center text-xs tabular-nums">
              <input
                type="text"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={handlePageSubmit}
                className="w-9 text-center bg-transparent outline-none font-medium"
              />
              <span className="opacity-50 pr-1.5">/ {docMeta.numPages}</span>
            </form>
            <button
              type="button"
              disabled={currentPage >= docMeta.numPages}
              onClick={() => requestJumpToPage(Math.min(docMeta.numPages, currentPage + 1))}
              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
              title="下一页"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 rounded-md px-1 py-0.5 bg-slate-100/80 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setScale(scale - 0.15)}
              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
              title="缩小"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setScale(1.2)}
              className="px-1.5 text-xs tabular-nums font-medium opacity-80 hover:opacity-100 cursor-pointer"
              title="重置缩放"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setScale(scale + 0.15)}
              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
              title="放大"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Highlighter & Eraser Annotation Tools (PDF mode) */}
          {docMeta.docType !== "latex" && (
          <div className="flex items-center gap-0.5 rounded-md px-1 py-0.5 bg-slate-100/80 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() =>
                setAnnotationTool(annotationTool === "highlighter" ? "none" : "highlighter")
              }
              title="高亮荧光笔（划选文字或拖曳区域高亮，按 Esc 退出）"
              className={`p-1 rounded transition-colors cursor-pointer ${
                annotationTool === "highlighter"
                  ? "bg-amber-400/30 text-amber-700 dark:text-amber-300"
                  : "hover:bg-slate-200/70 dark:hover:bg-slate-700"
              }`}
            >
              <Highlighter className="w-3.5 h-3.5" />
            </button>

            {annotationTool === "highlighter" && (
              <div className="flex items-center gap-1 px-1">
                {HIGHLIGHT_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    title={swatch.label}
                    onClick={() => setHighlightColor(swatch.id)}
                    className={`w-3.5 h-3.5 rounded-full border transition-transform cursor-pointer ${
                      highlightColor === swatch.id
                        ? "scale-125 border-slate-700 dark:border-white ring-1 ring-blue-500"
                        : "border-slate-400/60 hover:scale-110"
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                setAnnotationTool(annotationTool === "eraser" ? "none" : "eraser")
              }
              title="橡皮擦（点击或按住滑过高亮区域擦除，按 Esc 退出）"
              className={`p-1 rounded transition-colors cursor-pointer ${
                annotationTool === "eraser"
                  ? "bg-red-500/20 text-red-600 dark:text-red-400"
                  : "hover:bg-slate-200/70 dark:hover:bg-slate-700"
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
          </div>
          )}

          {/* Inline quick search */}
          {searchOpen ? (
            <div className="flex items-center gap-1 px-2 py-1 rounded-md border border-blue-400/60 bg-white dark:bg-slate-900">
              <Search className="w-3.5 h-3.5 opacity-50" />
              <input
                type="text"
                autoFocus
                placeholder="页内高亮搜索..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-32 text-xs bg-transparent outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSearchOpen(false);
                }}
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title="搜索文本 (Ctrl+F)"
              className="p-1.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Right: Theme, AI Translation Sidebar Toggle, Settings */}
      <div className="flex items-center justify-end gap-1.5 flex-1">
        <button
          type="button"
          onClick={cycleTheme}
          title={`当前：${THEME_LABELS[theme]}（点击切换）`}
          className="p-1.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
        >
          {theme === "light" && <Sun className="w-4 h-4" />}
          {theme === "sepia" && <BookOpenText className="w-4 h-4 text-amber-600" />}
          {theme === "dark" && <Moon className="w-4 h-4 text-blue-400" />}
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="大模型 API 与翻译设置"
          className="p-1.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setAiSidebarOpen(!aiSidebarOpen)}
          title="开启 / 关闭右侧 AI 对照翻译与文献整理边栏"
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer shrink-0 ${
            aiSidebarOpen
              ? "bg-blue-600 text-white shadow-sm hover:bg-blue-700"
              : "bg-blue-500/12 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20"
          }`}
        >
          <Languages className="w-3.5 h-3.5" />
          <span>对照翻译</span>
          <PanelRight className="w-3.5 h-3.5 opacity-80" />
        </button>
      </div>
    </header>
  );
};
