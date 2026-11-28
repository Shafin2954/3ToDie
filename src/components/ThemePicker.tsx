import { useEffect, useRef, useState } from "react";
import { BOARD_THEMES } from "../game/themes";
import { BoardIcon } from "./Icons";

interface Props {
  value: string;
  onChange: (id: string) => void;
}

/** Header button that opens a small panel of board colour themes. */
export function ThemePicker({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="theme-picker" ref={root}>
      <button
        type="button"
        className="icon-btn"
        aria-label="Board theme"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
      >
        <BoardIcon />
      </button>
      {open && (
        <div className="theme-pop" role="radiogroup" aria-label="Board theme">
          <p className="theme-pop-title">Board</p>
          {BOARD_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={value === t.id}
              className={`theme-opt${value === t.id ? " on" : ""}`}
              onClick={() => onChange(t.id)}
            >
              <span className="theme-swatch" aria-hidden="true">
                <i style={{ background: t.light }} />
                <i style={{ background: t.dark }} />
                <i style={{ background: t.dark }} />
                <i style={{ background: t.light }} />
              </span>
              {t.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
