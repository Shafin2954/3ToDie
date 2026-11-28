import type { TimeControl } from "../engine/rules";

export interface ClockPreset {
  id: string;
  label: string;
  hint: string;
  tc: TimeControl | null;
}

const min = (m: number) => m * 60_000;
const sec = (s: number) => s * 1000;

export const CLOCK_PRESETS: ClockPreset[] = [
  { id: "none", label: "No clock", hint: "Untimed", tc: null },
  { id: "1+1", label: "1 | 1", hint: "Bullet", tc: { initial: min(1), increment: sec(1) } },
  { id: "3+2", label: "3 | 2", hint: "Blitz", tc: { initial: min(3), increment: sec(2) } },
  { id: "5+3", label: "5 | 3", hint: "Blitz", tc: { initial: min(5), increment: sec(3) } },
  { id: "10+5", label: "10 | 5", hint: "Rapid", tc: { initial: min(10), increment: sec(5) } },
  { id: "15+10", label: "15 | 10", hint: "Rapid", tc: { initial: min(15), increment: sec(10) } },
];

export const presetFor = (tc: TimeControl | null) =>
  CLOCK_PRESETS.find((p) => (p.tc === null ? tc === null : !!tc && p.tc.initial === tc.initial && p.tc.increment === tc.increment)) ??
  null;

export const CUSTOM_LIMITS = { minMinutes: 0.5, maxMinutes: 90, maxIncrement: 60 };

/** 0.5 → "½", 1.5 → "1½", 7 → "7". */
export function formatMinutes(m: number): string {
  const whole = Math.floor(m);
  const half = m - whole >= 0.5;
  if (!half) return String(whole);
  return whole === 0 ? "½" : `${whole}½`;
}

/** Compact "7 | 5" form. */
export const shortLabel = (tc: TimeControl) => `${formatMinutes(tc.initial / 60_000)} | ${tc.increment / 1000}`;

export function describeTimeControl(tc: TimeControl | null): string {
  if (!tc) return "No time limit";
  const m = tc.initial / 60_000;
  const inc = tc.increment / 1000;
  const base = m < 1 ? `${m * 60} seconds each` : `${formatMinutes(m)} min each`;
  return inc ? `${base}, +${inc}s per move` : base;
}

/** 4:05, or 9.4 under twenty seconds. */
export function formatClock(ms: number): string {
  const t = Math.max(0, ms);
  if (t < 20_000) return (Math.floor(t / 100) / 10).toFixed(1);
  const total = Math.ceil(t / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export const LOW_TIME_MS = 20_000;

/** When to warn a player about their clock: 10% of the starting time, between 10 s and 60 s. */
export function warnAtMs(initial: number): number {
  return Math.min(60_000, Math.max(10_000, Math.round(initial * 0.1)));
}

/** Final warning, if the first one came earlier. */
export const CRITICAL_MS = 10_000;
