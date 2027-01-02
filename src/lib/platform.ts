import type { LLMConfig, TranslationEntry } from "../types";
import { isSupportedLatexFileName, normalizeArchivePath } from "./archiveExtract";
import { buildApiEndpoints, cleanApiKey } from "./providerImport";

export interface OpenedPdfFile {
  fileName: string;
  filePath?: string;
  bytes: Uint8Array;
}

export interface OpenedDocumentFile {
  fileName: string;
  filePath?: string;
  bytes: Uint8Array;
  kind: "pdf" | "latex-file" | "latex-folder";
  projectFiles?: Map<string, Uint8Array>;
  preferredMainFile?: string;
}

export interface ChatCompletionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function toUint8Array(raw: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return new Uint8Array(raw);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getParentDir(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx <= 0 ? "" : normalized.slice(0, idx);
}

async function loadTauriLatexDirectory(dirPath: string): Promise<Map<string, Uint8Array>> {
  const { invoke } = await import("@tauri-apps/api/core");
  const rows = await invoke<Array<{ path: string; content_base64: string }>>(
    "read_latex_directory",
    { dirPath }
  );
  const map = new Map<string, Uint8Array>();
  for (const row of rows) {
    map.set(normalizeArchivePath(row.path), base64ToBytes(row.content_base64));
  }
  return map;
}

/**
 * Open a PDF or LaTeX source file/archive via Tauri native dialog or browser file picker.
 */
export async function pickDocumentFile(): Promise<OpenedDocumentFile | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const { invoke } = await import("@tauri-apps/api/core");
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: "学术论文 (PDF / LaTeX)",
          extensions: ["pdf", "tex", "zip", "tar", "gz", "tgz"],
        },
        { name: "PDF 文档", extensions: ["pdf"] },
        { name: "LaTeX 源码或压缩包", extensions: ["tex", "zip", "tar", "gz", "tgz"] },
      ],
    });
    if (!selected || typeof selected !== "string") return null;
    const raw = await invoke<ArrayBuffer | Uint8Array | number[]>("read_pdf_bytes", {
      path: selected,
    });
    const bytes = toUint8Array(raw);
    const fileName = selected.split(/[\\/]/).pop() || "document.pdf";
    const isLatex = isSupportedLatexFileName(fileName);

    if (isLatex && fileName.toLowerCase().endsWith(".tex")) {
      // Automatically read sibling project files so \input and \includegraphics work seamlessly
      const parentDir = getParentDir(selected);
      if (parentDir) {
        try {
          const projectFiles = await loadTauriLatexDirectory(parentDir);
          if (projectFiles.size > 0) {
            if (!projectFiles.has(normalizeArchivePath(fileName))) {
              projectFiles.set(normalizeArchivePath(fileName), bytes);
            }
            return {
              fileName,
              filePath: selected,
              bytes,
              kind: "latex-folder",
              projectFiles,
              preferredMainFile: fileName,
            };
          }
        } catch {
          // Fall back to single .tex file
        }
      }
    }

    return {
      fileName,
      filePath: selected,
      bytes,
      kind: isLatex ? "latex-file" : "pdf",
    };
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf,.tex,.zip,.tar,.gz,.tgz,.tar.gz";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      resolve({
        fileName: file.name,
        bytes,
        kind: isSupportedLatexFileName(file.name) ? "latex-file" : "pdf",
      });
    };
    input.click();
  });
}

/** Backwards-compatible alias */
export async function pickPdfFile(): Promise<OpenedPdfFile | null> {
  const doc = await pickDocumentFile();
  return doc ? { fileName: doc.fileName, filePath: doc.filePath, bytes: doc.bytes } : null;
}

/**
 * Open a local LaTeX project folder (supports \input, \bibliography, and \includegraphics).
 */
export async function pickLatexFolder(): Promise<OpenedDocumentFile | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({ directory: true, multiple: false });
    if (!selected || typeof selected !== "string") return null;
    const projectFiles = await loadTauriLatexDirectory(selected);
    const folderName = selected.split(/[\\/]/).filter(Boolean).pop() || "latex-project";
    return {
      fileName: folderName,
      filePath: selected,
      bytes: new Uint8Array(),
      kind: "latex-folder",
      projectFiles,
    };
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.setAttribute("webkitdirectory", "");
    input.multiple = true;
    input.onchange = async () => {
      const list = Array.from(input.files || []);
      if (list.length === 0) {
        resolve(null);
        return;
      }
      const projectFiles = new Map<string, Uint8Array>();
      let folderName = "latex-project";
      for (const file of list) {
        const rel = normalizeArchivePath(file.webkitRelativePath || file.name);
        if (!folderName || folderName === "latex-project") {
          const first = rel.split("/")[0];
          if (first) folderName = first;
        }
        const buf = await file.arrayBuffer();
        projectFiles.set(rel, new Uint8Array(buf));
      }
      resolve({
        fileName: folderName,
        bytes: new Uint8Array(),
        kind: "latex-folder",
        projectFiles,
      });
    };
    input.click();
  });
}

/**
 * Check if app was launched by double-clicking a .pdf or LaTeX file on Windows (Tauri CLI args).
 */
export async function getLaunchPdfFile(): Promise<OpenedDocumentFile | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<string | null>("get_launch_file");
    if (!path) return null;
    const raw = await invoke<ArrayBuffer | Uint8Array | number[]>("read_pdf_bytes", {
      path,
    });
    const bytes = toUint8Array(raw);
    const fileName = path.split(/[\\/]/).pop() || "document.pdf";
    const isLatex = isSupportedLatexFileName(fileName);

    if (isLatex && fileName.toLowerCase().endsWith(".tex")) {
      const parentDir = getParentDir(path);
      if (parentDir) {
        try {
          const projectFiles = await loadTauriLatexDirectory(parentDir);
          if (projectFiles.size > 0) {
            if (!projectFiles.has(normalizeArchivePath(fileName))) {
              projectFiles.set(normalizeArchivePath(fileName), bytes);
            }
            return {
              fileName,
              filePath: path,
              bytes,
              kind: "latex-folder",
              projectFiles,
              preferredMainFile: fileName,
            };
          }
        } catch {
          // ignore
        }
      }
    }

    return {
      fileName,
      filePath: path,
      bytes,
      kind: isLatex ? "latex-file" : "pdf",
    };
  } catch {
    return null;
  }
}

/**
 * Export markdown notes (literature summary) to disk.
 */
export async function exportMarkdownFile(defaultName: string, content: string): Promise<boolean> {
  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    const target = await save({
      defaultPath: defaultName,
      filters: [{ name: "Markdown", extensions: ["md"] }],
    });
    if (!target) return false;
    await writeTextFile(target, content);
    return true;
  }

  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

/**
 * Pick a local API config text file (.json / .env / .toml / .txt) for CC Switch style import.
 */
export async function pickConfigTextFile(): Promise<{
  fileName: string;
  content: string;
} | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const { invoke } = await import("@tauri-apps/api/core");
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: "配置文件 (JSON / ENV / TOML / TXT)",
          extensions: ["json", "env", "toml", "txt"],
        },
      ],
    });
    if (!selected || typeof selected !== "string") return null;
    const raw = await invoke<ArrayBuffer | Uint8Array | number[]>("read_pdf_bytes", {
      path: selected,
    });
    const bytes = toUint8Array(raw);
    const fileName = selected.split(/[\\/]/).pop() || "config.json";
    return {
      fileName,
      content: new TextDecoder("utf-8", { fatal: false }).decode(bytes),
    };
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,.env,.toml,.txt,application/json,text/plain";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const content = await file.text();
      resolve({ fileName: file.name, content });
    };
    input.click();
  });
}

/**
 * Export provider backup JSON to disk.
 */
export async function exportJsonFile(defaultName: string, content: string): Promise<boolean> {
  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    const target = await save({
      defaultPath: defaultName,
      filters: [{ name: "JSON 备份", extensions: ["json"] }],
    });
    if (!target) return false;
    await writeTextFile(target, content);
    return true;
  }

  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

// ============================================================================
// Persistent Cache Layer (SQLite via Rust in Tauri, IndexedDB/localStorage in Web)
// ============================================================================

const STORAGE_PREFIX = "moonrise_pdf_cache_v1:";

export async function loadCachedTranslations(
  fileHash: string
): Promise<Record<string, TranslationEntry>> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const rows = await invoke<
        Array<{
          block_id: string;
          page_number: number;
          source_text: string;
          translated_text: string;
        }>
      >("cache_get_translations", { fileHash });
      const map: Record<string, TranslationEntry> = {};
      for (const r of rows) {
        map[r.block_id] = {
          blockId: r.block_id,
          pageNumber: r.page_number,
          sourceText: r.source_text,
          translatedText: r.translated_text,
          status: "done",
        };
      }
      return map;
    } catch {
      return {};
    }
  }

  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}trans:${fileHash}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export async function saveCachedTranslation(
  fileHash: string,
  entry: TranslationEntry
): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cache_save_translation", {
        fileHash,
        blockId: entry.blockId,
        pageNumber: entry.pageNumber,
        sourceText: entry.sourceText,
        translatedText: entry.translatedText,
      });
    } catch {
      // ignore non-critical cache write failure
    }
    return;
  }

  try {
    const key = `${STORAGE_PREFIX}trans:${fileHash}`;
    const existing = JSON.parse(localStorage.getItem(key) || "{}");
    existing[entry.blockId] = entry;
    localStorage.setItem(key, JSON.stringify(existing));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadCachedSummary(fileHash: string): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<string | null>("cache_get_summary", { fileHash });
    } catch {
      return null;
    }
  }
  return localStorage.getItem(`${STORAGE_PREFIX}summary:${fileHash}`);
}

export async function saveCachedSummary(fileHash: string, content: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cache_save_summary", { fileHash, content });
    } catch {
      // ignore
    }
    return;
  }
  try {
    localStorage.setItem(`${STORAGE_PREFIX}summary:${fileHash}`, content);
  } catch {
    // ignore
  }
}

// ============================================================================
// Live Model List Fetcher (GET /models via Rust in Tauri, Fetch in Browser)
// ============================================================================

export async function fetchProviderModels(config: LLMConfig): Promise<string[]> {
  const protocol = config.protocol || "openai";
  const keyClean = cleanApiKey(config.apiKey);
  const { modelsEndpoint: endpoint } = buildApiEndpoints(config.baseUrl, protocol);

  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string[]>("llm_fetch_models", {
      protocol,
      endpoint,
      apiKey: keyClean,
    });
  }

  // Browser fallback: align with CC Switch / Claude Code / New API auth headers + 401/403 retry
  const buildHeaders = (useBearer: boolean): Record<string, string> => {
    const h: Record<string, string> = {};
    if (protocol === "anthropic") {
      if (keyClean) {
        if (useBearer) h["Authorization"] = `Bearer ${keyClean}`;
        else h["x-api-key"] = keyClean;
      }
      h["anthropic-version"] = "2023-06-01";
      h["anthropic-dangerous-direct-browser-access"] = "true";
    } else if (keyClean) {
      h["Authorization"] = `Bearer ${keyClean}`;
    }
    return h;
  };

  let useBearer = protocol === "anthropic" ? !keyClean.startsWith("sk-ant-") : true;
  let res = await fetch(endpoint, { method: "GET", headers: buildHeaders(useBearer) });
  if (
    !res.ok &&
    protocol === "anthropic" &&
    keyClean &&
    (res.status === 401 || res.status === 403)
  ) {
    useBearer = !useBearer;
    res = await fetch(endpoint, { method: "GET", headers: buildHeaders(useBearer) });
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`拉取模型失败 (${res.status}): ${errText.slice(0, 260) || res.statusText}`);
  }
  const json = await res.json();
  const list: string[] = [];
  if (Array.isArray(json?.data)) {
    for (const item of json.data) {
      if (typeof item?.id === "string" && item.id) list.push(item.id);
    }
  } else if (Array.isArray(json?.models)) {
    for (const item of json.models) {
      const id = item?.id || item?.name;
      if (typeof id === "string" && id) list.push(id);
    }
  }
  return Array.from(new Set(list)).sort();
}

// ============================================================================
// Streaming LLM Client (Native Rust SSE in Tauri, Fetch SSE in Browser)
// ============================================================================

export async function streamChatCompletion(
  config: LLMConfig,
  messages: ChatCompletionMessage[],
  onDelta: (chunk: string) => void,
  signal?: AbortSignal,
  onModel?: (actualModel: string) => void
): Promise<string> {
  const protocol = config.protocol || "openai";
  const keyClean = cleanApiKey(config.apiKey);
  const { chatEndpoint: endpoint } = buildApiEndpoints(config.baseUrl, protocol);

  if (isTauriRuntime()) {
    const { invoke, Channel } = await import("@tauri-apps/api/core");
    let fullText = "";
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const onEvent = new Channel<{ event: "delta" | "model" | "done" | "error"; data?: string }>();
    onEvent.onmessage = (msg) => {
      if (msg.event === "delta" && msg.data) {
        fullText += msg.data;
        onDelta(msg.data);
      } else if (msg.event === "model" && msg.data && onModel) {
        onModel(msg.data);
      }
    };

    const abortHandler = () => {
      invoke("llm_abort_stream", { requestId }).catch(() => {});
    };
    signal?.addEventListener("abort", abortHandler, { once: true });

    try {
      await invoke("llm_stream_chat", {
        requestId,
        protocol,
        endpoint,
        apiKey: keyClean,
        model: config.model,
        temperature: config.temperature,
        messages,
        onEvent,
      });
      return fullText;
    } finally {
      signal?.removeEventListener("abort", abortHandler);
    }
  }

  // Browser fallback via Fetch ReadableStream
  const buildHeaders = (useBearer: boolean): Record<string, string> => {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (protocol === "anthropic") {
      if (keyClean) {
        if (useBearer) h["Authorization"] = `Bearer ${keyClean}`;
        else h["x-api-key"] = keyClean;
      }
      h["anthropic-version"] = "2023-06-01";
      h["anthropic-dangerous-direct-browser-access"] = "true";
    } else if (keyClean) {
      h["Authorization"] = `Bearer ${keyClean}`;
    }
    return h;
  };

  const modelLower = config.model.toLowerCase();
  const omitTempInitially =
    modelLower.startsWith("o1") ||
    modelLower.startsWith("o3") ||
    modelLower.startsWith("o4") ||
    modelLower.startsWith("gpt-5") ||
    modelLower.includes("kimi-k2.5") ||
    modelLower.includes("deepseek-reasoner");

  const buildRequestBody = (includeTemp: boolean): Record<string, unknown> => {
    if (protocol === "anthropic") {
      const systemMsg = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const nonSystem = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: m.content }));

      return {
        model: config.model,
        max_tokens: 4096,
        ...(includeTemp ? { temperature: config.temperature } : {}),
        stream: true,
        ...(systemMsg ? { system: systemMsg } : {}),
        messages: nonSystem,
      };
    }

    return {
      model: config.model,
      messages,
      ...(includeTemp ? { temperature: config.temperature } : {}),
      stream: true,
    };
  };

  let useBearer = protocol === "anthropic" ? !keyClean.startsWith("sk-ant-") : true;
  let triedAltAuth = false;
  let includeTemp = !omitTempInitially;
  let response: Response;

  while (true) {
    response = await fetch(endpoint, {
      method: "POST",
      headers: buildHeaders(useBearer),
      signal,
      body: JSON.stringify(buildRequestBody(includeTemp)),
    });
    if (response.ok) break;

    const errText = await response.text().catch(() => "");
    if (
      protocol === "anthropic" &&
      !triedAltAuth &&
      keyClean &&
      (response.status === 401 || response.status === 403)
    ) {
      triedAltAuth = true;
      useBearer = !useBearer;
      continue;
    }
    if (
      includeTemp &&
      response.status === 400 &&
      errText.toLowerCase().includes("temperature")
    ) {
      includeTemp = false;
      continue;
    }
    throw new Error(
      `API 请求失败 (${response.status}): ${errText.slice(0, 320) || response.statusText}`
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("无法读取流式响应体");
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let fullText = "";
  let reportedModel = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const parsed = JSON.parse(dataStr);
        if (!reportedModel && onModel) {
          const actualModel =
            protocol === "anthropic" ? parsed?.message?.model : parsed?.model;
          if (typeof actualModel === "string" && actualModel.length > 0) {
            reportedModel = true;
            onModel(actualModel);
          }
        }
        const delta =
          protocol === "anthropic"
            ? parsed?.type === "content_block_delta"
              ? parsed?.delta?.text
              : undefined
            : parsed?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // ignore partial JSON frames
      }
    }
  }

  return fullText;
}
