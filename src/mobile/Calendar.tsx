// Calendar: a week strip and the chosen day's events and classes.
import { useEffect, useMemo, useState } from "react";
import { addDays, addWeeks, isSameDay, startOfDay, startOfISOWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { api } from "../lib/api";
import type { CalEvent } from "../lib/types";
import { useTimeData } from "../lib/timeStats";
import { ym } from "../lib/dates";
import { useM } from "./context";
import { dayEntries } from "./data";
import { EntryRow } from "./rows";
import { LargeTitle, Section } from "./ui";
import { SampleBanner } from "./Today";
import { withFocusEvents } from "../lib/focusCalendar";
import { withDeadlineEvents } from "../lib/watch";

export function CalendarScreen() {
  const { t, fmt } = useI18n();
  const m = useM();
  const today = startOfDay(new Date());
  const [day, setDay] = useState(today);
  const week0 = startOfISOWeek(day);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week0, i));
  const months = useMemo(() => [ym(days[0]), ym(days[6])].filter((v, i, a) => a.indexOf(v) === i), [days[0].getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const { settings, marks } = useTimeData(t, months);
  const google = m.info.accounts.length > 0;

  // Weeks outside the preloaded window (yesterday … 2 weeks ahead) load on demand.
  const [extra, setExtra] = useState<Record<string, CalEvent[]>>({});
  const weekKey = week0.toISOString();
  useEffect(() => {
    if (!google || extra[weekKey]) return;
    const loadedTo = addDays(today, 14);
    const from = addDays(today, -1);
    if (week0 >= from && addDays(week0, 7) <= loadedTo) return;
    let alive = true;
    api
      .calendarEvents(week0.toISOString(), addDays(week0, 7).toISOString())
      .then((evs) => withFocusEvents(evs, week0, addDays(week0, 7)))
      .then((evs) => withDeadlineEvents(evs, week0, addDays(week0, 7), (k) => t(`watch.kind.${k}` as TKey), t("sub.deadlineEvent")))
      .then((evs) => alive && setExtra((x) => ({ ...x, [weekKey]: evs })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [weekKey, google]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = useMemo(() => {
    const more = extra[weekKey];
    if (!more?.length) return m.data;
    const seen = new Set(m.data.events.map((e) => `${e.account}|${e.calendarId}|${e.id}`));
    return { ...m.data, events: [...m.data.events, ...more.filter((e) => !seen.has(`${e.account}|${e.calendarId}|${e.id}`))] };
  }, [m.data, extra, weekKey]);

  const entries = useMemo(() => dayEntries(data, day), [data, day]);
  const busy = useMemo(() => new Set(days.filter((d) => dayEntries(data, d).length > 0).map((d) => d.toDateString())), [data, weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = new Date();

  return (
    <div className="m-screen">
      <LargeTitle
        title={fmt.month(day)}
        subtitle={t("m.tab.calendar")}
        right={
          <>
            {!isSameDay(day, today) && (
              <button className="m-link" onClick={() => setDay(today)}>
                {t("m.cal.today")}
              </button>
            )}
            {google && (
              <button className="m-icon-btn" onClick={() => m.openCapture("event")} aria-label={t("m.cal.add")}>
                <Plus size={22} />
              </button>
            )}
          </>
        }
      />
      {m.sample && <SampleBanner />}
      <div className="m-week">
        <button className="m-week-arrow" onClick={() => setDay(addWeeks(day, -1))} aria-label="‹">
          <ChevronLeft size={20} />
        </button>
        {days.map((d) => {
          const sel = isSameDay(d, day);
          const isToday = isSameDay(d, today);
          return (
            <button key={d.toISOString()} className={`m-week-day${sel ? " sel" : ""}${isToday ? " today" : ""}`} onClick={() => setDay(d)}>
              <span className="m-week-wd">{fmt.weekdayShort(d)}</span>
              <span className="m-week-n">{d.getDate()}</span>
              <span className={`m-week-dot${busy.has(d.toDateString()) ? " on" : ""}`} />
            </button>
          );
        })}
        <button className="m-week-arrow" onClick={() => setDay(addWeeks(day, 1))} aria-label="›">
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="m-day-head">{fmt.longDate(day)}</div>
      <Section>
        {entries.length === 0 && <div className="m-card-empty">{google || m.sample ? t("m.cal.noEvents") : t("m.cal.connect")}</div>}
        {entries.map((e) => (
          <EntryRow key={e.key} e={e} settings={settings} marks={marks} now={now} onOpen={() => e.event && m.openEvent(e.event)} />
        ))}
      </Section>
      {!google && !m.sample && (
        <div className="m-center">
          <button className="m-btn-soft" onClick={() => m.goTab("me", "google")}>
            {t("m.empty.google")}
          </button>
        </div>
      )}
    </div>
  );
}
