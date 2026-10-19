// Repeating events: what the "Repeat" controls hold, the RRULE line Google gets, a sentence that
// says it in words, and the next few dates (for the preview, and for the sample data, which has to
// expand repeating events itself).
import { addDays, addMonths, addYears, getDaysInMonth } from "date-fns";

export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type MonthlyMode = "date" | "nth" | "last";
export type RepeatEnd = "never" | "until" | "count";

export interface Repeat {
  /** "" = doesn't repeat. */
  freq: Freq | "";
  /** Every N days / weeks / months / years. */
  interval: number;
  /** Weekly: weekdays, 0 = Sunday … 6 = Saturday. */
  byDay: number[];
  /** Monthly: the start's day of the month, its "3rd Wednesday", or the last day. */
  monthly: MonthlyMode;
  end: RepeatEnd;
  /** YYYY-MM-DD, last day an occurrence may fall on. */
  until: string;
  count: number;
}

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromYmd = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export function noRepeat(start: Date): Repeat {
  return { freq: "", interval: 1, byDay: [start.getDay()], monthly: "date", end: "never", until: "", count: 10 };
}

/** Which "nth weekday" of its month a date is: 1–4, or -1 when it's the last one (also the 5th). */
export function nthOfMonth(d: Date): number {
  const n = Math.ceil(d.getDate() / 7);
  return d.getDate() + 7 > getDaysInMonth(d) ? -1 : n;
}

/** Does this date fall on the rule (ignoring interval and end)? */
function matches(r: Repeat, d: Date, start: Date): boolean {
  switch (r.freq) {
    case "DAILY":
      return true;
    case "WEEKLY":
      return (r.byDay.length ? r.byDay : [start.getDay()]).includes(d.getDay());
    case "MONTHLY":
      if (r.monthly === "last") return d.getDate() === getDaysInMonth(d);
      if (r.monthly === "nth") {
        const n = nthOfMonth(start);
        if (d.getDay() !== start.getDay()) return false;
        return n === -1 ? d.getDate() + 7 > getDaysInMonth(d) : Math.ceil(d.getDate() / 7) === n;
      }
      return d.getDate() === Math.min(start.getDate(), getDaysInMonth(d));
    case "YEARLY":
      return d.getMonth() === start.getMonth() && d.getDate() === start.getDate();
    default:
      return false;
  }
}

/** The first date on or after `start` that fits the rule ("every month's last day" from the 20th → the 31st). */
export function firstOccurrence(r: Repeat, start: Date): Date {
  if (!r.freq) return start;
  let d = new Date(start);
  for (let i = 0; i < 400; i++) {
    if (matches(r, d, start)) return d;
    d = addDays(d, 1);
  }
  return start;
}

/** Up to `limit` occurrence dates (local midnight), starting with the first occurrence. */
export function occurrences(r: Repeat, start: Date, limit = 5, until?: Date): Date[] {
  if (!r.freq) return [start];
  const first = firstOccurrence(r, start);
  const out: Date[] = [];
  const stopAt = r.end === "until" && r.until ? fromYmd(r.until) : null;
  const max = r.end === "count" ? Math.min(limit, Math.max(1, r.count)) : limit;
  const step = Math.max(1, Math.floor(r.interval) || 1);
  const push = (d: Date) => {
    if (stopAt && d > stopAt) return false;
    if (until && d > until) return false;
    out.push(d);
    return out.length < max;
  };
  const base = new Date(first.getFullYear(), first.getMonth(), first.getDate());
  if (r.freq === "DAILY") {
    for (let d = base; ; d = addDays(d, step)) if (!push(d)) break;
  } else if (r.freq === "WEEKLY") {
    const days = [...(r.byDay.length ? r.byDay : [start.getDay()])].sort();
    // Weeks counted from the week (Sunday) of the first occurrence.
    const week0 = addDays(base, -base.getDay());
    outer: for (let w = 0; w < 5000; w += step) {
      for (const wd of days) {
        const d = addDays(week0, w * 7 + wd);
        if (d < base) continue;
        if (!push(d)) break outer;
      }
    }
  } else if (r.freq === "MONTHLY") {
    for (let m = 0; m < 2400; m += step) {
      const month = addMonths(new Date(base.getFullYear(), base.getMonth(), 1), m);
      let d: Date | null = null;
      if (r.monthly === "last") d = new Date(month.getFullYear(), month.getMonth(), getDaysInMonth(month));
      else if (r.monthly === "nth") {
        const n = nthOfMonth(start);
        const firstWd = addDays(month, (start.getDay() - month.getDay() + 7) % 7);
        if (n === -1) {
          let last = addDays(firstWd, 28);
          while (last.getMonth() !== month.getMonth()) last = addDays(last, -7);
          d = last;
        } else {
          const c = addDays(firstWd, (n - 1) * 7);
          d = c.getMonth() === month.getMonth() ? c : null;
        }
      } else {
        // Google skips months without that day (the 31st in a 30-day month).
        const day = start.getDate();
        d = day <= getDaysInMonth(month) ? new Date(month.getFullYear(), month.getMonth(), day) : null;
      }
      if (!d || d < base) continue;
      if (!push(d)) break;
    }
  } else if (r.freq === "YEARLY") {
    for (let y = 0; y < 300; y += step) {
      const d = addYears(base, y);
      if (d.getDate() !== base.getDate()) continue; // Feb 29
      if (!push(d)) break;
    }
  }
  return out;
}

/** The RRULE line for Google (null when it doesn't repeat). */
export function toRRule(r: Repeat, start: Date, allDay: boolean): string | null {
  if (!r.freq) return null;
  const parts = [`FREQ=${r.freq}`];
  if (r.interval > 1) parts.push(`INTERVAL=${Math.floor(r.interval)}`);
  if (r.freq === "WEEKLY") parts.push(`BYDAY=${[...(r.byDay.length ? r.byDay : [start.getDay()])].sort().map((d) => DAY_CODES[d]).join(",")}`);
  if (r.freq === "MONTHLY") {
    if (r.monthly === "last") parts.push("BYMONTHDAY=-1");
    else if (r.monthly === "nth") parts.push(`BYDAY=${nthOfMonth(start)}${DAY_CODES[start.getDay()]}`);
    else parts.push(`BYMONTHDAY=${start.getDate()}`);
  }
  if (r.end === "count" && r.count > 0) parts.push(`COUNT=${Math.floor(r.count)}`);
  if (r.end === "until" && /^\d{4}-\d{2}-\d{2}$/.test(r.until)) {
    if (allDay) parts.push(`UNTIL=${r.until.replace(/-/g, "")}`);
    else {
      // The end of that day here, in UTC.
      const u = fromYmd(r.until);
      u.setHours(23, 59, 59, 0);
      parts.push(`UNTIL=${u.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`);
    }
  }
  return `RRULE:${parts.join(";")}`;
}

/** Parse an RRULE line back (the parts Kero writes). */
export function parseRRule(line: string, start: Date): Repeat | null {
  const m = /^RRULE:(.*)$/i.exec(line.trim());
  if (!m) return null;
  const kv = Object.fromEntries(m[1].split(";").map((p) => p.split("=") as [string, string]));
  const freq = kv.FREQ as Freq;
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return null;
  const r = noRepeat(start);
  r.freq = freq;
  r.interval = Number(kv.INTERVAL) || 1;
  if (kv.BYDAY && freq === "WEEKLY") r.byDay = kv.BYDAY.split(",").map((c) => DAY_CODES.indexOf(c.slice(-2))).filter((i) => i >= 0);
  if (freq === "MONTHLY") r.monthly = kv.BYMONTHDAY === "-1" ? "last" : kv.BYDAY ? "nth" : "date";
  if (kv.COUNT) {
    r.end = "count";
    r.count = Number(kv.COUNT) || 1;
  } else if (kv.UNTIL) {
    r.end = "until";
    const u = kv.UNTIL;
    if (u.length === 8) r.until = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
    else r.until = ymdOf(new Date(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}T${u.slice(9, 11)}:${u.slice(11, 13)}:${u.slice(13, 15)}Z`));
  }
  return r;
}

type T = (key: string, vars?: Record<string, string | number>) => string;

/** "Every 2 weeks on Mon, Wed, until 2027/3/31" — in the UI language. */
export function describeRepeat(r: Repeat, start: Date, t: T, weekday: (d: number) => string, date: (d: Date) => string): string {
  if (!r.freq) return t("rep.none");
  const n = Math.max(1, Math.floor(r.interval) || 1);
  let s = "";
  if (r.freq === "DAILY") s = n === 1 ? t("rep.d.daily") : t("rep.d.everyNDays", { n });
  else if (r.freq === "WEEKLY") {
    const days = [...(r.byDay.length ? r.byDay : [start.getDay()])].sort().map(weekday).join(t("rep.listSep"));
    s = n === 1 ? t("rep.d.weekly", { days }) : t("rep.d.everyNWeeks", { n, days });
  } else if (r.freq === "MONTHLY") {
    const what =
      r.monthly === "last"
        ? t("rep.d.lastDay")
        : r.monthly === "nth"
          ? nthOfMonth(start) === -1
            ? t("rep.d.lastWeekday", { day: weekday(start.getDay()) })
            : t("rep.d.nthWeekday", { n: nthOfMonth(start), day: weekday(start.getDay()) })
          : t("rep.d.monthDay", { n: start.getDate() });
    s = n === 1 ? t("rep.d.monthly", { what }) : t("rep.d.everyNMonths", { n, what });
  } else {
    s = n === 1 ? t("rep.d.yearly", { date: date(start) }) : t("rep.d.everyNYears", { n, date: date(start) });
  }
  if (r.end === "until" && r.until) s += t("rep.d.until", { date: date(fromYmd(r.until)) });
  else if (r.end === "count") s += t("rep.d.count", { n: Math.max(1, r.count) });
  return s;
}
