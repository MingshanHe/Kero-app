// A short message at the bottom of the window, optionally with buttons ("Undo", "Change category").
// Anything can show one: showToast({ text, actions }). The host is mounted once in App.
import { useEffect, useState } from "react";
import { X } from "lucide-react";

export interface ToastAction {
  label: string;
  onClick: () => void;
}
export interface ToastInput {
  text: string;
  actions?: ToastAction[];
  /** How long it stays (ms); default 6 s, 9 s with actions. */
  ms?: number;
}
interface Shown extends ToastInput {
  id: number;
}

let next = 1;
const listeners = new Set<(t: Shown | null) => void>();

export function showToast(t: ToastInput) {
  const shown = { ...t, id: next++ };
  for (const l of listeners) l(shown);
}

export function ToastHost() {
  const [cur, setCur] = useState<Shown | null>(null);
  useEffect(() => {
    listeners.add(setCur);
    return () => {
      listeners.delete(setCur);
    };
  }, []);
  useEffect(() => {
    if (!cur) return;
    const id = window.setTimeout(() => setCur((c) => (c?.id === cur.id ? null : c)), cur.ms ?? (cur.actions?.length ? 9000 : 6000));
    return () => window.clearTimeout(id);
  }, [cur]);
  if (!cur) return null;
  return (
    <div className="toast toast-actions" role="status">
      <span className="toast-text">{cur.text}</span>
      {cur.actions?.map((a) => (
        <button
          key={a.label}
          className="toast-btn"
          onClick={() => {
            setCur(null);
            a.onClick();
          }}
        >
          {a.label}
        </button>
      ))}
      <button className="toast-close" onClick={() => setCur(null)} aria-label="close">
        <X size={13} />
      </button>
    </div>
  );
}
