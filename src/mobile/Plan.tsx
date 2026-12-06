// Plan: the week strip and, day by day, events, classes and what is due —
// or everything with a due date as one list.
import { useEffect, useMemo, useState } from "react";
import { addDays, addWeeks, differenceInCalendarDays, isSameDay, startOfDay, startOfISOWeek } from "date-fns";
import { ChevronLeft, ChevronRight, CircleCheckBig, Kanban, Plus } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { api } from "../lib/api";
import type { CalEvent } from "../lib/types";
import { useTimeData } from "../lib/timeStats";
import { ym, ymd } from "../lib/dates";
import { withFocusEvents } from "../lib/focusCalendar";
import { withDeadlineEvents } from "../lib/watch";
import { useM } from "./context";
import { dayEntries, dueGroup, type DueGroup, type DueItem, type DueKind, type MobileData } from "./data";
import { boardModule } from "./board";
import { useNav } from "./nav";
import { DueRow, EntryRow } from "./rows";
import { SampleBanner } from "./Today";
import { Chips, Empty, IconBtn, List, Page, Sec, Segmented } from "./ui";

type Mode = "agenda" | "todo";
type Filter = "all" | DueKind;
const FILTERS: Filter[] = ["all", "submission", "assignment", "card", "action"];
const GROUPS: DueGroup[] = ["overdue", "today", "tomorrow", "week", "later"];

export function PlanScreen() {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const [mode, setMode] = useState<Mode>("agenda");
  const today = startOfDay(new Date());
  const [day, setDay] = useState(today);
  const google = m.info.accounts.length > 0;

  return (
    <Page
      title={mode === "agenda" ? fmt.month(day) : t("k.plan.todo")}
      eyebrow={t("k.tab.plan")}
      right={
        <>
          <IconBtn icon={<Kanban size={18} />} label={t("k.mod.board")} onClick={() => boardModule.open(nav)} />
          <IconBtn tone="tint" icon={<Plus size={20} />} label={t("m.cal.add")} onClick={() => m.openCapture(mode === "agenda" && google ? "event" : "todo")} />
        </>
      }
    >
      {m.sample && <SampleBanner />}
      <div style={{ marginBottom: 14 }}>
        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          options={[
            { id: "agenda", label: t("k.plan.agenda") },
            { id: "todo", label: t("k.plan.todo") },
          ]}
        />
      </div>
      {mode === "agenda" ? <Agenda day={day} setDay={setDay} today={today} /> : <TodoList />}
    </Page>
  );
}

function Agenda({ day, setDay, today }: { day: Date; setDay: (d: Date) => void; today: Date }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const week0 = startOfISOWeek(day);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week0, i));
  const weekKey = week0.toISOString();
  const months = useMemo(() => [ym(days[0]), ym(days[6])].filter((v, i, a) => a.indexOf(v) === i), [weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const { settings, marks } = useTimeData(t, months);
  const google = m.info.accounts.length > 0;

  // Weeks outside the preloaded window (yesterday … 2 weeks ahead) load on demand.
  const [extra, setExtra] = useState<Record<string, CalEvent[]>>({});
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
  const data: MobileData = useMemo(() => {
    const more = extra[weekKey];
    if (!more?.length) return m.data;
    const seen = new Set(m.data.events.map((e) => `${e.account}|${e.calendarId}|${e.id}`));
    return { ...m.data, events: [...m.data.events, ...more.filter((e) => !seen.has(`${e.account}|${e.calendarId}|${e.id}`))] };
  }, [m.data, extra, weekKey]);

  const dueBy = useMemo(() => {
    const map = new Map<string, DueItem[]>();
    for (const d of m.data.due) if (d.due) map.set(d.due, [...(map.get(d.due) ?? []), d]);
    return map;
  }, [m.data.due]);
  const busy = useMemo(
    () => new Set(days.filter((d) => dayEntries(data, d).length > 0 || dueBy.has(ymd(d))).map((d) => d.toDateString())),
    [data, weekKey, dueBy], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const now = new Date();
  const overdue = isSameDay(day, today) ? m.data.due.filter((d) => dueGroup(d, now) === "overdue") : [];

  // The chosen day, then the days after it that have something, to the end of a week.
  const blocks = Array.from({ length: 7 }, (_, i) => addDays(day, i))
    .map((d) => ({ d, entries: dayEntries(data, d), due: dueBy.get(ymd(d)) ?? [] }))
    .filter((b, i) => i === 0 || b.entries.length > 0 || b.due.length > 0);

  const dayLabel = (d: Date) => {
    const n = differenceInCalendarDays(d, today);
    const rel = n === 0 ? t("m.due.today") : n === 1 ? t("m.due.tomorrow") : fmt.weekdayLong(d);
    return `${rel} · ${fmt.monthDay(d)}`;
  };

  return (
    <>
      <div className="k-week-nav">
        <button className="k-linkbtn" onClick={() => setDay(addWeeks(day, -1))} aria-label="‹">
          <ChevronLeft size={18} />
        </button>
        {isSameDay(day, today) ? (
          <span>{fmt.longDate(day)}</span>
        ) : (
          <button className="k-linkbtn" onClick={() => setDay(today)}>
            {t("m.cal.today")}
          </button>
        )}
        <button className="k-linkbtn" onClick={() => setDay(addWeeks(day, 1))} aria-label="›">
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="k-week">
        {days.map((d) => (
          <button
            key={d.toISOString()}
            className={`k-week-day${isSameDay(d, day) ? " sel" : ""}${isSameDay(d, today) ? " today" : ""}${busy.has(d.toDateString()) ? " busy" : ""}`}
            onClick={() => setDay(d)}
          >
            <span>{fmt.weekdayShort(d)}</span>
            <b>{d.getDate()}</b>
            <i />
          </button>
        ))}
      </div>

      {overdue.length > 0 && (
        <Sec title={<span className="m-red">{`${t("m.due.overdue")} · ${overdue.length}`}</span>}>
          <List>
            {overdue.map((d) => (
              <DueRow key={d.key} item={d} />
            ))}
          </List>
        </Sec>
      )}

      {blocks.map((b) => (
        <Sec key={b.d.toISOString()} title={dayLabel(b.d)}>
          <div className="k-card flush">
            {b.entries.length === 0 && b.due.length === 0 && <div className="k-card-empty">{google || m.sample ? t("m.cal.noEvents") : t("m.cal.connect")}</div>}
            {b.entries.map((e) => (
              <EntryRow key={e.key} e={e} settings={settings} marks={marks} now={isSameDay(b.d, today) ? now : b.d < today ? addDays(b.d, 1) : b.d} onOpen={() => e.event && m.openEvent(e.event)} />
            ))}
            {b.due.map((d) => (
              <DueRow key={d.key} item={d} />
            ))}
          </div>
        </Sec>
      ))}
    </>
  );
}

function TodoList() {
  const { t } = useI18n();
  const m = useM();
  const [filter, setFilter] = useState<Filter>("all");
  const [showNone, setShowNone] = useState(false);
  const now = new Date();
  const items = useMemo(() => m.data.due.filter((d) => filter === "all" || d.kind === filter), [m.data.due, filter]);
  const groups = useMemo(() => {
    const g = new Map<DueGroup, DueItem[]>();
    for (const it of items) {
      const k = dueGroup(it, now);
      g.set(k, [...(g.get(k) ?? []), it]);
    }
    return g;
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: m.data.due.length };
    for (const d of m.data.due) c[d.kind] = (c[d.kind] ?? 0) + 1;
    return c;
  }, [m.data.due]);
  const none = groups.get("none") ?? [];

  return (
    <>
      <Chips<Filter> value={filter} onChange={setFilter} options={FILTERS.filter((f) => f === "all" || counts[f]).map((f) => ({ id: f, label: t(`m.kind.${f}` as TKey), n: counts[f] ?? 0 }))} />
      {items.length === 0 && <Empty icon={<CircleCheckBig size={36} />} title={t("m.todo.empty")} body={m.data.hasContent ? undefined : t("m.todo.emptyHint")} />}
      {GROUPS.map((g) => {
        const list = groups.get(g);
        if (!list?.length) return null;
        return (
          <Sec key={g} title={<span className={g === "overdue" ? "m-red" : undefined}>{`${t(`m.due.${g}` as TKey)} · ${list.length}`}</span>}>
            <List>
              {list.map((d) => (
                <DueRow key={d.key} item={d} />
              ))}
            </List>
          </Sec>
        );
      })}
      {none.length > 0 && (
        <Sec title={`${t("m.due.none")} · ${none.length}`} action={<button onClick={() => setShowNone((s) => !s)}>{showNone ? t("m.hide") : t("m.show")}</button>}>
          {showNone && (
            <List>
              {none.map((d) => (
                <DueRow key={d.key} item={d} />
              ))}
            </List>
          )}
        </Sec>
      )}
    </>
  );
}
