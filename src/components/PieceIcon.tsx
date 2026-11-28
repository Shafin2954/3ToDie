import type { PieceType } from "../engine/board";

/**
 * An original, flat-shaded piece set drawn on a 45×45 grid.
 * Every piece shares the same plinth so the set reads as one family.
 */

const PLINTH = "M11.5 35.5h22a1.8 1.8 0 0 1 1.8 1.8v1.4a1.8 1.8 0 0 1-1.8 1.8h-22a1.8 1.8 0 0 1-1.8-1.8v-1.4a1.8 1.8 0 0 1 1.8-1.8z";

interface Shape {
  body: string[];
  /** Detail strokes drawn on top of the fill. */
  lines?: string[];
  dots?: [number, number, number][];
  eye?: [number, number];
}

const SHAPES: Record<PieceType, Shape> = {
  P: {
    body: [
      "M15 35.5c0-5.4 2.6-8.6 5.2-10.6-2-1.1-2.9-2.6-2.4-4.2h9.4c.5 1.6-.4 3.1-2.4 4.2 2.6 2 5.2 5.2 5.2 10.6z",
    ],
    dots: [[22.5, 14.2, 5.4]],
  },
  R: {
    body: [
      "M13 35.5l1.6-3h1.2l1.2-12.5h-2.5V11.5h4v3h3v-3h4v3h3v-3h4v8.5H28.5l1.2 12.5h1.2l1.6 3z",
    ],
    lines: ["M17.5 20h10", "M16.2 32.5h12.6"],
  },
  N: {
    body: [
      "M14.5 35.5c.3-4.6 2.5-8 5.4-10.7 1.3-1.2 1.6-2.6 1.1-3.6-1.8 1.6-4.2 2.2-6.6 2.6l-1.4 1.6c-1.3.6-2.6.2-3.2-.9-.6-1-.3-2.2.6-3.2l5.6-6.6c.5-1.6 1.4-3 2.6-4L18 6.8l3.4 2.3c5.7.4 10.1 4.6 11 11.3.6 4.7-.2 10.2-1.3 15.1z",
    ],
    lines: ["M24.4 11.2c3.6 1.6 5.6 5.4 5.6 11", "M11.6 22.6l1.4-.4"],
    eye: [17.4, 15.2],
  },
  B: {
    body: [
      "M15.5 35.5c0-4.6 1.9-7.7 4-9.5-4.3-2.5-5-8.6-.8-13.3 1.1-1.3 2.4-2.4 3.8-3.4 1.4 1 2.7 2.1 3.8 3.4 4.2 4.7 3.5 10.8-.8 13.3 2.1 1.8 4 4.9 4 9.5z",
    ],
    lines: ["M25 14.6l-4.1 4.9", "M19.2 26h6.6"],
    dots: [[22.5, 7.4, 2.2]],
  },
  Q: {
    body: [
      // tapered column shared with the king
      "M14 35.5c1.5-4.4 3.4-8.2 4.5-11.3h8c1.1 3.1 3 6.9 4.5 11.3z",
      // collar
      "M17.2 21.6h10.6a1.3 1.3 0 0 1 0 2.6H17.2a1.3 1.3 0 0 1 0-2.6z",
      // spiked coronet
      "M17.6 21.6L12.6 12.8l3.2 3.8 1.5-6.2 2.8 5.3 2.4-6.4 2.4 6.4 2.8-5.3 1.5 6.2 3.2-3.8-5 8.8z",
    ],
    lines: ["M15.6 31.2h13.8"],
    dots: [
      [12.6, 12.4, 1.75],
      [17.3, 9.9, 1.75],
      [22.5, 8.6, 1.9],
      [27.7, 9.9, 1.75],
      [32.4, 12.4, 1.75],
    ],
  },
  K: {
    body: [
      "M14 35.5c1.5-4.4 3.4-8.2 4.5-11.3h8c1.1 3.1 3 6.9 4.5 11.3z",
      "M17.2 21.6h10.6a1.3 1.3 0 0 1 0 2.6H17.2a1.3 1.3 0 0 1 0-2.6z",
      // flared crown with a gently arched rim
      "M17.6 21.6l-3.9-8.4c5.8-1.9 11.8-1.9 17.6 0l-3.9 8.4z",
      // cross
      "M21.3 3.6h2.4v2.6h2.6v2.3h-2.6v3.2h-2.4V8.5h-2.6V6.2h2.6z",
    ],
    lines: ["M15.6 31.2h13.8", "M16.6 17.4c3.9-.9 7.9-.9 11.8 0"],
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
  const stroke = dead ? "#3a3c42" : "#17181d";
  const color = dead ? "#8d9098" : fill;
  return (
    <svg viewBox="0 0 45 45" className={className} aria-hidden="true" focusable="false">
      <g
        fill={color}
        stroke={stroke}
        strokeWidth={1.6}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {shape.body.map((d) => (
          <path key={d} d={d} />
        ))}
        {shape.dots?.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
        <path d={PLINTH} />
      </g>
      {/* soft top-down sheen */}
      <g fill="url(#qc-sheen)" pointerEvents="none">
        {shape.body.map((d) => (
          <path key={d} d={d} />
        ))}
        {shape.dots?.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r - 0.8} />
        ))}
        <path d={PLINTH} />
      </g>
      <g fill="none" stroke={stroke} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
        {shape.lines?.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      {shape.eye && <circle cx={shape.eye[0]} cy={shape.eye[1]} r={1.25} fill={stroke} />}
    </svg>
  );
}

/** Shared gradient definitions; render once near the root of the document. */
export function PieceDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="qc-sheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
      </defs>
    </svg>
  );
}
