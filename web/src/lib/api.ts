/** Not a no: what was asked for may have been done all the same. */
export class NoAnswer extends Error {
  constructor() {
    super("Stolos does not answer.");
  }
}

const ASK_AGAIN_MS = 1000;

/** Asks the server. A request whose answer got lost is asked once more under the same name, so it is done only once. */
export async function api<T = any>(url: string, body?: unknown): Promise<T> {
  const name = Date.now().toString(36) + Math.random().toString(36).slice(2);
  const init = body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json", "x-request-id": name }, body: JSON.stringify(body) };
  const ask = () => fetch(url, init);
  const again = () => new Promise((done) => setTimeout(done, ASK_AGAIN_MS)).then(ask);
  const res = await (init ? ask().catch(again) : ask()).catch(() => {
    throw new NoAnswer();
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || res.statusText || "HTTP " + res.status);
  return data as T;
}

export const sessionUrl = (id: string, tail = ""): string => "/api/sessions/" + encodeURIComponent(id) + (tail ? "/" + tail : "");
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
