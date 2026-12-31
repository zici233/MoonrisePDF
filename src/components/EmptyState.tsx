import React, { useState } from "react";
import { Upload, Languages, Sparkles, Zap } from "lucide-react";

interface EmptyStateProps {
  onOpenFile: () => void;
  onDropPdf: (file: File) => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ onOpenFile, onDropPdf }) => {
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.name.toLowerCase().endsWith(".pdf")
    );
    if (file) onDropPdf(file);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className="flex-1 h-full flex flex-col items-center justify-center p-8 select-none"
      style={{ backgroundColor: "var(--bg-app)" }}
    >
      <div
        onClick={onOpenFile}
        className={`w-full max-w-lg rounded-2xl border-2 border-dashed p-10 flex flex-col items-center text-center transition-all cursor-pointer ${
          dragging
            ? "border-blue-500 bg-blue-500/8 scale-[1.01]"
            : "border-slate-300 dark:border-slate-700 hover:border-blue-400 hover:bg-slate-100/50 dark:hover:bg-slate-800/40"
        }`}
      >
        <img
          src="./icon.png"
          alt="MoonrisePDF"
          className="w-16 h-16 rounded-2xl shadow-sm mb-5"
          draggable={false}
        />
        <h1 className="text-xl font-semibold tracking-tight mb-2">MoonrisePDF</h1>
        <p className="text-sm opacity-65 mb-6 leading-relaxed">
          简约高效的学术 PDF 阅读器。将 PDF 文献拖放到此处，或点击下方按钮立即打开。
        </p>

        <button
          type="button"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-sm transition-colors cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          选择本地 PDF 文件
        </button>
      </div>

      <div className="mt-10 grid grid-cols-3 gap-6 max-w-2xl text-xs opacity-75">
        <div className="flex flex-col items-center text-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          <span className="font-medium">日常极简秒开</span>
          <span className="opacity-70 leading-relaxed">
            关闭侧边栏即是纯净阅读器，虚拟分页低内存流畅滚动
          </span>
        </div>
        <div className="flex flex-col items-center text-center gap-2">
          <Languages className="w-4 h-4 text-blue-500" />
          <span className="font-medium">双栏流式对照</span>
          <span className="opacity-70 leading-relaxed">
            自动识别双栏与公式，右侧流式翻译并与原文双向高亮联动
          </span>
        </div>
        <div className="flex flex-col items-center text-center gap-2">
          <Sparkles className="w-4 h-4 text-purple-500" />
          <span className="font-medium">一键文献整理</span>
          <span className="opacity-70 leading-relaxed">
            接入 DeepSeek / OpenAI / Ollama，自动生成结构化导读并导出 Markdown
          </span>
        </div>
      </div>
    </div>
  );
};
