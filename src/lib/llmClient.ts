import type { LLMConfig, ParagraphBlock } from "../types";
import {
  buildPaperReadingSystemPrompt,
  type SummaryOptions,
} from "./paperReadingSkill";
import {
  saveCachedSummary,
  saveCachedTranslation,
  streamChatCompletion,
  type ChatCompletionMessage,
} from "./platform";
import { useAppStore } from "../store/useAppStore";

const MAX_CONCURRENCY = 2;
const activeControllers = new Map<string, AbortController>();
const pageBatchControllers = new Map<number, AbortController>();
let activeSummaryController: AbortController | null = null;
let activeChatController: AbortController | null = null;

export function abortAllTranslations() {
  for (const ctrl of pageBatchControllers.values()) {
    ctrl.abort();
  }
  pageBatchControllers.clear();

  for (const ctrl of activeControllers.values()) {
    ctrl.abort();
  }
  activeControllers.clear();
  useAppStore.getState().resetQueuedTranslationsExcept(null);
}

export function abortAllLLMRequests() {
  abortAllTranslations();
  if (activeSummaryController) {
    activeSummaryController.abort();
    activeSummaryController = null;
  }
  if (activeChatController) {
    activeChatController.abort();
    activeChatController = null;
  }
}

export function abortPageTranslationsExcept(keepPage: number) {
  for (const [pageNum, ctrl] of pageBatchControllers.entries()) {
    if (pageNum !== keepPage) {
      ctrl.abort();
      pageBatchControllers.delete(pageNum);
    }
  }
  for (const [key, ctrl] of activeControllers.entries()) {
    if (!key.startsWith(`p-${keepPage}-`)) {
      ctrl.abort();
      activeControllers.delete(key);
    }
  }
  useAppStore.getState().resetQueuedTranslationsExcept(keepPage);
}

function buildTranslationPrompt(config: LLMConfig): string {
  const glossarySection = config.customGlossary.trim()
    ? `\n术语一致性参考（请严格遵循）：\n${config.customGlossary.trim()}\n`
    : "";

  return `你是一位精通计算机科学、工程与自然科学的顶尖学术论文翻译专家。
请将用户提供的学术论文段落精准、流畅、专业地翻译为【${config.targetLanguage}】。

严格要求：
1. 仅输出译文本身，不要添加“翻译如下”、“好的”等任何开场白或解释。
2. 保持学术表达的严谨性与自然可读性，避免生硬机翻。
3. 妥善保留并修复数学公式与变量符号：行内公式请使用单美元符 \`$...$\`，独立公式请使用 \`$$...$$\`；保留引用标记如 [1]、(Smith et al., 2023)、Fig. 1、Table 2。
4. 若输入是章节标题，请直接输出简洁准确的中文标题（保留原编号如 "3.1 方法概述"）。${glossarySection}`;
}

/**
 * Translate a single ParagraphBlock with streaming UI updates and persistent caching.
 */
export async function translateSingleBlock(
  block: ParagraphBlock,
  force = false,
  parentSignal?: AbortSignal
): Promise<void> {
  if (parentSignal?.aborted) return;

  const state = useAppStore.getState();
  const { llmConfig, docMeta, translations } = state;

  if (!docMeta) return;
  const startFileHash = docMeta.fileHash;

  if (
    !llmConfig.baseUrl.trim() ||
    (!llmConfig.apiKey.trim() &&
      !llmConfig.baseUrl.includes("localhost") &&
      !llmConfig.baseUrl.includes("127.0.0.1"))
  ) {
    state.upsertTranslation({
      blockId: block.id,
      pageNumber: block.pageNumber,
      sourceText: block.text,
      translatedText: "",
      status: "error",
      error: "请先点击右上角设置图标配置大模型 API Key（或本地 Ollama 地址）",
    });
    return;
  }

  const existing = translations[block.id];
  if (
    !force &&
    existing &&
    existing.sourceText === block.text &&
    (existing.status === "done" || existing.status === "streaming")
  ) {
    return;
  }

  // Cancel existing in-flight request for this same block
  activeControllers.get(block.id)?.abort();
  const controller = new AbortController();
  activeControllers.set(block.id, controller);

  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });

  state.upsertTranslation({
    blockId: block.id,
    pageNumber: block.pageNumber,
    sourceText: block.text,
    translatedText: "",
    status: "streaming",
  });

  const messages: ChatCompletionMessage[] = [
    { role: "system", content: buildTranslationPrompt(llmConfig) },
    { role: "user", content: block.text },
  ];

  try {
    const fullText = await streamChatCompletion(
      llmConfig,
      messages,
      (delta) => {
        if (useAppStore.getState().docMeta?.fileHash === startFileHash) {
          useAppStore.getState().appendTranslationDelta(block.id, delta);
        }
      },
      controller.signal
    );

    if (useAppStore.getState().docMeta?.fileHash !== startFileHash) {
      return;
    }

    const finalEntry = {
      blockId: block.id,
      pageNumber: block.pageNumber,
      sourceText: block.text,
      translatedText: fullText.trim(),
      status: "done" as const,
    };
    useAppStore.getState().upsertTranslation(finalEntry);
    await saveCachedTranslation(startFileHash, finalEntry);
  } catch (err: unknown) {
    if (useAppStore.getState().docMeta?.fileHash !== startFileHash) {
      return;
    }
    if (controller.signal.aborted) {
      useAppStore.getState().upsertTranslation({
        blockId: block.id,
        pageNumber: block.pageNumber,
        sourceText: block.text,
        translatedText: "",
        status: "idle",
      });
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    useAppStore.getState().upsertTranslation({
      blockId: block.id,
      pageNumber: block.pageNumber,
      sourceText: block.text,
      translatedText: "",
      status: "error",
      error: msg,
    });
  } finally {
    parentSignal?.removeEventListener("abort", onParentAbort);
    if (activeControllers.get(block.id) === controller) {
      activeControllers.delete(block.id);
    }
  }
}

/**
 * Translate all untranslated blocks on a page with bounded concurrency (MAX_CONCURRENCY = 2).
 * Cancels cleanly (including all remaining queued items) when switching pages or documents.
 */
export async function translatePageBlocks(
  blocks: ParagraphBlock[],
  force = false
): Promise<void> {
  if (blocks.length === 0) return;
  const pageNum = blocks[0].pageNumber;
  const state = useAppStore.getState();
  const startFileHash = state.docMeta?.fileHash;
  if (!startFileHash) return;

  const candidates = blocks.filter((b) => {
    if (b.kind === "table" || b.kind === "math") return false;
    if (b.text.trim().length < 3) return false;
    if (force) return true;
    const ex = state.translations[b.id];
    if (!ex || ex.sourceText !== b.text) return true;
    return ex.status === "idle" || ex.status === "error";
  });

  if (candidates.length === 0) return;

  // Cancel any previous batch controller for this page and create a fresh one
  pageBatchControllers.get(pageNum)?.abort();
  const batchController = new AbortController();
  pageBatchControllers.set(pageNum, batchController);
  const batchSignal = batchController.signal;

  for (const b of candidates) {
    useAppStore.getState().upsertTranslation({
      blockId: b.id,
      pageNumber: b.pageNumber,
      sourceText: b.text,
      translatedText: "",
      status: "queued",
    });
  }

  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length) {
      if (
        batchSignal.aborted ||
        useAppStore.getState().docMeta?.fileHash !== startFileHash
      ) {
        break;
      }
      const block = candidates[cursor++];
      await translateSingleBlock(block, true, batchSignal);
    }
  };

  try {
    const workers = Array.from(
      { length: Math.min(MAX_CONCURRENCY, candidates.length) },
      () => worker()
    );
    await Promise.all(workers);
  } finally {
    if (pageBatchControllers.get(pageNum) === batchController) {
      pageBatchControllers.delete(pageNum);
    }
  }
}

/**
 * Generate a structured academic literature summary following the `paper-reading` Skill
 * and the user's selected section checkboxes.
 */
export async function generatePaperSummary(
  paperDigestText: string,
  options: SummaryOptions,
  externalSignal?: AbortSignal
): Promise<void> {
  const state = useAppStore.getState();
  const { llmConfig, docMeta } = state;
  if (!docMeta) return;
  const startFileHash = docMeta.fileHash;

  if (
    !llmConfig.baseUrl.trim() ||
    (!llmConfig.apiKey.trim() &&
      !llmConfig.baseUrl.includes("localhost") &&
      !llmConfig.baseUrl.includes("127.0.0.1"))
  ) {
    state.setSummaryStatus("error", "请先配置大模型 API Key（点击右上角设置按钮）");
    return;
  }

  activeSummaryController?.abort();
  const controller = new AbortController();
  activeSummaryController = controller;
  const onExtAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExtAbort, { once: true });

  state.setSummaryMarkdown("");
  state.setSummaryStatus("streaming", null);

  const systemPrompt = buildPaperReadingSystemPrompt(llmConfig.targetLanguage, options);

  try {
    const full = await streamChatCompletion(
      llmConfig,
      [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `文件名：${docMeta.fileName}\n总页数：${docMeta.numPages}\n\n以下是从 PDF 提取的论文内容（含页码标记）：\n\n${paperDigestText}`,
        },
      ],
      (delta) => {
        if (useAppStore.getState().docMeta?.fileHash === startFileHash) {
          useAppStore.getState().appendSummaryDelta(delta);
        }
      },
      controller.signal
    );

    if (useAppStore.getState().docMeta?.fileHash !== startFileHash) {
      return;
    }
    useAppStore.getState().setSummaryStatus("done", null);
    await saveCachedSummary(startFileHash, full);
  } catch (err: unknown) {
    if (useAppStore.getState().docMeta?.fileHash !== startFileHash) {
      return;
    }
    if (controller.signal.aborted) {
      useAppStore.getState().setSummaryStatus("idle", null);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    useAppStore.getState().setSummaryStatus("error", msg);
  } finally {
    externalSignal?.removeEventListener("abort", onExtAbort);
    if (activeSummaryController === controller) {
      activeSummaryController = null;
    }
  }
}

/**
 * Send a contextual question about the current paper/page/selection.
 */
export async function askPaperQuestion(
  question: string,
  pageContextText: string,
  quote?: string
): Promise<void> {
  const state = useAppStore.getState();
  const { llmConfig, chatMessages, docMeta } = state;
  const startFileHash = docMeta?.fileHash;

  if (
    !llmConfig.baseUrl.trim() ||
    (!llmConfig.apiKey.trim() &&
      !llmConfig.baseUrl.includes("localhost") &&
      !llmConfig.baseUrl.includes("127.0.0.1"))
  ) {
    state.addChatMessage({
      id: `err_${Date.now()}`,
      role: "assistant",
      content: "⚠️ 请先点击右上角设置图标配置大模型 API Key（或本地 Ollama 地址）。",
      timestamp: Date.now(),
    });
    return;
  }

  activeChatController?.abort();
  const controller = new AbortController();
  activeChatController = controller;

  state.addChatMessage({
    id: `u_${Date.now()}`,
    role: "user",
    content: question,
    quote,
    timestamp: Date.now(),
  });

  state.addChatMessage({
    id: `a_${Date.now() + 1}`,
    role: "assistant",
    content: "",
    timestamp: Date.now() + 1,
  });

  state.setChatStreaming(true);

  const historyMsgs: ChatCompletionMessage[] = chatMessages.slice(-6).map((m) => ({
    role: m.role,
    content: m.quote ? `引用原文：\n> ${m.quote}\n\n${m.content}` : m.content,
  }));

  const userPayload = quote
    ? `【用户划选的论文原文】：\n> ${quote}\n\n【用户问题】：\n${question}`
    : question;

  const messages: ChatCompletionMessage[] = [
    {
      role: "system",
      content: `你是一位专业学术论文阅读助手，请用【${llmConfig.targetLanguage}】结合当前论文页面上下文，清晰、准确地回答用户问题（支持 Markdown 与 KaTeX 数学公式）。\n\n当前阅读页上下文参考：\n${pageContextText.slice(0, 4500)}`,
    },
    ...historyMsgs,
    { role: "user", content: userPayload },
  ];

  try {
    await streamChatCompletion(
      llmConfig,
      messages,
      (delta) => {
        if (useAppStore.getState().docMeta?.fileHash === startFileHash) {
          useAppStore.getState().appendLastChatDelta(delta);
        }
      },
      controller.signal
    );
  } catch (err: unknown) {
    if (
      controller.signal.aborted ||
      useAppStore.getState().docMeta?.fileHash !== startFileHash
    ) {
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    useAppStore.getState().appendLastChatDelta(`\n\n⚠️ 请求出错：${msg}`);
  } finally {
    if (useAppStore.getState().docMeta?.fileHash === startFileHash) {
      useAppStore.getState().setChatStreaming(false);
    }
    if (activeChatController === controller) {
      activeChatController = null;
    }
  }
}
