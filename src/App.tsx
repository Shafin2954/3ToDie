import { type CSSProperties, useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { type Player, PLAYERS } from "./engine/board";
import type { GameState, TimeControl } from "./engine/rules";
import { GameView, type Prefs } from "./components/GameView";
import { RulesDialog } from "./components/Dialogs";
import { BookIcon, PlusIcon, SoundIcon } from "./components/Icons";
import { ConnectionBanner, Lobby, OnlineHome, RoomPanel } from "./components/Online";
import { Setup, type SetupMode } from "./components/Setup";
import { PLAYER_META, type Seat, applyArmies, defaultSeats, isBot } from "./game/players";
import { DEFAULT_THEME, themeById } from "./game/themes";
import { ThemePicker } from "./components/ThemePicker";
import { load, save } from "./game/storage";
import {
  type Action,
  current,
  persistSession,
  restoreSession,
  sessionReducer,
  validTimeControl,
} from "./game/store";
import {
  type AnyRoom,
  type NetView,
  ClientRoom,
  HostRoom,
  cleanName,
  codeFromHash,
  savedHostRoom,
} from "./net/online";

const noopSubscribe = () => () => {};
const nullView = () => null;

function useRoomView(room: AnyRoom | null): NetView | null {
  return useSyncExternalStore(room ? room.subscribe : noopSubscribe, room ? room.getView : nullView);
}

function setHash(code: string | null) {
  const url = new URL(window.location.href);
  url.hash = code ? `/room/${code}` : "";
  window.history.replaceState(null, "", code ? url.toString() : url.pathname + url.search);
}

export default function App() {
  const [session, dispatch] = useReducer(sessionReducer, null, restoreSession);
  const [screen, setScreen] = useState<"home" | "local" | "online">("home");
  const [setupMode, setSetupMode] = useState<SetupMode>(() => (codeFromHash() ? "online" : "local"));
  const [joinCode, setJoinCode] = useState(() => codeFromHash() ?? "");
  const [name, setName] = useState(() => load<string>("3todie:name") ?? "");
  const [prefs, setPrefsState] = useState<Prefs>(() => ({
    sound: true,
    autoRotate: true,
    ...(load<Partial<Prefs>>("3todie:prefs") ?? {}),
  }));
  const [showRules, setShowRules] = useState(false);
  const [room, setRoom] = useState<AnyRoom | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const view = useRoomView(room);

  // Swap in the active theme's army colours before anything below renders.
  applyArmies(themeById(prefs.theme ?? DEFAULT_THEME).players);

  const setPrefs = useCallback((fn: (p: Prefs) => Prefs) => setPrefsState(fn), []);
  useEffect(() => save("3todie:prefs", prefs), [prefs]);
  // A new screen (setup → game, lobby → game, …) always starts at the top.
  const inGame = screen === "online" ? (view?.phase ?? "lobby") : screen;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [inGame]);
  useEffect(() => persistSession(session), [session]);
  useEffect(() => save("3todie:name", name), [name]);

  // ── Online rooms ─────────────────────────────────────────────────────────
  const openRoom = useCallback((r: AnyRoom) => {
    setRoom(r);
    setScreen("online");
    setHash(r.view.code);
  }, []);

  const createRoom = () => openRoom(new HostRoom(name));
  const joinRoom = (code: string) => openRoom(new ClientRoom(code, name));
  const resumeHost = () => {
    const saved = savedHostRoom();
    if (saved) openRoom(new HostRoom(name || saved.name, saved));
  };

  const leaveRoom = useCallback(() => {
    room?.leave();
    setRoom(null);
    setHash(null);
    setScreen("home");
    setSetupMode("online");
    setConfirmLeave(false);
  }, [room]);

  // Keep the hash in sync if a fresh room had to pick a new code.
  const roomCode = view?.code;
  useEffect(() => {
    if (roomCode) setHash(roomCode);
  }, [roomCode]);

  // Opening a room link: rejoin as host if it's our room, or join straight away if we know our name.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const code = codeFromHash();
    if (!code) return;
    const saved = savedHostRoom();
    if (saved && saved.code === code) openRoom(new HostRoom(saved.name, saved));
    else if (cleanName(load<string>("3todie:name") ?? "")) openRoom(new ClientRoom(code, load<string>("3todie:name")!));
  }, [openRoom]);

  useEffect(() => {
    const onHash = () => {
      const code = codeFromHash();
      if (code && !room) {
        setJoinCode(code);
        setSetupMode("online");
        setScreen("home");
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [room]);

  useEffect(() => {
    if (!confirmLeave) return;
    const t = window.setTimeout(() => setConfirmLeave(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmLeave]);

  // ── Local play ───────────────────────────────────────────────────────────
  const [localGame, setLocalGame] = useState(0);
  const startLocal = (s: Seat[], timeControl: TimeControl | null) => {
    save("3todie:clock", timeControl);
    dispatch({ type: "start", seats: s, timeControl });
    setLocalGame((n) => n + 1);
    setScreen("local");
  };

  const submitLocal = useCallback((action: Action, expect: GameState) => {
    dispatch({ type: "act", action, expect });
  }, []);

  const submitOnline = useCallback(
    (action: Action, expect: GameState) => {
      const s = room?.getView().session;
      if (!room || !s || current(s) !== expect) return;
      room.submit(action, s.actions.length);
    },
    [room],
  );

  // ── Chrome ───────────────────────────────────────────────────────────────
  const localState = session ? current(session) : null;
  const onlineSession = view?.phase === "game" ? view.session : null;
  const activeState =
    screen === "local" ? localState : screen === "online" && onlineSession ? current(onlineSession) : null;
  const accent: Player | null = activeState && !activeState.result ? activeState.turn : null;
  const canResume = !!localState && !localState.result && localState.history.length > 0;
  const savedHost = savedHostRoom();

  let content;
  if (screen === "local" && session) {
    content = (
      <GameView
        key={`local-${localGame}`}
        session={session}
        mine={(p) => !isBot(session.seats[p])}
        runBots
        submit={submitLocal}
        prefs={prefs}
        setPrefs={setPrefs}
        canPause
        gameOver={{ onRematch: () => startLocal(session.seats, session.timeControl), onNewSetup: () => setScreen("home") }}
      />
    );
  } else if (screen === "online" && room && view) {
    const banner = <ConnectionBanner view={view} onLeave={leaveRoom} onRetry={room instanceof ClientRoom ? () => room.retry() : undefined} />;
    if (onlineSession) {
      const connected = new Set(view.members.filter((m) => m.connected).map((m) => m.id));
      const offline = onlineSession.seats.map((s) => s.kind === "human" && !!s.owner && !connected.has(s.owner));
      const isHost = view.role === "host";
      content = (
        <GameView
          key={`online-${view.code}-${view.gameId}`}
          session={onlineSession}
          mine={(p) => room.mine(p)}
          runBots={isHost}
          submit={submitOnline}
          offline={offline}
          prefs={prefs}
          setPrefs={setPrefs}
          notifyTurn
          banner={banner}
          sidebarExtra={<RoomPanel view={view} room={room} />}
          gameOver={
            isHost
              ? { onRematch: () => (room as HostRoom).rematch(), onNewSetup: () => (room as HostRoom).toLobby(), newSetupLabel: "Back to lobby" }
              : { onNewSetup: leaveRoom, newSetupLabel: "Leave room", note: "Waiting for the host to start a rematch…" }
          }
        />
      );
    } else {
      content = (
        <main className="main main-setup">
          {banner}
          {view.status !== "error" && <Lobby view={view} room={room} onLeave={leaveRoom} />}
        </main>
      );
    }
  } else {
    content = (
      <main className="main main-setup">
        <Setup
          mode={setupMode}
          onMode={setSetupMode}
          initialSeats={session?.seats.map((s) => ({ name: s.name, kind: s.kind })) ?? defaultSeats()}
          initialTimeControl={session ? session.timeControl : validTimeControl(load("3todie:clock"))}
          canResume={canResume}
          onStart={startLocal}
          onResume={() => setScreen("local")}
          online={
            <OnlineHome
              name={name}
              onName={setName}
              joinCode={joinCode}
              resumeCode={savedHost?.code ?? null}
              onCreate={createRoom}
              onJoin={joinRoom}
              onResume={resumeHost}
            />
          }
        />
      </main>
    );
  }

  const inRoom = screen === "online" && !!room;
  const theme = themeById(prefs.theme ?? DEFAULT_THEME);

  return (
    <div
      className="app"
      style={
        {
          "--accent": accent !== null ? PLAYER_META[accent].color : "#8b8fa3",
          "--sq-light": theme.light,
          "--sq-dark": theme.dark,
          "--coord-light": theme.coordOnLight,
          "--coord-dark": theme.coordOnDark,
        } as CSSProperties
      }
    >
      <div className="ambient" aria-hidden="true">
        {PLAYERS.map((p) => (
          <span
            key={p}
            className={`ambient-glow g${p}`}
            style={{ background: PLAYER_META[p].color, opacity: accent === p ? 0.14 : 0 }}
          />
        ))}
      </div>

      <header className="topbar">
        <button
          type="button"
          className="brand"
          onClick={() => {
            if (!inRoom) setScreen("home");
          }}
          aria-label="3ToDie home"
        >
          <span className="brand-mark" aria-hidden="true">
            {PLAYERS.map((p) => (
              <i key={p} style={{ background: PLAYER_META[p].color }} />
            ))}
          </span>
          <span className="brand-name">3ToDie</span>
        </button>
        <nav className="topbar-actions">
          {screen === "local" && (
            <button type="button" className="btn btn-ghost" onClick={() => setScreen("home")} aria-label="New game">
              <PlusIcon />
              <span className="hide-sm">New game</span>
            </button>
          )}
          {inRoom && onlineSession && (
            <button
              type="button"
              className={`btn ${confirmLeave ? "btn-danger" : "btn-ghost"}`}
              onClick={() => (confirmLeave ? leaveRoom() : setConfirmLeave(true))}
            >
              {confirmLeave ? (view?.role === "host" ? "Close room for all?" : "Leave game?") : view?.role === "host" ? "Close room" : "Leave"}
            </button>
          )}
          <ThemePicker value={theme.id} onChange={(id) => setPrefs((p) => ({ ...p, theme: id }))} />
          <button type="button" className="icon-btn" onClick={() => setShowRules(true)} aria-label="How to play">
            <BookIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setPrefs((p) => ({ ...p, sound: !p.sound }))}
            aria-label={prefs.sound ? "Mute sounds" : "Unmute sounds"}
            aria-pressed={!prefs.sound}
          >
            <SoundIcon on={prefs.sound} />
          </button>
        </nav>
      </header>

      {content}

      {showRules && <RulesDialog onClose={() => setShowRules(false)} />}
    </div>
  );
}
