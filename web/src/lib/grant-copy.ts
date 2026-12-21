export type GrantCovers = {
  edits: boolean;
  checks: boolean;
  shellWrites: boolean;
  checkCommands?: string[];
};

export type GrantCardCopy = {
  label: string;
  coverage: string;
  enterHint: string;
};

const EDIT_COPY: GrantCardCopy = {
  label: "Approve reversible edits for this turn",
  coverage: "Covers reversible edits, checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn.",
  enterHint: "Enter approves reversible edits for this turn. Escape rejects. Files stay untouched on reject.",
};

/** Card label, coverage line and Enter hint derived from what the grant covers in this turn. */
export function grantCardCopy(covers?: GrantCovers): GrantCardCopy {
  if (!covers || covers.edits) return EDIT_COPY;
  if (!covers.checks) return EDIT_COPY;
  const commands: string[] = [];
  for (const c of covers.checkCommands || []) {
    const command = String(c || "").trim();
    if (command && !commands.includes(command) && commands.length < 5) commands.push(command);
  }
  const coverage =
    commands.length === 1
      ? "Covers this check command and any later check commands or reversible steps in this turn: " + commands[0] + "."
      : commands.length > 1
        ? "Covers these check commands and any later check commands or reversible steps in this turn: " + commands.join(", ") + "."
        : "Covers check commands and any later reversible steps in this turn.";
  return {
    label: "Approve check commands for this turn",
    coverage,
    enterHint: "Enter approves check commands for this turn. Escape rejects. Files stay untouched on reject.",
  };
}
