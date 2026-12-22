/** Not a no: what was asked for may have been done all the same. */
export class NoAnswer extends Error {
  constructor() {
    super("Stolos does not answer.");
  }
}

export async function api<T = any>(url: string, body?: unknown): Promise<T> {
  const init = body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(url, init).catch(() => {
    throw new NoAnswer();
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || res.statusText || "HTTP " + res.status);
  return data as T;
}

export const sessionUrl = (id: string, tail = ""): string => "/api/sessions/" + encodeURIComponent(id) + (tail ? "/" + tail : "");
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
