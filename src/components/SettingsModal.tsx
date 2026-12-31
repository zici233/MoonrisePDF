import React, { useEffect, useState } from "react";
import {
  X,
  KeyRound,
  Cpu,
  Check,
  Eye,
  EyeOff,
  Zap,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { PROVIDER_PRESETS, getProviderPreset, type ProviderPreset } from "../lib/providers";
import { fetchProviderModels, streamChatCompletion } from "../lib/platform";
import {
  APP_VERSION,
  checkLatestRelease,
  loadUpdatePrefs,
  saveUpdatePrefs,
  type ReleaseInfo,
} from "../lib/updateChecker";
import type { LLMConfig } from "../types";

const CATEGORIES: Array<{ id: ProviderPreset["category"]; label: string }> = [
  { id: "domestic", label: "国内主流" },
  { id: "global", label: "海外官方与聚合" },
  { id: "local", label: "本地与自定义" },
];

interface SettingsModalProps {
  onUpdateAvailable?: (release: ReleaseInfo) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onUpdateAvailable }) => {
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const llmConfig = useAppStore((s) => s.llmConfig);
  const updateLLMConfig = useAppStore((s) => s.updateLLMConfig);

  const [draft, setDraft] = useState<LLMConfig>(llmConfig);
  const [showKey, setShowKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [testState, setTestState] = useState<{
    status: "idle" | "testing" | "ok" | "error";
    message?: string;
  }>({ status: "idle" });
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchModelsError, setFetchModelsError] = useState<string | null>(null);
  const [autoCheckUpdate, setAutoCheckUpdate] = useState<boolean>(
    () => loadUpdatePrefs().autoCheck
  );
  const [updateCheckState, setUpdateCheckState] = useState<{
    status: "idle" | "checking" | "latest" | "error";
    message?: string;
  }>({ status: "idle" });

  useEffect(() => {
    if (settingsOpen) {
      setDraft(llmConfig);
      setTestState({ status: "idle" });
      setFetchedModels([]);
      setFetchModelsError(null);
      setShowKey(false);
      setAutoCheckUpdate(loadUpdatePrefs().autoCheck);
      setUpdateCheckState({ status: "idle" });
    }
  }, [settingsOpen, llmConfig]);

  if (!settingsOpen) return null;

  const activePreset = getProviderPreset(draft.providerId);

  const selectProvider = (preset: ProviderPreset) => {
    setTestState({ status: "idle" });
    setFetchedModels([]);
    setFetchModelsError(null);
    setDraft((prev) => {
      // Save current provider's key & model before switching
      const nextKeys = { ...prev.providerKeys, [prev.providerId]: prev.apiKey };
      const nextModels = { ...prev.providerModels, [prev.providerId]: prev.model };

      return {
        ...prev,
        providerId: preset.id,
        providerName: preset.name,
        protocol: preset.protocol,
        baseUrl: preset.id === "custom" ? prev.baseUrl : preset.baseUrl,
        apiKey: nextKeys[preset.id] ?? "",
        model: nextModels[preset.id] || preset.defaultModel,
        providerKeys: nextKeys,
        providerModels: nextModels,
      };
    });
  };

  const handleKeyChange = (val: string) => {
    setDraft((prev) => ({
      ...prev,
      apiKey: val,
      providerKeys: { ...prev.providerKeys, [prev.providerId]: val },
    }));
  };

  const handleModelChange = (val: string) => {
    setDraft((prev) => ({
      ...prev,
      model: val,
      providerModels: { ...prev.providerModels, [prev.providerId]: val },
    }));
  };

  const handleFetchModels = async () => {
    if (activePreset?.requiresKey && !draft.apiKey.trim()) {
      setFetchModelsError("请先填写 API Key 再拉取模型列表");
      return;
    }
    setFetchingModels(true);
    setFetchModelsError(null);
    try {
      const models = await fetchProviderModels(draft);
      if (models.length === 0) {
        setFetchModelsError("接口未返回可用模型列表，请手动输入 Model ID");
      } else {
        setFetchedModels(models);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFetchModelsError(msg.slice(0, 140));
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    setTestState({ status: "testing", message: "正在测试连接..." });
    const t0 = performance.now();
    try {
      let reply = "";
      let actualModel = "";
      await streamChatCompletion(
        draft,
        [{ role: "user", content: "Reply with OK only." }],
        (chunk) => {
          reply += chunk;
        },
        undefined,
        (m) => {
          actualModel = m;
        }
      );
      const ms = Math.round(performance.now() - t0);
      const modelInfo = actualModel
        ? ` · 实际模型: ${actualModel}`
        : ` · 请求模型: ${draft.model}`;
      setTestState({
        status: "ok",
        message: `连接成功 (${ms}ms)${modelInfo} · 响应: ${reply.trim().slice(0, 20) || "OK"}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestState({
        status: "error",
        message: msg.slice(0, 140),
      });
    }
  };

  const handleToggleAutoCheckUpdate = (checked: boolean) => {
    setAutoCheckUpdate(checked);
    saveUpdatePrefs({ autoCheck: checked });
  };

  const handleManualCheckUpdate = async () => {
    setUpdateCheckState({ status: "checking", message: "正在检查新版本..." });
    try {
      const res = await checkLatestRelease();
      if (res.hasUpdate && res.latest) {
        setUpdateCheckState({ status: "idle" });
        setSettingsOpen(false);
        onUpdateAvailable?.(res.latest);
      } else {
        setUpdateCheckState({
          status: "latest",
          message: `当前已是最新版本 (v${res.currentVersion})`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateCheckState({ status: "error", message: msg.slice(0, 100) });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const finalDraft: LLMConfig = {
      ...draft,
      providerKeys: { ...draft.providerKeys, [draft.providerId]: draft.apiKey },
      providerModels: { ...draft.providerModels, [draft.providerId]: draft.model },
    };
    updateLLMConfig(finalDraft);
    setSavedToast(true);
    setTimeout(() => {
      setSavedToast(false);
      setSettingsOpen(false);
    }, 400);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
      onMouseDown={() => setSettingsOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Cpu className="w-4 h-4 text-blue-500" />
            <span>大模型厂商 API Key 与翻译偏好设置</span>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="p-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Grouped Provider Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="font-medium opacity-75">
                选择大模型厂商（各厂商 API Key 独立保存，切换不丢失）
              </label>
              <span className="text-[11px] opacity-55">
                协议：{draft.protocol === "anthropic" ? "Anthropic 原生" : "OpenAI 兼容"}
              </span>
            </div>

            {CATEGORIES.map((cat) => (
              <div key={cat.id} className="space-y-1">
                <div className="text-[11px] font-medium opacity-50">{cat.label}</div>
                <div className="flex flex-wrap gap-1.5">
                  {PROVIDER_PRESETS.filter((p) => p.category === cat.id).map((p) => {
                    const isSelected = draft.providerId === p.id;
                    const hasSavedKey = Boolean(
                      (p.id === draft.providerId ? draft.apiKey : draft.providerKeys[p.id])?.trim()
                    );
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectProvider(p)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer ${
                          isSelected
                            ? "border-blue-500 bg-blue-500/14 text-blue-600 dark:text-blue-400 font-medium"
                            : "border-slate-300 dark:border-slate-700 hover:border-blue-400"
                        }`}
                      >
                        {hasSavedKey && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                            title="已配置 API Key"
                          />
                        )}
                        <span>{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Base URL + Protocol */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-9">
              <label className="block font-medium opacity-75 mb-1">API Base URL</label>
              <input
                type="text"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="https://api.deepseek.com/v1"
                className="w-full px-3 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500"
                style={{ borderColor: "var(--border-subtle)" }}
              />
            </div>
            <div className="col-span-3">
              <label className="block font-medium opacity-75 mb-1">接口协议</label>
              <select
                value={draft.protocol}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    protocol: e.target.value as "openai" | "anthropic",
                  })
                }
                className="w-full px-2.5 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-surface)",
                }}
              >
                <option value="openai">OpenAI 兼容</option>
                <option value="anthropic">Anthropic 原生</option>
              </select>
            </div>
          </div>

          {/* API Key with visibility toggle */}
          <div>
            <label className="block font-medium opacity-75 mb-1 flex items-center gap-1">
              <KeyRound className="w-3.5 h-3.5" />
              <span>{draft.providerName} API Key</span>
            </label>
            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                value={draft.apiKey}
                onChange={(e) => handleKeyChange(e.target.value)}
                placeholder={activePreset?.keyPlaceholder || "sk-..."}
                className="w-full pl-3 pr-9 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500"
                style={{ borderColor: "var(--border-subtle)" }}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-55 hover:opacity-100 cursor-pointer"
                title={showKey ? "隐藏 Key" : "显示 Key"}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Model + quick chips + Target Language */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-8">
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium opacity-75">模型名称 (Model ID)</label>
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={handleFetchModels}
                  className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                  title="直接从当前厂商的 /models 接口实时拉取所有可用模型 ID"
                >
                  <RefreshCw className={`w-3 h-3 ${fetchingModels ? "animate-spin" : ""}`} />
                  {fetchingModels ? "拉取中..." : "拉取最新模型"}
                </button>
              </div>
              <input
                type="text"
                value={draft.model}
                onChange={(e) => handleModelChange(e.target.value)}
                placeholder="可直接输入任意 Model ID，或点击下方模型"
                className="w-full px-3 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500"
                style={{ borderColor: "var(--border-subtle)" }}
              />
              {fetchModelsError && (
                <div className="text-[11px] text-red-500 mt-1">{fetchModelsError}</div>
              )}
              {(fetchedModels.length > 0 || (activePreset && activePreset.models.length > 0)) && (
                <div className="flex flex-wrap gap-1 mt-1.5 max-h-24 overflow-y-auto pr-1">
                  {(fetchedModels.length > 0 ? fetchedModels : activePreset?.models || []).map(
                    (m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleModelChange(m)}
                        className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
                          draft.model === m
                            ? "bg-blue-500/18 text-blue-600 dark:text-blue-400 font-medium"
                            : "bg-slate-200/60 dark:bg-slate-700/60 opacity-75 hover:opacity-100"
                        }`}
                      >
                        {m}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>

            <div className="col-span-4">
              <label className="block font-medium opacity-75 mb-1">目标翻译语言</label>
              <select
                value={draft.targetLanguage}
                onChange={(e) => setDraft({ ...draft, targetLanguage: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-surface)",
                }}
              >
                <option value="简体中文">简体中文</option>
                <option value="繁體中文">繁體中文</option>
                <option value="English">English</option>
                <option value="日本語">日本語</option>
              </select>
            </div>
          </div>

          {/* Custom Glossary */}
          <div>
            <label className="block font-medium opacity-75 mb-1">
              自定义领域术语表（可选，每行一条，提升专业翻译一致性）
            </label>
            <textarea
              rows={2}
              value={draft.customGlossary}
              onChange={(e) => setDraft({ ...draft, customGlossary: e.target.value })}
              placeholder={"Agent -> 智能体\nAttention -> 注意力机制"}
              className="w-full px-3 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500 resize-none"
              style={{ borderColor: "var(--border-subtle)" }}
            />
          </div>

          {/* Auto translate toggle */}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoTranslateVisible}
              onChange={(e) =>
                setDraft({ ...draft, autoTranslateVisible: e.target.checked })
              }
              className="rounded accent-blue-600"
            />
            <span>开启右侧边栏后，自动流式翻译当前正在阅读的页面</span>
          </label>

          {/* Optional release update check */}
          <div
            className="pt-2.5 border-t space-y-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCheckUpdate}
                  onChange={(e) => handleToggleAutoCheckUpdate(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                <span>启动时自动检查 GitHub 新版本更新</span>
              </label>

              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-[11px] opacity-55">v{APP_VERSION}</span>
                <button
                  type="button"
                  disabled={updateCheckState.status === "checking"}
                  onClick={handleManualCheckUpdate}
                  className="px-2.5 py-1 rounded-md border hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {updateCheckState.status === "checking" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  检查更新
                </button>
              </div>
            </div>

            {updateCheckState.status !== "idle" && updateCheckState.message && (
              <div
                className={`text-[11px] ${
                  updateCheckState.status === "latest"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : updateCheckState.status === "error"
                    ? "text-red-500"
                    : "opacity-70"
                }`}
              >
                {updateCheckState.message}
              </div>
            )}
          </div>

          {/* Connection test feedback */}
          {testState.status !== "idle" && (
            <div
              className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                testState.status === "ok"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : testState.status === "error"
                  ? "border-red-500/40 bg-red-500/10 text-red-500"
                  : "border-blue-500/40 bg-blue-500/10 text-blue-500"
              }`}
            >
              {testState.status === "testing" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
              {testState.status === "ok" && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
              {testState.status === "error" && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{testState.message}</span>
            </div>
          )}

          {/* Footer actions */}
          <div
            className="pt-3 border-t flex items-center justify-between gap-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <button
              type="button"
              disabled={testState.status === "testing"}
              onClick={handleTestConnection}
              className="px-3.5 py-2 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 font-medium cursor-pointer disabled:opacity-50"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {testState.status === "testing" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5 text-amber-500" />
              )}
              测试连通性
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="px-4 py-2 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium flex items-center gap-1.5 cursor-pointer"
              >
                {savedToast ? <Check className="w-3.5 h-3.5" /> : null}
                {savedToast ? "已保存" : "保存配置"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
