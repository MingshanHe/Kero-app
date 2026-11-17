// A friend's pet visiting the desktop: it arrives (sent over by a friend, or from a .kerocard you
// opened), stays a few minutes next to your pet, can be treated to a snack, then goes home. Each
// guest comes to this computer's desktop once.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { cleanCard } from "../lib/social/card";
import { GUEST_WINDOW_MS, loadGuests, type Guest } from "../lib/social/local";

const SHOWN_KEY = "kero.social.shown";
const STAY_MS = 4 * 60_000;

function shown(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SHOWN_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function markShown(id: string) {
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify([...shown().filter((x) => x !== id), id].slice(-50)));
  } catch {
    /* ignore */
  }
}

function asGuest(raw: unknown): Guest | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Partial<Guest>;
  const card = cleanCard(g.card, typeof g.login === "string" ? g.login : "");
  if (!card || typeof g.id !== "string" || typeof g.at !== "string") return null;
  return { id: g.id, login: card.login, card, at: g.at, source: g.source === "card" ? "card" : "visit", treated: !!g.treated };
}

export function useGuest(onArrive: (g: Guest) => void) {
  const [guest, setGuest] = useState<Guest | null>(null);
  const [leaving, setLeaving] = useState(false);
  const arrive = useRef(onArrive);
  arrive.current = onArrive;

  const show = useCallback((g: Guest) => {
    if (shown().includes(g.id)) return;
    markShown(g.id);
    setLeaving(false);
    setGuest(g);
    arrive.current(g);
  }, []);

  useEffect(() => {
    let alive = true;
    let un: (() => void) | undefined;
    void api.onSocialGuest((raw) => {
      const g = asGuest(raw);
      if (g) show(g);
    }).then((u) => (alive ? (un = u) : u()));
    // One that came while this window was closed (and is still welcome).
    const t = window.setTimeout(() => {
      void loadGuests().then((list) => {
        const g = [...list].reverse().find((x) => Date.now() - Date.parse(x.at) < GUEST_WINDOW_MS && !shown().includes(x.id));
        if (alive && g) show(g);
      });
    }, 6000);
    return () => {
      alive = false;
      un?.();
      window.clearTimeout(t);
    };
  }, [show]);

  // It goes home after a while.
  useEffect(() => {
    if (!guest) return;
    const a = window.setTimeout(() => setLeaving(true), STAY_MS);
    const b = window.setTimeout(() => setGuest(null), STAY_MS + 1500);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [guest?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const treated = useCallback(() => setGuest((g) => (g ? { ...g, treated: true } : g)), []);
  return { guest, leaving, treated };
}
