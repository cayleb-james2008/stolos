// The conversation with the main agent: only the newest rows are kept in the page.
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { PieceContext } from "@/components/pieces/context";
import { Button } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { liveLine, pendingAsks, turnChecks, WAITING } from "@/lib/run-view";
import type { Item, RunState } from "@/lib/run-state";
import { Agent, Answered, Notice, You } from "./Items.tsx";
import { AskCard } from "./AskCard.tsx";
import { FleetCard } from "./FleetCard.tsx";
import { ResultCard } from "./ResultCard.tsx";
import { WorkLine } from "./WorkLine.tsx";

const PAGE = 80;

/** What he said after this row: that settles any question a piece in it asked. */
function saidAfter(items: Item[], at: number): string | null {
  const next = items.slice(at + 1).find((x) => x.kind === "you");
  return next?.kind === "you" ? next.text : null;
}

/** The agent's words. A choice or a form in them is answered with his next message. */
const Said = memo(function Said({ text, answered, send }: { text: string; answered: string | null; send: ((text: string) => void) | null }) {
  const files = useContext(PieceContext);
  const env = useMemo(() => ({ ...files, answered, send }), [files, answered, send]);
  return <PieceContext.Provider value={env}><Agent text={text} /></PieceContext.Provider>;
});

function Row({ item, run }: { item: Exclude<Item, { kind: "agent" }>; run: RunState }) {
  switch (item.kind) {
    case "you":
      return <You item={item} />;
    case "work":
      return <WorkLine item={item} />;
    case "fleet":
      return <FleetCard helpers={item.helpers} />;
    case "answered":
      return <Answered ask={run.asks[item.askId]} />;
    case "notice":
      return <Notice text={item.text} tone={item.tone} />;
    case "result": {
      const result = run.results[item.turnId];
      if (!result) return null;
      const { after, before, missing } = turnChecks(run, item.turnId);
      return <ResultCard result={result} after={after} before={before} missing={missing} changes={run.changes[item.turnId]} latest={item.turnId === run.turnId || !run.turnId} />;
    }
  }
}

export function Chat({ run, loading, hasEarlier, loadEarlier }: { run: RunState; loading: boolean; hasEarlier: boolean; loadEarlier: () => Promise<void> }) {
  const { actions } = useUi();
  const [shown, setShown] = useState(PAGE);
  const [away, setAway] = useState(false);
  // What was there when the run opened stands still; what comes later slides in.
  const [watching, setWatching] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const top = useRef(0);

  useEffect(() => {
    if (loading) return;
    const frame = requestAnimationFrame(() => setWatching(true));
    return () => cancelAnimationFrame(frame);
  }, [loading]);

  // Follow the newest words unless he has scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current!;
    const follow = () => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    };
    follow();
    const watch = new ResizeObserver(follow);
    watch.observe(body.current!);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const items = run.items.slice(-shown);
  const asks = pendingAsks(run);
  const live = asks.length ? null : liveLine(run);
  const send = useMemo(() => (run.running ? null : (text: string) => void actions.send(text, [])), [actions, run.running]);

  const earlier = async () => {
    const el = scroller.current!;
    const fromEnd = el.scrollHeight - el.scrollTop;
    stick.current = false;
    if (run.items.length <= shown) await loadEarlier();
    setShown((n) => n + PAGE);
    requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - fromEnd));
  };
  const toEnd = () => {
    stick.current = true;
    scroller.current!.scrollTop = scroller.current!.scrollHeight;
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        className="h-full overflow-y-auto overflow-x-clip"
        tabIndex={0}
        role="region"
        aria-label="Conversation"
        onScroll={(e) => {
          const el = e.currentTarget;
          const left = el.scrollHeight - el.scrollTop - el.clientHeight;
          if (left < 80) stick.current = true;
          // Only a move up is his: a list that grew under the view is still to be followed.
          else if (el.scrollTop < top.current) stick.current = false;
          top.current = el.scrollTop;
          setAway(!stick.current && left > 240);
        }}
      >
        <div className="scroll-edge" aria-hidden="true" />
        <div ref={body} data-live={watching || undefined} className="mx-auto flex w-full max-w-190 flex-col gap-4 px-5 pt-4 pb-8">
          {(hasEarlier || run.items.length > shown) && <Button className="self-center" onClick={() => void earlier()}>Show earlier</Button>}
          {items.map((item, i) => (
            <div key={item.id} data-row={item.kind} className={"enter offscreen-skip" + (item.kind === "you" ? " pt-4 first:pt-0" : "")}>
              {item.kind === "agent" ? <Said text={item.text} answered={saidAfter(items, i)} send={send} /> : <Row item={item} run={run} />}
            </div>
          ))}
          {asks.map((a) => <div key={a.id} className="enter"><AskCard ask={a} /></div>)}
          {/* While helpers work their card is the live thing, not this line. */}
          {live && live !== WAITING && (
            <div data-now className="flex items-center gap-2.5 text-meta text-ink-2">
              <RankAvatar name="coordinator" rank="commander" working />
              <span className="min-w-0 truncate">{live}</span>
            </div>
          )}
        </div>
      </div>
      {away && (
        <Button size="icon" aria-label="Go to the newest" onClick={toEnd} className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border-transparent shadow-float">
          <ArrowDown className="size-4" aria-hidden="true" />
        </Button>
      )}
      <p className="sr-only" role="status" aria-live="polite">{run.running ? (asks.length ? "Waiting for your answer" : live) : ""}</p>
    </div>
  );
}