export type ReadingTheme = "light" | "sepia" | "dark";

export type AnnotationTool = "none" | "highlighter" | "eraser";

export type HighlightColor = "yellow" | "green" | "blue" | "pink";

export interface PdfHighlight {
  id: string;
  pageNumber: number;
  color: HighlightColor;
  rects: NormalizedBBox[];
  text?: string;
  createdAt: number;
}

export type DocumentType = "pdf" | "latex";

export type AiTab = "translate" | "replica" | "summary" | "chat";

export type TranslationViewMode = "cards" | "replica";

/** Normalized [0..1] bounding box relative to PDF page top-left */
export interface NormalizedBBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type BlockKind = "heading" | "paragraph" | "caption" | "math" | "table";

export interface ParagraphBlock {
  id: string; // e.g. p-1-0
  pageNumber: number;
  index: number;
  kind: BlockKind;
  text: string;
  bbox: NormalizedBBox;
  column: 0 | 1 | 2; // 0 = full-width, 1 = left, 2 = right
  avgFontSize: number;
  align?: "left" | "center";
  headingLevel?: 1 | 2 | 3;
  isFootnote?: boolean;
  hasMathFont?: boolean;
  /** Optional base64 data URL cropped from PDF canvas for complex display math blocks */
  mathSnapshot?: string;
  /** Normalized [0..1] search bounding box of the visual figure/table associated with a caption block */
  figureBox?: NormalizedBBox;
  /** Whether the figure/table sits above ("above" for Fig./Figure/图) or below ("below" for Table/Tab./表) the caption */
  figurePosition?: "above" | "below";
  /** Auto-trimmed base64 PNG data URL cropped from the rendered PDF canvas */
  figureSnapshot?: string;
  /** Multiple subfigure data URLs for LaTeX multi-panel figures */
  figureSnapshots?: string[];
  /** GFM Markdown table parsed from LaTeX tabular environments */
  tableMarkdown?: string;
  /** Original LaTeX snippet for source inspection */
  rawLatex?: string;
}

export interface TranslationEntry {
  blockId: string;
  pageNumber: number;
  sourceText: string;
  translatedText: string;
  status: "idle" | "queued" | "streaming" | "done" | "error";
  error?: string;
}

export type OutlineSource = "embedded" | "auto" | "latex" | "none";

export interface OutlineItem {
  title: string;
  pageNumber: number | null;
  items: OutlineItem[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  quote?: string;
  timestamp: number;
}

export type ProviderProtocol = "openai" | "anthropic";

export interface SavedProviderProfile {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  source?: "manual" | "ccswitch" | "json" | "env" | "toml" | "curl";
  createdAt: number;
}

export interface LLMConfig {
  providerId: string;
  providerName: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  targetLanguage: string;
  customGlossary: string;
  temperature: number;
  autoTranslateVisible: boolean;
  /** Independently persisted API keys keyed by providerId so switching never loses keys */
  providerKeys: Record<string, string>;
  /** Independently persisted last-used model keyed by providerId */
  providerModels: Record<string, string>;
  /** User-created or imported (CC Switch / JSON / .env / TOML / curl) provider profiles */
  customProviders?: SavedProviderProfile[];
}

export interface PdfDocMeta {
  fileName: string;
  filePath?: string;
  fileHash: string;
  numPages: number;
  title?: string;
  docType?: DocumentType;
  mainTexFile?: string;
  sourceFileCount?: number;
}

export interface PageDimensions {
  width: number;
  height: number;
}
