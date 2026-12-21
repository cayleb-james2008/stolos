export type SkillDiscoveryWarning = {
  brokenLinks: string[];
  hasRealErrors: boolean;
};

const PREFIX = "skill discovery warning:";
const BROKEN_LINK_REASON = /linked skill directory could not be resolved/i;

/** Split fx's skill discovery warning into broken links and real loading errors. */
export function parseSkillDiscoveryWarning(text: string): SkillDiscoveryWarning | null {
  if (!text.startsWith(PREFIX)) return null;
  const body = text.slice(PREFIX.length).trim();
  const matches = [...body.matchAll(/candidate "([^"]+)" was skipped because ([^;]+)/g)];
  if (matches.length === 0) return { brokenLinks: [], hasRealErrors: true };
  const brokenLinks: string[] = [];
  let hasRealErrors = false;
  for (const m of matches) {
    const linkPath = m[1];
    const reason = m[2];
    if (BROKEN_LINK_REASON.test(reason)) {
      if (!brokenLinks.includes(linkPath)) brokenLinks.push(linkPath);
    } else {
      hasRealErrors = true;
    }
  }
  return { brokenLinks, hasRealErrors };
}

/** One plain line for broken links; each path appears once, never the raw fx diagnostic wall. */
export function brokenSkillLinksNotice(paths: string[]): string {
  const shown = paths.slice(0, 12);
  const extra = paths.length - shown.length;
  const names = shown.join(", ") + (extra > 0 ? " and " + extra + " more" : "");
  return (paths.length === 1 ? "Broken skill link: " : "Broken skill links: ") + names +
    ". Repair or remove " + (paths.length === 1 ? "the link" : "the links") + ", then reload skills.";
}
