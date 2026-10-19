// Focus timer (pomodoro). One timer for the whole app; survives a restart (localStorage).
// Finished focus sessions are logged to focus/YYYY/MM.jsonl in the data folder and to the journal.
import { useEffect, useState } from "react";
import { api } from "./api";
import { BUILTIN, chime, playMix, playMusic, setVolume, stopSound, type ChimeId } from "./sounds";
import { customSounds, initCustomSounds, onCustomSounds } from "./focusSounds";
import type { FocusSession } from "./types";
import { applyFocus, flushFocus, planFocus, type FocusOutcome } from "./focusCalendar";

export type Phase = "idle" | "focus" | "break";

export interface FocusTarget {
  label: string;
  projectId: string;
  kind: "" | "project" | "page" | "paper" | "card" | "idea";
  ref: string;
  /** Calendar category the finished session goes into. */
  category?: string;
  /** Count it in this event instead of making a new one (an event going on now). */
  attach?: { key: string; month: string; title: string; end: string } | null;
}

export interface FocusConfig {
  focusMin: number;
  breakMin: number;
  longBreakMin: number;
  longEvery: number;
  autoBreak: boolean;
  /** "mix" = the sounds in `mix`, "music" = the music folder, "" = silence. */
  sound: "mix" | "music" | "";
  /** Sounds playing together: built-in id or "c:<custom id>" → level 0–1. */
  mix: Record<string, number>;
  /** The sound at the end of a session. */
  chime: ChimeId;
  volume: number;
  soundInBreak: boolean;
  musicDir: string;
  shuffle: boolean;
  logJournal: boolean;
  /** Finished sessions become done events in the calendar. */
  toCalendar: boolean;
  /** "kero" = Kero's own Google calendar, "local" = only in Kero, else "account|calendarId". */
  calTarget: string;
  /** Sessions right after each other (same task and category) become one event. */
  merge: boolean;
  /** Category per project (remembered when picked with that project). */
  projectCats: Record<string, string>;
}

export interface FocusState {
  phase: Phase;
  paused: boolean;
  /** When the current segment ends (ms epoch) while running. */
  endsAt: number;
  /** Remaining ms while paused. */
  remaining: number;
  /** Length of the current segment (ms). */
  total: number;
  startedAt: string;
  /** Focus sessions finished since the last long break. */
  streak: number;
  target: FocusTarget;
  config: FocusConfig;
}

const KEY = "kero.focus.v1";
export const DEFAULT_CONFIG: FocusConfig = {
  focusMin: 25,
  breakMin: 5,
  longBreakMin: 15,
  longEvery: 4,
  autoBreak: true,
  sound: "",
  mix: {},
  chime: "bell",
  volume: 0.5,
  soundInBreak: false,
  musicDir: "",
  shuffle: true,
  logJournal: true,
  toCalendar: true,
  calTarget: "kero",
  merge: true,
  projectCats: {},
};

/** Before 0.16 one sound was picked by id ("rain"…); now sounds are mixed. */
function migrateConfig(c: FocusConfig): FocusConfig {
  const old = c.sound as string;
  if (old && old !== "mix" && old !== "music") {
    const id = old === "cafe" ? "" : old;
    return { ...c, sound: id ? "mix" : "", mix: id && (BUILTIN as readonly string[]).includes(id) ? { [id]: 0.8 } : {} };
  }
  if (!c.mix || typeof c.mix !== "object") return { ...c, mix: {} };
  if (!["bell", "wood", "birds", "none"].includes(c.chime)) return { ...c, chime: "bell" };
  return c;
}

function initial(): FocusState {
  const base: FocusState = {
    phase: "idle",
    paused: false,
    endsAt: 0,
    remaining: 0,
    total: 0,
    startedAt: "",
    streak: 0,
    target: { label: "", projectId: "", kind: "", ref: "" },
    config: DEFAULT_CONFIG,
  };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<FocusState> | null;
    if (!v) return base;
    const s = { ...base, ...v, config: migrateConfig({ ...DEFAULT_CONFIG, ...(v.config ?? {}) }), target: { ...base.target, ...(v.target ?? {}) } };
    // Don't resume sounds or a stale timer after a long time away.
    if (s.phase !== "idle" && !s.paused && s.endsAt < Date.now() - 6 * 3600_000) return { ...s, phase: "idle", endsAt: 0, remaining: 0 };
    return s;
  } catch {
    return base;
  }
}

let state: FocusState = initial();
const listeners = new Set<(s: FocusState) => void>();
let timer: number | undefined;
let musicPaths: string[] = [];
let lastTray = "";

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

function emit() {
  persist();
  for (const l of listeners) l(state);
}

function set(patch: Partial<FocusState>) {
  state = { ...state, ...patch };
  emit();
}

export function getFocus(): FocusState {
  return state;
}

export function useFocus(): FocusState {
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

export function remainingMs(s: FocusState = state): number {
  if (s.phase === "idle") return 0;
  return s.paused ? s.remaining : Math.max(0, s.endsAt - Date.now());
}

export function mmss(ms: number): string {
  const sec = Math.ceil(ms / 1000);
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function updateTray() {
  let text = "";
  if (state.phase !== "idle") {
    const icon = state.phase === "focus" ? "🍅" : "☕";
    text = `${icon} ${mmss(remainingMs())}${state.paused ? " ⏸" : ""}`;
  }
  if (text !== lastTray) {
    lastTray = text;
    void api.trayStatus(text).catch(() => {});
  }
}

function applySound() {
  const c = state.config;
  setVolume(c.volume);
  const want = state.phase === "focus" && !state.paused ? c.sound : state.phase === "break" && !state.paused && c.soundInBreak ? c.sound : "";
  if (!want) {
    stopSound();
  } else if (want === "music") {
    if (musicPaths.length) playMusic(musicPaths, 0, c.shuffle);
  } else if (Object.values(c.mix).some((v) => v > 0)) {
    playMix(c.mix, customSounds());
  } else stopSound();
}

function startTicking() {
  window.clearInterval(timer);
  timer = window.setInterval(() => {
    if (state.phase === "idle") {
      window.clearInterval(timer);
      updateTray();
      return;
    }
    if (!state.paused && Date.now() >= state.endsAt) void finishSegment();
    else {
      updateTray();
      // A fresh object every second: React skips re-rendering when it gets the same object back,
      // which left the countdown frozen until something else changed.
      const snap = { ...state };
      for (const l of listeners) l(snap);
    }
  }, 1000);
  updateTray();
}

export function setMusicPaths(paths: string[]) {
  musicPaths = paths;
}

export function setConfig(patch: Partial<FocusConfig>) {
  set({ config: { ...state.config, ...patch } });
  if ("volume" in patch) setVolume(state.config.volume);
  if ("sound" in patch || "mix" in patch || "soundInBreak" in patch || "musicDir" in patch || "shuffle" in patch) applySound();
}

export function setTarget(target: Partial<FocusTarget>) {
  set({ target: { ...state.target, ...target } });
}

export function startFocus(minutes?: number) {
  const m = minutes ?? state.config.focusMin;
  const total = m * 60_000;
  set({ phase: "focus", paused: false, endsAt: Date.now() + total, remaining: total, total, startedAt: new Date().toISOString() });
  applySound();
  startTicking();
}

export function startBreak(long = false) {
  const m = long ? state.config.longBreakMin : state.config.breakMin;
  const total = m * 60_000;
  set({ phase: "break", paused: false, endsAt: Date.now() + total, remaining: total, total, startedAt: new Date().toISOString(), streak: long ? 0 : state.streak });
  applySound();
  startTicking();
}

export function pause() {
  if (state.phase === "idle" || state.paused) return;
  set({ paused: true, remaining: Math.max(0, state.endsAt - Date.now()) });
  applySound();
  updateTray();
}

export function resume() {
  if (state.phase === "idle" || !state.paused) return;
  set({ paused: false, endsAt: Date.now() + state.remaining });
  applySound();
  startTicking();
}

/** Stop the current segment. A focus session of ≥ 5 minutes is still logged. */
export async function stop(log = true) {
  const s = state;
  set({ phase: "idle", paused: false, endsAt: 0, remaining: 0, total: 0 });
  stopSound();
  updateTray();
  if (log && s.phase === "focus") {
    const done = s.total - remainingMs(s);
    if (done >= 5 * 60_000) await logSession(s, Math.round(done / 60_000));
  }
}

/** Skip to the next segment (focus → break, break → idle). */
export async function skip() {
  if (state.phase === "focus") {
    const s = state;
    const done = s.total - remainingMs(s);
    if (done >= 5 * 60_000) await logSession(s, Math.round(done / 60_000));
    const streak = s.streak + 1;
    set({ streak });
    startBreak(streak >= s.config.longEvery);
  } else {
    await stop(false);
  }
}

async function finishSegment() {
  const s = state;
  chime(state.config.chime);
  if (s.phase === "focus") {
    const minutes = Math.round(s.total / 60_000);
    const streak = s.streak + 1;
    void api.notify("Kero", `🍅 ${minutes} min${s.target.label ? ` · ${s.target.label}` : ""}`).catch(() => {});
    await logSession(s, minutes);
    if (s.config.autoBreak) {
      state = { ...state, streak };
      startBreak(streak >= s.config.longEvery);
    } else {
      set({ phase: "idle", paused: false, endsAt: 0, remaining: 0, total: 0, streak });
      stopSound();
      updateTray();
    }
  } else {
    void api.notify("Kero", "☕ → 🍅").catch(() => {});
    set({ phase: "idle", paused: false, endsAt: 0, remaining: 0, total: 0 });
    stopSound();
    updateTray();
  }
}

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function hm(d: Date) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

async function logSession(s: FocusState, minutes: number) {
  // Real times: started when the button was pressed, ended now (pauses inside the range).
  const end = new Date();
  const start = new Date(s.startedAt || end.getTime() - minutes * 60_000);
  const c = s.config;
  const calCfg = { toCalendar: c.toCalendar, calTarget: c.calTarget, merge: c.merge, breakMin: c.breakMin };
  const attach = s.target.attach && new Date(s.target.attach.end) > start ? s.target.attach : null;
  let entry: FocusSession = {
    id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    start: start.toISOString(),
    end: end.toISOString(),
    minutes,
    label: s.target.label,
    projectId: s.target.projectId,
    kind: s.target.kind,
    ref: s.target.ref,
    category: s.target.category || undefined,
    attachedTo: attach?.key,
    cal: !c.toCalendar ? "off" : c.calTarget === "local" ? "local" : "google",
  };
  entry = planFocus(entry, calCfg);
  const rel = `focus/${start.getFullYear()}/${String(start.getMonth() + 1).padStart(2, "0")}.jsonl`;
  try {
    await api.dataAppend(rel, JSON.stringify(entry));
  } catch {
    /* data folder not ready */
  }
  if (c.logJournal) {
    const label = s.target.label ? ` · ${s.target.label}` : "";
    await api.journalAppend(ymd(start), `- 🍅 ${hm(start)}–${hm(end)} ${minutes} min${label}`).catch(() => {});
  }
  for (const l of sessionListeners) l(entry);
  try {
    const outcome = await applyFocus(entry, calCfg, attach?.month ?? "");
    if (outcome) window.dispatchEvent(new CustomEvent<FocusOutcome & { attachTitle: string }>("kero-focus-logged", { detail: { ...outcome, attachTitle: attach?.title ?? "" } }));
  } catch {
    /* the session is logged; the calendar can wait */
  }
}

const sessionListeners = new Set<(s: FocusSession) => void>();
export function onSession(cb: (s: FocusSession) => void): () => void {
  sessionListeners.add(cb);
  return () => sessionListeners.delete(cb);
}

/** Sessions of one month (YYYY-MM). */
export async function loadSessions(month: string): Promise<FocusSession[]> {
  const [y, m] = month.split("-");
  try {
    const raw = await api.dataRead(`focus/${y}/${m}.jsonl`);
    return raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l) as FocusSession;
        } catch {
          return null;
        }
      })
      .filter((x): x is FocusSession => !!x && typeof x.minutes === "number");
  } catch {
    return [];
  }
}

/** Sessions between two dates (inclusive, YYYY-MM-DD), across month files. */
export async function sessionsBetween(from: string, to: string): Promise<FocusSession[]> {
  const months: string[] = [];
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00`);
  while (d <= end && months.length < 24) {
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setMonth(d.getMonth() + 1);
  }
  const all = (await Promise.all(months.map(loadSessions))).flat();
  return all.filter((s) => {
    const day = ymd(new Date(s.start));
    return day >= from && day <= to;
  });
}

export function minutesByDay(sessions: FocusSession[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sessions) {
    const day = ymd(new Date(s.start));
    m.set(day, (m.get(day) ?? 0) + s.minutes);
  }
  return m;
}

// Your own sounds: where the files are, and the list (re-applied if it changes while playing).
if (typeof window !== "undefined") {
  window.setTimeout(() => void initCustomSounds(), 1500);
  onCustomSounds(() => {
    if (state.phase !== "idle") applySound();
  });
}

// Sessions recorded while offline go to Google once it can be reached.
if (typeof window !== "undefined") {
  const flush = () => void flushFocus(state.config.calTarget).catch(() => {});
  window.setTimeout(flush, 8000);
  window.setInterval(flush, 10 * 60_000);
}

// Resume ticking after a restart.
if (typeof window !== "undefined" && state.phase !== "idle") {
  setTimeout(() => {
    if (state.paused) updateTray();
    else startTicking();
  }, 500);
}
