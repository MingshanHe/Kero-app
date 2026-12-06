// Plan: the week strip and, day by day, events, classes, what is due, milestones
// and the journal — or everything with a due date as one list — or the overview
// of the week, the milestones ahead and the projects.
import "./plan/plan.css";
import { useMemo, useState } from "react";
import { addDays, addWeeks, differenceInCalendarDays, isSameDay, startOfDay, startOfISOWeek } from "date-fns";
import { CalendarRange, ChevronLeft, ChevronRight, CircleCheckBig, Kanban, NotebookPen, PenLine, Plus } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { api } from "../lib/api";
import { useTimeData } from "../lib/timeStats";
import { weekKey as isoWeek, ym, ymd } from "../lib/dates";
import { useM } from "./context";
import { dayEntries, dueGroup, type DueGroup, type DueItem, type DueKind } from "./data";
import { boardModule, openBoard } from "./board";
import { preview } from "./journal/prose";
import { useNav } from "./nav";
import { DueRow, EntryRow } from "./rows";
import { useLoad } from "./store";
import { SubmissionDetail } from "./submissions/Detail";
import { SampleBanner } from "./Today";
import { Chips, Empty, IconBtn, Item, List, Page, Sec, Segmented } from "./ui";
import { byDay, isLate, journalKey, KINDS, loadJournalDays, loadPlan, milestoneSub, milestonesOf, PLAN_KEY, useKinds, useWeekData, weeklyKey, type Milestone } from "./plan/data";
import { JournalDayPage, JournalEditor } from "./plan/JournalDay";
import { Flag, MilestoneRow } from "./plan/marks";
import { Overview } from "./plan/Overview";
import { WeekPage } from "./plan/WeekPage";

type Mode = "agenda" | "todo" | "overview";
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
      title={mode === "agenda" ? fmt.month(day) : mode === "todo" ? t("k.plan.todo") : t("k.plan2.overview")}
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
            { id: "overview", label: t("k.plan2.overview") },
          ]}
        />
      </div>
      {mode === "agenda" ? (
        <Agenda day={day} setDay={setDay} today={today} />
      ) : mode === "todo" ? (
        <TodoList />
      ) : (
        <Overview
          today={today}
          onDay={(d) => {
            setDay(d);
            setMode("agenda");
          }}
        />
      )}
    </Page>
  );
}

function Agenda({ day, setDay, today }: { day: Date; setDay: (d: Date) => void; today: Date }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const week0 = startOfISOWeek(day);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week0, i));
  const weekKey = week0.toISOString();
  const months = useMemo(() => [ym(days[0]), ym(days[6])].filter((v, i, a) => a.indexOf(v) === i), [weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const { settings, marks } = useTimeData(t, months);
  const google = m.info.accounts.length > 0;
  // Weeks outside the preloaded window (yesterday … 2 weeks ahead) load on demand.
  const data = useWeekData(week0);
  const { on, toggle } = useKinds();

  // The board's plan, the journal and the weekly report load after the first
  // paint; the agenda shows without them and fills in when they arrive.
  const plan = useLoad(PLAN_KEY, loadPlan);
  const from = ymd(week0);
  const lastS = ymd(days[6]);
  const todayS = ymd(today);
  // The strip's week and the days the list can reach past it.
  const journal = useLoad(journalKey(from), () => loadJournalDays(from, ymd(addDays(week0, 13))));
  // Right after another week was chosen the last week's answer is still here: it says nothing about this one.
  const notes = journal.data?.from === from ? journal.data.days : undefined;
  const week = isoWeek(week0);

  const items = plan.data?.items;
  const milestones = useMemo(() => milestonesOf(m.data.submissions, items ?? []), [m.data.submissions, items]);
  const msBy = useMemo(() => byDay(milestones), [milestones]);
  const projectName = (id: string) => m.data.projects.find((p) => p.id === id)?.name ?? "";

  const dueBy = useMemo(() => {
    const map = new Map<string, DueItem[]>();
    for (const d of m.data.due) if (d.due) map.set(d.due, [...(map.get(d.due) ?? []), d]);
    return map;
  }, [m.data.due]);

  /** What one day shows, by the kinds switched on. A milestone stands for its own due row and deadline event. */
  const rowsOf = (d: Date) => {
    const key = ymd(d);
    const ms = on.milestone ? msBy.get(key) ?? [] : [];
    const dueKeys = new Set(ms.map((x) => x.dueKey));
    const entryKeys = new Set(ms.map((x) => x.entryKey));
    const entries = on.schedule ? dayEntries(data, d).filter((e) => !entryKeys.has(e.key)) : [];
    const due = on.todo ? (dueBy.get(key) ?? []).filter((x) => !dueKeys.has(x.key)) : [];
    const note = on.journal ? notes?.[key] : undefined;
    // Today asks for its note once it is known that there is none.
    const write = on.journal && key === todayS && notes !== undefined && note === undefined;
    // The week closes with its review, once the week has begun.
    const review = on.journal && key === lastS && from <= todayS;
    return { d, key, ms, entries, due, note, write, review };
  };

  const strip = days.map((d) => {
    const r = rowsOf(d);
    return { d, busy: r.entries.length > 0 || r.due.length > 0, note: r.note !== undefined, flag: r.ms.length > 0 };
  });
  const now = new Date();
  const overdue = on.todo && isSameDay(day, today) ? m.data.due.filter((d) => dueGroup(d, now) === "overdue") : [];

  // The chosen day, then the days after it that have something, to the end of a week.
  const blocks = Array.from({ length: 7 }, (_, i) => rowsOf(addDays(day, i))).filter(
    (b, i) => i === 0 || b.entries.length > 0 || b.due.length > 0 || b.ms.length > 0 || b.note !== undefined || b.write || b.review,
  );

  const dayLabel = (d: Date) => {
    const n = differenceInCalendarDays(d, today);
    const rel = n === 0 ? t("m.due.today") : n === 1 ? t("m.due.tomorrow") : fmt.weekdayLong(d);
    return `${rel} · ${fmt.monthDay(d)}`;
  };

  const openWeek = () => nav.push(() => <WeekPage start={from} />);
  const openMilestone = (x: Milestone) => (x.submissionId ? nav.push(() => <SubmissionDetail id={x.submissionId} />) : openBoard(nav, x.projectId));

  return (
    <>
      <div className="k-week-nav">
        <button className="k-linkbtn k-plan-navbtn" onClick={() => setDay(addWeeks(day, -1))} aria-label="‹">
          <ChevronLeft size={18} />
        </button>
        {isSameDay(day, today) ? (
          <span className="k-plan-navdate">{fmt.longDate(day)}</span>
        ) : (
          <button className="k-linkbtn k-plan-navbtn" onClick={() => setDay(today)}>
            {t("m.cal.today")}
          </button>
        )}
        <span className="k-plan-navright">
          <button className="k-linkbtn k-plan-navbtn" onClick={openWeek}>
            <CalendarRange size={15} />
            {t("k.plan2.weekly")}
          </button>
          <button className="k-linkbtn k-plan-navbtn" onClick={() => setDay(addWeeks(day, 1))} aria-label="›">
            <ChevronRight size={18} />
          </button>
        </span>
      </div>
      <div className="k-week">
        {strip.map(({ d, busy, note, flag }) => (
          <button key={d.toISOString()} className={`k-week-day${isSameDay(d, day) ? " sel" : ""}${isSameDay(d, today) ? " today" : ""}`} onClick={() => setDay(d)}>
            <span>{fmt.weekdayShort(d)}</span>
            <b>{d.getDate()}</b>
            <span className="k-plan-marks">
              {busy && <span className="k-plan-dot" />}
              {note && <span className="k-plan-line" />}
              {flag && <Flag size={9} filled />}
            </span>
          </button>
        ))}
      </div>

      <div className="k-chips k-plan-kinds">
        {KINDS.map((k) => (
          <button key={k} className={`k-plan-kind${on[k] ? " on" : ""}`} aria-pressed={on[k]} onClick={() => toggle(k)}>
            {k === "milestone" && <Flag size={11} filled />}
            {k === "journal" && <span className="k-plan-line" />}
            {t(`k.plan2.kind.${k}` as TKey)}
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
        <Sec key={b.key} title={dayLabel(b.d)}>
          <div className="k-card flush">
            {b.entries.length === 0 && b.due.length === 0 && b.ms.length === 0 && b.note === undefined && !b.write && !b.review && (
              <div className="k-card-empty">{google || m.sample ? t("m.cal.noEvents") : t("m.cal.connect")}</div>
            )}
            {b.ms.map((x) => (
              <MilestoneRow key={x.key} ms={x} sub={milestoneSub(x, t, projectName(x.projectId))} late={isLate(x, todayS)} onOpen={() => openMilestone(x)} />
            ))}
            {b.entries.map((e) => (
              <EntryRow key={e.key} e={e} settings={settings} marks={marks} now={isSameDay(b.d, today) ? now : b.d < today ? addDays(b.d, 1) : b.d} onOpen={() => e.event && m.openEvent(e.event)} />
            ))}
            {b.due.map((d) => (
              <DueRow key={d.key} item={d} />
            ))}
            {b.note !== undefined && (
              <Item
                lead={<NotebookPen size={18} className="k-plan-quiet" />}
                title={
                  <span className="k-plan-journal">
                    <b>{t("k.mod.journal")}</b>
                    {b.note ? ` · ${b.note}` : ""}
                  </span>
                }
                chevron
                onClick={() => nav.push(() => <JournalDayPage day={b.key} />)}
              />
            )}
            {b.write && <Item tone="tint" lead={<PenLine size={18} />} title={t("k.plan2.journal.write")} onClick={() => nav.push(() => <JournalEditor day={b.key} />)} />}
            {b.review && <ReviewRow key={week} week={week} onOpen={openWeek} />}
          </div>
        </Sec>
      ))}
    </>
  );
}

/** The week's review, at the end of the week: one line that says whether it is written. */
function ReviewRow({ week, onOpen }: { week: string; onOpen: () => void }) {
  const { t } = useI18n();
  const { data } = useLoad(weeklyKey(week), () => api.weeklyRead(week));
  const line = data && data.trim() ? preview(data) || t("k.plan2.weekly.written") : t("k.plan2.weekly.sub");
  return (
    <Item
      lead={<CalendarRange size={18} className="k-plan-quiet" />}
      title={
        <span className="k-plan-journal">
          <b>{t("k.plan2.weekly")}</b>
          {` · ${line}`}
        </span>
      }
      chevron
      onClick={onOpen}
    />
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
