import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import type { Player } from "../engine/board";
import { type EndReason, type GameState, standings } from "../engine/rules";
import { PLAYER_META, type Seat, seatName } from "../game/players";
import { CloseIcon } from "./Icons";
import { PieceIcon } from "./PieceIcon";

function Modal({
  onClose,
  label,
  children,
  className = "",
}: {
  onClose: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
        {children}
      </div>
    </div>
  );
}

const REASON: Record<string, string> = {
  checkmate: "checkmated",
  stalemate: "stalemated",
  resigned: "resigned",
  "king captured": "king captured",
  "timed out": "out of time",
};

const END_TEXT: Record<EndReason, string> = {
  "three players out": "game ended when three players were out",
  "fifty-move rule": "drawn by the fifty-move rule",
  "insufficient material": "drawn — only kings left",
  "win claimed": "win claimed with a 21-point lead",
};

const ORDINAL = ["1st", "2nd", "3rd", "4th"];

export function GameOverDialog({
  state,
  seats,
  onClose,
  onRematch,
  onNewSetup,
  newSetupLabel = "New setup",
  note,
}: {
  state: GameState;
  seats: Seat[];
  onClose: () => void;
  onRematch?: () => void;
  onNewSetup: () => void;
  newSetupLabel?: string;
  note?: string;
}) {
  const result = state.result!;
  // Placings are by points; ties go to whoever survived longer.
  const order: Player[] = standings(state);
  const topScore = state.scores[order[0]];
  const drawn = order.filter((p) => state.alive[p] && state.scores[p] === topScore);
  const winner = result.kind === "win" ? result.winner : null;
  const color = winner !== null ? PLAYER_META[winner].color : "var(--text-2)";

  return (
    <Modal onClose={onClose} label="Game over" className="gameover">
      <div className="gameover-crown" style={{ "--pc": color } as CSSProperties}>
        {winner !== null ? (
          <PieceIcon type="K" player={winner} onDark />
        ) : (
          <div className="draw-kings">
            {drawn.map((p) => (
              <PieceIcon key={p} type="K" player={p} onDark />
            ))}
          </div>
        )}
      </div>
      <p className="eyebrow">Game over</p>
      <h2 className="gameover-title">
        {winner !== null ? (
          <>
            <span style={{ color: PLAYER_META[winner].textColor }}>{seatName(seats, winner)}</span> wins
          </>
        ) : (
          "It's a draw"
        )}
      </h2>
      <p className="gameover-sub">
        {result.kind === "win"
          ? `Most points · ${END_TEXT[result.reason]} after ${state.history.length} moves.`
          : `Level on points · ${END_TEXT[result.reason]}.`}
      </p>
      <ol className="placings">
        {order.map((p, i) => {
          const elim = state.eliminations.find((e) => e.player === p);
          const place = result.kind === "draw" && drawn.includes(p) ? "=" : ORDINAL[i];
          return (
            <li key={p} style={{ "--pc": PLAYER_META[p].color } as CSSProperties}>
              <span className="placing-rank">{place}</span>
              <span className="standing-dot" />
              <span className="placing-name">{seatName(seats, p)}</span>
              <span className="placing-note">{elim ? REASON[elim.reason] : winner === p ? "winner" : "survived"}</span>
              <span className="placing-score">{state.scores[p]}</span>
            </li>
          );
        })}
      </ol>
      {note && <p className="gameover-note">{note}</p>}
      <div className="modal-actions">
        {onRematch && (
          <button type="button" className="btn btn-primary" onClick={onRematch}>
            Rematch
          </button>
        )}
        <button type="button" className={`btn${onRematch ? "" : " btn-primary"}`} onClick={onNewSetup}>
          {newSetupLabel}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          View board
        </button>
      </div>
    </Modal>
  );
}

export function RulesDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} label="How to play" className="rules">
      <p className="eyebrow">How to play</p>
      <h2 className="rules-title">The rules, briefly</h2>
      <div className="rules-grid">
        <section>
          <h3>The board</h3>
          <p>
            Fourteen squares across with the corners cut away — 160 squares in all.{" "}
            {PLAYER_META.slice(0, 3).map((m) => m.label).join(", ")} and {PLAYER_META[3].label} each start on
            their own arm and move in clockwise order, {PLAYER_META[0].label} first.
          </p>
        </section>
        <section>
          <h3>Pieces</h3>
          <p>
            Every piece moves as in classic chess. Pawns march away from their owner and promote on
            reaching the <strong>8th rank</strong> — just past the centre of the board, marked by the dot
            in the middle.
          </p>
        </section>
        <section>
          <h3>Check &amp; mate</h3>
          <p>
            You may never leave your king attacked by anyone. If your turn arrives and you have no
            legal move, you are out — <strong>checkmated</strong> if in check, otherwise{" "}
            <strong>stalemated</strong>. An exposed king can be captured outright.
          </p>
        </section>
        <section>
          <h3>Grey pieces</h3>
          <p>
            When a player is knocked out or resigns, their army turns grey. Grey pieces never move or
            attack, but they block lines and can be captured for no points.
          </p>
        </section>
        <section>
          <h3>Scoring</h3>
          <p>
            Pawn 1 · Knight 3 · Bishop 5 · Rook 5 · Queen 9 · promoted pieces 1. Checkmating or
            capturing a king earns 20; being stalemated earns the stalemated player 20. Checking two
            kings with one move earns 5 (1 with a queen), three kings 20 (5 with a queen).
          </p>
        </section>
        <section>
          <h3>Winning</h3>
          <p>
            <strong>Most points wins</strong> (chess.com Free-for-All rules). The game ends when three
            players are out. With two left, a player 21+ points ahead can <strong>claim the win</strong>
            (the other gets 20). Fifty moves each without a capture or pawn move, or only kings left,
            ends the game and gives every remaining player 10. Ties go to whoever survived longer.
            Castling works as usual; there is no en passant.
          </p>
        </section>
        <section>
          <h3>Clocks</h3>
          <p>
            Timed games give everyone the same bank of time plus a bonus after each move (3 | 2 means
            three minutes, two seconds a move). Run out and you&apos;re out — your army turns grey.
          </p>
        </section>
      </div>
      <p className="rules-tip">
        Tip: click a piece to see its moves, or drag it. Press <kbd>Esc</kbd> to deselect.
      </p>
      <p className="rules-credit">
        Piece artwork by Colin M.L. Burnett, used under the{" "}
        <a href="./cburnett-pieces-license.txt" target="_blank" rel="noreferrer">
          BSD license
        </a>
        .
      </p>
    </Modal>
  );
}

export interface Toast {
  id: number;
  text: string;
  color: string;
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast" style={{ "--pc": t.color } as CSSProperties}>
          <span className="standing-dot" />
          {t.text}
        </div>
      ))}
    </div>
  );
}
