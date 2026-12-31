import React, { useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { Languages, Columns2, Sparkles, MessageSquareText, X, Cpu } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { getProviderPreset } from "../lib/providers";
import { TranslationTab } from "./TranslationTab";
import { SummaryTab } from "./SummaryTab";
import { ChatTab } from "./ChatTab";
import type { AiTab } from "../types";

interface AiSidebarProps {
  pdfDoc: PDFDocumentProxy;
}

const TABS: Array<{ id: AiTab; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: "translate", label: "对照翻译", icon: Languages },
  { id: "replica", label: "原版对照", icon: Columns2 },
  { id: "summary", label: "文献整理", icon: Sparkles },
  { id: "chat", label: "论文问答", icon: MessageSquareText },
];

export const AiSidebar: React.FC<AiSidebarProps> = ({ pdfDoc }) => {
  const aiSidebarWidth = useAppStore((s) => s.aiSidebarWidth);
  const setAiSidebarWidth = useAppStore((s) => s.setAiSidebarWidth);
  const setAiSidebarOpen = useAppStore((s) => s.setAiSidebarOpen);
  const activeAiTab = useAppStore((s) => s.activeAiTab);
  const setActiveAiTab = useAppStore((s) => s.setActiveAiTab);
  const llmConfig = useAppStore((s) => s.llmConfig);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const preset = getProviderPreset(llmConfig.providerId);
  const needsKey = preset ? preset.requiresKey : true;
  const isConfigured = !needsKey || Boolean(llmConfig.apiKey.trim());

  const handleSelectTab = (tabId: AiTab) => {
    setActiveAiTab(tabId);
    if (typeof window === "undefined") return;
    if (tabId === "replica" && aiSidebarWidth < window.innerWidth * 0.44) {
      setAiSidebarWidth(Math.round(window.innerWidth * 0.48));
    } else if (tabId !== "replica" && activeAiTab === "replica" && aiSidebarWidth > 540) {
      setAiSidebarWidth(440);
    }
  };

  const draggingRef = useRef(false);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    const startX = e.clientX;
    const startWidth = aiSidebarWidth;

    const onMouseMove = (ev: MouseEvent) => {
      if (!draggingRef.current) return;
      const delta = startX - ev.clientX;
      setAiSidebarWidth(startWidth + delta);
    };

    const onMouseUp = () => {
      draggingRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  return (
    <aside
      className="relative shrink-0 h-full border-l flex flex-col overflow-hidden"
      style={{
        width: aiSidebarWidth,
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Left drag resize handle */}
      <div
        onMouseDown={startResize}
        title="拖拽调整侧边栏宽度"
        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-500/40 transition-colors z-30"
      />

      {/* Tab switcher header */}
      <div
        className="px-2.5 py-2 border-b flex items-center justify-between gap-1 shrink-0 select-none"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-1">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeAiTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-blue-500/14 text-blue-600 dark:text-blue-400"
                    : "opacity-70 hover:opacity-100 hover:bg-slate-200/50 dark:hover:bg-slate-700/50"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setAiSidebarOpen(false)}
          title="关闭右侧边栏"
          className="p-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700/60 opacity-60 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Active Tab Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeAiTab === "translate" && <TranslationTab pdfDoc={pdfDoc} mode="cards" />}
        {activeAiTab === "replica" && <TranslationTab pdfDoc={pdfDoc} mode="replica" />}
        {activeAiTab === "summary" && <SummaryTab pdfDoc={pdfDoc} />}
        {activeAiTab === "chat" && <ChatTab />}
      </div>

      {/* Bottom Active Model Status Bar */}
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        title="点击切换大模型厂商或修改 Model ID"
        className="px-3 py-1.5 border-t flex items-center justify-between gap-2 text-[11px] hover:bg-slate-200/50 dark:hover:bg-slate-700/50 transition-colors cursor-pointer shrink-0 select-none"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="flex items-center gap-1.5 min-w-0 opacity-80">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isConfigured ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
          <Cpu className="w-3 h-3 shrink-0 opacity-70" />
          <span className="truncate">
            {llmConfig.providerName} · <strong className="font-medium">{llmConfig.model}</strong>
          </span>
        </span>
        <span className="text-[10px] opacity-55 shrink-0">
          {isConfigured ? "切换模型" : "未填 Key"}
        </span>
      </button>
    </aside>
  );
};
