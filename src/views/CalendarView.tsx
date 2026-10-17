import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import {
  addDays,
  addMonths,
  addWeeks,
  differenceInMinutes,
  endOfMonth,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfISOWeek,
  startOfMonth,
} from "date-fns";
import { ChevronLeft, ChevronRight, ExternalLink, MapPin, Plus, RefreshCw, Tags, X } from "lucide-react";
import { api, errorText } from "../lib/api";
import { hm, parseEventTime, ymd } from "../lib/dates";
import { useI18n } from "../i18n";
import type { AppInfo, CalEvent, CalendarInfo } from "../lib/types";
import { PaneResizer } from "../components/PaneResizer";
import { categoryOf, monthsBetween, stateOf, useTimeData, type Marks, type TimeSettings } from "../lib/timeStats";
import { catInfo, CategoryManager, EventMarkEditor } from "../components/TimeStats";
import { DateField } from "../components/DateField";

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  onOpenSettings: () => void;
}

type Mode = "month" | "week";
const HOUR_PX = 48;

export function CalendarView({ info, onInfo, onOpenSettings }: Props) {
  const { t, fmt } = useI18n();
  const [mode, setMode] = useState<Mode>("week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalEvent | null>(null);
  const [draft, setDraft] = useState<{ start: Date; allDay: boolean } | null>(null);
  const [managing, setManaging] = useState(false);

  const range = useMemo(() => {
    if (mode === "week") {
      const s = startOfISOWeek(anchor);
      return { start: s, end: addDays(s, 7) };
    }
    const s = startOfISOWeek(startOfMonth(anchor));
    const e = addDays(startOfISOWeek(endOfMonth(anchor)), 7);
    return { start: s, end: e };
  }, [mode, anchor]);

  const hasAccounts = info.accounts.length > 0;
  const time = useTimeData(t, monthsBetween(range.start, range.end));
  const tag: EvTag = useCallback(
    (ev: CalEvent) => {
      const cat = categoryOf(ev, time.settings, time.marks).id;
      return { cat: cat ? catInfo(time.settings, cat, t).color : "", state: stateOf(ev, time.settings, time.marks) };
    },
    [time.settings, time.marks, t],
  );

  const loadCalendars = useCallback(() => {
    if (!hasAccounts) return;
    api.calendarList().then(setCalendars).catch((e) => setError(errorText(e)));
  }, [hasAccounts, info.accounts.length]);
  useEffect(loadCalendars, [loadCalendars]);

  const loadEvents = useCallback(() => {
    if (!hasAccounts) return;
    setLoading(true);
    api
      .calendarEvents(range.start.toISOString(), range.end.toISOString())
      .then((ev) => {
        setEvents([...ev].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime()));
        setError(null);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [hasAccounts, range.start.getTime(), range.end.getTime(), info.hiddenCalendars.join(",")]);
  useEffect(loadEvents, [loadEvents]);

  const toggleCalendar = async (c: CalendarInfo) => {
    const key = `${c.account}|${c.id}`;
    const next = await api.setCalendarHidden(key, !c.hidden);
    setCalendars((cs) => cs.map((x) => (x === c ? { ...x, hidden: !c.hidden } : x)));
    onInfo(next);
  };

  const step = (n: number) => setAnchor((a) => (mode === "week" ? addWeeks(a, n) : addMonths(a, n)));
  const title = mode === "week" ? `${fmt.date(range.start)} – ${fmt.monthDay(addDays(range.start, 6))}` : fmt.month(anchor);

  if (!hasAccounts) {
    return (
      <div className="empty-state">
        <div className="empty-icon">📅</div>
        <h2>{t("cal.emptyTitle")}</h2>
        <p className="muted">{t("cal.emptyDesc")}</p>
        <button className="btn primary" onClick={onOpenSettings}>
          {t("cal.goSettings")}
        </button>
      </div>
    );
  }

  const writable = calendars.filter((c) => c.accessRole === "owner" || c.accessRole === "writer");

  return (
    <div className="calendar">
      <aside className="cal-side">
        <div className="side-top" data-tauri-drag-region />
        <button className="btn primary block" onClick={() => setDraft({ start: nextHalfHour(anchor), allDay: false })}>
          <Plus size={16} /> {t("cal.newEvent")}
        </button>
        <div className="cal-cats">
          <div className="cal-cats-head">
            <span>{t("time.categories")}</span>
            <button className="icon-btn" title={t("time.manage")} onClick={() => setManaging(true)}>
              <Tags size={14} />
            </button>
          </div>
          <div className="cal-cats-list">
            {time.settings.categories.map((c) => (
              <span key={c.id} className="cal-cat">
                <i className="cat-dot" style={{ background: catInfo(time.settings, c.id, t).color }} />
                {c.emoji ? `${c.emoji} ` : ""}
                {c.name}
              </span>
            ))}
          </div>
          <p className="muted small">{t("time.calHint")}</p>
        </div>
        {info.accounts.map((a) => (
          <div className="cal-account" key={a.email}>
            <div className="cal-account-name" title={a.email}>
              <i style={{ background: a.color }} />
              {a.email}
            </div>
            {calendars
              .filter((c) => c.account === a.email)
              .map((c) => (
                <label className="cal-item" key={c.id}>
                  <input type="checkbox" checked={!c.hidden} onChange={() => toggleCalendar(c)} style={{ accentColor: c.color }} />
                  <span>{c.summary}</span>
                </label>
              ))}
          </div>
        ))}
      </aside>
      <PaneResizer id="calendar-side" />

      <section className="cal-main">
        <header className="cal-toolbar" data-tauri-drag-region>
          <button className="btn subtle" onClick={() => setAnchor(startOfDay(new Date()))}>
            {t("cal.today")}
          </button>
          <button className="icon-btn" onClick={() => step(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button className="icon-btn" onClick={() => step(1)}>
            <ChevronRight size={18} />
          </button>
          <h1>{title}</h1>
          <span className="spacer" />
          {loading && <RefreshCw size={15} className="spin muted" />}
          <button className="icon-btn" title={t("common.refresh")} onClick={() => (loadCalendars(), loadEvents())}>
            <RefreshCw size={16} />
          </button>
          <div className="seg small">
            <button className={mode === "week" ? "on" : ""} onClick={() => setMode("week")}>
              {t("cal.week")}
            </button>
            <button className={mode === "month" ? "on" : ""} onClick={() => setMode("month")}>
              {t("cal.month")}
            </button>
          </div>
        </header>
        {error && <div className="banner error">{error}</div>}
        {mode === "month" ? (
          <MonthGrid
            anchor={anchor}
            start={range.start}
            end={range.end}
            events={events}
            tag={tag}
            onEvent={setDetail}
            onDay={(d) => setDraft({ start: d, allDay: true })}
          />
        ) : (
          <WeekGrid start={range.start} events={events} tag={tag} onEvent={setDetail} onSlot={(d) => setDraft({ start: d, allDay: false })} />
        )}
      </section>

      {detail && (
        <EventDetail
          ev={detail}
          calendars={calendars}
          onClose={() => setDetail(null)}
          time={{ settings: time.settings, marks: time.marks, onMark: (ev, p) => void time.setMark(ev, p), onSeries: (ev, c) => void time.setSeries(ev, c) }}
        />
      )}
      {managing && <CategoryManager settings={time.settings} calendars={calendars} onSave={(s2) => void time.saveSettings(s2)} onClose={() => setManaging(false)} />}
      {draft && (
        <EventDraft
          initial={draft}
          calendars={writable}
          onClose={() => setDraft(null)}
          onCreated={() => {
            setDraft(null);
            loadEvents();
          }}
        />
      )}
    </div>
  );
}

/** Category colour ("" = none) and done state of an event, for the grids. */
type EvTag = (ev: CalEvent) => { cat: string; state: "done" | "skipped" | "pending" | "upcoming" };

function nextHalfHour(day: Date): Date {
  const now = new Date();
  const d = isSameDay(day, now) ? now : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9);
  const m = d.getMinutes();
  const r = new Date(d);
  r.setMinutes(m < 30 ? 30 : 60, 0, 0);
  return r;
}

/** Does the event touch the given day? (all-day ends are exclusive) */
function onDay(ev: CalEvent, day: Date): boolean {
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  const ds = startOfDay(day);
  const de = addDays(ds, 1);
  if (ev.allDay) return s < de && e > ds;
  return s < de && (e > ds || (e.getTime() === s.getTime() && s >= ds));
}

// ------------------------------------------------------------------ month

function MonthGrid({
  anchor,
  start,
  end,
  events,
  tag,
  onEvent,
  onDay: onDayClick,
}: {
  anchor: Date;
  start: Date;
  end: Date;
  events: CalEvent[];
  tag: EvTag;
  onEvent: (e: CalEvent) => void;
  onDay: (d: Date) => void;
}) {
  const { t, fmt } = useI18n();
  const days: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) days.push(d);
  const today = new Date();
  return (
    <div className="month">
      <div className="month-head">
        {days.slice(0, 7).map((d) => (
          <div key={ymd(d)}>{fmt.weekdayShort(d)}</div>
        ))}
      </div>
      <div className="month-grid" style={{ gridTemplateRows: `repeat(${days.length / 7}, 1fr)` }}>
        {days.map((d) => {
          const list = events.filter((e) => onDay(e, d));
          const shown = list.slice(0, 4);
          return (
            <div
              key={ymd(d)}
              className={`month-cell ${isSameMonth(d, anchor) ? "" : "muted"} ${isSameDay(d, today) ? "today" : ""}`}
              onDoubleClick={() => onDayClick(d)}
            >
              <div className="month-date">{d.getDate()}</div>
              {shown.map((e) => {
                const tg = tag(e);
                return (
                  <button
                    key={`${e.calendarId}:${e.id}`}
                    className={`month-ev ${e.allDay ? "all-day" : ""} ev-${tg.state}`}
                    style={(e.allDay ? { background: e.color } : { "--c": e.color }) as CSSProperties}
                    onClick={() => onEvent(e)}
                    title={e.title}
                  >
                    {!e.allDay && <i />}
                    {!e.allDay && <span className="t">{hm(parseEventTime(e.start))}</span>}
                    <span className="n">
                      {tg.state === "done" ? "✓ " : tg.state === "skipped" ? "✕ " : ""}
                      {e.title}
                    </span>
                    {tg.cat && <b className="ev-cat" style={{ background: tg.cat }} />}
                  </button>
                );
              })}
              {list.length > shown.length && <div className="month-more">{t("cal.more", { n: list.length - shown.length })}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ week

interface Placed {
  ev: CalEvent;
  top: number;
  height: number;
  col: number;
  cols: number;
}

function layoutDay(events: CalEvent[], day: Date): Placed[] {
  const ds = startOfDay(day);
  const items = events
    .filter((e) => !e.allDay && onDay(e, day))
    .map((ev) => {
      const s = Math.max(0, differenceInMinutes(parseEventTime(ev.start), ds));
      const e = Math.min(24 * 60, differenceInMinutes(parseEventTime(ev.end), ds));
      return { ev, s, e: Math.max(e, s + 20) };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);

  const placed: Placed[] = [];
  let cluster: { item: (typeof items)[number]; col: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) {
      placed.push({
        ev: c.item.ev,
        top: (c.item.s / 60) * HOUR_PX,
        height: ((c.item.e - c.item.s) / 60) * HOUR_PX,
        col: c.col,
        cols,
      });
    }
    cluster = [];
  };
  for (const it of items) {
    if (it.s >= clusterEnd && cluster.length) flush();
    const used = new Set(cluster.filter((c) => c.item.e > it.s).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ item: it, col });
    clusterEnd = Math.max(clusterEnd, it.e);
  }
  if (cluster.length) flush();
  return placed;
}

function WeekGrid({
  start,
  events,
  tag,
  onEvent,
  onSlot,
}: {
  start: Date;
  events: CalEvent[];
  tag: EvTag;
  onEvent: (e: CalEvent) => void;
  onSlot: (d: Date) => void;
}) {
  const { t, fmt } = useI18n();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = HOUR_PX * 7.5;
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const clickSlot = (day: Date, e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.floor(((e.clientY - rect.top) / HOUR_PX) * 2) * 30;
    const d = startOfDay(day);
    d.setMinutes(minutes);
    onSlot(d);
  };

  return (
    <div className="week">
      <div className="week-head">
        <div className="gutter" />
        {days.map((d) => (
          <div key={ymd(d)} className={`week-head-day ${isSameDay(d, now) ? "today" : ""}`}>
            <span>{fmt.weekdayShort(d)}</span>
            <b>{d.getDate()}</b>
          </div>
        ))}
      </div>
      <div className="week-allday">
        <div className="gutter">{t("cal.allDay")}</div>
        {days.map((d) => (
          <div key={ymd(d)} className="week-allday-cell">
            {events
              .filter((e) => e.allDay && onDay(e, d))
              .map((e) => (
                <button key={`${e.calendarId}:${e.id}`} className={`allday-ev ev-${tag(e).state}`} style={{ background: e.color }} onClick={() => onEvent(e)}>
                  {tag(e).state === "done" ? "✓ " : tag(e).state === "skipped" ? "✕ " : ""}
                  {e.title}
                </button>
              ))}
          </div>
        ))}
      </div>
      <div className="week-body" ref={scroller}>
        <div className="week-hours" style={{ height: HOUR_PX * 24 }}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="hour-label" style={{ top: h * HOUR_PX }}>
              {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
            </div>
          ))}
        </div>
        {days.map((d) => (
          <div key={ymd(d)} className="week-col" style={{ height: HOUR_PX * 24 }} onDoubleClick={(e) => clickSlot(d, e)}>
            {layoutDay(events, d).map((p) => {
              const s = parseEventTime(p.ev.start);
              const en = parseEventTime(p.ev.end);
              const tg = tag(p.ev);
              return (
                <button
                  key={`${p.ev.calendarId}:${p.ev.id}`}
                  className={`week-ev ev-${tg.state}`}
                  style={
                    {
                      top: p.top,
                      height: Math.max(p.height - 2, 18),
                      left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                      width: `calc(${100 / p.cols}% - 4px)`,
                      "--c": p.ev.color,
                    } as CSSProperties
                  }
                  onClick={() => onEvent(p.ev)}
                  title={p.ev.title}
                >
                  {tg.cat && <b className="ev-cat" style={{ background: tg.cat }} />}
                  <span className="n">
                    {tg.state === "done" ? "✓ " : tg.state === "skipped" ? "✕ " : ""}
                    {p.ev.title}
                  </span>
                  {p.height > 30 && (
                    <span className="t">
                      {hm(s)} – {hm(en)}
                    </span>
                  )}
                </button>
              );
            })}
            {isSameDay(d, now) && (
              <div className="now-line" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dialogs

function EventDetail({
  ev,
  calendars,
  onClose,
  time,
}: {
  ev: CalEvent;
  calendars: CalendarInfo[];
  onClose: () => void;
  time: { settings: TimeSettings; marks: Marks; onMark: Parameters<typeof EventMarkEditor>[0]["onMark"]; onSeries: (ev: CalEvent, cat: string) => void };
}) {
  const { t, fmt } = useI18n();
  const cal = calendars.find((c) => c.account === ev.account && c.id === ev.calendarId);
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  const when = ev.allDay
    ? isSameDay(addDays(e, -1), s)
      ? `${fmt.date(s)} · ${t("cal.allDay")}`
      : `${fmt.monthDay(s)} – ${fmt.monthDay(addDays(e, -1))} · ${t("cal.allDay")}`
    : isSameDay(s, e)
      ? `${fmt.date(s)} ${fmt.weekdayShort(s)} ${hm(s)} – ${hm(e)}`
      : `${fmt.monthDay(s)} ${hm(s)} – ${fmt.monthDay(e)} ${hm(e)}`;
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(x) => x.stopPropagation()}>
        <div className="modal-title-row">
          <i className="cal-swatch" style={{ background: ev.color }} />
          <h2>{ev.title}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p>{when}</p>
        {ev.location && (
          <p className="muted">
            <MapPin size={14} /> {ev.location}
          </p>
        )}
        <p className="muted small">
          {cal?.summary ?? ev.calendarId} · {ev.account}
        </p>
        {ev.description && <div className="event-desc">{ev.description}</div>}
        <EventMarkEditor ev={ev} settings={time.settings} marks={time.marks} onMark={time.onMark} onSeries={time.onSeries} />
        <div className="modal-actions">
          {ev.htmlLink && (
            <button className="btn" onClick={() => api.openUrl(ev.htmlLink!)}>
              <ExternalLink size={15} /> {t("cal.openInGoogle")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function EventDraft({
  initial,
  calendars,
  onClose,
  onCreated,
}: {
  initial: { start: Date; allDay: boolean };
  calendars: CalendarInfo[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const defaultCal = calendars.find((c) => c.primary) ?? calendars[0];
  const [calKey, setCalKey] = useState(defaultCal ? `${defaultCal.account}|${defaultCal.id}` : "");
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(initial.allDay);
  const [date, setDate] = useState(ymd(initial.start));
  const [startT, setStartT] = useState(format(initial.start, "HH:mm"));
  const [endT, setEndT] = useState(format(new Date(initial.start.getTime() + 60 * 60_000), "HH:mm"));
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cal = calendars.find((c) => `${c.account}|${c.id}` === calKey);
    if (!cal) return setError(t("cal.pickCalendar"));
    if (!title.trim()) return setError(t("cal.needTitle"));
    let start: string;
    let end: string;
    if (allDay) {
      start = date;
      end = ymd(addDays(new Date(`${date}T00:00`), 1));
    } else {
      const s = new Date(`${date}T${startT}`);
      let en = new Date(`${date}T${endT}`);
      if (en <= s) en = addDays(en, 1);
      start = toRfc3339(s);
      end = toRfc3339(en);
    }
    setBusy(true);
    try {
      await api.calendarCreateEvent({ account: cal.account, calendarId: cal.id, title: title.trim(), start, end, allDay, location });
      onCreated();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="modal" onMouseDown={(x) => x.stopPropagation()} onSubmit={submit}>
        <h2>{t("cal.newEvent")}</h2>
        {error && <div className="banner error">{error}</div>}
        <label className="field">
          <span>{t("cal.fieldTitle")}</span>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("cal.titlePlaceholder")} />
        </label>
        <label className="field">
          <span>{t("cal.fieldCalendar")}</span>
          <select value={calKey} onChange={(e) => setCalKey(e.target.value)}>
            {calendars.map((c) => (
              <option key={`${c.account}|${c.id}`} value={`${c.account}|${c.id}`}>
                {c.summary} — {c.account}
              </option>
            ))}
          </select>
        </label>
        <div className="field-row">
          <label className="field">
            <span>{t("cal.fieldDate")}</span>
            <DateField value={date} onChange={(v) => setDate(v)} />
          </label>
          {!allDay && (
            <>
              <label className="field">
                <span>{t("cal.fieldStart")}</span>
                <input type="time" value={startT} onChange={(e) => setStartT(e.target.value)} />
              </label>
              <label className="field">
                <span>{t("cal.fieldEnd")}</span>
                <input type="time" value={endT} onChange={(e) => setEndT(e.target.value)} />
              </label>
            </>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> {t("cal.allDay")}
        </label>
        <label className="field">
          <span>{t("cal.fieldLocation")}</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("common.optional")} />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? t("cal.creating") : t("cal.create")}
          </button>
        </div>
      </form>
    </div>
  );
}

function toRfc3339(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${format(d, "yyyy-MM-dd'T'HH:mm:ss")}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
