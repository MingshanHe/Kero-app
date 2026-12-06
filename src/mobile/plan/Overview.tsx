// Overview: the week at a glance, the milestones ahead, how far each project is
// and the deadlines after this week. A board for planning; Today has the day itself.
import { useMemo, useState } from "react";
import { addDays, isSameDay, startOfISOWeek } from "date-fns";
import { CalendarClock, GraduationCap } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { fromYmd, ymd } from "../../lib/dates";
import { daysBetween } from "../../lib/plan";
import { loadWatch } from "../../lib/watch";
import { openBoard } from "../board";
import { useM } from "../context";
import { CoursePage } from "../courses/Course";
import { dayEntries } from "../data";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { submissionsModule } from "../submissions";
import { SubmissionDetail } from "../submissions/Detail";
import { Dot, Item, List, Note, Sec } from "../ui";
import { dueLabel } from "../widget";
import { byDay, isLate, loadPlan, milestoneSub, milestonesOf, PLAN_KEY, useWeekData, type Milestone } from "./data";
import { Flag, MilestoneRow } from "./marks";
import { WeekPage } from "./WeekPage";

/** How many rows a list shows before "show all". */
const SHORT = 6;

interface Deadline {
  key: string;
  day: string;
  title: string;
  sub: string;
  /** The course of an assignment; "" for a venue of the watch list. */
  courseId: string;
}

export function Overview({ today, onDay }: { today: Date; onDay: (d: Date) => void }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const week0 = startOfISOWeek(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week0, i));
  const todayS = ymd(today);
  const lastS = ymd(days[6]);
  const data = useWeekData(week0);
  const [allMs, setAllMs] = useState(false);
  const [allDl, setAllDl] = useState(false);

  // Loaded after the first paint; the page shows what the app already has until then.
  const plan = useLoad(PLAN_KEY, loadPlan);
  // The key of the submissions module's watch list: one copy for both.
  const watch = useLoad("watchlist", loadWatch);

  const set = plan.data;
  const milestones = useMemo(() => milestonesOf(m.data.submissions, set?.items ?? []), [m.data.submissions, set]);
  const msBy = useMemo(() => byDay(milestones), [milestones]);
  const projectName = (id: string) => m.data.projects.find((p) => p.id === id)?.name ?? "";

  // ------------------------------------------------------------ this week
  const cols = days.map((d) => {
    const key = ymd(d);
    const ms = msBy.get(key) ?? [];
    const dueKeys = new Set(ms.map((x) => x.dueKey));
    const entryKeys = new Set(ms.map((x) => x.entryKey));
    return {
      d,
      key,
      events: dayEntries(data, d).filter((e) => !entryKeys.has(e.key)).length,
      due: m.data.due.filter((x) => x.due === key && !dueKeys.has(x.key)).length,
      flag: ms.length > 0,
    };
  });

  // ------------------------------------------------------------ milestones: late ones first, then by day
  const open = milestones.filter((x) => !x.done);
  const ahead = [...open.filter((x) => isLate(x, todayS)), ...open.filter((x) => !isLate(x, todayS))];
  const openMilestone = (x: Milestone) => (x.submissionId ? nav.push(() => <SubmissionDetail id={x.submissionId} />) : openBoard(nav, x.projectId));

  // ------------------------------------------------------------ projects
  const projects = (set?.projects ?? []).map((p) => {
    const items = (set?.items ?? []).filter((it) => it.projectId === p.id);
    const done = items.filter((it) => it.state === "done").length;
    // The next day something of the project ends: a task, an experiment or a milestone.
    const next = [...items.filter((it) => it.state !== "done" && it.end >= todayS).map((it) => it.end), ...open.filter((x) => x.projectId === p.id && x.day >= todayS).map((x) => x.day)].sort()[0] ?? "";
    return { p, total: items.length, done, doing: items.filter((it) => it.state === "doing").length, next, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
  });

  // ------------------------------------------------------------ deadlines after this week
  // Submissions' deadlines are milestones already; here: assignments and the venues being watched.
  const weekEnd = addDays(week0, 7);
  const deadlines: Deadline[] = [
    ...m.data.due.filter((d) => d.kind === "assignment" && d.due > lastS).map((d) => ({ key: d.key, day: d.due, title: d.title, sub: d.sub, courseId: d.ref.courseId ?? "" })),
    ...(watch.data?.items ?? []).flatMap((it) => {
      const dl = it.deadlines.filter((x) => new Date(x.at) >= weekEnd).sort((a, b) => a.at.localeCompare(b.at))[0];
      return dl ? [{ key: `w|${it.id}|${dl.id}`, day: ymd(new Date(dl.at)), title: `${it.short || it.name}${it.year ? ` ${it.year}` : ""}`, sub: dl.label || t(`watch.kind.${dl.kind}` as TKey), courseId: "" }] : [];
    }),
  ].sort((a, b) => a.day.localeCompare(b.day));

  const more = (n: number, show: () => void) => <Item tone="tint" title={t("k.plan2.showAll", { n })} onClick={show} />;

  return (
    <>
      <Sec title={t("k.plan2.thisWeek")} action={<button onClick={() => nav.push(() => <WeekPage start={ymd(week0)} />)}>{t("k.plan2.weekly")}</button>}>
        <div className="k-card k-plan-glance">
          <div className="k-plan-cols">
            {cols.map((c) => (
              <button key={c.key} className={`k-plan-col${isSameDay(c.d, today) ? " today" : ""}${c.key < todayS ? " past" : ""}`} onClick={() => onDay(c.d)}>
                <span className="k-plan-col-wd">{fmt.weekdayShort(c.d)}</span>
                <b className="k-serif k-num">{c.d.getDate()}</b>
                <span className="k-plan-col-n">
                  {c.events > 0 && (
                    <>
                      <i className="k-plan-dot" />
                      {c.events}
                    </>
                  )}
                </span>
                <span className="k-plan-col-n">
                  {c.due > 0 && (
                    <>
                      <i className="k-plan-ring" />
                      {c.due}
                    </>
                  )}
                </span>
                <span className="k-plan-col-n flag">{c.flag && <Flag size={12} filled />}</span>
              </button>
            ))}
          </div>
          <div className="k-plan-legend">
            <span>
              <i className="k-plan-dot" />
              {t("k.plan2.kind.schedule")}
            </span>
            <span>
              <i className="k-plan-ring" />
              {t("k.plan2.kind.todo")}
            </span>
            <span className="flag">
              <Flag size={11} filled />
              {t("k.plan2.kind.milestone")}
            </span>
          </div>
        </div>
      </Sec>

      {ahead.length > 0 && (
        <Sec title={t("k.plan2.kind.milestone")}>
          <List>
            {(allMs ? ahead : ahead.slice(0, SHORT)).map((x) => (
              <MilestoneRow
                key={x.key}
                ms={x}
                sub={`${fmt.monthDay(fromYmd(x.day))} · ${milestoneSub(x, t, projectName(x.projectId))}`}
                late={isLate(x, todayS)}
                trail={dueLabel(t, daysBetween(todayS, x.day))}
                onOpen={() => openMilestone(x)}
              />
            ))}
            {!allMs && ahead.length > SHORT && more(ahead.length, () => setAllMs(true))}
          </List>
        </Sec>
      )}

      {projects.length > 0 && (
        <Sec title={t("k.plan2.projects")}>
          <div className="k-card flush k-list">
            {projects.map(({ p, total, done, doing, next, pct }) => (
              <button key={p.id} className="k-item tap" onClick={() => openBoard(nav, p.id)}>
                <span className="k-item-main k-plan-proj">
                  <span className="k-plan-proj-head">
                    <Dot color={p.color} />
                    <span className="k-plan-proj-name">{p.name}</span>
                    {total > 0 && <span className="k-plan-proj-pct k-serif k-num">{pct}%</span>}
                  </span>
                  {total > 0 && (
                    <span className="k-plan-bar">
                      <i style={{ width: `${pct}%` }} />
                    </span>
                  )}
                  <span className="k-item-sub">
                    {total === 0
                      ? t("k.board.projectEmpty")
                      : [t("k.plan2.project.line", { done, total, doing }), next ? t("k.plan2.project.next", { day: fmt.monthDay(fromYmd(next)) }) : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Sec>
      )}

      {deadlines.length > 0 && (
        <Sec title={t("k.plan2.deadlines")}>
          <List>
            {(allDl ? deadlines : deadlines.slice(0, SHORT)).map((d) => (
              <Item
                key={d.key}
                lead={d.courseId ? <GraduationCap size={19} /> : <CalendarClock size={19} />}
                title={d.title}
                sub={`${fmt.monthDay(fromYmd(d.day))} · ${d.sub}`}
                value={dueLabel(t, daysBetween(todayS, d.day))}
                chevron
                onClick={() => (d.courseId ? nav.push(() => <CoursePage id={d.courseId} />) : submissionsModule.open(nav))}
              />
            ))}
            {!allDl && deadlines.length > SHORT && more(deadlines.length, () => setAllDl(true))}
          </List>
        </Sec>
      )}

      <Note>{t("k.plan2.ms.note")}</Note>
    </>
  );
}
