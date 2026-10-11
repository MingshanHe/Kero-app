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
import { ChevronLeft, ChevronRight, ExternalLink, MapPin, Plus, RefreshCw, X } from "lucide-react";
import { api, errorText } from "../lib/api";
import { hm, parseEventTime, weekdayShort, ymd } from "../lib/dates";
import type { AppInfo, CalEvent, CalendarInfo } from "../lib/types";

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  onOpenSettings: () => void;
}

type Mode = "month" | "week";
const HOUR_PX = 48;

export function CalendarView({ info, onInfo, onOpenSettings }: Props) {
  const [mode, setMode] = useState<Mode>("week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalEvent | null>(null);
  const [draft, setDraft] = useState<{ start: Date; allDay: boolean } | null>(null);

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
  const title = mode === "week" ? `${format(range.start, "yyyy年M月d日")} – ${format(addDays(range.start, 6), "M月d日")}` : format(anchor, "yyyy年M月");

  if (!hasAccounts) {
    return (
      <div className="empty-state">
        <div className="empty-icon">📅</div>
        <h2>还没有连接 Google 日历</h2>
        <p className="muted">在设置中添加一个或多个 Google 账号，Kero 会把所有日历叠加显示在这里。</p>
        <button className="btn primary" onClick={onOpenSettings}>
          去设置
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
          <Plus size={16} /> 新建日程
        </button>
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

      <section className="cal-main">
        <header className="cal-toolbar" data-tauri-drag-region>
          <button className="btn subtle" onClick={() => setAnchor(startOfDay(new Date()))}>
            今天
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
          <button className="icon-btn" title="刷新" onClick={() => (loadCalendars(), loadEvents())}>
            <RefreshCw size={16} />
          </button>
          <div className="seg small">
            <button className={mode === "week" ? "on" : ""} onClick={() => setMode("week")}>
              周
            </button>
            <button className={mode === "month" ? "on" : ""} onClick={() => setMode("month")}>
              月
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
            onEvent={setDetail}
            onDay={(d) => setDraft({ start: d, allDay: true })}
          />
        ) : (
          <WeekGrid start={range.start} events={events} onEvent={setDetail} onSlot={(d) => setDraft({ start: d, allDay: false })} />
        )}
      </section>

      {detail && <EventDetail ev={detail} calendars={calendars} onClose={() => setDetail(null)} />}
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
  onEvent,
  onDay: onDayClick,
}: {
  anchor: Date;
  start: Date;
  end: Date;
  events: CalEvent[];
  onEvent: (e: CalEvent) => void;
  onDay: (d: Date) => void;
}) {
  const days: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) days.push(d);
  const today = new Date();
  return (
    <div className="month">
      <div className="month-head">
        {["一", "二", "三", "四", "五", "六", "日"].map((h) => (
          <div key={h}>周{h}</div>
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
              {shown.map((e) => (
                <button
                  key={`${e.calendarId}:${e.id}`}
                  className={`month-ev ${e.allDay ? "all-day" : ""}`}
                  style={(e.allDay ? { background: e.color } : { "--c": e.color }) as CSSProperties}
                  onClick={() => onEvent(e)}
                  title={e.title}
                >
                  {!e.allDay && <i />}
                  {!e.allDay && <span className="t">{hm(parseEventTime(e.start))}</span>}
                  <span className="n">{e.title}</span>
                </button>
              ))}
              {list.length > shown.length && <div className="month-more">还有 {list.length - shown.length} 项</div>}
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
  onEvent,
  onSlot,
}: {
  start: Date;
  events: CalEvent[];
  onEvent: (e: CalEvent) => void;
  onSlot: (d: Date) => void;
}) {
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
            <span>周{weekdayShort(d)}</span>
            <b>{d.getDate()}</b>
          </div>
        ))}
      </div>
      <div className="week-allday">
        <div className="gutter">全天</div>
        {days.map((d) => (
          <div key={ymd(d)} className="week-allday-cell">
            {events
              .filter((e) => e.allDay && onDay(e, d))
              .map((e) => (
                <button key={`${e.calendarId}:${e.id}`} className="allday-ev" style={{ background: e.color }} onClick={() => onEvent(e)}>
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
              return (
                <button
                  key={`${p.ev.calendarId}:${p.ev.id}`}
                  className="week-ev"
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
                  <span className="n">{p.ev.title}</span>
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

function EventDetail({ ev, calendars, onClose }: { ev: CalEvent; calendars: CalendarInfo[]; onClose: () => void }) {
  const cal = calendars.find((c) => c.account === ev.account && c.id === ev.calendarId);
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  const when = ev.allDay
    ? isSameDay(addDays(e, -1), s)
      ? `${format(s, "yyyy年M月d日")} 全天`
      : `${format(s, "M月d日")} – ${format(addDays(e, -1), "M月d日")} 全天`
    : isSameDay(s, e)
      ? `${format(s, "yyyy年M月d日")} 周${weekdayShort(s)} ${hm(s)} – ${hm(e)}`
      : `${format(s, "M月d日 HH:mm")} – ${format(e, "M月d日 HH:mm")}`;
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
        <div className="modal-actions">
          {ev.htmlLink && (
            <button className="btn" onClick={() => api.openUrl(ev.htmlLink!)}>
              <ExternalLink size={15} /> 在 Google 日历中打开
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
    if (!cal) return setError("请选择日历");
    if (!title.trim()) return setError("请输入标题");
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
        <h2>新建日程</h2>
        {error && <div className="banner error">{error}</div>}
        <label className="field">
          <span>标题</span>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：组会" />
        </label>
        <label className="field">
          <span>日历</span>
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
            <span>日期</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {!allDay && (
            <>
              <label className="field">
                <span>开始</span>
                <input type="time" value={startT} onChange={(e) => setStartT(e.target.value)} />
              </label>
              <label className="field">
                <span>结束</span>
                <input type="time" value={endT} onChange={(e) => setEndT(e.target.value)} />
              </label>
            </>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> 全天
        </label>
        <label className="field">
          <span>地点</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="可选" />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "创建中…" : "创建"}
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
