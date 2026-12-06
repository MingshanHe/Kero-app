// The overview board on the phone: every project's tasks and experiments as
// three swiped columns (planned / in progress / done), filtered by project.
// Tap a card's state to move it on, tap the card for its dates and text.
import "./board.css";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckSquare, ChevronRight, FlaskConical, Folder, Kanban, Plus } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { addDays, isOverdue, PLAN_STATES, type PlanItem, type PlanState } from "../../lib/plan";
import { today as todayStr } from "../../lib/records";
import type { Project } from "../../lib/types";
import { usePlan } from "../../views/board/usePlan";
import type { HubModule } from "../modules";
import { useM } from "../context";
import { useNav, type Nav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Chips, Dot, Empty, IconBtn, Loading, Page, Tag, toast } from "../ui";
import { countDoing, dateText, moveTo, publishPlan, takeChanged } from "./store";
import { ItemPage } from "./ItemPage";
import { ProjectsPage } from "./ProjectsPage";

const NEXT: Record<PlanState, PlanState> = { plan: "doing", doing: "done", done: "plan" };

/** `project`: the project to show first (the Plan tab opens the board on one); all of them otherwise. */
function BoardPage({ project }: { project?: string }) {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const plan = usePlan();
  const [filter, setFilter] = useState(project ?? "all");
  const [allDone, setAllDone] = useState(false);
  const cols = useRef<HTMLDivElement>(null);
  const today = todayStr();

  // The pages pushed over the board read the same plan.
  useEffect(() => {
    publishPlan(plan);
  }, [plan.items, plan.projects, plan.milestones, plan.loaded, plan.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      publishPlan(null);
      if (takeChanged()) invalidate("board.");
    },
    [],
  );

  // The app loaded its data again (a card was added in quick capture, a sync): read the plan again.
  const loadedAt = m.data.loadedAt;
  const seen = useRef(loadedAt);
  const reload = plan.reload;
  useEffect(() => {
    if (seen.current === loadedAt) return;
    seen.current = loadedAt;
    void reload();
  }, [loadedAt, reload]);

  // A change that could not be saved (the board has already put the card back).
  const hasItems = plan.items.length > 0;
  useEffect(() => {
    if (plan.error && hasItems) toast(plan.error);
  }, [plan.error, hasItems]);

  const pid = filter !== "all" && plan.projects.some((p) => p.id === filter) ? filter : "all";
  const shown = useMemo(() => (pid === "all" ? plan.items : plan.items.filter((it) => it.projectId === pid)), [plan.items, pid]);
  const projectOf = (id: string) => plan.projects.find((p) => p.id === id);

  const recent = addDays(today, -14);
  const columns = PLAN_STATES.map((state) => {
    let list = shown.filter((it) => it.state === state);
    if (state === "done" && !allDone) list = list.filter((it) => !it.doneOn || it.doneOn >= recent);
    list.sort((a, b) => (state === "done" ? b.doneOn.localeCompare(a.doneOn) : (a.end || "9999").localeCompare(b.end || "9999") || a.order - b.order));
    return { state, list };
  });
  const count = (s: PlanState) => columns.find((c) => c.state === s)?.list.length ?? 0;
  const olderDone = allDone ? 0 : shown.filter((it) => it.state === "done").length - count("done");
  const doing = count("doing");
  const late = shown.filter((it) => isOverdue(it, today)).length;

  // Open on what is in progress (the middle column), when there is something in it.
  const placed = useRef(false);
  const startOn: PlanState = doing > 0 ? "doing" : "plan";
  const ready = plan.loaded && hasItems;
  useEffect(() => {
    const el = cols.current;
    if (!el || placed.current || !ready) return;
    placed.current = true;
    const col = el.querySelector<HTMLElement>(`[data-state="${startOn}"]`);
    if (col) el.scrollLeft += col.getBoundingClientRect().left - el.getBoundingClientRect().left - (el.clientWidth - col.clientWidth) / 2;
  }, [ready, startOn]);

  const open = plan.items.filter((it) => it.state !== "done");
  const withItems = plan.projects.filter((p) => plan.items.some((it) => it.projectId === p.id));
  const chips: { id: string; label: ReactNode; n?: number }[] = [
    { id: "all", label: t("m.kind.all"), n: open.length },
    ...withItems.map((p) => ({
      id: p.id,
      label: (
        <>
          <Dot color={p.color} />
          {p.name}
        </>
      ),
      n: open.filter((it) => it.projectId === p.id).length,
    })),
  ];

  const advance = (it: PlanItem) => {
    const next = NEXT[it.state];
    moveTo(plan, it, next);
    toast(t("k.board.movedTo", { state: t(`plan.state.${next}` as TKey) }));
  };
  const pick = (projectId: string) => setFilter(projectId);

  return (
    <Page
      title={t("k.mod.board")}
      right={
        <>
          <IconBtn icon={<Folder size={18} />} label={t("k.board.projects")} onClick={() => nav.push(() => <ProjectsPage onPick={pick} />)} />
          <IconBtn tone="tint" icon={<Plus size={20} />} label={t("k.board.add")} onClick={() => m.openCapture("todo")} />
        </>
      }
    >
      {!plan.loaded ? (
        <Loading />
      ) : plan.items.length === 0 ? (
        plan.error ? (
          <Empty icon={<AlertTriangle size={36} />} title={t("k.board.loadFailed")} body={plan.error}>
            <Btn onClick={() => void plan.reload()}>{t("k.board.retry")}</Btn>
          </Empty>
        ) : (
          <Empty icon={<Kanban size={40} />} title={t("k.board.empty")} body={t(plan.projects.length ? "k.board.emptyBody" : "k.board.noProjects")}>
            {plan.projects.length > 0 && (
              <Btn kind="fill" icon={<Plus size={17} />} onClick={() => m.openCapture("todo")}>
                {t("k.board.add")}
              </Btn>
            )}
          </Empty>
        )
      ) : (
        <>
          <div className="k-board-sum">
            <span>{t("k.board.nDoing", { n: doing })}</span>
            {late > 0 && <span className="late"> · {t("k.board.nLate", { n: late })}</span>}
          </div>
          {withItems.length > 1 && <Chips<string> value={pid} options={chips} onChange={setFilter} />}
          <div className="k-cols" ref={cols}>
            {columns.map(({ state, list }) => (
              <div key={state} className="k-col" data-state={state}>
                <div className="k-col-head">
                  <span>{t(`plan.state.${state}` as TKey)}</span>
                  <small className="k-num">{list.length}</small>
                </div>
                {list.length === 0 && <div className="k-card plain k-board-none">{t("k.board.colEmpty")}</div>}
                {list.map((it) => (
                  <PlanCard key={it.key} it={it} project={projectOf(it.projectId)} late={isOverdue(it, today)} onOpen={() => nav.push(() => <ItemPage itemKey={it.key} />)} onAdvance={() => advance(it)} />
                ))}
                {state === "done" && olderDone > 0 && (
                  <button className="k-linkbtn k-board-more" onClick={() => setAllDone(true)}>
                    {t("plan.showOlderDone", { n: olderDone })}
                  </button>
                )}
                {state === "done" && allDone && (
                  <button className="k-linkbtn k-board-more" onClick={() => setAllDone(false)}>
                    {t("plan.onlyRecentDone")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </Page>
  );
}

/** One task or experiment in a column. The pill on the right moves it to the next state. */
function PlanCard({ it, project, late, onOpen, onAdvance }: { it: PlanItem; project: Project | undefined; late: boolean; onOpen: () => void; onAdvance: () => void }) {
  const { t } = useI18n();
  const dates = dateText(it);
  return (
    <div className={`k-card k-board-card${it.state === "done" ? " done" : ""}`} role="button" tabIndex={0} onClick={onOpen}>
      <div className="k-board-card-title">
        {it.kind === "task" ? <CheckSquare size={16} /> : <FlaskConical size={16} />}
        <span>{it.title || t("nb.untitled")}</span>
      </div>
      <div className="k-board-card-foot">
        <div className="k-board-card-info">
          <span className="k-board-proj">
            {project && <Dot color={project.color} />}
            <span>{project?.name}</span>
            {it.failed && <Tag tone="danger">{t("exp.status.failed")}</Tag>}
          </span>
          {dates && (
            <span className={`k-board-date${late ? " late" : ""}`}>
              {late && <AlertTriangle size={13} />}
              {dates}
            </span>
          )}
        </div>
        <button
          className={`k-board-pill ${it.state}`}
          aria-label={t("plan.nextState")}
          onClick={(e) => {
            e.stopPropagation();
            onAdvance();
          }}
        >
          {t(`plan.state.${it.state}` as TKey)}
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

/** Under the hub tile's name: how many things are in progress. */
function Info() {
  const { t } = useI18n();
  const { data } = useLoad("board.doing", countDoing);
  return data ? <>{t("k.board.nDoing", { n: data })}</> : null;
}

/** Open the board, on one project's tasks and experiments when `projectId` is given. */
export function openBoard(nav: Nav, projectId?: string) {
  nav.push(() => <BoardPage project={projectId} />);
}

export const boardModule: HubModule = {
  id: "board",
  icon: Kanban,
  title: "k.mod.board",
  desktop: "board",
  open: (nav) => openBoard(nav),
  Info,
};
