import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The names of our own scale (tokens.css), or a size would be taken for a colour and dropped.
const merge = extendTailwindMerge({
  extend: {
    classGroups: { "font-size": [{ text: ["meta", "read", "title"] }] },
    theme: { radius: ["sheet", "card", "control", "chip", "dialog", "composer"], shadow: ["card", "sheet", "float", "button"] },
  },
});
export const cn = (...inputs: ClassValue[]): string => merge(clsx(inputs));