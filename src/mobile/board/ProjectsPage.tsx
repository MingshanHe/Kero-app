// The projects at a glance: what is going on in each, how far it is and its
// next deadline. Tapping one shows the board for that project only.
import { useI18n } from "../../i18n";
import { addDays, daysBetween, isOverdue, parseDay } from "../../lib/plan";
import { today as todayStr } from "../../lib/records";
import { useNav } from "../nav";
import { Card, Dot, Empty, Loading, Page } from "../ui";
import { usePublishedPlan } from "./store";

export function ProjectsPage({ onPick }: { onPick: (projectId: string) => void }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const plan = usePublishedPlan();
  const today = todayStr();
  const recent = addDays(today, -14);

  if (!plan || !plan.loaded)
    return (
      <Page title={t("k.board.projects")}>
        <Loading />
      </Page>
    );

  const rows = plan.projects.map((p) => {
    const items = plan.items.filter((it) => it.projectId === p.id);
    const done = items.filter((it) => it.state === "done");
    // The next day something of the project ends: a task, an experiment or a submission deadline.
    const days = [...items.filter((it) => it.state !== "done" && it.end >= today).map((it) => it.end), ...plan.milestones.filter((x) => x.projectId === p.id && x.day >= today).map((x) => x.day)].sort();
    return {
      p,
      total: items.length,
      doing: items.filter((it) => it.state === "doing").length,
      planned: items.filter((it) => it.state === "plan").length,
      doneRecent: done.filter((it) => !it.doneOn || it.doneOn >= recent).length,
      late: items.filter((it) => isOverdue(it, today)).length,
      next: days[0] ?? "",
      pct: items.length ? Math.round((done.length / items.length) * 100) : 0,
    };
  });

  const nextText = (day: string) => {
    const n = daysBetween(today, day);
    return `${fmt.monthDay(parseDay(day))} · ${n === 0 ? t("m.due.today") : t("m.due.inDays", { n })}`;
  };

  return (
    <Page title={t("k.board.projects")}>
      {rows.length === 0 && <Empty title={t("k.board.noProjectsTitle")} body={t("k.board.noProjects")} />}
      {rows.map(({ p, total, doing, planned, doneRecent, late, next, pct }) => (
        <Card
          key={p.id}
          className="k-board-project"
          onClick={() => {
            onPick(p.id);
            nav.pop();
          }}
        >
          <div className="k-board-project-head">
            <Dot color={p.color} size={10} />
            <span className="k-board-project-name">{p.name}</span>
            {total > 0 && <span className="k-board-project-pct k-num">{pct}%</span>}
          </div>
          {total === 0 ? (
            <div className="k-board-project-line">{t("k.board.projectEmpty")}</div>
          ) : (
            <>
              <div className="k-board-bar">
                <i style={{ width: `${pct}%`, background: p.color }} />
              </div>
              <div className="k-board-project-line">
                {t("k.board.counts", { doing, planned, done: doneRecent })}
                {late > 0 && <span className="late"> · {t("k.board.nLate", { n: late })}</span>}
              </div>
              {next && <div className="k-board-project-line">{t("k.board.nextDeadline", { day: nextText(next) })}</div>}
            </>
          )}
        </Card>
      ))}
    </Page>
  );
}
