import { EVENT_KIND, type RelayEvent } from "./crypto";
import { clearTimer, setTimer } from "./timers";

/**
 * A small client for public Nostr relays: plain WebSockets on port 443 that pass messages
 * between everyone subscribed to a topic. Unlike a direct browser-to-browser link this
 * works on every network that can open a website (mobile data, school and office Wi-Fi).
 *
 * Every message goes to all relays and duplicates are dropped, so a room keeps working as
 * long as two browsers share any one of them. They are run by different people; each was
 * checked to accept anonymous ephemeral messages.
 */
const DEFAULT_RELAYS = [
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://nostr.mom",
  "wss://relay.snort.social",
  "wss://offchain.pub",
  "wss://nostr.bitcoiner.social",
];

export function relayUrls(): string[] {
  const custom = String(import.meta.env.VITE_RELAYS ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
  return custom.length ? custom : DEFAULT_RELAYS;
}

/** What rooms need from a transport; tests swap in an in-memory one. */
export interface Bus {
  publish(event: RelayEvent): void;
  /** Whether messages can currently get out. */
  ready(): boolean;
  /** Reconnect now, e.g. after the device woke up. */
  kick(): void;
  close(): void;
}

export type BusFactory = (topic: string, onEvent: (e: RelayEvent) => void, onStatus: () => void) => Bus;

const CONNECT_TIMEOUT_MS = 8000;
const MAX_BACKOFF_MS = 20_000;
const QUEUE_MS = 15_000;

class Relay {
  private ws: WebSocket | null = null;
  private timer = 0;
  private failures = 0;
  private closed = false;
  up = false;

  constructor(
    private url: string,
    private topic: string,
    private onEvent: (e: RelayEvent) => void,
    private onStatus: () => void,
  ) {
    this.connect();
  }

  private connect() {
    clearTimer(this.timer);
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    // A socket can hang in "connecting" for minutes on a bad network.
    this.timer = setTimer(() => this.drop(ws), CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      clearTimer(this.timer);
      ws.send(JSON.stringify(["REQ", "room", { kinds: [EVENT_KIND], "#t": [this.topic] }]));
      this.up = true;
      this.onStatus();
    };
    ws.onmessage = (m) => {
      if (this.ws !== ws) return;
      let msg: unknown;
      try {
        msg = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      if (msg[0] === "EVENT" && msg[2]) {
        this.failures = 0;
        this.onEvent(msg[2] as RelayEvent);
      } else if (msg[0] === "OK") {
        if (msg[2] === true) this.failures = 0;
        else console.debug(`[3ToDie] ${this.url} refused a message: ${String(msg[3])}`);
      } else if (msg[0] === "CLOSED") {
        this.drop(ws);
      }
    };
    ws.onclose = () => this.drop(ws);
  }

  private drop(ws: WebSocket) {
    if (this.ws !== ws) return;
    this.detach();
    this.onStatus();
    this.retry();
  }

  private detach() {
    const ws = this.ws;
    this.ws = null;
    this.up = false;
    clearTimer(this.timer);
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
  }

  private retry() {
    if (this.closed) return;
    const wait = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.failures++);
    this.timer = setTimer(() => this.connect(), wait * (0.75 + Math.random() / 2));
  }

  send(data: string) {
    if (this.up && this.ws?.readyState === WebSocket.OPEN) this.ws.send(data);
  }

  kick() {
    this.failures = 0;
    this.detach();
    this.connect();
  }

  close() {
    this.closed = true;
    this.detach();
  }
}

export const relayBus: BusFactory = (topic, onEvent, onStatus) => {
  const seen = new Set<string>();
  let waiting: { data: string; at: number }[] = [];

  const receive = (e: RelayEvent) => {
    if (typeof e.id !== "string" || seen.has(e.id)) return;
    seen.add(e.id);
    if (seen.size > 2000) for (const id of [...seen].slice(0, 1000)) seen.delete(id);
    onEvent(e);
  };
  const ready = () => relays.some((r) => r.up);
  const status = () => {
    if (waiting.length && ready()) {
      const fresh = waiting.filter((w) => Date.now() - w.at < QUEUE_MS);
      waiting = [];
      for (const w of fresh) for (const r of relays) r.send(w.data);
    }
    onStatus();
  };

  const relays: Relay[] = [];
  for (const url of relayUrls()) relays.push(new Relay(url, topic, receive, status));

  return {
    ready,
    publish(event) {
      const data = JSON.stringify(["EVENT", event]);
      if (ready()) for (const r of relays) r.send(data);
      else waiting = [...waiting.slice(-19), { data, at: Date.now() }];
    },
    kick: () => relays.forEach((r) => r.kick()),
    close: () => relays.forEach((r) => r.close()),
  };
};

/**
 * Relays refuse messages whose timestamp is more than about a minute old, so a phone with
 * a wrong clock would be silently shut out. Take the offset from our own web server.
 */
let offset = 0;
let offsetAsked = false;
export function relayNow(): number {
  if (!offsetAsked) {
    offsetAsked = true;
    if (typeof window !== "undefined") {
      fetch(window.location.pathname, { method: "HEAD", cache: "no-store" })
        .then((r) => {
          const server = Date.parse(r.headers.get("date") ?? "");
          const diff = server - Date.now();
          if (Number.isFinite(diff) && Math.abs(diff) > 15_000) offset = diff;
        })
        .catch(() => {});
    }
  }
  return Date.now() + offset;
}
