import React, { useMemo, useState } from "react";
import { ChevronRight, ChevronDown, BookOpen, Sparkles, Loader2, RefreshCw } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { OutlineItem } from "../types";

interface OutlineSidebarProps {
  onRedetectOutline?: () => void;
}

/** Find the OutlineItem node that best matches currentPage (last node with pageNumber <= currentPage) */
function findActiveNode(items: OutlineItem[], currentPage: number): OutlineItem | null {
  let active: OutlineItem | null = null;
  const walk = (list: OutlineItem[]) => {
    for (const item of list) {
      if (item.pageNumber !== null && item.pageNumber <= currentPage) {
        active = item;
      }
      if (item.items.length > 0) {
        walk(item.items);
      }
    }
  };
  walk(items);
  return active;
}

const OutlineNode: React.FC<{
  item: OutlineItem;
  depth: number;
  activeNode: OutlineItem | null;
  onSelect: (page: number) => void;
}> = ({ item, depth, activeNode, onSelect }) => {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = item.items.length > 0;
  const isActive = activeNode === item;

  return (
    <div>
      <div
        className={`w-full flex items-center gap-1 rounded-md text-xs transition-colors ${
          isActive
            ? "bg-blue-500/12 text-blue-600 dark:text-blue-400 font-medium"
            : "hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
        }`}
        style={{ paddingLeft: `${6 + depth * 14}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            className="p-1 opacity-55 hover:opacity-100 shrink-0 cursor-pointer"
            title={expanded ? "折叠子目录" : "展开子目录"}
          >
            {expanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
          </button>
        ) : (
          <span className="w-5 shrink-0" />
        )}

        <button
          type="button"
          disabled={item.pageNumber === null}
          onClick={() => item.pageNumber && onSelect(item.pageNumber)}
          title={item.title}
          className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 py-1.5 pr-2.5 cursor-pointer disabled:opacity-50"
        >
          <span className="truncate">{item.title}</span>
          {item.pageNumber !== null && (
            <span className="text-[11px] opacity-50 shrink-0 tabular-nums">
              {item.pageNumber}
            </span>
          )}
        </button>
      </div>

      {hasChildren && expanded && (
        <div>
          {item.items.map((child, idx) => (
            <OutlineNode
              key={`${child.title}-${child.pageNumber}-${idx}`}
              item={child}
              depth={depth + 1}
              activeNode={activeNode}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const OutlineSidebar: React.FC<OutlineSidebarProps> = ({ onRedetectOutline }) => {
  const outline = useAppStore((s) => s.outline);
  const outlineSource = useAppStore((s) => s.outlineSource);
  const outlineDetecting = useAppStore((s) => s.outlineDetecting);
  const currentPage = useAppStore((s) => s.currentPage);
  const requestJumpToPage = useAppStore((s) => s.requestJumpToPage);

  const activeNode = useMemo(
    () => findActiveNode(outline, currentPage),
    [outline, currentPage]
  );

  return (
    <aside
      className="w-64 shrink-0 h-full border-r flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2 text-xs font-semibold tracking-wide"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2 opacity-80 min-w-0">
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">文档目录</span>
          {outlineSource === "auto" && outline.length > 0 && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-500/12 text-blue-600 dark:text-blue-400 shrink-0"
              title="该 PDF 未内嵌书签，已基于版面字号与章节编号自动识别"
            >
              <Sparkles className="w-2.5 h-2.5" />
              自动识别
            </span>
          )}
          {outlineSource === "latex" && outline.length > 0 && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 shrink-0"
              title="直接解析自 LaTeX 源码的章节结构"
            >
              LaTeX 源码
            </span>
          )}
        </div>

        {outlineSource !== "embedded" && outlineSource !== "latex" && onRedetectOutline && (
          <button
            type="button"
            disabled={outlineDetecting}
            onClick={onRedetectOutline}
            className="p-1 rounded opacity-60 hover:opacity-100 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer disabled:opacity-30"
            title="重新自动检测目录"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${outlineDetecting ? "animate-spin" : ""}`} />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {outlineDetecting ? (
          <div className="flex flex-col items-center justify-center gap-2.5 text-xs opacity-60 text-center py-10 px-4">
            <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
            <span>未检测到内嵌大纲，正在自动识别章节目录...</span>
          </div>
        ) : outline.length === 0 ? (
          <div className="flex flex-col items-center gap-3 text-xs opacity-55 text-center py-8 px-4 leading-relaxed">
            <span>当前 PDF 未内嵌大纲，且未检测到明显章节标题（可能是纯扫描版 PDF）</span>
            {onRedetectOutline && (
              <button
                type="button"
                onClick={onRedetectOutline}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <RefreshCw className="w-3 h-3" />
                重新检测
              </button>
            )}
          </div>
        ) : (
          outline.map((item, idx) => (
            <OutlineNode
              key={`${item.title}-${item.pageNumber}-${idx}`}
              item={item}
              depth={0}
              activeNode={activeNode}
              onSelect={(p) => requestJumpToPage(p)}
            />
          ))
        )}
      </div>
    </aside>
  );
};
