import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X, Download, ExternalLink, Sparkles } from "lucide-react";
import {
  APP_VERSION,
  loadUpdatePrefs,
  saveUpdatePrefs,
  type ReleaseInfo,
} from "../lib/updateChecker";

interface UpdateModalProps {
  release: ReleaseInfo | null;
  onClose: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({ release, onClose }) => {
  const [autoCheck, setAutoCheck] = useState<boolean>(() => loadUpdatePrefs().autoCheck);

  if (!release) return null;

  const publishedDate = release.publishedAt
    ? new Date(release.publishedAt).toLocaleDateString("zh-CN")
    : "";

  const handleToggleAutoCheck = (checked: boolean) => {
    setAutoCheck(checked);
    saveUpdatePrefs({ autoCheck: checked });
  };

  const handleSkipVersion = () => {
    saveUpdatePrefs({ ignoredVersion: release.version });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-500" />
            <h2 className="text-sm font-semibold">发现新版本 {release.tagName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-500/8 border border-blue-500/20">
            <div className="flex items-center gap-2">
              <span className="opacity-70">当前版本</span>
              <span className="font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700/70">
                v{APP_VERSION}
              </span>
              <span className="opacity-50">→</span>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                v{release.version}
              </span>
            </div>
            {publishedDate && (
              <span className="opacity-60 text-[11px]">{publishedDate}</span>
            )}
          </div>

          {release.body.trim() ? (
            <div
              className="rounded-xl border p-3.5 max-h-56 overflow-y-auto prose-like leading-relaxed space-y-2"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{release.body}</ReactMarkdown>
            </div>
          ) : (
            <p className="opacity-70">
              新版本已发布，前往 GitHub Releases 页面查看详情并下载安装。
            </p>
          )}

          <label className="flex items-center gap-2 cursor-pointer pt-1 opacity-80">
            <input
              type="checkbox"
              checked={autoCheck}
              onChange={(e) => handleToggleAutoCheck(e.target.checked)}
              className="rounded accent-blue-600"
            />
            <span>启动时自动检查 GitHub 新版本更新</span>
          </label>
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3 border-t flex items-center justify-between gap-2 text-xs"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={handleSkipVersion}
            className="px-3 py-1.5 rounded-lg opacity-70 hover:opacity-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            跳过此版本
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              稍后提醒
            </button>

            <a
              href={release.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)" }}
              title="在 GitHub 查看 Release 页面"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              详情
            </a>

            <a
              href={release.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
              title={release.downloadFileName || "下载最新版本"}
            >
              <Download className="w-3.5 h-3.5" />
              {release.downloadFileName ? "下载安装包" : "前往下载"}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
