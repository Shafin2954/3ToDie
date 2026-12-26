import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { chooseMove } from "../engine/bot";
import { type GameState, type Move, canClaimWin, isInCheck } from "../engine/rules";
import { PLAYER_META, isBot, seatName } from "../game/players";
import { buzz, playSound } from "../game/sound";
import { CRITICAL_MS, warnAtMs } from "../game/clock";
import { type Action, type Session, current } from "../game/store";
import { clearTimer, setTimer } from "../net/timers";
import { Board } from "./Board";
import { GameOverDialog, type Toast, Toasts } from "./Dialogs";
import { SelfClock, type SelfClockData, Sidebar } from "./Sidebar";

const BOT_DELAY_MS = 650;

const REASON_TEXT: Record<string, string> = {
  checkmate: "is checkmated",
  stalemate: "is stalemated",
  resigned: "resigns",
  "king captured": "loses their king",
  "timed out": "runs out of time",
};

export interface Prefs {
  sound: boolean;
  autoRotate: boolean;
  /** Colour theme id: board plus army colours (see game/themes). */
  theme?: string;
}

interface Props {
  session: Session;
  /** Seats this device may move for. */
  mine: (p: Player) => boolean;
  /** Whether this device runs the bots (local play, or the online host). */
  runBots: boolean;
  submit: (action: Action, expect: GameState) => void;
  /** Seats whose online player has dropped. */
  offline?: boolean[];
  prefs: Prefs;
  setPrefs: (fn: (p: Prefs) => Prefs) => void;
  sidebarExtra?: ReactNode;
  banner?: ReactNode;
  /** Sound + tab-title nudge when it becomes your turn (online play). */
  notifyTurn?: boolean;
  /** Online: when the current turn began, so a rejoining player sees the right time. */
  turnStart?: number;
  gameOver: { onRematch?: () => void; onNewSetup: () => void; newSetupLabel?: string; note?: string };
  /** Pausing is only offered for local all-bot games. */
  canPause?: boolean;
}

const allBotsLocal = (canPause: boolean | undefined, seats: Session["seats"]) => !!canPause && seats.every(isBot);

export function GameView(props: Props) {
  const { session, mine, prefs, setPrefs } = props;
  const state = current(session);
  const seats = session.seats;

  const [manualView, setManualView] = useState<Player>(() => PLAYERS.find(mine) ?? 0);
  const [paused, setPaused] = useState(false);
  const [overDismissed, setOverDismissed] = useState<GameState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  // ── Clocks: remaining time is stored per turn; this device times the current turn.
  const anchor = useRef<{ state: GameState; start: number }>({ state, start: props.turnStart ?? Date.now() });
  if (anchor.current.state !== state) anchor.current = { state, start: Date.now() };
  const pausedAt = useRef<number | null>(null);
  const clockPaused = paused && allBotsLocal(props.canPause, seats);
  const elapsedNow = () => (pausedAt.current ?? Date.now()) - anchor.current.start;

  useEffect(() => {
    if (clockPaused) {
      pausedAt.current = Date.now();
    } else if (pausedAt.current !== null) {
      anchor.current.start += Date.now() - pausedAt.current;
      pausedAt.current = null;
    }
  }, [clockPaused]);

  const clockLive = !!state.clock && !state.result && !clockPaused;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!clockLive) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 100);
    return () => window.clearInterval(id);
  }, [clockLive]);

  const clocks = state.clock
    ? state.clock.remaining.map((ms, p) => (p === state.turn && !state.result ? Math.max(0, ms - elapsedNow()) : ms))
    : null;

  // ── Review: step back through earlier positions without changing the game.
  // `reviewIdx` is a timeline index; null (or the last index) means "live".
  const [reviewIdx, setReviewIdx] = useState<number | null>(null);
  const lastIdx = session.timeline.length - 1;
  const viewIdx = reviewIdx === null ? lastIdx : Math.min(Math.max(reviewIdx, 0), lastIdx);
  const reviewing = viewIdx < lastIdx;
  const shown = session.timeline[viewIdx];
  const goTo = useCallback(
    (idx: number) => setReviewIdx(idx >= lastIdx ? null : Math.max(0, idx)),
    [lastIdx],
  );
  const stepBack = useCallback(() => goTo(viewIdx - 1), [goTo, viewIdx]);
  const stepForward = useCallback(() => goTo(viewIdx + 1), [goTo, viewIdx]);
  const backToLive = useCallback(() => setReviewIdx(null), []);
  /** Jump to the position right after move record `n` (0-based). */
  const jumpToRecord = useCallback(
    (n: number) => {
      const idx = session.timeline.findIndex((s) => s.history.length === n + 1);
      if (idx >= 0) goTo(idx);
    },
    [session.timeline, goTo],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (document.querySelector(".scrim, .promo-scrim")) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepBack();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepForward();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepBack, stepForward]);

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
    const timer = setTimer(() => {
      if (canClaimWin(state)) {
        submit({ type: "claim" }, state);
        return;
      }
      const move = chooseMove(state, seat.kind === "hard" ? "hard" : "easy");
      if (move) submit({ type: "move", move, elapsed: elapsedNow() }, state);
    }, BOT_DELAY_MS);
    return () => clearTimer(timer);
    // elapsedNow reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runBots, state, seats, allBots, paused, submit]);

  // ── Flag fall: whoever runs the game (local device or online host) calls time.
  useEffect(() => {
    if (!runBots || !clockLive || !state.clock) return;
    const left = state.clock.remaining[state.turn] - elapsedNow();
    const timer = setTimer(() => submit({ type: "timeout" }, state), Math.max(0, left) + 60);
    return () => clearTimer(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runBots, clockLive, state, submit]);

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
    if (!prev || prev === state) return;
    const moved = state.history.length === prev.history.length + 1;
    const sameGame = moved || state.history.length === prev.history.length;
    // Only announce forward steps (a move, resignation or timeout) — not resyncs or resets.
    if (!sameGame || state.eliminations.length < prev.eliminations.length) return;
    const newElims = state.eliminations.slice(prev.eliminations.length);
    if (!moved && newElims.length === 0) return;
    const rec = moved ? state.history[state.history.length - 1] : null;
    for (const e of newElims) {
      const by = e.by !== null && e.reason !== "stalemate" ? ` by ${seatName(seats, e.by)}` : "";
      pushToast(`${seatName(seats, e.player)} ${REASON_TEXT[e.reason]}${by}`, PLAYER_META[e.player].color);
    }
    if (!prefs.sound) return;
    if (state.result) playSound("win");
    else if (newElims.length) playSound("out");
    else if (PLAYERS.some((p) => state.alive[p] && isInCheck(state, p))) playSound("check");
    else if (rec) playSound(rec.captured ? "capture" : "move");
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

  // ── The big centred clock: mine if I hold one seat, otherwise the player on move.
  const selfPlayer: Player | null = myPlayers.length === 1 ? myPlayers[0] : state.result ? null : state.turn;
  const selfClock: SelfClockData | null =
    clocks && selfPlayer !== null && state.alive[selfPlayer] && session.timeControl
      ? {
          player: selfPlayer,
          ms: clocks[selfPlayer],
          running: !state.result && state.turn === selfPlayer && !clockPaused,
          label: myPlayers.length === 1 ? "Your clock" : `${seatName(seats, selfPlayer)} · on move`,
          lowAt: warnAtMs(session.timeControl.initial),
        }
      : null;

  // ── Low-time warnings for this device's players: sound + vibration, once per threshold per turn.
  const warned = useRef<{ state: GameState | null; level: number }>({ state: null, level: 0 });
  if (warned.current.state !== state) warned.current = { state, level: 0 };
  if (clocks && session.timeControl && humanTurn && !reviewing) {
    const left = clocks[state.turn];
    const first = warnAtMs(session.timeControl.initial);
    const level = left <= CRITICAL_MS ? 2 : left <= first ? 1 : 0;
    if (level > warned.current.level) {
      // A turn that *starts* already below a threshold only warns about the most urgent one.
      warned.current.level = level;
      queueMicrotask(() => {
        if (prefs.sound) playSound(level === 2 ? "critical" : "lowtime");
        buzz(level === 2 ? [180, 90, 180, 90, 180] : [220, 120, 220]);
      });
    }
  }

  const onMove = useCallback(
    (move: Move) => submit({ type: "move", move, elapsed: (pausedAt.current ?? Date.now()) - anchor.current.start }, state),
    [submit, state],
  );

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
      <h1 className="sr-only">Four-player chess game</h1>
      {props.banner}
      <Board
        state={shown}
        seats={seats}
        view={view}
        interactive={humanTurn && !reviewing}
        thinking={!reviewing && botTurn && !(allBots && paused)}
        offline={props.offline}
        clocks={clocks}
        onMove={onMove}
      />
      {selfClock && <SelfClock clock={selfClock} className="under-board" />}
      <Sidebar
        state={state}
        seats={seats}
        review={{
          reviewing,
          shownPly: shown.history.length,
          totalPly: state.history.length,
          canBack: viewIdx > 0,
          canForward: reviewing,
          onBack: stepBack,
          onForward: stepForward,
          onLive: backToLive,
          onJump: jumpToRecord,
        }}
        selfClock={selfClock}
        canResign={humanTurn}
        canClaim={humanTurn && canClaimWin(state)}
        onClaim={() => submit({ type: "claim" }, state)}
        allBots={allBots && !!props.canPause}
        clocks={clocks}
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
