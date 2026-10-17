// Focus sessions in the calendar.
//
// When a focus session ends it becomes a finished event in its category:
// - attached to an event that was going on (that event is marked done, focus minutes added), or
// - merged into the previous block (same task and category, right after a break), or
// - a new event in Google Calendar ("Kero 专注" calendar by default, or one the user picked).
// Until it's in Google (offline, no account, or "Kero only") it shows as an event of Kero's own:
// built from the focus log (focus/YYYY/MM.jsonl), category / minutes in the usual marks files under
// the key "kero|focus|<session id>". focus/events.json links sessions to the Google events written
// for them ({ off: true } = taken out of the calendar). Only the computer that recorded a session
// writes it to Google (its queue is in this computer's local storage), so two computers never both
// create it.
import { api } from "./api";
import { parseEventTime, ymd } from "./dates";
import { sessionsBetween } from "./focus";
import { eventKey, marksRel, type EventMark, type Marks } from "./timeStats";
import type { CalEvent, CalendarInfo, FocusSession } from "./types";

export const FOCUS_CAL_NAMES = ["Kero 专注", "Kero Focus", "Kero 集中", "Kero 집중"];
const LINKS_REL = "focus/events.json";
const PENDING_KEY = "kero.focus.pending";
const LAST_KEY = "kero.focus.last";
const CAL_KEY = "kero.focus.calendar";

type Link = { account: string; calendarId: string; eventId: string; off?: undefined } | { off: true };

/** Settings the focus timer passes in (kept with the timer's own settings). */
export interface FocusCalConfig {
  toCalendar: boolean;
  /** "kero" = Kero's own Google calendar, "local" = only in Kero, else "account|calendarId". */
  calTarget: string;
  merge: boolean;
  breakMin: number;
}

/** Words the timer passes in (this module has no translations). */
let names = { cal: "Kero 专注", focus: "Focus" };
export function setFocusNames(n: { cal: string; focus: string }) {
  names = n;
}

export const focusKey = (id: string) => `kero|focus|${id}`;
const monthOfIso = (iso: string) => ymd(new Date(iso)).slice(0, 7);
const jsonGet = <T,>(key: string, d: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const jsonSet = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
};

async function readLinks(): Promise<Record<string, Link>> {
  try {
    const raw = await api.dataRead(LINKS_REL);
    return raw.trim() ? (JSON.parse(raw) as Record<string, Link>) : {};
  } catch {
    return {};
  }
}
async function setLink(id: string, link: Link | null) {
  const all = await readLinks();
  if (link) all[id] = link;
  else delete all[id];
  await api.dataWrite(LINKS_REL, JSON.stringify(all, null, 1));
}

async function readMonthMarks(month: string): Promise<Marks> {
  try {
    const raw = await api.dataRead(marksRel(month));
    return raw.trim() ? (JSON.parse(raw) as Marks) : {};
  } catch {
    return {};
  }
}
/** Change (or clear, with null) one event's mark in its month's file. Returns what was there. */
export async function updateMark(key: string, month: string, patch: Partial<EventMark> | null): Promise<EventMark | undefined> {
  const marks = await readMonthMarks(month);
  const before = marks[key];
  if (patch === null) delete marks[key];
  else {
    const next: EventMark = { ...marks[key], ...patch };
    (Object.keys(next) as (keyof EventMark)[]).forEach((k) => next[k] === undefined && delete next[k]);
    marks[key] = next;
  }
  await api.dataWrite(marksRel(month), JSON.stringify(marks, null, 1));
  window.dispatchEvent(new Event("kero:time-changed"));
  return before;
}
async function restoreMark(key: string, month: string, before: EventMark | undefined) {
  const marks = await readMonthMarks(month);
  if (before) marks[key] = before;
  else delete marks[key];
  await api.dataWrite(marksRel(month), JSON.stringify(marks, null, 1));
  window.dispatchEvent(new Event("kero:time-changed"));
}

interface Last {
  rootId: string;
  rootStart: string;
  end: string;
  label: string;
  category: string;
  total: number;
}

/** Before the session is logged: does it continue the previous block? Sets `mergedInto`. */
export function planFocus(entry: FocusSession, cfg: FocusCalConfig): FocusSession {
  if (!cfg.toCalendar || entry.attachedTo || !entry.id) return entry;
  const last = jsonGet<Last | null>(LAST_KEY, null);
  const gap = last ? new Date(entry.start).getTime() - new Date(last.end).getTime() : Infinity;
  if (cfg.merge && last && last.label === entry.label && last.category === (entry.category ?? "") && gap >= -60_000 && gap <= (cfg.breakMin + 5) * 60_000) {
    return { ...entry, mergedInto: last.rootId };
  }
  return entry;
}

export interface FocusOutcome {
  kind: "attach" | "merge" | "new";
  /** Event the session counts in: its mark key and month (for "change category"). */
  key: string;
  month: string;
  title: string;
  start: string;
  end: string;
  category: string;
  /** Written to Google (false: only in Kero for now). */
  google: boolean;
  undo: () => Promise<void>;
}

async function resolveCalendar(target: string): Promise<{ account: string; id: string } | null> {
  if (target === "local") return null;
  let cals: CalendarInfo[];
  try {
    cals = await api.calendarList();
  } catch {
    return null;
  }
  if (!cals.length) return null;
  if (target !== "kero") {
    const [account, ...rest] = target.split("|");
    const id = rest.join("|");
    return cals.some((c) => c.account === account && c.id === id) ? { account, id } : null;
  }
  const saved = jsonGet<{ account: string; id: string } | null>(CAL_KEY, null);
  if (saved && cals.some((c) => c.account === saved.account && c.id === saved.id)) return saved;
  const found = cals.find((c) => FOCUS_CAL_NAMES.includes(c.summary) && (c.accessRole === "owner" || c.accessRole === "writer"));
  if (found) {
    jsonSet(CAL_KEY, { account: found.account, id: found.id });
    return { account: found.account, id: found.id };
  }
  const account = (cals.find((c) => c.primary) ?? cals[0]).account;
  const id = await api.calendarCreateCalendar(account, names.cal, Intl.DateTimeFormat().resolvedOptions().timeZone);
  jsonSet(CAL_KEY, { account, id });
  return { account, id };
}

function rfc3339(iso: string): string {
  const d = new Date(iso);
  const off = -d.getTimezoneOffset();
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(d.getTime() + off * 60_000).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? "+" : "-"}${pad(off / 60)}:${pad(off % 60)}`;
}

const titleOf = (s: { label: string }) => `🍅 ${s.label || names.focus}`;
const describe = (minutes: number) => `Kero · ${names.focus} ${minutes} min`;

/** Write the sessions this computer still owes to Google. */
export async function flushFocus(target: string): Promise<void> {
  const pending = jsonGet<FocusSession[]>(PENDING_KEY, []);
  if (!pending.length || target === "local") return;
  const cal = await resolveCalendar(target).catch(() => null);
  if (!cal) return;
  const links = await readLinks();
  const left: FocusSession[] = [];
  for (const s of pending) {
    if (!s.id || links[s.id]) continue;
    try {
      // The block may have grown since (merged sessions): end and minutes from the log.
      const all = await sessionsBetween(ymd(new Date(s.start)), ymd(new Date()));
      const parts = all.filter((x) => (x.id === s.id || x.mergedInto === s.id) && !(x.id && links[x.id]?.off));
      const end = parts.reduce((m, x) => (x.end && x.end > m ? x.end : m), s.end ?? s.start);
      const minutes = parts.reduce((n, x) => n + x.minutes, 0) || s.minutes;
      const ev = await api.calendarCreateEvent({ account: cal.account, calendarId: cal.id, title: titleOf(s), start: rfc3339(s.start), end: rfc3339(end), allDay: false, description: describe(minutes) });
      await setLink(s.id, { account: cal.account, calendarId: cal.id, eventId: ev.id });
      links[s.id] = { account: cal.account, calendarId: cal.id, eventId: ev.id };
      // Move the category / done mark from Kero's own key to the Google event's.
      const month = monthOfIso(s.start);
      const marks = await readMonthMarks(month);
      const m = marks[focusKey(s.id)];
      delete marks[focusKey(s.id)];
      marks[eventKey(ev)] = { ...(m ?? {}), done: true, minutes };
      await api.dataWrite(marksRel(month), JSON.stringify(marks, null, 1));
      window.dispatchEvent(new Event("kero:time-changed"));
    } catch {
      left.push(s);
    }
  }
  jsonSet(PENDING_KEY, left);
}

/** After the session is logged: put it in the calendar. */
export async function applyFocus(entry: FocusSession, cfg: FocusCalConfig, attachMonth: string): Promise<FocusOutcome | null> {
  if (!cfg.toCalendar || !entry.id) return null;
  const end = entry.end ?? new Date(new Date(entry.start).getTime() + entry.minutes * 60_000).toISOString();
  const cat = entry.category ?? "";

  if (entry.attachedTo) {
    const key = entry.attachedTo;
    const marks = await readMonthMarks(attachMonth);
    const prev = marks[key];
    const focus = (prev?.focus ?? 0) + entry.minutes;
    const before = await updateMark(key, attachMonth, { done: true, cat: cat || prev?.cat, minutes: focus, focus });
    return { kind: "attach", key, month: attachMonth, title: "", start: entry.start, end, category: cat || prev?.cat || "", google: true, undo: () => restoreMark(key, attachMonth, before) };
  }

  const last = jsonGet<Last | null>(LAST_KEY, null);
  if (entry.mergedInto && last && last.rootId === entry.mergedInto) {
    const total = last.total + entry.minutes;
    const links = await readLinks();
    const link = links[last.rootId];
    const month = monthOfIso(last.rootStart);
    const prevLast = last;
    jsonSet(LAST_KEY, { ...last, end, total });
    if (link && !link.off) {
      try {
        await api.calendarPatchEvent({ account: link.account, calendarId: link.calendarId, eventId: link.eventId, end: rfc3339(end), description: describe(total) });
      } catch {
        /* offline: the block keeps its old end in Google */
      }
      const key = `${link.account}|${link.calendarId}|${link.eventId}`;
      const before = await updateMark(key, month, { done: true, minutes: total });
      return {
        kind: "merge",
        key,
        month,
        title: titleOf(entry),
        start: last.rootStart,
        end,
        category: cat,
        google: true,
        undo: async () => {
          jsonSet(LAST_KEY, prevLast);
          await setLink(entry.id!, { off: true });
          await api.calendarPatchEvent({ account: link.account, calendarId: link.calendarId, eventId: link.eventId, end: rfc3339(prevLast.end), description: describe(prevLast.total) }).catch(() => {});
          await restoreMark(key, month, before);
        },
      };
    }
    const key = focusKey(last.rootId);
    const before = await updateMark(key, month, { done: true, minutes: total, cat: cat || undefined });
    return {
      kind: "merge",
      key,
      month,
      title: titleOf(entry),
      start: last.rootStart,
      end,
      category: cat,
      google: false,
      undo: async () => {
        jsonSet(LAST_KEY, prevLast);
        await setLink(entry.id!, { off: true });
        await restoreMark(key, month, before);
      },
    };
  }

  // A new block: Kero's own event right away, Google when it can be written.
  const month = monthOfIso(entry.start);
  await updateMark(focusKey(entry.id), month, { done: true, minutes: entry.minutes, cat: cat || undefined });
  jsonSet(LAST_KEY, { rootId: entry.id, rootStart: entry.start, end, label: entry.label, category: cat, total: entry.minutes } satisfies Last);
  if (cfg.calTarget !== "local") {
    jsonSet(PENDING_KEY, [...jsonGet<FocusSession[]>(PENDING_KEY, []), { ...entry, end }]);
    await flushFocus(cfg.calTarget);
  }
  const link = (await readLinks())[entry.id];
  const google = !!link && !link.off;
  const key = google ? `${link.account}|${link.calendarId}|${link.eventId}` : focusKey(entry.id);
  return {
    kind: "new",
    key,
    month,
    title: titleOf(entry),
    start: entry.start,
    end,
    category: cat,
    google,
    undo: async () => {
      jsonSet(PENDING_KEY, jsonGet<FocusSession[]>(PENDING_KEY, []).filter((s) => s.id !== entry.id));
      if (jsonGet<Last | null>(LAST_KEY, null)?.rootId === entry.id) jsonSet(LAST_KEY, null);
      if (google) await api.calendarDeleteEvent(link.account, link.calendarId, link.eventId).catch(() => {});
      await setLink(entry.id!, { off: true });
      await updateMark(key, month, null);
    },
  };
}

/** Focus blocks not (yet) in Google, as events of Kero's own, for the calendar and the statistics. */
export async function focusEventsBetween(from: Date, to: Date): Promise<CalEvent[]> {
  const start = new Date(from.getTime() - 86400e3);
  const sessions = await sessionsBetween(ymd(start), ymd(to));
  if (!sessions.length) return [];
  const links = await readLinks();
  const out: CalEvent[] = [];
  for (const s of sessions) {
    if (!s.id || s.mergedInto || s.attachedTo || s.cal === "off" || links[s.id]) continue;
    const parts = sessions.filter((x) => x.id === s.id || (x.mergedInto === s.id && !(x.id && links[x.id]?.off)));
    const end = parts.reduce((m, x) => (x.end && x.end > m ? x.end : m), s.end ?? new Date(new Date(s.start).getTime() + s.minutes * 60_000).toISOString());
    if (new Date(end) <= from || new Date(s.start) >= to) continue;
    const minutes = parts.reduce((n, x) => n + x.minutes, 0);
    out.push({ id: s.id, account: "kero", calendarId: "focus", title: titleOf(s), start: s.start, end, allDay: false, color: "#e87ba4", description: describe(minutes) });
  }
  return out;
}

/** Google events plus Kero's own focus blocks for a range. */
export async function withFocusEvents(events: CalEvent[], from: Date, to: Date): Promise<CalEvent[]> {
  try {
    const extra = await focusEventsBetween(from, to);
    return extra.length ? [...events, ...extra].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime()) : events;
  } catch {
    return events;
  }
}
