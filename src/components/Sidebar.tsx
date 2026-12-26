import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { type GameState, type MoveRecord, isInCheck } from "../engine/rules";
import { PLAYER_META, type Seat, isBot, seatName } from "../game/players";
import { LOW_TIME_MS, formatClock } from "../game/clock";
import { ChevronIcon, FlagIcon, PauseIcon, PlayIcon, RotateIcon } from "./Icons";

interface Props {
  state: GameState;
  seats: Seat[];
  review: {
    reviewing: boolean;
    /** Number of moves played in the position being shown. */
    shownPly: number;
    totalPly: number;
    canBack: boolean;
    canForward: boolean;
    onBack: () => void;
    onForward: () => void;
    onLive: () => void;
    onJump: (recordIndex: number) => void;
  };
  selfClock: SelfClockData | null;
  canResign: boolean;
  /** The player on move here may end the game with a 21+ point lead. */
  canClaim: boolean;
  onClaim: () => void;
  allBots: boolean;
  paused: boolean;
  autoRotate: boolean;
  showAutoRotate: boolean;
  offline?: boolean[];
  extra?: ReactNode;
  clocks?: number[] | null;
  onResign: () => void;
  onRotate: () => void;
  onToggleAutoRotate: () => void;
  onTogglePause: () => void;
}

interface Row {
  n: number;
  /** Each cell holds a move and its index in the game history. */
  cells: ({ rec: MoveRecord; i: number } | null)[];
}

function toRows(history: MoveRecord[]): Row[] {
  const rows: Row[] = [];
  let last = -1;
  history.forEach((rec, i) => {
    if (rows.length === 0 || rec.player <= last) {
      rows.push({ n: rows.length + 1, cells: [null, null, null, null] });
    }
    rows[rows.length - 1].cells[rec.player] = { rec, i };
    last = rec.player;
  });
  return rows;
}

function headline(state: GameState, seats: Seat[], paused: boolean): { title: string; sub: string; color: string; ink: string } {
  if (state.result?.kind === "win") {
    const w = state.result.winner;
    return { title: `${seatName(seats, w)} wins`, sub: `Most points · ${state.scores[w]}`, color: PLAYER_META[w].color, ink: PLAYER_META[w].text };
  }
  if (state.result?.kind === "draw") {
    return { title: "Draw", sub: "Level on points", color: "var(--paper)", ink: "var(--ink)" };
  }
  const p = state.turn;
  const check = isInCheck(state, p);
  const seat = seats[p];
  if (paused) return { title: "Paused", sub: `${seatName(seats, p)} is next to move`, color: PLAYER_META[p].color, ink: PLAYER_META[p].text };
  return {
    title: isBot(seat) ? `${seatName(seats, p)} is thinking` : `${seatName(seats, p)} to move`,
    sub: check ? "In check! Protect the king" : `${PLAYER_META[p].label} · ${isBot(seat) ? `bot (${seat.kind})` : "player"}`,
    color: PLAYER_META[p].color,
    ink: PLAYER_META[p].text,
  };
}

export function Sidebar(props: Props) {
  const { state, seats } = props;
  const rows = useMemo(() => toRows(state.history), [state.history]);
  const listRef = useRef<HTMLDivElement>(null);
  // A resign confirmation belongs to one position and expires after a few seconds.
  const [confirmFor, setConfirmFor] = useState<GameState | null>(null);
  const isConfirming = confirmFor === state;
  const h = headline(state, seats, props.allBots && props.paused);
  const check = !state.result && isInCheck(state, state.turn);

  const { review } = props;
  const [tab, setTab] = useState<"moves" | "players">("moves");
  const shownRecord = review.shownPly - 1;

  // Keep the newest move (or the one being reviewed) in view.
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>(".moves-cell.is-shown");
    // Scroll only the move list itself — scrollIntoView would also scroll the page,
    // pulling the board out of view on phones.
    if (review.reviewing && active) {
      const top = active.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + active.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + active.offsetHeight - el.clientHeight;
    } else el.scrollTop = el.scrollHeight;
  }, [rows.length, state.history.length, review.reviewing, review.shownPly, tab]);

  useEffect(() => {
    if (!confirmFor) return;
    const t = window.setTimeout(() => setConfirmFor(null), 3500);
    return () => window.clearTimeout(t);
  }, [confirmFor]);

  const sc = props.selfClock;

  return (
    <aside className="sidebar">
      <section className={`status${check ? " is-check" : ""}`} style={{ "--pc": h.color, "--pc-ink": h.ink } as CSSProperties}>
        <div>
          <h2 className="status-title">{h.title}</h2>
          <p className="status-sub">{h.sub}</p>
        </div>
      </section>

      {sc && <SelfClock clock={sc} className="in-sidebar" />}

      <section className={`review-nav${review.reviewing ? " is-reviewing" : ""}`} aria-label="Step through moves">
        <button
          type="button"
          className="btn btn-icon"
          onClick={review.onBack}
          disabled={!review.canBack}
          aria-label="Previous move"
          title="Previous move (←)"
        >
          <ChevronIcon dir="left" />
        </button>
        <div className="review-label" role="status">
          {review.reviewing ? (
            <>
              <span>
                Move {review.shownPly} of {review.totalPly}
              </span>
              <button type="button" className="link-btn" onClick={review.onLive}>
                Back to game
              </button>
            </>
          ) : (
            <span className="review-live">
              Live{review.totalPly > 0 ? ` · move ${review.totalPly}` : ""}
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn btn-icon"
          onClick={review.onForward}
          disabled={!review.canForward}
          aria-label="Next move"
          title="Next move (→)"
        >
          <ChevronIcon dir="right" />
        </button>
      </section>

      <section className="panel">
        <div className="tabs" role="tablist" aria-label="Game details">
          <button
            type="button"
            role="tab"
            id="tab-moves"
            aria-controls="panel-moves"
            aria-selected={tab === "moves"}
            className={tab === "moves" ? "on" : ""}
            onClick={() => setTab("moves")}
          >
            Moves
          </button>
          <button
            type="button"
            role="tab"
            id="tab-players"
            aria-controls="panel-players"
            aria-selected={tab === "players"}
            className={tab === "players" ? "on" : ""}
            onClick={() => setTab("players")}
          >
            Players
          </button>
        </div>

        {tab === "moves" ? (
          <div className="moves" id="panel-moves" role="tabpanel" aria-labelledby="tab-moves">
            <div className="moves-head">
              <span>#</span>
              {PLAYER_META.map((m) => (
                <span key={m.key} style={{ color: m.textColor }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="moves-list" ref={listRef}>
              {rows.length === 0 ? (
                <p className="moves-empty">Moves will appear here. {PLAYER_META[0].label} opens.</p>
              ) : (
                rows.map((row) => (
                  <div key={row.n} className="moves-row">
                    <span className="moves-n">{row.n}</span>
                    {row.cells.map((cell, p) =>
                      cell ? (
                        <button
                          key={p}
                          type="button"
                          className={`moves-cell${cell.i === shownRecord ? " is-shown" : ""}`}
                          onClick={() => review.onJump(cell.i)}
                          aria-current={cell.i === shownRecord ? "step" : undefined}
                        >
                          {cell.rec.san}
                        </button>
                      ) : (
                        <span key={p} className="moves-cell" />
                      ),
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="players-panel" id="panel-players" role="tabpanel" aria-labelledby="tab-players">
            <div className="standings" aria-label="Scores">
              {PLAYERS.map((p) => (
                <Standing
                  key={p}
                  p={p}
                  state={state}
                  seats={seats}
                  offline={!!props.offline?.[p]}
                  clock={props.clocks ? props.clocks[p] : null}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {props.extra}

      {props.canClaim && !review.reviewing && (
        <button type="button" className="btn btn-claim" onClick={props.onClaim}>
          Claim the win: you lead by 21+
        </button>
      )}

      <section className="controls">
        {props.allBots ? (
          <button type="button" className="btn" onClick={props.onTogglePause} disabled={!!state.result}>
            {props.paused ? <PlayIcon /> : <PauseIcon />}
            {props.paused ? "Resume" : "Pause"}
          </button>
        ) : (
          <button
            type="button"
            className={`btn${isConfirming ? " btn-danger" : ""}`}
            disabled={!props.canResign || review.reviewing}
            onClick={() => {
              if (isConfirming) {
                setConfirmFor(null);
                props.onResign();
              } else {
                setConfirmFor(state);
              }
            }}
          >
            <FlagIcon />
            {isConfirming ? "Confirm?" : "Resign"}
          </button>
        )}
        <button type="button" className="btn" onClick={props.onRotate}>
          <RotateIcon />
          Rotate
        </button>
        {props.showAutoRotate && (
          <label className="toggle">
            <input type="checkbox" checked={props.autoRotate} onChange={props.onToggleAutoRotate} />
            <span className="toggle-track">
              <span className="toggle-thumb" />
            </span>
            Auto-rotate to the player on move
          </label>
        )}
      </section>
    </aside>
  );
}

export interface SelfClockData {
  player: Player;
  ms: number;
  running: boolean;
  label: string;
  /** Below this, the clock shows its low-time state. */
  lowAt: number;
}

/** The big clock for this device's player. Shown in the sidebar on desktop, under the board on phones. */
export function SelfClock({ clock, className }: { clock: SelfClockData; className: string }) {
  return (
    <section
      className={`self-clock ${className}${clock.running ? " running" : ""}${clock.ms < clock.lowAt ? " low" : ""}`}
      aria-label={`${clock.label}: ${formatClock(clock.ms)}`}
    >
      <span className="self-clock-label">{clock.label}</span>
      <span className="self-clock-time">{formatClock(clock.ms)}</span>
    </section>
  );
}

function Standing({
  p,
  state,
  seats,
  offline,
  clock,
}: {
  p: Player;
  state: GameState;
  seats: Seat[];
  offline: boolean;
  clock: number | null;
}) {
  const meta = PLAYER_META[p];
  const out = !state.alive[p];
  const onMove = !state.result && state.turn === p;
  return (
    <div
      className={`standing${out ? " is-out" : ""}${onMove ? " on-move" : ""}`}
      style={{ "--pc": meta.color, "--pc-ink": meta.text } as CSSProperties}
    >
      <span className="dot" />
      <span className="standing-name">{seatName(seats, p)}</span>
      {offline && !out && <span className="standing-flag" title="Disconnected">offline</span>}
      {clock !== null && !out && (
        <span className={`standing-clock${onMove ? " running" : ""}${clock < LOW_TIME_MS ? " low" : ""}`}>
          {formatClock(clock)}
        </span>
      )}
      <span className="standing-score">{state.scores[p]}</span>
    </div>
  );
}
