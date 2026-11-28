import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { chooseMove } from "../engine/bot";
import { type GameState, type Move, isInCheck } from "../engine/rules";
import { PLAYER_META, isBot, seatName } from "../game/players";
import { playSound } from "../game/sound";
import { type Action, type Session, current } from "../game/store";
import { Board } from "./Board";
import { GameOverDialog, type Toast, Toasts } from "./Dialogs";
import { Sidebar } from "./Sidebar";

const BOT_DELAY_MS = 650;

const REASON_TEXT: Record<string, string> = {
  checkmate: "is checkmated",
  stalemate: "is stalemated",
  resigned: "resigns",
  "king captured": "loses their king",
};

export interface Prefs {
  sound: boolean;
  autoRotate: boolean;
}

interface Props {
  session: Session;
  /** Seats this device may move for. */
  mine: (p: Player) => boolean;
  /** Whether this device runs the bots (local play, or the online host). */
  runBots: boolean;
  submit: (action: Action, expect: GameState) => void;
  undo?: { can: boolean; run: () => void };
  /** Seats whose online player has dropped. */
  offline?: boolean[];
  prefs: Prefs;
  setPrefs: (fn: (p: Prefs) => Prefs) => void;
  sidebarExtra?: ReactNode;
  banner?: ReactNode;
  /** Sound + tab-title nudge when it becomes your turn (online play). */
  notifyTurn?: boolean;
  gameOver: { onRematch?: () => void; onNewSetup: () => void; newSetupLabel?: string; note?: string };
}

export function GameView(props: Props) {
  const { session, mine, prefs, setPrefs } = props;
  const state = current(session);
  const seats = session.seats;

  const [manualView, setManualView] = useState<Player>(() => PLAYERS.find(mine) ?? 0);
  const [paused, setPaused] = useState(false);
  const [overDismissed, setOverDismissed] = useState<GameState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const myPlayers = PLAYERS.filter(mine);
  const humanTurn = !state.result && mine(state.turn) && !isBot(seats[state.turn]);
  const allBots = seats.every(isBot);
  const botTurn = !state.result && isBot(seats[state.turn]);

  // ── Orientation: face my seat; with several local seats, follow the player on move.
  const lastAutoView = useRef<Player>(manualView);
  let view: Player = manualView;
  if (prefs.autoRotate) {
    if (myPlayers.length === 1) view = myPlayers[0];
    else if (myPlayers.length > 1 && humanTurn) view = state.turn;
    else view = lastAutoView.current;
    lastAutoView.current = view;
  }

  // ── Bots ────────────────────────────────────────────────────────────────
  const { runBots, submit } = props;
  useEffect(() => {
    if (!runBots || state.result) return;
    const seat = seats[state.turn];
    if (!isBot(seat) || (allBots && paused)) return;
    const timer = window.setTimeout(() => {
      const move = chooseMove(state, seat.kind === "hard" ? "hard" : "easy");
      if (move) submit({ type: "move", move }, state);
    }, BOT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [runBots, state, seats, allBots, paused, submit]);

  // ── Sound, toasts and turn nudges ───────────────────────────────────────
  const pushToast = useCallback((text: string, color: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, text, color }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const prevState = useRef<GameState | null>(null);
  useEffect(() => {
    const prev = prevState.current;
    prevState.current = state;
    if (!prev || state.history.length !== prev.history.length + 1) return;
    const rec = state.history[state.history.length - 1];
    const newElims = state.eliminations.slice(prev.eliminations.length);
    for (const e of newElims) {
      const by = e.by !== null && e.reason !== "stalemate" ? ` by ${seatName(seats, e.by)}` : "";
      pushToast(`${seatName(seats, e.player)} ${REASON_TEXT[e.reason]}${by}`, PLAYER_META[e.player].color);
    }
    if (!prefs.sound) return;
    if (state.result) playSound("win");
    else if (newElims.length) playSound("out");
    else if (PLAYERS.some((p) => state.alive[p] && isInCheck(state, p))) playSound("check");
    else playSound(rec.captured ? "capture" : "move");
  }, [state, seats, prefs.sound, pushToast]);

  const myTurnNow = humanTurn && !!props.notifyTurn;
  useEffect(() => {
    if (!myTurnNow) return;
    const base = document.title;
    document.title = "● Your move · 3ToDie";
    return () => {
      document.title = base.startsWith("●") ? "3ToDie · Four-player chess" : base;
    };
  }, [myTurnNow]);

  const onMove = useCallback((move: Move) => submit({ type: "move", move }, state), [submit, state]);

  const rotate = () => {
    setManualView(((view + 1) % 4) as Player);
    setPrefs((p) => ({ ...p, autoRotate: false }));
  };

  const toggleAutoRotate = () => {
    setManualView(view);
    setPrefs((p) => ({ ...p, autoRotate: !p.autoRotate }));
  };

  return (
    <main className="main main-game">
      {props.banner}
      <Board
        state={state}
        seats={seats}
        view={view}
        interactive={humanTurn}
        thinking={botTurn && !(allBots && paused)}
        offline={props.offline}
        onMove={onMove}
      />
      <Sidebar
        state={state}
        seats={seats}
        undo={props.undo}
        canResign={humanTurn}
        allBots={allBots && props.runBots}
        paused={paused}
        autoRotate={prefs.autoRotate}
        showAutoRotate={myPlayers.length > 1}
        offline={props.offline}
        extra={props.sidebarExtra}
        onResign={() => submit({ type: "resign" }, state)}
        onRotate={rotate}
        onToggleAutoRotate={toggleAutoRotate}
        onTogglePause={() => setPaused((p) => !p)}
      />
      {state.result && overDismissed !== state && (
        <GameOverDialog
          state={state}
          seats={seats}
          onClose={() => setOverDismissed(state)}
          onRematch={props.gameOver.onRematch}
          onNewSetup={props.gameOver.onNewSetup}
          newSetupLabel={props.gameOver.newSetupLabel}
          note={props.gameOver.note}
        />
      )}
      <Toasts toasts={toasts} />
    </main>
  );
}
