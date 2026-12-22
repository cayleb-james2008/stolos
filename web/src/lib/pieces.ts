// A ui block, from the text the agent wrote to pieces that can be drawn. Never throws.
import { parseLoose } from "./pieces-json.ts";
import { readOne } from "./pieces-read.ts";
import type { AnyPiece } from "./pieces-types.ts";

export type * from "./pieces-types.ts";

/** More pieces from the same block are in "more"; "broken" says some part of it could not be read. */
export type Reading =
  | { piece: AnyPiece; more: AnyPiece[]; broken?: boolean; drawing?: never; problem?: never }
  | { drawing: true; piece?: AnyPiece; more: AnyPiece[]; broken?: never; problem?: never }
  | { problem: string; piece?: never; more?: never; drawing?: never; broken?: never };

const MAX_SOURCE = 200_000;

export function readPiece(source: string, { open = false }: { open?: boolean } = {}): Reading {
  try {
    if (source.length > MAX_SOURCE) return { problem: "too long" };
    const { values, cut, bad } = parseLoose(source);
    const flat = values.flatMap((v) => (Array.isArray(v) ? v.slice(0, 8) : [v])).slice(0, 8);
    // Text that was cut off is only fine while it is still being written.
    const whole = open || !cut ? flat : flat.slice(0, -1);
    const read = whole.map(readOne);
    const [piece, ...more] = read.filter((p): p is AnyPiece => p !== null);
    if (open && !bad) return { drawing: true, ...(piece ? { piece } : {}), more };
    if (!piece) return { problem: bad || cut ? "not readable" : "nothing to draw" };
    return { piece, more, ...(bad || cut || whole.length !== read.filter(Boolean).length ? { broken: true } : {}) };
  } catch {
    return { problem: "not readable" };
  }
}
