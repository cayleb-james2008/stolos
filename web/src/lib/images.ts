import type { PromptImage } from "./types.ts";

export const MAX_IMAGES = 4;
const MAX_BYTES = 4 * 1024 * 1024;
const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function readImage(file: File): Promise<PromptImage> {
  return new Promise((resolve, reject) => {
    if (!TYPES.has(file.type)) return reject(new Error(file.type.startsWith("image/") ? "Use a PNG, JPEG, WebP or GIF picture." : "Only pictures can be added here. To point at “" + file.name + "”, type @ and its name."));
    if (file.size > MAX_BYTES) return reject(new Error("Each picture must be 4 MB or smaller."));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that picture."));
    reader.onload = () => resolve({ mimeType: file.type, data: String(reader.result).split(",")[1] ?? "", name: file.name.slice(0, 120) });
    reader.readAsDataURL(file);
  });
}
