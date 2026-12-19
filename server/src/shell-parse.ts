// Shell tokenizing and heredoc/embedded-command parsing helpers. Moved verbatim from tools.ts.
export type Heredoc = { delim: string; stripTabs: boolean; segmentIndex: number };

export function baseName(word: string): string {
  return word.includes("/") ? word.slice(word.lastIndexOf("/") + 1) : word;
}

export function readHeredocBodies(command: string, start: number, docs: Heredoc[]): { pos: number; bodies: string[] } {
  let pos = start;
  const bodies: string[] = [];
  for (const doc of docs) {
    const lines: string[] = [];
    while (pos < command.length) {
      const nl = command.indexOf("\n", pos);
      const lineEnd = nl < 0 ? command.length : nl;
      let line = command.slice(pos, lineEnd).replace(/\r$/, "");
      pos = nl < 0 ? command.length : nl + 1;
      const compare = doc.stripTabs ? line.replace(/^\t+/, "") : line;
      if (compare === doc.delim) break;
      lines.push(line);
    }
    bodies.push(lines.join("\n"));
  }
  return { pos, bodies };
}

export function splitShell(command: string): {
  segments: string[];
  mutatingRedirect: boolean;
  heredocBodies: Array<{ segmentIndex: number; body: string }>;
} {
  const segments: string[] = [];
  const heredocBodies: Array<{ segmentIndex: number; body: string }> = [];
  let cur = "";
  let quote: string | null = null;
  let mutatingRedirect = false;
  let heredocs: Heredoc[] = [];
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"' && i + 1 < command.length) {
        cur += command[++i];
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < command.length) {
      cur += ch + command[++i];
      continue;
    }
    if (ch === "<" && command[i + 1] === "<" && command[i + 2] !== "<") {
      let j = i + 2;
      const stripTabs = command[j] === "-";
      if (stripTabs) j++;
      while (j < command.length && (command[j] === " " || command[j] === "\t")) j++;
      let delim = "";
      while (j < command.length && !/[\s;|&<>()]/.test(command[j])) {
        const d = command[j];
        if (d === "'" || d === '"') {
          j++;
          while (j < command.length && command[j] !== d) delim += command[j++];
          if (command[j] === d) j++;
        } else if (d === "\\") {
          j++;
          if (j < command.length) delim += command[j++];
        } else {
          delim += d;
          j++;
        }
      }
      if (delim) heredocs.push({ delim, stripTabs, segmentIndex: segments.length });
      cur += command.slice(i, j);
      i = j - 1;
      continue;
    }
    if (ch === "\n" && heredocs.length) {
      segments.push(cur);
      cur = "";
      const read = readHeredocBodies(command, i + 1, heredocs);
      for (let k = 0; k < read.bodies.length; k++) {
        heredocBodies.push({ segmentIndex: heredocs[k].segmentIndex, body: read.bodies[k] });
      }
      i = read.pos - 1;
      heredocs = [];
      continue;
    }
    if (ch === ";" || ch === "\n" || ch === "(" || ch === ")") {
      segments.push(cur);
      cur = "";
      continue;
    }
    if ((ch === "&" && command[i + 1] === "&") || (ch === "|" && command[i + 1] === "|")) {
      segments.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (ch === "|") {
      segments.push(cur);
      cur = "";
      continue;
    }
    if (ch === "&" && command[i - 1] !== ">" && command[i + 1] !== ">") {
      segments.push(cur);
      cur = "";
      continue;
    }
    if (ch === ">") {
      let j = i + 1;
      if (command[j] === ">") j++;
      if (command[j] === "|") j++;
      if (command[j] === "&" && (command[j + 1] === "-" || /\d/.test(command[j + 1] || ""))) {
        // fd duplication such as 2>&1 or >&2: no file is written
      } else {
        if (command[j] === "&") j++;
        while (j < command.length && /\s/.test(command[j])) j++;
        let target = "";
        while (j < command.length && !/[\s;|&]/.test(command[j])) target += command[j++];
        if (target && !/^\/dev\/(null|stdout|stderr)$/.test(target)) mutatingRedirect = true;
      }
      cur += ch;
      continue;
    }
    cur += ch;
  }
  segments.push(cur);
  return { segments, mutatingRedirect, heredocBodies };
}

export function tokenizeSegment(segment: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  let has = false;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < segment.length) {
        cur += segment[++i];
        continue;
      }
      if (ch === quote) {
        quote = null;
        continue;
      }
      cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = "";
      has = false;
      continue;
    }
    cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}


export function extractEmbeddedCommands(command: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (ch === "\\" && i + 1 < command.length) {
      i++;
      continue;
    }
    if (ch === "'") {
      i++;
      while (i < command.length && command[i] !== "'") i++;
      continue;
    }
    if (ch === "$" && command[i + 1] === "(") {
      let depth = 1;
      let j = i + 2;
      let inner = "";
      let quote: string | null = null;
      while (j < command.length && depth > 0) {
        const c = command[j];
        if (quote) {
          if (c === "\\" && quote === '"' && j + 1 < command.length) {
            inner += c + command[++j];
            j++;
            continue;
          }
          if (c === quote) quote = null;
          inner += c;
          j++;
          continue;
        }
        if (c === "'" || c === '"') {
          quote = c;
          inner += c;
          j++;
          continue;
        }
        if (c === "(") depth++;
        else if (c === ")") {
          depth--;
          if (depth === 0) break;
        }
        inner += c;
        j++;
      }
      if (inner.trim()) out.push(inner);
      i = j;
      continue;
    }
    if (ch === "`") {
      let j = i + 1;
      let inner = "";
      while (j < command.length && command[j] !== "`") {
        if (command[j] === "\\" && j + 1 < command.length) {
          inner += command[j] + command[j + 1];
          j += 2;
          continue;
        }
        inner += command[j++];
      }
      if (inner.trim()) out.push(inner);
      i = j;
      continue;
    }
  }
  return out;
}
