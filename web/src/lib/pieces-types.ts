export type Stat = { label: string; value: string; was?: string };
export type Series = { name: string; values: (number | null)[] };
export type Cell = string | number;
export type Option = { title: string; text?: string; pick?: boolean };
export type Field = { name: string; label: string; type: "text" | "number" | "choice" | "yesno"; options: string[]; value?: string };
export type FlowNode = { id: string; label: string; note?: string };
export type FlowEdge = { from: string; to: string; label?: string };
export type Step = { title: string; text?: string; state: "done" | "now" | "later" };
export type Column = { title: string; good: string[]; bad: string[]; pick?: boolean };
export type Shot = { path: string; caption?: string };

export type ChartPiece = { piece: "chart"; kind: "bar" | "line" | "area" | "donut"; title: string; unit?: string; labels: string[]; series: Series[]; focus?: string };
export type TablePiece = { piece: "table"; title?: string; columns: string[]; rows: Cell[][]; left?: number };

export type AnyPiece =
  | { piece: "stats"; title?: string; items: Stat[] }
  | ChartPiece
  | TablePiece
  | { piece: "choices"; question: string; options: Option[]; many?: boolean }
  | { piece: "form"; title: string; fields: Field[]; send: string }
  | { piece: "flow"; title?: string; nodes: FlowNode[]; edges: FlowEdge[] }
  | { piece: "steps"; title?: string; items: Step[] }
  | { piece: "compare"; title?: string; columns: Column[] }
  | { piece: "images"; title?: string; items: Shot[]; left?: number }
  | { piece: "page"; path: string; title?: string; height: number };
