import type { Player } from "../engine/board";
import type { BotLevel } from "../engine/bot";

export interface PlayerMeta {
  key: "white" | "blue" | "black" | "ivory";
  label: string;
  /** Accent colour for this player in the interface (always readable on the dark UI). */
  color: string;
  /** Fill colour of this player's pieces. */
  piece: string;
  /** Use the dark piece artwork (filled body, light detail lines). */
  dark: boolean;
}

/**
 * Turn order alternates light and dark armies: White → Blue → Black → Ivory.
 * White faces Black and Blue faces Ivory, as in classic chess.
 */
export const PLAYER_META: readonly PlayerMeta[] = [
  { key: "white", label: "White", color: "#ecebe6", piece: "#fbfaf7", dark: false },
  { key: "blue", label: "Blue", color: "#7da2e0", piece: "#5f8bd3", dark: false },
  { key: "black", label: "Black", color: "#a3a9b4", piece: "#2b2c31", dark: true },
  { key: "ivory", label: "Ivory", color: "#dcc79a", piece: "#d9c597", dark: false },
];

export type SeatKind = "human" | BotLevel;

export interface Seat {
  name: string;
  kind: SeatKind;
  /** Online games: id of the player who controls this seat. */
  owner?: string;
}

export const isBot = (seat: Seat) => seat.kind !== "human";

export const BOT_NAMES = ["Rook-E", "Bishopbot", "Knightly", "Pawnder"];

export function defaultSeats(): Seat[] {
  return [
    { name: "You", kind: "human" },
    { name: BOT_NAMES[1], kind: "easy" },
    { name: BOT_NAMES[2], kind: "easy" },
    { name: BOT_NAMES[3], kind: "easy" },
  ];
}

export function seatName(seats: readonly Seat[], p: Player): string {
  const n = seats[p]?.name.trim();
  return n || PLAYER_META[p].label;
}
