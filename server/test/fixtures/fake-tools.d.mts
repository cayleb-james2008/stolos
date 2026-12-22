export function serveTools(options?: { sse?: boolean; status?: number }): Promise<{ url: string; seen: any[]; forget: () => void; close: () => void }>;
