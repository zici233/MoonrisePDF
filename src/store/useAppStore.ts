import { create } from "zustand";
import type {
  AiTab,
  AnnotationTool,
  ChatMessage,
  HighlightColor,
  LLMConfig,
  OutlineItem,
  OutlineSource,
  ParagraphBlock,
  PdfDocMeta,
  PdfHighlight,
  ReadingTheme,
  TranslationEntry,
} from "../types";

const CONFIG_STORAGE_KEY = "moonrise_pdf_llm_config_v1";
const HIGHLIGHTS_STORAGE_PREFIX = "moonrise_pdf_highlights_v1:";

function loadHighlightsForHash(fileHash: string): PdfHighlight[] {
  try {
    const raw = localStorage.getItem(`${HIGHLIGHTS_STORAGE_PREFIX}${fileHash}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHighlightsForHash(fileHash: string, highlights: PdfHighlight[]): void {
  try {
    localStorage.setItem(
      `${HIGHLIGHTS_STORAGE_PREFIX}${fileHash}`,
      JSON.stringify(highlights)
    );
  } catch {
    // ignore storage quota errors
  }
}

const DEFAULT_LLM_CONFIG: LLMConfig = {
  providerId: "deepseek",
  providerName: "DeepSeek",
  protocol: "openai",
  baseUrl: "https://api.deepseek.com/v1",
  apiKey: "",
  model: "deepseek-chat",
  targetLanguage: "简体中文",
  customGlossary: "",
  temperature: 0.2,
  autoTranslateVisible: true,
  providerKeys: {},
  providerModels: {},
  customProviders: [],
};

function loadInitialLLMConfig(): LLMConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_LLM_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_LLM_CONFIG,
      ...parsed,
      providerKeys: parsed.providerKeys || {},
      providerModels: parsed.providerModels || {},
      customProviders: Array.isArray(parsed.customProviders) ? parsed.customProviders : [],
    };
  } catch {
    return DEFAULT_LLM_CONFIG;
  }
}

export interface FocusSyncTarget {
  blockId: string;
  source: "left" | "right";
  anchorTop: number | null;
  seq: number;
  isBounceBack?: boolean;
}

let focusSyncSeq = 0;

interface AppState {
  // Document state
  docMeta: PdfDocMeta | null;
  outline: OutlineItem[];
  outlineSource: OutlineSource;
  outlineDetecting: boolean;
  currentPage: number;
  jumpTargetPage: number | null;
  scale: number;
  searchQuery: string;
  searchOpen: boolean;

  // Layout & UI panels
  theme: ReadingTheme;
  outlineOpen: boolean;
  aiSidebarOpen: boolean;
  aiSidebarWidth: number;
  activeAiTab: AiTab;
  settingsOpen: boolean;

  // PDF Highlighter & Eraser annotations
  annotationTool: AnnotationTool;
  highlightColor: HighlightColor;
  highlights: PdfHighlight[];

  // Bidirectional highlight & selection sync
  hoveredBlockId: string | null;
  focusedBlockId: string | null;
  focusSync: FocusSyncTarget | null;
  selectedQuote: string;

  // Parsed academic layout blocks by pageNumber
  pageBlocks: Record<number, ParagraphBlock[]>;
  // Raw LaTeX source per logical page (populated only for LaTeX documents)
  rawPageLatex: Record<number, string>;

  // Translations keyed by blockId
  translations: Record<string, TranslationEntry>;

  // Literature summary
  summaryMarkdown: string;
  summaryStatus: "idle" | "streaming" | "done" | "error";
  summaryError: string | null;

  // Chat Q&A
  chatMessages: ChatMessage[];
  chatStreaming: boolean;

  // LLM Config
  llmConfig: LLMConfig;

  // Actions
  setDocument: (meta: PdfDocMeta) => void;
  clearDocument: () => void;
  setOutline: (outline: OutlineItem[], source?: OutlineSource) => void;
  setOutlineDetecting: (detecting: boolean) => void;
  setCurrentPage: (page: number) => void;
  requestJumpToPage: (page: number | null) => void;
  setScale: (scale: number) => void;
  setTheme: (theme: ReadingTheme) => void;
  setOutlineOpen: (open: boolean) => void;
  setAiSidebarOpen: (open: boolean) => void;
  setAiSidebarWidth: (width: number) => void;
  setActiveAiTab: (tab: AiTab) => void;
  setSettingsOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  setAnnotationTool: (tool: AnnotationTool) => void;
  setHighlightColor: (color: HighlightColor) => void;
  addHighlight: (hl: PdfHighlight) => void;
  removeHighlight: (id: string) => void;
  setHoveredBlockId: (id: string | null) => void;
  setFocusedBlockId: (
    id: string | null,
    opts?: { source?: "left" | "right"; anchorTop?: number | null; isBounceBack?: boolean }
  ) => void;
  setSelectedQuote: (quote: string) => void;

  setPageBlocks: (pageNumber: number, blocks: ParagraphBlock[]) => void;
  setAllPageBlocks: (pages: Record<number, ParagraphBlock[]>) => void;
  setRawPageLatex: (pages: Record<number, string>) => void;
  updateBlockSnapshot: (pageNumber: number, blockId: string, dataUrl: string) => void;
  updateBlockFigureSnapshot: (pageNumber: number, blockId: string, dataUrl: string) => void;
  updateBlockFigureSnapshots: (pageNumber: number, blockId: string, snapshots: string[]) => void;

  hydrateTranslations: (entries: Record<string, TranslationEntry>) => void;
  upsertTranslation: (entry: TranslationEntry) => void;
  appendTranslationDelta: (blockId: string, delta: string) => void;
  resetQueuedTranslationsExcept: (keepPage: number | null) => void;

  setSummaryMarkdown: (md: string) => void;
  appendSummaryDelta: (delta: string) => void;
  setSummaryStatus: (status: "idle" | "streaming" | "done" | "error", error?: string | null) => void;

  addChatMessage: (msg: ChatMessage) => void;
  appendLastChatDelta: (delta: string) => void;
  setChatStreaming: (streaming: boolean) => void;
  clearChat: () => void;

  updateLLMConfig: (partial: Partial<LLMConfig>) => void;
}

export const useAppStore = create<AppState>((set) => ({
  docMeta: null,
  outline: [],
  outlineSource: "none",
  outlineDetecting: false,
  currentPage: 1,
  jumpTargetPage: null,
  scale: 1.2,
  searchQuery: "",
  searchOpen: false,

  theme: "light",
  outlineOpen: false,
  aiSidebarOpen: false,
  aiSidebarWidth: 440,
  activeAiTab: "translate",
  settingsOpen: false,

  annotationTool: "none",
  highlightColor: "yellow",
  highlights: [],

  hoveredBlockId: null,
  focusedBlockId: null,
  focusSync: null,
  selectedQuote: "",

  pageBlocks: {},
  rawPageLatex: {},
  translations: {},

  summaryMarkdown: "",
  summaryStatus: "idle",
  summaryError: null,

  chatMessages: [],
  chatStreaming: false,

  llmConfig: loadInitialLLMConfig(),

  setDocument: (meta) =>
    set({
      docMeta: meta,
      outline: [],
      outlineSource: "none",
      outlineDetecting: false,
      currentPage: 1,
      jumpTargetPage: 1,
      pageBlocks: {},
      rawPageLatex: {},
      translations: {},
      highlights: loadHighlightsForHash(meta.fileHash),
      annotationTool: "none",
      summaryMarkdown: "",
      summaryStatus: "idle",
      summaryError: null,
      chatMessages: [],
      chatStreaming: false,
      hoveredBlockId: null,
      focusedBlockId: null,
      focusSync: null,
      selectedQuote: "",
    }),

  clearDocument: () =>
    set({
      docMeta: null,
      outline: [],
      outlineSource: "none",
      outlineDetecting: false,
      pageBlocks: {},
      rawPageLatex: {},
      translations: {},
      highlights: [],
      annotationTool: "none",
      hoveredBlockId: null,
      focusedBlockId: null,
      focusSync: null,
      summaryMarkdown: "",
      chatMessages: [],
      chatStreaming: false,
    }),

  setOutline: (outline, source = "embedded") => set({ outline, outlineSource: source }),
  setOutlineDetecting: (outlineDetecting) => set({ outlineDetecting }),
  setCurrentPage: (currentPage) => set({ currentPage }),
  requestJumpToPage: (jumpTargetPage) => set({ jumpTargetPage }),
  setScale: (scale) => set({ scale: Math.max(0.5, Math.min(3.0, Number(scale.toFixed(2)))) }),
  setTheme: (theme) => set({ theme }),
  setOutlineOpen: (outlineOpen) => set({ outlineOpen }),
  setAiSidebarOpen: (aiSidebarOpen) => set({ aiSidebarOpen }),
  setAiSidebarWidth: (aiSidebarWidth) => {
    const maxW =
      typeof window !== "undefined"
        ? Math.max(760, Math.floor(window.innerWidth * 0.65))
        : 960;
    set({ aiSidebarWidth: Math.max(320, Math.min(maxW, aiSidebarWidth)) });
  },
  setActiveAiTab: (activeAiTab) => set({ activeAiTab }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setAnnotationTool: (annotationTool) => set({ annotationTool }),
  setHighlightColor: (highlightColor) => set({ highlightColor }),
  addHighlight: (hl) =>
    set((s) => {
      const next = [...s.highlights, hl];
      if (s.docMeta?.fileHash) {
        saveHighlightsForHash(s.docMeta.fileHash, next);
      }
      return { highlights: next };
    }),
  removeHighlight: (id) =>
    set((s) => {
      const next = s.highlights.filter((h) => h.id !== id);
      if (s.docMeta?.fileHash) {
        saveHighlightsForHash(s.docMeta.fileHash, next);
      }
      return { highlights: next };
    }),
  setHoveredBlockId: (hoveredBlockId) => set({ hoveredBlockId }),
  setFocusedBlockId: (focusedBlockId, opts) =>
    set(() => {
      if (!focusedBlockId) {
        return { focusedBlockId: null, focusSync: null };
      }
      focusSyncSeq += 1;
      return {
        focusedBlockId,
        focusSync: {
          blockId: focusedBlockId,
          source: opts?.source ?? "left",
          anchorTop: opts?.anchorTop ?? null,
          seq: focusSyncSeq,
          isBounceBack: opts?.isBounceBack,
        },
      };
    }),
  setSelectedQuote: (selectedQuote) => set({ selectedQuote }),

  setPageBlocks: (pageNumber, blocks) =>
    set((s) => ({
      pageBlocks: { ...s.pageBlocks, [pageNumber]: blocks },
    })),

  setAllPageBlocks: (pages) => set({ pageBlocks: pages }),

  setRawPageLatex: (rawPageLatex) => set({ rawPageLatex }),

  updateBlockSnapshot: (pageNumber, blockId, dataUrl) =>
    set((s) => {
      const list = s.pageBlocks[pageNumber];
      if (!list) return s;
      return {
        pageBlocks: {
          ...s.pageBlocks,
          [pageNumber]: list.map((b) =>
            b.id === blockId ? { ...b, mathSnapshot: dataUrl } : b
          ),
        },
      };
    }),

  updateBlockFigureSnapshot: (pageNumber, blockId, dataUrl) =>
    set((s) => {
      const list = s.pageBlocks[pageNumber];
      if (!list) return s;
      return {
        pageBlocks: {
          ...s.pageBlocks,
          [pageNumber]: list.map((b) =>
            b.id === blockId ? { ...b, figureSnapshot: dataUrl } : b
          ),
        },
      };
    }),

  updateBlockFigureSnapshots: (pageNumber, blockId, snapshots) =>
    set((s) => {
      const list = s.pageBlocks[pageNumber];
      if (!list || snapshots.length === 0) return s;
      return {
        pageBlocks: {
          ...s.pageBlocks,
          [pageNumber]: list.map((b) =>
            b.id === blockId
              ? { ...b, figureSnapshot: snapshots[0], figureSnapshots: snapshots }
              : b
          ),
        },
      };
    }),

  hydrateTranslations: (entries) =>
    set((s) => ({ translations: { ...s.translations, ...entries } })),

  upsertTranslation: (entry) =>
    set((s) => ({
      translations: { ...s.translations, [entry.blockId]: entry },
    })),

  appendTranslationDelta: (blockId, delta) =>
    set((s) => {
      const existing = s.translations[blockId];
      if (!existing) return s;
      return {
        translations: {
          ...s.translations,
          [blockId]: {
            ...existing,
            status: "streaming",
            translatedText: existing.translatedText + delta,
          },
        },
      };
    }),

  resetQueuedTranslationsExcept: (keepPage) =>
    set((s) => {
      let changed = false;
      const next = { ...s.translations };
      for (const [id, entry] of Object.entries(next)) {
        if (
          entry.status === "queued" &&
          (keepPage === null || entry.pageNumber !== keepPage)
        ) {
          next[id] = { ...entry, status: "idle" };
          changed = true;
        }
      }
      return changed ? { translations: next } : s;
    }),

  setSummaryMarkdown: (summaryMarkdown) => set({ summaryMarkdown }),
  appendSummaryDelta: (delta) =>
    set((s) => ({ summaryMarkdown: s.summaryMarkdown + delta })),
  setSummaryStatus: (summaryStatus, summaryError = null) =>
    set({ summaryStatus, summaryError }),

  addChatMessage: (msg) =>
    set((s) => ({ chatMessages: [...s.chatMessages, msg] })),

  appendLastChatDelta: (delta) =>
    set((s) => {
      if (s.chatMessages.length === 0) return s;
      const copy = [...s.chatMessages];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, content: last.content + delta };
      return { chatMessages: copy };
    }),

  setChatStreaming: (chatStreaming) => set({ chatStreaming }),
  clearChat: () => set({ chatMessages: [] }),

  updateLLMConfig: (partial) =>
    set((s) => {
      const next = { ...s.llmConfig, ...partial };
      try {
        localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { llmConfig: next };
    }),
}));
