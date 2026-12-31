import type { ProviderProtocol } from "../types";

export interface ProviderPreset {
  id: string;
  name: string;
  category: "domestic" | "global" | "local";
  protocol: ProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  requiresKey: boolean;
  keyPlaceholder: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  // 国内主流厂商
  {
    id: "deepseek",
    name: "DeepSeek",
    category: "domestic",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    requiresKey: true,
    keyPlaceholder: "sk-...",
  },
  {
    id: "zhipu",
    name: "智谱 AI (GLM)",
    category: "domestic",
    protocol: "openai",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-air",
    models: ["glm-4-plus", "glm-4-air", "glm-4-flash", "glm-4-long"],
    requiresKey: true,
    keyPlaceholder: "智谱 API Key",
  },
  {
    id: "qwen",
    name: "通义千问 (阿里云百炼)",
    category: "domestic",
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-max", "qwen-turbo", "qwen2.5-72b-instruct"],
    requiresKey: true,
    keyPlaceholder: "sk-...",
  },
  {
    id: "moonshot",
    name: "月之暗面 (Kimi)",
    category: "domestic",
    protocol: "openai",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "kimi-k2-turbo-preview",
    models: [
      "kimi-k2.5",
      "kimi-k2-turbo-preview",
      "kimi-k2-thinking",
      "moonshot-v1-auto",
      "moonshot-v1-32k",
      "moonshot-v1-128k",
    ],
    requiresKey: true,
    keyPlaceholder: "sk-...",
  },
  {
    id: "volcengine",
    name: "火山方舟 (豆包)",
    category: "domestic",
    protocol: "openai",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-pro-32k-250115",
    models: ["doubao-1-5-pro-32k-250115", "doubao-1-5-lite-32k-250115", "deepseek-v3-250324"],
    requiresKey: true,
    keyPlaceholder: "火山方舟 API Key（模型可填推理接入点 ID）",
  },
  {
    id: "siliconflow",
    name: "硅基流动 (SiliconFlow)",
    category: "domestic",
    protocol: "openai",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "Qwen/Qwen2.5-72B-Instruct",
    models: [
      "Qwen/Qwen2.5-72B-Instruct",
      "deepseek-ai/DeepSeek-V3",
      "deepseek-ai/DeepSeek-R1",
      "THUDM/glm-4-9b-chat",
    ],
    requiresKey: true,
    keyPlaceholder: "sk-...",
  },

  // 海外官方与聚合
  {
    id: "openai",
    name: "OpenAI",
    category: "global",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
    requiresKey: true,
    keyPlaceholder: "sk-...",
  },
  {
    id: "anthropic",
    name: "Anthropic Claude (原生)",
    category: "global",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-3-5-haiku-latest",
    models: [
      "claude-3-5-haiku-latest",
      "claude-3-7-sonnet-latest",
      "claude-sonnet-4-20250514",
    ],
    requiresKey: true,
    keyPlaceholder: "sk-ant-...",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    category: "global",
    protocol: "openai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    requiresKey: true,
    keyPlaceholder: "AIza...",
  },
  {
    id: "openrouter",
    name: "OpenRouter (多模型聚合)",
    category: "global",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    models: [
      "google/gemini-2.5-flash",
      "anthropic/claude-3.7-sonnet",
      "deepseek/deepseek-chat-v3-0324",
      "openai/gpt-4o-mini",
    ],
    requiresKey: true,
    keyPlaceholder: "sk-or-v1-...",
  },
  {
    id: "groq",
    name: "Groq (超高速推理)",
    category: "global",
    protocol: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.3-70b-versatile", "qwen-qwq-32b", "gemma2-9b-it"],
    requiresKey: true,
    keyPlaceholder: "gsk_...",
  },

  // 本地与自定义
  {
    id: "ollama",
    name: "本地 Ollama",
    category: "local",
    protocol: "openai",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5:7b",
    models: ["qwen2.5:7b", "qwen2.5:14b", "deepseek-r1:8b", "llama3.1:8b"],
    requiresKey: false,
    keyPlaceholder: "本地模型无需 API Key（可留空）",
  },
  {
    id: "lmstudio",
    name: "本地 LM Studio",
    category: "local",
    protocol: "openai",
    baseUrl: "http://localhost:1234/v1",
    defaultModel: "local-model",
    models: ["local-model"],
    requiresKey: false,
    keyPlaceholder: "本地模型无需 API Key（可留空）",
  },
  {
    id: "custom",
    name: "自定义 OpenAI 兼容中转",
    category: "local",
    protocol: "openai",
    baseUrl: "https://your-relay-domain.com/v1",
    defaultModel: "gpt-4o-mini",
    models: [],
    requiresKey: true,
    keyPlaceholder: "输入中转站 API Key",
  },
];

export function getProviderPreset(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((p) => p.id === id);
}
