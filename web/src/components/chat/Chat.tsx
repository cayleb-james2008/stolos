// The conversation with the main agent: only the newest rows are kept in the page.
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { PieceContext } from "@/components/pieces/context";
import { Button } from "@/components/ui/Button";
import { Swap } from "@/components/ui/Swap";
import { useUi } from "@/app/ui";
import { useEarlier } from "@/app/useEarlier";
import { useFlow } from "@/app/useFlow";
import { useFind, type Find } from "@/app/useFind";
import { useFollow } from "@/app/useFollow";
import { draftOf } from "@/lib/drafts";
import { usePresence } from "@/lib/motion";
import { approvals, liveLine, openQuestions, pendingAsks, turnChecks, waitedIn, WAITING, workingHelpers } from "@/lib/run-view";
import type { Item, RunState } from "@/lib/run-state";
import { Agent, Answered, Notice, plainSaid, You } from "./Items.tsx";
import { Copy } from "@/components/ui/Copy";
import { currentModel } from "@/lib/models";
import { duration } from "@/lib/tool-text";
import type { ConnectionInfo, SessionRec } from "@/lib/types";
import { AskCard } from "./AskCard.tsx";
import { FleetCard } from "./FleetCard.tsx";
import { ResultCard } from "./ResultCard.tsx";
import { WorkLine } from "./WorkLine.tsx";
import { sayWrong } from "../../../../opencode/gui/words.ts";

const PAGE = 80;

/** What he said after this row: that settles any question a piece in it asked. */
function saidAfter(items: Item[], at: number): string | null {
  const next = items.slice(at + 1).find((x) => x.kind === "you");
  return next?.kind === "you" ? next.text : null;
}

/** The agent's words. A choice or a form in them is answered with his next message. */
const Said = memo(function Said({ text, live, answered, send }: { text: string; live: boolean; answered: string | null; send: ((text: string) => void) | null }) {
  const files = useContext(PieceContext);
  const env = useMemo(() => ({ ...files, answered, send }), [files, answered, send]);
  const words = useRef<HTMLDivElement>(null);
  const shown = useFlow(text, live, words);
  return <PieceContext.Provider value={env}><div ref={words}><Agent text={shown} /></div></PieceContext.Provider>;
});

/** Under an answer: copy it, and quietly which model gave it in how long. On the last one it is always to be seen, with the
 *  way to say what is wrong with it once nobody works on it any more. */
function Under({ items, at, models, last, wrong }: { items: Item[]; at: number; models: ConnectionInfo[]; last: boolean; wrong: (() => void) | null }) {
  const { end } = items[at] as Extract<Item, { kind: "agent" }>;
  // All it wrote in answer to that one message, also what it said between two pieces of work.
  const all = () => {
    const said: string[] = [];
    for (let i = at; i >= 0; i--) {
      const item = items[i]!;
      if (item.kind === "you" && !item.steer) break;
      if (item.kind === "agent") said.unshift(plainSaid(item.text));
    }
    return said.filter(Boolean).join("\n\n");
  };
  const name = end?.model ? currentModel(models, { model: end.model, connection: end.connection } as SessionRec, []).name : "";
  return (
    <div className={"-ml-1.5 flex h-8 items-center gap-1.5 text-xs text-ink-3 transition-opacity duration-(--press) focus-within:opacity-100" + (last ? "" : " pointer-fine:opacity-0 pointer-fine:group-hover/answer:opacity-100")}>
      <Copy text={all} label="Copy the answer" />
      <span>{[name, end?.ms ? duration(end.ms) : ""].filter(Boolean).join(", ")}</span>
      {last && wrong && <Button variant="ghost" size="sm" onClick={wrong} className="text-ink-3">Say what is wrong</Button>}
    </div>
  );
}

function Row({ item, run, sessionId, past }: { item: Exclude<Item, { kind: "agent" }>; run: RunState; sessionId: string; past: boolean }) {
  switch (item.kind) {
    case "you":
      return <You item={item} sessionId={sessionId} needsYes={Boolean(item.waits) && approvals(run).length > 0} />;
    case "work":
      return <WorkLine item={item} sessionId={sessionId} over={!run.running || item.turnId !== run.turnId} waited={waitedIn(run.waits, item.startedAt, item.endedAt)} />;
    case "fleet":
      return <FleetCard helpers={item.helpers} past={past} />;
    case "answered":
      return <Answered ask={run.asks[item.askId]} />;
    case "notice":
      return <Notice text={item.text} tone={item.tone} />;
    case "result": {
      const result = run.results[item.turnId];
      if (!result) return null;
      const { after, before, missing } = turnChecks(run, item.turnId);
      const checking = !run.running && run.checks.some((c) => c.turnId === item.turnId && c.state === "running");
      return <ResultCard result={result} after={after} before={before} missing={missing} changes={run.changes[item.turnId]} latest={item.turnId === run.turnId || !run.turnId} checking={checking} stopping={checking && run.stopping} />;
    }
  }
}

export function Chat({ sessionId, run, models, hasEarlier, loadEarlier, find, onFound }: { sessionId: string; run: RunState; models: ConnectionInfo[]; hasEarlier: boolean; loadEarlier: () => Promise<void>; find: Find | null; onFound: () => void }) {
  const { actions, write } = useUi();
  const [shown, setShown] = useState(PAGE);
  // What was there when the run opened stands still; what comes later rises in. A run he has just begun has nothing old.
  const [began] = useState(() => run.items.some((i) => i.kind === "you" && i.sent));
  const [watching, setWatching] = useState(began);
  const { view, body, room, foot, away, onScroll, onClickCapture, toEnd, letGo } = useFollow();
  const way = usePresence(away);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setWatching(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // What he sends is what he wants to see now, wherever he had scrolled to.
  const mine = run.items.findLast((i) => i.kind === "you");
  const said = useRef(mine?.id);
  useLayoutEffect(() => {
    if (mine && mine.id !== said.current && (mine.sent || mine.steer)) toEnd();
    said.current = mine?.id;
  }, [mine?.id]);

  const items = run.items.slice(-shown);
  const mineAt = items.findLastIndex((i) => i.kind === "you");
  const lastAnswer = items.findLast((i) => i.kind === "agent" && i.end)?.id;
  /** An answer given in parts, as helpers came back, has one such line, under its last part. */
  const ends = (at: number) => {
    const after = items.slice(at + 1).find((i) => (i.kind === "agent" && i.end) || (i.kind === "you" && !i.steer));
    return after?.kind !== "agent";
  };
  const wrong = run.running || workingHelpers(run).length ? null : () => write(sayWrong(draftOf(sessionId).text));
  const asks = pendingAsks(run);
  const questions = openQuestions(run);
  const yes = approvals(run);
  const next = questions.length > 1 ? questions[0]!.id : !questions.length && yes.length > 1 ? yes[0]!.id : null;
  const live = asks.length ? null : liveLine(run);
  /** The last row that is not one he added: what the agent says above a waiting message still streams. */
  const tail = items.findLastIndex((x) => !(x.kind === "you" && x.steer));
  // While helpers work their card is the live thing, not this line.
  const now = live === WAITING ? null : live;
  const send = useMemo(() => (run.running ? null : (text: string) => void actions.send(text, [])), [actions, run.running]);

  const more = hasEarlier || run.items.length > shown;
  const { earlier, onScroll: nearTop } = useEarlier(view, {
    more, rows: items.length,
    load: async () => {
      letGo();
      if (run.items.length <= shown) await loadEarlier();
      setShown((n) => n + PAGE);
    },
  });

  useFind(find, { items: run.items, more: hasEarlier, shown, show: setShown, load: loadEarlier, view, letGo, done: onFound });

  return (
    <div data-chat className="relative min-h-0 flex-1">
      <div ref={view} className="h-full overflow-y-auto overflow-x-clip [overflow-anchor:none]" tabIndex={0} role="region" aria-label="Conversation" onScroll={() => { onScroll(); nearTop(); }} onClickCapture={onClickCapture}>
        <div className="scroll-edge" aria-hidden="true" />
        <div ref={body} data-live={watching ? (began ? "began" : "") : undefined} className="mx-auto flex w-full max-w-190 flex-col gap-4 px-5 pt-4 pb-8">
          {more && <Button className="self-center" onClick={() => void earlier()}>Show earlier</Button>}
          {items.map((item, i) => (
            <div key={item.id} data-row={item.kind} data-id={item.id} className={"enter offscreen-skip" + (item.kind === "you" ? " pt-4 first:pt-0" : "") + (item.kind === "agent" ? " group/answer" : "")}>
              {item.kind === "agent" ? <Said text={item.text} live={run.running && watching && i === tail} answered={saidAfter(items, i)} send={send} /> : <Row item={item} run={run} sessionId={sessionId} past={i < mineAt} />}
              {item.kind === "agent" && item.end && ends(i) && <Under items={items} at={i} models={models} last={item.id === lastAnswer} wrong={wrong} />}
            </div>
          ))}
          {/* What waits for him and what happens now stay last. New rows come out from behind them. */}
          {(asks.length > 0 || now) && (
            <div ref={foot} data-foot className="relative z-1 flex flex-col gap-4 bg-surface before:absolute before:inset-x-0 before:bottom-full before:h-3 before:bg-linear-to-t before:from-surface before:to-transparent">
              {asks.map((a) => <div key={a.id} className="enter"><AskCard ask={a} next={a.id === next} /></div>)}
              {now && (
                <div data-now className="enter flex items-center gap-2.5 text-meta text-ink-2">
                  <RankAvatar name="coordinator" rank="commander" working />
                  <Swap text={now} className="min-w-0" />
                </div>
              )}
            </div>
          )}
        </div>
        <div ref={room} aria-hidden="true" />
      </div>
      {way && (
        <div className="comes pointer-events-none absolute inset-x-0 bottom-3 flex justify-center" data-how={way}>
          <Button size="icon" aria-label="Go to the newest" onClick={() => { toEnd(); view.current!.focus({ preventScroll: true }); }} className="pointer-events-auto rounded-full border-transparent shadow-float">
            <ArrowDown className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{run.running ? (asks.length ? "Waiting for your answer" : live) : ""}</p>
    </div>
  );
}