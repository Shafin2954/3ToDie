import type { CSSProperties } from "react";
import { type Player, SIZE } from "../engine/board";
import type { GameState } from "../engine/rules";
import { PLAYER_META, type Seat, displayName, isBot } from "../game/players";
import { LOW_TIME_MS, formatClock } from "../game/clock";
import { PieceIcon } from "./PieceIcon";

const pct = (n: number) => `${(n * 100) / SIZE}%`;

/** Each player's card sits in the cut-out corner on their left-hand side (unrotated board space). */
const CORNER: Record<Player, { top: string; left: string }> = {
  0: { top: pct(11), left: pct(0) },
  1: { top: pct(0), left: pct(0) },
  2: { top: pct(0), left: pct(11) },
  3: { top: pct(11), left: pct(11) },
};

const REASON: Record<string, string> = {
  checkmate: "Checkmated",
  stalemate: "Stalemated",
  resigned: "Resigned",
  "king captured": "King captured",
  "timed out": "Out of time",
};

interface Props {
  player: Player;
  seat: Seat;
  state: GameState;
  inCheck: boolean;
  thinking: boolean;
  offline?: boolean;
  clock?: number | null;
}

export function CornerCard({ player, seat, state, inCheck, thinking, offline, clock }: Props) {
  const meta = PLAYER_META[player];
  const out = state.eliminations.find((e) => e.player === player);
  const winner = state.result?.kind === "win" && state.result.winner === player;
  const onMove = !state.result && state.turn === player;

  let status: string;
  let tone = "";
  if (winner) {
    status = "Winner";
    tone = "win";
  } else if (out) {
    status = REASON[out.reason];
    tone = "out";
  } else if (state.result) {
    status = "Draw";
  } else if (offline) {
    status = "Disconnected";
    tone = "out";
  } else if (inCheck) {
    status = onMove ? "In check — move!" : "In check";
    tone = "check";
  } else if (onMove) {
    status = thinking ? "Thinking" : "To move";
    tone = "move";
  } else {
    status = isBot(seat) ? `Bot · ${seat.kind}` : "Player";
  }

  const name = displayName(seat, player);

  return (
    <div
      className={`corner${onMove ? " on-move" : ""}${out ? " is-out" : ""}${winner ? " is-winner" : ""}`}
      data-player={player}
      style={{ ...CORNER[player], "--pc": meta.color, "--pc-ink": meta.text, "--pc-text": meta.textColor } as CSSProperties}
    >
      <div className="corner-inner">
        <div className="corner-avatar">
          <PieceIcon type="K" player={player} dead={!!out} onDark />
        </div>
        <div className="corner-name" title={name}>
          {name}
        </div>
        {clock !== null && clock !== undefined && !out && (
          <div className={`corner-clock${onMove ? " running" : ""}${clock < LOW_TIME_MS ? " low" : ""}`}>
            {formatClock(clock)}
          </div>
        )}
        <div className="corner-score">
          <span className="num">{state.scores[player]}</span>
          <span className="pts">pts</span>
        </div>
        <div className={`corner-status ${tone}`}>
          {tone === "move" && <span className="pulse" />}
          {status}
          {thinking && (
            <span className="dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
