import { createContext } from "react";

/** send null: it cannot be answered now. answered: what the user said next. base and root: where project files are.
 *  openLocal shows a page of a server the agent started. */
export type PieceEnv = { send: ((text: string) => void) | null; answered: string | null; base: string | null; root: string | null; openLocal: ((address: string) => void) | null };

export const PieceContext = createContext<PieceEnv>({ send: null, answered: null, base: null, root: null, openLocal: null });
