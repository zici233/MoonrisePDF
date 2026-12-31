import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import { Send, Trash2, X, Loader2, MessageSquareText } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { askPaperQuestion } from "../lib/llmClient";
import type { ParagraphBlock } from "../types";

const EMPTY_BLOCKS: ParagraphBlock[] = [];

const QUICK_PROMPTS = [
  "用通俗的语言概括这一页的核心内容",
  "解释这一页中涉及的关键公式或符号含义",
  "这一页的方法有什么潜在局限性？",
];

export const ChatTab: React.FC = () => {
  const currentPage = useAppStore((s) => s.currentPage);
  const blocks = useAppStore((s) => s.pageBlocks[currentPage] ?? EMPTY_BLOCKS);
  const chatMessages = useAppStore((s) => s.chatMessages);
  const chatStreaming = useAppStore((s) => s.chatStreaming);
  const selectedQuote = useAppStore((s) => s.selectedQuote);

  const setSelectedQuote = useAppStore((s) => s.setSelectedQuote);
  const clearChat = useAppStore((s) => s.clearChat);

  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  const sendQuestion = async (text: string) => {
    const q = text.trim();
    if (!q || chatStreaming) return;
    const pageContext = blocks.map((b) => b.text).join("\n\n");
    const quote = selectedQuote || undefined;
    setInput("");
    setSelectedQuote("");
    await askPaperQuestion(q, pageContext, quote);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Sub-header */}
      <div
        className="px-4 py-2 border-b flex items-center justify-between text-xs shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="font-semibold">论文上下文问答（第 {currentPage} 页）</span>
        {chatMessages.length > 0 && (
          <button
            type="button"
            onClick={clearChat}
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            清空
          </button>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 select-text">
        {chatMessages.length === 0 ? (
          <div className="py-10 px-2 flex flex-col items-center text-center">
            <MessageSquareText className="w-7 h-7 opacity-30 mb-3" />
            <p className="text-xs opacity-60 mb-4 leading-relaxed">
              可直接提问当前页内容，或在左侧 PDF 划选任意段落点击“AI 精读解释”。
            </p>
            <div className="w-full space-y-1.5">
              {QUICK_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => sendQuestion(p)}
                  className="w-full text-left px-3 py-2 rounded-lg border text-xs hover:border-blue-400 hover:bg-blue-500/6 transition-colors cursor-pointer"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          chatMessages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs ${
                  msg.role === "user"
                    ? "bg-blue-600 text-white"
                    : "border"
                }`}
                style={
                  msg.role === "assistant"
                    ? {
                        backgroundColor: "rgba(148, 163, 184, 0.08)",
                        borderColor: "var(--border-subtle)",
                      }
                    : undefined
                }
              >
                {msg.quote && (
                  <div className="mb-1.5 pl-2 border-l-2 border-white/60 text-[11px] opacity-85 line-clamp-3">
                    {msg.quote}
                  </div>
                )}
                {msg.role === "assistant" ? (
                  <div className="ai-markdown">
                    {msg.content ? (
                      <ReactMarkdown
                        remarkPlugins={[remarkMath, remarkGfm]}
                        rehypePlugins={[rehypeKatex]}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    ) : (
                      <Loader2 className="w-3.5 h-3.5 animate-spin opacity-60" />
                    )}
                  </div>
                ) : (
                  <div className="leading-relaxed whitespace-pre-wrap">{msg.content}</div>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Quoted selection banner */}
      {selectedQuote && (
        <div
          className="mx-3 mb-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] flex items-start justify-between gap-2 bg-blue-500/8 border-blue-400/40"
        >
          <span className="line-clamp-2 opacity-85">引用：{selectedQuote}</span>
          <button
            type="button"
            onClick={() => setSelectedQuote("")}
            className="opacity-60 hover:opacity-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Input box */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t flex items-center gap-2 shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="针对当前论文或划选内容提问..."
          className="flex-1 px-3 py-2 rounded-lg border text-xs bg-transparent outline-none focus:border-blue-500"
          style={{ borderColor: "var(--border-subtle)" }}
        />
        <button
          type="submit"
          disabled={!input.trim() || chatStreaming}
          className="p-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40 cursor-pointer shrink-0"
        >
          {chatStreaming ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      </form>
    </div>
  );
};
