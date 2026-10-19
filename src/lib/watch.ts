// Journals and conferences you're aiming at: their deadlines (conference dates from ccf-deadlines,
// journals' special issues added by hand), metrics from OpenAlex, and those deadlines as a layer in
// Kero's calendar (desktop and iPhone), optionally written to a "Kero 投稿" Google calendar.
// Stored in submissions/watch.json (synced; the iPhone reads the deadlines from it).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { parseEventTime, ymd } from "./dates";
import { SUBMISSIONS_DIR, toSubmission } from "./records";
import type { CalEvent } from "./types";

export type DeadlineKind = "abstract" | "paper" | "rebuttal" | "notification" | "camera" | "special" | "other";
export const DEADLINE_KINDS: DeadlineKind[] = ["abstract", "paper", "rebuttal", "notification", "camera", "special", "other"];

export interface WatchDeadline {
  id: string;
  kind: DeadlineKind;
  /** Your own label ("Special issue on tactile sensing"); empty = the kind's name. */
  label: string;
  /** The moment, as an ISO instant (UTC). */
  at: string;
  /** The time zone the venue gives ("AoE", "UTC-8"), for showing the original. */
  tz: string;
  /** The deadline as the venue writes it ("2026-09-15 23:59"). */
  original: string;
  source: "ccf" | "manual";
  link?: string;
}

export interface WatchItem {
  id: string;
  kind: "journal" | "conference";
  name: string;
  /** Short name / abbreviation ("ICRA", "T-RO"). */
  short: string;
  homepage: string;
  issn?: string;
  openalexId?: string;
  citedness?: number;
  hIndex?: number;
  /** ccf-deadlines: rankings and the key used to refresh the dates. */
  rank?: { ccf?: string; core?: string; thcpl?: string };
  ccfKey?: string;
  /** The edition the dates belong to. */
  year?: number;
  place?: string;
  /** "May 24-28, 2027" as the venue writes it. */
  confDates?: string;
  deadlines: WatchDeadline[];
  notes: string;
  addedAt: string;
  updatedAt: string;
  /** The dates changed at the last refresh (shown until you look). */
  changedAt?: string;
  /** Google events written for the deadlines (deadline id → "account|calendarId|eventId"). */
  gcal?: Record<string, string>;
}

export interface WatchStore {
  version: 1;
  items: WatchItem[];
  /** When the conference dates were last refreshed. */
  refreshedAt?: string;
}

export const WATCH_FILE = "submissions/watch.json";
export const newWatchId = (p = "w") => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function loadWatch(): Promise<WatchStore> {
  try {
    const raw = await api.dataRead(WATCH_FILE);
    const v = raw.trim() ? (JSON.parse(raw) as Partial<WatchStore>) : {};
    return { version: 1, items: Array.isArray(v.items) ? v.items.filter((x) => x && typeof x.id === "string").map(normItem) : [], refreshedAt: v.refreshedAt };
  } catch {
    return { version: 1, items: [] };
  }
}

function normItem(i: WatchItem): WatchItem {
  return { ...i, short: i.short ?? "", homepage: i.homepage ?? "", notes: i.notes ?? "", deadlines: Array.isArray(i.deadlines) ? i.deadlines.filter((d) => d && d.at) : [] };
}

export async function saveWatch(store: WatchStore) {
  await api.dataWrite(WATCH_FILE, JSON.stringify(store, null, 1));
}

export function useWatch() {
  const [store, setStore] = useState<WatchStore>({ version: 1, items: [] });
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(() => void loadWatch().then((s) => (setStore(s), setLoaded(true))), []);
  useEffect(() => {
    reload();
    let un: (() => void) | undefined;
    let alive = true;
    void api.onVaultChanged((paths) => paths.includes(WATCH_FILE) && reload()).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [reload]);
  const save = useCallback(async (next: WatchStore) => {
    setStore(next);
    await saveWatch(next);
  }, []);
  return { store, loaded, save, reload };
}

// ---------------------------------------------------------------- time zones

/** "AoE" → -720, "UTC-8" → -480, "UTC+5:30" → 330 (minutes east of UTC); null when unknown. */
export function tzOffset(tz: string): number | null {
  const s = tz.trim().toUpperCase();
  if (s === "AOE") return -12 * 60;
  if (s === "UTC" || s === "GMT" || s === "Z") return 0;
  const m = /^(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?:[:.](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const mins = Number(m[2]) * 60 + (m[3] ? (m[3].length === 1 ? Number(m[3]) * 6 : Number(m[3])) : 0);
  return m[1] === "-" ? -mins : mins;
}

/** "2026-09-15 23:59:59" in "AoE" → the ISO instant (null when it can't be read, e.g. "TBD"). */
export function toInstant(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(local.trim());
  if (!m) return null;
  const off = tz.trim() ? tzOffset(tz) : null;
  const [y, mo, d, h = "23", mi = "59", se = "59"] = m.slice(1);
  if (off === null) {
    // Local time on this computer.
    const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se));
    return isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  const utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se)) - off * 60_000;
  return new Date(utc).toISOString();
}

/** The next deadline still to come (or null). */
export function nextDeadline(item: WatchItem, now = Date.now()): WatchDeadline | null {
  return [...item.deadlines].filter((d) => new Date(d.at).getTime() >= now).sort((a, b) => a.at.localeCompare(b.at))[0] ?? null;
}

// ---------------------------------------------------------------- ccf-deadlines

export interface CcfConf {
  key: string;
  title: string;
  description: string;
  sub: string;
  rank: { ccf?: string; core?: string; thcpl?: string };
  year: number;
  link: string;
  place: string;
  date: string;
  tz: string;
  timeline: { kind: DeadlineKind; original: string; at: string; comment: string }[];
}

const CACHE = "ccf-deadlines.json";
type RawConf = {
  title?: string;
  description?: string;
  sub?: string;
  dblp?: string;
  rank?: { ccf?: string; core?: string; thcpl?: string };
  confs?: { year?: number; link?: string; timezone?: string; date?: string; place?: string; timeline?: Record<string, string>[] }[];
};

/** The newest edition of each conference with its dates turned into instants. */
export function parseCcf(raw: unknown): CcfConf[] {
  const list = Array.isArray(raw) ? (raw as RawConf[]) : [];
  const out: CcfConf[] = [];
  for (const c of list) {
    if (!c?.title || !Array.isArray(c.confs) || !c.confs.length) continue;
    const conf = [...c.confs].sort((a, b) => (b.year ?? 0) - (a.year ?? 0))[0];
    const tz = String(conf.timezone ?? "");
    const timeline: CcfConf["timeline"] = [];
    for (const t of conf.timeline ?? []) {
      const add = (kind: DeadlineKind, v?: string) => {
        if (!v) return;
        const at = toInstant(String(v), tz);
        if (at) timeline.push({ kind, original: String(v), at, comment: String(t.comment ?? "") });
      };
      add("abstract", t.abstract_deadline);
      add("paper", t.deadline);
      add("rebuttal", t.rebuttal_deadline);
      add("notification", t.decision_deadline ?? t.notification_deadline);
    }
    out.push({
      key: String(c.dblp || c.title).toLowerCase(),
      title: String(c.title),
      description: String(c.description ?? ""),
      sub: String(c.sub ?? ""),
      rank: c.rank ?? {},
      year: Number(conf.year) || 0,
      link: String(conf.link ?? ""),
      place: String(conf.place ?? ""),
      date: String(conf.date ?? ""),
      tz,
      timeline,
    });
  }
  return out;
}

/** The conference list (cached on this computer; refreshed when older than a week or on request). */
export async function loadCcf(force = false): Promise<{ list: CcfConf[]; fetchedAt: string | null; error?: string }> {
  let cached: { at: string; data: unknown } | null = null;
  try {
    const raw = await api.cacheRead(CACHE);
    cached = raw ? (JSON.parse(raw) as { at: string; data: unknown }) : null;
  } catch {
    cached = null;
  }
  const fresh = cached && Date.now() - new Date(cached.at).getTime() < 7 * 86400e3;
  if (cached && fresh && !force) return { list: parseCcf(cached.data), fetchedAt: cached.at };
  try {
    const data = JSON.parse(await api.confDeadlinesFetch()) as unknown;
    const at = new Date().toISOString();
    await api.cacheWrite(CACHE, JSON.stringify({ at, data })).catch(() => {});
    return { list: parseCcf(data), fetchedAt: at };
  } catch (e) {
    return { list: cached ? parseCcf(cached.data) : [], fetchedAt: cached?.at ?? null, error: String(e) };
  }
}

export function searchCcf(list: CcfConf[], q: string, n = 8): CcfConf[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const score = (c: CcfConf) => {
    const t = c.title.toLowerCase();
    if (t === s || c.key === s) return 3;
    if (t.startsWith(s)) return 2;
    if (t.includes(s) || c.description.toLowerCase().includes(s)) return 1;
    return 0;
  };
  return list
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.title.localeCompare(b.c.title))
    .slice(0, n)
    .map((x) => x.c);
}

/** A followed conference made from (or refreshed with) its ccf-deadlines entry. Hand-added
 *  deadlines stay; the ones from ccf-deadlines are replaced. Returns whether the dates changed. */
export function applyCcf(item: WatchItem | null, c: CcfConf): { item: WatchItem; changed: boolean } {
  const now = new Date().toISOString();
  const fromCcf: WatchDeadline[] = c.timeline.map((t, i) => ({
    id: `ccf-${c.year}-${t.kind}-${i}`,
    kind: t.kind,
    label: t.comment,
    at: t.at,
    tz: c.tz,
    original: t.original,
    source: "ccf",
  }));
  const base: WatchItem = item ?? {
    id: newWatchId(),
    kind: "conference",
    name: c.description || c.title,
    short: c.title,
    homepage: c.link,
    deadlines: [],
    notes: "",
    addedAt: now,
    updatedAt: now,
  };
  const old = base.deadlines.filter((d) => d.source === "ccf");
  const changed = !!item && JSON.stringify(old.map((d) => [d.kind, d.at])) !== JSON.stringify(fromCcf.map((d) => [d.kind, d.at]));
  return {
    item: {
      ...base,
      rank: c.rank,
      ccfKey: c.key,
      year: c.year,
      place: c.place,
      confDates: c.date,
      homepage: base.homepage || c.link,
      deadlines: [...base.deadlines.filter((d) => d.source !== "ccf"), ...fromCcf],
      updatedAt: changed || !item ? now : base.updatedAt,
      changedAt: changed ? now : base.changedAt,
    },
    changed,
  };
}

// ---------------------------------------------------------------- calendar layer

export const DEADLINE_COLOR = "#d6458f";

let layerOn = (() => {
  try {
    return localStorage.getItem("kero.cal.deadlines") !== "off";
  } catch {
    return true;
  }
})();
export const deadlineLayerOn = () => layerOn;
export function setDeadlineLayer(on: boolean) {
  layerOn = on;
  try {
    localStorage.setItem("kero.cal.deadlines", on ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
}

const kindLabel: Record<DeadlineKind, string> = { abstract: "摘要截止", paper: "投稿截止", rebuttal: "反驳截止", notification: "录用通知", camera: "终稿截止", special: "特刊截止", other: "截止" };

/** Deadlines of the watch list and of your submissions as all-day events on their local day. */
export async function deadlineEventsBetween(from: Date, to: Date, label?: (k: DeadlineKind) => string, subLabel = "投稿截止"): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  const [store, subs] = await Promise.all([loadWatch(), api.recordsList(SUBMISSIONS_DIR).then((r) => r.map(toSubmission)).catch(() => [])]);
  const add = (id: string, title: string, day: string, description: string) => {
    const d = new Date(`${day}T00:00`);
    if (d < addDay(from, -1) || d >= to) return;
    out.push({ id, account: "kero", calendarId: "deadlines", title, start: day, end: ymd(addDay(d, 1)), allDay: true, color: DEADLINE_COLOR, description });
  };
  for (const it of store.items) {
    for (const dl of it.deadlines) {
      if (it.gcal?.[dl.id]) continue; // already in Google Calendar
      const local = new Date(dl.at);
      const name = `${it.short || it.name}${it.year ? ` ${it.year}` : ""}`;
      add(`wd-${it.id}-${dl.id}`, `⏰ ${name} ${dl.label || (label ? label(dl.kind) : kindLabel[dl.kind])}`, ymd(local), `${dl.tz ? `${dl.original} (${dl.tz}) = ` : ""}${local.toLocaleString()}`);
    }
  }
  for (const s of subs) {
    if (!s.deadline || ["accepted", "rejected", "withdrawn"].includes(s.status)) continue;
    add(`sd-${s.id}`, `⏰ ${subLabel}：${s.title}${s.venue ? `（${s.venue}）` : ""}`, s.deadline, "");
  }
  return out;
}

const addDay = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Google / focus events plus the deadline layer (when shown). */
export async function withDeadlineEvents(events: CalEvent[], from: Date, to: Date, label?: (k: DeadlineKind) => string, subLabel?: string): Promise<CalEvent[]> {
  if (!layerOn) return events;
  try {
    const extra = await deadlineEventsBetween(from, to, label, subLabel);
    return extra.length ? [...events, ...extra].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime()) : events;
  } catch {
    return events;
  }
}

// ---------------------------------------------------------------- Google Calendar (optional)

const GSYNC_KEY = "kero.watch.gsync";
export interface GSync {
  account: string;
  calendarId: string;
}
export function gsyncTarget(): GSync | null {
  try {
    const v = JSON.parse(localStorage.getItem(GSYNC_KEY) || "null") as GSync | null;
    return v?.account && v.calendarId ? v : null;
  } catch {
    return null;
  }
}
export function setGsyncTarget(v: GSync | null) {
  try {
    if (v) localStorage.setItem(GSYNC_KEY, JSON.stringify(v));
    else localStorage.removeItem(GSYNC_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Make the Google calendar match the watch list: one all-day event per upcoming deadline (made,
 *  moved when the date changes, deleted when the deadline or the venue goes). Only the computer
 *  that turned this on writes. Returns the store with the event ids. */
export async function syncToGoogle(store: WatchStore, label: (k: DeadlineKind) => string): Promise<WatchStore> {
  const target = gsyncTarget();
  if (!target) return store;
  const now = Date.now();
  const items: WatchItem[] = [];
  for (const it of store.items) {
    const gcal: Record<string, string> = { ...(it.gcal ?? {}) };
    const want = new Map(it.deadlines.filter((d) => new Date(d.at).getTime() >= now - 86400e3).map((d) => [d.id, d]));
    // Remove events whose deadline is gone, or moved to another day.
    for (const [dlId, ref] of Object.entries(gcal)) {
      const [account, calendarId, eventId, day] = ref.split("|");
      const dl = want.get(dlId);
      if (dl && day === ymd(new Date(dl.at))) continue;
      await api.calendarDeleteEvent(account, calendarId, eventId).catch(() => {});
      delete gcal[dlId];
    }
    for (const dl of want.values()) {
      if (gcal[dl.id]) continue;
      const day = ymd(new Date(dl.at));
      const next = new Date(`${day}T00:00`);
      next.setDate(next.getDate() + 1);
      try {
        const ev = await api.calendarCreateEvent({
          account: target.account,
          calendarId: target.calendarId,
          title: `⏰ ${it.short || it.name}${it.year ? ` ${it.year}` : ""} ${dl.label || label(dl.kind)}`,
          start: day,
          end: ymd(next),
          allDay: true,
          description: `${dl.tz ? `${dl.original} (${dl.tz}) = ` : ""}${new Date(dl.at).toLocaleString()}\nKero`,
        });
        gcal[dl.id] = `${target.account}|${target.calendarId}|${ev.id}|${day}`;
      } catch {
        /* offline: next time */
      }
    }
    items.push({ ...it, gcal });
  }
  return { ...store, items };
}

/** Remove a venue's Google events (when it's unfollowed). */
export async function dropFromGoogle(item: WatchItem) {
  for (const ref of Object.values(item.gcal ?? {})) {
    const [account, calendarId, eventId] = ref.split("|");
    await api.calendarDeleteEvent(account, calendarId, eventId).catch(() => {});
  }
}
