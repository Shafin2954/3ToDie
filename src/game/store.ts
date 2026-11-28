import type { Player } from "../engine/board";
import { type GameState, type Move, applyMove, newGame, resign } from "../engine/rules";
import { type Seat, isBot } from "./players";
import { load, remove, save } from "./storage";

export type Action = { type: "move"; move: Move } | { type: "resign" };

export interface Session {
  seats: Seat[];
  /** Every position of the game so far; the last entry is the current one. */
  timeline: GameState[];
  /** The actions that produced the timeline (timeline.length === actions.length + 1). */
  actions: Action[];
}

export type SessionEvent =
  | { type: "start"; seats: Seat[] }
  | { type: "move"; move: Move; expect: GameState }
  | { type: "resign"; expect: GameState }
  | { type: "undo" };

export const current = (s: Session) => s.timeline[s.timeline.length - 1];

export function startSession(seats: Seat[]): Session {
  return { seats: seats.map((x) => ({ ...x })), timeline: [newGame()], actions: [] };
}

function perform(state: GameState, action: Action): GameState {
  return action.type === "move" ? applyMove(state, action.move) : resign(state);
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
  if (ev.type === "start") return startSession(ev.seats);
  if (!s) return s;
  const cur = current(s);
  switch (ev.type) {
    case "move":
    case "resign": {
      // Ignore stale requests (e.g. a bot finishing after an undo).
      if (ev.expect !== cur || cur.result) return s;
      const action: Action = ev.type === "move" ? { type: "move", move: ev.move } : { type: "resign" };
      let next: GameState;
      try {
        next = perform(cur, action);
      } catch {
        return s;
      }
      return { ...s, timeline: [...s.timeline, next], actions: [...s.actions, action] };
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
  actions: Action[];
}

export function persistSession(s: Session | null) {
  if (!s) {
    remove(KEY);
    return;
  }
  save(KEY, { seats: s.seats, actions: s.actions } satisfies Saved);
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

export function restoreSession(): Session | null {
  const saved = load<Saved>(KEY);
  if (!saved || !validSeats(saved.seats) || !Array.isArray(saved.actions)) return null;
  try {
    let s = startSession(saved.seats);
    for (const a of saved.actions) {
      const next = perform(current(s), a);
      s = { ...s, timeline: [...s.timeline, next], actions: [...s.actions, a] };
    }
    return s;
  } catch {
    remove(KEY);
    return null;
  }
}

/** Which player the board should be oriented towards. */
export function preferredView(s: Session, autoRotate: boolean, fallback: Player): Player {
  const humans = s.seats.map((x, i) => (isBot(x) ? -1 : i)).filter((i) => i >= 0) as Player[];
  const cur = current(s);
  if (humans.length === 1) return humans[0];
  if (humans.length === 0) return fallback;
  if (!autoRotate) return fallback;
  return isBot(s.seats[cur.turn]) || cur.result ? fallback : cur.turn;
}
