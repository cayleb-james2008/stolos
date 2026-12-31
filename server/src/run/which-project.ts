// Which of his projects his words mean, from what he calls them. The same rule as Fleet's finder (fleet/projects.py):
// the names are what the notes' heads say, and a spelling is never guessed at.

/** `aka`: what else he calls it. `weight`: below 1 for a tool other things are made with, and for what is parked.
 *  `path` is empty for a note without a folder: it can still be what his words mean. */
export type KnownProject = { name: string; path: string; aka?: string[]; weight?: number };

const GENERIC = new Set(["game", "app", "site", "next game", "main", "web", "desktop", "project", "handoff", "vault", "shared workflows", "opencode plugin"]);
// Not his words: a pasted chat, what an app writes in front of a /command, and tools named as tools.
const NOT_HIS = /<conversations?\b[^>]*>.*?<\/conversations?>|^\s*(?:load|read|use) .{0,400}?(?:arguments|this prompt):|(?<!\S)\/[a-z][\w-]*|[`'"]?[\w-]+[`'"]? (?:skill|plugin|command|sub ?agent)s?\b/gis;

const flat = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function namesOf(project: KnownProject): Set<string> {
  const out = new Set<string>();
  for (const raw of [project.name, ...(project.aka ?? [])]) {
    const name = flat(raw);
    if (name.length <= 2 || GENERIC.has(name)) continue;
    out.add(name).add(name.replaceAll(" ", ""));
  }
  return out;
}

/** The project named most, early and in full; null when none is, or when so many are that it is about none. */
export function whichProject(text: string, known: KnownProject[]): KnownProject | null {
  const said = " " + flat(text.replace(NOT_HIS, " ")) + " ";
  const own = new Map(known.map((project) => [flat(project.name), project]));
  const found: { project: KnownProject; score: number; at: number }[] = [];
  for (const project of known) {
    let best = 0;
    let at = Infinity;
    for (const name of namesOf(project)) {
      const times = said.split(" " + name + " ").length + said.split(" " + name + "s ").length - 2;
      // An overview that lists other projects does not own their names.
      if (!times || (own.get(name) ?? project) !== project) continue;
      const first = said.indexOf(" " + name);
      best = Math.max(best, (first < 160 ? 1.3 : 1) * (1 + 0.5 * Math.log(times)) * (1 + 0.1 * (name.split(" ").length - 1)));
      at = Math.min(at, first);
    }
    if (best) found.push({ project, score: best * (project.weight ?? 1), at });
  }
  found.sort((a, b) => b.score - a.score || a.at - b.at);
  const close = found.filter((one) => one.score > 0.3 * found[0]!.score);
  return close.length < 5 ? (found[0]?.project ?? null) : null;
}
