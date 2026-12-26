import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { BOT_NAMES, PLAYER_META, type Seat } from "../game/players";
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

/** Copies the invite link; reports success for a moment. */
function useCopyLink(code: string): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const link = roomLink(code);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", link);
    }
  };
  return [copied, () => void copy()];
}

// ─── Create / join ──────────────────────────────────────────────────────────

interface HomeProps {
  name: string;
  onName: (name: string) => void;
  /** Room from an invite link, if that's how they got here. */
  invite: string | null;
  onDismissInvite: () => void;
  resumeCode: string | null;
  onCreate: () => void;
  onJoin: (code: string) => void;
  onResume: () => void;
}

export function OnlineHome({ name, onName, invite, onDismissInvite, resumeCode, onCreate, onJoin, onResume }: HomeProps) {
  const [code, setCode] = useState("");
  const [nameError, setNameError] = useState(false);
  const [codeError, setCodeError] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const valid = isValidCode(code);
  const named = name.trim().length > 0;

  /** Actions stay clickable; without a name they explain what's missing instead of doing nothing. */
  const withName = (action: () => void) => {
    if (named) return action();
    setNameError(true);
    nameRef.current?.focus();
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    withName(() => {
      if (invite) return onJoin(invite);
      if (valid) return onJoin(code);
      setCodeError(true);
      codeRef.current?.focus();
    });
  };

  const nameField = (
    <label className={`field${nameError && !named ? " has-error" : ""}`}>
      <span className="field-label">Your name</span>
      <input
        ref={nameRef}
        type="text"
        value={name}
        maxLength={16}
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
          Enter your name first. The other players will see it.
        </span>
      )}
    </label>
  );

  if (invite) {
    return (
      <form className="stack" onSubmit={join} noValidate>
        <p className="invite">
          You&apos;re invited to room <strong>{invite}</strong>
        </p>
        {nameField}
        <button type="submit" className="btn btn-primary btn-lg">
          Join room
        </button>
        <button type="button" className="link-btn" onClick={onDismissInvite}>
          Host my own room or use another code
        </button>
      </form>
    );
  }

  return (
    <div className="stack">
      {nameField}
      <button type="button" className="btn btn-primary btn-lg" onClick={() => withName(onCreate)}>
        Create a room
      </button>
      {resumeCode && (
        <button type="button" className="btn btn-lg" onClick={() => withName(onResume)}>
          Reopen room {resumeCode}
        </button>
      )}
      <form className="join-form" onSubmit={join} noValidate>
        <label className="field-label" htmlFor="room-code">
          Have a code or link?
        </label>
        <div className="join-row">
          <input
            id="room-code"
            ref={codeRef}
            className={`code-input${codeError && !valid ? " has-error" : ""}`}
            type="text"
            value={code}
            onChange={(e) => {
              const next = normalizeCode(e.target.value);
              setCode(next);
              if (isValidCode(next)) setCodeError(false);
            }}
            aria-invalid={codeError && !valid}
            aria-describedby={codeError && !valid ? "code-error" : undefined}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
          />
          <button type="submit" className="btn btn-lg">
            Join
          </button>
        </div>
        {codeError && !valid && (
          <span className="field-error" id="code-error" role="alert">
            Room codes have {CODE_LENGTH} letters and numbers, without 0, 1, I, L or O.
          </span>
        )}
      </form>
    </div>
  );
}

// ─── Getting in ─────────────────────────────────────────────────────────────

/** Shown to a guest until the host lets them in: always says what is being waited for. */
export function Joining({ view, onLeave }: { view: NetView; onLeave: () => void }) {
  const [slow, setSlow] = useState(false);
  const offline = view.stage === "network";
  useEffect(() => {
    setSlow(false);
    const t = window.setTimeout(() => setSlow(true), 9000);
    return () => window.clearTimeout(t);
  }, [offline]);

  let title = `Joining room ${view.code}`;
  let text = "This normally takes a second or two.";
  if (view.status === "closed") {
    title = view.error ?? "This room is closed.";
    text = "Ask your host for a new link, or start a room of your own.";
  } else if (offline && slow) {
    title = "Can't get online";
    text = "Check your internet connection, and turn off any VPN or ad blocker for this page. We'll keep trying.";
  } else if (view.stage === "host-away") {
    title = "Waiting for your host";
    text =
      "You're connected, but the host isn't answering. Their phone may be locked or showing another app. Ask them to open 3ToDie again, and check the code. You'll join by yourself as soon as they're back.";
  }
  const waiting = view.status !== "closed";
  return (
    <section className="joining" aria-live="polite">
      <p className="joining-code">{view.code}</p>
      <h1>{title}</h1>
      <p>{text}</p>
      {waiting && (
        <ol className="steps">
          <Step state={offline ? "now" : "done"}>Connect to the game network</Step>
          <Step state={offline ? "next" : "now"}>Reach the host</Step>
          <Step state="next">Take a seat</Step>
        </ol>
      )}
      <button type="button" className="btn btn-lg" onClick={onLeave}>
        {waiting ? "Cancel" : "Back to menu"}
      </button>
    </section>
  );
}

function Step({ state, children }: { state: "done" | "now" | "next"; children: string }) {
  return (
    <li className={state} aria-current={state === "now" ? "step" : undefined}>
      <span className="step-mark" aria-hidden="true">
        {state === "now" && <span className="spinner" />}
      </span>
      {children}
      {state === "done" && <span className="sr-only"> (done)</span>}
    </li>
  );
}

// ─── Lobby ──────────────────────────────────────────────────────────────────

const memberName = (view: NetView, id?: string) => view.members.find((m) => m.id === id)?.name ?? "Player";

/** The lobby's seats in the shape the board preview wants. */
export const lobbySeats = (view: NetView): Seat[] =>
  view.slots.map((s, i) => {
    if (s.kind === "player") return { name: memberName(view, s.owner), kind: "human" };
    return { name: s.kind === "open" ? "Open seat" : BOT_NAMES[i], kind: s.kind === "hard" ? "hard" : "easy" };
  });

const HOST_KINDS: { kind: SlotKind; label: string }[] = [
  { kind: "open", label: "Open" },
  { kind: "easy", label: "Easy" },
  { kind: "hard", label: "Hard" },
];

export function Lobby({ view, room, onLeave }: { view: NetView; room: HostRoom | ClientRoom; onLeave: () => void }) {
  const isHost = view.role === "host";
  const [copied, copy] = useCopyLink(view.code);
  const mySeat = view.slots.findIndex((s) => s.owner === view.myId);
  const watching = view.members.filter((m) => m.connected && !view.slots.some((s) => s.owner === m.id));
  /** Until someone joins, inviting them is the main thing to do. */
  const alone = isHost && view.members.length === 1;
  const open = view.slots.filter((s) => s.kind === "open").length;

  const share = async () => {
    try {
      await navigator.share({ title: "3ToDie", text: "Join my four-player chess game", url: roomLink(view.code) });
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className="stack lobby">
      <div>
        <h1 className="lobby-title">Room</h1>
        <p className="room-code" aria-label={`Room code ${[...view.code].join(" ")}`}>
          {view.code}
        </p>
      </div>
      <div className="btn-row">
        <button type="button" className={`btn btn-lg${alone ? " btn-primary" : isHost ? "" : " btn-quiet"}`} onClick={copy}>
          {copied ? "Link copied" : "Copy invite link"}
        </button>
        {"share" in navigator && (
          <button type="button" className="btn btn-lg" onClick={share}>
            Share
          </button>
        )}
      </div>
      <p className="hint">
        {isHost
          ? "Friends who open the link sit down here by themselves. The room runs on this device, so come back to this page after sending it."
          : mySeat >= 0
            ? "You're in. The host starts the game when everyone's here."
            : "Pick an open seat, or stay and watch."}
      </p>

      <ul className="seat-list">
        {PLAYERS.map((p) => {
          const meta = PLAYER_META[p];
          const slot = view.slots[p];
          const member = view.members.find((m) => m.id === slot.owner);
          const isMe = slot.owner === view.myId;
          const title =
            slot.kind === "player" ? memberName(view, slot.owner) : slot.kind === "open" ? "Open seat" : BOT_NAMES[p];
          const note =
            slot.kind === "player"
              ? isMe
                ? "You"
                : !member?.connected
                  ? "Away, seat held"
                  : member.host
                    ? "Host"
                    : "Here"
              : slot.kind === "open"
                ? "Bot if empty"
                : slot.kind === "hard"
                  ? "Hard bot"
                  : "Easy bot";
          return (
            <li
              key={p}
              className={`seat${slot.kind === "open" ? " is-open" : ""}`}
              style={{ "--pc": meta.color, "--pc-ink": meta.text } as CSSProperties}
            >
              <span className="seat-king">
                <PieceIcon type="K" player={p} dead={slot.kind === "open"} onDark />
              </span>
              <div className="seat-who">
                <p className="seat-name">{title}</p>
                <p className="seat-note">
                  {meta.label} · {note}
                </p>
              </div>
              {isHost ? (
                slot.kind === "player" && !isMe ? (
                  <button type="button" className="btn btn-sm" onClick={() => (room as HostRoom).setSlot(p, "open")}>
                    Remove
                  </button>
                ) : (
                  <div className="segmented" role="radiogroup" aria-label={`${meta.label} seat`}>
                    {[{ kind: "player" as SlotKind, label: "Me" }, ...HOST_KINDS].map((k) => (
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
                <button type="button" className="btn btn-sm" onClick={() => (room as ClientRoom).unclaim()}>
                  Stand up
                </button>
              ) : slot.kind === "open" ? (
                <button
                  type="button"
                  className="btn btn-sm seat-take"
                  onClick={() => (room as ClientRoom).claim(p)}
                  disabled={view.status !== "online"}
                >
                  Sit here
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {watching.length > 0 && (
        <p className="hint">Watching: {watching.map((m) => m.name + (m.id === view.myId ? " (you)" : "")).join(", ")}</p>
      )}

      <ClockPicker value={view.timeControl} readOnly={!isHost} onChange={(tc) => (room as HostRoom).setTimeControl(tc)} />

      <div className={`btn-row${isHost ? " main-actions" : ""}`}>
        {isHost && (
          <button type="button" className={`btn btn-lg${alone ? "" : " btn-primary"}`} onClick={() => (room as HostRoom).start()}>
            {open === 0 ? "Start game" : `Start with ${open} ${open === 1 ? "bot" : "bots"} filling in`}
          </button>
        )}
        <button type="button" className="btn btn-lg btn-quiet" onClick={onLeave}>
          {isHost ? "Close room" : "Leave room"}
        </button>
      </div>
    </div>
  );
}

// ─── Status ─────────────────────────────────────────────────────────────────

export function ConnectionBanner({ view, onLeave }: { view: NetView; onLeave: () => void }) {
  if (view.status === "online") return null;
  if (view.status === "closed") {
    return (
      <div className="net-banner bad" role="alert">
        <span>{view.error ?? "This room is closed."}</span>
        <button type="button" className="btn btn-sm" onClick={onLeave}>
          Back to menu
        </button>
      </div>
    );
  }
  const text =
    view.role === "host"
      ? view.status === "connecting"
        ? "Opening your room…"
        : "You're offline. Reconnecting…"
      : view.stage === "host-away"
        ? view.phase === "game"
          ? "The host is gone. Another player is taking over…"
          : "The host is away. Waiting for them to come back."
        : view.stage === "host"
          ? "Lost touch with the host. Reconnecting…"
          : "You're offline. Reconnecting…";
  return (
    <div className="net-banner" role="status">
      <span className="spinner" aria-hidden="true" />
      {text}
    </div>
  );
}

export function RoomPanel({ view }: { view: NetView }) {
  const [copied, copy] = useCopyLink(view.code);
  const online = view.members.filter((m) => m.connected).length;
  const session = view.session;
  const state = session?.timeline[session.timeline.length - 1];
  const away: Player[] =
    session && state && !state.result
      ? PLAYERS.filter((p) => {
          const s = session.seats[p];
          return state.alive[p] && s.kind === "human" && s.owner && !view.members.find((m) => m.id === s.owner)?.connected;
        })
      : [];

  return (
    <section className="room-panel" aria-label="Room">
      <div className="room-panel-row">
        <span className="room-panel-code">Room {view.code}</span>
        <span className="room-panel-msg">
          {online} here{view.role === "host" ? " · you host" : ""}
        </span>
        <button type="button" className="link-btn" onClick={copy}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      {away.map((p) => (
        <div key={p} className="room-panel-row">
          <span className="dot" style={{ "--pc": PLAYER_META[p].color } as CSSProperties} />
          <span className="room-panel-msg">{session!.seats[p].name} is away. A bot covers for them.</span>
        </div>
      ))}
    </section>
  );
}
