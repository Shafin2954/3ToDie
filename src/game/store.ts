import { type GameState, type Move, type TimeControl, applyMove, newGame, resign, timeout } from "../engine/rules";
import { type Seat, isBot } from "./players";
import { load, remove, save } from "./storage";

/** `elapsed` is the time the mover spent on a move, in ms (timed games only). */
export type Action = { type: "move"; move: Move; elapsed?: number } | { type: "resign" } | { type: "timeout" };

export interface Session {
  seats: Seat[];
  timeControl: TimeControl | null;
  /** Every position of the game so far; the last entry is the current one. */
  timeline: GameState[];
  /** The actions that produced the timeline (timeline.length === actions.length + 1). */
  actions: Action[];
}

export type SessionEvent =
  | { type: "start"; seats: Seat[]; timeControl: TimeControl | null }
  | { type: "act"; action: Action; expect: GameState }
  | { type: "undo" };

export const current = (s: Session) => s.timeline[s.timeline.length - 1];

export function startSession(seats: Seat[], timeControl: TimeControl | null = null): Session {
  return { seats: seats.map((x) => ({ ...x })), timeControl, timeline: [newGame(timeControl)], actions: [] };
}

export function perform(state: GameState, action: Action): GameState {
  switch (action.type) {
    case "move":
      return applyMove(state, action.move, action.elapsed ?? 0);
    case "resign":
      return resign(state);
    case "timeout":
      return timeout(state);
  }
}

export function performOn(session: Session, action: Action): Session {
  const next = perform(current(session), action);
  return { ...session, timeline: [...session.timeline, next], actions: [...session.actions, action] };
}

export function buildSession(seats: Seat[], timeControl: TimeControl | null, actions: Action[]): Session {
  let s = startSession(seats, timeControl);
  for (const a of actions) s = performOn(s, a);
  return s;
}

/** Positions you can undo back to: the latest earlier one where a human is on move. */
export function undoTarget(s: Session): number | null {
  if (!s.seats.some((x) => !isBot(x))) return null;
  for (let i = s.timeline.length - 2; i >= 0; i--) {
    const st = s.timeline[i];
    if (!isBot(s.seats[st.turn])) return i;
  }
  return null;
}

export function sessionReducer(s: Session | null, ev: SessionEvent): Session | null {
  if (ev.type === "start") return startSession(ev.seats, ev.timeControl);
  if (!s) return s;
  const cur = current(s);
  switch (ev.type) {
    case "act": {
      // Ignore stale requests (e.g. a bot finishing after an undo).
      if (ev.expect !== cur || cur.result) return s;
      try {
        return performOn(s, ev.action);
      } catch {
        return s;
      }
    }
    case "undo": {
      const target = undoTarget(s);
      if (target === null) return s;
      return { ...s, timeline: s.timeline.slice(0, target + 1), actions: s.actions.slice(0, target) };
    }
  }
}

// ─── Persistence: store seats + actions and replay them on load ─────────────

const KEY = "3todie:game:v1";

interface Saved {
  seats: Seat[];
  timeControl?: TimeControl | null;
  actions: Action[];
}

export function persistSession(s: Session | null) {
  if (!s) {
    remove(KEY);
    return;
  }
  save(KEY, { seats: s.seats, timeControl: s.timeControl, actions: s.actions } satisfies Saved);
}

function validSeats(x: unknown): x is Seat[] {
  return (
    Array.isArray(x) &&
    x.length === 4 &&
    x.every(
      (s) =>
        s &&
        typeof s.name === "string" &&
        (s.kind === "human" || s.kind === "easy" || s.kind === "hard"),
    )
  );
}

export function validTimeControl(x: unknown): TimeControl | null {
  if (!x || typeof x !== "object") return null;
  const { initial, increment } = x as TimeControl;
  return Number.isFinite(initial) && initial > 0 && Number.isFinite(increment) && increment >= 0
    ? { initial, increment }
    : null;
}

export function restoreSession(): Session | null {
  const saved = load<Saved>(KEY);
  if (!saved || !validSeats(saved.seats) || !Array.isArray(saved.actions)) return null;
  try {
    return buildSession(saved.seats, validTimeControl(saved.timeControl), saved.actions);
  } catch {
    remove(KEY);
    return null;
  }
}
