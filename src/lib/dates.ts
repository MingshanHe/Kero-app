import { format, getISOWeek, getISOWeekYear, parseISO, startOfISOWeek, addDays, setISOWeek, setISOWeekYear } from "date-fns";

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const WEEKDAYS_SHORT = ["日", "一", "二", "三", "四", "五", "六"];

export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const ym = (d: Date) => format(d, "yyyy-MM");
export const fromYmd = (s: string) => parseISO(s);
export const weekdayCn = (d: Date) => WEEKDAYS[d.getDay()];
export const weekdayShort = (d: Date) => WEEKDAYS_SHORT[d.getDay()];
export const longDate = (d: Date) => `${format(d, "yyyy年M月d日")} ${weekdayCn(d)}`;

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
