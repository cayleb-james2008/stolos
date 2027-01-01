// The open run: its recorded pages, the live tail and the reduced state the screen draws.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { api, errText, sessionUrl } from "@/lib/api";
import { merge, withLive } from "@/lib/run-log";
import { applyEvents, emptyRun, reduceEvents, type RunState } from "@/lib/run-state";
import type { ConfigOption, FleetEvent, PromptImage, SessionRec } from "@/lib/types";
import type { Listener } from "./useAppState.ts";

/** A message on its way. `after` is the last event known when he sent it. */
type Mine = { ev: FleetEvent; after: number };
// What he adds to running work comes back as an addition, or as a message of its own when the work had just ended.
const isIn = (events: FleetEvent[], { ev, after }: Mine) =>
  events.some((e) => e.seq > after && (e.type === "user.message" || (ev.data.steer && e.type === "turn.steered")) && e.data.text === ev.data.text);

type Page = { session: SessionRec; preview?: string; events: FleetEvent[]; metaEvents?: FleetEvent[]; paging?: { hasEarlier?: boolean } };

export function useRun(listener: MutableRefObject<Listener>, putSession: (s: SessionRec) => void, onError: (text: string) => void) {
  const [openId, setOpenId] = useState<string | null>(null);
  // The run he picked. The one before stays on the screen until this one can take its place whole.
  const [wanted, setWanted] = useState<string | null>(null);
  const [run, setRun] = useState<RunState>(emptyRun);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loading, setLoading] = useState(false);
  // Where the files of this run's project are served from, for pictures and pages in a reply.
  const [files, setFiles] = useState<string | null>(null);
  // Everything known about the open run, so earlier pages can be folded in underneath it.
  const log = useRef<{ id: string | null; events: FleetEvent[] }>({ id: null, events: [] });
  const queue = useRef<FleetEvent[]>([]);
  const timer = useRef(0);
  /** The run whose events go straight to the screen. */
  const onScreen = useRef<string | null>(null);
  /** His messages on their way to the server, by run: a run shows its own again when he comes back to it. */
  const onTheWay = useRef(new Map<string, Mine[]>()).current;

  /** Everything known about the open run, as the screen draws it. */
  const drawn = useCallback((id: string): RunState => {
    const { events } = log.current;
    const mine = (onTheWay.get(id) ?? []).filter((one) => !isIn(events, one));
    onTheWay.set(id, mine);
    return applyEvents(reduceEvents(events), mine.map((one) => one.ev));
  }, []);

  const flush = useCallback(() => {
    timer.current = 0;
    const batch = queue.current.splice(0);
    setRun((s) => applyEvents(s, batch));
  }, []);

  const show = useCallback((id: string | null, next: RunState, earlier: boolean, from: string | null) => {
    onScreen.current = id;
    setOpenId(id);
    setRun(next);
    setHasEarlier(earlier);
    setFiles(from);
  }, []);

  const open = useCallback(async (id: string | null) => {
    log.current = { id, events: [] };
    queue.current = [];
    setWanted(id);
    if (!id) return show(null, emptyRun(), false, null);
    setLoading(true);
    try {
      const page = await api<Page>(sessionUrl(id));
      if (log.current.id !== id) return;
      // Events that arrived while the page was loading are already in the log.
      log.current.events = merge(page.metaEvents ?? [], withLive(page.events, log.current.events));
      queue.current = [];
      show(id, drawn(id), Boolean(page.paging?.hasEarlier), page.preview ?? null);
      putSession(page.session);
      api<{ configOptions?: ConfigOption[] }>(sessionUrl(id, "attach"), {})
        .then((r) => {
          if (log.current.id === id && r?.configOptions?.length) setRun((s) => (s.configOptions.length ? s : { ...s, configOptions: r.configOptions! }));
        })
        .catch((e) => log.current.id === id && onError("The engine is not connected: " + errText(e)));
    } catch (e) {
      if (log.current.id !== id) return;
      if (onScreen.current !== id) show(id, emptyRun(), false, null);
      onError("Could not open the run: " + errText(e));
    } finally {
      if (log.current.id === id) setLoading(false);
    }
  }, [show, putSession, onError]);

  const loadEarlier = useCallback(async () => {
    const { id, events } = log.current;
    const before = events.find((e) => e.seq > 0)?.seq;
    if (!id || before === undefined) return;
    try {
      const page = await api<Page>(sessionUrl(id, "events") + "?before=" + before);
      if (log.current.id !== id) return;
      log.current.events = merge(page.events, log.current.events);
      queue.current = [];
      setRun((s) => {
        const next = drawn(id);
        return { ...next, configOptions: next.configOptions.length ? next.configOptions : s.configOptions };
      });
      setHasEarlier(Boolean(page.paging?.hasEarlier));
    } catch (e) {
      onError("Could not load earlier history: " + errText(e));
    }
  }, [onError]);

  useEffect(() => {
    listener.current = {
      event: (ev) => {
        const mine = onTheWay.get(ev.sessionId!);
        const here = mine?.findIndex((one) => isIn([ev], one)) ?? -1;
        if (here >= 0) mine!.splice(here, 1);
        // Asked for from outside: the launcher, or OpenCode's "Open in Stolos".
        if (ev.type === "run.show" && ev.sessionId) return void open(ev.sessionId);
        if (!ev.sessionId || ev.sessionId !== log.current.id) return;
        // OpenCode was away, or took something back: what stands here is read again.
        if (ev.type === "run.reload") return void open(ev.sessionId);
        log.current.events.push(ev);
        // While its first page is on the way the screen still shows another run.
        if (ev.sessionId !== onScreen.current) return;
        queue.current.push(ev);
        // Deltas arrive many times a second; one redraw per short batch is enough.
        if (!timer.current) timer.current = window.setTimeout(flush, 40);
      },
      reconnected: () => {
        if (log.current.id) void open(log.current.id);
      },
    };
  }, [listener, open, flush]);

  const setConfig = useCallback((configOptions: ConfigOption[]) => setRun((s) => ({ ...s, configOptions })), []);
  /** What the screen itself knows about a run before the server says it. */
  const own = useCallback((id: string, type: string, data: object = {}): FleetEvent => {
    const ev = { seq: 0, at: Date.now(), type, data };
    if (onScreen.current === id) setRun((s) => applyEvents(s, [ev]));
    return ev;
  }, []);
  /** Puts his message on the screen before the server has it. What it returns is called with how the sending went, null
   *  when no answer came, and says whether the server has the message. If not, it is off the screen again. */
  const say = useCallback((id: string, text: string, images: PromptImage[], steer = false) => {
    const { events } = log.current;
    const mine = { ev: own(id, "sent", { text, images, steer }), after: log.current.id === id ? events.at(-1)?.seq ?? 0 : Infinity };
    onTheWay.set(id, [...(onTheWay.get(id) ?? []), mine]);
    return async (sent: boolean | null): Promise<boolean> => {
      // The run itself says whether the message is there.
      if (sent === null) sent = await api<Page>(sessionUrl(id)).then((page) => isIn(page.events, mine), () => false);
      const waiting = onTheWay.get(id);
      if (!waiting?.includes(mine)) return true;
      waiting.splice(waiting.indexOf(mine), 1);
      if (!sent) own(id, "unsent", { text });
      return sent;
    };
  }, [own]);
  const stopping = useCallback((id: string, on: boolean) => void own(id, "stopping", { on }), [own]);
  return { openId, wanted, run, files, hasEarlier, loading, open, loadEarlier, setConfig, say, stopping };
}
