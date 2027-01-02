import React, { useEffect, useMemo, useState } from "react";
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
  Import,
  Download,
  Plus,
  Trash2,
  FileUp,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { PROVIDER_PRESETS, getProviderPreset, type ProviderPreset } from "../lib/providers";
import {
  exportJsonFile,
  fetchProviderModels,
  pickConfigTextFile,
  streamChatCompletion,
} from "../lib/platform";
import {
  buildApiEndpoints,
  buildProviderExportJson,
  maskApiKey,
  parseProviderImportInput,
  type ImportFormat,
} from "../lib/providerImport";
import {
  APP_VERSION,
  checkLatestRelease,
  loadUpdatePrefs,
  saveUpdatePrefs,
  type ReleaseInfo,
} from "../lib/updateChecker";
import type { LLMConfig, SavedProviderProfile } from "../types";

const FORMAT_LABELS: Record<ImportFormat, string> = {
  ccswitch: "CC Switch 深度链接",
  json: "JSON 配置",
  toml: "TOML 配置",
  env: ".env 环境变量",
  curl: "cURL 命令",
  unknown: "未识别",
};

const SOURCE_BADGE: Record<NonNullable<SavedProviderProfile["source"]>, string> = {
  ccswitch: "CC Switch",
  json: "JSON",
  env: "ENV",
  toml: "TOML",
  curl: "cURL",
  manual: "自定义",
};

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
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importBanner, setImportBanner] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportIncludeKeys, setExportIncludeKeys] = useState(true);

  const importPreview = useMemo(
    () => (importText.trim() ? parseProviderImportInput(importText) : null),
    [importText]
  );

  useEffect(() => {
    if (settingsOpen) {
      setDraft({
        ...llmConfig,
        customProviders: llmConfig.customProviders || [],
      });
      setTestState({ status: "idle" });
      setFetchedModels([]);
      setFetchModelsError(null);
      setShowKey(false);
      setAutoCheckUpdate(loadUpdatePrefs().autoCheck);
      setUpdateCheckState({ status: "idle" });
      setImportOpen(false);
      setImportText("");
      setImportBanner(null);
      setExportOpen(false);
    }
  }, [settingsOpen, llmConfig]);

  if (!settingsOpen) return null;

  const customProviders = draft.customProviders || [];
  const activeCustomProfile = customProviders.find((c) => c.id === draft.providerId);
  const activePreset = activeCustomProfile ? undefined : getProviderPreset(draft.providerId);

  const syncCurrentToDraft = (prev: LLMConfig): LLMConfig => {
    const list = prev.customProviders || [];
    const idx = list.findIndex((c) => c.id === prev.providerId);
    const nextKeys = { ...prev.providerKeys, [prev.providerId]: prev.apiKey };
    const nextModels = { ...prev.providerModels, [prev.providerId]: prev.model };
    if (idx === -1) {
      return { ...prev, providerKeys: nextKeys, providerModels: nextModels };
    }
    const nextList = list.map((item, i) =>
      i === idx
        ? {
            ...item,
            name: prev.providerName,
            protocol: prev.protocol,
            baseUrl: prev.baseUrl,
            apiKey: prev.apiKey,
            model: prev.model,
          }
        : item
    );
    return {
      ...prev,
      customProviders: nextList,
      providerKeys: nextKeys,
      providerModels: nextModels,
    };
  };

  const selectProvider = (preset: ProviderPreset) => {
    setTestState({ status: "idle" });
    setFetchedModels([]);
    setFetchModelsError(null);
    setDraft((prev) => {
      const synced = syncCurrentToDraft(prev);
      return {
        ...synced,
        providerId: preset.id,
        providerName: preset.name,
        protocol: preset.protocol,
        baseUrl: preset.id === "custom" ? synced.baseUrl : preset.baseUrl,
        apiKey: synced.providerKeys[preset.id] ?? "",
        model: synced.providerModels[preset.id] || preset.defaultModel,
      };
    });
  };

  const selectCustomProfile = (profile: SavedProviderProfile) => {
    setTestState({ status: "idle" });
    setFetchedModels([]);
    setFetchModelsError(null);
    setDraft((prev) => {
      const synced = syncCurrentToDraft(prev);
      return {
        ...synced,
        providerId: profile.id,
        providerName: profile.name,
        protocol: profile.protocol,
        baseUrl: profile.baseUrl,
        apiKey: profile.apiKey,
        model: profile.model,
      };
    });
  };

  const handleAddCustomProfile = () => {
    setTestState({ status: "idle" });
    setFetchedModels([]);
    setFetchModelsError(null);
    const id = `custom-${Date.now()}`;
    const newProfile: SavedProviderProfile = {
      id,
      name: `自定义节点 ${(draft.customProviders?.length || 0) + 1}`,
      protocol: "openai",
      baseUrl: "https://your-relay-domain.com/v1",
      apiKey: "",
      model: "gpt-4o-mini",
      source: "manual",
      createdAt: Date.now(),
    };
    setDraft((prev) => {
      const synced = syncCurrentToDraft(prev);
      return {
        ...synced,
        customProviders: [...(synced.customProviders || []), newProfile],
        providerId: newProfile.id,
        providerName: newProfile.name,
        protocol: newProfile.protocol,
        baseUrl: newProfile.baseUrl,
        apiKey: newProfile.apiKey,
        model: newProfile.model,
      };
    });
  };

  const handleDeleteCustomProfile = (profileId: string) => {
    setDraft((prev) => {
      const nextList = (prev.customProviders || []).filter((c) => c.id !== profileId);
      if (prev.providerId !== profileId) {
        return { ...prev, customProviders: nextList };
      }
      const fallback = PROVIDER_PRESETS[0];
      return {
        ...prev,
        customProviders: nextList,
        providerId: fallback.id,
        providerName: fallback.name,
        protocol: fallback.protocol,
        baseUrl: fallback.baseUrl,
        apiKey: prev.providerKeys[fallback.id] ?? "",
        model: prev.providerModels[fallback.id] || fallback.defaultModel,
      };
    });
  };

  const handlePickImportFile = async () => {
    const picked = await pickConfigTextFile();
    if (!picked) return;
    setImportText(picked.content);
  };

  const handleConfirmImport = () => {
    if (!importPreview || importPreview.candidates.length === 0) return;
    const now = Date.now();
    const added: SavedProviderProfile[] = importPreview.candidates.map((c, idx) => ({
      id: `custom-${now}-${idx}`,
      name: c.name,
      protocol: c.protocol,
      baseUrl: c.baseUrl,
      apiKey: c.apiKey,
      model: c.model,
      source: c.source,
      createdAt: now + idx,
    }));

    setDraft((prev) => {
      const synced = syncCurrentToDraft(prev);
      const existing = [...(synced.customProviders || [])];
      const finalAdded: SavedProviderProfile[] = [];
      for (const item of added) {
        const dupIdx = existing.findIndex(
          (e) =>
            e.baseUrl.toLowerCase() === item.baseUrl.toLowerCase() &&
            e.name.toLowerCase() === item.name.toLowerCase()
        );
        if (dupIdx !== -1) {
          existing[dupIdx] = {
            ...existing[dupIdx],
            protocol: item.protocol,
            apiKey: item.apiKey || existing[dupIdx].apiKey,
            model: item.model || existing[dupIdx].model,
            source: item.source,
          };
          finalAdded.push(existing[dupIdx]);
        } else {
          existing.push(item);
          finalAdded.push(item);
        }
      }
      const first = finalAdded[0];
      return {
        ...synced,
        customProviders: existing,
        providerId: first.id,
        providerName: first.name,
        protocol: first.protocol,
        baseUrl: first.baseUrl,
        apiKey: first.apiKey,
        model: first.model,
      };
    });

    setImportBanner(`已成功导入并选中 ${added.length} 个模型接口配置（点击下方「保存配置」生效）`);
    setImportText("");
    setImportOpen(false);
  };

  const handleExportBackup = async () => {
    const synced = syncCurrentToDraft(draft);
    const json = buildProviderExportJson(synced, exportIncludeKeys);
    const ok = await exportJsonFile("moonrise_providers.json", json);
    if (ok) {
      setImportBanner(
        exportIncludeKeys
          ? "已导出含 API Key 的配置备份 (moonrise_providers.json)"
          : "已导出脱敏配置模板 (moonrise_providers.json)"
      );
      setExportOpen(false);
    }
  };

  const patchActiveField = (patch: Partial<Pick<LLMConfig, "providerName" | "baseUrl" | "protocol" | "apiKey" | "model">>) => {
    setDraft((prev) => {
      const next: LLMConfig = {
        ...prev,
        ...patch,
        providerKeys:
          patch.apiKey !== undefined
            ? { ...prev.providerKeys, [prev.providerId]: patch.apiKey }
            : prev.providerKeys,
        providerModels:
          patch.model !== undefined
            ? { ...prev.providerModels, [prev.providerId]: patch.model }
            : prev.providerModels,
      };
      const list = prev.customProviders || [];
      const idx = list.findIndex((c) => c.id === prev.providerId);
      if (idx !== -1) {
        next.customProviders = list.map((item, i) =>
          i === idx
            ? {
                ...item,
                name: next.providerName,
                protocol: next.protocol,
                baseUrl: next.baseUrl,
                apiKey: next.apiKey,
                model: next.model,
              }
            : item
        );
      }
      return next;
    });
  };

  const handleKeyChange = (val: string) => patchActiveField({ apiKey: val });
  const handleModelChange = (val: string) => patchActiveField({ model: val });

  const handleFetchModels = async () => {
    const isLocal =
      draft.baseUrl.includes("localhost") || draft.baseUrl.includes("127.0.0.1");
    if (!isLocal && (activePreset?.requiresKey ?? true) && !draft.apiKey.trim()) {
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
      setFetchModelsError(msg.slice(0, 260));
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
        message: msg.slice(0, 320),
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
    const finalDraft = syncCurrentToDraft(draft);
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
          {/* CC Switch-inspired Smart Import / Export / Add Node Bar */}
          <div
            className="rounded-lg border p-3 space-y-2.5"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "rgba(59, 130, 246, 0.04)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium">
                <Import className="w-3.5 h-3.5 text-blue-500" />
                <span>快捷导入与多节点管理（兼容 CC Switch）</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setImportOpen((v) => !v);
                    setExportOpen(false);
                  }}
                  className={`px-2.5 py-1 rounded-md border inline-flex items-center gap-1 font-medium cursor-pointer transition-colors ${
                    importOpen
                      ? "border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400"
                      : "hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
                  }`}
                  style={!importOpen ? { borderColor: "var(--border-subtle)" } : undefined}
                >
                  <Import className="w-3 h-3" />
                  一键导入
                </button>
                <button
                  type="button"
                  onClick={handleAddCustomProfile}
                  className="px-2.5 py-1 rounded-md border hover:bg-slate-200/60 dark:hover:bg-slate-700/60 inline-flex items-center gap-1 cursor-pointer"
                  style={{ borderColor: "var(--border-subtle)" }}
                  title="新建一个独立的自定义中转或私有模型节点"
                >
                  <Plus className="w-3 h-3 text-emerald-500" />
                  新增节点
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen((v) => !v);
                    setImportOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-md border hover:bg-slate-200/60 dark:hover:bg-slate-700/60 inline-flex items-center gap-1 cursor-pointer"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <Download className="w-3 h-3" />
                  导出备份
                </button>
              </div>
            </div>

            {importBanner && (
              <div className="px-2.5 py-1.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-between gap-2 text-[11px]">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  {importBanner}
                </span>
                <button
                  type="button"
                  onClick={() => setImportBanner(null)}
                  className="opacity-60 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {exportOpen && (
              <div
                className="pt-2 border-t flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                  <input
                    type="checkbox"
                    checked={exportIncludeKeys}
                    onChange={(e) => setExportIncludeKeys(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  <span>导出时包含 API Key（便于桌面端与网页端之间一键迁移）</span>
                </label>
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium cursor-pointer"
                >
                  导出 JSON 文件
                </button>
              </div>
            )}

            {importOpen && (
              <div
                className="pt-2 border-t space-y-2"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] opacity-75">
                  <span>
                    支持直接粘贴 <code className="font-mono">ccswitch://v1/import?...</code>、Claude{" "}
                    <code className="font-mono">settings.json</code>、Codex{" "}
                    <code className="font-mono">config.toml</code>、<code className="font-mono">.env</code> 或{" "}
                    <code className="font-mono">curl</code> 命令
                  </span>
                  <button
                    type="button"
                    onClick={handlePickImportFile}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded border hover:bg-slate-200/60 dark:hover:bg-slate-700/60 cursor-pointer"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <FileUp className="w-3 h-3" />
                    读取本地文件
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={
                    "ccswitch://v1/import?resource=provider&app=claude&name=MyRelay&endpoint=https://...&apiKey=sk-...\n或直接粘贴 settings.json / config.toml / .env / curl"
                  }
                  className="w-full px-3 py-2 rounded-lg border bg-transparent font-mono text-[11px] outline-none focus:border-blue-500 resize-y"
                  style={{ borderColor: "var(--border-subtle)" }}
                />

                {importPreview && (
                  <div className="space-y-2">
                    {importPreview.warnings.map((w, idx) => (
                      <div
                        key={idx}
                        className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}

                    {importPreview.candidates.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-emerald-600 dark:text-emerald-400">
                            识别格式：{FORMAT_LABELS[importPreview.format]} · 共{" "}
                            {importPreview.candidates.length} 个接口配置
                          </span>
                          <button
                            type="button"
                            onClick={handleConfirmImport}
                            className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer"
                          >
                            确认导入并启用
                          </button>
                        </div>

                        <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                          {importPreview.candidates.map((cand, i) => (
                            <div
                              key={i}
                              className="px-2.5 py-1.5 rounded border text-[11px] flex flex-wrap items-center justify-between gap-2"
                              style={{
                                borderColor: "var(--border-subtle)",
                                backgroundColor: "var(--bg-surface)",
                              }}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 font-medium">
                                  <span className="truncate">{cand.name}</span>
                                  <span className="px-1.5 py-0.2 rounded bg-blue-500/12 text-blue-600 dark:text-blue-400 text-[10px]">
                                    {cand.protocol === "anthropic" ? "Anthropic" : "OpenAI"}
                                  </span>
                                </div>
                                <div className="opacity-65 truncate font-mono text-[10px]">
                                  {cand.baseUrl} · {cand.model}
                                </div>
                              </div>
                              <span className="font-mono text-[10px] opacity-70 shrink-0">
                                Key: {maskApiKey(cand.apiKey)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Grouped Provider Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="font-medium opacity-75">
                选择大模型厂商（各厂商与自定义节点独立保存，一键切换）
              </label>
              <span className="text-[11px] opacity-55">
                协议：{draft.protocol === "anthropic" ? "Anthropic 原生" : "OpenAI 兼容"}
              </span>
            </div>

            {/* Imported / Custom Multi-Profile Cards */}
            {customProviders.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium opacity-50">
                  已导入 / 自定义节点 ({customProviders.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {customProviders.map((cp) => {
                    const isSelected = draft.providerId === cp.id;
                    const hasKey = Boolean(cp.apiKey?.trim());
                    return (
                      <div
                        key={cp.id}
                        className={`inline-flex items-center rounded-md border transition-colors ${
                          isSelected
                            ? "border-blue-500 bg-blue-500/14 text-blue-600 dark:text-blue-400 font-medium"
                            : "border-slate-300 dark:border-slate-700 hover:border-blue-400"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectCustomProfile(cp)}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 cursor-pointer"
                          title={`${cp.baseUrl} · ${cp.model}`}
                        >
                          {hasKey && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                              title="已配置 API Key"
                            />
                          )}
                          <span>{cp.name}</span>
                          {cp.source && (
                            <span className="text-[10px] opacity-55">
                              {SOURCE_BADGE[cp.source]}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomProfile(cp.id)}
                          title="删除此自定义节点"
                          className="pr-2 pl-0.5 py-1.5 opacity-45 hover:opacity-100 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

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

          {/* Editable Profile Name when a custom/imported node is active */}
          {activeCustomProfile && (
            <div>
              <label className="block font-medium opacity-75 mb-1">节点备注名称</label>
              <input
                type="text"
                value={draft.providerName}
                onChange={(e) => patchActiveField({ providerName: e.target.value })}
                placeholder="例如：我的 Claude 中转 / 公司内网网关"
                className="w-full px-3 py-2 rounded-lg border bg-transparent outline-none focus:border-blue-500"
                style={{ borderColor: "var(--border-subtle)" }}
              />
            </div>
          )}

          {/* Base URL + Protocol + Live CC Switch-style Request Preview */}
          <div className="space-y-1.5">
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-9">
              <label className="block font-medium opacity-75 mb-1">API Base URL</label>
              <input
                type="text"
                value={draft.baseUrl}
                onChange={(e) => patchActiveField({ baseUrl: e.target.value })}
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
                  patchActiveField({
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] opacity-60 font-mono px-0.5">
            <span className="break-all">
              实际请求: POST {buildApiEndpoints(draft.baseUrl, draft.protocol).chatEndpoint}
            </span>
            <span className="shrink-0 font-sans">
              鉴权：{draft.protocol === "anthropic" ? "Bearer / x-api-key 自动适配" : "Bearer Token"}
            </span>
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
              {testState.status === "testing" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 mt-0.5" />}
              {testState.status === "ok" && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
              {testState.status === "error" && <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
              <span className="break-all leading-relaxed">{testState.message}</span>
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
