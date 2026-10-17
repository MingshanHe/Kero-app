import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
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
import { eventDayCount, eventDayRange, fromYmd, hm, isLongTimed, parseEventTime, ymd } from "../lib/dates";
import { useI18n } from "../i18n";
import type { AppInfo, CalEvent, CalendarInfo } from "../lib/types";
import { PaneResizer } from "../components/PaneResizer";
import { categoryOf, monthsBetween, stateOf, useTimeData, type Marks, type TimeSettings } from "../lib/timeStats";
import { catInfo, CategoryManager, EventMarkEditor } from "../components/TimeStats";
import { DateField } from "../components/DateField";
import { withFocusEvents } from "../lib/focusCalendar";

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
  const [draft, setDraft] = useState<DraftInit | null>(null);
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
      .then((ev) => withFocusEvents(ev, range.start, range.end))
      .then((ev) => {
        setEvents([...ev].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime()));
        setError(null);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [hasAccounts, range.start.getTime(), range.end.getTime(), info.hiddenCalendars.join(",")]);
  useEffect(loadEvents, [loadEvents]);
  // A focus session just went into the calendar.
  useEffect(() => {
    const on = () => window.setTimeout(loadEvents, 400);
    window.addEventListener("kero-focus-logged", on);
    return () => window.removeEventListener("kero-focus-logged", on);
  }, [loadEvents]);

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
            onRange={(a, b) => setDraft({ start: a, end: b, allDay: true })}
          />
        ) : (
          <WeekGrid
            start={range.start}
            events={events}
            tag={tag}
            onEvent={setDetail}
            onSlot={(d) => setDraft({ start: d, allDay: false })}
            onRange={(a, b) => setDraft({ start: a, end: b, allDay: true })}
          />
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

/** What the new-event dialog opens with: a time (or day), and for a dragged range its last day. */
type DraftInit = { start: Date; end?: Date; allDay: boolean };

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

// ------------------------------------------------------------------ lanes (events over several days)

interface Bar {
  ev: CalEvent;
  /** Columns c0 … c1 − 1 of the row of days. */
  c0: number;
  c1: number;
  lane: number;
  /** Starts before / goes on after the shown days. */
  contL: boolean;
  contR: boolean;
}

/** Lay events out over a row of days: each takes its columns in the lowest free lane.
 *  Events over several days come first (longest first), then all-day ones, then by start time. */
function laneLayout(events: CalEvent[], days: Date[]): Bar[] {
  const first = startOfDay(days[0]);
  const n = days.length;
  const items = events
    .map((ev) => {
      const r = eventDayRange(ev);
      const c0 = differenceInCalendarDays(r.first, first);
      const c1 = differenceInCalendarDays(r.last, first) + 1;
      return { ev, c0: Math.max(0, c0), c1: Math.min(n, c1), contL: c0 < 0, contR: c1 > n, span: c1 - c0 };
    })
    .filter((x) => x.c1 > x.c0)
    .sort(
      (a, b) =>
        Number(b.span > 1) - Number(a.span > 1) ||
        a.c0 - b.c0 ||
        b.span - a.span ||
        Number(b.ev.allDay) - Number(a.ev.allDay) ||
        parseEventTime(a.ev.start).getTime() - parseEventTime(b.ev.start).getTime(),
    );
  const used: boolean[][] = [];
  return items.map(({ ev, c0, c1, contL, contR }) => {
    let lane = 0;
    for (;;) {
      const row = (used[lane] ??= []);
      let free = true;
      for (let c = c0; c < c1; c++) if (row[c]) free = false;
      if (free) {
        for (let c = c0; c < c1; c++) row[c] = true;
        break;
      }
      lane++;
    }
    return { ev, c0, c1, lane, contL, contR };
  });
}

/** Press on a day and drag over others: pick a range of days (for a new event over several days). */
function useDaySelect(onRange: (a: Date, b: Date) => void) {
  const [sel, setSel] = useState<{ a: string; b: string } | null>(null);
  const selRef = useRef(sel);
  selRef.current = sel;
  const dayAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest("[data-day]") as HTMLElement | null)?.dataset.day ?? null;
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    if (el.closest("button, a, input")) return;
    const day = el.closest<HTMLElement>("[data-day]")?.dataset.day;
    if (!day) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSel({ a: day, b: day });
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const cur = selRef.current;
    if (!cur) return;
    const day = dayAt(e.clientX, e.clientY);
    if (day && day !== cur.b) setSel({ ...cur, b: day });
  };
  const onPointerUp = () => {
    const cur = selRef.current;
    setSel(null);
    if (!cur || cur.a === cur.b) return;
    const [a, b] = cur.a < cur.b ? [cur.a, cur.b] : [cur.b, cur.a];
    onRange(fromYmd(a), fromYmd(b));
  };
  const inSel = (d: Date) => {
    if (!sel || sel.a === sel.b) return false;
    const k = ymd(d);
    return sel.a < sel.b ? k >= sel.a && k <= sel.b : k >= sel.b && k <= sel.a;
  };
  return { handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => setSel(null) }, inSel };
}

/** The label on a bar: done / skipped mark, start time where a timed event begins, title. */
function barLabel(b: Bar, state: string): string {
  const mark = state === "done" ? "✓ " : state === "skipped" ? "✕ " : "";
  const time = !b.ev.allDay && !b.contL ? `${hm(parseEventTime(b.ev.start))} ` : "";
  return `${mark}${time}${b.ev.title}`;
}

// ------------------------------------------------------------------ month

const MONTH_LANES = 4;

function MonthGrid({
  anchor,
  start,
  end,
  events,
  tag,
  onEvent,
  onDay: onDayClick,
  onRange,
}: {
  anchor: Date;
  start: Date;
  end: Date;
  events: CalEvent[];
  tag: EvTag;
  onEvent: (e: CalEvent) => void;
  onDay: (d: Date) => void;
  onRange: (a: Date, b: Date) => void;
}) {
  const { t, fmt } = useI18n();
  const days: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) days.push(d);
  const weeks: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const today = new Date();
  const { handlers, inSel } = useDaySelect(onRange);
  return (
    <div className="month">
      <div className="month-head">
        {days.slice(0, 7).map((d) => (
          <div key={ymd(d)}>{fmt.weekdayShort(d)}</div>
        ))}
      </div>
      <div className="month-weeks" style={{ gridTemplateRows: `repeat(${weeks.length}, 1fr)` }} {...handlers}>
        {weeks.map((wk) => {
          const ws = wk[0];
          const we = addDays(wk[6], 1);
          const bars = laneLayout(
            events.filter((e) => {
              const r = eventDayRange(e);
              return r.first < we && addDays(r.last, 1) > ws;
            }),
            wk,
          );
          const hidden = Array<number>(7).fill(0);
          for (const b of bars) if (b.lane >= MONTH_LANES) for (let c = b.c0; c < b.c1; c++) hidden[c]++;
          return (
            <div key={ymd(ws)} className="month-week">
              <div className="month-week-cells">
                {wk.map((d) => (
                  <div
                    key={ymd(d)}
                    data-day={ymd(d)}
                    className={`month-cell ${isSameMonth(d, anchor) ? "" : "muted"} ${isSameDay(d, today) ? "today" : ""} ${inSel(d) ? "selecting" : ""}`}
                    onDoubleClick={(e) => !(e.target as HTMLElement).closest("button") && onDayClick(d)}
                  >
                    <div className="month-date">{d.getDate()}</div>
                  </div>
                ))}
              </div>
              <div className="month-lanes">
                {bars
                  .filter((b) => b.lane < MONTH_LANES)
                  .map((b) => {
                    const tg = tag(b.ev);
                    const bar = b.c1 - b.c0 > 1 || b.contL || b.contR || b.ev.allDay;
                    return (
                      <button
                        key={`${b.ev.calendarId}:${b.ev.id}`}
                        className={`month-ev ${bar ? "all-day bar" : ""} ${b.contL ? "cont-l" : ""} ${b.contR ? "cont-r" : ""} ev-${tg.state}`}
                        style={{ gridColumn: `${b.c0 + 1} / ${b.c1 + 1}`, gridRow: b.lane + 1, ...(bar ? { background: b.ev.color } : { "--c": b.ev.color }) } as CSSProperties}
                        onClick={() => onEvent(b.ev)}
                        title={b.ev.title}
                      >
                        {bar ? (
                          <span className="n">{barLabel(b, tg.state)}</span>
                        ) : (
                          <>
                            <i />
                            <span className="t">{hm(parseEventTime(b.ev.start))}</span>
                            <span className="n">
                              {tg.state === "done" ? "✓ " : tg.state === "skipped" ? "✕ " : ""}
                              {b.ev.title}
                            </span>
                          </>
                        )}
                        {tg.cat && <b className="ev-cat" style={{ background: tg.cat }} />}
                      </button>
                    );
                  })}
                {hidden.map((h, c) =>
                  h > 0 ? (
                    <div key={`more-${c}`} className="month-more" style={{ gridColumn: c + 1, gridRow: MONTH_LANES + 1 }}>
                      {t("cal.more", { n: h })}
                    </div>
                  ) : null,
                )}
              </div>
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
    .filter((e) => !e.allDay && !isLongTimed(e) && onDay(e, day))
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
  onRange,
}: {
  start: Date;
  events: CalEvent[];
  tag: EvTag;
  onEvent: (e: CalEvent) => void;
  onSlot: (d: Date) => void;
  onRange: (a: Date, b: Date) => void;
}) {
  const { t, fmt } = useI18n();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const { handlers, inSel } = useDaySelect(onRange);
  // All-day events and timed ones of a day or more: bars across the days they cover.
  const bars = laneLayout(
    events.filter((e) => (e.allDay || isLongTimed(e)) && days.some((d) => onDay(e, d))),
    days,
  );
  const lanes = Math.max(1, ...bars.map((b) => b.lane + 1));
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
        <div className="week-allday-area" style={{ gridTemplateRows: `repeat(${lanes}, 22px)` }} title={t("cal.dragDays")} {...handlers}>
          {days.map((d, i) => (
            <div
              key={ymd(d)}
              data-day={ymd(d)}
              className={`week-allday-cell ${inSel(d) ? "selecting" : ""}`}
              style={{ gridColumn: i + 1, gridRow: `1 / ${lanes + 1}` }}
              onDoubleClick={() => onRange(d, d)}
            />
          ))}
          {bars.map((b) => {
            const tg = tag(b.ev);
            return (
              <button
                key={`${b.ev.calendarId}:${b.ev.id}`}
                className={`allday-ev ev-${tg.state} ${b.contL ? "cont-l" : ""} ${b.contR ? "cont-r" : ""}`}
                style={{ background: b.ev.color, gridColumn: `${b.c0 + 1} / ${b.c1 + 1}`, gridRow: b.lane + 1 }}
                onClick={() => onEvent(b.ev)}
                title={b.ev.title}
              >
                {barLabel(b, tg.state)}
              </button>
            );
          })}
        </div>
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
  const nDays = eventDayCount(ev);
  const span = nDays > 1 ? ` · ${t("cal.nDays", { n: nDays })}` : "";
  const when = ev.allDay
    ? isSameDay(addDays(e, -1), s)
      ? `${fmt.date(s)} · ${t("cal.allDay")}`
      : `${fmt.monthDay(s)} – ${fmt.monthDay(addDays(e, -1))} · ${t("cal.allDay")}${span}`
    : isSameDay(s, e)
      ? `${fmt.date(s)} ${fmt.weekdayShort(s)} ${hm(s)} – ${hm(e)}`
      : `${fmt.monthDay(s)} ${hm(s)} – ${fmt.monthDay(e)} ${hm(e)}${span}`;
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
        <p className="muted small">{ev.account === "kero" ? t("focus.cal.localName") : `${cal?.summary ?? ev.calendarId} · ${ev.account}`}</p>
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
  initial: DraftInit;
  calendars: CalendarInfo[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const defaultCal = calendars.find((c) => c.primary) ?? calendars[0];
  const [calKey, setCalKey] = useState(defaultCal ? `${defaultCal.account}|${defaultCal.id}` : "");
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(initial.allDay);
  const [startDate, setStartDate] = useState(ymd(initial.start));
  const [endDate, setEndDate] = useState(ymd(initial.end ?? initial.start));
  const [startT, setStartT] = useState(format(initial.start, "HH:mm"));
  const [endT, setEndT] = useState(format(new Date(initial.start.getTime() + 60 * 60_000), "HH:mm"));
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Moving the start moves the end with it (same number of days).
  const changeStart = (v: string) => {
    const shift = differenceInCalendarDays(fromYmd(v), fromYmd(startDate));
    setStartDate(v);
    setEndDate(ymd(addDays(fromYmd(endDate), shift)));
  };
  const days = Math.max(1, differenceInCalendarDays(fromYmd(endDate), fromYmd(startDate)) + 1);
  // One day, end time not after the start time: it ends the next day (a night shift, a late flight).
  const overnight = !allDay && startDate === endDate && endT <= startT;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cal = calendars.find((c) => `${c.account}|${c.id}` === calKey);
    if (!cal) return setError(t("cal.pickCalendar"));
    if (!title.trim()) return setError(t("cal.needTitle"));
    if (endDate < startDate) return setError(t("cal.endBeforeStart"));
    let start: string;
    let end: string;
    if (allDay) {
      // Google's end date is exclusive: the day after the last day.
      start = startDate;
      end = ymd(addDays(fromYmd(endDate), 1));
    } else {
      const s = new Date(`${startDate}T${startT}`);
      let en = new Date(`${endDate}T${endT}`);
      if (en <= s) {
        if (startDate !== endDate) return setError(t("cal.endBeforeStart"));
        en = addDays(en, 1);
      }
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
        <div className="field-row event-when">
          <label className="field">
            <span>{t("cal.startDate")}</span>
            <DateField value={startDate} clearable={false} onChange={changeStart} />
          </label>
          {!allDay && (
            <label className="field">
              <span>{t("cal.fieldStart")}</span>
              <input type="time" value={startT} onChange={(e) => setStartT(e.target.value)} />
            </label>
          )}
        </div>
        <div className="field-row event-when">
          <label className="field">
            <span>{t("cal.endDate")}</span>
            <DateField value={endDate} clearable={false} min={startDate} onChange={setEndDate} />
          </label>
          {!allDay && (
            <label className="field">
              <span>{t("cal.fieldEnd")}</span>
              <input type="time" value={endT} onChange={(e) => setEndT(e.target.value)} />
            </label>
          )}
        </div>
        <div className="inline-row event-when-foot">
          <label className="check">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> {t("cal.allDay")}
          </label>
          <span className="muted small">{overnight ? t("cal.endsNextDay") : days > 1 ? t("cal.nDays", { n: days }) : ""}</span>
        </div>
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
