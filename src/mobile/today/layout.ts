// Which dashboard blocks Today shows, and in what order. Kept on this phone
// only (localStorage): what fits the phone's first screen is a matter of taste.
import { useSyncExternalStore } from "react";

/** Every block, in the default order. */
export const BLOCKS = ["rhythm", "week", "deadlines", "projects", "heat", "feed", "anniv", "time", "exps", "subs", "output", "reading"] as const;
export type BlockId = (typeof BLOCKS)[number];

/** Blocks that are there for those who want them. */
const OFF_BY_DEFAULT: BlockId[] = ["exps", "subs", "output", "reading"];

export interface TodayLayout {
  /** Every block, in the order shown. */
  order: BlockId[];
  /** The ones turned off. */
  off: BlockId[];
}

const KEY = "kero.m.today.v1";
const DEFAULT: TodayLayout = { order: [...BLOCKS], off: OFF_BY_DEFAULT };

const isBlock = (v: unknown): v is BlockId => typeof v === "string" && (BLOCKS as readonly string[]).includes(v);
const blocks = (v: unknown): BlockId[] => (Array.isArray(v) ? v.filter(isBlock) : []);

function read(): TodayLayout {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT;
    const j = JSON.parse(raw) as { order?: unknown; off?: unknown };
    const saved = blocks(j.order);
    const known = saved.filter((id, i) => saved.indexOf(id) === i);
    // A block this version added comes last, on or off as it is by default.
    const added = BLOCKS.filter((id) => !known.includes(id));
    return { order: [...known, ...added], off: [...blocks(j.off).filter((id) => known.includes(id)), ...added.filter((id) => OFF_BY_DEFAULT.includes(id))] };
  } catch {
    return DEFAULT;
  }
}

let current = read();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const snapshot = () => current;

export const useTodayLayout = (): TodayLayout => useSyncExternalStore(subscribe, snapshot);

export function saveTodayLayout(next: TodayLayout) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode, storage full: the choice lasts until the app closes */
  }
  subs.forEach((f) => f());
}

export function resetTodayLayout() {
  current = DEFAULT;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to remove */
  }
  subs.forEach((f) => f());
}
