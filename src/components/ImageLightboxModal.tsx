import React, { useEffect } from "react";
import { X } from "lucide-react";

interface ImageLightboxModalProps {
  src: string;
  caption?: string;
  isTable?: boolean;
  onClose: () => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  src,
  caption,
  isTable = false,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isTable ? "表格原图预览" : "插图原图预览"}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.72)" }}
      onClick={onClose}
    >
      <div
        className="relative bg-white text-slate-800 rounded-lg shadow-2xl p-4 max-w-[92vw] max-h-[88vh] flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          title="关闭预览 (Esc)"
          className="absolute right-3 top-3 p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer z-10"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="overflow-auto flex items-center justify-center min-h-0 flex-1 pr-6 pt-1">
          <img
            src={src}
            alt={caption || (isTable ? "表格原图" : "插图原图")}
            className="max-w-full max-h-[74vh] object-contain"
          />
        </div>

        {caption && (
          <div className="border-t border-slate-200 pt-2.5 text-xs leading-relaxed text-slate-600 max-h-24 overflow-y-auto">
            {caption}
          </div>
        )}
      </div>
    </div>
  );
};
