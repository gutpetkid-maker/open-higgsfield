import { getDefaultProviderKey } from "./provider-keys";
import { getModel } from "./catalog";
import type { GenerationPlane } from "./catalog/types";
import type { GenerationStatus, QueuedGeneration } from "./platform";

const PREFIX = "pollinations:";

function dimensions(plane: GenerationPlane) {
  const ratio = String(plane.settings.aspectRatio ?? "16:9");
  const [w, h] = ratio.split(":").map(Number);
  const width = Number.isFinite(w) && w > 0 ? w : 16;
  const height = Number.isFinite(h) && h > 0 ? h : 9;
  const max = 1024;
  return width >= height
    ? { width: max, height: Math.max(256, Math.round(max * height / width)) }
    : { width: Math.max(256, Math.round(max * width / height)), height: max };
}

async function pollinationsRequest(path: string, apiKey: string, init?: RequestInit) {
  const response = await fetch(`https://gen.pollinations.ai${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) as Record<string, unknown> : {}; }
  catch { data = { raw: text.slice(0, 500) }; }
  if (!response.ok) {
    const message = typeof data.error === "string" ? data.error : typeof data.message === "string" ? data.message : `Pollinations returned HTTP ${response.status}`;
    throw new Error(message);
  }
  return { response, data };
}

export async function submitWithDefaultProvider(plane: GenerationPlane): Promise<QueuedGeneration | null> {
  let key: Awaited<ReturnType<typeof getDefaultProviderKey>>;
  try { key = await getDefaultProviderKey(); }
  catch (error) {
    if (error instanceof Error && error.message.includes("UPSTASH_REDIS_REST_URL")) return null;
    throw error;
  }
  if (!key) return null;
  if (key.provider !== "pollinations") {
    throw new Error(`The selected default provider (${key.provider}) does not have a generation adapter connected yet. Choose Pollinations as the default provider or use the original platform key.`);
  }
  if (!key.modelId) {
    throw new Error("Add Pollinations model IDs in Providers using image=YOUR_IMAGE_MODEL;video=YOUR_VIDEO_MODEL. Copy exact IDs from the Pollinations live model catalog.");
  }
  const prompt = plane.prompt.text.trim();
  const surface = getModel(plane.model).surface;
  const modelConfig = Object.fromEntries(key.modelId.split(";").map((part) => part.split("=", 2).map((value) => value.trim())));
  const selectedModel = modelConfig[surface] || key.modelId;
  if (!selectedModel || selectedModel.includes("=") || selectedModel.includes(";")) throw new Error("Invalid Pollinations model ID. Use image=...;video=... format.");
  const params = new URLSearchParams({ model: selectedModel });
  if (surface === "video") {
    const duration = Number(plane.settings.duration ?? 5);
    params.set("duration", String(Number.isFinite(duration) ? Math.min(15, Math.max(1, duration)) : 5));
  } else {
    const size = dimensions(plane);
    params.set("width", String(size.width));
    params.set("height", String(size.height));
  }
  const path = `/${surface}/${encodeURIComponent(prompt)}?${params.toString()}`;
  const { data } = await pollinationsRequest(path, key.apiKey, {
    method: "GET",
    headers: { Prefer: "respond-async" },
  });
  const jobId = typeof data.id === "string" ? data.id : "";
  if (!jobId) {
    throw new Error("Pollinations did not return an async job ID. Try again or check the provider's current API response.");
  }
  const requestId = `${PREFIX}${surface}:${jobId}`;
  return { status: "queued", requestId, statusUrl: "", cancelUrl: "" };
}

export async function getProviderGenerationStatus(requestId: string): Promise<GenerationStatus | null> {
  if (!requestId.startsWith(PREFIX)) return null;
  const key = await getDefaultProviderKey();
  if (!key || key.provider !== "pollinations") throw new Error("The Pollinations key used for this generation is no longer selected.");
  const [, surface, jobId] = requestId.split(":");
  if (!jobId || (surface !== "image" && surface !== "video")) throw new Error("Invalid Pollinations job ID.");
  const { data } = await pollinationsRequest(`/v1/jobs/${encodeURIComponent(jobId)}`, key.apiKey);
  const status = typeof data.status === "string" ? data.status.toLowerCase() : "processing";
  if (status === "failed" || status === "error") {
    return { status: "failed", requestId, error: typeof data.error === "string" ? data.error : "Pollinations generation failed." };
  }
  if (status !== "succeeded" && status !== "completed") {
    return { status: "processing", requestId };
  }
  let url = typeof data.result_url === "string" ? data.result_url : "";
  if (!url && typeof data.url === "string") url = data.url;
  if (!url) {
    const result = await pollinationsRequest(`/v1/jobs/${encodeURIComponent(jobId)}/result`, key.apiKey);
    url = typeof result.data.url === "string" ? result.data.url : "";
  }
  if (!url || !/^https:\/\//i.test(url)) {
    return { status: "failed", requestId, error: "Pollinations completed but did not return a public media URL." };
  }
  return surface === "image"
    ? { status: "completed", requestId, images: [{ url }] }
    : { status: "completed", requestId, video: { url } };
}
