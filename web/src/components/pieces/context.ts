import { createContext } from "react";

/** send null: it cannot be answered now. answered: what the user said next. base and root: where project files are.
 *  openLocal shows a page of a server the agent started: beside the chat, or in a window of its own. */
export type PieceEnv = { send: ((text: string) => void) | null; answered: string | null; base: string | null; root: string | null; openLocal: ((address: string, apart?: boolean) => void) | null };

export const PieceContext = createContext<PieceEnv>({ send: null, answered: null, base: null, root: null, openLocal: null });
