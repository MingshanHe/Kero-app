// The overview board: a command center with the numbers of everything (the first tab), every task
// and experiment of all projects as planned / in progress / done, and the same on a timeline.
// Filters by project, type, label, time; drag between columns to change the state, drag bars on
// the timeline to plan by day.
import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AlertTriangle, CalendarRange, CheckSquare, FlaskConical, Gauge, KanbanSquare, Loader2, RefreshCw } from "lucide-react";
import type { JumpTarget, ViewId } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { addDays, dayStr, isOverdue, parseDay, PLAN_STATES, weekStart, type PlanItem, type PlanState } from "../../lib/plan";
import { today as todayStr } from "../../lib/records";
import { useLayout } from "../../lib/modules";
import { usePlan } from "./usePlan";
import { Timeline } from "./Timeline";
import { CommandCenter } from "./CommandCenter";
import { useFocusMode } from "../../components/FocusMode";

type Tab = "cc" | "board" | "timeline";
type Kind = "all" | "task" | "experiment";
type Range = "all" | "week" | "month";

interface Filters {
  tab: Tab;
  projects: string[];
  kind: Kind;
  label: string;
  range: Range;
  overdue: boolean;
  allDone: boolean;
  /** The command center was shown once (it opens first after the update that brought it). */
  cc?: boolean;
}

const KEY = "kero.board";
const DEFAULTS: Filters = { tab: "cc", projects: [], kind: "all", label: "", range: "all", overdue: false, allDone: false, cc: true };

function readFilters(): Filters {
  try {
    const f: Filters = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
    return f.cc ? f : { ...f, tab: "cc", cc: true };
  } catch {
    return DEFAULTS;
  }
}

export function BoardView({ onGo }: { onGo: (v: ViewId, jump?: { kind: JumpTarget["kind"]; key: string }) => void }) {
  const { t } = useI18n();
  const { isOff } = useLayout();
  const plan = usePlan(!isOff("projects"));
  const { focus: wall } = useFocusMode();
  const [f, setF] = useState<Filters>(readFilters);
  const [drag, setDrag] = useState<{ key: string; over: PlanState | null } | null>(null);
  const today = todayStr();

  const set = (patch: Partial<Filters>) =>
    setF((cur) => {
      const next = { ...cur, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });

  // Projects that went away (deleted, archived) don't stay selected.
  useEffect(() => {
    if (plan.loaded && f.projects.some((id) => !plan.projects.some((p) => p.id === id))) set({ projects: f.projects.filter((id) => plan.projects.some((p) => p.id === id)) });
  }, [plan.loaded, plan.projects]); // eslint-disable-line react-hooks/exhaustive-deps

  const labels = useMemo(() => [...new Set(plan.items.flatMap((it) => it.labels))].sort(), [plan.items]);

  const shown = useMemo(() => {
    const d = parseDay(today);
    const [lo, hi] =
      f.range === "week"
        ? [weekStart(today), addDays(weekStart(today), 6)]
        : f.range === "month"
          ? [dayStr(new Date(d.getFullYear(), d.getMonth(), 1)), dayStr(new Date(d.getFullYear(), d.getMonth() + 1, 0))]
          : ["", ""];
    return plan.items.filter((it) => {
      if (f.projects.length && !f.projects.includes(it.projectId)) return false;
      if (f.kind !== "all" && it.kind !== f.kind) return false;
      if (f.label && !it.labels.includes(f.label)) return false;
      if (f.overdue && !isOverdue(it, today)) return false;
      if (lo) {
        // In the range: its dates overlap the range (things without dates only while not done).
        const a = it.start || it.end;
        const b = it.end || it.start;
        if (a ? b < lo || a > hi : it.state === "done") return false;
      }
      return true;
    });
  }, [plan.items, f, today]);

  const open = (it: PlanItem) => onGo("projects", it.kind === "task" ? { kind: "card", key: `${it.projectId}/${it.id}` } : { kind: "page", key: `${it.projectId}/${it.id}` });
  const projectOf = (id: string) => plan.projects.find((p) => p.id === id);
  const recentDone = addDays(today, -14);

  const columns = PLAN_STATES.map((s) => {
    let list = shown.filter((it) => it.state === s);
    if (s === "done" && !f.allDone) list = list.filter((it) => !it.doneOn || it.doneOn >= recentDone);
    list.sort((a, b) => (s === "done" ? b.doneOn.localeCompare(a.doneOn) : (a.end || "9999").localeCompare(b.end || "9999") || a.order - b.order));
    return { state: s, list };
  });
  const hiddenDone = shown.filter((it) => it.state === "done").length - columns[2].list.length;

  const startDrag = (e: ReactPointerEvent, it: PlanItem) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let over: PlanState | null = null;
    let active = false;
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      active = true;
      const col = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-plan-col]");
      over = (col?.dataset.planCol as PlanState | undefined) ?? null;
      setDrag({ key: it.key, over });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDrag(null);
      if (!active) open(it);
      else if (over && over !== it.state) void plan.setState(it, over);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const dateText = (it: PlanItem) => {
    const a = it.start ? it.start.slice(5) : "";
    const b = it.end ? it.end.slice(5) : "";
    return a && b && a !== b ? `${a} → ${b}` : a || b;
  };

  return (
    <div className={`board-view ${f.tab === "cc" ? "is-cc" : ""} ${f.tab === "cc" && wall ? "cc-wall" : ""}`}>
      <header className="page-head" data-tauri-drag-region>
        <h1>{t("nav.board")}</h1>
        <div className="seg small fit board-tabs">
          <button className={f.tab === "cc" ? "on" : ""} onClick={() => set({ tab: "cc" })}>
            <Gauge size={13} /> {t("cc.tab")}
          </button>
          <button className={f.tab === "board" ? "on" : ""} onClick={() => set({ tab: "board" })}>
            <KanbanSquare size={13} /> {t("plan.tab.board")}
          </button>
          <button className={f.tab === "timeline" ? "on" : ""} onClick={() => set({ tab: "timeline" })}>
            <CalendarRange size={13} /> {t("plan.tab.timeline")}
          </button>
        </div>
        <span className="spacer" />
        {f.tab !== "cc" && (
          <button className="icon-btn" onClick={() => void plan.reload()} title={t("common.refresh")}>
            {plan.loaded ? <RefreshCw size={16} /> : <Loader2 size={16} className="spin" />}
          </button>
        )}
      </header>
      <div className="board-filters" hidden={f.tab === "cc"}>
        <div className="board-projects">
          {plan.projects.map((p) => {
            const on = f.projects.includes(p.id);
            return (
              <button
                key={p.id}
                className={`chip ${on ? "on" : ""}`}
                onClick={() => set({ projects: on ? f.projects.filter((x) => x !== p.id) : [...f.projects, p.id] })}
              >
                <i className="acct-dot" style={{ background: p.color }} /> {p.name}
              </button>
            );
          })}
        </div>
        <span className="grow" />
        <select value={f.kind} onChange={(e) => set({ kind: e.target.value as Kind })}>
          <option value="all">{t("plan.kind.all")}</option>
          <option value="task">{t("plan.kind.task")}</option>
          <option value="experiment">{t("plan.kind.experiment")}</option>
        </select>
        {labels.length > 0 && (
          <select value={f.label} onChange={(e) => set({ label: e.target.value })}>
            <option value="">{t("plan.anyLabel")}</option>
            {labels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        )}
        <select value={f.range} onChange={(e) => set({ range: e.target.value as Range })}>
          <option value="all">{t("plan.range.all")}</option>
          <option value="week">{t("plan.range.week")}</option>
          <option value="month">{t("plan.range.month")}</option>
        </select>
        <label className="check">
          <input type="checkbox" checked={f.overdue} onChange={(e) => set({ overdue: e.target.checked })} /> {t("plan.overdueOnly")}
        </label>
      </div>
      {plan.error && <div className="banner error pre board-banner">{plan.error}</div>}
      {f.tab === "cc" ? (
        <CommandCenter plan={plan} onGo={onGo} onOpen={open} onOverdue={() => set({ tab: "board", overdue: true })} />
      ) : isOff("projects") ? (
        <p className="muted board-empty">{t("plan.projectsOff")}</p>
      ) : plan.loaded && plan.items.length === 0 ? (
        <p className="muted board-empty">{t("plan.none")}</p>
      ) : f.tab === "board" ? (
        <div className={`plan-board ${drag ? "dragging" : ""}`}>
          {columns.map(({ state, list }) => (
            <div key={state} data-plan-col={state} className={`plan-col ${state} ${drag?.over === state ? "over" : ""}`}>
              <div className="plan-col-head">
                <span>{t(`plan.state.${state}` as TKey)}</span>
                <em>{list.length}</em>
              </div>
              <div className="plan-col-list">
                {list.map((it) => {
                  const p = projectOf(it.projectId);
                  const late = isOverdue(it, today);
                  return (
                    <div
                      key={it.key}
                      className={`plan-card ${drag?.key === it.key ? "dragging" : ""} ${it.failed ? "failed" : ""}`}
                      style={{ borderLeftColor: p?.color }}
                      onPointerDown={(e) => startDrag(e, it)}
                    >
                      <div className="plan-card-title">
                        {it.kind === "task" ? <CheckSquare size={13} /> : <FlaskConical size={13} />}
                        <span>{it.title || t("nb.untitled")}</span>
                      </div>
                      <div className="plan-card-meta">
                        <span className="muted small ellipsis">{p?.name}</span>
                        {it.failed && <span className="plan-tag failed">{t("exp.status.failed")}</span>}
                        {dateText(it) && (
                          <span className={`plan-date ${late ? "late" : ""}`}>
                            {late && <AlertTriangle size={11} />} {dateText(it)}
                          </span>
                        )}
                      </div>
                      {it.labels.length > 0 && (
                        <div className="plan-card-labels">
                          {it.labels.slice(0, 3).map((l) => (
                            <span key={l} className="tag">
                              {l}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {state === "done" && hiddenDone > 0 && (
                  <button className="link small" onClick={() => set({ allDone: true })}>
                    {t("plan.showOlderDone", { n: hiddenDone })}
                  </button>
                )}
                {state === "done" && f.allDone && (
                  <button className="link small" onClick={() => set({ allDone: false })}>
                    {t("plan.onlyRecentDone")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="board-timeline">
          <Timeline items={shown} projects={f.projects.length ? plan.projects.filter((p) => f.projects.includes(p.id)) : plan.projects} milestones={plan.milestones} grouped onDates={plan.setDates} onOpen={open} />
        </div>
      )}
    </div>
  );
}
