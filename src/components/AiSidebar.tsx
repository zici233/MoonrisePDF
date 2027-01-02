import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import {
  Languages,
  Columns2,
  Sparkles,
  MessageSquareText,
  X,
  Cpu,
  ChevronUp,
  Check,
  Settings,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { PROVIDER_PRESETS, getProviderPreset, type ProviderPreset } from "../lib/providers";
import { TranslationTab } from "./TranslationTab";
import { SummaryTab } from "./SummaryTab";
import { ChatTab } from "./ChatTab";
import type { AiTab, SavedProviderProfile } from "../types";

interface AiSidebarProps {
  pdfDoc: PDFDocumentProxy | null;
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
  const updateLLMConfig = useAppStore((s) => s.updateLLMConfig);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const onDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [switcherOpen]);

  const customProviders = llmConfig.customProviders || [];
  const activeCustom = customProviders.find((c) => c.id === llmConfig.providerId);
  const preset = activeCustom ? undefined : getProviderPreset(llmConfig.providerId);
  const needsKey = activeCustom ? false : preset ? preset.requiresKey : true;
  const isConfigured = activeCustom
    ? Boolean(
        activeCustom.apiKey.trim() ||
          activeCustom.baseUrl.includes("localhost") ||
          activeCustom.baseUrl.includes("127.0.0.1")
      )
    : !needsKey || Boolean(llmConfig.apiKey.trim());

  const quickPresets = PROVIDER_PRESETS.filter(
    (p) =>
      p.id !== "custom" &&
      (p.id === llmConfig.providerId ||
        Boolean(llmConfig.providerKeys[p.id]?.trim()) ||
        !p.requiresKey)
  );

  const switchToCustom = (profile: SavedProviderProfile) => {
    updateLLMConfig({
      providerId: profile.id,
      providerName: profile.name,
      protocol: profile.protocol,
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey,
      model: profile.model,
    });
    setSwitcherOpen(false);
  };

  const switchToPreset = (p: ProviderPreset) => {
    updateLLMConfig({
      providerId: p.id,
      providerName: p.name,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      apiKey: llmConfig.providerKeys[p.id] ?? "",
      model: llmConfig.providerModels[p.id] || p.defaultModel,
    });
    setSwitcherOpen(false);
  };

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
  const [isResizing, setIsResizing] = useState(false);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    setIsResizing(true);
    const startX = e.clientX;
    const startWidth = aiSidebarWidth;

    const onMouseMove = (ev: MouseEvent) => {
      if (!draggingRef.current) return;
      const delta = startX - ev.clientX;
      setAiSidebarWidth(startWidth + delta);
    };

    const onMouseUp = () => {
      draggingRef.current = false;
      setIsResizing(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  return (
    <div className="shrink-0 h-full flex overflow-hidden">
      {/* Visible Tactile Center Split Divider */}
      <div
        role="separator"
        aria-orientation="vertical"
        onMouseDown={startResize}
        title="拖拽调整左右分栏宽度"
        className="group w-[7px] shrink-0 h-full cursor-col-resize relative flex items-center justify-center transition-colors select-none z-30"
        style={{
          backgroundColor: isResizing
            ? "rgba(59, 130, 246, 0.28)"
            : "rgba(100, 116, 139, 0.14)",
          borderLeft: isResizing
            ? "1px solid rgba(59, 130, 246, 0.7)"
            : "1px solid rgba(100, 116, 139, 0.38)",
          borderRight: isResizing
            ? "1px solid rgba(59, 130, 246, 0.7)"
            : "1px solid rgba(100, 116, 139, 0.38)",
        }}
      >
        <div
          className={`w-[3px] h-14 rounded-full transition-colors ${
            isResizing
              ? "bg-blue-500"
              : "bg-slate-400/80 dark:bg-slate-500/80 group-hover:bg-blue-500"
          }`}
        />
      </div>

      <aside
        className="relative h-full flex flex-col overflow-hidden"
        style={{
          width: aiSidebarWidth,
          backgroundColor: "var(--bg-surface)",
        }}
      >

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

      {/* Bottom Active Model Status Bar + CC Switch Style Quick Switcher */}
      <div ref={switcherRef} className="relative shrink-0 select-none">
        {switcherOpen && (
          <div
            className="absolute left-2 right-2 bottom-full mb-1.5 rounded-lg border shadow-xl overflow-hidden z-40 text-xs"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div
              className="px-3 py-2 border-b text-[11px] font-semibold opacity-70 flex items-center justify-between"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <span>一键切换模型节点</span>
              <span className="font-normal opacity-75">
                {customProviders.length + quickPresets.length} 个可用
              </span>
            </div>

            <div className="max-h-60 overflow-y-auto p-1.5 space-y-1">
              {customProviders.length > 0 && (
                <div>
                  <div className="px-2 py-0.5 text-[10px] font-medium opacity-50">
                    已导入 / 自定义节点
                  </div>
                  {customProviders.map((cp) => {
                    const active = llmConfig.providerId === cp.id;
                    return (
                      <button
                        key={cp.id}
                        type="button"
                        onClick={() => switchToCustom(cp)}
                        className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                          active
                            ? "bg-blue-500/14 text-blue-600 dark:text-blue-400 font-medium"
                            : "hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{cp.name}</div>
                          <div className="text-[10px] opacity-60 truncate font-mono">
                            {cp.model}
                          </div>
                        </div>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <div className="px-2 py-0.5 text-[10px] font-medium opacity-50">
                  已配置预设 / 本地模型
                </div>
                {quickPresets.map((p) => {
                  const active = llmConfig.providerId === p.id;
                  const modelName =
                    (active ? llmConfig.model : llmConfig.providerModels[p.id]) ||
                    p.defaultModel;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => switchToPreset(p)}
                      className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        active
                          ? "bg-blue-500/14 text-blue-600 dark:text-blue-400 font-medium"
                          : "hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{p.name}</div>
                        <div className="text-[10px] opacity-60 truncate font-mono">
                          {modelName}
                        </div>
                      </div>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                setSettingsOpen(true);
              }}
              className="w-full px-3 py-2 border-t flex items-center justify-center gap-1.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/8 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Settings className="w-3.5 h-3.5" />
              管理 / 导入 API 配置 (CC Switch)...
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setSwitcherOpen((v) => !v)}
          title="点击一键切换模型节点或管理 API 配置"
          className="w-full px-3 py-1.5 border-t flex items-center justify-between gap-2 text-[11px] hover:bg-slate-200/50 dark:hover:bg-slate-700/50 transition-colors cursor-pointer"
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
          <span className="inline-flex items-center gap-0.5 text-[10px] opacity-55 shrink-0">
            {isConfigured ? "切换模型" : "未填 Key"}
            <ChevronUp
              className={`w-3 h-3 transition-transform ${switcherOpen ? "rotate-180" : ""}`}
            />
          </span>
        </button>
      </div>
      </aside>
    </div>
  );
};
