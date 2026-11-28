import type { CSSProperties } from "react";
import type { PieceType } from "../engine/board";
import { CBURNETT } from "../pieces/cburnett";

interface Props {
  type: PieceType;
  fill: string;
  /** Dimmed grey look for pieces of eliminated players. */
  dead?: boolean;
  className?: string;
}

/** A flat 2D piece in the classic cburnett style, recoloured for its player. */
export function PieceIcon({ type, fill, dead, className }: Props) {
  const style = {
    "--pf": dead ? "#9a9da5" : fill,
    "--ps": dead ? "#4a4c53" : "#111",
  } as CSSProperties;
  return (
    <svg
      viewBox="0 0 45 45"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
      // Static, bundled artwork — never user input.
      dangerouslySetInnerHTML={{ __html: CBURNETT[type] }}
    />
  );
}
