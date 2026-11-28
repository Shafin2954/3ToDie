import type { CSSProperties } from "react";
import type { Player, PieceType } from "../engine/board";
import { PLAYER_META } from "../game/players";
import { CBURNETT, CBURNETT_DARK } from "../pieces/cburnett";

interface Props {
  type: PieceType;
  player: Player;
  /** Dimmed grey look for pieces of eliminated players. */
  dead?: boolean;
  /** Drawn on the dark interface rather than the board: dark pieces get a light outline. */
  onDark?: boolean;
  className?: string;
}

/** A flat 2D piece in the classic cburnett style, coloured for its player. */
export function PieceIcon({ type, player, dead, onDark, className }: Props) {
  const meta = PLAYER_META[player];
  const useDark = meta.dark && !dead;
  const style = {
    "--pf": dead ? "#9a9da5" : meta.piece,
    "--ps": dead ? "#4a4c53" : useDark && onDark ? "#c9ccd3" : "#111",
    "--pd": "#e9e7e1",
  } as CSSProperties;
  return (
    <svg
      viewBox="0 0 45 45"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
      // Static, bundled artwork — never user input.
      dangerouslySetInnerHTML={{ __html: (useDark ? CBURNETT_DARK : CBURNETT)[type] }}
    />
  );
}
