// AI services offered in the settings (the assistant's, and the paper radar's own).
export const AI_PRESETS: { id: string; label: string; provider: "openai" | "anthropic"; baseUrl: string; model: string }[] = [
  { id: "openai", label: "OpenAI", provider: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-5-mini" },
  { id: "anthropic", label: "Claude (Anthropic)", provider: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-5-5" },
  { id: "gemini", label: "Google Gemini", provider: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "" },
  { id: "deepseek", label: "DeepSeek", provider: "openai", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "qwen", label: "通义千问 Qwen (DashScope)", provider: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "" },
  { id: "kimi", label: "Kimi (Moonshot)", provider: "openai", baseUrl: "https://api.moonshot.cn/v1", model: "" },
  { id: "openrouter", label: "OpenRouter", provider: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "" },
];
