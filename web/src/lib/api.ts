export async function api<T = any>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || res.statusText || "HTTP " + res.status);
  return data as T;
}

export const sessionUrl = (id: string, tail = ""): string => "/api/sessions/" + encodeURIComponent(id) + (tail ? "/" + tail : "");
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
