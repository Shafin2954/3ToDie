export { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export const bytesToUtf8 = (b: Uint8Array) => new TextDecoder().decode(b);
