// "to NAME: words", where NAME is a helper of this run: the engine is told what he means. He never sees that line.
type Event = { type: string; data: Record<string, unknown> };

const plain = (name: string): string => name.toLowerCase().replace(/[-_\s]+/g, " ").trim();

export function helperNote(log: Event[], message: string): string | null {
  const to = /^to ([^:\n]{1,60}):\s*\S/i.exec(message.trim())?.[1];
  if (!to) return null;
  const name = log.findLast((e) => e.type === "helper" && plain(String(e.data.name)) === plain(to))?.data.name;
  return name
    ? `[Stolos, not the user] He means the helper "${name}" of this run. Hand on what follows "to ${to}:" word for word with your own tool for messaging a helper; if it has ended, start it again with what it knew. Then say in one line what came back.`
    : null;
}
