import { useEffect, useMemo, useState } from "react";
import { Radar, CalendarRange, CheckSquare, FlaskConical, GraduationCap, Lightbulb, Play, Receipt, Shuffle, Timer } from "lucide-react";
import { api } from "../lib/api";
import { loadDay, loadMarks, type DayFile, type Marks } from "../lib/radar/model";
import { best, MUST, onRadarDone } from "../lib/radar/run";
import { useLayout } from "../lib/modules";
import { usePlan } from "./board/usePlan";
import { addDays, isOverdue, weekStart } from "../lib/plan";
import { minutesByDay, onSession, sessionsBetween, startFocus, useFocus, mmss, remainingMs } from "../lib/focus";
import { fromIdea, IDEAS_DIR, REVIEWS_DIR, toIdea } from "../lib/notebook";
import { anniversaries, useMarks } from "../lib/marks";
import { EXPENSES_DIR, isPending, moneyList, toExpense, totals as expenseTotals } from "../lib/expenses";
import type { Idea, JumpTarget, ViewId } from "../lib/types";
import { COURSES_DIR, courseTasksDir, sessions as courseSessions, toCourse, toTask, type Course, type CourseTask } from "../lib/courses";
import { pagesDir, toPage } from "../lib/notebook";
import { openActions } from "../lib/meetings";
import { daysUntil } from "../lib/records";
import { useI18n, type TKey } from "../i18n";

const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Research widgets on the Today page: review reminder, focus, new papers, an idea to revisit. */
export function TodayResearch({ go }: { go: (view: ViewId, jump?: { kind: JumpTarget["kind"]; key: string }) => void }) {
  const { t, fmt, lang } = useI18n();
  const focus = useFocus();
  // Parts of modules that are turned off are left out (and paper tracking doesn't run).
  const { isOff } = useLayout();
  const [focusMin, setFocusMin] = useState<{ min: number; n: number } | null>(null);
  const [radar, setRadar] = useState<{ day: DayFile | null; marks: Marks } | null>(null);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [shift, setShift] = useState(0);
  const [reviewDue, setReviewDue] = useState<{ key: string; label: string } | null>(null);
  const today = ymdOf(new Date());
  const [owed, setOwed] = useState<{ todo: number; process: number; rejected: number; amount: string } | null>(null);

  useEffect(() => {
    const load = () =>
      void sessionsBetween(today, today).then((s) => setFocusMin({ min: minutesByDay(s).get(today) ?? 0, n: s.length }));
    load();
    return onSession(load);
  }, [today]);

  useEffect(() => {
    let alive = true;
    // Today's papers from the paper radar (it updates by itself; the card follows).
    const loadRadar = () => void Promise.all([loadDay(today), loadMarks()]).then(([day, marks]) => alive && setRadar({ day, marks }));
    if (!isOff("library")) loadRadar();
    const unRadar = onRadarDone(loadRadar);
    api
      .recordsList(IDEAS_DIR)
      .then((rs) => alive && setIdeas(rs.map(toIdea)))
      .catch(() => {});
    // Reimbursements still waiting (yours, not paid back yet).
    api
      .recordsList(EXPENSES_DIR)
      .then((rs) => {
        const out = rs.map(toExpense).filter(isPending);
        if (!alive || !out.length) return;
        setOwed({
          todo: out.filter((e) => e.status === "draft").length,
          process: out.filter((e) => e.status === "submitted" || e.status === "approved").length,
          rejected: out.filter((e) => e.status === "rejected").length,
          amount: moneyList(expenseTotals(out), "pending", lang, out[0].currency),
        });
      })
      .catch(() => {});
    // Month-end (or first days of the next month): offer the monthly review.
    const d = new Date();
    const target = d.getDate() >= 25 ? d : d.getDate() <= 3 ? new Date(d.getFullYear(), d.getMonth() - 1, 1) : null;
    if (target) {
      const key = `${target.getFullYear()}-${pad(target.getMonth() + 1)}`;
      api
        .recordsList(REVIEWS_DIR)
        .then((rs) => alive && !rs.some((r) => r.id === key && r.body.trim()) && setReviewDue({ key, label: fmt.month(target) }))
        .catch(() => {});
    }
    return () => {
      alive = false;
      unRadar();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One idea a day that hasn't been touched for a week (spark / think).
  const resurfaced = useMemo(() => {
    const week = Date.now() - 7 * 86400_000;
    const pool = ideas.filter((i) => (i.status === "spark" || i.status === "think") && new Date(i.updatedAt || i.createdAt).getTime() < week);
    const list = pool.length ? pool : ideas.filter((i) => i.status === "spark" || i.status === "think");
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a.id.localeCompare(b.id));
    return sorted[(hash(today) + shift) % sorted.length];
  }, [ideas, today, shift]);

  const shelve = async (i: Idea) => {
    const next = { ...i, status: "shelved" as const, updatedAt: new Date().toISOString() };
    setIdeas((xs) => xs.map((x) => (x.id === i.id ? next : x)));
    await api.recordSave(IDEAS_DIR, fromIdea(next)).catch(() => {});
  };

  // Classes today, coursework due soon, and meeting action items due soon.
  const [classes, setClasses] = useState<{ course: Course; start: string; end: string; room: string; n: number }[]>([]);
  const [coursework, setCoursework] = useState<{ course: Course; task: CourseTask }[]>([]);
  const [actions, setActions] = useState<{ pid: string; page: string; title: string; text: string; due: string }[]>([]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const courses = (await api.recordsList(COURSES_DIR).catch(() => [])).map(toCourse).filter((c) => !c.archived);
      const todays = courses.flatMap((c) => courseSessions(c).filter((x) => x.date === today).map((x) => ({ course: c, start: x.slot.start, end: x.slot.end, room: x.slot.room, n: x.n })));
      const work = (
        await Promise.all(
          courses.map(async (c) => (await api.recordsList(courseTasksDir(c.id)).catch(() => [])).map(toTask).map((task) => ({ course: c, task }))),
        )
      )
        .flat()
        .filter(({ task }) => (task.status === "todo" || task.status === "doing") && task.due && (daysUntil(task.due) ?? 99) <= 7)
        .sort((a, b) => a.task.due.localeCompare(b.task.due));
      const projects = (await api.projectsList().catch(() => [])).filter((p) => !p.archived);
      const acts = (
        await Promise.all(
          projects.map(async (p) => openActions((await api.recordsList(pagesDir(p.id)).catch(() => [])).map(toPage)).map((x) => ({ pid: p.id, page: x.page.id, title: x.page.title, text: x.action.text, due: x.action.due }))),
        )
      )
        .flat()
        .filter((x) => x.due && (daysUntil(x.due) ?? 99) <= 3)
        .sort((a, b) => a.due.localeCompare(b.due));
      if (!alive) return;
      setClasses(todays.sort((a, b) => a.start.localeCompare(b.start)));
      setCoursework(work);
      setActions(acts);
    })();
    return () => {
      alive = false;
    };
  }, [today]);

  const running = focus.phase !== "idle";
  const { marks } = useMarks();
  const annis = useMemo(() => (isOff("journal") ? [] : anniversaries(marks, new Date(), 7)), [marks, isOff]);
  const showClasses = isOff("courses") ? [] : classes;
  const showWork = isOff("courses") ? [] : coursework;
  const showActions = isOff("projects") ? [] : actions;
  // This week's plan: in progress, starting today, or due by Sunday (all projects).
  const plan = usePlan(!isOff("projects"));
  const weekEnd = addDays(weekStart(today), 6);
  const week = plan.items
    .filter((it) => it.state === "doing" || (it.state === "plan" && ((it.start && it.start <= today) || (it.end && it.end <= weekEnd))))
    .sort((a, b) => (a.end || "9999").localeCompare(b.end || "9999"))
    .slice(0, 6);

  return (
    <>
      {annis.length > 0 && (
        <div className="anniversaries">
          {annis.map((a) => (
            <button key={`${a.date}-${a.inDays}`} className={`anniversary ${a.inDays === 0 ? "today" : ""}`} onClick={() => go("journal", { kind: "journal", key: a.date })}>
              <span className="anni-emoji">{a.mark.emoji}</span>
              <span className="grow">
                <b>{a.inDays === 0 ? t("mark.todayYears", { n: a.years }) : t("mark.inDays", { d: a.inDays, n: a.years })}</b>
                {a.mark.label ? ` · ${a.mark.label}` : ""}
              </span>
              <span className="muted small">{a.date}</span>
            </button>
          ))}
        </div>
      )}
      {owed && !isOff("expenses") && (
        <div className="banner info exp-today">
          <Receipt size={15} />
          <span className="grow">
            {t("exp.todayOwed", { amount: owed.amount })}
            {owed.todo > 0 && ` · ${t("exp.todayTodo", { n: owed.todo })}`}
            {owed.process > 0 && ` · ${t("exp.todayProcess", { n: owed.process })}`}
            {owed.rejected > 0 && <b className="exp-today-rej"> · {t("exp.todayRejected", { n: owed.rejected })}</b>}
          </span>
          <button className="btn small" onClick={() => go("expenses", { kind: "expense", key: "outstanding" })}>
            {t("today.open")}
          </button>
        </div>
      )}
      {reviewDue && !isOff("journal") && (
        <div className="banner info review-due">
          <CalendarRange size={15} />
          <span className="grow">{t("today.reviewDue", { month: reviewDue.label })}</span>
          <button className="btn small primary" onClick={() => go("journal", { kind: "review", key: reviewDue.key })}>
            {t("today.reviewOpen")}
          </button>
          <button className="icon-btn" onClick={() => setReviewDue(null)}>
            ×
          </button>
        </div>
      )}
      {(showClasses.length > 0 || showWork.length > 0 || showActions.length > 0) && (
        <section className="card today-courses">
          <div className="card-head">
            <h3>
              <GraduationCap size={15} /> {t("today.classes")}
            </h3>
          </div>
          {showClasses.map((c) => (
            <button key={`${c.course.id}-${c.start}`} className="today-row today-class" onClick={() => go("courses", { kind: "course", key: c.course.id })}>
              <i style={{ background: c.course.color }} />
              <b>
                {c.start}–{c.end}
              </b>
              <span className="grow ellipsis">
                {c.course.name} · {t("course.lecture", { n: c.n })}
              </span>
              {c.room && <span className="muted small">{c.room}</span>}
            </button>
          ))}
          {showWork.map(({ course, task }) => {
            const n = daysUntil(task.due) ?? 0;
            return (
              <button key={task.id} className="today-row" onClick={() => go("courses", { kind: "course", key: course.id })}>
                <span className={`task-kind ${task.kind}`}>{t(`course.kind.${task.kind}` as TKey)}</span>
                <span className="grow ellipsis">
                  {course.name}: {task.title}
                </span>
                <span className={`due ${n < 0 ? "overdue" : n <= 2 ? "soon" : ""}`}>{n < 0 ? t("sub.overdue", { n: -n }) : n === 0 ? t("sub.dueToday") : t("sub.dueIn", { n })}</span>
              </button>
            );
          })}
          {showActions.map((a) => {
            const n = daysUntil(a.due) ?? 0;
            return (
              <button key={`${a.page}-${a.text}`} className="today-row" onClick={() => go("projects", { kind: "page", key: `${a.pid}/${a.page}` })}>
                <span className="task-kind">{t("meet.actions")}</span>
                <span className="grow ellipsis">
                  {a.text} <span className="muted small">· {a.title}</span>
                </span>
                <span className={`due ${n < 0 ? "overdue" : n <= 1 ? "soon" : ""}`}>{n < 0 ? t("sub.overdue", { n: -n }) : n === 0 ? t("sub.dueToday") : t("sub.dueIn", { n })}</span>
              </button>
            );
          })}
        </section>
      )}
      <div className="today-grid today-research">
        <section className="card">
          <div className="card-head">
            <h3>
              <Timer size={15} /> {t("today.focus")}
            </h3>
          </div>
          <div className="today-focus">
            <div>
              <b className="big-num">{focusMin?.min ?? 0}</b> <span className="muted small">min</span>
              <div className="muted small">{t("today.focusSessions", { n: focusMin?.n ?? 0 })}</div>
            </div>
            <span className="spacer" />
            {running ? (
              <span className="chip on">
                {focus.phase === "focus" ? "🍅" : "☕"} {mmss(remainingMs(focus))}
              </span>
            ) : (
              <button className="btn small primary" onClick={() => startFocus()}>
                <Play size={13} /> {t("focus.startN", { n: focus.config.focusMin })}
              </button>
            )}
          </div>
        </section>

        {!isOff("library") && (
        <section className="card">
          <div className="card-head">
            <h3>
              <Radar size={15} /> {t("radar.todayCard")}
            </h3>
            <span className="spacer" />
            <button className="link" onClick={() => go("library", { kind: "feeds", key: "" })}>
              {t("today.open")}
            </button>
          </div>
          {radar === null ? null : !radar.day || radar.day.papers.length === 0 ? (
            <p className="muted small">{t("radar.todayNone")}</p>
          ) : (
            (() => {
              const top = radar.day.papers.filter((p) => !radar.marks[p.key]).sort((a, b) => best(b) - best(a));
              const must = top.filter((p) => best(p) >= MUST);
              return (
                <>
                  <p className="small">{t("radar.todayN", { must: must.length, n: radar.day.papers.length })}</p>
                  {(must.length ? must : top).slice(0, 4).map((p) => (
                    <div className="today-row" key={p.key} title={p.sum || p.title}>
                      <span className="grow ellipsis">{p.title}</span>
                      <span className="muted small">{best(p).toFixed(1)}</span>
                    </div>
                  ))}
                </>
              );
            })()
          )}
        </section>
        )}

        {!isOff("projects") && week.length > 0 && (
          <section className="card today-week">
            <div className="card-head">
              <h3>
                <CalendarRange size={15} /> {t("plan.thisWeek")}
              </h3>
              <span className="spacer" />
              <button className="link" onClick={() => go(isOff("board") ? "projects" : "board")}>
                {t("today.open")}
              </button>
            </div>
            {week.map((it) => {
              const late = isOverdue(it, today);
              return (
                <button
                  key={it.key}
                  className="today-row"
                  onClick={() => go("projects", it.kind === "task" ? { kind: "card", key: `${it.projectId}/${it.id}` } : { kind: "page", key: `${it.projectId}/${it.id}` })}
                >
                  {it.kind === "task" ? <CheckSquare size={13} /> : <FlaskConical size={13} />}
                  <span className="grow ellipsis">{it.title}</span>
                  <span className={`due ${late ? "overdue" : it.state === "doing" ? "" : "soon"}`}>{it.state === "doing" ? t("plan.state.doing") : it.end ? it.end.slice(5) : t("plan.startsToday")}</span>
                </button>
              );
            })}
          </section>
        )}

        {!isOff("ideas") && (
        <section className="card">
          <div className="card-head">
            <h3>
              <Lightbulb size={15} /> {t("today.idea")}
            </h3>
            <span className="spacer" />
            <button className="link" onClick={() => go("ideas")}>
              {t("today.open")}
            </button>
          </div>
          {resurfaced ? (
            <div className="today-idea">
              <button className="link idea-title" onClick={() => go("ideas", { kind: "idea", key: resurfaced.id })}>
                {resurfaced.title || resurfaced.body.slice(0, 60)}
              </button>
              {resurfaced.body && <p className="muted small clamp3">{resurfaced.body.replace(/[#>*`[\]()]/g, "").slice(0, 220)}</p>}
              <div className="row gap">
                <button className="btn tiny" onClick={() => go("ideas", { kind: "idea", key: resurfaced.id })}>
                  {t("today.ideaThink")}
                </button>
                <button className="btn tiny ghost" onClick={() => void shelve(resurfaced)}>
                  {t("today.ideaShelve")}
                </button>
                <button className="icon-btn" title={t("today.ideaAnother")} onClick={() => setShift((s) => s + 1)}>
                  <Shuffle size={13} />
                </button>
              </div>
            </div>
          ) : (
            <p className="muted small">{t("today.noIdeas")}</p>
          )}
        </section>
        )}
      </div>
    </>
  );
}
