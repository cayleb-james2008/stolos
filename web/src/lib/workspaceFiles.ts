type Entry = { name: string; path: string; kind: "dir" | "file"; size?: number };
type FileList = { path: string; name: string; parent: string | null; entries: Entry[]; truncated: boolean };
type FileRead = { path: string; size: number; binary: boolean; truncated: boolean; content: string | null };
type SearchMatch = { path: string; line: number; text: string };
type SearchResult = { query: string; results: SearchMatch[]; scanned: number; truncated: boolean };

export type { Entry, FileList, FileRead, SearchMatch, SearchResult };
