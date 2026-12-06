// The phone's focus timer.
//
// The computer's timer (lib/focus.ts) ends a session when its ticker notices
// the time is up, and stamps it with that moment. A phone sleeps in the
// background, so this one keeps the end time and logs with it: started 10:00
// for 25 minutes is 10:00–10:25 also when you look at the phone at noon.
// What is written is the computer's: a line in focus/YYYY/MM.jsonl, a line in
// the day's journal, and the session in the calendar (lib/focusCalendar.ts).
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { hm, ymd } from "../../lib/dates";
import { getFocus } from "../../lib/focus";
import { applyFocus, FOCUS_CAL_NAMES, planFocus } from "../../lib/focusCalendar";
import type { CalendarInfo, FocusSession } from "../../lib/types";

/** Where a finished session goes: Google's "Kero focus" calendar, or only Kero's own calendar. */
export type FocusCal = "kero" | "local";

export interface PhoneFocus {
  running: boolean;
  paused: boolean;
  /** When the session ends (ms epoch) while it runs. */
  endsAt: number;
  /** What is left (ms) while paused. */
  remaining: number;
  /** Length of the session (ms). */
  total: number;
  startedAt: string;
  label: string;
  projectId: string;
  cal: FocusCal;
  /** The length picked last (minutes), offered again next time. */
  minutes: number;
}

/** How a session ended: logged with its minutes, or too short to count. */
export interface FocusDone {
  minutes: number;
  logged: boolean;
}

const KEY = "kero.m.focus.v1";
/** Shorter than this, a stopped session is not logged (as on the computer). */
const MIN_LOGGED_MS = 5 * 60_000;
const IDLE: PhoneFocus = { running: false, paused: false, endsAt: 0, remaining: 0, total: 0, startedAt: "", label: "", projectId: "", cal: "local", minutes: 25 };

function initial(): PhoneFocus {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<PhoneFocus> | null;
    if (v && typeof v === "object") {
      const s = { ...IDLE, ...v };
      if (typeof s.endsAt === "number" && typeof s.total === "number" && typeof s.remaining === "number" && s.total > 0) return s;
      return { ...IDLE, minutes: typeof s.minutes === "number" && s.minutes > 0 ? s.minutes : 25 };
    }
  } catch {
    /* storage unavailable */
  }
  return IDLE;
}

let state: PhoneFocus = initial();
const listeners = new Set<(s: PhoneFocus) => void>();
let timer: number | undefined;

function set(patch: Partial<PhoneFocus>) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
  for (const l of listeners) l(state);
}

export function usePhoneFocus(): PhoneFocus {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return s;
}

export function remainingMs(s: PhoneFocus): number {
  if (!s.running) return 0;
  return s.paused ? s.remaining : Math.max(0, s.endsAt - Date.now());
}

/** Google's Kero focus calendar when the computer already made one; the phone never makes it. */
export function focusCalTarget(calendars: CalendarInfo[]): FocusCal {
  return calendars.some((c) => FOCUS_CAL_NAMES.includes(c.summary) && (c.accessRole === "owner" || c.accessRole === "writer")) ? "kero" : "local";
}

// ---------------------------------------------------------------- ticking

function tick() {
  if (!state.running || state.paused) {
    window.clearInterval(timer);
    timer = undefined;
    return;
  }
  if (Date.now() >= state.endsAt) void finish();
  else {
    // A fresh object every second, or React skips the re-render.
    const snap = { ...state };
    for (const l of listeners) l(snap);
  }
}

function startTicking() {
  window.clearInterval(timer);
  timer = window.setInterval(tick, 1000);
}

export function startFocus(minutes: number, label: string, projectId: string, cal: FocusCal) {
  const total = minutes * 60_000;
  set({ running: true, paused: false, endsAt: Date.now() + total, remaining: total, total, startedAt: new Date().toISOString(), label, projectId, cal, minutes });
  startTicking();
}

export function pauseFocus() {
  if (!state.running || state.paused) return;
  set({ paused: true, remaining: Math.max(0, state.endsAt - Date.now()) });
}

export function resumeFocus() {
  if (!state.running || !state.paused) return;
  set({ paused: false, endsAt: Date.now() + state.remaining });
  startTicking();
}

const idle = (): Partial<PhoneFocus> => ({ running: false, paused: false, endsAt: 0, remaining: 0, total: 0 });

/** Stop now. Five minutes or more are still logged. */
export async function stopFocus(): Promise<void> {
  const s = state;
  if (!s.running) return;
  const done = s.total - remainingMs(s);
  set(idle());
  if (done >= MIN_LOGGED_MS) {
    const minutes = Math.round(done / 60_000);
    await logSession(s, minutes, new Date());
    announce({ minutes, logged: true });
  } else announce({ minutes: 0, logged: false });
}

/** The time is up — possibly a while ago, with the app asleep. */
async function finish() {
  const s = state;
  if (!s.running || s.paused) return;
  set(idle());
  const minutes = Math.round(s.total / 60_000);
  await logSession(s, minutes, new Date(Math.min(Date.now(), s.endsAt)));
  announce({ minutes, logged: true });
}

// ---------------------------------------------------------------- logging

/** The same entry, journal line and calendar step as lib/focus.ts, with the end time given. */
async function logSession(s: PhoneFocus, minutes: number, end: Date) {
  const start = new Date(s.startedAt || end.getTime() - minutes * 60_000);
  const c = getFocus().config;
  const calCfg = { toCalendar: c.toCalendar, calTarget: s.cal, merge: c.merge, breakMin: c.breakMin };
  let entry: FocusSession = {
    id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    start: start.toISOString(),
    end: end.toISOString(),
    minutes,
    label: s.label,
    projectId: s.projectId,
    kind: s.projectId ? "project" : "",
    ref: s.projectId,
    cal: !c.toCalendar ? "off" : s.cal === "local" ? "local" : "google",
  };
  entry = planFocus(entry, calCfg);
  const rel = `focus/${start.getFullYear()}/${String(start.getMonth() + 1).padStart(2, "0")}.jsonl`;
  try {
    await api.dataAppend(rel, JSON.stringify(entry));
  } catch {
    /* data folder not ready */
  }
  if (c.logJournal) {
    const label = s.label ? ` · ${s.label}` : "";
    await api.journalAppend(ymd(start), `- 🍅 ${hm(start)}–${hm(end)} ${minutes} min${label}`).catch(() => {});
  }
  try {
    await applyFocus(entry, calCfg, "");
  } catch {
    /* the session is logged; the calendar can wait */
  }
}

// ---------------------------------------------------------------- telling the screens

let pending: FocusDone | null = null;
const doneListeners = new Set<() => void>();

/** Called when a session ended; the screen that hears it first takes it with takeFocusDone. */
export function onFocusDone(cb: () => void): () => void {
  doneListeners.add(cb);
  return () => {
    doneListeners.delete(cb);
  };
}

/** The session that just ended, once (it waits here while no screen is listening). */
export function takeFocusDone(): FocusDone | null {
  const d = pending;
  pending = null;
  return d;
}

function announce(d: FocusDone) {
  pending = d;
  for (const l of [...doneListeners]) l();
}

if (typeof window !== "undefined") {
  // After a restart: go on counting, or finish what ended while the app was closed.
  if (state.running && !state.paused) {
    window.setTimeout(() => {
      tick();
      if (state.running && !state.paused) startTicking();
    }, 800);
  }
  // Back from the background: the timers were asleep.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") tick();
  });
}
