import { type Identity, type RelayEvent, type RoomKeys, roomKeys, seal, unseal } from "./crypto";
import { DirectLink, type Signal, directSupported } from "./direct";
import { type Bus, type BusFactory, relayBus, relayNow } from "./relay";

let busFactory: BusFactory = relayBus;
/** Tests replace the public relays with an in-memory (and unreliable) one. */
export function setBusFactory(f: BusFactory) {
  busFactory = f;
}

/** Timestamps are whole seconds, and clocks differ a little. */
const REPLAY_SLACK_MS = 2000;

interface Envelope {
  /** Recipient id; absent for everyone. */
  to?: string;
  m: unknown;
}

/**
 * Messaging inside one room: sealed messages over the relays, or over a direct link where
 * one is up. Delivery is best-effort; the room protocol (see online.ts) handles loss,
 * duplicates and reordering.
 */
export class Mesh {
  private bus: Bus;
  private keys: RoomKeys;
  private links = new Map<string, DirectLink>();
  private closed = false;
  private startedAt = Date.now();

  constructor(
    code: string,
    private me: Identity,
    private on: {
      message: (from: string, msg: unknown) => void;
      status: () => void;
      /** Whether to accept a direct link from this player. */
      allowDirect: (from: string) => boolean;
    },
  ) {
    this.keys = roomKeys(code);
    this.bus = busFactory(this.keys.topic, (e) => this.receive(e), () => !this.closed && on.status());
  }

  ready = () => this.bus.ready();
  kick = () => this.bus.kick();
  isDirect = (id: string) => !!this.links.get(id)?.usable;

  private receive(e: RelayEvent) {
    if (this.closed || e.pubkey === this.me.id) return;
    // Some relays replay recent messages to new subscribers. Acting on them would, say,
    // bring back a player who has just left. (relayNow corrects for a wrong clock.)
    const age = relayNow() - e.created_at * 1000;
    if (age > Date.now() - this.startedAt + REPLAY_SLACK_MS) return;
    const env = unseal(e, this.keys) as Envelope | null;
    if (!env || typeof env !== "object" || (env.to && env.to !== this.me.id)) return;
    const rtc = (env.m as { rtc?: Signal } | null)?.rtc;
    if (rtc) this.onSignal(e.pubkey, rtc);
    else this.on.message(e.pubkey, env.m);
  }

  private publish(m: unknown, to?: string) {
    if (!this.closed) this.bus.publish(seal({ to, m } satisfies Envelope, this.keys, this.me, relayNow()));
  }

  /** `viaRelay` skips the direct link, for when it is suspected of being dead. */
  send(to: string, msg: unknown, viaRelay = false) {
    if (viaRelay || !this.links.get(to)?.send(msg)) this.publish(msg, to);
  }

  broadcast(ids: string[], msg: unknown) {
    const rest = ids.filter((id) => !this.links.get(id)?.send(msg));
    if (rest.length) this.publish(msg);
  }

  private newLink(id: string, sid: string): DirectLink {
    this.links.get(id)?.close();
    const link: DirectLink = new DirectLink(
      sid,
      (s) => this.publish({ rtc: s }, id),
      (data) => this.on.message(id, data),
      () => {
        if (this.links.get(id) === link) this.links.delete(id);
      },
    );
    this.links.set(id, link);
    return link;
  }

  connectDirect(id: string) {
    if (this.closed || this.links.has(id) || !directSupported()) return;
    void this.newLink(id, Math.random().toString(36).slice(2)).offer();
  }

  dropDirect(id: string) {
    this.links.get(id)?.close();
  }

  private onSignal(from: string, s: Signal) {
    if (!directSupported()) return;
    if (s.kind === "offer") {
      if (this.on.allowDirect(from)) void this.newLink(from, s.sid).receive(s);
    } else {
      const link = this.links.get(from);
      if (link?.sid === s.sid) void link.receive(s);
    }
  }

  /** Lets queued goodbyes flush before the sockets close. */
  close() {
    this.closed = true;
    setTimeout(() => {
      for (const l of [...this.links.values()]) l.close();
      this.bus.close();
    }, 500);
  }
}
