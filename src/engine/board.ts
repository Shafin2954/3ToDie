/**
 * Board geometry for four-player chess.
 *
 * The board is a 14×14 grid with the four 3×3 corners removed (160 squares).
 * Squares are indexed `row * 14 + col`, with row 0 at the top and col 0 at the left.
 *
 *            Black (2)
 *           ┌────────┐
 *   Blue (1)│        │Ivory (3)
 *           └────────┘
 *            White (0)
 *
 * Turn order is clockwise: White → Blue → Black → Ivory.
 */

export type Player = 0 | 1 | 2 | 3;
export type PieceType = "K" | "Q" | "R" | "B" | "N" | "P";

export interface Piece {
  /** Stable identity, used to animate pieces between squares. */
  id: number;
  type: PieceType;
  owner: Player;
  /** Promoted pieces are worth a single point when captured. */
  promoted?: boolean;
}

export type Board = (Piece | null)[];

export const SIZE = 14;
export const SQUARES = SIZE * SIZE;
export const PLAYERS: readonly Player[] = [0, 1, 2, 3];

export const isOnBoard = (r: number, c: number): boolean =>
  r >= 0 && r < SIZE && c >= 0 && c < SIZE && !((r < 3 || r > 10) && (c < 3 || c > 10));

export const VALID: readonly boolean[] = Array.from({ length: SQUARES }, (_, i) =>
  isOnBoard(Math.floor(i / SIZE), i % SIZE),
);

export const rowOf = (sq: number) => Math.floor(sq / SIZE);
export const colOf = (sq: number) => sq % SIZE;
export const sqAt = (r: number, c: number) => r * SIZE + c;

/** Direction a player's pawns move, as [dRow, dCol]. */
export const FORWARD: readonly (readonly [number, number])[] = [
  [-1, 0], // White moves up
  [0, 1], // Blue moves right
  [1, 0], // Black moves down
  [0, -1], // Ivory moves left
];

/** A player's right-hand side when facing forward. */
export const RIGHT: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

/** The player's back-rank square at their far left, as [row, col]. */
const BASE: readonly (readonly [number, number])[] = [
  [13, 3],
  [3, 0],
  [0, 10],
  [10, 13],
];

const BACK_RANK: readonly PieceType[] = ["R", "N", "B", "Q", "K", "B", "N", "R"];

/** Square of index `i` (0–7, left → right) on a player's back rank. */
export function backRankSquare(p: Player, i: number): number {
  const [br, bc] = BASE[p];
  const [rr, rc] = RIGHT[p];
  return sqAt(br + rr * i, bc + rc * i);
}

/** How many ranks forward from its own back rank a square is, for player `p` (back rank = 0). */
export function rankFor(p: Player, sq: number): number {
  const r = rowOf(sq);
  const c = colOf(sq);
  switch (p) {
    case 0:
      return 13 - r;
    case 1:
      return c;
    case 2:
      return r;
    case 3:
      return 13 - c;
  }
}

/** Pawns promote on reaching the 8th rank (the middle of the board) — rank index 7. */
export const PROMOTION_RANK = 7;

export function initialBoard(): Board {
  const board: Board = new Array(SQUARES).fill(null);
  let id = 1;
  for (const p of PLAYERS) {
    const [fr, fc] = FORWARD[p];
    for (let i = 0; i < 8; i++) {
      const back = backRankSquare(p, i);
      board[back] = { id: id++, type: BACK_RANK[i], owner: p };
      board[back + fr * SIZE + fc] = { id: id++, type: "P", owner: p };
    }
  }
  return board;
}

const FILES = "abcdefghijklmn";
/** Algebraic name of a square: files a–n left → right, ranks 1–14 bottom → top. */
export function squareName(sq: number): string {
  return `${FILES[colOf(sq)]}${SIZE - rowOf(sq)}`;
}
