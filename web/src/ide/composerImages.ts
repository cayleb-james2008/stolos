import type { PromptImage } from "@/lib/types";

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function readImageFile(file: File): Promise<PromptImage> {
  return new Promise((resolve, reject) => {
    if (!IMAGE_TYPES.has(file.type)) {
      reject(new Error("Unsupported image type. Use PNG, JPEG, WebP or GIF."));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error("Each image must be 4 MB or smaller."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      if (comma < 0) {
        reject(new Error("Could not read that image."));
        return;
      }
      const image: PromptImage = { mimeType: file.type, data: result.slice(comma + 1) };
      if (file.name) image.name = file.name.slice(0, 120);
      resolve(image);
    };
    reader.readAsDataURL(file);
  });
}

export { MAX_IMAGES, readImageFile };
