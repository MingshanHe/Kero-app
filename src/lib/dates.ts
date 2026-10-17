import { format, getISOWeek, getISOWeekYear, parseISO, startOfISOWeek, addDays, setISOWeek, setISOWeekYear } from "date-fns";

export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const ym = (d: Date) => format(d, "yyyy-MM");
export const fromYmd = (s: string) => parseISO(s);

export function weekKey(d: Date): string {
  return `${getISOWeekYear(d)}-W${String(getISOWeek(d)).padStart(2, "0")}`;
}

export function weekStartFromKey(key: string): Date {
  const [y, w] = key.split("-W").map(Number);
  // Jan 4th is always in ISO week 1.
  let d = new Date(y, 0, 4);
  d = setISOWeekYear(d, y);
  d = setISOWeek(d, w);
  return startOfISOWeek(d);
}

export function weekDays(d: Date): Date[] {
  const s = startOfISOWeek(d);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

export function journalRel(date: string): string {
  return `journal/${date.slice(0, 4)}/${date.slice(5, 7)}/${date}.md`;
}

export function weeklyRel(key: string): string {
  return `weekly/${key.slice(0, 4)}/${key}.md`;
}

/** Parse an event time; all-day dates are local midnight. */
export function parseEventTime(s: string): Date {
  return s.length === 10 ? parseISO(s) : new Date(s);
}

export const hm = (d: Date) => format(d, "HH:mm");

const DAY_MS = 86400e3;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** First and last calendar day an event touches (all-day ends are exclusive; a timed event that
 *  ends exactly at midnight doesn't touch the next day). */
export function eventDayRange(ev: { start: string; end: string; allDay: boolean }): { first: Date; last: Date } {
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  const first = midnight(s);
  let last: Date;
  if (ev.allDay) last = addDays(midnight(e), -1);
  else {
    last = midnight(e);
    if (last.getTime() === e.getTime() && e > s) last = addDays(last, -1);
  }
  if (last < first) last = first;
  return { first, last };
}

/** Number of calendar days an event touches (1 for a normal event). */
export function eventDayCount(ev: { start: string; end: string; allDay: boolean }): number {
  const { first, last } = eventDayRange(ev);
  return Math.round((last.getTime() - first.getTime()) / DAY_MS) + 1;
}

/** For an event spanning several days: which day `day` is ("day 2 of 3"); null for one-day events. */
export function dayOfEvent(ev: { start: string; end: string; allDay: boolean }, day: Date): { n: number; total: number } | null {
  const total = eventDayCount(ev);
  if (total < 2) return null;
  const { first } = eventDayRange(ev);
  const n = Math.round((midnight(day).getTime() - first.getTime()) / DAY_MS) + 1;
  return n >= 1 && n <= total ? { n, total } : null;
}

/** A timed event long enough to be drawn as a bar with the all-day ones (≥ 24 h, over several days). */
export function isLongTimed(ev: { start: string; end: string; allDay: boolean }): boolean {
  if (ev.allDay) return false;
  return parseEventTime(ev.end).getTime() - parseEventTime(ev.start).getTime() >= DAY_MS && eventDayCount(ev) > 1;
}
