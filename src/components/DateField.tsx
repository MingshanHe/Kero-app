// A date box that doesn't save half-typed dates.
//
// The native <input type="date"> reports a new value after every keystroke while a date is typed
// (the first digit of the year gives "0002-…"). Saving on each of those wrote nonsense dates, and
// where saving re-sorted a list (the submission timeline) the row was rebuilt and the cursor lost
// after one digit. This keeps the typing local and hands the value over when the box is left or
// Enter is pressed, or (with `live`) once a complete date has stayed unchanged for a moment.
import { useEffect, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "min" | "max"> & {
  value: string;
  onChange: (value: string) => void;
  /** Whether the box may be emptied (default true). */
  clearable?: boolean;
  /** Also save while the box still has the focus, after a short pause (default true). Turn off where
   *  saving moves the box around (sorted lists). */
  live?: boolean;
  min?: string;
  max?: string;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** A complete date in a sensible range (typing the year passes through 0002, 0020, 0202 …). */
export function plausibleDate(v: string, min?: string, max?: string): boolean {
  if (!YMD.test(v)) return false;
  const y = Number(v.slice(0, 4));
  if (y < 1900 || y > 2100) return false;
  if (min && YMD.test(min) && v < min) return false;
  if (max && YMD.test(max) && v > max) return false;
  return true;
}

export function DateField({ value, onChange, clearable = true, live = true, min, max, className, onBlur, onFocus, onKeyDown, ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const sent = useRef(value);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ draft, onChange, clearable, min, max });
  latest.current = { draft, onChange, clearable, min, max };

  // A new value from outside: show it, unless the box is being typed in.
  useEffect(() => {
    sent.current = value;
    if (!focused.current) setDraft(value);
  }, [value]);

  const acceptable = (v: string) => (v === "" ? latest.current.clearable : plausibleDate(v, latest.current.min, latest.current.max));

  const commit = (v: string) => {
    window.clearTimeout(timer.current);
    if (v === sent.current || !acceptable(v)) return false;
    sent.current = v;
    latest.current.onChange(v);
    return true;
  };

  // Leaving the screen while typing still keeps a finished date.
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      const v = latest.current.draft;
      if (v !== sent.current && (v === "" ? latest.current.clearable : plausibleDate(v, latest.current.min, latest.current.max))) latest.current.onChange(v);
    },
    [],
  );

  // A real date that breaks min / max (an end before its start): red until fixed or undone.
  const invalid = draft !== sent.current && plausibleDate(draft) && !plausibleDate(draft, min, max);

  return (
    <input
      {...rest}
      type="date"
      className={`${className ?? ""}${invalid ? " date-invalid" : ""}`.trim() || undefined}
      value={draft}
      min={min}
      max={max}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        window.clearTimeout(timer.current);
        // Not focused = picked from the calendar pop-up (or set by a script): take it now.
        if (!focused.current) commit(v);
        else if (live && acceptable(v)) timer.current = window.setTimeout(() => commit(v), 700);
      }}
      onFocus={(e) => {
        focused.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        focused.current = false;
        if (!commit(draft) && draft !== sent.current) setDraft(sent.current);
        onBlur?.(e);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          if (!commit(draft) && draft !== sent.current) setDraft(sent.current);
        } else if (e.key === "Escape" && draft !== sent.current) {
          // Undo the typing; keep Esc from also closing the dialog around the box.
          e.stopPropagation();
          window.clearTimeout(timer.current);
          setDraft(sent.current);
        }
        onKeyDown?.(e);
      }}
    />
  );
}
