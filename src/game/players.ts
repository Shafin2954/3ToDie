import type { Player } from "../engine/board";
import type { BotLevel } from "../engine/bot";

export interface PlayerMeta {
  key: string;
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
 * The four armies of the active colour theme (see game/themes), in seat order.
 * This is a live ES-module binding: `applyArmies` swaps it when the theme changes and
 * the app re-renders, so every component reads the current colours.
 */
export let PLAYER_META: readonly PlayerMeta[] = [
  { key: "p0", label: "White", color: "#f1efe9", piece: "#f7f1e5", dark: false, text: "#16171c", textColor: "#f1efe9" },
  { key: "p1", label: "Gold", color: "#ceac68", piece: "#90702a", dark: false, text: "#16171c", textColor: "#ceac68" },
  { key: "p2", label: "Black", color: "#5e646b", piece: "#1f2027", dark: true, text: "#f1efe9", textColor: "#949aa3" },
  { key: "p3", label: "Gray", color: "#999fa6", piece: "#8d9399", dark: false, text: "#16171c", textColor: "#999fa6" },
];

export function applyArmies(armies: readonly PlayerMeta[]) {
  PLAYER_META = armies;
}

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

/** Every army name any colour theme uses for each seat; registered by game/themes. */
const DEFAULT_LABELS: Set<string>[] = [new Set(), new Set(), new Set(), new Set()];
export function registerDefaultLabels(labels: readonly string[]) {
  labels.forEach((l, i) => DEFAULT_LABELS[i]?.add(l.toLowerCase()));
}

/** A seat left at its army's default name follows the current theme ("White" → "Brick"). */
export function displayName(seat: Seat | undefined, p: Player): string {
  const n = seat?.name.trim();
  if (!n || DEFAULT_LABELS[p].has(n.toLowerCase())) return PLAYER_META[p].label;
  return n;
}

export const seatName = (seats: readonly Seat[], p: Player) => displayName(seats[p], p);
