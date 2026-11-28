import type { PieceType } from "../engine/board";

/**
 * An original Staunton-style piece set drawn on a 100×100 grid.
 * Pieces share a two-tier base so the set reads as one family; a horizontal
 * gradient gives them a turned, rounded look.
 */

interface Shape {
  /** Filled shapes, drawn back to front. */
  body: string[];
  /** Filled circles: [cx, cy, r]. */
  balls?: [number, number, number][];
  /** Detail strokes on top of the fill. */
  lines?: string[];
  /** Small solid details (eye, nostril): [cx, cy, r]. */
  dots?: [number, number, number][];
}

const BASE = "M20 92a4 4 0 0 1-4-4v-1.5a4 4 0 0 1 4-4h60a4 4 0 0 1 4 4V88a4 4 0 0 1-4 4z";
const RING = "M26 82.5c0-3 2-5 5-5h38c3 0 5 2 5 5z";
const SMALL_BASE = "M24 92a4 4 0 0 1-4-4v-1.5a4 4 0 0 1 4-4h52a4 4 0 0 1 4 4V88a4 4 0 0 1-4 4z";
const SMALL_RING = "M29 82.5c0-3 2-5 5-5h32c3 0 5 2 5 5z";
const TALL_BODY = "M31 77.5C34 68 40 60 41.5 52h17c1.5 8 7.5 16 10.5 25.5z";
const TALL_COLLAR = "M37 52a3 3 0 0 1 0-6h26a3 3 0 0 1 0 6z";

const SHAPES: Record<PieceType, Shape> = {
  P: {
    body: [
      "M33 77.5C33 66 40 59 44 55h12c4 4 11 11 11 22.5z",
      "M37 55a3 3 0 0 1 0-6h26a3 3 0 0 1 0 6z",
      SMALL_RING,
      SMALL_BASE,
    ],
    balls: [[50, 35, 14.5]],
  },
  R: {
    body: [
      "M31 77.5L34.5 45h31l3.5 32.5z",
      "M28 45a3 3 0 0 1-3-3v-3h50v3a3 3 0 0 1-3 3z",
      "M25 39V20.5a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5V27h8v-6.5a1.5 1.5 0 0 1 1.5-1.5h9a1.5 1.5 0 0 1 1.5 1.5V27h8v-6.5a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5V39z",
      RING,
      BASE,
    ],
    lines: ["M35.5 52.5h29", "M33.2 70h33.6"],
  },
  N: {
    body: [
      "M35 77.5C36 70 40 64 42 59c-4-1-7-1.5-10-2l-7-.5c-4-.5-7-3.5-6-7.5 1-3 3-5 5-7l8-12c2-3 4-5 6-7l2-11 6 7c10 0 20 7 24 19 4 12 4 26 0 39.5z",
      RING,
      BASE,
    ],
    lines: ["M47.5 20.5C57 23 63 30 66.5 41", "M25 53.6l5-.9", "M42 59c3.5-5.5 4-12 1-17"],
    dots: [
      [34.5, 33, 2.7],
      [23.2, 49.2, 1.6],
    ],
  },
  B: {
    body: [
      "M33 77.5C35 68 40 62 43 58h14c3 4 8 10 10 19.5z",
      "M37 58a3 3 0 0 1 0-6h26a3 3 0 0 1 0 6z",
      "M50 13C40 21 32 31 33 41c1 7 7 11 17 11s16-4 17-11c1-10-7-20-17-28z",
      RING,
      BASE,
    ],
    balls: [[50, 10, 4.6]],
    lines: ["M57.5 24.5L46 38.5"],
  },
  Q: {
    body: [
      TALL_BODY,
      TALL_COLLAR,
      "M38 46L26 22l12 11 4-16 6 14 2-18 2 18 6-14 4 16 12-11-12 24z",
      RING,
      BASE,
    ],
    balls: [
      [26, 20.5, 4],
      [42, 15, 4],
      [50, 10.5, 4.5],
      [58, 15, 4],
      [74, 20.5, 4],
    ],
    lines: ["M37 40.5c8.5-2 17.5-2 26 0"],
  },
  K: {
    body: [
      TALL_BODY,
      TALL_COLLAR,
      "M47.5 3h5v6.5h6.5v5h-6.5V23h-5v-8.5H41v-5h6.5z",
      "M38 46l-5.5-19c6-9 29-9 35 0L62 46z",
      RING,
      BASE,
    ],
    lines: ["M34 32c10.5-2.6 21.5-2.6 32 0"],
  },
};

interface Props {
  type: PieceType;
  fill: string;
  /** Dimmed grey look for pieces of eliminated players. */
  dead?: boolean;
  className?: string;
}

export function PieceIcon({ type, fill, dead, className }: Props) {
  const shape = SHAPES[type];
  const stroke = dead ? "#3a3c42" : "#141519";
  const color = dead ? "#8d9098" : fill;
  const shapes = (
    <>
      {shape.body.map((d) => (
        <path key={d} d={d} />
      ))}
      {shape.balls?.map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
      ))}
    </>
  );
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true" focusable="false">
      <g fill={color} stroke={stroke} strokeWidth={3.2} strokeLinejoin="round" strokeLinecap="round">
        {shapes}
      </g>
      {/* turned-wood shading: light from the upper left */}
      <g fill="url(#pc-turn)" pointerEvents="none">
        {shapes}
      </g>
      <g fill="url(#pc-top)" pointerEvents="none">
        {shapes}
      </g>
      <g fill="none" stroke={stroke} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round">
        {shape.lines?.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      {shape.dots?.map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={stroke} />
      ))}
    </svg>
  );
}

/** Shared gradient definitions; render once near the root of the document. */
export function PieceDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="pc-turn" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="0.28" stopColor="#fff" stopOpacity="0.34" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.04" />
          <stop offset="0.78" stopColor="#000" stopOpacity="0.1" />
          <stop offset="1" stopColor="#000" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id="pc-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.12" />
        </linearGradient>
      </defs>
    </svg>
  );
}
