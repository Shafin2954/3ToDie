import { clearTimer, setTimer } from "./timers";

/**
 * Optional direct browser-to-browser link. The relays already carry the whole game; when a
 * direct link happens to be possible it just makes moves arrive faster. If it can't be
 * opened, or dies, nothing is lost: messages simply keep going through the relays.
 */
export type Signal = { kind: "offer" | "answer"; sid: string; sdp: string };

const OPEN_TIMEOUT_MS = 20_000;
const GATHER_MS = 2000;

/** A TURN relay is no longer needed, but one can still be supplied at build time. */
function iceServers(): RTCIceServer[] {
  const env = import.meta.env;
  const servers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
  if (env.VITE_TURN_URLS) {
    servers.push({
      urls: String(env.VITE_TURN_URLS).split(",").map((u) => u.trim()).filter(Boolean),
      username: env.VITE_TURN_USERNAME,
      credential: env.VITE_TURN_CREDENTIAL,
    });
  }
  return servers;
}

export const directSupported = () => typeof RTCPeerConnection !== "undefined";

export class DirectLink {
  private pc = new RTCPeerConnection({ iceServers: iceServers() });
  private dc: RTCDataChannel | null = null;
  private timer: number;
  private done = false;

  constructor(
    readonly sid: string,
    private signal: (s: Signal) => void,
    private onData: (data: unknown) => void,
    private onClosed: () => void,
  ) {
    this.timer = setTimer(() => this.close(), OPEN_TIMEOUT_MS);
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === "failed" || this.pc.connectionState === "closed") this.close();
    };
    this.pc.ondatachannel = (e) => this.attach(e.channel);
  }

  /** "disconnected" can recover, but must not be trusted with a move meanwhile. */
  get usable() {
    return this.dc?.readyState === "open" && this.pc.connectionState === "connected";
  }

  private attach(dc: RTCDataChannel) {
    this.dc = dc;
    dc.onopen = () => clearTimer(this.timer);
    dc.onclose = () => this.close();
    dc.onmessage = (e) => {
      try {
        this.onData(JSON.parse(String(e.data)));
      } catch {
        /* ignore malformed data */
      }
    };
  }

  private async describe(kind: Signal["kind"]) {
    await this.pc.setLocalDescription();
    if (this.pc.iceGatheringState !== "complete") {
      await new Promise<void>((resolve) => {
        const t = setTimer(resolve, GATHER_MS);
        this.pc.onicegatheringstatechange = () => {
          if (this.pc.iceGatheringState !== "complete") return;
          clearTimer(t);
          resolve();
        };
      });
    }
    if (!this.done && this.pc.localDescription) this.signal({ kind, sid: this.sid, sdp: this.pc.localDescription.sdp });
  }

  async offer() {
    try {
      this.attach(this.pc.createDataChannel("game"));
      await this.describe("offer");
    } catch {
      this.close();
    }
  }

  async receive(s: Signal) {
    try {
      await this.pc.setRemoteDescription({ type: s.kind, sdp: s.sdp });
      if (s.kind === "offer") await this.describe("answer");
    } catch {
      this.close();
    }
  }

  send(data: unknown): boolean {
    if (!this.usable) return false;
    try {
      this.dc!.send(JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  close() {
    if (this.done) return;
    this.done = true;
    clearTimer(this.timer);
    this.pc.close();
    this.onClosed();
  }
}
