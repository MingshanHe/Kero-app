// Where the time went: calendar events get a category (work, study, sport…) and a done mark;
// done events are added up per category for the journal, the weekly report and the monthly review.
// Settings live in calendar/categories.json, marks in calendar/marks/<yyyy-mm>.json (data folder, synced).
// Nothing is written to Google Calendar.
import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, differenceInMinutes, startOfDay } from "date-fns";
import { api } from "./api";
import { parseEventTime, ymd } from "./dates";
import type { CalEvent } from "./types";
import type { TKey } from "../i18n";

export interface TimeCategory {
  id: string;
  name: string;
  color: string;
  emoji?: string;
  /** All-day events of this category count this many hours per weekday (a conference, a trip);
   *  absent / 0 = all-day events don't count. */
  allDayHours?: number;
}

export interface TimeRule {
  /** Matched against the event title, case-insensitive. */
  match: string;
  category: string;
}

export interface TimeSettings {
  categories: TimeCategory[];
  /** "account|calendarId" → category id. */
  calendarDefaults: Record<string, string>;
  rules: TimeRule[];
  /** "account|calendarId|recurringEventId" → category id (a whole repeating series). */
  series: Record<string, string>;
  /** Past events count as done unless unticked. */
  autoDone: boolean;
}

export interface EventMark {
  cat?: string;
  /** true = done, false = didn't happen; absent = not confirmed yet. */
  done?: boolean;
  /** Actual minutes (defaults to end − start). */
  minutes?: number;
  /** Of those, minutes from focus sessions attached to this event. */
  focus?: number;
}

export type Marks = Record<string, EventMark>;

export const SETTINGS_REL = "calendar/categories.json";
export const marksRel = (month: string) => `calendar/marks/${month}.json`;

// Fixed categorical order (validated for colour-blind separation between neighbours in a stack).
export const CATEGORY_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const CATEGORY_COLORS_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
export const UNCATEGORISED_COLOR = "#a3a39b";

/** The colour to draw a category with: the palette's own dark step on dark themes. */
export function catColor(hex: string | undefined): string {
  if (!hex) return UNCATEGORISED_COLOR;
  const theme = typeof document !== "undefined" ? document.documentElement.dataset.theme : "";
  const i = CATEGORY_COLORS.indexOf(hex.toLowerCase());
  return i >= 0 && (theme === "dark" || theme === "midnight") ? CATEGORY_COLORS_DARK[i] : hex;
}
const DEFAULTS: { id: string; color: string; emoji: string }[] = [
  { id: "work", color: CATEGORY_COLORS[0], emoji: "💼" },
  { id: "study", color: CATEGORY_COLORS[1], emoji: "📚" },
  { id: "research", color: CATEGORY_COLORS[2], emoji: "🔬" },
  { id: "meeting", color: CATEGORY_COLORS[3], emoji: "👥" },
  { id: "sport", color: CATEGORY_COLORS[4], emoji: "🏃" },
  { id: "life", color: CATEGORY_COLORS[5], emoji: "🏠" },
  { id: "rest", color: CATEGORY_COLORS[6], emoji: "☕" },
];

export function defaultSettings(t: (k: TKey) => string): TimeSettings {
  return {
    categories: DEFAULTS.map((d) => ({ ...d, name: t(`time.cat.${d.id}` as TKey) })),
    calendarDefaults: {},
    rules: [],
    series: {},
    autoDone: false,
  };
}

export function parseSettings(raw: string, t: (k: TKey) => string): TimeSettings {
  const base = defaultSettings(t);
  if (!raw.trim()) return base;
  try {
    const v = JSON.parse(raw) as Partial<TimeSettings>;
    return {
      categories: Array.isArray(v.categories) ? v.categories.filter((c) => c && typeof c.id === "string" && typeof c.name === "string") : base.categories,
      calendarDefaults: v.calendarDefaults && typeof v.calendarDefaults === "object" ? v.calendarDefaults : {},
      rules: Array.isArray(v.rules) ? v.rules.filter((r) => r && typeof r.match === "string" && typeof r.category === "string") : [],
      series: v.series && typeof v.series === "object" ? v.series : {},
      autoDone: v.autoDone === true,
    };
  } catch {
    return base;
  }
}

export const eventKey = (ev: CalEvent) => `${ev.account}|${ev.calendarId}|${ev.id}`;
export const calendarKey = (ev: Pick<CalEvent, "account" | "calendarId">) => `${ev.account}|${ev.calendarId}`;
export const seriesKey = (ev: CalEvent) => (ev.recurringEventId ? `${ev.account}|${ev.calendarId}|${ev.recurringEventId}` : "");
export const monthOf = (ev: CalEvent) => ymd(parseEventTime(ev.start)).slice(0, 7);

export type CatSource = "event" | "series" | "rule" | "calendar" | "";

/** The event's category and where it came from (its own choice, its series, a keyword rule, its calendar). */
export function categoryOf(ev: CalEvent, s: TimeSettings, marks: Marks): { id: string; source: CatSource } {
  const known = (id?: string) => !!id && s.categories.some((c) => c.id === id);
  const own = marks[eventKey(ev)]?.cat;
  // "-" = deliberately left uncategorised (overrides the calendar default and the rules).
  if (own === "-") return { id: "", source: "event" };
  if (known(own)) return { id: own!, source: "event" };
  const sk = seriesKey(ev);
  if (sk && known(s.series[sk])) return { id: s.series[sk], source: "series" };
  const title = ev.title.toLowerCase();
  const rule = s.rules.find((r) => r.match.trim() && title.includes(r.match.trim().toLowerCase()) && known(r.category));
  if (rule) return { id: rule.category, source: "rule" };
  const cal = s.calendarDefaults[calendarKey(ev)];
  if (known(cal)) return { id: cal, source: "calendar" };
  return { id: "", source: "" };
}

/** The category a new event would get by itself: a keyword rule on its title, else its calendar's
 *  default ("" = none). */
export function suggestCategory(s: TimeSettings, title: string, calKey: string): string {
  const known = (id?: string) => !!id && s.categories.some((c) => c.id === id);
  const low = title.toLowerCase();
  const rule = s.rules.find((r) => r.match.trim() && low.includes(r.match.trim().toLowerCase()) && known(r.category));
  if (rule) return rule.category;
  const cal = s.calendarDefaults[calKey];
  return known(cal) ? cal : "";
}

/** Planned minutes: end − start for timed events, 0 for all-day ones. */
export function plannedMinutes(ev: CalEvent): number {
  if (ev.allDay) return 0;
  return Math.max(0, differenceInMinutes(parseEventTime(ev.end), parseEventTime(ev.start)));
}

export type EventState = "done" | "skipped" | "pending" | "upcoming";

export function stateOf(ev: CalEvent, s: TimeSettings, marks: Marks, now = new Date()): EventState {
  const m = marks[eventKey(ev)];
  if (m?.done === true) return "done";
  if (m?.done === false) return "skipped";
  const past = parseEventTime(ev.end) <= now;
  if (!past) return "upcoming";
  return s.autoDone ? "done" : "pending";
}

export function minutesOf(ev: CalEvent, marks: Marks): number {
  const m = marks[eventKey(ev)]?.minutes;
  return typeof m === "number" && m >= 0 ? m : plannedMinutes(ev);
}

export interface TimeTotals {
  /** Done minutes per category id ("" = uncategorised). */
  byCat: Map<string, number>;
  /** Done minutes per day (yyyy-mm-dd) per category. */
  byDay: Map<string, Map<string, number>>;
  done: number;
  /** Timed events that have already ended. */
  planned: number;
  doneCount: number;
  pendingCount: number;
  plannedCount: number;
  /** Done events with their minutes, longest first (for "where most of the time went"). */
  items: { ev: CalEvent; cat: string; minutes: number }[];
}

/** Add up the done events between `from` (inclusive) and `to` (exclusive), by start time. */
export function totals(events: CalEvent[], s: TimeSettings, marks: Marks, from: Date, to: Date, now = new Date()): TimeTotals {
  const out: TimeTotals = { byCat: new Map(), byDay: new Map(), done: 0, planned: 0, doneCount: 0, pendingCount: 0, plannedCount: 0, items: [] };
  const add = (cat: string, day: string, min: number) => {
    out.done += min;
    out.byCat.set(cat, (out.byCat.get(cat) ?? 0) + min);
    const dm = out.byDay.get(day) ?? new Map<string, number>();
    dm.set(cat, (dm.get(cat) ?? 0) + min);
    out.byDay.set(day, dm);
  };
  for (const ev of events) {
    const start = parseEventTime(ev.start);
    // All-day events of a category that counts them: each weekday that is over, inside the range.
    if (ev.allDay) {
      const cat = categoryOf(ev, s, marks).id;
      const hours = s.categories.find((c) => c.id === cat)?.allDayHours ?? 0;
      if (hours > 0) {
        if (marks[eventKey(ev)]?.done === false) continue;
        const end = parseEventTime(ev.end);
        let total = 0;
        for (let d = start < from ? startOfDay(from) : start; d < end && d < to; d = addDays(d, 1)) {
          if (addDays(d, 1) > now) break;
          const wd = d.getDay();
          if (wd === 0 || wd === 6) continue;
          add(cat, ymd(d), hours * 60);
          total += hours * 60;
        }
        if (total > 0) {
          out.doneCount++;
          out.items.push({ ev, cat, minutes: total });
        }
        continue;
      }
    }
    if (start < from || start >= to) continue;
    const st = stateOf(ev, s, marks, now);
    if (st === "upcoming") continue;
    if (!ev.allDay) {
      out.planned += plannedMinutes(ev);
      out.plannedCount++;
    }
    if (st === "pending") out.pendingCount++;
    if (st !== "done") continue;
    const cat = categoryOf(ev, s, marks).id;
    const min = minutesOf(ev, marks);
    out.doneCount++;
    add(cat, ymd(start), min);
    out.items.push({ ev, cat, minutes: min });
  }
  out.items.sort((a, b) => b.minutes - a.minutes);
  return out;
}

export function fmtMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** "45m", "6.5h": for narrow places (column totals). */
export function fmtShort(min: number): string {
  if (min < 60) return `${Math.round(min)}m`;
  const h = min / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
}

/** "Work 6h 30m · Sport 2h …" for the assistant and for pasting into a report. */
export function totalsText(tt: TimeTotals, s: TimeSettings, uncategorised: string): string {
  return [...tt.byCat.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, min]) => `${s.categories.find((c) => c.id === id)?.name ?? uncategorised} ${fmtMinutes(min)}`)
    .join(" · ");
}

export function totalsCsv(tt: TimeTotals, s: TimeSettings, uncategorised: string): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [["date", "start", "end", "title", "category", "minutes"].join(",")];
  for (const { ev, cat, minutes } of [...tt.items].sort((a, b) => a.ev.start.localeCompare(b.ev.start))) {
    rows.push(
      [ymd(parseEventTime(ev.start)), ev.allDay ? "" : ev.start, ev.allDay ? "" : ev.end, ev.title, s.categories.find((c) => c.id === cat)?.name ?? uncategorised, String(minutes)]
        .map(esc)
        .join(","),
    );
  }
  return `﻿${rows.join("\n")}\n`;
}

/** Months (yyyy-mm) a date range touches. */
export function monthsBetween(from: Date, to: Date): string[] {
  const out: string[] = [];
  for (let d = startOfDay(from); d < to; d = addDays(d, 1)) {
    const m = ymd(d).slice(0, 7);
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

// ---------------------------------------------------------------- hook

/** Settings and marks for some months, kept in sync with the data folder. */
export function useTimeData(t: (k: TKey) => string, months: string[]) {
  const [settings, setSettings] = useState<TimeSettings>(() => defaultSettings(t));
  const [marks, setMarks] = useState<Marks>({});
  const [loaded, setLoaded] = useState(false);
  const monthsKey = months.join(",");
  const marksRef = useRef<Record<string, Marks>>({});
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const load = useCallback(async () => {
    const [raw, ...monthRaw] = await Promise.all([api.dataRead(SETTINGS_REL).catch(() => ""), ...months.map((m) => api.dataRead(marksRel(m)).catch(() => ""))]);
    setSettings(parseSettings(raw, t));
    const per: Record<string, Marks> = {};
    months.forEach((m, i) => {
      try {
        per[m] = monthRaw[i].trim() ? (JSON.parse(monthRaw[i]) as Marks) : {};
      } catch {
        per[m] = {};
      }
    });
    marksRef.current = per;
    setMarks(Object.assign({}, ...Object.values(per)));
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthsKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    let timer: number | undefined;
    api
      .onVaultChanged((paths) => {
        if (!paths.some((p) => p.startsWith("calendar/"))) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void load(), 400);
      })
      .then((u) => (alive ? (un = u) : u()));
    // Other views of this window (calendar ↔ journal) changed something.
    const onLocal = () => void load();
    window.addEventListener("kero:time-changed", onLocal);
    return () => {
      alive = false;
      un?.();
      window.removeEventListener("kero:time-changed", onLocal);
    };
  }, [load]);

  const saveSettings = useCallback(async (next: TimeSettings) => {
    setSettings(next);
    await api.dataWrite(SETTINGS_REL, JSON.stringify(next, null, 2));
    window.dispatchEvent(new Event("kero:time-changed"));
  }, []);

  /** Change one event's mark (null clears it). */
  const setMark = useCallback(async (ev: CalEvent, patch: Partial<EventMark> | null) => {
    const m = monthOf(ev);
    const key = eventKey(ev);
    const month = { ...(marksRef.current[m] ?? (await api.dataRead(marksRel(m)).then((r) => (r.trim() ? (JSON.parse(r) as Marks) : {})).catch(() => ({})))) };
    if (patch === null) delete month[key];
    else {
      const next: EventMark = { ...month[key], ...patch };
      (Object.keys(next) as (keyof EventMark)[]).forEach((k) => next[k] === undefined && delete next[k]);
      if (Object.keys(next).length) month[key] = next;
      else delete month[key];
    }
    marksRef.current = { ...marksRef.current, [m]: month };
    setMarks(Object.assign({}, ...Object.values(marksRef.current)));
    await api.dataWrite(marksRel(m), JSON.stringify(month, null, 1));
    window.dispatchEvent(new Event("kero:time-changed"));
  }, []);

  /** A whole repeating series into a category ("" clears it). */
  const setSeries = useCallback(
    async (ev: CalEvent, cat: string) => {
      const sk = seriesKey(ev);
      if (!sk) return;
      const series = { ...settingsRef.current.series };
      if (cat) series[sk] = cat;
      else delete series[sk];
      await saveSettings({ ...settingsRef.current, series });
    },
    [saveSettings],
  );

  /** A series by its key ("account|calendarId|seriesId") into a category ("" clears it) — for a
   *  repeating event just created (its instances carry that id as recurringEventId). */
  const setSeriesKey = useCallback(
    async (key: string, cat: string) => {
      const series = { ...settingsRef.current.series };
      if (cat) series[key] = cat;
      else delete series[key];
      await saveSettings({ ...settingsRef.current, series });
    },
    [saveSettings],
  );

  return { settings, marks, loaded, saveSettings, setMark, setSeries, setSeriesKey, reload: load };
}

/** Events of a range from every connected calendar ([] without accounts). */
export async function eventsBetween(from: Date, to: Date): Promise<CalEvent[]> {
  let events: CalEvent[] = [];
  try {
    events = await api.calendarEvents(from.toISOString(), to.toISOString());
  } catch {
    /* no accounts / offline */
  }
  // Focus blocks not in Google yet count too.
  const { withFocusEvents } = await import("./focusCalendar");
  return withFocusEvents(events, from, to);
}
