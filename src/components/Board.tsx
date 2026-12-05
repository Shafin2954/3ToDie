import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { type Player, PLAYERS, SIZE, SQUARES, VALID, colOf, rowOf } from "../engine/board";
import {
  type GameState,
  type Move,
  type PromotionType,
  findKing,
  isInCheck,
  legalMovesFrom,
} from "../engine/rules";
import { PLAYER_META, type Seat } from "../game/players";
import { CornerCard } from "./CornerCard";
import { screenPos } from "../game/view";
import { PieceIcon } from "./PieceIcon";

interface Props {
  state: GameState;
  seats: Seat[];
  view: Player;
  /** True when the player on move is a human at this device. */
  interactive: boolean;
  thinking: boolean;
  offline?: boolean[];
  clocks?: number[] | null;
  onMove: (move: Move) => void;
}

interface Drag {
  pointerId: number;
  from: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  /** The square was already selected before this press (a second click deselects it). */
  wasSelected: boolean;
  size: number;
}

const FILES = "abcdefghijklmn";

/** Screen positions of the cross's outer corners, which get rounded. */
const ROUNDED: Record<string, string> = {
  "0,3": "rtl", "0,10": "rtr", "3,0": "rtl arm", "3,13": "rtr arm",
  "10,0": "rbl arm", "10,13": "rbr arm", "13,3": "rbl", "13,10": "rbr",
};

function squareFromPoint(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-sq]");
  if (!el) return null;
  const sq = Number(el.dataset.sq);
  return Number.isInteger(sq) ? sq : null;
}

export function Board({ state, seats, view, interactive, thinking, offline, clocks, onMove }: Props) {

  // Selection belongs to a specific position, so it clears itself whenever the position changes.
  const [sel, setSel] = useState<{ state: GameState; sq: number } | null>(null);
  const selected = sel && sel.state === state && interactive ? sel.sq : null;
  const [drag, setDrag] = useState<Drag | null>(null);
  const activeDrag = drag && selected === drag.from ? drag : null;
  const [promo, setPromo] = useState<{ state: GameState; from: number; to: number } | null>(null);
  const activePromo = promo && promo.state === state && interactive ? promo : null;
  const [instant, setInstant] = useState<{ id: number; ply: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPromo(null);
      setSel(null);
      setDrag(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const targets = useMemo(() => {
    const map = new Map<number, Move[]>();
    if (selected === null) return map;
    for (const m of legalMovesFrom(state, selected)) {
      const list = map.get(m.to);
      if (list) list.push(m);
      else map.set(m.to, [m]);
    }
    return map;
  }, [state, selected]);

  const checkedKings = useMemo(() => {
    const set = new Set<number>();
    for (const p of PLAYERS) {
      if (state.alive[p] && isInCheck(state, p)) set.add(findKing(state.board, p));
    }
    return set;
  }, [state]);


  const ownPiece = (sq: number) => {
    const pc = state.board[sq];
    return !!pc && pc.owner === state.turn && state.alive[pc.owner];
  };

  function tryMove(from: number, to: number, viaDrag: boolean): boolean {
    const options = targets.get(to);
    if (!options || selected !== from) return false;
    if (options.length > 1 && options[0].promotion) {
      armed.current = null;
      setPromo({ state, from, to });
      return true;
    }
    const pc = state.board[from];
    if (viaDrag && pc) setInstant({ id: pc.id, ply: state.history.length + 1 });
    setSel(null);
    onMove(options[0]);
    return true;
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!interactive || activePromo) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const sq = squareFromPoint(e.clientX, e.clientY);
    if (sq === null) {
      setSel(null);
      return;
    }
    if (selected !== null && targets.has(sq)) {
      tryMove(selected, sq, false);
      return;
    }
    if (ownPiece(sq)) {
      e.preventDefault();
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-sq]");
      const size = el ? el.getBoundingClientRect().width : 48;
      setSel({ state, sq });
      setDrag({
        pointerId: e.pointerId,
        from: sq,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        wasSelected: selected === sq,
        size,
      });
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort */
      }
      return;
    }
    setSel(null);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    setDrag(null);
    if (cancelled) return;
    if (d.moved) {
      const sq = squareFromPoint(e.clientX, e.clientY);
      if (sq !== null && sq !== d.from) tryMove(d.from, sq, true);
    } else if (d.wasSelected) {
      setSel(null);
    }
  }

  // The tap that opens the picker can finish (pointerup → click) on top of the
  // picker that just appeared. Only act on presses that *started* on a picker button;
  // keyboard activation (click with detail 0) is always allowed.
  const armed = useRef<string | null>(null);
  const pickerPress = (key: string, action: () => void) => ({
    onPointerDown: () => {
      armed.current = key;
    },
    onClick: (e: React.MouseEvent) => {
      const fromKeyboard = e.detail === 0;
      if (!fromKeyboard && armed.current !== key) return;
      armed.current = null;
      action();
    },
  });

  function choosePromotion(type: PromotionType) {
    if (!activePromo) return;
    const move = targets.get(activePromo.to)?.find((m) => m.promotion === type);
    setPromo(null);
    setSel(null);
    if (move) onMove(move);
  }

  const turnColor = PLAYER_META[state.turn].color;

  return (
    <div className="board-wrap" style={{ "--turn": turnColor } as CSSProperties}>
      <div
        className={`board${interactive ? " is-interactive" : ""}${activeDrag?.moved ? " is-dragging" : ""}`}
        data-view={view}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, false)}
        onPointerCancel={(e) => endDrag(e, true)}
        // The board works purely with pointer events. Cancelling touchend stops the browser's
        // follow-up "click", which could otherwise land on a dialog that a tap just opened
        // (promotion picker, game over).
        onTouchEnd={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
        role="group"
        aria-label="Four-player chess board"
      >
        <div className="squares">
          {Array.from({ length: SQUARES }, (_, sq) => {
            if (!VALID[sq]) return null;
            const r = rowOf(sq);
            const c = colOf(sq);
            const [sr, scol] = screenPos(r, c, view);
            const light = (r + c) % 2 === 0;
            const isLast = state.lastMove && (state.lastMove.from === sq || state.lastMove.to === sq);
            const target = targets.has(sq);
            const occupied = !!state.board[sq];
            const showRank = c === (r >= 3 && r <= 10 ? 0 : 3);
            const showFile = r === (c >= 3 && c <= 10 ? 13 : 10);
            return (
              <div
                key={sq}
                data-sq={sq}
                className={[
                  "sq",
                  light ? "light" : "dark",
                  ownPiece(sq) && interactive ? "own" : "",
                  target ? "target" : "",
                  ROUNDED[`${sr},${scol}`] ?? "",
                ].join(" ")}
                style={{ gridRow: sr + 1, gridColumn: scol + 1 }}
              >
                {isLast && (
                  <span className="sq-last" />
                )}
                {selected === sq && <span className="sq-selected" />}
                {checkedKings.has(sq) && <span className="sq-check" />}
                {target && <span className={occupied ? "sq-capture" : "sq-dot"} />}
                {showRank && <span className="coord rank">{SIZE - r}</span>}
                {showFile && <span className="coord file">{FILES[c]}</span>}
              </div>
            );
          })}
        </div>

        {/* Every army promotes on crossing the centre line; the dot marks where those lines meet. */}
        <span className="promo-dot" aria-hidden="true" />

        <div className="pieces" aria-hidden="true">
          {state.board.map((pc, sq) => {
            if (!pc) return null;
            const dead = !state.alive[pc.owner];
            const dragging = activeDrag?.moved && activeDrag.from === sq;
            const noAnim = instant && instant.id === pc.id && instant.ply === state.history.length;
            const [sr, scol] = screenPos(rowOf(sq), colOf(sq), view);
            return (
              <div
                key={pc.id}
                className={`piece${dead ? " dead" : ""}${dragging ? " lifted" : ""}${noAnim ? " no-anim" : ""}`}
                data-piece-sq={sq}
                style={{ transform: `translate(${scol * 100}%, ${sr * 100}%)` }}
              >
                <div className="piece-inner">
                  <PieceIcon type={pc.type} player={pc.owner} dead={dead} />
                </div>
              </div>
            );
          })}
        </div>

        {PLAYERS.map((p) => (
          <CornerCard
            key={p}
            player={p}
            seat={seats[p]}
            state={state}
            inCheck={state.alive[p] && checkedKings.has(findKing(state.board, p))}
            thinking={thinking && state.turn === p && !state.result}
            offline={!!offline?.[p]}
            clock={clocks ? clocks[p] : null}
            view={view}
          />
        ))}
      </div>

      {activeDrag?.moved && state.board[activeDrag.from] && (
        <div
          className="drag-ghost"
          style={{
            width: activeDrag.size * 1.12,
            height: activeDrag.size * 1.12,
            transform: `translate(${activeDrag.x}px, ${activeDrag.y}px) translate(-50%, -50%)`,
          }}
        >
          <PieceIcon type={state.board[activeDrag.from]!.type} player={state.board[activeDrag.from]!.owner} />
        </div>
      )}

      {activePromo && (
        <div className="promo-scrim" onPointerDown={() => setPromo(null)}>
          <div
            className="promo"
            role="dialog"
            aria-label="Choose a promotion piece"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <p className="promo-title">Promote to</p>
            <div className="promo-options">
              {(["Q", "R", "B", "N"] as PromotionType[]).map((t) => (
                <button key={t} type="button" className="promo-btn" {...pickerPress(t, () => choosePromotion(t))}>
                  <PieceIcon type={t} player={state.turn} onDark />
                  <span>{{ Q: "Queen", R: "Rook", B: "Bishop", N: "Knight" }[t]}</span>
                </button>
              ))}
            </div>
            <button type="button" className="promo-cancel" {...pickerPress("cancel", () => setPromo(null))}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

