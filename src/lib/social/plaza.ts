// The pet plaza's public lists, read from Kero-Agent/pet-plaza (GitHub or its mirror) and kept
// for an hour: every home that wants to be seen, pets the maintainers picked, small events, and
// people hidden from the plaza.
import { api } from "../api";
import type { Lang } from "../../i18n";
import { cleanCard, type PetCard } from "./card";
import { validLogin } from "./transport";
import type { SocialEvent } from "./local";
import { localDate } from "../pet/engine";

export type GoalKind = "cofocus" | "visits" | "gifts" | "notes" | "friends";

export interface PlazaEvent {
  id: string;
  title: Partial<Record<Lang, string>>;
  desc?: Partial<Record<Lang, string>>;
  start: string;
  end: string;
  goal: { kind: GoalKind; n: number };
  reward: { coins?: number; item?: string; n?: number };
}

export interface Plaza {
  homes: PetCard[];
  featured: { login: string; note?: string }[];
  events: PlazaEvent[];
  blocked: string[];
}

const CACHE = "kero.social.plaza";
const TTL = 3600_000;

async function file<T>(name: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await api.socialPlazaFile(name)) as T;
  } catch {
    return fallback;
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const GOALS: GoalKind[] = ["cofocus", "visits", "gifts", "notes", "friends"];
const texts = (v: unknown) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x === "string").map(([k, x]) => [k, (x as string).slice(0, 200)])) : {});

function cleanEvents(raw: unknown): PlazaEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: PlazaEvent[] = [];
  for (const e of raw.slice(0, 20)) {
    if (!e || typeof e !== "object") continue;
    const r = e as Record<string, unknown>;
    const goal = r.goal as { kind?: unknown; n?: unknown } | undefined;
    const reward = (r.reward ?? {}) as { coins?: unknown; item?: unknown; n?: unknown };
    if (typeof r.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(r.id) || typeof r.start !== "string" || !DAY.test(r.start) || typeof r.end !== "string" || !DAY.test(r.end)) continue;
    if (!goal || !GOALS.includes(goal.kind as GoalKind) || typeof goal.n !== "number" || goal.n < 1) continue;
    out.push({
      id: r.id,
      title: texts(r.title),
      desc: texts(r.desc),
      start: r.start,
      end: r.end,
      goal: { kind: goal.kind as GoalKind, n: Math.min(10_000, Math.floor(goal.n)) },
      reward: { coins: typeof reward.coins === "number" ? Math.max(0, Math.min(500, Math.floor(reward.coins))) : 0, ...(typeof reward.item === "string" ? { item: reward.item, n: typeof reward.n === "number" ? reward.n : 1 } : {}) },
    });
  }
  return out;
}

export async function loadPlaza(force = false): Promise<Plaza> {
  if (!force) {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) || "null") as { at: number; plaza: Plaza } | null;
      if (c && Date.now() - c.at < TTL) return c.plaza;
    } catch {
      /* no cache */
    }
  }
  const [homes, featured, events, blocklist] = await Promise.all([
    file<{ homes?: Record<string, Record<string, unknown>> }>("homes.json", {}),
    file<unknown>("featured.json", []),
    file<unknown>("events.json", []),
    file<unknown>("blocklist.json", []),
  ]);
  const blocked = (Array.isArray(blocklist) ? blocklist : []).map((b) => String((b as { login?: unknown })?.login ?? b).toLowerCase());
  const cards: PetCard[] = [];
  for (const [login, h] of Object.entries(homes.homes ?? {})) {
    if (!validLogin(login) || blocked.includes(login.toLowerCase())) continue;
    const c = cleanCard({ ...h, pk: "" }, login);
    if (c) cards.push(c);
  }
  const plaza: Plaza = {
    homes: cards,
    featured: (Array.isArray(featured) ? featured : []).filter((f) => validLogin(String((f as { login?: unknown })?.login ?? ""))).slice(0, 12) as Plaza["featured"],
    events: cleanEvents(events),
    blocked,
  };
  try {
    localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), plaza }));
  } catch {
    /* ignore */
  }
  return plaza;
}

/** A random handful (a different one each time you look). */
export function sample<T>(list: T[], n: number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** How far an event's goal is, from what you did during it. */
export function eventProgress(e: PlazaEvent, log: SocialEvent[], friends: { since: string }[]): number {
  // Local dates on both sides (an event's days are the days on your calendar).
  const inside = (at: string) => {
    const d = localDate(new Date(at));
    return d >= e.start && d <= e.end;
  };
  const mine = log.filter((x) => inside(x.at));
  switch (e.goal.kind) {
    case "cofocus":
      return mine.filter((x) => x.kind === "focus").reduce((n, x) => n + (x.minutes ?? 0), 0);
    case "visits":
      return mine.filter((x) => x.kind === "visit" && x.dir === "out").length;
    case "gifts":
      return mine.filter((x) => x.kind === "gift" && x.dir === "out").length;
    case "notes":
      return mine.filter((x) => x.kind === "note" && x.dir === "out").length;
    case "friends":
      return friends.filter((f) => inside(f.since)).length;
  }
}

export const isCurrent = (e: PlazaEvent, today: string) => e.start <= today && today <= e.end;
