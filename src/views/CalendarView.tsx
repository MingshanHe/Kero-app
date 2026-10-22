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
import { ChevronLeft, ChevronRight, ExternalLink, ListTodo, MapPin, Plus, RefreshCw, Tags, Trash2, X } from "lucide-react";
import { api, errorText } from "../lib/api";
import { eventDayCount, eventDayRange, fromYmd, hm, isLongTimed, parseEventTime, ymd } from "../lib/dates";
import { useI18n, type TKey } from "../i18n";
import type { AppInfo, CalEvent, CalendarInfo, NewEvent } from "../lib/types";
import { firstOccurrence, noRepeat, toRRule, type Repeat } from "../lib/rrule";
import { RepeatPicker, useRepeatText } from "../components/RepeatPicker";
import { Popover } from "./library/CollectionMenu";
import { PaneResizer } from "../components/PaneResizer";
import { categoryOf, monthsBetween, stateOf, suggestCategory, useTimeData, type Marks, type TimeSettings } from "../lib/timeStats";
import { catInfo, CategoryChips, CategoryManager, CategorySelect, EventMarkEditor } from "../components/TimeStats";
import { useUndated, type UndatedItem } from "../lib/undated";
import { CalendarSummary } from "./CalendarSummary";
import { DateField } from "../components/DateField";
import { withFocusEvents } from "../lib/focusCalendar";
import { DEADLINE_COLOR, deadlineLayerOn, setDeadlineLayer, withDeadlineEvents } from "../lib/watch";

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  onOpenSettings: () => void;
}

type Mode = "month" | "week" | "summary";
const HOUR_PX = 48;

export function CalendarView({ info, onInfo, onOpenSettings }: Props) {
  const { t, fmt } = useI18n();
  const [mode, setModeState] = useState<Mode>(() => {
    try {
      const m = localStorage.getItem("kero.cal.mode");
      return m === "month" || m === "summary" ? m : "week";
    } catch {
      return "week";
    }
  });
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem("kero.cal.mode", m);
    } catch {
      /* ignore */
    }
  };
  const undated = useUndated();
  /** Bumped after a create / delete so the summary loads again. */
  const [sumKey, setSumKey] = useState(0);
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalEvent | null>(null);
  const [draft, setDraft] = useState<DraftInit | null>(null);
  // A click / drag on the grid: a placeholder there and a small bubble to name it.
  const [quick, setQuick] = useState<QuickInit | null>(null);
  const openDraft = (d: DraftInit) => {
    setQuick(null);
    setDraft(d);
  };
  const [managing, setManaging] = useState(false);
  const [deadlinesOn, setDeadlinesOn] = useState(deadlineLayerOn());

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
  /** The category chosen when creating an event: on the event, or on the whole series. */
  const assignCat = useCallback(
    async (ev: CalEvent, cat: string, repeating: boolean) => {
      if (repeating) {
        if (cat !== "-") await time.setSeriesKey(`${ev.account}|${ev.calendarId}|${ev.id}`, cat);
      } else await time.setMark(ev, { cat });
    },
    [time.setSeriesKey, time.setMark],
  );
  const newProps = { settings: time.settings, onAssign: (ev: CalEvent, cat: string, repeating: boolean) => void assignCat(ev, cat, repeating) };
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
      .then((ev) => withDeadlineEvents(ev, range.start, range.end, (k) => t(`watch.kind.${k}` as TKey), t("sub.deadlineEvent")))
      .then((ev) => {
        setEvents([...ev].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime()));
        setError(null);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [hasAccounts, range.start.getTime(), range.end.getTime(), info.hiddenCalendars.join(","), deadlinesOn]);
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
  const title = mode === "summary" ? t("sum.title") : mode === "week" ? `${fmt.date(range.start)} – ${fmt.monthDay(addDays(range.start, 6))}` : fmt.month(anchor);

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
        {undated.items.some((x) => !x.done) && (
          <button className="cal-undated-link" onClick={() => setMode("summary")}>
            <ListTodo size={14} /> {t("sum.undatedCount", { n: undated.items.filter((x) => !x.done).length })}
          </button>
        )}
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
        <div className="cal-account">
          <div className="cal-account-name">
            <i style={{ background: DEADLINE_COLOR }} />
            Kero
          </div>
          <label className="cal-item">
            <input
              type="checkbox"
              checked={deadlinesOn}
              onChange={(e) => {
                setDeadlineLayer(e.target.checked);
                setDeadlinesOn(e.target.checked);
              }}
              style={{ accentColor: DEADLINE_COLOR }}
            />
            <span>{t("watch.cal.layer")}</span>
          </label>
        </div>
      </aside>
      <PaneResizer id="calendar-side" />

      <section className="cal-main">
        <header className="cal-toolbar" data-tauri-drag-region>
          {mode !== "summary" && (
            <>
              <button className="btn subtle" onClick={() => setAnchor(startOfDay(new Date()))}>
                {t("cal.today")}
              </button>
              <button className="icon-btn" onClick={() => step(-1)}>
                <ChevronLeft size={18} />
              </button>
              <button className="icon-btn" onClick={() => step(1)}>
                <ChevronRight size={18} />
              </button>
            </>
          )}
          <h1>{title}</h1>
          <span className="spacer" />
          {loading && <RefreshCw size={15} className="spin muted" />}
          <button className="icon-btn" title={t("common.refresh")} onClick={() => (loadCalendars(), loadEvents(), setSumKey((k) => k + 1))}>
            <RefreshCw size={16} />
          </button>
          <div className="seg small">
            <button className={mode === "summary" ? "on" : ""} onClick={() => setMode("summary")} title={t("sum.hint")}>
              {t("sum.tab")}
            </button>
            <button className={mode === "week" ? "on" : ""} onClick={() => setMode("week")}>
              {t("cal.week")}
            </button>
            <button className={mode === "month" ? "on" : ""} onClick={() => setMode("month")}>
              {t("cal.month")}
            </button>
          </div>
        </header>
        {error && <div className="banner error">{error}</div>}
        {mode === "summary" ? (
          <CalendarSummary
            reloadKey={sumKey}
            onEvent={setDetail}
            undated={undated}
            canSchedule={writable.length > 0}
            onSchedule={(item) => openDraft({ start: nextHalfHour(new Date()), allDay: false, title: item.title, cat: item.cat ?? "", location: item.location, undatedId: item.id })}
          />
        ) : mode === "month" ? (
          <MonthGrid
            anchor={anchor}
            start={range.start}
            end={range.end}
            events={events}
            tag={tag}
            onEvent={setDetail}
            onDay={(d) => openDraft({ start: d, allDay: true })}
            onRange={(a, b, at) => (writable.length ? setQuick({ start: a, end: b, allDay: true, ...at }) : undefined)}
            pending={quick}
          />
        ) : (
          <WeekGrid
            start={range.start}
            events={events}
            tag={tag}
            onEvent={setDetail}
            onSlot={(d) => openDraft({ start: d, allDay: false })}
            onRange={(a, b, at) => (writable.length ? setQuick({ start: a, end: b, allDay: true, ...at }) : undefined)}
            onPick={(a, b, at) => (writable.length ? setQuick({ start: a, end: b, allDay: false, ...at }) : undefined)}
            pending={quick}
          />
        )}
      </section>

      {detail && (
        <EventDetail
          ev={detail}
          calendars={calendars}
          onClose={() => setDetail(null)}
          onDeleted={() => {
            setDetail(null);
            void loadEvents();
            setSumKey((k) => k + 1);
          }}
          time={{ settings: time.settings, marks: time.marks, onMark: (ev, p) => void time.setMark(ev, p), onSeries: (ev, c) => void time.setSeries(ev, c) }}
        />
      )}
      {managing && <CategoryManager settings={time.settings} calendars={calendars} onSave={(s2) => void time.saveSettings(s2)} onClose={() => setManaging(false)} />}
      {quick && (
        <QuickCreate
          init={quick}
          calendars={writable}
          cats={newProps}
          onClose={() => setQuick(null)}
          onMore={(d) => openDraft(d)}
          onCreated={() => {
            setQuick(null);
            loadEvents();
            setSumKey((k) => k + 1);
          }}
        />
      )}
      {draft && (
        <EventDraft
          initial={draft}
          calendars={writable}
          cats={newProps}
          onUndated={draft.undatedId ? undefined : (item) => void undated.add(item).then(() => setDraft(null))}
          onClose={() => setDraft(null)}
          onCreated={() => {
            if (draft.undatedId) void undated.remove(draft.undatedId);
            setDraft(null);
            loadEvents();
            setSumKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

/** What the new-event dialog opens with: a time (or day), and for a dragged range its last day.
 *  `undatedId`: scheduling an event that had no time yet (it leaves that list once created). */
type DraftInit = { start: Date; end?: Date; allDay: boolean; title?: string; calKey?: string; repeat?: Repeat; cat?: string; location?: string; undatedId?: string };

/** Category choice for a new event: the settings and how to record it once Google has the event. */
type NewCats = { settings: TimeSettings; onAssign: (ev: CalEvent, cat: string, repeating: boolean) => void };

/** The category a new event gets: what you picked, else what the rules / calendar would give it.
 *  Clearing a suggested one means "no category" ("-"). */
function useNewCategory(cats: NewCats, title: string, calKey: string, initial?: string) {
  const [picked, setPicked] = useState<string | null>(initial ?? null);
  const suggested = suggestCategory(cats.settings, title, calKey);
  const value = picked ?? suggested;
  const assign = (ev: CalEvent, repeating: boolean) => {
    if (value) cats.onAssign(ev, value, repeating);
    else if (picked === "" && suggested) cats.onAssign(ev, "-", repeating);
  };
  return { value, set: (id: string) => setPicked(id), assign };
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
function useDaySelect(onRange: (a: Date, b: Date, at: { x: number; y: number }) => void) {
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
  const onPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const cur = selRef.current;
    setSel(null);
    if (!cur) return;
    const [a, b] = cur.a < cur.b ? [cur.a, cur.b] : [cur.b, cur.a];
    onRange(fromYmd(a), fromYmd(b), { x: e.clientX, y: e.clientY });
  };
  const inSel = (d: Date) => {
    if (!sel || sel.a === sel.b) return false;
    const k = ymd(d);
    return sel.a < sel.b ? k >= sel.a && k <= sel.b : k >= sel.b && k <= sel.a;
  };
  return { handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => setSel(null) }, inSel };
}

/** Where a click / drag on the grid asks for a new event, and where the pointer was. */
type QuickInit = { start: Date; end: Date; allDay: boolean; x: number; y: number };

const inPending = (q: QuickInit | null | undefined, d: Date) => !!q && q.allDay && ymd(d) >= ymd(q.start) && ymd(d) <= ymd(q.end);
const SNAP = 15;

/** Click on a day column: a one-hour slot there; press and drag: the time range dragged over
 *  (both in 15-minute steps). The placeholder block is drawn while dragging and while the bubble
 *  for naming it is open. */
function useTimeSelect(onPick: (a: Date, b: Date, at: { x: number; y: number }) => void) {
  const [drag, setDrag] = useState<{ day: string; a: number; b: number; y0: number; moved: boolean; top: number } | null>(null);
  const ref = useRef(drag);
  ref.current = drag;
  const minutesAt = (y: number, top: number) => Math.max(0, Math.min(24 * 60 - SNAP, Math.floor(((y - top) / HOUR_PX) * (60 / SNAP)) * SNAP));
  const handlers = (day: Date) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || e.target !== e.currentTarget) return;
      const top = e.currentTarget.getBoundingClientRect().top;
      const m = minutesAt(e.clientY, top);
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ day: ymd(day), a: m, b: m, y0: e.clientY, moved: false, top });
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const cur = ref.current;
      if (!cur || cur.day !== ymd(day)) return;
      const m = minutesAt(e.clientY, cur.top);
      const moved = cur.moved || Math.abs(e.clientY - cur.y0) > 4;
      if (m !== cur.b || moved !== cur.moved) setDrag({ ...cur, b: m, moved });
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      const cur = ref.current;
      setDrag(null);
      if (!cur || cur.day !== ymd(day)) return;
      const lo = Math.min(cur.a, cur.b);
      const hi = cur.moved ? Math.max(cur.a, cur.b) + SNAP : Math.min(24 * 60, lo + 60);
      const s = startOfDay(day);
      onPick(new Date(s.getTime() + lo * 60_000), new Date(s.getTime() + hi * 60_000), { x: e.clientX, y: e.clientY });
    },
    onPointerCancel: () => setDrag(null),
  });
  const ghost = (day: Date, pending?: QuickInit | null) => {
    let lo: number | null = null;
    let hi = 0;
    if (drag && drag.day === ymd(day)) {
      lo = Math.min(drag.a, drag.b);
      hi = drag.moved ? Math.max(drag.a, drag.b) + SNAP : lo + 60;
    } else if (pending && !pending.allDay && isSameDay(pending.start, day)) {
      lo = pending.start.getHours() * 60 + pending.start.getMinutes();
      hi = isSameDay(pending.end, day) ? pending.end.getHours() * 60 + pending.end.getMinutes() : 24 * 60;
    }
    if (lo === null) return null;
    const label = `${String(Math.floor(lo / 60)).padStart(2, "0")}:${String(lo % 60).padStart(2, "0")} – ${String(Math.floor(hi / 60) % 24).padStart(2, "0")}:${String(hi % 60).padStart(2, "0")}`;
    return (
      <div className="week-ghost" style={{ top: (lo / 60) * HOUR_PX, height: Math.max(((hi - lo) / 60) * HOUR_PX - 2, 14) }}>
        <span>{label}</span>
      </div>
    );
  };
  return { handlers, ghost };
}

/** The small bubble for a new event: a title, the time, the calendar, repeat; Enter saves,
 *  "More options" opens the full dialog with all of it filled in. */
function QuickCreate({
  init,
  calendars,
  cats,
  onClose,
  onMore,
  onCreated,
}: {
  init: QuickInit;
  calendars: CalendarInfo[];
  cats: NewCats;
  onClose: () => void;
  onMore: (d: DraftInit) => void;
  onCreated: () => void;
}) {
  const { t, fmt } = useI18n();
  const repeatText = useRepeatText();
  const defaultCal = calendars.find((c) => c.primary) ?? calendars[0];
  const [calKey, setCalKey] = useState(defaultCal ? `${defaultCal.account}|${defaultCal.id}` : "");
  const [title, setTitle] = useState("");
  const [freq, setFreq] = useState<Repeat["freq"]>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repeat: Repeat = { ...noRepeat(init.start), freq };
  const cat = useNewCategory(cats, title, calKey);
  const lastDay = init.allDay ? init.end : init.end;
  const nDays = init.allDay ? differenceInCalendarDays(init.end, init.start) + 1 : 1;
  const when = init.allDay
    ? nDays > 1
      ? `${fmt.monthDay(init.start)} – ${fmt.monthDay(lastDay)} · ${t("cal.nDays", { n: nDays })}`
      : `${fmt.date(init.start)} ${fmt.weekdayShort(init.start)} · ${t("cal.allDay")}`
    : `${fmt.date(init.start)} ${fmt.weekdayShort(init.start)} ${hm(init.start)} – ${hm(init.end)}`;
  const draftInit = (): DraftInit => ({ start: init.start, end: init.end, allDay: init.allDay, title, calKey, repeat, cat: cat.value });
  const save = async () => {
    const cal = calendars.find((c) => `${c.account}|${c.id}` === calKey);
    if (!cal) return setError(t("cal.pickCalendar"));
    if (!title.trim()) return setError(t("cal.needTitle"));
    setBusy(true);
    try {
      const created = await api.calendarCreateEvent(
        buildNewEvent({
          cal,
          title: title.trim(),
          allDay: init.allDay,
          startDate: ymd(init.start),
          endDate: ymd(init.allDay ? init.end : init.end.getTime() - 1 > init.start.getTime() ? new Date(init.end.getTime() - 1) : init.start),
          startT: hm(init.start),
          endT: hm(init.end),
          repeat,
        }),
      );
      cat.assign(created, !!repeat.freq);
      onCreated();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Popover x={init.x + 12} y={init.y - 20} onClose={onClose} className="quick-create">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input className="quick-title" autoFocus value={title} placeholder={t("cal.quickTitle")} onChange={(e) => setTitle(e.target.value)} />
        <button type="button" className="quick-when link" onClick={() => onMore(draftInit())} title={t("cal.moreOptions")}>
          {when}
        </button>
        <div className="quick-row">
          {calendars.length > 1 && (
            <select value={calKey} onChange={(e) => setCalKey(e.target.value)}>
              {calendars.map((c) => (
                <option key={`${c.account}|${c.id}`} value={`${c.account}|${c.id}`}>
                  {c.summary}
                </option>
              ))}
            </select>
          )}
          <select value={freq} onChange={(e) => setFreq(e.target.value as Repeat["freq"])} title={t("rep.label")}>
            <option value="">{t("rep.none")}</option>
            {(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const).map((f) => (
              <option key={f} value={f}>
                {repeatText({ ...noRepeat(init.start), freq: f }, init.start)}
              </option>
            ))}
          </select>
          {cats.settings.categories.length > 0 && <CategorySelect value={cat.value} settings={cats.settings} onChange={cat.set} title={t("time.category")} />}
        </div>
        {error && <div className="banner error small">{error}</div>}
        <div className="quick-actions">
          <button type="button" className="btn small ghost" onClick={() => onMore(draftInit())}>
            {t("cal.moreOptions")}
          </button>
          <button type="submit" className="btn small primary" disabled={busy}>
            {busy ? t("cal.creating") : t("common.save")}
          </button>
        </div>
      </form>
    </Popover>
  );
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
  pending,
}: {
  anchor: Date;
  start: Date;
  end: Date;
  events: CalEvent[];
  tag: EvTag;
  onEvent: (e: CalEvent) => void;
  onDay: (d: Date) => void;
  onRange: (a: Date, b: Date, at: { x: number; y: number }) => void;
  pending?: QuickInit | null;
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
                    className={`month-cell ${isSameMonth(d, anchor) ? "" : "muted"} ${isSameDay(d, today) ? "today" : ""} ${inSel(d) || inPending(pending, d) ? "selecting" : ""}`}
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
  onPick,
  pending,
}: {
  start: Date;
  events: CalEvent[];
  tag: EvTag;
  onEvent: (e: CalEvent) => void;
  onSlot: (d: Date) => void;
  onRange: (a: Date, b: Date, at: { x: number; y: number }) => void;
  onPick: (a: Date, b: Date, at: { x: number; y: number }) => void;
  pending?: QuickInit | null;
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

  const timeSel = useTimeSelect(onPick);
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
              className={`week-allday-cell ${inSel(d) || (pending?.allDay && inPending(pending, d)) ? "selecting" : ""}`}
              style={{ gridColumn: i + 1, gridRow: `1 / ${lanes + 1}` }}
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
          <div key={ymd(d)} className="week-col" style={{ height: HOUR_PX * 24 }} onDoubleClick={(e) => clickSlot(d, e)} {...timeSel.handlers(d)}>
            {timeSel.ghost(d, pending)}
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
  onDeleted,
  time,
}: {
  ev: CalEvent;
  calendars: CalendarInfo[];
  onClose: () => void;
  onDeleted: () => void;
  time: { settings: TimeSettings; marks: Marks; onMark: Parameters<typeof EventMarkEditor>[0]["onMark"]; onSeries: (ev: CalEvent, cat: string) => void };
}) {
  const { t, fmt } = useI18n();
  const cal = calendars.find((c) => c.account === ev.account && c.id === ev.calendarId);
  const canEdit = ev.account !== "kero" && (cal?.accessRole === "owner" || cal?.accessRole === "writer");
  const [delOpen, setDelOpen] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);
  const remove = async (series: boolean) => {
    const id = series && ev.recurringEventId ? ev.recurringEventId : ev.id;
    if (!(await api.confirm(series ? t("cal.deleteSeriesConfirm", { title: ev.title }) : t("cal.deleteConfirm", { title: ev.title })))) return;
    setDelBusy(true);
    try {
      await api.calendarDeleteEvent(ev.account, ev.calendarId, id);
      onDeleted();
    } catch (err) {
      setDelError(errorText(err));
      setDelBusy(false);
    }
  };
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
        {ev.recurringEventId && <p className="muted small">🔁 {t("cal.recurring")}</p>}
        <p className="muted small">{ev.account === "kero" ? (ev.calendarId === "focus" ? t("focus.cal.localName") : t("watch.cal.layer")) : `${cal?.summary ?? ev.calendarId} · ${ev.account}`}</p>
        {ev.description && <div className="event-desc">{ev.description}</div>}
        <EventMarkEditor ev={ev} settings={time.settings} marks={time.marks} onMark={time.onMark} onSeries={time.onSeries} />
        {delError && <div className="banner error">{delError}</div>}
        <div className="modal-actions">
          {canEdit && (
            <div className="menu-wrap event-delete">
              <button
                className="btn ghost danger"
                disabled={delBusy}
                onClick={() => (ev.recurringEventId ? setDelOpen((o) => !o) : void remove(false))}
              >
                <Trash2 size={15} /> {t("common.delete")}
              </button>
              {delOpen && (
                <div className="menu up">
                  <button onClick={() => (setDelOpen(false), void remove(false))}>{t("cal.deleteThis")}</button>
                  <button className="danger" onClick={() => (setDelOpen(false), void remove(true))}>
                    {t("cal.deleteSeries")}
                  </button>
                </div>
              )}
            </div>
          )}
          <span className="spacer" />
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
  cats,
  onUndated,
  onClose,
  onCreated,
}: {
  initial: DraftInit;
  calendars: CalendarInfo[];
  cats: NewCats;
  /** "No time yet": keep it in the undated list instead (absent while scheduling one of those). */
  onUndated?: (item: Omit<UndatedItem, "id" | "createdAt" | "updatedAt">) => void;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const defaultCal = calendars.find((c) => c.primary) ?? calendars[0];
  const [calKey, setCalKey] = useState(initial.calKey ?? (defaultCal ? `${defaultCal.account}|${defaultCal.id}` : ""));
  const [title, setTitle] = useState(initial.title ?? "");
  const [repeat, setRepeat] = useState<Repeat>(initial.repeat ?? noRepeat(initial.start));
  const [allDay, setAllDay] = useState(initial.allDay);
  const [startDate, setStartDate] = useState(ymd(initial.start));
  const [endDate, setEndDate] = useState(ymd(initial.end ?? initial.start));
  const [startT, setStartT] = useState(format(initial.start, "HH:mm"));
  const [endT, setEndT] = useState(format(initial.end && !initial.allDay ? initial.end : new Date(initial.start.getTime() + 60 * 60_000), "HH:mm"));
  const [location, setLocation] = useState(initial.location ?? "");
  const [noTime, setNoTime] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cat = useNewCategory(cats, title, calKey, initial.cat);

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
    if (!title.trim()) return setError(t("cal.needTitle"));
    if (noTime && onUndated) {
      onUndated({ title: title.trim(), cat: cat.value || undefined, location: location.trim() || undefined });
      return;
    }
    const cal = calendars.find((c) => `${c.account}|${c.id}` === calKey);
    if (!cal) return setError(t("cal.pickCalendar"));
    if (endDate < startDate) return setError(t("cal.endBeforeStart"));
    if (!allDay && startDate !== endDate && new Date(`${endDate}T${endT}`) <= new Date(`${startDate}T${startT}`)) return setError(t("cal.endBeforeStart"));
    setBusy(true);
    try {
      const created = await api.calendarCreateEvent(
        buildNewEvent({ cal, title: title.trim(), allDay, startDate, endDate, startT, endT, location, repeat }),
      );
      cat.assign(created, !!repeat.freq);
      onCreated();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="modal" onMouseDown={(x) => x.stopPropagation()} onSubmit={submit}>
        <h2>{initial.undatedId ? t("sum.scheduleTitle") : t("cal.newEvent")}</h2>
        {error && <div className="banner error">{error}</div>}
        <label className="field">
          <span>{t("cal.fieldTitle")}</span>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("cal.titlePlaceholder")} />
        </label>
        {cats.settings.categories.length > 0 && (
          <div className="field">
            <span>{t("time.category")}</span>
            <CategoryChips value={cat.value} settings={cats.settings} onChange={cat.set} />
          </div>
        )}
        {onUndated && (
          <label className="check no-time">
            <input type="checkbox" checked={noTime} onChange={(e) => setNoTime(e.target.checked)} /> {t("sum.noTime")}
            <span className="muted small">{t("sum.noTimeHint")}</span>
          </label>
        )}
        {!noTime && (
        <>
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
        <div className="field">
          <span>{t("rep.label")}</span>
          <RepeatPicker value={repeat} start={fromYmd(startDate)} onChange={setRepeat} />
        </div>
        </>
        )}
        <label className="field">
          <span>{t("cal.fieldLocation")}</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("common.optional")} />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? t("cal.creating") : noTime ? t("sum.saveNoTime") : t("cal.create")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** What Google gets for a new event: an all-day range (exclusive end) or a timed one; a repeating
 *  event starts on its first occurrence, in local wall time with the time zone named. */
export function buildNewEvent(o: {
  cal: CalendarInfo;
  title: string;
  allDay: boolean;
  startDate: string;
  endDate: string;
  startT: string;
  endT: string;
  location?: string;
  repeat?: Repeat;
}): NewEvent {
  const r = o.repeat?.freq ? o.repeat : null;
  let sd = fromYmd(o.startDate);
  let ed = fromYmd(o.endDate);
  if (r) {
    const first = firstOccurrence(r, sd);
    const shift = differenceInCalendarDays(first, sd);
    sd = first;
    ed = addDays(ed, shift);
  }
  const base = { account: o.cal.account, calendarId: o.cal.id, title: o.title, allDay: o.allDay, location: o.location || undefined };
  const recurrence = r ? [toRRule(r, sd, o.allDay)!] : undefined;
  if (o.allDay) return { ...base, start: ymd(sd), end: ymd(addDays(ed, 1)), recurrence };
  const s = new Date(`${ymd(sd)}T${o.startT}`);
  let en = new Date(`${ymd(ed)}T${o.endT}`);
  if (en <= s) en = addDays(en, 1);
  if (r) {
    // Wall time + zone, so the time stays put across daylight-saving changes.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return { ...base, start: format(s, "yyyy-MM-dd'T'HH:mm:ss"), end: format(en, "yyyy-MM-dd'T'HH:mm:ss"), recurrence, timeZone: tz };
  }
  return { ...base, start: toRfc3339(s), end: toRfc3339(en) };
}

function toRfc3339(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${format(d, "yyyy-MM-dd'T'HH:mm:ss")}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
