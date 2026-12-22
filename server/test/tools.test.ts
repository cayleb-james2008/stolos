import test from "node:test";
import assert from "node:assert/strict";
import { normalizePromptImages } from "../src/tools.ts";

test("normalizePromptImages accepts bounded base64 images and rejects bad input", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const ok = normalizePromptImages([{ mimeType: "IMAGE/PNG", data: png, name: "dot.png" }]);
  assert.deepEqual(ok, [{ mimeType: "image/png", data: png, name: "dot.png" }]);
  assert.deepEqual(normalizePromptImages(undefined), []);
  assert.throws(() => normalizePromptImages("x"), /array/);
  assert.throws(() => normalizePromptImages([{ mimeType: "text/plain", data: png }]), /Unsupported image type/);
  assert.throws(() => normalizePromptImages([{ mimeType: "image/png", data: "not base64!" }]), /base64/);
  assert.throws(() => normalizePromptImages(Array.from({ length: 5 }, () => ({ mimeType: "image/png", data: png }))), /At most 4/);
  const big = Buffer.alloc(4 * 1024 * 1024 + 1).toString("base64");
  assert.throws(() => normalizePromptImages([{ mimeType: "image/png", data: big }]), /larger than 4 MB/);
});
