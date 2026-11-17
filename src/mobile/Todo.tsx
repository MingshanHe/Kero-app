// To-dos and deadlines from every corner of the data folder: submissions,
// course assignments, board cards and meeting action items.
import { useMemo, useState } from "react";
import { CheckSquare, CircleCheckBig, FlaskConical } from "lucide-react";
import { usePlan } from "../views/board/usePlan";
import { addDays, isOverdue, PLAN_STATES, type PlanItem, type PlanState } from "../lib/plan";
import { today as todayStr } from "../lib/records";
import { useI18n, type TKey } from "../i18n";
import { useM } from "./context";
import { dueGroup, type DueGroup, type DueKind } from "./data";
import { DueRow } from "./rows";
import { Empty, LargeTitle, Section, Segmented } from "./ui";
import { SampleBanner } from "./Today";

type Filter = "all" | DueKind;
const FILTERS: Filter[] = ["all", "submission", "assignment", "card", "action"];
const GROUPS: DueGroup[] = ["overdue", "today", "tomorrow", "week", "later"];

/** All projects' tasks and experiments by state (the desktop's overview board, as a list). */
function PlanList() {
  const { t } = useI18n();
  const plan = usePlan();
  const today = todayStr();
  const recent = addDays(today, -14);
  const name = (pid: string) => plan.projects.find((p) => p.id === pid);
  const next: Record<PlanState, PlanState> = { plan: "doing", doing: "done", done: "plan" };
  const order: PlanState[] = ["doing", "plan", "done"];
  if (plan.loaded && plan.items.length === 0) return <Empty icon={<CircleCheckBig size={40} />} title={t("plan.none")} />;
  return (
    <>
      {plan.error && <div className="m-card-empty small m-red">{plan.error}</div>}
      {order
        .filter((s) => PLAN_STATES.includes(s))
        .map((s) => {
          const list = plan.items
            .filter((it) => it.state === s && (s !== "done" || !it.doneOn || it.doneOn >= recent))
            .sort((a, b) => (a.end || "9999").localeCompare(b.end || "9999"));
          if (!list.length) return null;
          return (
            <Section key={s} title={`${t(`plan.state.${s}` as TKey)} · ${list.length}`}>
              {list.map((it: PlanItem) => {
                const p = name(it.projectId);
                const late = isOverdue(it, today);
                return (
                  <div key={it.key} className={`m-due${s === "done" ? " done" : ""}`}>
                    <span className="m-due-icon" style={{ color: p?.color }}>
                      {it.kind === "task" ? <CheckSquare size={18} /> : <FlaskConical size={18} />}
                    </span>
                    <div className="m-due-main">
                      <div className="m-due-title">{it.title}</div>
                      <div className="m-due-sub">
                        <span>
                          {p?.name}
                          {it.start || it.end ? ` · ${[it.start, it.end].filter(Boolean).map((d) => d.slice(5)).join(" → ")}` : ""}
                        </span>
                      </div>
                    </div>
                    <button className={`m-plan-state ${s}${late ? " overdue" : ""}`} onClick={() => void plan.setState(it, next[s])} title={t("plan.nextState")}>
                      {t(`plan.state.${s}` as TKey)}
                    </button>
                  </div>
                );
              })}
            </Section>
          );
        })}
    </>
  );
}

export function TodoScreen() {
  const { t } = useI18n();
  const m = useM();
  const [mode, setMode] = useState<"due" | "state">("due");
  const [filter, setFilter] = useState<Filter>("all");
  const [showNone, setShowNone] = useState(false);
  const now = new Date();
  const items = useMemo(() => m.data.due.filter((d) => filter === "all" || d.kind === filter), [m.data.due, filter]);
  const groups = useMemo(() => {
    const g = new Map<DueGroup, typeof items>();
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
  const doneCount = Object.values(m.doneKeys).filter(Boolean).length;

  return (
    <div className="m-screen">
      <LargeTitle title={t("m.todo.title")} subtitle={doneCount ? t("m.todo.doneNow", { n: doneCount }) : undefined} />
      {m.sample && <SampleBanner />}
      <div className="m-todo-mode">
        <Segmented
          value={mode}
          options={[
            { id: "due", label: t("m.todo.byDate") },
            { id: "state", label: t("m.todo.byState") },
          ]}
          onChange={setMode}
        />
      </div>
      {mode === "state" ? (
        <PlanList />
      ) : (
      <>
      <div className="m-chips">
        {FILTERS.filter((f) => f === "all" || counts[f]).map((f) => (
          <button key={f} className={`m-chip${filter === f ? " on" : ""}`} onClick={() => setFilter(f)}>
            {t(`m.kind.${f}` as TKey)}
            <span className="m-chip-n">{counts[f] ?? 0}</span>
          </button>
        ))}
      </div>
      {items.length === 0 && <Empty icon={<CircleCheckBig size={40} />} title={t("m.todo.empty")} body={m.data.hasContent ? undefined : t("m.todo.emptyHint")} />}
      {GROUPS.map((g) => {
        const list = groups.get(g);
        if (!list?.length) return null;
        return (
          <Section key={g} title={<span className={g === "overdue" ? "m-red" : undefined}>{`${t(`m.due.${g}` as TKey)} · ${list.length}`}</span>}>
            {list.map((d) => (
              <DueRow key={d.key} item={d} />
            ))}
          </Section>
        );
      })}
      {none.length > 0 && (
        <Section
          title={
            <span className="m-section-title-row">
              <span>{`${t("m.due.none")} · ${none.length}`}</span>
              <button className="m-link small" onClick={() => setShowNone((s) => !s)}>
                {showNone ? t("m.hide") : t("m.show")}
              </button>
            </span>
          }
        >
          {showNone ? none.map((d) => <DueRow key={d.key} item={d} />) : <div className="m-card-empty small">{t("m.todo.noneHint")}</div>}
        </Section>
      )}
      </>
      )}
    </div>
  );
}
