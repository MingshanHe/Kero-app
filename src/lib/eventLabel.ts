// How an event's time reads in a day's list: "09:00 – 10:30", "All day", and for an event over
// several days which day this is ("From 13:00 · day 1 of 3", "All day · day 2 of 3").
import { dayOfEvent, hm, parseEventTime } from "./dates";
import type { TFn } from "../i18n";

export function eventWhen(ev: { start: string; end: string; allDay: boolean }, day: Date, t: TFn): string {
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  const of = dayOfEvent(ev, day);
  if (!of) return ev.allDay ? t("cal.allDay") : `${hm(s)} – ${hm(e)}`;
  const part = ev.allDay
    ? t("cal.allDay")
    : of.n === 1
      ? t("cal.fromTime", { time: hm(s) })
      : of.n === of.total
        ? t("cal.untilTime", { time: hm(e) })
        : t("cal.allDay");
  return `${part} · ${t("cal.dayOf", { n: of.n, total: of.total })}`;
}
