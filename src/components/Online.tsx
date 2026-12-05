import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { BOT_NAMES, PLAYER_META } from "../game/players";
import {
  type ClientRoom,
  type HostRoom,
  type NetView,
  type SlotKind,
  CODE_LENGTH,
  isValidCode,
  normalizeCode,
  roomLink,
} from "../net/online";
import { ClockPicker } from "./ClockPicker";
import { PieceIcon } from "./PieceIcon";

// ─── Create / join ──────────────────────────────────────────────────────────

interface HomeProps {
  name: string;
  onName: (name: string) => void;
  joinCode: string;
  resumeCode: string | null;
  onCreate: () => void;
  onJoin: (code: string) => void;
  onResume: () => void;
}

export function OnlineHome({ name, onName, joinCode, resumeCode, onCreate, onJoin, onResume }: HomeProps) {
  const [code, setCode] = useState(joinCode);
  useEffect(() => setCode(joinCode), [joinCode]);
  const [nameError, setNameError] = useState(false);
  const [codeError, setCodeError] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const valid = isValidCode(code);
  const named = name.trim().length > 0;

  /** Actions stay clickable; without a name they explain what's missing instead of doing nothing. */
  const requireName = (action: () => void) => () => {
    if (!named) {
      setNameError(true);
      nameRef.current?.focus();
      return;
    }
    action();
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    if (!named) {
      setNameError(true);
      nameRef.current?.focus();
      return;
    }
    if (!valid) {
      setCodeError(true);
      codeRef.current?.focus();
      return;
    }
    onJoin(code);
  };

  return (
    <div className="online-home">
      <label className={`field${nameError && !named ? " has-error" : ""}`}>
        <span className="field-label">Your name</span>
        <input
          ref={nameRef}
          type="text"
          value={name}
          maxLength={16}
          placeholder="e.g. Sam"
          onChange={(e) => {
            onName(e.target.value);
            if (e.target.value.trim()) setNameError(false);
          }}
          spellCheck={false}
          autoComplete="nickname"
          aria-invalid={nameError && !named}
          aria-describedby={nameError && !named ? "name-error" : undefined}
        />
        {nameError && !named && (
          <span className="field-error" id="name-error" role="alert">
            Please enter your name first — the other players will see it.
          </span>
        )}
      </label>

      <div className="online-cards">
        <section className="online-card">
          <h2>Host a room</h2>
          <p>Get a link to share. You pick who sits where; empty seats become bots.</p>
          <button type="button" className="btn btn-primary" onClick={requireName(onCreate)}>
            Create room
          </button>
          {resumeCode && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={requireName(onResume)}>
              Reopen room {resumeCode}
            </button>
          )}
        </section>

        <form className="online-card" onSubmit={join} noValidate>
          <h2>Join a room</h2>
          <p>Enter the {CODE_LENGTH}-letter code from your host, or just open their link.</p>
          <input
            ref={codeRef}
            className={`code-input${codeError && !valid ? " has-error" : ""}`}
            type="text"
            value={code}
            onChange={(e) => {
              const next = normalizeCode(e.target.value);
              setCode(next);
              if (isValidCode(next)) setCodeError(false);
            }}
            placeholder="ABC123"
            aria-label="Room code"
            aria-invalid={codeError && !valid}
            aria-describedby={codeError && !valid ? "code-error" : undefined}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
            inputMode="text"
          />
          {codeError && !valid && (
            <span className="field-error" id="code-error" role="alert">
              Enter the {CODE_LENGTH}-character room code.
            </span>
          )}
          <button type="submit" className="btn">
            Join room
          </button>
        </form>
      </div>
      <p className="online-fine">
        Games connect your browsers directly — no account, nothing to install. Moves never pass through a
        server.
      </p>
    </div>
  );
}

// ─── Lobby ──────────────────────────────────────────────────────────────────

interface LobbyProps {
  view: NetView;
  room: HostRoom | ClientRoom;
  onLeave: () => void;
}

const AREA: Record<Player, string> = { 0: "red", 1: "blue", 2: "yellow", 3: "green" };
const HOST_KINDS: { kind: SlotKind; label: string }[] = [
  { kind: "open", label: "Open" },
  { kind: "easy", label: "Easy" },
  { kind: "hard", label: "Hard" },
];

export function Lobby({ view, room, onLeave }: LobbyProps) {
  const isHost = view.role === "host";
  const [copied, setCopied] = useState(false);
  const link = roomLink(view.code);
  const mySeat = view.slots.findIndex((s) => s.kind === "player" && s.owner === view.myId);
  const memberName = (id?: string) => view.members.find((m) => m.id === id)?.name ?? "Player";
  const spectators = view.members.filter(
    (m) => m.connected && !view.slots.some((s) => s.kind === "player" && s.owner === m.id),
  );
  const players = view.slots.filter((s) => s.kind === "player").length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", link);
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: "3ToDie", text: "Join my four-player chess game", url: link });
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className="lobby">
      <h1 className="sr-only">Game lobby, room {view.code}</h1>
      <header className="lobby-head">
        <p className="eyebrow">{isHost ? "Your room" : "Room"}</p>
        <div className="room-code" aria-label={`Room code ${view.code}`}>
          {[...view.code].map((ch, i) => (
            <span key={i}>{ch}</span>
          ))}
        </div>
        <div className="lobby-share">
          <button type="button" className="btn btn-primary" onClick={copy}>
            {copied ? "Link copied" : "Copy invite link"}
          </button>
          {"share" in navigator && (
            <button type="button" className="btn" onClick={share}>
              Share…
            </button>
          )}
        </div>
        <p className="lobby-sub">
          {isHost
            ? "Send the link to friends. When everyone's seated, start the game — open seats are filled by bots."
            : mySeat >= 0
              ? "You're seated. Waiting for the host to start the game."
              : "Pick an open seat. The host starts the game when everyone's ready."}
        </p>
      </header>

      <div className="seats lobby-seats">
        {PLAYERS.map((p) => {
          const meta = PLAYER_META[p];
          const slot = view.slots[p];
          const isMe = slot.kind === "player" && slot.owner === view.myId;
          const ownerIsHost = slot.kind === "player" && view.members.find((m) => m.id === slot.owner)?.host;
          let title: string;
          let note: string;
          if (slot.kind === "player") {
            title = memberName(slot.owner);
            note = isMe ? "You" : ownerIsHost ? "Host" : "Player";
          } else if (slot.kind === "open") {
            title = "Open seat";
            note = "Becomes an easy bot";
          } else {
            title = BOT_NAMES[p];
            note = slot.kind === "hard" ? "Hard bot" : "Easy bot";
          }
          return (
            <div
              key={p}
              className={`seat lobby-seat${slot.kind === "open" ? " is-open" : ""}${isMe ? " is-me" : ""}`}
              data-player={p}
              style={{ gridArea: AREA[p], "--pc": meta.color, "--pc-ink": meta.text } as CSSProperties}
            >
              <div className="seat-head">
                <span className="seat-avatar">
                  <PieceIcon type="K" player={p} dead={slot.kind === "open"} onDark />
                </span>
                <div className="seat-who">
                  <p className="seat-color">{title}</p>
                  <p className="seat-hint">
                    {meta.label} · {note}
                  </p>
                </div>
              </div>
              {isHost ? (
                slot.kind === "player" && !isMe ? (
                  <button type="button" className="btn btn-sm seat-action" onClick={() => (room as HostRoom).setSlot(p, "open")}>
                    Remove player
                  </button>
                ) : (
                  <div className="segmented four" role="radiogroup" aria-label={`${meta.label} seat`}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isMe}
                      className={isMe ? "on" : ""}
                      onClick={() => (room as HostRoom).setSlot(p, "player")}
                    >
                      Me
                    </button>
                    {HOST_KINDS.map((k) => (
                      <button
                        key={k.kind}
                        type="button"
                        role="radio"
                        aria-checked={slot.kind === k.kind}
                        className={slot.kind === k.kind ? "on" : ""}
                        onClick={() => (room as HostRoom).setSlot(p, k.kind)}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                )
              ) : isMe ? (
                <button type="button" className="btn btn-sm seat-action" onClick={() => (room as ClientRoom).unclaim()}>
                  Leave seat
                </button>
              ) : slot.kind === "open" ? (
                <button
                  type="button"
                  className="btn btn-sm seat-action seat-take"
                  onClick={() => (room as ClientRoom).claim(p)}
                  disabled={view.status !== "online"}
                >
                  Take this seat
                </button>
              ) : null}
            </div>
          );
        })}
        <div className="lobby-center" aria-hidden="true">
          <span className="lobby-count">{players}</span>
          <span className="lobby-count-label">{players === 1 ? "player" : "players"}</span>
        </div>
      </div>

      <div className="lobby-clock">
        <ClockPicker
          value={view.timeControl}
          readOnly={!isHost}
          onChange={(tc) => (room as HostRoom).setTimeControl(tc)}
        />
      </div>

      {spectators.length > 0 && (
        <p className="lobby-spectators">
          Watching: {spectators.map((m) => m.name + (m.id === view.myId ? " (you)" : "")).join(", ")}
        </p>
      )}

      <div className="lobby-actions">
        {isHost && (
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => (room as HostRoom).start()}
            disabled={view.status !== "online"}
          >
            Start game
          </button>
        )}
        <button type="button" className="btn btn-lg" onClick={onLeave}>
          {isHost ? "Close room" : "Leave room"}
        </button>
      </div>
    </div>
  );
}

// ─── Status ─────────────────────────────────────────────────────────────────

export function ConnectionBanner({ view, onRetry, onLeave }: { view: NetView; onRetry?: () => void; onLeave: () => void }) {
  if (view.status === "online") return null;
  if (view.status === "connecting") {
    return (
      <div className="net-banner">
        <span className="spinner" aria-hidden="true" />
        {view.role === "host"
          ? "Opening your room…"
          : `Connecting to room ${view.code}…${(view.joinAttempt ?? 1) > 1 ? ` (attempt ${view.joinAttempt} of 3)` : ""}`}
      </div>
    );
  }
  if (view.status === "reconnecting") {
    return (
      <div className="net-banner warn">
        <span className="spinner" aria-hidden="true" />
        {view.role === "host" ? "Reconnecting to the matchmaking service…" : "Connection lost — reconnecting…"}
      </div>
    );
  }
  return (
    <div className="net-banner bad" role="alert">
      <span>{view.error ?? "Disconnected."}</span>
      {onRetry && (view.status === "lost" || view.status === "error") && (
        <button type="button" className="btn btn-sm" onClick={onRetry}>
          Try again
        </button>
      )}
      <button type="button" className="btn btn-sm" onClick={onLeave}>
        Back to menu
      </button>
    </div>
  );
}

export function RoomPanel({ view, room }: { view: NetView; room: HostRoom | ClientRoom }) {
  const [copied, setCopied] = useState(false);
  const online = view.members.filter((m) => m.connected).length;
  const session = view.session;
  const isHost = view.role === "host";
  const dropped = session
    ? PLAYERS.filter((p) => {
        const s = session.seats[p];
        return s.kind === "human" && s.owner && !view.members.find((m) => m.id === s.owner)?.connected;
      })
    : [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(roomLink(view.code));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  };

  return (
    <section className="room-panel">
      <div className="room-panel-row">
        <span className={`net-dot ${view.status}`} aria-hidden="true" />
        <span className="room-panel-code">Room {view.code}</span>
        <span className="room-panel-count">{online} online</span>
        <button type="button" className="link-btn" onClick={copy}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      {isHost &&
        dropped.map((p) => (
          <div key={p} className="room-panel-row drop">
            <span className="standing-dot" style={{ "--pc": PLAYER_META[p].color } as CSSProperties} />
            <span className="room-panel-msg">{session!.seats[p].name} disconnected</span>
            <button type="button" className="link-btn" onClick={() => (room as HostRoom).botify(p)}>
              Hand to bot
            </button>
          </div>
        ))}
    </section>
  );
}
