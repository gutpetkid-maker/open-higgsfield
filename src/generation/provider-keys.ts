"use server";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";

const SESSION_COOKIE = "ohf_key_session";
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 180,
};

export const PROVIDERS = [
  { id: "gemini", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com" },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", label: "Anthropic Claude", baseUrl: "https://api.anthropic.com" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com" },
  { id: "together", label: "Together AI", baseUrl: "https://api.together.xyz/v1" },
  { id: "custom", label: "Custom provider", baseUrl: "" },
] as const;

type ProviderId = (typeof PROVIDERS)[number]["id"];
type SavedKey = {
  id: string;
  provider: ProviderId;
  label: string;
  apiKey: string;
  baseUrl: string;
  modelId: string;
  createdAt: number;
};

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Add UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in Vercel Environment Variables.");
  return { url, token };
}

async function redis(command: string, ...args: string[]): Promise<unknown> {
  const { url, token } = redisConfig();
  const response = await fetch(`${url}/${[command, ...args].map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  const payload = (await response.json()) as { result?: unknown; error?: string };
  if (!response.ok || payload.error) throw new Error(payload.error || "Secure key storage request failed.");
  return payload.result;
}

async function session() {
  const jar = await cookies();
  let value = jar.get(SESSION_COOKIE)?.value;
  if (!value || !/^[a-f0-9]{64}$/.test(value)) {
    value = randomBytes(32).toString("hex");
    jar.set(SESSION_COOKIE, value, COOKIE_OPTIONS);
  }
  return value;
}

function storageKey(sessionId: string) {
  return `ohf:provider-keys:${createHash("sha256").update(sessionId).digest("hex")}`;
}

function encrypt(value: SavedKey[], sessionId: string) {
  const key = createHash("sha256").update(sessionId).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function decrypt(value: string, sessionId: string): SavedKey[] {
  try {
    const packed = Buffer.from(value, "base64url");
    const iv = packed.subarray(0, 12);
    const tag = packed.subarray(12, 28);
    const body = packed.subarray(28);
    const key = createHash("sha256").update(sessionId).digest();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const parsed = JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8")) as unknown;
    return Array.isArray(parsed) ? parsed as SavedKey[] : [];
  } catch {
    throw new Error("Could not decrypt saved provider keys. Your browser session may have changed.");
  }
}

async function readKeys(sessionId: string): Promise<SavedKey[]> {
  const value = await redis("get", storageKey(sessionId));
  return typeof value === "string" ? decrypt(value, sessionId) : [];
}

async function writeKeys(sessionId: string, keys: SavedKey[]) {
  await redis("set", storageKey(sessionId), encrypt(keys, sessionId));
}

export async function listProviderKeys() {
  const keys = await readKeys(await session());
  return keys.map(({ apiKey, ...key }) => ({
    ...key,
    maskedKey: apiKey.length > 8 ? `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}` : "••••••••",
  }));
}

export async function saveProviderKey(input: unknown) {
  if (!input || typeof input !== "object") throw new Error("Enter provider key details.");
  const data = input as Record<string, unknown>;
  const provider = data.provider;
  if (!PROVIDERS.some((item) => item.id === provider)) throw new Error("Choose a supported provider.");
  const apiKey = typeof data.apiKey === "string" ? data.apiKey.trim() : "";
  if (!apiKey) throw new Error("Enter an API key.");
  const label = typeof data.label === "string" && data.label.trim() ? data.label.trim().slice(0, 48) : "My key";
  const baseUrl = typeof data.baseUrl === "string" ? data.baseUrl.trim().replace(/\/$/, "") : "";
  const modelId = typeof data.modelId === "string" ? data.modelId.trim().slice(0, 120) : "";
  if (provider === "custom" && (!baseUrl || !/^https:\/\//i.test(baseUrl))) throw new Error("Custom provider needs an HTTPS Base URL.");
  const sessionId = await session();
  const keys = await readKeys(sessionId);
  const id = randomBytes(12).toString("hex");
  keys.unshift({ id, provider: provider as ProviderId, label, apiKey, baseUrl, modelId, createdAt: Date.now() });
  await writeKeys(sessionId, keys.slice(0, 30));
  return { id };
}

export async function deleteProviderKey(id: string) {
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) throw new Error("Invalid key selection.");
  const sessionId = await session();
  const keys = await readKeys(sessionId);
  await writeKeys(sessionId, keys.filter((key) => key.id !== id));
}

export async function testProviderKey(id: string) {
  const sessionId = await session();
  const key = (await readKeys(sessionId)).find((item) => item.id === id);
  if (!key) throw new Error("Key not found.");
  if (key.provider === "gemini") {
    const response = await fetch(`${key.baseUrl || "https://generativelanguage.googleapis.com"}/v1beta/models?key=${encodeURIComponent(key.apiKey)}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}. Check the key and provider quota.`);
    return { ok: true, message: "Gemini API key accepted." };
  }
  if (key.provider === "openai" || key.provider === "groq" || key.provider === "openrouter" || key.provider === "deepseek" || key.provider === "together") {
    const defaults: Record<string, string> = {
      openai: "https://api.openai.com/v1",
      groq: "https://api.groq.com/openai/v1",
      openrouter: "https://openrouter.ai/api/v1",
      deepseek: "https://api.deepseek.com",
      together: "https://api.together.xyz/v1",
    };
    const response = await fetch(`${key.baseUrl || defaults[key.provider]}/models`, {
      headers: { Authorization: `Bearer ${key.apiKey}` },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}. Check the key and provider quota.`);
    return { ok: true, message: "Provider API key accepted." };
  }
  if (key.provider === "anthropic") {
    const response = await fetch("https://api.anthropic.com/v1/models", {
      headers: { "x-api-key": key.apiKey, "anthropic-version": "2023-06-01" },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}. Check the key and provider quota.`);
    return { ok: true, message: "Anthropic API key accepted." };
  }
  throw new Error("Custom provider testing needs a provider-specific test endpoint.");
}
