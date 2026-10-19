// An event's details (category, done / didn't happen, actual time, alerts),
// and the fields for a new event.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Bell, CalendarDays, ExternalLink, MapPin, Minus, Plus, Video } from "lucide-react";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import type { CalendarInfo, CalEvent, NewEvent } from "../lib/types";
import { calendarKey, catColor, categoryOf, minutesOf, plannedMinutes, stateOf, useTimeData, fmtMinutes, monthOf } from "../lib/timeStats";
import { parseEventTime, ymd } from "../lib/dates";
import { format } from "date-fns";
import { firstOccurrence, noRepeat, toRRule, type Repeat } from "../lib/rrule";
import { useM } from "./context";
import { leadText } from "./reminders";
import { Section, Segmented, Sheet, Toggle } from "./ui";

/** "account|calendarId" of a calendar (same key as calendarKey of its events). */
const calKey = (c: CalendarInfo) => `${c.account}|${c.id}`;

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function EventSheet({ event, onClose }: { event: CalEvent; onClose: () => void }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const months = useMemo(() => [monthOf(event)], [event]);
  const { settings, marks, setMark, setSeries } = useTimeData(t, months);
  const start = parseEventTime(event.start);
  const end = parseEventTime(event.end);
  const now = new Date();
  const started = start.getTime() <= now.getTime();
  const cat = categoryOf(event, settings, marks);
  const state = stateOf(event, settings, marks, now);
  const minutes = minutesOf(event, marks);
  const cal = m.data.calendars.find((c) => calKey(c) === calendarKey(event));
  const when = event.allDay ? `${fmt.longDate(start)} · ${t("m.allDay")}` : `${fmt.longDate(start)} · ${hm(start)}–${hm(end)}`;
  const desc = (event.description ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();

  const pickCat = async (id: string) => {
    await setMark(event, { cat: id || undefined });
  };
  const setState = async (s: "done" | "skipped" | "pending") => {
    await setMark(event, { done: s === "done" ? true : s === "skipped" ? false : undefined });
  };
  const bump = async (delta: number) => {
    await setMark(event, { minutes: Math.max(0, minutes + delta) });
  };

  return (
    <Sheet title={t("m.ev.title")} onClose={onClose} tall>
      <div className="m-ev-head">
        <span className="m-ev-bar" style={{ background: event.color }} />
        <div>
          <h2>{event.title}</h2>
          <div className="m-ev-when">{when}</div>
          {cal && (
            <div className="m-ev-cal">
              <CalendarDays size={13} /> {cal.summary}
            </div>
          )}
        </div>
      </div>

      {(event.location || event.meetLink || event.htmlLink) && (
        <Section>
          {event.location && (
            <div className="m-row">
              <span className="m-row-icon">
                <MapPin size={18} />
              </span>
              <span className="m-row-main">
                <span className="m-row-title">{event.location}</span>
              </span>
            </div>
          )}
          {event.meetLink && (
            <button className="m-row tap tint" onClick={() => void api.openUrl(event.meetLink!)}>
              <span className="m-row-icon">
                <Video size={18} />
              </span>
              <span className="m-row-main">
                <span className="m-row-title">{t("m.ev.openMeet")}</span>
              </span>
            </button>
          )}
          {event.htmlLink && (
            <button className="m-row tap tint" onClick={() => void api.openUrl(event.htmlLink!)}>
              <span className="m-row-icon">
                <ExternalLink size={18} />
              </span>
              <span className="m-row-main">
                <span className="m-row-title">{t("m.ev.openGoogle")}</span>
              </span>
            </button>
          )}
        </Section>
      )}

      <Section title={t("m.ev.category")}>
        <div className="m-cats">
          {settings.categories.map((c) => (
            <button key={c.id} className={`m-cat${cat.id === c.id ? " on" : ""}`} style={{ "--c": catColor(c.color) } as CSSProperties} onClick={() => void pickCat(cat.id === c.id ? "" : c.id)}>
              {c.emoji ? `${c.emoji} ` : ""}
              {c.name}
            </button>
          ))}
        </div>
        {event.recurringEventId && cat.id && (
          <button className="m-row tap tint" onClick={() => void setSeries(event, cat.id)}>
            <span className="m-row-main">
              <span className="m-row-title">{t("m.ev.allInSeries")}</span>
            </span>
          </button>
        )}
      </Section>

      {started && !event.allDay && (
        <Section title={t("m.ev.state")}>
          <div className="m-pad">
            <Segmented<"done" | "skipped" | "pending">
              value={state === "upcoming" ? "pending" : state}
              onChange={(v) => void setState(v)}
              options={[
                { id: "done", label: t("m.ev.done") },
                { id: "skipped", label: t("m.ev.skipped") },
                { id: "pending", label: t("m.ev.pending") },
              ]}
            />
          </div>
          {state === "done" && (
            <div className="m-row">
              <span className="m-row-main">
                <span className="m-row-title">{t("m.ev.minutes")}</span>
                <span className="m-row-sub">{t("m.ev.planned", { t: fmtMinutes(plannedMinutes(event)) })}</span>
              </span>
              <span className="m-stepper">
                <button onClick={() => void bump(-15)} aria-label="-15">
                  <Minus size={16} />
                </button>
                <b>{fmtMinutes(minutes)}</b>
                <button onClick={() => void bump(15)} aria-label="+15">
                  <Plus size={16} />
                </button>
              </span>
            </div>
          )}
        </Section>
      )}

      <Section title={t("m.ev.reminders")}>
        <div className="m-row">
          <span className="m-row-icon">
            <Bell size={18} />
          </span>
          <span className="m-row-main">
            <span className="m-row-title">
              {(event.reminders ?? []).length
                ? (event.reminders ?? []).map((n) => (n === 0 ? t("m.ev.atStart") : t("m.ev.before", { lead: leadText(t, n) }))).join(" · ")
                : t("m.ev.noReminder")}
            </span>
            <span className="m-row-sub">{m.prefs.reminders.events ? t("m.ev.reminderHint") : t("m.ev.reminderOff")}</span>
          </span>
        </div>
      </Section>

      {desc && (
        <Section title={t("m.ev.notes")}>
          <div className="m-pad m-ev-desc">{desc}</div>
        </Section>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- new event

export function useNewEvent(title: string) {
  const m = useM();
  const writable = useMemo(() => m.data.calendars.filter((c) => c.accessRole === "owner" || c.accessRole === "writer"), [m.data.calendars]);
  const [cal, setCal] = useState<string>("");
  useEffect(() => {
    if (!cal && writable.length) setCal(calKey(writable.find((c) => c.primary) ?? writable[0]));
  }, [writable, cal]);
  const nextHour = () => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    return d;
  };
  const [date, setDateRaw] = useState(() => ymd(nextHour()));
  // Last day (several days: a conference, a trip); moves along with the start date.
  const [endDate, setEndDate] = useState(() => ymd(nextHour()));
  const [allDay, setAllDay] = useState(false);
  const [start, setStart] = useState(() => hm(nextHour()));
  const [end, setEnd] = useState(() => hm(new Date(nextHour().getTime() + 3600_000)));
  const setDate = (v: string) => {
    if (!v) return;
    const shift = Math.round((new Date(`${v}T00:00`).getTime() - new Date(`${date}T00:00`).getTime()) / 86400e3);
    const e = new Date(`${endDate}T00:00`);
    e.setDate(e.getDate() + shift);
    setDateRaw(v);
    setEndDate(ymd(e));
  };
  // Repeat: none / daily / weekly / monthly (that day, or the last day) / yearly, until a date.
  const [freq, setFreq] = useState<"" | "DAILY" | "WEEKLY" | "MONTHLY" | "MONTHLY_LAST" | "YEARLY">("");
  const [until, setUntil] = useState("");
  const repeat = (startDay: Date): Repeat | null => {
    if (!freq) return null;
    const r = noRepeat(startDay);
    r.freq = freq === "MONTHLY_LAST" ? "MONTHLY" : freq;
    if (freq === "MONTHLY_LAST") r.monthly = "last";
    if (until) {
      r.end = "until";
      r.until = until;
    }
    return r;
  };
  const calendar: CalendarInfo | undefined = writable.find((c) => calKey(c) === cal);
  const ready =
    !!calendar && !!date && !!endDate && endDate >= date && (allDay || (!!start && !!end && new Date(`${endDate}T${end}`) > new Date(`${date}T${start}`)));
  const days = Math.round((new Date(`${endDate}T00:00`).getTime() - new Date(`${date}T00:00`).getTime()) / 86400e3) + 1;
  const input = (text: string): NewEvent => {
    const c = calendar!;
    const r = repeat(new Date(`${date}T00:00`));
    if (r) {
      // Starts on the first day that fits the rule, in wall time with the zone named.
      const first = firstOccurrence(r, new Date(`${date}T00:00`));
      const span = Math.round((new Date(`${endDate}T00:00`).getTime() - new Date(`${date}T00:00`).getTime()) / 86400e3);
      const last = new Date(first);
      last.setDate(last.getDate() + span);
      const rule = [toRRule(r, first, allDay)!];
      if (allDay) {
        last.setDate(last.getDate() + 1);
        return { account: c.account, calendarId: c.id, title: text || title, start: ymd(first), end: ymd(last), allDay: true, recurrence: rule };
      }
      return {
        account: c.account,
        calendarId: c.id,
        title: text || title,
        start: `${ymd(first)}T${start}:00`,
        end: `${ymd(last)}T${end}:00`,
        allDay: false,
        recurrence: rule,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    }
    if (allDay) {
      // Google's end date is the day after the last day.
      const next = new Date(`${endDate}T00:00`);
      next.setDate(next.getDate() + 1);
      return { account: c.account, calendarId: c.id, title: text || title, start: date, end: ymd(next), allDay: true };
    }
    return {
      account: c.account,
      calendarId: c.id,
      title: text || title,
      start: new Date(`${date}T${start}`).toISOString(),
      end: new Date(`${endDate}T${end}`).toISOString(),
      allDay: false,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  };
  return { writable, cal, setCal, date, setDate, endDate, setEndDate, days, allDay, setAllDay, start, setStart, end, setEnd, ready, input, freq, setFreq, until, setUntil };
}

export function NewEventFields({ ev }: { ev: ReturnType<typeof useNewEvent> }) {
  const { t, locale } = useI18n();
  const weekdayName = (d: string) => (d ? format(new Date(`${d}T00:00`), "EEE", { locale }) : "");
  return (
    <div className="m-card">
      <div className="m-field">
        <span>{t("m.allDay")}</span>
        <Toggle checked={ev.allDay} onChange={ev.setAllDay} />
      </div>
      <label className="m-field">
        <span>{t("m.new.startDate")}</span>
        <input type="date" value={ev.date} onChange={(e) => ev.setDate(e.target.value)} />
      </label>
      {!ev.allDay && (
        <label className="m-field">
          <span>{t("m.new.start")}</span>
          <input type="time" value={ev.start} onChange={(e) => ev.setStart(e.target.value)} />
        </label>
      )}
      <label className="m-field">
        <span>
          {t("m.new.endDate")}
          {ev.days > 1 && <em className="m-field-note"> · {t("cal.nDays", { n: ev.days })}</em>}
        </span>
        <input type="date" value={ev.endDate} min={ev.date} onChange={(e) => e.target.value && ev.setEndDate(e.target.value)} />
      </label>
      {!ev.allDay && (
        <label className="m-field">
          <span>{t("m.new.end")}</span>
          <input type="time" value={ev.end} onChange={(e) => ev.setEnd(e.target.value)} />
        </label>
      )}
      <label className="m-field">
        <span>{t("rep.label")}</span>
        <select value={ev.freq} onChange={(e) => ev.setFreq(e.target.value as typeof ev.freq)}>
          <option value="">{t("rep.none")}</option>
          <option value="DAILY">{t("rep.d.daily")}</option>
          <option value="WEEKLY">{t("rep.d.weekly", { days: weekdayName(ev.date) })}</option>
          <option value="MONTHLY">{t("rep.d.monthly", { what: t("rep.d.monthDay", { n: Number(ev.date.slice(8, 10)) }) })}</option>
          <option value="MONTHLY_LAST">{t("rep.d.monthly", { what: t("rep.d.lastDay") })}</option>
          <option value="YEARLY">{t("rep.freq.YEARLY")}</option>
        </select>
      </label>
      {ev.freq && (
        <label className="m-field">
          <span>{t("rep.end.until")}</span>
          <input type="date" value={ev.until} min={ev.date} onChange={(e) => ev.setUntil(e.target.value)} />
        </label>
      )}
      <label className="m-field">
        <span>{t("m.new.calendar")}</span>
        <select value={ev.cal} onChange={(e) => ev.setCal(e.target.value)}>
          {ev.writable.map((c) => (
            <option key={calKey(c)} value={calKey(c)}>
              {c.summary}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
