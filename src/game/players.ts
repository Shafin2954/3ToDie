import type { Player } from "../engine/board";
import type { BotLevel } from "../engine/bot";

export interface PlayerMeta {
  key: "white" | "gold" | "black" | "gray";
  label: string;
  /** Accent colour for this player in the interface (always readable on the dark UI). */
  color: string;
  /** Fill colour of this player's pieces. */
  piece: string;
  /** Use the dark piece artwork (filled body, light detail lines). */
  dark: boolean;
  /** Text colour on top of the accent colour. */
  text: string;
  /** This player's colour when used as text on the dark interface (meets 4.5:1). */
  textColor: string;
}

/**
 * Turn order: White → Gold → Black → Gray. White faces Black and Gold faces Gray.
 * Muted tones chosen for separation (closest pair ΔE2000 26.3) on a sage board.
 */
export const PLAYER_META: readonly PlayerMeta[] = [
  { key: "white", label: "White", color: "#f1efe9", piece: "#f7f1e5", dark: false, text: "#16171c", textColor: "#f1efe9" },
  { key: "gold", label: "Gold", color: "#ceac68", piece: "#90702a", dark: false, text: "#16171c", textColor: "#ceac68" },
  { key: "black", label: "Black", color: "#5e646b", piece: "#1f2027", dark: true, text: "#f1efe9", textColor: "#949aa3" },
  { key: "gray", label: "Gray", color: "#999fa6", piece: "#8d9399", dark: false, text: "#16171c", textColor: "#999fa6" },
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
