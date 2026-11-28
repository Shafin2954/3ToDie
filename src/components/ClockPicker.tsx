import type { TimeControl } from "../engine/rules";
import { CLOCK_PRESETS, presetFor } from "../game/clock";

interface Props {
  value: TimeControl | null;
  onChange?: (tc: TimeControl | null) => void;
  /** Read-only display (e.g. guests in an online lobby). */
  readOnly?: boolean;
}

export function ClockPicker({ value, onChange, readOnly }: Props) {
  const active = presetFor(value)?.id ?? "none";
  return (
    <div className="clock-picker">
      <span className="clock-picker-label">Clock</span>
      <div className="clock-options" role="radiogroup" aria-label="Time control">
        {CLOCK_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={active === p.id}
            className={`clock-option${active === p.id ? " on" : ""}`}
            disabled={readOnly && active !== p.id}
            onClick={() => !readOnly && onChange?.(p.tc)}
            title={p.tc ? `${p.hint}: ${p.label.replace(" | ", " min + ")}s per move` : "No time limit"}
          >
            <span className="clock-option-main">{p.label}</span>
            <span className="clock-option-hint">{p.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
