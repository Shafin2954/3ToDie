import type { Player } from "../engine/board";
import type { BotLevel } from "../engine/bot";

export interface PlayerMeta {
  key: "red" | "blue" | "yellow" | "green";
  label: string;
  color: string;
}

export const PLAYER_META: readonly PlayerMeta[] = [
  { key: "red", label: "Red", color: "#ec5b5f" },
  { key: "blue", label: "Blue", color: "#5b8cf5" },
  { key: "yellow", label: "Yellow", color: "#f3c443" },
  { key: "green", label: "Green", color: "#41b882" },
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
