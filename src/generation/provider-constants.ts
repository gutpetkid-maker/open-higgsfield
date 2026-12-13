export const PROVIDERS = [
  { id: "gemini", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com" },
  { id: "agnes", label: "Agnes AI", baseUrl: "https://apihub.agnes-ai.com/v1" },
  { id: "zhipu", label: "Zhipu AI / BigModel", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
  { id: "pollinations", label: "Pollinations", baseUrl: "https://gen.pollinations.ai/v1" },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", label: "Anthropic Claude", baseUrl: "https://api.anthropic.com" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com" },
  { id: "together", label: "Together AI", baseUrl: "https://api.together.xyz/v1" },
  { id: "custom", label: "Custom provider", baseUrl: "" },
] as const;
