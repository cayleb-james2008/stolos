import type { PromptImage } from "./types.ts";

export const MAX_PROMPT_IMAGES = 4;
export const MAX_PROMPT_IMAGE_BYTES = 4 * 1024 * 1024;
const PROMPT_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/** Validate and normalise prompt image attachments (base64 data, allowed mime types, bounded size). */
export function normalizePromptImages(raw: unknown): PromptImage[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("images must be an array");
  if (raw.length > MAX_PROMPT_IMAGES) throw new Error("At most " + MAX_PROMPT_IMAGES + " images per prompt");
  const out: PromptImage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Each image must be an object");
    const rec = item as Record<string, unknown>;
    const mimeType = String(rec.mimeType ?? rec.mime ?? "").toLowerCase();
    if (!PROMPT_IMAGE_TYPES.has(mimeType)) throw new Error("Unsupported image type: " + (mimeType || "unknown"));
    const data = String(rec.data ?? "").replace(/\s+/g, "");
    if (!data) throw new Error("Image is missing data");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0) throw new Error("Image data must be base64");
    const bytes = Buffer.byteLength(data, "base64");
    if (bytes <= 0) throw new Error("Image data is empty");
    if (bytes > MAX_PROMPT_IMAGE_BYTES) throw new Error("Image is larger than " + Math.round(MAX_PROMPT_IMAGE_BYTES / (1024 * 1024)) + " MB");
    if (bytes > 0) {
      const image: PromptImage = { mimeType, data };
      if (typeof rec.name === "string" && rec.name.trim()) image.name = rec.name.trim().slice(0, 120);
      out.push(image);
    }
  }
  return out;
}
