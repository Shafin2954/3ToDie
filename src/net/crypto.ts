import { schnorr } from "@noble/curves/secp256k1.js";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from "./bytes";

/**
 * Relays are public, so everything we put on them is
 *  - encrypted with a key derived from the room code (only people with the code can read it)
 *  - signed by the sender's own key, whose public half *is* the player's id. Nobody can
 *    speak for another player, and the host's identity can be pinned.
 */

/** A signed message in the format relays accept (Nostr NIP-01). */
export interface RelayEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

/** Kinds 20000–29999 are "ephemeral": relays pass them on and never store them. */
export const EVENT_KIND = 24817;

export interface Identity {
  /** Public key, hex. Doubles as the player's id. */
  id: string;
  secret: string;
}

export function createIdentity(secret = bytesToHex(schnorr.utils.randomSecretKey())): Identity {
  return { secret, id: bytesToHex(schnorr.getPublicKey(hexToBytes(secret))) };
}

export interface RoomKeys {
  topic: string;
  key: Uint8Array;
}

/** scrypt makes guessing room codes from a topic expensive. */
export function roomKeys(code: string): RoomKeys {
  const out = scrypt(utf8ToBytes(code), utf8ToBytes("3todie/v2"), { N: 2 ** 13, r: 8, p: 1, dkLen: 48 });
  return { topic: bytesToHex(out.slice(0, 16)), key: out.slice(16) };
}

const eventHash = (e: Omit<RelayEvent, "id" | "sig">) =>
  sha256(utf8ToBytes(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content])));

export function seal(data: unknown, keys: RoomKeys, me: Identity, now: number): RelayEvent {
  const nonce = randomBytes(24);
  const box = xchacha20poly1305(keys.key, nonce).encrypt(utf8ToBytes(JSON.stringify(data)));
  const bytes = new Uint8Array(24 + box.length);
  bytes.set(nonce);
  bytes.set(box, 24);
  const body = {
    pubkey: me.id,
    created_at: Math.floor(now / 1000),
    kind: EVENT_KIND,
    tags: [["t", keys.topic]],
    content: toBase64(bytes),
  };
  const hash = eventHash(body);
  return { ...body, id: bytesToHex(hash), sig: bytesToHex(schnorr.sign(hash, hexToBytes(me.secret))) };
}

/** The decrypted message, or null if it is forged, corrupt or for another room. */
export function unseal(e: RelayEvent, keys: RoomKeys): unknown {
  try {
    const hash = eventHash(e);
    if (bytesToHex(hash) !== e.id || !schnorr.verify(hexToBytes(e.sig), hash, hexToBytes(e.pubkey))) return null;
    const bytes = fromBase64(e.content);
    return JSON.parse(bytesToUtf8(xchacha20poly1305(keys.key, bytes.slice(0, 24)).decrypt(bytes.slice(24))));
  } catch {
    return null;
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
