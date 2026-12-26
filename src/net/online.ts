import { type Player, PLAYERS } from "../engine/board";
import type { Castle, PromotionType, TimeControl } from "../engine/rules";
import { BOT_NAMES, PLAYER_META, type Seat } from "../game/players";
import { type Action, type Session, buildSession, current, performOn, startSession, validTimeControl } from "../game/store";
import { load, remove, save } from "../game/storage";
import { type Identity, createIdentity } from "./crypto";
import { Mesh } from "./mesh";
import { clearTimer, setTicker } from "./timers";

/**
 * Online play without a game server of our own.
 *
 * The host's browser is the referee: it validates every move with the same rules engine,
 * runs the bots and tells everyone the result. Messages travel through public relays
 * (relay.ts), encrypted (crypto.ts), or directly between browsers when possible (direct.ts).
 *
 * Any message may be lost, repeated or late, so nothing depends on a single one arriving:
 *  - The host numbers every change (`rev`). Its heartbeat carries the number, and a guest
 *    that is behind asks for a full snapshot.
 *  - Guests repeat each request until the host acknowledges it; the host ignores repeats.
 *  - Guests keep knocking until the host answers, however long the host is away.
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

/** Actions as sent and stored: [from, to, promotion, castle, elapsed], or a letter. */
type WireAction = [number, number, PromotionType | 0, Castle | 0, number | 0] | "r" | "t" | "c";

interface Snapshot {
  phase: "lobby" | "game";
  slots: Slot[];
  members: Member[];
  seats: Seat[] | null;
  timeControl: TimeControl | null;
  actions: WireAction[];
  gameId: number;
  /** Time already used on the current turn, ms. */
  spent: number;
}

type Request =
  | { op: "claim"; seat: Player }
  | { op: "unclaim" }
  | { op: "act"; gameId: number; index: number; action: WireAction };

type ClientMsg =
  | { t: "hello"; name: string }
  | { t: "beat" }
  | { t: "req"; rid: string; req: Request }
  | { t: "away" }
  | { t: "bye" };

/** `epoch` identifies one run of the host's page; `rev` counts changes within it. */
type HostMsg =
  | { t: "snap"; epoch: number; rev: number; snap: Snapshot }
  | { t: "act"; epoch: number; rev: number; gameId: number; index: number; action: WireAction }
  | { t: "beat"; epoch: number; rev: number }
  | { t: "ack"; rid: string; ok: boolean }
  | { t: "closed" }
  | { t: "full" };

/**
 * connecting: first attempt · reconnecting: was in, lost touch · closed: over for good.
 */
export type NetStatus = "connecting" | "online" | "reconnecting" | "closed";
/** While not online: are we missing the network, or just the host? */
export type NetStage = "network" | "host" | "host-away";

export interface NetView {
  role: "host" | "client";
  code: string;
  myId: string;
  status: NetStatus;
  stage: NetStage;
  /** Why the room is closed. */
  error: string | null;
  phase: "lobby" | "game";
  slots: Slot[];
  members: Member[];
  session: Session | null;
  gameId: number;
  /** The clock setting chosen in the lobby. */
  timeControl: TimeControl | null;
  /** When the current turn began, by this device's clock. */
  turnStart: number;
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
const HOST_KEY = "3todie:host:v2";
const IDENTITY_KEY = "3todie:identity";
const MAX_MEMBERS = 16;

export const TIMING = {
  tick: 1000,
  beat: 5000,
  knock: 2000,
  /** Silence after which a guest asks the host for a sign of life, then shows it's reconnecting. */
  probe: 11_000,
  lost: 20_000,
  /** Silence after which the host shows a player as gone. */
  gone: 25_000,
  /** How long an absent player keeps their lobby seat. */
  lobbyGrace: 120_000,
  resend: 1500,
  /** Unanswered knocking before we tell the guest the host seems to be away. */
  hostAway: 9000,
};

/** Grace for network lag when a move arrives just after the mover's clock hit zero. */
const LAG_GRACE_MS = 1000;

export function randomCode(): string {
  const bytes = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function normalizeCode(raw: string): string {
  // Pasting a whole invite link works too.
  const link = /room\/([a-z0-9]+)/i.exec(raw);
  return (link ? link[1] : raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
}

export const isValidCode = (code: string) =>
  code.length === CODE_LENGTH && [...code].every((ch) => CODE_ALPHABET.includes(ch));

export function roomLink(code: string): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}#/room/${code}`;
}

/** Room code from a `#/room/CODE` link, if present. */
export function codeFromHash(hash = window.location.hash): string | null {
  const m = /^#\/room\/([A-Za-z0-9]+)/.exec(hash);
  if (!m) return null;
  const code = normalizeCode(m[1]);
  return isValidCode(code) ? code : null;
}

export const cleanName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 16);

/** A per-tab identity, so a reload keeps your seat but two tabs are two players. */
function guestIdentity(): Identity {
  try {
    const saved = window.sessionStorage.getItem(IDENTITY_KEY);
    if (saved) return createIdentity(saved);
  } catch {
    /* no storage, or a damaged value: start afresh */
  }
  const me = createIdentity();
  try {
    window.sessionStorage.setItem(IDENTITY_KEY, me.secret);
  } catch {
    /* a reload will count as a new player */
  }
  return me;
}

// ─── Actions on the wire ─────────────────────────────────────────────────────

export function encodeAction(a: Action): WireAction {
  if (a.type !== "move") return a.type === "resign" ? "r" : a.type === "timeout" ? "t" : "c";
  const { from, to, promotion, castle } = a.move;
  return [from, to, promotion ?? 0, castle ?? 0, Math.round(a.elapsed ?? 0)];
}

export function decodeAction(w: WireAction): Action {
  if (w === "r") return { type: "resign" };
  if (w === "t") return { type: "timeout" };
  if (w === "c") return { type: "claim" };
  if (!Array.isArray(w)) throw new Error("Unreadable action");
  const [from, to, promotion, castle, elapsed] = w;
  return {
    type: "move",
    move: { from, to, ...(promotion ? { promotion } : {}), ...(castle ? { castle } : {}) },
    ...(elapsed > 0 ? { elapsed } : {}),
  };
}

const sameAction = (a: Action, b: Action) => JSON.stringify(encodeAction(a)) === JSON.stringify(encodeAction(b));

function isMessage(x: unknown): x is { t: string } {
  return !!x && typeof x === "object" && typeof (x as { t?: unknown }).t === "string";
}

// ─── Shared by host and guest ────────────────────────────────────────────────

type Listener = () => void;

abstract class Room {
  private listeners = new Set<Listener>();
  private ticker = 0;
  private hiddenAt = 0;
  protected mesh!: Mesh;
  protected me: Identity;
  protected disposed = false;
  view: NetView;

  constructor(role: "host" | "client", code: string, me: Identity) {
    this.me = me;
    this.view = {
      role,
      code,
      myId: me.id,
      status: "connecting",
      stage: "network",
      error: null,
      phase: "lobby",
      slots: PLAYERS.map(() => ({ kind: "open" as const })),
      members: [],
      session: null,
      gameId: 0,
      timeControl: null,
      turnStart: Date.now(),
    };
  }

  /** Called at the end of subclass constructors, once their fields exist. */
  protected connect() {
    this.mesh = new Mesh(this.view.code, this.me, {
      message: (from, msg) => {
        if (!this.disposed && isMessage(msg)) this.receive(from, msg);
      },
      status: () => this.onNetwork(),
      allowDirect: (id) => this.view.members.some((m) => m.id === id),
    });
    this.ticker = setTicker(() => this.tick(), TIMING.tick);
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.wake);
      window.addEventListener("pagehide", this.onHide);
      window.addEventListener("pageshow", this.onShow);
      document.addEventListener("visibilitychange", this.onVisibility);
    }
  }

  protected abstract receive(from: string, msg: { t: string }): void;
  protected abstract onNetwork(): void;
  protected abstract tick(): void;
  /** The device woke up or came back online. */
  protected abstract onWake(): void;
  protected onHide = () => {};

  private wake = () => {
    if (this.disposed) return;
    // Sockets that slept through a suspension often look open but are dead.
    this.mesh.kick();
    this.onWake();
  };
  private onShow = (e: PageTransitionEvent) => {
    if (e.persisted) this.wake();
  };
  private onVisibility = () => {
    if (document.visibilityState === "hidden") this.hiddenAt = Date.now();
    else if (this.hiddenAt && Date.now() - this.hiddenAt > 4000) this.wake();
  };

  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getView = () => this.view;

  protected set(patch: Partial<NetView>) {
    if (this.disposed) return;
    const keys = Object.keys(patch) as (keyof NetView)[];
    if (keys.every((k) => Object.is(this.view[k], patch[k]))) return;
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

  protected dispose() {
    this.disposed = true;
    clearTimer(this.ticker);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.wake);
      window.removeEventListener("pagehide", this.onHide);
      window.removeEventListener("pageshow", this.onShow);
      document.removeEventListener("visibilitychange", this.onVisibility);
    }
    this.mesh.close();
  }
}

// ─── Host ────────────────────────────────────────────────────────────────────

interface SavedHost {
  code: string;
  secret: string;
  name: string;
  snap: Snapshot;
}

export function savedHostRoom(): SavedHost | null {
  const s = load<SavedHost>(HOST_KEY);
  if (!s || typeof s.code !== "string" || typeof s.secret !== "string" || !s.snap || !Array.isArray(s.snap.actions)) return null;
  return s;
}

/**
 * Only one tab may host a room: opening your own invite link in a second tab should join
 * the room, not start a rival copy. Returns a release function, or null if it's taken.
 */
export async function claimHosting(code: string): Promise<(() => void) | null> {
  if (typeof navigator === "undefined" || !navigator.locks) return () => {};
  const attempt = () =>
    new Promise<(() => void) | null>((resolve) => {
      navigator.locks
        .request(`3todie-host-${code}`, { ifAvailable: true }, (lock) =>
          lock ? new Promise<void>((release) => resolve(release)) : resolve(null),
        )
        .catch(() => resolve(() => {}));
    });
  for (let i = 0; i < 3; i++) {
    const release = await attempt();
    if (release) return release;
    // After a reload the previous page may need a moment to let go.
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

export class HostRoom extends Room {
  private name: string;
  private release: () => void;
  private epoch = Date.now();
  private rev = 1;
  private lastSeen = new Map<string, number>();
  private goneSince = new Map<string, number>();
  /** Results of recent requests, so a repeat gets the same answer without running twice. */
  private answered = new Map<string, boolean>();
  private lastBeat = 0;
  private lastTick = Date.now();

  constructor(name: string, opts: { code?: string; resume?: SavedHost; release?: () => void } = {}) {
    const { resume } = opts;
    super("host", resume?.code ?? opts.code ?? randomCode(), createIdentity(resume?.secret));
    this.name = cleanName(name) || "Host";
    this.release = opts.release ?? (() => {});
    const myId = this.me.id;
    if (resume) {
      const snap = resume.snap;
      let session: Session | null = null;
      try {
        session = snap.seats ? buildSession(snap.seats, validTimeControl(snap.timeControl), snap.actions.map(decodeAction)) : null;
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
        members: snap.members.map((m) => (m.id === myId ? { ...m, name: this.name, connected: true } : { ...m, connected: false })),
      };
    } else {
      this.view = {
        ...this.view,
        slots: [{ kind: "player", owner: myId }, { kind: "open" }, { kind: "open" }, { kind: "open" }],
        members: [{ id: myId, name: this.name, connected: true, host: true }],
      };
    }
    this.connect();
    this.persist();
  }

  protected onNetwork() {
    if (this.mesh.ready()) {
      const wasDown = this.view.status !== "online";
      this.set({ status: "online" });
      // Announce ourselves on every relay as it comes up: a guest may only be on that one.
      if (wasDown || Date.now() - this.lastBeat > 300) this.beat(true);
    } else if (this.view.status === "online") {
      this.set({ status: "reconnecting", stage: "network" });
    }
  }

  protected onWake() {
    // Give everyone a fresh chance to answer before calling them gone.
    for (const id of this.lastSeen.keys()) this.lastSeen.set(id, Date.now());
    this.beat(true);
  }

  private guests = () => this.view.members.filter((m) => m.id !== this.me.id).map((m) => m.id);

  /** `announce` also reaches people who are knocking but not in yet. */
  private beat(announce = false) {
    this.lastBeat = Date.now();
    const ids = announce ? ["anyone"] : this.guests();
    if (ids.length) this.mesh.broadcast(ids, { t: "beat", epoch: this.epoch, rev: this.rev } satisfies HostMsg);
  }

  protected tick() {
    const now = Date.now();
    // If this page itself was asleep, the silence was ours, not theirs.
    if (now - this.lastTick > 6000) this.onWake();
    this.lastTick = now;
    if (now - this.lastBeat >= TIMING.beat) this.beat();
    for (const m of this.view.members) {
      if (m.id === this.me.id) continue;
      if (m.connected && now - (this.lastSeen.get(m.id) ?? 0) > TIMING.gone) this.markGone(m.id);
      else if (!m.connected && this.view.phase === "lobby") {
        const since = this.goneSince.get(m.id) ?? now;
        this.goneSince.set(m.id, since);
        if (now - since > TIMING.lobbyGrace) this.removeMember(m.id);
      }
    }
  }

  private markGone(id: string) {
    this.goneSince.set(id, Date.now());
    this.mesh.dropDirect(id);
    this.update({ members: this.view.members.map((m) => (m.id === id ? { ...m, connected: false } : m)) });
  }

  private removeMember(id: string) {
    this.goneSince.delete(id);
    this.lastSeen.delete(id);
    this.mesh.dropDirect(id);
    this.update({
      members: this.view.members.filter((m) => m.id !== id),
      slots: this.view.slots.map((s) => (s.owner === id ? { kind: "open" as const } : s)),
    });
  }

  protected receive(from: string, raw: { t: string }) {
    const msg = raw as ClientMsg;
    const member = this.view.members.find((m) => m.id === from);
    if (msg.t === "hello") return this.welcome(from, cleanName(String(msg.name ?? "")) || "Guest", member);
    if (!member) return;
    if (msg.t === "bye") {
      // Mid-game they keep their seat, in case they come back.
      if (this.view.phase === "lobby") this.removeMember(from);
      else this.markGone(from);
      return;
    }
    if (msg.t === "away") return this.markGone(from);
    this.lastSeen.set(from, Date.now());
    if (!member.connected) this.update({ members: this.view.members.map((m) => (m.id === from ? { ...m, connected: true } : m)) });
    if (msg.t === "req") {
      let ok = this.answered.get(msg.rid);
      if (ok === undefined) {
        ok = this.handle(from, msg.req);
        this.answered.set(msg.rid, ok);
        if (this.answered.size > 300) this.answered.delete(this.answered.keys().next().value!);
      }
      this.mesh.send(from, { t: "ack", rid: msg.rid, ok } satisfies HostMsg);
      // They have the wrong picture: show them the right one.
      if (!ok) this.sendSnap(from);
    }
  }

  private welcome(id: string, name: string, member: Member | undefined) {
    if (!member && this.view.members.length >= MAX_MEMBERS) {
      this.mesh.send(id, { t: "full" } satisfies HostMsg);
      return;
    }
    this.lastSeen.set(id, Date.now());
    if (member?.connected && member.name === name) return this.sendSnap(id);
    if (member) {
      this.update({ members: this.view.members.map((m) => (m.id === id ? { ...m, name, connected: true } : m)) });
      return;
    }
    // Newcomers sit down straight away; they can still move or stand up.
    const free = this.view.phase === "lobby" ? this.view.slots.findIndex((s) => s.kind === "open") : -1;
    this.update({
      members: [...this.view.members, { id, name, connected: true, host: false }],
      slots: this.view.slots.map((s, i) => (i === free ? { kind: "player" as const, owner: id } : s)),
    });
  }

  private handle(id: string, req: Request): boolean {
    switch (req?.op) {
      case "claim": {
        if (this.view.phase !== "lobby" || this.view.slots[req.seat]?.kind !== "open") return false;
        this.update({
          slots: this.view.slots.map((s, i) => {
            if (i === req.seat) return { kind: "player" as const, owner: id };
            return s.owner === id ? { kind: "open" as const } : s;
          }),
        });
        return true;
      }
      case "unclaim": {
        if (this.view.phase !== "lobby") return false;
        this.update({ slots: this.view.slots.map((s) => (s.owner === id ? { kind: "open" as const } : s)) });
        return true;
      }
      case "act":
        try {
          return req.gameId === this.view.gameId && this.apply(decodeAction(req.action), req.index, id);
        } catch {
          return false;
        }
      default:
        return false;
    }
  }

  /** Validates and applies an action on behalf of `by`; broadcasts it on success. */
  private apply(action: Action, index: number, by: string): boolean {
    const session = this.view.session;
    if (this.view.phase !== "game" || !session || index !== session.actions.length) return false;
    const state = current(session);
    if (state.result) return false;
    const seat = session.seats[state.turn];
    const isHost = by === this.me.id;
    const allowed = action.type === "timeout" ? isHost : seat.kind === "human" ? seat.owner === by : isHost;
    if (!allowed) return false;

    // The host's own stopwatch is the only one that counts.
    let act: Action = action;
    const spent = Date.now() - this.view.turnStart;
    const left = state.clock?.remaining[state.turn];
    if (action.type === "timeout") {
      if (left === undefined || spent < left - 500) return false;
    } else if (action.type === "move") {
      if (left === undefined) act = { type: "move", move: action.move };
      else if (spent > left + LAG_GRACE_MS) act = { type: "timeout" };
      else act = { type: "move", move: action.move, elapsed: Math.round(Math.min(spent, left)) };
    }

    let next: Session;
    try {
      next = performOn(session, act);
    } catch {
      return false;
    }
    this.set({ session: next, turnStart: Date.now() });
    this.rev++;
    this.toAll({ t: "act", epoch: this.epoch, rev: this.rev, gameId: this.view.gameId, index, action: encodeAction(act) });
    this.persist();
    return true;
  }

  submit(action: Action, expectIndex: number) {
    this.apply(action, expectIndex, this.me.id);
  }

  // ── Host-only controls ───────────────────────────────────────────────────

  setSlot(p: Player, kind: SlotKind) {
    if (this.view.phase !== "lobby") return;
    this.update({
      slots: this.view.slots.map((s, i) => {
        if (i === p) return kind === "player" ? { kind, owner: this.me.id } : { kind };
        // Taking a seat yourself leaves your previous one.
        return kind === "player" && s.owner === this.me.id ? { kind: "open" as const } : s;
      }),
    });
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
    this.newGame(startSession(seats, this.view.timeControl));
  }

  rematch() {
    const session = this.view.session;
    if (session) this.newGame(startSession(session.seats, session.timeControl));
  }

  private newGame(session: Session) {
    this.update({ phase: "game", session, gameId: this.view.gameId + 1, turnStart: Date.now() });
  }

  setTimeControl(tc: TimeControl | null) {
    if (this.view.phase === "lobby") this.update({ timeControl: tc });
  }

  toLobby() {
    // Drop seats of players who are gone.
    const members = this.view.members.filter((m) => m.connected);
    this.update({
      phase: "lobby",
      session: null,
      members,
      slots: this.view.slots.map((s) =>
        s.kind === "player" && !members.some((m) => m.id === s.owner) ? { kind: "open" as const } : s,
      ),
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
    this.toAll({ t: "closed" });
    remove(HOST_KEY);
    this.dispose();
    this.release();
  }

  private snapshot(): Snapshot {
    const { phase, slots, members, session, timeControl, gameId, turnStart } = this.view;
    return {
      phase,
      slots,
      members,
      seats: session?.seats ?? null,
      timeControl: session?.timeControl ?? timeControl,
      actions: (session?.actions ?? []).map(encodeAction),
      gameId,
      spent: Date.now() - turnStart,
    };
  }

  private snapMsg = (): HostMsg => ({ t: "snap", epoch: this.epoch, rev: this.rev, snap: this.snapshot() });

  private update(patch: Partial<NetView>) {
    this.set(patch);
    this.rev++;
    this.toAll(this.snapMsg());
    this.persist();
  }

  private sendSnap(id: string) {
    this.mesh.send(id, this.snapMsg());
  }

  private toAll(msg: HostMsg) {
    const ids = this.view.members.filter((m) => m.connected && m.id !== this.me.id).map((m) => m.id);
    if (ids.length) this.mesh.broadcast(ids, msg);
  }

  private persist() {
    if (this.disposed) return;
    save(HOST_KEY, { code: this.view.code, secret: this.me.secret, name: this.name, snap: this.snapshot() } satisfies SavedHost);
  }
}

// ─── Guest ───────────────────────────────────────────────────────────────────

interface Pending {
  rid: string;
  req: Request;
  sentAt: number;
  tries: number;
}

export class ClientRoom extends Room {
  private name: string;
  /** Pinned the first time the host answers. */
  private hostId: string | null = null;
  private epoch = 0;
  private rev = 0;
  private lastHeard = 0;
  private lastHello = 0;
  private lastBeat = 0;
  private knockingSince = 0;
  private pending: Pending[] = [];
  private directTries = 0;
  private lastDirect = 0;

  constructor(code: string, name: string) {
    super("client", code, guestIdentity());
    this.name = cleanName(name) || "Guest";
    this.connect();
  }

  protected override onHide = () => {
    // Tell the host at once rather than letting them wait for a timeout. Our seat is kept.
    if (this.hostId) this.mesh.send(this.hostId, { t: "away" } satisfies ClientMsg);
  };

  protected onNetwork() {
    if (this.view.status === "online" || this.view.status === "closed") return;
    if (!this.mesh.ready()) this.set({ stage: "network" });
    else if (this.view.stage === "network") {
      this.knockingSince = Date.now();
      this.set({ stage: "host" });
      this.hello();
    } else if (Date.now() - this.lastHello > 400) {
      // One more relay just came up; it may be the one the host is on.
      this.hello();
    }
  }

  protected onWake() {
    if (this.view.status !== "closed") this.hello();
  }

  private hello() {
    this.lastHello = Date.now();
    const msg: ClientMsg = { t: "hello", name: this.name };
    if (this.hostId) this.mesh.send(this.hostId, msg, true);
    else this.mesh.broadcast(["host"], msg);
  }

  protected tick() {
    if (this.view.status === "closed") return;
    const now = Date.now();
    if (this.view.status !== "online") {
      if (this.mesh.ready()) {
        if (now - this.lastHello >= TIMING.knock) this.hello();
        if (this.view.stage === "host" && now - this.knockingSince > TIMING.hostAway) this.set({ stage: "host-away" });
      }
      return;
    }

    const quiet = now - this.lastHeard;
    if (quiet > TIMING.lost) {
      if (this.hostId) this.mesh.dropDirect(this.hostId);
      this.knockingSince = now;
      this.set({ status: "reconnecting", stage: this.mesh.ready() ? "host" : "network" });
      this.hello();
      return;
    }
    if (quiet > TIMING.probe && now - this.lastHello >= TIMING.knock) this.hello();

    for (const p of this.pending) {
      if (now - p.sentAt < TIMING.resend) continue;
      p.sentAt = now;
      p.tries++;
      this.mesh.send(this.hostId!, { t: "req", rid: p.rid, req: p.req } satisfies ClientMsg, true);
    }
    if (now - this.lastBeat >= TIMING.beat) {
      this.lastBeat = now;
      this.mesh.send(this.hostId!, { t: "beat" } satisfies ClientMsg);
    }
    if (!this.mesh.isDirect(this.hostId!) && this.directTries < 4 && now - this.lastDirect > 30_000) {
      this.lastDirect = now;
      this.directTries++;
      this.mesh.connectDirect(this.hostId!);
    }
  }

  protected receive(from: string, raw: { t: string }) {
    const msg = raw as HostMsg;
    if (this.view.status === "closed") return;
    if (this.hostId === null) {
      if (msg.t === "full") return this.end("This room is full.");
      // A beat before we've been let in means the host just came (back) to life.
      if (msg.t === "beat" && Date.now() - this.lastHello > 400) this.hello();
      if (msg.t !== "snap" || !msg.snap?.members?.some((m) => m.host && m.id === from)) return;
      this.hostId = from;
    }
    if (from !== this.hostId) return;
    this.lastHeard = Date.now();

    switch (msg.t) {
      case "snap":
        if (msg.epoch < this.epoch || (msg.epoch === this.epoch && msg.rev < this.rev)) return;
        this.applySnap(msg.snap);
        this.epoch = msg.epoch;
        this.rev = msg.rev;
        this.set({ status: "online", error: null });
        return;
      case "beat":
        if (msg.epoch !== this.epoch || msg.rev > this.rev || this.view.status !== "online") this.hello();
        return;
      case "act":
        if (msg.epoch === this.epoch && msg.rev <= this.rev) return;
        if (msg.epoch !== this.epoch || msg.rev !== this.rev + 1 || !this.applyAct(msg)) return this.hello();
        this.rev = msg.rev;
        return;
      case "ack": {
        const p = this.pending.find((x) => x.rid === msg.rid);
        this.pending = this.pending.filter((x) => x !== p);
        // Refused: our optimistic move has to go. The host sends a snapshot along; in case
        // it already arrived (or never will), ask again.
        if (p && !msg.ok) this.hello();
        return;
      }
      case "closed":
        this.end("The host closed the room.");
    }
  }

  private end(error: string) {
    this.pending = [];
    this.set({ status: "closed", error });
  }

  private applyAct(msg: Extract<HostMsg, { t: "act" }>): boolean {
    const session = this.view.session;
    if (!session || msg.gameId !== this.view.gameId || msg.index > session.actions.length) return false;
    try {
      const action = decodeAction(msg.action);
      // Our own move is already on the board, but the host's version (its clock) counts.
      const base =
        msg.index < session.actions.length
          ? {
              ...session,
              timeline: session.timeline.slice(0, msg.index + 1),
              actions: session.actions.slice(0, msg.index),
            }
          : session;
      if (base !== session && sameAction(session.actions[msg.index], action)) return true;
      this.set({ session: performOn(base, action), turnStart: Date.now() });
      return true;
    } catch {
      return false;
    }
  }

  private applySnap(snap: Snapshot) {
    const old = this.view.session;
    let session: Session | null = null;
    let turnStart = Date.now() - (snap.spent || 0);
    if (snap.seats) {
      const incoming = snap.actions.map(decodeAction);
      const local = old && snap.gameId === this.view.gameId ? old.actions : null;
      const agrees = (n: number) => !!local && incoming.slice(0, n).every((a, i) => sameAction(a, local[i]));
      const ownMovePending =
        local?.length === incoming.length + 1 &&
        this.pending.some((p) => p.req.op === "act" && p.req.gameId === snap.gameId && p.req.index === incoming.length);
      if (old && local && ownMovePending && agrees(incoming.length)) {
        // Sent just before our move reached the host: don't make the piece jump back.
        session = { ...old, seats: snap.seats };
        turnStart = this.view.turnStart;
      } else if (old && local && local.length <= incoming.length && agrees(local.length)) {
        session = { ...old, seats: snap.seats };
        for (const a of incoming.slice(local.length)) session = performOn(session, a);
      } else {
        session = buildSession(snap.seats, validTimeControl(snap.timeControl), incoming);
      }
    }
    this.set({
      phase: snap.phase,
      slots: snap.slots,
      members: snap.members,
      gameId: snap.gameId,
      timeControl: validTimeControl(snap.timeControl),
      session,
      turnStart,
    });
  }

  private request(req: Request) {
    if (!this.hostId) return;
    const p: Pending = { rid: Math.random().toString(36).slice(2), req, sentAt: Date.now(), tries: 0 };
    // A newer seat request replaces an unanswered older one.
    this.pending = req.op === "act" ? [...this.pending, p] : [...this.pending.filter((x) => x.req.op === "act"), p];
    this.mesh.send(this.hostId, { t: "req", rid: p.rid, req } satisfies ClientMsg);
  }

  claim(seat: Player) {
    this.request({ op: "claim", seat });
  }

  unclaim() {
    this.request({ op: "unclaim" });
  }

  submit(action: Action, expectIndex: number) {
    const session = this.view.session;
    if (!session || expectIndex !== session.actions.length || this.view.status !== "online") return;
    try {
      // Optimistic: show our own move at once; the host confirms or corrects us.
      this.set({ session: performOn(session, action), turnStart: Date.now() });
    } catch {
      return;
    }
    this.request({ op: "act", gameId: this.view.gameId, index: expectIndex, action: encodeAction(action) });
  }

  leave() {
    if (this.hostId && this.view.status !== "closed") this.mesh.send(this.hostId, { t: "bye" } satisfies ClientMsg);
    this.dispose();
  }
}

export type AnyRoom = HostRoom | ClientRoom;
