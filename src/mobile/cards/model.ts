// "My cards": small things the owner makes on the phone without code (a countdown,
// a counter, a habit, a pinned note, a link, a quick-capture shortcut). The cards
// and their state (the counter's value, the habit's days) are one synced file,
// ui/mobile-cards.json, so a new phone has them too.
import { useCallback, useSyncExternalStore } from "react";
import { addDays, differenceInCalendarDays, isValid } from "date-fns";
import { api, errorText } from "../../lib/api";
import { fromYmd, ymd } from "../../lib/dates";
import { useLoad } from "../store";
import { toast } from "../ui";

export type CardType = "countdown" | "counter" | "habit" | "note" | "link" | "capture";
export const CARD_TYPES: CardType[] = ["countdown", "counter", "habit", "note", "link", "capture"];
/** On Today, on the cards page (reached from the hub), or both. */
export type Where = "today" | "hub" | "both";
export type PresetKind = "idea" | "note" | "todo" | "expenses";
export const PRESET_KINDS: PresetKind[] = ["idea", "note", "todo", "expenses"];

interface Base {
  id: string;
  title: string;
  where: Where;
}
export interface CountdownCard extends Base {
  type: "countdown";
  /** YYYY-MM-DD */
  date: string;
}
export interface CounterCard extends Base {
  type: "counter";
  value: number;
  step: number;
  unit: string;
  /** Starts from 0 every day. */
  daily: boolean;
  /** The day `value` belongs to (for the daily reset). */
  day: string;
}
export interface HabitCard extends Base {
  type: "habit";
  /** The days it was ticked, YYYY-MM-DD, oldest first. */
  days: string[];
}
export interface NoteCard extends Base {
  type: "note";
  /** Markdown */
  text: string;
}
export interface LinkCard extends Base {
  type: "link";
  url: string;
}
export interface CaptureCard extends Base {
  type: "capture";
  kind: PresetKind;
}
export type MyCard = CountdownCard | CounterCard | HabitCard | NoteCard | LinkCard | CaptureCard;

const FILE = "ui/mobile-cards.json";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CARDS = 60;
/** Habit days kept (a little over a year). */
const MAX_DAYS = 400;

export const newCardId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const todayKey = () => ymd(new Date());

/** A new card of a type, ready to be filled in. */
export function blankCard(type: CardType): MyCard {
  const base = { id: newCardId(), title: "", where: "today" as Where };
  switch (type) {
    case "countdown":
      return { ...base, type, date: ymd(addDays(new Date(), 30)) };
    case "counter":
      return { ...base, type, value: 0, step: 1, unit: "", daily: true, day: todayKey() };
    case "habit":
      return { ...base, type, days: [] };
    case "note":
      return { ...base, type, text: "" };
    case "link":
      return { ...base, type, url: "" };
    case "capture":
      return { ...base, type, kind: "idea" };
  }
}

/** "example.com" → "https://example.com"; anything that is not a web address → "". */
export function cleanUrl(input: string): string {
  const s = input.trim();
  if (!s) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  if (!/^https?:\/\//i.test(withScheme)) return "";
  try {
    const u = new URL(withScheme);
    return u.hostname.includes(".") ? u.toString() : "";
  } catch {
    return "";
  }
}

/** The address without "https://" and a trailing "/", for a card's small line. */
export const shortUrl = (url: string) => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** Can it be saved? */
export function cardReady(c: MyCard): boolean {
  switch (c.type) {
    case "countdown":
      return !!c.title.trim() && DAY.test(c.date) && isValid(fromYmd(c.date));
    case "counter":
    case "habit":
    case "capture":
      return !!c.title.trim();
    case "note":
      return !!c.text.trim();
    case "link":
      return !!c.title.trim() && !!cleanUrl(c.url);
  }
}

// ---------------------------------------------------------------- what a card shows

/** Days until the date (0 = today, negative = passed). */
export function daysLeft(c: CountdownCard, today = todayKey()): number {
  const d = fromYmd(c.date);
  return isValid(d) ? differenceInCalendarDays(d, fromYmd(today)) : 0;
}

/** The counter's number now (a daily one starts again each day). */
export const counterValue = (c: CounterCard, today = todayKey()) => (c.daily && c.day !== today ? 0 : c.value);

export function bumpCounter(c: CounterCard, by: number, today = todayKey()): CounterCard {
  // Whole steps of 0.5 and the like stay tidy (no 0.30000000000000004).
  const next = Math.round((counterValue(c, today) + by) * 100) / 100;
  return { ...c, value: Math.max(0, next), day: today };
}

export const habitDone = (c: HabitCard, day = todayKey()) => c.days.includes(day);

export function toggleHabit(c: HabitCard, day = todayKey()): HabitCard {
  const days = c.days.includes(day) ? c.days.filter((d) => d !== day) : [...c.days, day].sort();
  return { ...c, days: days.slice(-MAX_DAYS) };
}

/** Days in a row up to today (a day not ticked yet today does not break it). */
export function habitStreak(c: HabitCard, today = todayKey()): number {
  const set = new Set(c.days);
  let d = fromYmd(today);
  if (!set.has(today)) d = addDays(d, -1);
  let n = 0;
  while (set.has(ymd(d))) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** The last seven days, oldest first, each ticked or not. */
export function habitWeek(c: HabitCard, today = todayKey()): { day: string; done: boolean }[] {
  const end = fromYmd(today);
  return Array.from({ length: 7 }, (_, i) => {
    const day = ymd(addDays(end, i - 6));
    return { day, done: c.days.includes(day) };
  });
}

// ---------------------------------------------------------------- the file

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** One card as read from the file; null when it is not one this version knows. */
function parseCard(raw: unknown): MyCard | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = str(o.id, 40);
  if (!id) return null;
  const base = { id, title: str(o.title, 80), where: (o.where === "hub" || o.where === "both" ? o.where : "today") as Where };
  switch (o.type) {
    case "countdown":
      return { ...base, type: "countdown", date: DAY.test(str(o.date, 10)) ? str(o.date, 10) : todayKey() };
    case "counter":
      return { ...base, type: "counter", value: Math.max(0, num(o.value, 0)), step: Math.max(0.01, num(o.step, 1)), unit: str(o.unit, 12), daily: o.daily === true, day: DAY.test(str(o.day, 10)) ? str(o.day, 10) : "" };
    case "habit":
      return { ...base, type: "habit", days: (Array.isArray(o.days) ? o.days : []).filter((d): d is string => typeof d === "string" && DAY.test(d)).sort().slice(-MAX_DAYS) };
    case "note":
      return { ...base, type: "note", text: str(o.text, 4000) };
    case "link":
      return { ...base, type: "link", url: str(o.url, 2000) };
    case "capture":
      return { ...base, type: "capture", kind: PRESET_KINDS.includes(o.kind as PresetKind) ? (o.kind as PresetKind) : "idea" };
    default:
      return null;
  }
}

interface Snapshot {
  cards: MyCard[];
  /** Entries this version does not understand (a newer Kero's card types): written back untouched. */
  other: unknown[];
  loaded: boolean;
}

let snap: Snapshot = { cards: [], other: [], loaded: false };
/** Saves on their way to the file. */
let pending = 0;
/** Goes up with every change, so a read that started earlier is not shown over it. */
let gen = 0;
let queue: Promise<void> = Promise.resolve();
const subs = new Set<() => void>();

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const getSnap = () => snap;
function publish(next: Snapshot) {
  snap = next;
  subs.forEach((f) => f());
}

async function read(): Promise<number> {
  const at = gen;
  let list: unknown[] = [];
  try {
    const raw = await api.dataRead(FILE);
    const j = raw.trim() ? (JSON.parse(raw) as { cards?: unknown }) : {};
    if (Array.isArray(j.cards)) list = j.cards;
  } catch {
    list = [];
  }
  // Changed here while reading: what is on screen is newer.
  if (at !== gen || pending) return snap.cards.length;
  const cards: MyCard[] = [];
  const other: unknown[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const c = parseCard(raw);
    if (!c) other.push(raw);
    else if (!seen.has(c.id)) {
      seen.add(c.id);
      cards.push(c);
    }
  }
  publish({ cards, other, loaded: true });
  return cards.length;
}

function write(cards: MyCard[]) {
  gen++;
  pending++;
  const other = snap.other;
  publish({ cards, other, loaded: true });
  queue = queue
    .then(() => api.dataWrite(FILE, JSON.stringify({ cards: [...cards, ...other] }, null, 2)))
    .catch((e) => toast(errorText(e)))
    .then(() => {
      pending--;
    });
}

export interface Cards {
  cards: MyCard[];
  loading: boolean;
  /** At most this many cards. */
  full: boolean;
  /** Add a card, or replace the one with the same id. */
  put: (c: MyCard) => void;
  remove: (id: string) => void;
  /** Move a card one place up (-1) or down (1). */
  move: (id: string, by: number) => void;
}

/** The cards, shared by every screen that shows them; changes are on screen at once and saved behind. */
export function useCards(): Cards {
  // useLoad is the trigger: at first use, when the data folder changes, when the sample data is switched.
  const { loading } = useLoad("cards", read);
  const s = useSyncExternalStore(subscribe, getSnap);
  const put = useCallback((c: MyCard) => {
    const list = snap.cards;
    write(list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c].slice(0, MAX_CARDS));
  }, []);
  const remove = useCallback((id: string) => write(snap.cards.filter((x) => x.id !== id)), []);
  const move = useCallback((id: string, by: number) => {
    const list = [...snap.cards];
    const i = list.findIndex((x) => x.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    write(list);
  }, []);
  return { cards: s.cards, loading: loading && !s.loaded, full: s.cards.length >= MAX_CARDS, put, remove, move };
}
