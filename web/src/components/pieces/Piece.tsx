// One ui or ui-html block from the agent's reply. A bad one says so and leaves the rest of the chat alone.
import { Component, memo, useMemo, useState, type ReactNode } from "react";
import { readPiece, type AnyPiece } from "@/lib/pieces";
import { Chart } from "./Chart.tsx";
import { Choices } from "./Choices.tsx";
import { Compare } from "./Compare.tsx";
import { Flow } from "./Flow.tsx";
import { Form } from "./Form.tsx";
import { Html } from "./Html.tsx";
import { Images } from "./Images.tsx";
import { Page } from "./Page.tsx";
import { Stats } from "./Stats.tsx";
import { Steps } from "./Steps.tsx";
import { Table } from "./Table.tsx";

export { PieceContext, type PieceEnv } from "./context.ts";

const MAX_HTML = 200_000;

function draw(p: AnyPiece, live: boolean): ReactNode {
  switch (p.piece) {
    case "stats": return <Stats {...p} />;
    case "chart": return <Chart chart={p} live={live} />;
    case "table": return <Table {...p} />;
    case "choices": return <Choices {...p} />;
    case "form": return <Form {...p} />;
    case "flow": return <Flow {...p} />;
    case "steps": return <Steps {...p} />;
    case "compare": return <Compare {...p} />;
    case "images": return <Images {...p} />;
    case "page": return <Page {...p} />;
  }
}

function Undrawn({ source }: { source: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="piece text-meta text-ink-3">
      This part could not be drawn.{" "}
      <button type="button" aria-expanded={shown} onClick={() => setShown(!shown)} className="underline underline-offset-3 hover:text-ink pointer-coarse:min-h-11">
        {shown ? "Hide what was sent" : "Show what was sent"}
      </button>
      {shown && <div className="code mt-1 max-h-64 overflow-auto text-ink-2" tabIndex={0}>{source.slice(0, 20_000)}</div>}
    </div>
  );
}

class Guard extends Component<{ source: string; children: ReactNode }, { failed: string | null }> {
  state = { failed: null as string | null };
  static getDerivedStateFromError() {
    return { failed: "" };
  }
  componentDidCatch() {
    this.setState({ failed: this.props.source });
  }
  render() {
    // A block still being written gets another try when more of it arrives.
    if (this.state.failed !== null && (this.state.failed === "" || this.state.failed === this.props.source)) return <Undrawn source={this.props.source} />;
    return this.props.children;
  }
}

const Drawing = () => <p className="piece text-meta text-ink-3" role="status">Drawing</p>;

function Block({ source, open }: { source: string; open: boolean }) {
  const read = useMemo(() => readPiece(source, { open }), [source, open]);
  if (read.problem !== undefined) return <Undrawn source={source} />;
  const pieces = read.piece ? [read.piece, ...read.more] : [];
  if (!pieces.length) return <Drawing />;
  return (
    <div className="space-y-3">
      {pieces.map((p, i) => <Guard key={i + p.piece} source={source}>{draw(p, open)}</Guard>)}
      {read.broken && <Undrawn source={source} />}
    </div>
  );
}

export const Piece = memo(function Piece({ kind, source, open = false }: { kind: "ui" | "ui-html"; source: string; open?: boolean }) {
  return (
    <Guard source={source}>
      {kind === "ui" ? <Block source={source} open={open} /> : open ? <Drawing /> : source.trim() && source.length <= MAX_HTML ? <Html html={source} /> : <Undrawn source={source} />}
    </Guard>
  );
});
