import { type Player, SIZE } from "../engine/board";

/**
 * Where a board square appears on screen for a viewer seated at `view` (their army at
 * the bottom). The board is drawn already turned instead of being rotated with a CSS
 * transform: some mobile browsers (seen in Brave) leave strips of a rotated layer
 * unpainted, which made whole rows of pieces vanish.
 */
export function screenPos(r: number, c: number, view: Player): [number, number] {
  const n = SIZE - 1;
  switch (view) {
    case 0:
      return [r, c];
    case 1:
      return [n - c, r];
    case 2:
      return [n - r, n - c];
    case 3:
      return [c, n - r];
  }
}

