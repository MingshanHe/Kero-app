// What Kero keeps about pet friends in the data folder (social/, synced like the rest): your home,
// your friends and requests, what you've sent and received, where the inbox was read up to, and
// pets that came to visit. The message key (social/identity.json) is only read by the Rust side.
import { api } from "../api";
import { localDate, type Gift } from "../pet/engine";
import { cleanCard, type PetCard } from "./card";

export const ME_FILE = "social/me.json";
export const FRIENDS_FILE = "social/friends.json";
export const LOG_FILE = "social/log.json";
export const INBOX_FILE = "social/inbox.json";
export const VISITORS_FILE = "social/visitors.json";

export interface Me {
  login: string;
  issue: number;
  bio: string;
  plaza: boolean;
  /** Show on the public card when Kero is open and when you focus (off by default: GitHub keeps
   * every edit of the card, so it would be a public record of when you work). */
  presence?: boolean;
  /** The card last put on the home (cardKey), and when. */
  card?: string;
  published?: string;
}

export interface Friend {
  login: string;
  since: string;
  issue: number;
  card?: PetCard;
  etag?: string;
  checked?: string;
}

export interface Incoming {
  login: string;
  at: string;
  issue: number;
  text?: string;
  card?: PetCard;
}

export interface Friends {
  friends: Record<string, Friend>;
  incoming: Record<string, Incoming>;
  outgoing: Record<string, { login: string; at: string; issue: number; card?: PetCard }>;
  blocked: string[];
}

/** focus: minutes studied together (co-focus); invite: an invitation to study together. */
export type EventKind = "note" | "gift" | "visit" | "friend" | "focus" | "invite";

export interface SocialEvent {
  /** "c<comment id>" for what came in; a random id for what went out. */
  id: string;
  at: string;
  kind: EventKind;
  /** The friend (GitHub name). */
  with: string;
  dir: "in" | "out";
  text?: string;
  gift?: Gift;
  treat?: boolean;
  until?: string;
  /** Co-focus minutes, or the length of a study invitation. */
  minutes?: number;
  /** The comment it was sent as (so leaving can take it back). */
  cid?: number;
}

export interface Inbox {
  since: string;
  etag: string;
  seen: number[];
}

export interface Guest {
  id: string;
  login: string;
  card: PetCard;
  at: string;
  /** Closeness level with its owner (good friends' pets chat a little). */
  close?: number;
  /** "visit": sent over by a friend; "card": a .kerocard you opened. */
  source: "visit" | "card";
  treated?: boolean;
}

export const key = (login: string) => login.toLowerCase();
/** A copy of a map without one entry. */
export function omit<V>(m: Record<string, V>, k: string): Record<string, V> {
  const n = { ...m };
  delete n[k];
  return n;
}
export const emptyFriends = (): Friends => ({ friends: {}, incoming: {}, outgoing: {}, blocked: [] });

async function readJson<T>(rel: string): Promise<T | null> {
  const raw = await api.dataRead(rel).catch(() => "");
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

const writeJson = (rel: string, v: unknown) => api.dataWrite(rel, JSON.stringify(v, null, 1));

export async function loadMe(): Promise<Me | null> {
  const m = await readJson<Me>(ME_FILE);
  return m && typeof m.login === "string" && Number.isInteger(m.issue) ? { ...m, bio: String(m.bio ?? ""), plaza: m.plaza !== false } : null;
}
export const saveMe = (m: Me) => writeJson(ME_FILE, m);

function cards<T extends { login: string; card?: PetCard }>(map: Record<string, T> | undefined): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(map ?? {})) {
    if (!v || typeof v.login !== "string") continue;
    const card = v.card ? cleanCard(v.card, v.login) : null;
    out[k] = { ...v, ...(card ? { card } : { card: undefined }) };
  }
  return out;
}

export async function loadFriends(): Promise<Friends> {
  const f = await readJson<Partial<Friends>>(FRIENDS_FILE);
  if (!f) return emptyFriends();
  return { friends: cards(f.friends), incoming: cards(f.incoming), outgoing: cards(f.outgoing), blocked: Array.isArray(f.blocked) ? f.blocked.map(key) : [] };
}
export const saveFriends = (f: Friends) => writeJson(FRIENDS_FILE, f);

const LOG_KEEP = 600;
export async function loadLog(): Promise<SocialEvent[]> {
  const l = await readJson<{ events?: SocialEvent[] }>(LOG_FILE);
  return Array.isArray(l?.events) ? l!.events.filter((e) => e && typeof e.id === "string" && typeof e.with === "string") : [];
}
export const saveLog = (events: SocialEvent[]) => writeJson(LOG_FILE, { events: events.slice(-LOG_KEEP) });

/** Add events, once each (another computer may have noted the same message). */
export function addEvents(list: SocialEvent[], more: SocialEvent[]): SocialEvent[] {
  const ids = new Set(list.map((e) => e.id));
  const next = [...list];
  for (const e of more) if (!ids.has(e.id)) (ids.add(e.id), next.push(e));
  return next.sort((a, b) => a.at.localeCompare(b.at));
}

export async function loadInbox(): Promise<Inbox | null> {
  const i = await readJson<Inbox>(INBOX_FILE);
  return i && typeof i.since === "string" ? { since: i.since, etag: String(i.etag ?? ""), seen: Array.isArray(i.seen) ? i.seen.filter(Number.isInteger) : [] } : null;
}
export const saveInbox = (i: Inbox) => writeJson(INBOX_FILE, { ...i, seen: i.seen.slice(-400) });

export async function loadGuests(): Promise<Guest[]> {
  const v = await readJson<{ guests?: Guest[] }>(VISITORS_FILE);
  const out: Guest[] = [];
  for (const g of v?.guests ?? []) {
    const card = g?.card ? cleanCard(g.card, String(g.login ?? "")) : null;
    if (card && typeof g.id === "string" && typeof g.at === "string") out.push({ ...g, card });
  }
  return out;
}
export const saveGuests = (g: Guest[]) => writeJson(VISITORS_FILE, { guests: g.slice(-30) });

// ---------------------------------------------------------------- closeness and daily limits

/** Points per thing done together (studying together: 5 per 25 minutes); a friend gives at most `DAY_CAP` a day. */
const POINTS: Partial<Record<EventKind, number>> = { visit: 3, gift: 2, note: 1 };
const pointsOf = (e: SocialEvent) => (e.kind === "focus" ? Math.floor((e.minutes ?? 0) / 5) : (POINTS[e.kind] ?? 0));
const DAY_CAP = 15;
/** Closeness levels: 认识, 朋友, 好朋友, 死党, 挚友. */
export const CLOSE_LEVELS = [0, 10, 30, 70, 150];

export function closeness(events: SocialEvent[], who: string): number {
  const days: Record<string, number> = {};
  for (const e of events) {
    if (key(e.with) !== key(who)) continue;
    const p = pointsOf(e);
    if (!p) continue;
    const d = localDate(new Date(e.at));
    days[d] = Math.min(DAY_CAP, (days[d] ?? 0) + p);
  }
  return Object.values(days).reduce((a, b) => a + b, 0);
}

export function closeLevel(points: number): number {
  let lvl = 0;
  CLOSE_LEVELS.forEach((min, i) => points >= min && (lvl = i));
  return lvl;
}

export const GIFTS_SENT_PER_DAY = 3;
export const COINS_SENT_PER_DAY = 50;
export const NOTES_PER_DAY = 20;
export const REQUESTS_PER_DAY = 10;

/** What went out today (to anyone, or to one friend). */
export function sentToday(events: SocialEvent[], kind: EventKind, now = new Date(), who?: string): SocialEvent[] {
  const today = localDate(now);
  return events.filter((e) => e.dir === "out" && e.kind === kind && localDate(new Date(e.at)) === today && (!who || key(e.with) === key(who)));
}

export const coinsSentToday = (events: SocialEvent[], now = new Date()) => sentToday(events, "gift", now).reduce((n, e) => n + (e.gift?.coins ?? 0), 0);

/** Minutes studied together with a friend (or everyone). */
export const cofocusMinutes = (events: SocialEvent[], who?: string) => events.filter((e) => e.kind === "focus" && (!who || key(e.with) === key(who))).reduce((n, e) => n + (e.minutes ?? 0), 0);

/** A guest is welcome for this long after its owner sent it. */
export const GUEST_WINDOW_MS = 2 * 3600_000;
