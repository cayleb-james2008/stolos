import type { Clip, NewClip } from "../shared/types.ts";

const clips: Clip[] = [];

export function listClips(): Clip[] {
  return clips;
}

export function saveClip(input: NewClip): Clip {
  const clip: Clip = {
    id: "clip-" + (clips.length + 1),
    url: input.url,
    title: input.title,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  clips.push(clip);
  return clip;
}

export function resetClips(): void {
  clips.length = 0;
}
