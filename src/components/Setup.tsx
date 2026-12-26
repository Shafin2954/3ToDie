import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { type Player, PLAYERS } from "../engine/board";
import { newGame } from "../engine/rules";
import { BOT_NAMES, PLAYER_META, type Seat, type SeatKind, defaultSeats } from "../game/players";
import type { TimeControl } from "../engine/rules";
import { Board } from "./Board";
import { ClockPicker } from "./ClockPicker";
import { PieceIcon } from "./PieceIcon";

export type SetupMode = "local" | "online";

/** Controls on the left, the real board (with whoever is seated) on the right. */
export function TableLayout({ seats, children }: { seats: Seat[]; children: ReactNode }) {
  const state = useMemo(() => newGame(), []);
  return (
    <main className="main table">
      <div className="table-side">{children}</div>
      <div className="table-board" aria-hidden="true" inert>
        <Board state={state} seats={seats} view={0} interactive={false} thinking={false} onMove={() => {}} />
      </div>
    </main>
  );
}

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
  { kind: "easy", label: "Easy" },
  { kind: "hard", label: "Hard" },
];

const PRESETS: { label: string; seats: () => Seat[] }[] = [
  { label: "Me and 3 bots", seats: defaultSeats },
  {
    label: "2 players, 2 bots",
    seats: () => [
      { name: "Player 1", kind: "human" },
      { name: BOT_NAMES[1], kind: "easy" },
      { name: "Player 2", kind: "human" },
      { name: BOT_NAMES[3], kind: "easy" },
    ],
  },
  { label: "4 players", seats: () => PLAYER_META.map((m) => ({ name: m.label, kind: "human" as const })) },
  { label: "Watch 4 bots", seats: () => BOT_NAMES.map((name) => ({ name, kind: "hard" as const })) },
];

const FRIENDS: Seat[] = ["You", "Friend", "Friend", "Friend"].map((name) => ({ name, kind: "human" }));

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
    <TableLayout seats={mode === "local" ? seats : FRIENDS}>
      <header className="intro">
        <h1>Four armies, one&nbsp;board</h1>
        <p>Chess for four. Take pieces, knock out kings, finish with the most points.</p>
      </header>
      <div className="mode-tabs" role="tablist" aria-label="Where to play">
        {(["online", "local"] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => onMode(m)}>
            {m === "online" ? "Online with friends" : "On this device"}
          </button>
        ))}
      </div>

      {mode === "online" ? (
        online
      ) : (
        <div className="stack">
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
          <ul className="seat-list">
            {PLAYERS.map((p) => {
              const meta = PLAYER_META[p];
              const seat = seats[p];
              return (
                <li key={p} className="seat" style={{ "--pc": meta.color, "--pc-ink": meta.text } as CSSProperties}>
                  <span className="seat-king">
                    <PieceIcon type="K" player={p} onDark />
                  </span>
                  <input
                    className="seat-input"
                    type="text"
                    value={seat.name}
                    maxLength={16}
                    placeholder={meta.label}
                    aria-label={`${meta.label} name`}
                    onChange={(e) => update(p, { name: e.target.value })}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <div className="segmented" role="radiogroup" aria-label={`Who plays ${meta.label}`}>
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
                </li>
              );
            })}
          </ul>
          <ClockPicker value={timeControl} onChange={setTimeControl} />
          <div className="btn-row main-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => onStart(seats, timeControl)}>
              Start game
            </button>
            {canResume && (
              <button type="button" className="btn btn-lg" onClick={onResume}>
                Resume last game
              </button>
            )}
          </div>
        </div>
      )}
    </TableLayout>
  );
}
