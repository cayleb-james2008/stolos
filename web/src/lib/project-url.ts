// Where a file of the project is served from. Anything outside the project has no address.
export const isRemote = (path: string) => /^([a-z][a-z0-9+.-]*:|\/\/|\\\\)/i.test(path);

export function projectUrl(path: string, base: string | null, root: string | null): string | null {
  if (!base || isRemote(path)) return null;
  let p = path;
  if (p.startsWith("/")) {
    const top = root?.replace(/\/+$/, "");
    if (!top || !p.startsWith(top + "/")) return null;
    p = p.slice(top.length + 1);
  }
  const parts: string[] = [];
  for (const part of p.split("/")) {
    if (part === "..") {
      if (!parts.pop()) return null;
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.length ? base.replace(/\/?$/, "/") + parts.map(encodeURIComponent).join("/") : null;
}
