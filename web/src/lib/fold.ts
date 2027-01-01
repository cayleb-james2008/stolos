// What the event stream says about projects and runs, put into what the screen has of them.
import type { AppState, FleetEvent, Learned, SessionRec } from "./types.ts";

export function upsert(list: SessionRec[], s: SessionRec): SessionRec[] {
  // What a run no longer has is not in what the server sends, so it goes here too.
  return list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? { ...x, ...s, next: s.next, unseen: s.unseen, left: s.left } : x)) : [s, ...list];
}

export function fold(state: AppState, ev: FleetEvent): AppState {
  const d = ev.data || {};
  switch (ev.type) {
    case "session.created":
    case "session.updated":
      return d.session && (d.session.noProject || state.projects.some((p) => p.id === d.session.projectId)) ? { ...state, sessions: upsert(state.sessions, d.session) } : state;
    case "session.info":
      return { ...state, sessions: state.sessions.map((s) => (s.id === ev.sessionId && d.title ? { ...s, title: String(d.title) } : s)) };
    case "session.removed":
      return { ...state, sessions: state.sessions.filter((s) => s.id !== (d.id || ev.sessionId)) };
    case "project.removed":
      return { ...state, projects: state.projects.filter((p) => p.id !== d.id), sessions: state.sessions.filter((s) => s.projectId !== d.id) };
    case "learned.updated":
      return { ...state, learned: d as Learned };
    default:
      return state;
  }
}
