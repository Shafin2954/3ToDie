import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { type GameState, type MoveRecord, isInCheck } from "../engine/rules";
import { PLAYER_META, type Seat, isBot, seatName } from "../game/players";
import { LOW_TIME_MS, formatClock } from "../game/clock";
import { FlagIcon, PauseIcon, PlayIcon, RotateIcon, UndoIcon } from "./Icons";

interface Props {
  state: GameState;
  seats: Seat[];
  undo?: { can: boolean; run: () => void };
  canResign: boolean;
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
  cells: (MoveRecord | null)[];
}

function toRows(history: MoveRecord[]): Row[] {
  const rows: Row[] = [];
  let last = -1;
  for (const rec of history) {
    if (rows.length === 0 || rec.player <= last) {
      rows.push({ n: rows.length + 1, cells: [null, null, null, null] });
    }
    rows[rows.length - 1].cells[rec.player] = rec;
    last = rec.player;
  }
  return rows;
}

function headline(state: GameState, seats: Seat[], paused: boolean): { title: string; sub: string; color: string } {
  if (state.result?.kind === "win") {
    const w = state.result.winner;
    return { title: `${seatName(seats, w)} wins`, sub: "Last king standing", color: PLAYER_META[w].color };
  }
  if (state.result?.kind === "draw") {
    return { title: "Draw", sub: `By ${state.result.reason}`, color: "var(--text-2)" };
  }
  const p = state.turn;
  const check = isInCheck(state, p);
  const seat = seats[p];
  if (paused) return { title: "Paused", sub: `${seatName(seats, p)} is next to move`, color: PLAYER_META[p].color };
  return {
    title: isBot(seat) ? `${seatName(seats, p)} is thinking` : `${seatName(seats, p)} to move`,
    sub: check ? "In check — protect the king" : `${PLAYER_META[p].label} · ${isBot(seat) ? `bot (${seat.kind})` : "player"}`,
    color: PLAYER_META[p].color,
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

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rows.length, state.history.length]);

  useEffect(() => {
    if (!confirmFor) return;
    const t = window.setTimeout(() => setConfirmFor(null), 3500);
    return () => window.clearTimeout(t);
  }, [confirmFor]);

  return (
    <aside className="sidebar">
      <section className={`status${check ? " is-check" : ""}`} style={{ "--pc": h.color } as CSSProperties}>
        <span className="status-bar" />
        <div>
          <h2 className="status-title">{h.title}</h2>
          <p className="status-sub">{h.sub}</p>
        </div>
      </section>

      <section className="standings" aria-label="Scores">
        {PLAYERS.map((p) => (
          <Standing key={p} p={p} state={state} seats={seats} offline={!!props.offline?.[p]} clock={props.clocks ? props.clocks[p] : null} />
        ))}
      </section>

      <section className="moves">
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
            <p className="moves-empty">Moves will appear here. White opens.</p>
          ) : (
            rows.map((row, i) => (
              <div key={row.n} className={`moves-row${i === rows.length - 1 ? " latest" : ""}`}>
                <span className="moves-n">{row.n}</span>
                {row.cells.map((rec, p) => (
                  <span key={p} className="moves-cell">
                    {rec ? rec.san : ""}
                  </span>
                ))}
              </div>
            ))
          )}
        </div>
      </section>

      {props.extra}

      <section className={`controls${props.undo ? "" : " two"}`}>
        {props.undo && (
          <button type="button" className="btn" onClick={props.undo.run} disabled={!props.undo.can}>
            <UndoIcon />
            Undo
          </button>
        )}
        {props.allBots ? (
          <button type="button" className="btn" onClick={props.onTogglePause} disabled={!!state.result}>
            {props.paused ? <PlayIcon /> : <PauseIcon />}
            {props.paused ? "Resume" : "Pause"}
          </button>
        ) : (
          <button
            type="button"
            className={`btn${isConfirming ? " btn-danger" : ""}`}
            disabled={!props.canResign}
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
      <span className="standing-dot" />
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
