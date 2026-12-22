// Which row each box of a diagram goes in, and in what order. Loops are cut, then longest path.
export type Link = { from: string; to: string };
export type Layout = { layers: string[][]; back: boolean[] };

export function layoutFlow(ids: string[], edges: Link[]): Layout {
  const out = new Map<string, number[]>(ids.map((id) => [id, []]));
  const into = new Set<string>();
  edges.forEach((e, i) => {
    if (e.from === e.to || !out.has(e.from) || !out.has(e.to)) return;
    out.get(e.from)!.push(i);
    into.add(e.to);
  });

  // An edge that leads back to a box still being walked is the one that closes a loop.
  const back = edges.map(() => false);
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  const walk = (id: string) => {
    state.set(id, 1);
    for (const i of out.get(id)!) {
      const to = edges[i].to;
      if (state.get(to) === 1) back[i] = true;
      else if (!state.has(to)) walk(to);
    }
    state.set(id, 2);
    order.unshift(id);
  };
  for (const id of [...ids.filter((id) => !into.has(id)), ...ids]) if (!state.has(id)) walk(id);

  const depth = new Map(ids.map((id) => [id, 0]));
  const down: Link[] = [];
  for (const id of order)
    for (const i of out.get(id) ?? []) {
      if (back[i]) continue;
      down.push(edges[i]);
      depth.set(edges[i].to, Math.max(depth.get(edges[i].to)!, depth.get(id)! + 1));
    }

  const layers: string[][] = [];
  for (const id of ids) (layers[depth.get(id)!] ??= []).push(id);
  return { layers: fewerCrossings(layers.filter(Boolean), down), back };
}

export function crossings(layers: string[][], edges: Link[]): number {
  const at = new Map<string, [number, number]>();
  layers.forEach((layer, y) => layer.forEach((id, x) => at.set(id, [y, (x + 0.5) / layer.length])));
  const lines = edges.map((e) => [at.get(e.from)!, at.get(e.to)!]);
  let n = 0;
  lines.forEach(([a, b], i) =>
    lines.slice(i + 1).forEach(([c, d]) => {
      if (a[0] === c[0] && b[0] === d[0] && (a[1] - c[1]) * (b[1] - d[1]) < 0) n++;
    }),
  );
  return n;
}

/** Sort each row by where its neighbours are, a few sweeps down and up, keeping the best seen. */
function fewerCrossings(start: string[][], edges: Link[]): string[][] {
  let layers = start.map((l) => [...l]);
  let best = layers.map((l) => [...l]);
  for (let sweep = 0; sweep < 6; sweep++) {
    const down = sweep % 2 === 0;
    const rows = down ? layers.map((_, i) => i).slice(1) : layers.map((_, i) => i).slice(0, -1).reverse();
    for (const y of rows) {
      const other = layers[y + (down ? -1 : 1)];
      const pull = new Map(
        layers[y].map((id, x) => {
          const near = edges.flatMap((e) => (down ? (e.to === id ? [e.from] : []) : e.from === id ? [e.to] : [])).map((n) => other.indexOf(n)).filter((i) => i >= 0);
          return [id, near.length ? near.reduce((a, b) => a + b, 0) / near.length : x];
        }),
      );
      layers[y] = [...layers[y]].sort((a, b) => pull.get(a)! - pull.get(b)!);
    }
    if (crossings(layers, edges) < crossings(best, edges)) best = layers.map((l) => [...l]);
  }
  return best;
}
