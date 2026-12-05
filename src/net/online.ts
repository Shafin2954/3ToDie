import Peer, { type DataConnection, type PeerOptions } from "peerjs";
import { type Player, PLAYERS } from "../engine/board";
import type { TimeControl } from "../engine/rules";
import { BOT_NAMES, PLAYER_META, type Seat } from "../game/players";
import { type Action, type Session, buildSession, current, performOn, startSession, validTimeControl } from "../game/store";
import { load, remove, save } from "../game/storage";

/**
 * Online play without a game server.
 *
 * Browsers talk to each other directly over WebRTC data channels (PeerJS). The
 * public PeerJS broker only introduces peers to each other; it never sees moves.
 * The host's browser is the referee: it validates every move with the same rules
 * engine, runs the bots, and relays the result to everyone else.
 */

export type SlotKind = "open" | "player" | "easy" | "hard";
export interface Slot {
  kind: SlotKind;
  /** Member id of the player sitting here (kind "player"). */
  owner?: string;
}

export interface Member {
  id: string;
  name: string;
  connected: boolean;
  host: boolean;
}

export interface Snapshot {
  phase: "lobby" | "game";
  slots: Slot[];
  members: Member[];
  seats: Seat[] | null;
  timeControl: TimeControl | null;
  actions: Action[];
  gameId: number;
}

type ClientMsg =
  | { t: "hello"; id: string; name: string }
  | { t: "claim"; seat: Player }
  | { t: "unclaim" }
  | { t: "act"; gameId: number; index: number; action: Action }
  | { t: "resync" }
  | { t: "pong" }
  | { t: "bye" };

type HostMsg =
  | { t: "snap"; snap: Snapshot }
  | { t: "act"; gameId: number; index: number; action: Action }
  | { t: "ping" }
  | { t: "closed" };

export type NetStatus = "connecting" | "online" | "reconnecting" | "lost" | "error";

export interface NetView {
  role: "host" | "client";
  code: string;
  myId: string;
  status: NetStatus;
  error: string | null;
  phase: "lobby" | "game";
  slots: Slot[];
  members: Member[];
  session: Session | null;
  gameId: number;
  /** The clock setting chosen in the lobby. */
  timeControl: TimeControl | null;
  /** Client only: which attempt the first join is on (1-based). */
  joinAttempt?: number;
}

const ID_PREFIX = "3todie-v1-";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
const HOST_KEY = "3todie:host:v1";
const RETRY_MS = 2000;
const MAX_RETRIES = 45;
/** Heartbeats catch peers that vanish without closing their connection (closed laptop, lost Wi-Fi). */
const PING_MS = 2500;
const SILENCE_MS = 9000;

export function randomCode(): string {
  const bytes = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
}

export const isValidCode = (code: string) =>
  code.length === CODE_LENGTH && [...code].every((ch) => CODE_ALPHABET.includes(ch));

export function roomLink(code: string): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}#/room/${code}`;
}

/** A per-tab identity, so a reload keeps your seat but two tabs are two players. */
export function myClientId(): string {
  try {
    const existing = window.sessionStorage.getItem("3todie:client-id");
    if (existing) return existing;
    const id = crypto.randomUUID();
    window.sessionStorage.setItem("3todie:client-id", id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export const cleanName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 16);

/**
 * ICE servers. STUN lets most phones find a direct route; when that fails (common on
 * mobile data behind carrier NAT) a TURN relay carries the game. PeerJS's own free relay
 * is kept, plus extra STUN servers, plus an optional relay configured at build time:
 *   VITE_TURN_URLS="turn:host:80,turns:host:443?transport=tcp"
 *   VITE_TURN_USERNAME=…  VITE_TURN_CREDENTIAL=…
 * (TURN credentials for a browser app are always visible to its users; use ones meant for that.)
 */
function iceServers(): RTCIceServer[] {
  const env = import.meta.env;
  const servers: RTCIceServer[] = [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
    { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" },
  ];
  if (env.VITE_TURN_URLS) {
    servers.push({
      urls: String(env.VITE_TURN_URLS).split(",").map((u: string) => u.trim()).filter(Boolean),
      username: env.VITE_TURN_USERNAME,
      credential: env.VITE_TURN_CREDENTIAL,
    });
  }
  return servers;
}

function peerOptions(): PeerOptions {
  const env = import.meta.env;
  const opts: PeerOptions = { debug: 0, config: { iceServers: iceServers() } };
  if (env.VITE_PEER_HOST) {
    opts.host = env.VITE_PEER_HOST;
    opts.port = Number(env.VITE_PEER_PORT || 443);
    opts.path = env.VITE_PEER_PATH || "/";
    opts.secure = env.VITE_PEER_SECURE !== "false";
  }
  return opts;
}

function describePeerError(type: string): string {
  switch (type) {
    case "browser-incompatible":
      return "This browser doesn't support peer-to-peer connections.";
    case "network":
    case "server-error":
    case "socket-error":
    case "socket-closed":
      return "Couldn't reach the matchmaking service. Check your connection and try again.";
    case "peer-unavailable":
      return "No room with that code is open right now.";
    case "unavailable-id":
      return "That room code is already in use.";
    default:
      return "Connection failed. Please try again.";
  }
}

const sameAction = (a: Action, b: Action) => JSON.stringify(a) === JSON.stringify(b);

const perform = performOn;

/** Grace for network lag when a move arrives just after the mover's clock hit zero. */
const LAG_GRACE_MS = 1000;

/** First-join attempts before giving up with an error. */
const JOIN_ATTEMPTS = 3;
/** How long to wait for the matchmaking service, then for the link to the host. */
const BROKER_TIMEOUT_MS = 15000;
const LINK_TIMEOUT_MS = 15000;


/** Fires `onDead` when the underlying WebRTC link reports it has failed or closed. */
function watchLink(conn: DataConnection, onDead: () => void) {
  const attach = () => {
    const pc = conn.peerConnection;
    if (!pc) return false;
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") onDead();
    });
    return true;
  };
  if (!attach()) conn.on("open", () => void attach());
}

function isMessage(x: unknown): x is { t: string } {
  return !!x && typeof x === "object" && typeof (x as { t?: unknown }).t === "string";
}

type Listener = () => void;

abstract class Room {
  protected listeners = new Set<Listener>();
  protected peer: Peer | null = null;
  protected disposed = false;
  view: NetView;

  constructor(role: "host" | "client", code: string, myId: string) {
    this.view = {
      role,
      code,
      myId,
      status: "connecting",
      error: null,
      phase: "lobby",
      slots: PLAYERS.map(() => ({ kind: "open" as const })),
      members: [],
      session: null,
      gameId: 0,
      timeControl: null,
    };
  }

  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getView = () => this.view;

  protected set(patch: Partial<NetView>) {
    if (this.disposed) return;
    this.view = { ...this.view, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Seats this browser controls. */
  mine(p: Player): boolean {
    const seat = this.view.session?.seats[p];
    return !!seat && seat.kind === "human" && seat.owner === this.view.myId;
  }

  abstract submit(action: Action, expectIndex: number): void;
  abstract leave(): void;
}

// ─── Host ────────────────────────────────────────────────────────────────────

interface SavedHost {
  code: string;
  myId: string;
  name: string;
  snap: Snapshot;
}

export function savedHostRoom(): SavedHost | null {
  const s = load<SavedHost>(HOST_KEY);
  if (!s || typeof s.code !== "string" || !s.snap || !Array.isArray(s.snap.actions)) return null;
  return s;
}

export function forgetHostRoom() {
  remove(HOST_KEY);
}

export class HostRoom extends Room {
  private conns = new Map<string, DataConnection>();
  /** When the current turn began, by the host's clock. */
  private turnStart = Date.now();
  private lastSeen = new Map<DataConnection, number>();
  private heartbeat = 0;
  private name: string;
  private idRetries = 0;
  private fresh: boolean;

  constructor(name: string, resume?: SavedHost) {
    const myId = resume?.myId ?? myClientId();
    super("host", resume?.code ?? randomCode(), myId);
    this.name = cleanName(name) || "Host";
    this.fresh = !resume;
    if (resume) {
      const snap = resume.snap;
      let session: Session | null = null;
      try {
        session = snap.seats ? buildSession(snap.seats, validTimeControl(snap.timeControl), snap.actions) : null;
      } catch {
        session = null;
      }
      this.view = {
        ...this.view,
        phase: session ? snap.phase : "lobby",
        slots: snap.slots,
        gameId: snap.gameId,
        timeControl: validTimeControl(snap.timeControl),
        session,
        members: snap.members.map((m) => ({ ...m, connected: m.id === myId })),
      };
    } else {
      this.view = {
        ...this.view,
        slots: [{ kind: "player", owner: myId }, { kind: "open" }, { kind: "open" }, { kind: "open" }],
        members: [{ id: myId, name: this.name, connected: true, host: true }],
      };
    }
    this.open();
    this.heartbeat = window.setInterval(() => this.beat(), PING_MS);
  }

  private beat() {
    const now = Date.now();
    for (const [id, conn] of this.conns) {
      const seen = this.lastSeen.get(conn) ?? now;
      if (now - seen > SILENCE_MS) {
        this.conns.delete(id);
        this.lastSeen.delete(conn);
        conn.close();
        this.markGone(id);
      } else if (conn.open) {
        conn.send({ t: "ping" } satisfies HostMsg);
      }
    }
  }

  private openTimer = 0;

  private open() {
    if (this.disposed) return;
    const peer = new Peer(ID_PREFIX + this.view.code.toLowerCase(), peerOptions());
    this.peer = peer;
    window.clearTimeout(this.openTimer);
    // Never sit on "Opening your room…" forever if the matchmaking service can't be reached.
    this.openTimer = window.setTimeout(() => {
      if (this.peer === peer && !peer.open && !this.disposed && this.view.status !== "online") {
        this.set({ status: "error", error: "Couldn't reach the matchmaking service. Check your connection and try again." });
      }
    }, BROKER_TIMEOUT_MS);
    peer.on("open", () => {
      window.clearTimeout(this.openTimer);
      this.idRetries = 0;
      this.set({ status: "online", error: null });
      this.persist();
    });
    peer.on("connection", (conn) => this.accept(conn));
    peer.on("disconnected", () => {
      // Lost the broker; existing peer links keep working. Try to re-register.
      if (!this.disposed && !peer.destroyed) {
        window.setTimeout(() => {
          if (!this.disposed && !peer.destroyed && peer.disconnected) peer.reconnect();
        }, RETRY_MS);
      }
    });
    peer.on("error", (err) => {
      const type = (err as { type?: string }).type ?? "";
      if (type === "unavailable-id") {
        peer.destroy();
        if (this.fresh && this.view.members.length === 1 && this.view.phase === "lobby") {
          // A brand-new room just collided with another code: pick a new one.
          this.view = { ...this.view, code: randomCode() };
          this.open();
        } else if (this.idRetries++ < 15) {
          // After a reload the broker may still hold our old id for a few seconds.
          this.set({ status: "reconnecting" });
          window.setTimeout(() => this.open(), RETRY_MS);
        } else {
          this.set({ status: "error", error: describePeerError(type) });
        }
        return;
      }
      if (type === "peer-unavailable") return; // irrelevant for the host
      if (this.view.status === "connecting") {
        this.set({ status: "error", error: describePeerError(type) });
      }
    });
  }

  private accept(conn: DataConnection) {
    let memberId: string | null = null;
    conn.on("data", (raw) => {
      this.lastSeen.set(conn, Date.now());
      if (!isMessage(raw)) return;
      const msg = raw as ClientMsg;
      if (msg.t === "hello") {
        if (typeof msg.id !== "string" || !msg.id || msg.id === this.view.myId) {
          conn.close();
          return;
        }
        memberId = msg.id;
        const prev = this.conns.get(msg.id);
        if (prev && prev !== conn) prev.close();
        this.conns.set(msg.id, conn);
        const name = cleanName(String(msg.name ?? "")) || "Guest";
        const exists = this.view.members.some((m) => m.id === msg.id);
        const members = exists
          ? this.view.members.map((m) => (m.id === msg.id ? { ...m, name, connected: true } : m))
          : [...this.view.members, { id: msg.id, name, connected: true, host: false }];
        this.update({ members });
        return;
      }
      if (!memberId || this.conns.get(memberId) !== conn) return;
      this.handle(memberId, msg, conn);
    });
    const drop = () => {
      this.lastSeen.delete(conn);
      if (!memberId || this.conns.get(memberId) !== conn) return;
      this.conns.delete(memberId);
      this.markGone(memberId);
    };
    conn.on("close", drop);
    conn.on("error", drop);
    watchLink(conn, drop);
  }

  private markGone(id: string) {
    const inLobby = this.view.phase === "lobby";
    const members = this.view.members.map((m) => (m.id === id ? { ...m, connected: false } : m));
    // In the lobby a departing player frees their seat; in a game they keep it so they can rejoin.
    const slots = inLobby
      ? this.view.slots.map((s) => (s.kind === "player" && s.owner === id ? { kind: "open" as const } : s))
      : this.view.slots;
    this.update({ members: inLobby ? members.filter((m) => m.id !== id) : members, slots });
  }

  private handle(id: string, msg: ClientMsg, conn: DataConnection) {
    switch (msg.t) {
      case "claim": {
        if (this.view.phase !== "lobby" || !PLAYERS.includes(msg.seat)) return this.sendSnap(conn);
        const slot = this.view.slots[msg.seat];
        if (slot.kind !== "open") return this.sendSnap(conn);
        const slots = this.view.slots.map((s, i) => {
          if (i === msg.seat) return { kind: "player" as const, owner: id };
          return s.kind === "player" && s.owner === id ? { kind: "open" as const } : s;
        });
        this.update({ slots });
        return;
      }
      case "unclaim": {
        if (this.view.phase !== "lobby") return;
        this.update({
          slots: this.view.slots.map((s) => (s.kind === "player" && s.owner === id ? { kind: "open" as const } : s)),
        });
        return;
      }
      case "act": {
        if (msg.gameId !== this.view.gameId || !this.apply(msg.action, msg.index, id)) this.sendSnap(conn);
        return;
      }
      case "resync":
        this.sendSnap(conn);
        return;
      case "pong":
        return;
      case "bye":
        this.conns.delete(id);
        conn.close();
        this.markGone(id);
        return;
    }
  }

  /** Validates and applies an action on behalf of `by`; broadcasts it on success. */
  private apply(action: Action, index: number, by: string): boolean {
    const session = this.view.session;
    if (this.view.phase !== "game" || !session || index !== session.actions.length) return false;
    const state = current(session);
    if (state.result) return false;
    const seat = session.seats[state.turn];
    const isHost = by === this.view.myId;
    const allowed =
      action.type === "timeout" ? isHost : seat.kind === "human" ? seat.owner === by : isHost;
    if (!allowed) return false;

    // The host's own stopwatch is the only one that counts.
    let act: Action;
    const spent = Date.now() - this.turnStart;
    const left = state.clock?.remaining[state.turn];
    if (action.type === "timeout") {
      if (left === undefined || spent < left - 500) return false;
      act = { type: "timeout" };
    } else if (action.type === "move") {
      if (left === undefined) act = { type: "move", move: action.move };
      else if (spent > left + LAG_GRACE_MS) act = { type: "timeout" };
      else act = { type: "move", move: action.move, elapsed: Math.min(spent, left) };
    } else if (action.type === "resign") {
      act = { type: "resign" };
    } else if (action.type === "claim") {
      act = { type: "claim" };
    } else {
      return false;
    }

    let next: Session;
    try {
      next = perform(session, act);
    } catch {
      return false;
    }
    this.turnStart = Date.now();
    this.set({ session: next });
    this.broadcast({ t: "act", gameId: this.view.gameId, index, action: act });
    this.persist();
    return true;
  }

  submit(action: Action, expectIndex: number) {
    this.apply(action, expectIndex, this.view.myId);
  }

  // ── Host-only controls ───────────────────────────────────────────────────

  setSlot(p: Player, kind: SlotKind) {
    if (this.view.phase !== "lobby") return;
    const slots = this.view.slots.map((s, i) => {
      if (i === p) return kind === "player" ? { kind, owner: this.view.myId } : { kind };
      // Taking a seat yourself leaves your previous one.
      if (kind === "player" && s.kind === "player" && s.owner === this.view.myId) return { kind: "open" as const };
      return s;
    });
    this.update({ slots });
  }

  start() {
    if (this.view.phase !== "lobby") return;
    const seats: Seat[] = this.view.slots.map((s, i) => {
      if (s.kind === "player" && s.owner) {
        const m = this.view.members.find((x) => x.id === s.owner);
        return { name: m?.name ?? PLAYER_META[i].label, kind: "human", owner: s.owner };
      }
      return { name: BOT_NAMES[i], kind: s.kind === "hard" ? "hard" : "easy" };
    });
    this.turnStart = Date.now();
    this.update({ phase: "game", session: startSession(seats, this.view.timeControl), gameId: this.view.gameId + 1 });
  }

  rematch() {
    const session = this.view.session;
    if (!session) return;
    this.turnStart = Date.now();
    this.update({
      phase: "game",
      session: startSession(session.seats, session.timeControl),
      gameId: this.view.gameId + 1,
    });
  }

  setTimeControl(tc: TimeControl | null) {
    if (this.view.phase !== "lobby") return;
    this.update({ timeControl: tc });
  }

  toLobby() {
    // Drop seats of players who are gone.
    const present = new Set(this.view.members.filter((m) => m.connected).map((m) => m.id));
    this.update({
      phase: "lobby",
      session: null,
      members: this.view.members.filter((m) => m.connected),
      slots: this.view.slots.map((s) => (s.kind === "player" && !present.has(s.owner!) ? { kind: "open" as const } : s)),
    });
  }

  /** Hands a seat whose player has left over to a bot, mid-game. */
  botify(p: Player) {
    const session = this.view.session;
    if (!session) return;
    const seats = session.seats.map((s, i) => (i === p ? { name: `${s.name} (bot)`.slice(0, 22), kind: "easy" as const } : s));
    this.update({ session: { ...session, seats } });
  }

  leave() {
    this.broadcast({ t: "closed" });
    forgetHostRoom();
    this.dispose();
  }

  /** Try registering the room again after the matchmaking service couldn't be reached. */
  retry() {
    if (this.disposed) return;
    this.set({ status: "connecting", error: null });
    this.peer?.destroy();
    this.open();
  }

  dispose() {
    this.disposed = true;
    window.clearTimeout(this.openTimer);
    window.clearInterval(this.heartbeat);
    // Give the "closed" message a moment to flush before tearing down.
    const peer = this.peer;
    window.setTimeout(() => peer?.destroy(), 250);
  }

  private snapshot(): Snapshot {
    return {
      phase: this.view.phase,
      slots: this.view.slots,
      members: this.view.members,
      seats: this.view.session?.seats ?? null,
      timeControl: this.view.session?.timeControl ?? this.view.timeControl,
      actions: this.view.session?.actions ?? [],
      gameId: this.view.gameId,
    };
  }

  private update(patch: Partial<NetView>) {
    this.set(patch);
    const snap: HostMsg = { t: "snap", snap: this.snapshot() };
    this.broadcast(snap);
    this.persist();
  }

  private sendSnap(conn: DataConnection) {
    if (conn.open) conn.send({ t: "snap", snap: this.snapshot() } satisfies HostMsg);
  }

  private broadcast(msg: HostMsg) {
    for (const conn of this.conns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  private persist() {
    if (this.disposed) return;
    save(HOST_KEY, { code: this.view.code, myId: this.view.myId, name: this.name, snap: this.snapshot() } satisfies SavedHost);
  }
}

// ─── Client ──────────────────────────────────────────────────────────────────

export class ClientRoom extends Room {
  private conn: DataConnection | null = null;
  private joinAttempt = 1;
  private brokerTimer = 0;
  private name: string;
  private retries = 0;
  private everConnected = false;
  private retryTimer = 0;
  private closedByHost = false;
  private lastHeard = 0;
  private watchdog = 0;
  private onPageHide = () => this.send({ t: "bye" });

  constructor(code: string, name: string) {
    super("client", code, myClientId());
    this.name = cleanName(name) || "Guest";
    this.openPeer();
    this.watchdog = window.setInterval(() => {
      const conn = this.conn;
      if (conn?.open && Date.now() - this.lastHeard > SILENCE_MS) {
        this.conn = null;
        conn.close();
        this.scheduleRetry(true);
      }
    }, PING_MS);
    window.addEventListener("pagehide", this.onPageHide);
  }

  private openPeer() {
    if (this.disposed) return;
    const peer = new Peer(peerOptions());
    this.peer = peer;
    window.clearTimeout(this.brokerTimer);
    if (!this.everConnected) {
      this.brokerTimer = window.setTimeout(() => {
        if (this.peer === peer && !peer.open && !this.disposed) {
          this.failJoin("Couldn't reach the matchmaking service. Check your connection and try again.");
        }
      }, BROKER_TIMEOUT_MS);
    }
    peer.on("open", () => {
      window.clearTimeout(this.brokerTimer);
      this.connect();
    });
    peer.on("disconnected", () => {
      if (!this.disposed && !peer.destroyed) {
        window.setTimeout(() => {
          if (!this.disposed && !peer.destroyed && peer.disconnected) peer.reconnect();
        }, RETRY_MS);
      }
    });
    peer.on("error", (err) => {
      if (this.peer !== peer) return; // a discarded attempt
      const type = (err as { type?: string }).type ?? "";
      if (type === "peer-unavailable") {
        if (!this.everConnected) this.failJoin(describePeerError(type));
        else this.scheduleRetry();
        return;
      }
      if (!this.everConnected) {
        this.failJoin(describePeerError(type));
      } else if (peer.destroyed) {
        this.scheduleRetry(true);
      }
    });
  }

  private connect() {
    if (this.disposed || !this.peer || this.peer.destroyed) return;
    const conn = this.peer.connect(ID_PREFIX + this.view.code.toLowerCase(), { reliable: true });
    this.conn = conn;
    // A direct link can fail silently (e.g. strict firewalls), so don't wait forever.
    const LINK_FAIL =
      "Couldn't connect to the host. Mobile data or a strict Wi-Fi/VPN can block game connections — try again, or switch networks.";
    const timeout = window.setTimeout(() => {
      if (this.conn !== conn || conn.open || this.disposed) return;
      this.conn = null;
      conn.close();
      if (this.everConnected) this.scheduleRetry(true);
      else this.failJoin(LINK_FAIL);
    }, LINK_TIMEOUT_MS);
    conn.on("open", () => {
      window.clearTimeout(timeout);
      if (this.conn !== conn) return;
      this.everConnected = true;
      this.retries = 0;
      this.lastHeard = Date.now();
      conn.send({ t: "hello", id: this.view.myId, name: this.name } satisfies ClientMsg);
      this.set({ status: "online", error: null });
    });
    conn.on("data", (raw) => {
      if (this.conn !== conn || !isMessage(raw)) return;
      this.lastHeard = Date.now();
      this.receive(raw as HostMsg);
    });
    const lost = () => {
      if (this.conn !== conn || this.disposed) return;
      window.clearTimeout(timeout);
      this.conn = null;
      // A link that fails before it ever opened used to be dropped silently, leaving
      // "Connecting…" on screen forever. Now it retries, then reports the failure.
      if (this.everConnected) this.scheduleRetry();
      else this.failJoin(LINK_FAIL);
    };
    conn.on("close", lost);
    conn.on("error", lost);
    watchLink(conn, () => {
      if (this.conn !== conn) return;
      conn.close();
      lost();
    });
  }

  /** A first-join attempt failed: try again with a fresh connection, or give up clearly. */
  private failJoin(message: string) {
    if (this.disposed || this.everConnected || this.closedByHost) return;
    window.clearTimeout(this.brokerTimer);
    window.clearTimeout(this.retryTimer);
    this.retryTimer = 0;
    const conn = this.conn;
    this.conn = null;
    conn?.close();
    // "No room with that code" won't fix itself by retrying.
    const final = this.joinAttempt >= JOIN_ATTEMPTS || message === describePeerError("peer-unavailable");
    if (final) {
      this.peer?.destroy();
      this.set({ status: "error", error: message, joinAttempt: this.joinAttempt });
      return;
    }
    this.joinAttempt++;
    this.set({ status: "connecting", error: null, joinAttempt: this.joinAttempt });
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = 0;
      this.peer?.destroy();
      this.openPeer();
    }, 1200);
  }

  private scheduleRetry(newPeer = false) {
    if (this.disposed || this.retryTimer || this.closedByHost) return;
    if (this.retries++ >= MAX_RETRIES) {
      this.set({ status: "lost", error: "Lost connection to the host." });
      return;
    }
    this.set({ status: "reconnecting" });
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = 0;
      if (newPeer || !this.peer || this.peer.destroyed) {
        this.peer?.destroy();
        this.openPeer();
      } else if (this.peer.disconnected) {
        this.peer.reconnect();
        this.connect();
      } else {
        this.connect();
      }
    }, RETRY_MS);
  }

  /** Try again after the connection was given up on. */
  retry() {
    this.retries = 0;
    this.closedByHost = false;
    if (!this.everConnected) {
      // Never got in: start the join over.
      this.joinAttempt = 1;
      this.set({ status: "connecting", error: null, joinAttempt: 1 });
      this.peer?.destroy();
      this.openPeer();
      return;
    }
    this.set({ status: "reconnecting", error: null });
    this.scheduleRetry(true);
  }

  private receive(msg: HostMsg) {
    switch (msg.t) {
      case "ping":
        this.send({ t: "pong" });
        return;
      case "snap":
        this.applySnap(msg.snap);
        return;
      case "act": {
        const session = this.view.session;
        if (!session || msg.gameId !== this.view.gameId) return this.requestSync();
        const len = session.actions.length;
        if (msg.index < len) {
          // Already applied optimistically. If the host recorded it differently (its clock
          // is authoritative), rewind to that point and take the host's version.
          if (!sameAction(session.actions[msg.index], msg.action)) {
            try {
              const base: Session = {
                ...session,
                timeline: session.timeline.slice(0, msg.index + 1),
                actions: session.actions.slice(0, msg.index),
              };
              this.set({ session: perform(base, msg.action) });
            } catch {
              this.requestSync();
            }
          }
          return;
        }
        if (msg.index > len) return this.requestSync();
        try {
          this.set({ session: perform(session, msg.action) });
        } catch {
          this.requestSync();
        }
        return;
      }
      case "closed":
        this.closedByHost = true;
        window.clearTimeout(this.retryTimer);
        this.set({ status: "lost", error: "The host closed the room." });
        this.conn?.close();
        this.conn = null;
        return;
    }
  }

  private applySnap(snap: Snapshot) {
    let session = this.view.session;
    if (!snap.seats) {
      session = null;
    } else {
      const sameGame = session && snap.gameId === this.view.gameId;
      const local = session?.actions ?? [];
      const prefixOk =
        sameGame && local.length <= snap.actions.length && local.every((a, i) => sameAction(a, snap.actions[i]));
      try {
        if (session && prefixOk) {
          let s: Session = { ...session, seats: snap.seats };
          for (const a of snap.actions.slice(local.length)) s = perform(s, a);
          session = s;
        } else {
          session = buildSession(snap.seats, validTimeControl(snap.timeControl), snap.actions);
        }
      } catch {
        session = null;
      }
    }
    this.set({
      phase: snap.phase,
      slots: snap.slots,
      members: snap.members,
      gameId: snap.gameId,
      timeControl: validTimeControl(snap.timeControl),
      session,
    });
  }

  private requestSync() {
    this.send({ t: "resync" });
  }

  private send(msg: ClientMsg) {
    if (this.conn?.open) this.conn.send(msg);
  }

  claim(p: Player) {
    this.send({ t: "claim", seat: p });
  }

  unclaim() {
    this.send({ t: "unclaim" });
  }

  submit(action: Action, expectIndex: number) {
    const session = this.view.session;
    if (!session || expectIndex !== session.actions.length || this.view.status !== "online") return;
    try {
      // Optimistic: show our own move at once; the host confirms or resyncs us.
      this.set({ session: perform(session, action) });
    } catch {
      return;
    }
    this.send({ t: "act", gameId: this.view.gameId, index: expectIndex, action });
  }

  leave() {
    this.send({ t: "bye" });
    this.disposed = true;
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.brokerTimer);
    window.clearInterval(this.watchdog);
    window.removeEventListener("pagehide", this.onPageHide);
    const peer = this.peer;
    window.setTimeout(() => peer?.destroy(), 250);
  }
}

export type AnyRoom = HostRoom | ClientRoom;

/** Room code from a `#/room/CODE` link, if present. */
export function codeFromHash(hash = window.location.hash): string | null {
  const m = /^#\/room\/([A-Za-z0-9]+)/.exec(hash);
  if (!m) return null;
  const code = normalizeCode(m[1]);
  return isValidCode(code) ? code : null;
}
