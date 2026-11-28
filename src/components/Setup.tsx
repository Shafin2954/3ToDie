import { type CSSProperties, type ReactNode, useState } from "react";
import { type Player, PLAYERS, VALID } from "../engine/board";
import { BOT_NAMES, PLAYER_META, type Seat, type SeatKind, defaultSeats } from "../game/players";
import type { TimeControl } from "../engine/rules";
import { ClockPicker } from "./ClockPicker";
import { PieceIcon } from "./PieceIcon";

export type SetupMode = "local" | "online";

interface Props {
  mode: SetupMode;
  onMode: (mode: SetupMode) => void;
  online: ReactNode;
  initialSeats: Seat[];
  initialTimeControl: TimeControl | null;
  canResume: boolean;
  onStart: (seats: Seat[], timeControl: TimeControl | null) => void;
  onResume: () => void;
}

const KINDS: { kind: SeatKind; label: string }[] = [
  { kind: "human", label: "Player" },
  { kind: "easy", label: "Easy bot" },
  { kind: "hard", label: "Hard bot" },
];

const ORDER_HINT = ["Moves first", "Moves second", "Moves third", "Moves fourth"];

const PRESETS: { label: string; seats: () => Seat[] }[] = [
  { label: "Solo vs 3 bots", seats: defaultSeats },
  {
    label: "Pass & play · 4",
    seats: () => PLAYER_META.map((m) => ({ name: m.label, kind: "human" as const })),
  },
  {
    label: "2 players + 2 bots",
    seats: () => [
      { name: "Player 1", kind: "human" },
      { name: BOT_NAMES[1], kind: "easy" },
      { name: "Player 2", kind: "human" },
      { name: BOT_NAMES[3], kind: "easy" },
    ],
  },
  {
    label: "Watch 4 bots",
    seats: () => BOT_NAMES.map((name) => ({ name, kind: "hard" as const })),
  },
];

const AREA: Record<Player, string> = { 0: "red", 1: "blue", 2: "yellow", 3: "green" };

export function Setup({ mode, onMode, online, initialSeats, initialTimeControl, canResume, onStart, onResume }: Props) {
  const [seats, setSeats] = useState<Seat[]>(() => initialSeats.map((s) => ({ ...s })));
  const [timeControl, setTimeControl] = useState<TimeControl | null>(initialTimeControl);

  const update = (p: Player, patch: Partial<Seat>) =>
    setSeats((prev) => prev.map((s, i) => (i === p ? { ...s, ...patch } : s)));

  const setKind = (p: Player, kind: SeatKind) => {
    const s = seats[p];
    const wasDefault = !s.name.trim() || BOT_NAMES.includes(s.name) || s.name === PLAYER_META[p].label;
    let name = s.name;
    if (wasDefault) name = kind === "human" ? PLAYER_META[p].label : BOT_NAMES[p];
    update(p, { kind, name });
  };

  return (
    <div className="setup">
      <header className="setup-hero">
        <p className="eyebrow">Four-player chess</p>
        <h1 className="setup-title">
          Four kings.
          <br />
          <em>One crown.</em>
        </h1>
        <p className="setup-lede">
          A 160-square cross-shaped board, four armies, and one rule above all others: be the last
          king standing. Play friends on one screen, take on bots, or mix both.
        </p>
        <div className="mode-tabs" role="tablist" aria-label="Where to play">
          <button type="button" role="tab" aria-selected={mode === "local"} className={mode === "local" ? "on" : ""} onClick={() => onMode("local")}>
            On this device
          </button>
          <button type="button" role="tab" aria-selected={mode === "online"} className={mode === "online" ? "on" : ""} onClick={() => onMode("online")}>
            Online with friends
          </button>
        </div>
        {mode === "local" && (
          <div className="presets" role="group" aria-label="Presets">
            {PRESETS.map((p) => {
              // A preset is "selected" while the seats still have its mix of players and bots.
              const on = p.seats().every((x, i) => x.kind === seats[i].kind);
              return (
                <button
                  key={p.label}
                  type="button"
                  className={`chip${on ? " on" : ""}`}
                  aria-pressed={on}
                  onClick={() => setSeats(p.seats())}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        )}
        {mode === "local" && <ClockPicker value={timeControl} onChange={setTimeControl} />}
      </header>

      {mode === "online" ? (
        <div className="setup-online">{online}</div>
      ) : (
      <>
      <div className="seats">
        {PLAYERS.map((p) => {
          const meta = PLAYER_META[p];
          const seat = seats[p];
          return (
            <div
              key={p}
              className="seat"
              data-player={p}
              style={{ gridArea: AREA[p], "--pc": meta.color, "--pc-ink": meta.text } as CSSProperties}
            >
              <div className="seat-head">
                <span className="seat-avatar">
                  <PieceIcon type="K" player={p} onDark />
                </span>
                <div>
                  <p className="seat-color">{meta.label}</p>
                  <p className="seat-hint">{ORDER_HINT[p]}</p>
                </div>
              </div>
              <label className="seat-field">
                <span className="sr-only">{meta.label} name</span>
                <input
                  type="text"
                  value={seat.name}
                  maxLength={16}
                  placeholder={meta.label}
                  onChange={(e) => update(p, { name: e.target.value })}
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
              <div className="segmented" role="radiogroup" aria-label={`${meta.label} controller`}>
                {KINDS.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    role="radio"
                    aria-checked={seat.kind === k.kind}
                    className={seat.kind === k.kind ? "on" : ""}
                    onClick={() => setKind(p, k.kind)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        <MiniBoard />
      </div>

      <div className="setup-actions">
        <button type="button" className="btn btn-primary btn-lg" onClick={() => onStart(seats, timeControl)}>
          Start game
        </button>
        {canResume && (
          <button type="button" className="btn btn-lg" onClick={onResume}>
            Resume last game
          </button>
        )}
      </div>
      </>
      )}
    </div>
  );
}

function MiniBoard() {
  const cells = [];
  for (let i = 0; i < 196; i++) {
    if (!VALID[i]) continue;
    const r = Math.floor(i / 14);
    const c = i % 14;
    let fill = (r + c) % 2 ? "var(--sq-dark)" : "var(--sq-light)";
    if (r >= 12 && c >= 3 && c <= 10) fill = PLAYER_META[0].color;
    else if (c <= 1 && r >= 3 && r <= 10) fill = PLAYER_META[1].color;
    else if (r <= 1 && c >= 3 && c <= 10) fill = PLAYER_META[2].color;
    else if (c >= 12 && r >= 3 && r <= 10) fill = PLAYER_META[3].color;
    cells.push(<rect key={i} x={c} y={r} width={1} height={1} fill={fill} />);
  }
  return (
    <div className="mini-board" aria-hidden="true">
      <svg viewBox="0 0 14 14" shapeRendering="crispEdges">
        {cells}
      </svg>
    </div>
  );
}
