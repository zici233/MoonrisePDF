import type { LLMConfig, ProviderProtocol, SavedProviderProfile } from "../types";
import { PROVIDER_PRESETS } from "./providers";

export type ImportFormat = "ccswitch" | "json" | "toml" | "env" | "curl" | "unknown";

export interface ImportedProviderCandidate {
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  source: NonNullable<SavedProviderProfile["source"]>;
}

export interface ParsedImportResult {
  format: ImportFormat;
  candidates: ImportedProviderCandidate[];
  warnings: string[];
}

/**
 * Cleans user/imported API keys to match CC Switch & Claude Code behavior:
 * trims whitespace, strips accidental wrapping quotes, and strips leading "Bearer ".
 */
export function cleanApiKey(raw: string): string {
  let s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  if (/^bearer\s+/i.test(s)) {
    s = s.replace(/^bearer\s+/i, "").trim();
  }
  return s;
}

export function maskApiKey(key: string): string {
  const k = cleanApiKey(key);
  if (!k) return "(空)";
  if (k.length <= 8) return `${k.slice(0, 2)}••••`;
  if (k.length <= 14) return `${k.slice(0, 4)}••••${k.slice(-2)}`;
  return `${k.slice(0, 7)}••••${k.slice(-4)}`;
}

export function inferProtocol(
  endpoint: string,
  apiKey: string,
  hint?: string
): ProviderProtocol {
  const h = (hint || "").toLowerCase();
  if (h.includes("anthropic") || h.includes("claude")) return "anthropic";
  if (h.includes("openai") || h.includes("codex") || h.includes("chat/completions")) {
    return "openai";
  }
  const ep = endpoint.toLowerCase();
  if (ep.includes("/v1/messages") || ep.includes("api.anthropic.com")) return "anthropic";
  if (cleanApiKey(apiKey).startsWith("sk-ant-")) return "anthropic";
  return "openai";
}

const VERSION_SUFFIX_REGEX = /\/v\d+(?:[a-z0-9._-]*)?(?:\/openai)?$/i;

/**
 * Resolves exact CC Switch-compatible API base and endpoints.
 * Automatically appends `/v1` when a relay URL lacks a version segment
 * (e.g. `https://relay.example.com` -> `/v1/messages` or `/v1/chat/completions`,
 * `https://relay.example.com/claude` -> `/claude/v1/messages`).
 */
export function buildApiEndpoints(
  rawBaseUrl: string,
  protocol: ProviderProtocol
): {
  normalizedBase: string;
  chatEndpoint: string;
  modelsEndpoint: string;
} {
  let base = rawBaseUrl.trim().replace(/\/+$/, "");
  if (!base) {
    base =
      protocol === "anthropic"
        ? "https://api.anthropic.com/v1"
        : "https://api.openai.com/v1";
  }

  // Strip full endpoint suffixes if pasted directly
  base = base
    .replace(/\/chat\/completions$/i, "")
    .replace(/\/messages$/i, "")
    .replace(/\/responses$/i, "")
    .replace(/\/models$/i, "")
    .replace(/\/+$/, "");

  if (!VERSION_SUFFIX_REGEX.test(base)) {
    base = `${base}/v1`;
  }

  return {
    normalizedBase: base,
    chatEndpoint:
      protocol === "anthropic" ? `${base}/messages` : `${base}/chat/completions`,
    modelsEndpoint: `${base}/models`,
  };
}

export function normalizeBaseUrl(rawUrl: string, protocol: ProviderProtocol): string {
  return buildApiEndpoints(rawUrl, protocol).normalizedBase;
}

function defaultModelFor(protocol: ProviderProtocol, baseUrl: string): string {
  const low = baseUrl.toLowerCase();
  if (protocol === "anthropic") return "claude-sonnet-4-20250514";
  if (low.includes("deepseek")) return "deepseek-chat";
  if (low.includes("bigmodel")) return "glm-4-air";
  if (low.includes("dashscope")) return "qwen-plus";
  if (low.includes("moonshot")) return "kimi-k2-turbo-preview";
  if (low.includes("siliconflow")) return "Qwen/Qwen2.5-72B-Instruct";
  if (low.includes("openrouter")) return "google/gemini-2.5-flash";
  if (low.includes("groq")) return "llama-3.3-70b-versatile";
  if (low.includes("generativelanguage")) return "gemini-2.5-flash";
  return "gpt-4o-mini";
}

function deriveNameFromUrl(url: string, fallback = "自定义中转"): string {
  try {
    const host = new URL(url).hostname.replace(/^api\./i, "").replace(/^www\./i, "");
    const seg = host.split(".")[0];
    if (!seg) return fallback;
    return seg.charAt(0).toUpperCase() + seg.slice(1);
  } catch {
    return fallback;
  }
}

function stripQuotes(val: string): string {
  const t = val.trim();
  if (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  ) {
    return t.slice(1, -1);
  }
  return t;
}

function tryDecodeBase64Json(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // try base64
  }
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    const decoded = atob(normalized + pad);
    const parsed = JSON.parse(decoded);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // not base64 json
  }
  return null;
}

function extractFromObject(
  obj: Record<string, unknown>,
  source: NonNullable<SavedProviderProfile["source"]>,
  fallbackName = "导入配置"
): ImportedProviderCandidate | null {
  const pickStr = (keys: string[]): string => {
    for (const k of keys) {
      const v = obj[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  };

  // Support native CC Switch provider objects: { name, settingsConfig: { env, auth, config } }
  const settingsConfig =
    obj.settingsConfig &&
    typeof obj.settingsConfig === "object" &&
    !Array.isArray(obj.settingsConfig)
      ? (obj.settingsConfig as Record<string, unknown>)
      : null;

  if (settingsConfig) {
    const scName = pickStr(["name", "providerName"]) || fallbackName;
    const scEnv =
      settingsConfig.env &&
      typeof settingsConfig.env === "object" &&
      !Array.isArray(settingsConfig.env)
        ? (settingsConfig.env as Record<string, unknown>)
        : null;
    if (scEnv) {
      const fromEnv = extractFromObject(
        { name: scName, env: scEnv },
        "ccswitch",
        scName
      );
      if (fromEnv) return fromEnv;
    }

    const scAuth =
      settingsConfig.auth &&
      typeof settingsConfig.auth === "object" &&
      !Array.isArray(settingsConfig.auth)
        ? (settingsConfig.auth as Record<string, unknown>)
        : null;
    const scConfigToml =
      typeof settingsConfig.config === "string" ? settingsConfig.config : "";
    if (scAuth || scConfigToml) {
      const tomlParsed = scConfigToml ? parseTomlConfig(scConfigToml).candidates[0] : undefined;
      const authKey =
        (scAuth &&
          typeof scAuth.OPENAI_API_KEY === "string" &&
          cleanApiKey(scAuth.OPENAI_API_KEY)) ||
        (scAuth &&
          typeof scAuth.ANTHROPIC_AUTH_TOKEN === "string" &&
          cleanApiKey(scAuth.ANTHROPIC_AUTH_TOKEN)) ||
        "";
      const rawUrl = tomlParsed?.baseUrl || "https://api.openai.com/v1";
      const apiKey = authKey || tomlParsed?.apiKey || "";
      if (apiKey || tomlParsed?.baseUrl) {
        const protocol = inferProtocol(rawUrl, apiKey, pickStr(["app", "category"]) || "openai");
        const baseUrl = normalizeBaseUrl(rawUrl, protocol);
        return {
          name: scName !== "导入配置" ? scName : tomlParsed?.name || deriveNameFromUrl(baseUrl, "CC Switch Codex"),
          protocol,
          baseUrl,
          apiKey,
          model: tomlParsed?.model || defaultModelFor(protocol, baseUrl),
          source: "ccswitch",
        };
      }
    }
  }

  // Support nested Claude settings.json { env: { ANTHROPIC_* } }
  const envObj =
    obj.env && typeof obj.env === "object" && !Array.isArray(obj.env)
      ? (obj.env as Record<string, unknown>)
      : null;

  if (envObj) {
    const anthUrl =
      (typeof envObj.ANTHROPIC_BASE_URL === "string" && envObj.ANTHROPIC_BASE_URL.trim()) || "";
    const anthKey = cleanApiKey(
      (typeof envObj.ANTHROPIC_AUTH_TOKEN === "string" && envObj.ANTHROPIC_AUTH_TOKEN) ||
        (typeof envObj.ANTHROPIC_API_KEY === "string" && envObj.ANTHROPIC_API_KEY) ||
        ""
    );
    const anthModel =
      (typeof envObj.ANTHROPIC_MODEL === "string" && envObj.ANTHROPIC_MODEL.trim()) ||
      (typeof envObj.ANTHROPIC_DEFAULT_SONNET_MODEL === "string" &&
        envObj.ANTHROPIC_DEFAULT_SONNET_MODEL.trim()) ||
      (typeof envObj.ANTHROPIC_DEFAULT_HAIKU_MODEL === "string" &&
        envObj.ANTHROPIC_DEFAULT_HAIKU_MODEL.trim()) ||
      (typeof envObj.ANTHROPIC_DEFAULT_OPUS_MODEL === "string" &&
        envObj.ANTHROPIC_DEFAULT_OPUS_MODEL.trim()) ||
      (typeof envObj.ANTHROPIC_SMALL_FAST_MODEL === "string" &&
        envObj.ANTHROPIC_SMALL_FAST_MODEL.trim()) ||
      "";
    if (anthUrl || anthKey) {
      const protocol: ProviderProtocol = "anthropic";
      const baseUrl = normalizeBaseUrl(anthUrl || "https://api.anthropic.com/v1", protocol);
      return {
        name: pickStr(["name", "providerName"]) || deriveNameFromUrl(baseUrl, "Claude 导入"),
        protocol,
        baseUrl,
        apiKey: anthKey,
        model: anthModel || defaultModelFor(protocol, baseUrl),
        source,
      };
    }

    const oaiUrl =
      (typeof envObj.OPENAI_BASE_URL === "string" && envObj.OPENAI_BASE_URL.trim()) || "";
    const oaiKey = cleanApiKey(
      (typeof envObj.OPENAI_API_KEY === "string" && envObj.OPENAI_API_KEY) || ""
    );
    const oaiModel =
      (typeof envObj.OPENAI_MODEL === "string" && envObj.OPENAI_MODEL.trim()) || "";
    if (oaiUrl || oaiKey) {
      const protocol: ProviderProtocol = "openai";
      const baseUrl = normalizeBaseUrl(oaiUrl || "https://api.openai.com/v1", protocol);
      return {
        name: pickStr(["name", "providerName"]) || deriveNameFromUrl(baseUrl, "OpenAI 导入"),
        protocol,
        baseUrl,
        apiKey: oaiKey,
        model: oaiModel || defaultModelFor(protocol, baseUrl),
        source,
      };
    }

    const gemUrl =
      (typeof envObj.GOOGLE_GEMINI_BASE_URL === "string" && envObj.GOOGLE_GEMINI_BASE_URL.trim()) ||
      (typeof envObj.GEMINI_BASE_URL === "string" && envObj.GEMINI_BASE_URL.trim()) ||
      "";
    const gemKey = cleanApiKey(
      (typeof envObj.GEMINI_API_KEY === "string" && envObj.GEMINI_API_KEY) ||
        (typeof envObj.GOOGLE_API_KEY === "string" && envObj.GOOGLE_API_KEY) ||
        ""
    );
    const gemModel =
      (typeof envObj.GEMINI_MODEL === "string" && envObj.GEMINI_MODEL.trim()) || "";
    if (gemUrl || gemKey) {
      const protocol: ProviderProtocol = "openai";
      const baseUrl = normalizeBaseUrl(
        gemUrl || "https://generativelanguage.googleapis.com/v1beta/openai",
        protocol
      );
      return {
        name: pickStr(["name", "providerName"]) || deriveNameFromUrl(baseUrl, "Gemini 导入"),
        protocol,
        baseUrl,
        apiKey: gemKey,
        model: gemModel || defaultModelFor(protocol, baseUrl),
        source,
      };
    }
  }

  // Codex auth.json { OPENAI_API_KEY: "sk-..." }
  if (typeof obj.OPENAI_API_KEY === "string" && obj.OPENAI_API_KEY.trim()) {
    const baseUrl = normalizeBaseUrl(
      pickStr(["OPENAI_BASE_URL", "baseUrl", "base_url"]) || "https://api.openai.com/v1",
      "openai"
    );
    return {
      name: pickStr(["name"]) || deriveNameFromUrl(baseUrl, "Codex 导入"),
      protocol: "openai",
      baseUrl,
      apiKey: obj.OPENAI_API_KEY.trim(),
      model: pickStr(["model", "OPENAI_MODEL"]) || defaultModelFor("openai", baseUrl),
      source,
    };
  }

  const rawUrl = pickStr([
    "baseUrl",
    "base_url",
    "endpoint",
    "apiBase",
    "api_base",
    "apiUrl",
    "api_url",
    "url",
    "host",
  ]);
  const apiKey = cleanApiKey(
    pickStr([
      "apiKey",
      "api_key",
      "token",
      "bearerToken",
      "bearer_token",
      "authToken",
      "auth_token",
      "key",
    ])
  );
  const model = pickStr(["model", "defaultModel", "default_model", "modelId", "model_id"]);
  const hint = pickStr(["protocol", "apiFormat", "api_format", "format", "app", "type"]);
  const name = pickStr(["name", "providerName", "provider_name", "label", "title"]);

  if (!rawUrl && !apiKey) return null;

  const protocol = inferProtocol(rawUrl, apiKey, hint);
  const baseUrl = normalizeBaseUrl(rawUrl, protocol);
  return {
    name: name || deriveNameFromUrl(baseUrl, fallbackName),
    protocol,
    baseUrl,
    apiKey,
    model: model || defaultModelFor(protocol, baseUrl),
    source,
  };
}

function parseCcSwitchDeepLinks(input: string): ParsedImportResult {
  const candidates: ImportedProviderCandidate[] = [];
  const warnings: string[] = [];
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.toLowerCase().startsWith("ccswitch://"));

  for (const link of lines) {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      warnings.push(`无法解析链接：${link.slice(0, 60)}`);
      continue;
    }

    const params = url.searchParams;
    const resource = (params.get("resource") || "provider").toLowerCase();
    if (resource !== "provider") {
      warnings.push(
        `已跳过非模型接口资源 "${resource}"（MoonrisePDF 仅导入 provider API 配置）`
      );
      continue;
    }

    const app = params.get("app") || "";
    const name = params.get("name") || "";
    const rawEndpoint =
      params.get("endpoint") || params.get("baseUrl") || params.get("url") || "";
    const apiKey = cleanApiKey(
      params.get("apiKey") ||
        params.get("token") ||
        params.get("bearerToken") ||
        params.get("key") ||
        ""
    );
    const model =
      params.get("model") ||
      params.get("sonnetModel") ||
      params.get("haikuModel") ||
      params.get("opusModel") ||
      "";
    const apiFormat = params.get("apiFormat") || params.get("protocol") || "";

    // Optional embedded JSON/base64 config payload
    const configRaw = params.get("config");
    const embedded = configRaw ? tryDecodeBase64Json(configRaw) : null;
    const embeddedCand = embedded
      ? extractFromObject(embedded, "ccswitch", name || app || "CC Switch 导入")
      : null;

    const finalKey = apiKey || embeddedCand?.apiKey || "";
    const finalRawUrl = rawEndpoint || embeddedCand?.baseUrl || "";
    const protocol = inferProtocol(
      finalRawUrl,
      finalKey,
      apiFormat || embeddedCand?.protocol || app
    );
    const baseUrl = normalizeBaseUrl(finalRawUrl, protocol);
    const finalModel = model || embeddedCand?.model || defaultModelFor(protocol, baseUrl);
    const finalName =
      name || embeddedCand?.name || deriveNameFromUrl(baseUrl, `CC Switch (${app || "导入"})`);

    candidates.push({
      name: finalName,
      protocol,
      baseUrl,
      apiKey: finalKey,
      model: finalModel,
      source: "ccswitch",
    });
  }

  return { format: "ccswitch", candidates, warnings };
}

function parseCurlCommand(input: string): ParsedImportResult {
  const normalized = input.replace(/\\\r?\n/g, " ");
  const urlMatch =
    normalized.match(/https?:\/\/[^\s"'\\]+/i) ||
    normalized.match(/--url\s+["']?([^"'\s]+)["']?/i);
  const rawUrl = urlMatch ? (urlMatch[1] || urlMatch[0]) : "";

  const bearerMatch = normalized.match(
    /authorization\s*:\s*bearer\s+([^\s"'\\]+)/i
  );
  const xApiKeyMatch = normalized.match(/x-api-key\s*:\s*([^\s"'\\]+)/i);
  const apiKey = (bearerMatch?.[1] || xApiKeyMatch?.[1] || "").trim();

  const modelMatch = normalized.match(/"model"\s*:\s*"([^"]+)"/);
  const model = modelMatch ? modelMatch[1].trim() : "";

  const hint = xApiKeyMatch ? "anthropic" : bearerMatch ? "openai" : "";
  const protocol = inferProtocol(rawUrl, apiKey, hint);
  const baseUrl = normalizeBaseUrl(rawUrl, protocol);

  if (!rawUrl && !apiKey) {
    return {
      format: "curl",
      candidates: [],
      warnings: ["未在 curl 命令中识别到接口地址或 API Key"],
    };
  }

  return {
    format: "curl",
    candidates: [
      {
        name: deriveNameFromUrl(baseUrl, "cURL 导入"),
        protocol,
        baseUrl,
        apiKey,
        model: model || defaultModelFor(protocol, baseUrl),
        source: "curl",
      },
    ],
    warnings: [],
  };
}

function parseTomlConfig(input: string): ParsedImportResult {
  const lines = input.split(/\r?\n/);
  let currentSection = "";
  let topModel = "";
  const sections = new Map<string, Record<string, string>>();
  sections.set("", {});

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      if (!sections.has(currentSection)) sections.set(currentSection, {});
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_.-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1].trim();
    const rawVal = kvMatch[2].replace(/\s+#.*$/, "").trim();
    const val = stripQuotes(rawVal);

    if (currentSection === "" && key === "model") {
      topModel = val;
    }
    sections.get(currentSection)![key] = val;
  }

  const candidates: ImportedProviderCandidate[] = [];
  for (const [secName, kv] of sections.entries()) {
    const rawUrl = kv.base_url || kv.endpoint || kv.api_base || "";
    const apiKey =
      kv.api_key || kv.experimental_bearer_token || kv.bearer_token || kv.token || "";
    const model = kv.model || topModel;
    if (!rawUrl && !apiKey) continue;

    const shortSec = secName.startsWith("model_providers.")
      ? secName.slice("model_providers.".length)
      : secName;
    const hint = kv.wire_api || kv.protocol || shortSec;
    const protocol = inferProtocol(rawUrl, apiKey, hint);
    const baseUrl = normalizeBaseUrl(rawUrl, protocol);

    candidates.push({
      name: kv.name || shortSec || deriveNameFromUrl(baseUrl, "TOML 导入"),
      protocol,
      baseUrl,
      apiKey,
      model: model || defaultModelFor(protocol, baseUrl),
      source: "toml",
    });
  }

  return {
    format: "toml",
    candidates,
    warnings: candidates.length === 0 ? ["未在 TOML 配置中找到 base_url 或 api_key"] : [],
  };
}

function parseEnvConfig(input: string): ParsedImportResult {
  const vars: Record<string, string> = {};
  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.replace(/^export\s+/, "");
    const m = stripped.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toUpperCase();
    let val = m[2].trim();
    if (val.startsWith('"') || val.startsWith("'")) {
      const q = val[0];
      const endQ = val.indexOf(q, 1);
      val = endQ !== -1 ? val.slice(1, endQ) : stripQuotes(val);
    } else {
      val = val.replace(/\s+#.*$/, "").trim();
    }
    vars[key] = val;
  }

  const candidates: ImportedProviderCandidate[] = [];

  const groups: Array<{
    name: string;
    protocol: ProviderProtocol;
    urlKeys: string[];
    keyKeys: string[];
    modelKeys: string[];
    defaultUrl: string;
  }> = [
    {
      name: "Claude (env)",
      protocol: "anthropic",
      urlKeys: ["ANTHROPIC_BASE_URL"],
      keyKeys: ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"],
      modelKeys: ["ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL"],
      defaultUrl: "https://api.anthropic.com/v1",
    },
    {
      name: "OpenAI (env)",
      protocol: "openai",
      urlKeys: ["OPENAI_BASE_URL", "OPENAI_API_BASE"],
      keyKeys: ["OPENAI_API_KEY"],
      modelKeys: ["OPENAI_MODEL"],
      defaultUrl: "https://api.openai.com/v1",
    },
    {
      name: "DeepSeek (env)",
      protocol: "openai",
      urlKeys: ["DEEPSEEK_BASE_URL"],
      keyKeys: ["DEEPSEEK_API_KEY"],
      modelKeys: ["DEEPSEEK_MODEL"],
      defaultUrl: "https://api.deepseek.com/v1",
    },
    {
      name: "Gemini (env)",
      protocol: "openai",
      urlKeys: ["GOOGLE_GEMINI_BASE_URL", "GEMINI_BASE_URL"],
      keyKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
      modelKeys: ["GEMINI_MODEL"],
      defaultUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    },
    {
      name: "OpenRouter (env)",
      protocol: "openai",
      urlKeys: ["OPENROUTER_BASE_URL"],
      keyKeys: ["OPENROUTER_API_KEY"],
      modelKeys: ["OPENROUTER_MODEL"],
      defaultUrl: "https://openrouter.ai/api/v1",
    },
  ];

  const firstOf = (keys: string[]) => {
    for (const k of keys) {
      if (vars[k]) return vars[k];
    }
    return "";
  };

  for (const g of groups) {
    const u = firstOf(g.urlKeys);
    const k = firstOf(g.keyKeys);
    const m = firstOf(g.modelKeys);
    if (!u && !k) continue;
    const baseUrl = normalizeBaseUrl(u || g.defaultUrl, g.protocol);
    candidates.push({
      name: u ? deriveNameFromUrl(baseUrl, g.name) : g.name,
      protocol: g.protocol,
      baseUrl,
      apiKey: k,
      model: m || defaultModelFor(g.protocol, baseUrl),
      source: "env",
    });
  }

  // Generic fallback: BASE_URL / API_KEY / MODEL
  if (candidates.length === 0) {
    const u = firstOf(["BASE_URL", "API_BASE", "API_BASE_URL", "ENDPOINT"]);
    const k = firstOf(["API_KEY", "AUTH_TOKEN", "TOKEN"]);
    const m = firstOf(["MODEL", "MODEL_ID", "DEFAULT_MODEL"]);
    if (u || k) {
      const protocol = inferProtocol(u, k);
      const baseUrl = normalizeBaseUrl(u, protocol);
      candidates.push({
        name: deriveNameFromUrl(baseUrl, "环境变量导入"),
        protocol,
        baseUrl,
        apiKey: k,
        model: m || defaultModelFor(protocol, baseUrl),
        source: "env",
      });
    }
  }

  return {
    format: "env",
    candidates,
    warnings: candidates.length === 0 ? ["未在环境变量文本中识别到已知的 API Key 或 Base URL"] : [],
  };
}

/**
 * Smart multi-format API provider parser inspired by CC Switch.
 * Supports: ccswitch://v1/import deep links, JSON (Moonrise/Claude settings.json/Codex auth.json),
 * TOML (Codex config.toml), .env / export snippets, and curl commands.
 */
export function parseProviderImportInput(rawInput: string): ParsedImportResult {
  const input = rawInput.trim();
  if (!input) {
    return { format: "unknown", candidates: [], warnings: [] };
  }

  // 1. CC Switch deep link(s)
  if (/ccswitch:\/\//i.test(input)) {
    return parseCcSwitchDeepLinks(input);
  }

  // 2. JSON format (single object, array, backup schema, Claude settings.json, Codex auth.json)
  if (input.startsWith("{") || input.startsWith("[")) {
    try {
      const parsed = JSON.parse(input);
      const warnings: string[] = [];
      const candidates: ImportedProviderCandidate[] = [];

      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            const c = extractFromObject(item as Record<string, unknown>, "json");
            if (c) candidates.push(c);
          }
        }
      } else if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.providers)) {
          for (const item of obj.providers) {
            if (item && typeof item === "object") {
              const c = extractFromObject(item as Record<string, unknown>, "json");
              if (c) candidates.push(c);
            }
          }
        } else {
          // Support CC Switch multi-app export map: { claude: { providers: { id: {...} } }, codex: { providers: {...} } }
          let foundNestedMap = false;
          for (const appKey of ["claude", "codex", "gemini", "opencode"]) {
            const appNode = obj[appKey];
            if (
              appNode &&
              typeof appNode === "object" &&
              !Array.isArray(appNode) &&
              (appNode as Record<string, unknown>).providers &&
              typeof (appNode as Record<string, unknown>).providers === "object"
            ) {
              const provMap = (appNode as Record<string, unknown>).providers as Record<string, unknown>;
              for (const val of Object.values(provMap)) {
                if (val && typeof val === "object" && !Array.isArray(val)) {
                  const c = extractFromObject(
                    { app: appKey, ...(val as Record<string, unknown>) },
                    "ccswitch"
                  );
                  if (c) {
                    candidates.push(c);
                    foundNestedMap = true;
                  }
                }
              }
            }
          }
          if (!foundNestedMap) {
            const single = extractFromObject(obj, "json");
            if (single) candidates.push(single);
          }
        }
      }

      if (candidates.length === 0) {
        warnings.push("JSON 解析成功，但未发现有效的 baseUrl / apiKey 字段");
      }
      return { format: "json", candidates, warnings };
    } catch (err) {
      return {
        format: "json",
        candidates: [],
        warnings: [`JSON 格式错误：${err instanceof Error ? err.message : String(err)}`],
      };
    }
  }

  // 3. curl command
  if (/^\s*curl\b/i.test(input)) {
    return parseCurlCommand(input);
  }

  // 4. TOML (Codex config.toml)
  if (/^\[model_providers\./m.test(input) || /\bbase_url\s*=/.test(input)) {
    return parseTomlConfig(input);
  }

  // 5. .env / shell export
  if (/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=/m.test(input)) {
    return parseEnvConfig(input);
  }

  return {
    format: "unknown",
    candidates: [],
    warnings: [
      "未识别的配置格式，支持粘贴 ccswitch:// 链接、JSON (settings.json)、TOML (config.toml)、.env 或 curl 命令",
    ],
  };
}

/**
 * Exports configured built-in presets + all custom providers into a clean JSON backup
 * that round-trips cleanly through `parseProviderImportInput`.
 */
export function buildProviderExportJson(
  config: LLMConfig,
  includeKeys: boolean
): string {
  const exported: Array<{
    name: string;
    protocol: ProviderProtocol;
    baseUrl: string;
    apiKey: string;
    model: string;
    source: string;
  }> = [];

  for (const p of config.customProviders || []) {
    exported.push({
      name: p.name,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      apiKey: includeKeys ? p.apiKey : "",
      model: p.model,
      source: p.source || "manual",
    });
  }

  // Also include built-in presets that have a saved key or are currently active
  for (const preset of PROVIDER_PRESETS) {
    if (preset.id === "custom") continue;
    const savedKey =
      config.providerId === preset.id
        ? config.apiKey
        : config.providerKeys[preset.id] || "";
    const isActive = config.providerId === preset.id;
    if (!savedKey.trim() && !isActive) continue;
    exported.push({
      name: preset.name,
      protocol: preset.protocol,
      baseUrl: isActive ? config.baseUrl : preset.baseUrl,
      apiKey: includeKeys ? savedKey : "",
      model:
        (isActive ? config.model : config.providerModels[preset.id]) ||
        preset.defaultModel,
      source: "json",
    });
  }

  return JSON.stringify(
    {
      schema: "moonrise-providers-v1",
      exportedAt: new Date().toISOString(),
      includesKeys: includeKeys,
      providers: exported,
    },
    null,
    2
  );
}
