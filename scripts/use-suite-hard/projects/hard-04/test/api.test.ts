import test from "node:test";
import assert from "node:assert/strict";
import { listClips, resetClips, saveClip } from "../server/routes.ts";
import { clipEndpoint } from "../web/client.ts";

test("saves a clip under the clips route", () => {
  resetClips();
  const clip = saveClip({ url: "https://example.com", title: "Example" });
  assert.equal(clip.id, "clip-1");
  assert.equal(listClips().length, 1);
  assert.equal(clipEndpoint(clip.id), "/api/clips/clip-1");
});
