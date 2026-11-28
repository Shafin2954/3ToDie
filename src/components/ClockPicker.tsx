import { type CSSProperties, useId, useState } from "react";
import type { TimeControl } from "../engine/rules";
import { CLOCK_PRESETS, CUSTOM_LIMITS, describeTimeControl, formatMinutes, presetFor, shortLabel } from "../game/clock";

interface Props {
  value: TimeControl | null;
  onChange?: (tc: TimeControl | null) => void;
  /** Read-only display (e.g. guests in an online lobby). */
  readOnly?: boolean;
}

const DEFAULT_CUSTOM: TimeControl = { initial: 7 * 60_000, increment: 5_000 };

export function ClockPicker({ value, onChange, readOnly }: Props) {
  const preset = presetFor(value);
  // "Custom" stays open while the user edits, even if the numbers happen to match a preset.
  const [customOpen, setCustomOpen] = useState(() => !preset);
  const isCustom = customOpen || !preset;
  const active = isCustom ? "custom" : preset!.id;
  const [lastCustom, setLastCustom] = useState<TimeControl>(() => (!preset && value ? value : DEFAULT_CUSTOM));

  const pick = (tc: TimeControl | null) => {
    setCustomOpen(false);
    onChange?.(tc);
  };

  const openCustom = () => {
    setCustomOpen(true);
    onChange?.(value && !preset ? value : lastCustom);
  };

  const setCustom = (tc: TimeControl) => {
    setLastCustom(tc);
    onChange?.(tc);
  };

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
            onClick={() => !readOnly && pick(p.tc)}
            title={describeTimeControl(p.tc)}
          >
            <span className="clock-option-main">{p.label}</span>
            <span className="clock-option-hint">{p.hint}</span>
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={active === "custom"}
          className={`clock-option${active === "custom" ? " on" : ""}`}
          disabled={readOnly && active !== "custom"}
          onClick={() => !readOnly && openCustom()}
          title="Choose your own time"
        >
          <span className="clock-option-main">{active === "custom" && value ? shortLabel(value) : "Custom"}</span>
          <span className="clock-option-hint">{active === "custom" ? "Custom" : "Your own"}</span>
        </button>
      </div>
      {active === "custom" && value && !readOnly && <CustomEditor value={value} onChange={setCustom} />}
      {readOnly && <p className="clock-readonly">The host picks the clock · {describeTimeControl(value)}</p>}
    </div>
  );
}

function CustomEditor({ value, onChange }: { value: TimeControl; onChange: (tc: TimeControl) => void }) {
  const id = useId();
  const minutes = value.initial / 60_000;
  const seconds = value.increment / 1000;
  return (
    <div className="clock-custom">
      <Stepper
        id={`${id}-min`}
        label="Minutes each"
        value={minutes}
        min={CUSTOM_LIMITS.minMinutes}
        max={CUSTOM_LIMITS.maxMinutes}
        // Half-minute steps for very short games, whole minutes otherwise.
        stepDown={(v) => (v <= 2 ? 0.5 : 1)}
        stepUp={(v) => (v < 2 ? 0.5 : 1)}
        rangeStep={0.5}
        format={formatMinutes}
        onChange={(v) => onChange({ ...value, initial: Math.round(v * 60_000) })}
      />
      <Stepper
        id={`${id}-inc`}
        label="Seconds added per move"
        value={seconds}
        min={0}
        max={CUSTOM_LIMITS.maxIncrement}
        stepDown={() => 1}
        stepUp={() => 1}
        rangeStep={1}
        format={String}
        onChange={(v) => onChange({ ...value, increment: Math.round(v * 1000) })}
      />
    </div>
  );
}

interface StepperProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  stepDown: (v: number) => number;
  stepUp: (v: number) => number;
  rangeStep: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}

/** A −/+ control with a slider underneath; it can never produce an out-of-range value. */
function Stepper({ id, label, value, min, max, stepDown, stepUp, rangeStep, format, onChange }: StepperProps) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / rangeStep) * rangeStep));
  return (
    <div className="stepper">
      <label className="stepper-label" htmlFor={id}>
        {label}
      </label>
      <div className="stepper-row">
        <button
          type="button"
          className="stepper-btn"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(clamp(value - stepDown(value)))}
        >
          −
        </button>
        <output className="stepper-value" htmlFor={id}>
          {format(value)}
        </output>
        <button
          type="button"
          className="stepper-btn"
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(clamp(value + stepUp(value)))}
        >
          +
        </button>
      </div>
      <input
        id={id}
        className="stepper-range"
        type="range"
        min={min}
        max={max}
        step={rangeStep}
        value={value}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
      />
    </div>
  );
}
