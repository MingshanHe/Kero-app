// One task or experiment of the board: its state, its two days and its text.
// Changes go through the board's plan (usePlan), which writes small patches.
import { AlertTriangle } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api } from "../../lib/api";
import { pagesDir } from "../../lib/notebook";
import { isOverdue, PLAN_STATES, type PlanItem, type PlanState } from "../../lib/plan";
import { cardsDir, today as todayStr } from "../../lib/records";
import type { PlanData } from "../../views/board/usePlan";
import { Markdown } from "../Markdown";
import { useLoad } from "../store";
import { Card, Dot, Empty, Field, Page, Sec, Segmented, Tag } from "../ui";
import { moveTo, usePublishedPlan } from "./store";

export function ItemPage({ itemKey }: { itemKey: string }) {
  const { t } = useI18n();
  const plan = usePublishedPlan();
  const it = plan?.items.find((x) => x.key === itemKey);
  if (!plan || !it)
    return (
      <Page title={t("k.mod.board")}>
        <Empty title={t("k.board.gone")} />
      </Page>
    );
  return <ItemBody plan={plan} it={it} />;
}

function ItemBody({ plan, it }: { plan: PlanData; it: PlanItem }) {
  const { t } = useI18n();
  const task = it.kind === "task";
  const project = plan.projects.find((p) => p.id === it.projectId);
  const late = isOverdue(it, todayStr());
  // The board's data has no texts: read this one from its folder.
  const dir = task ? cardsDir(it.projectId) : pagesDir(it.projectId);
  const text = useLoad(`board.text.${it.key}`, async () => (await api.recordsList(dir)).find((r) => r.id === it.id)?.body ?? "");
  const exp = it.page?.exp;
  const facts = exp
    ? [
        { label: t("exp.goal"), text: exp.goal },
        { label: t("exp.result"), text: exp.result },
        { label: t("exp.conclusion"), text: exp.conclusion },
      ].filter((f) => f.text.trim())
    : [];

  // Keep the two days in order: the one just picked wins.
  const setStart = (v: string) => void plan.setDates(it, v, v && it.end && v > it.end ? v : it.end);
  const setEnd = (v: string) => void plan.setDates(it, v && it.start && v < it.start ? v : it.start, v);

  return (
    <Page title={t(task ? "k.board.task" : "k.board.experiment")}>
      <div className="k-board-item-head">
        <h2>{it.title || t("nb.untitled")}</h2>
        <div className="k-board-item-meta">
          <span className="k-board-proj">
            {project && <Dot color={project.color} />}
            <span>{project?.name}</span>
          </span>
          {late && (
            <Tag tone="danger">
              <AlertTriangle size={12} />
              {t("m.due.overdue")}
            </Tag>
          )}
          {it.failed && <Tag tone="danger">{t("exp.status.failed")}</Tag>}
          {it.labels.map((l) => (
            <Tag key={l}>{l}</Tag>
          ))}
        </div>
      </div>

      <Sec title={t("k.board.state")}>
        <Segmented<PlanState> value={it.state} onChange={(s) => moveTo(plan, it, s)} options={PLAN_STATES.map((s) => ({ id: s, label: t(`plan.state.${s}` as TKey) }))} />
      </Sec>

      <Sec title={t("k.board.dates")}>
        <div className="k-card flush">
          <Field label={t("k.board.start")}>
            <DayInput value={it.start} onChange={setStart} empty={t("k.board.notSet")} />
          </Field>
          <Field label={t(task ? "k.board.due" : "k.board.end")}>
            <DayInput value={it.end} onChange={setEnd} empty={t("k.board.notSet")} />
          </Field>
        </div>
      </Sec>

      {facts.length > 0 && (
        <Sec title={t("k.board.experiment")}>
          <Card>
            {facts.map((f) => (
              <div key={f.label} className="k-board-fact">
                <small>{f.label}</small>
                <p>{f.text}</p>
              </div>
            ))}
          </Card>
        </Sec>
      )}

      {text.data ? (
        <Sec title={t("k.board.text")}>
          <Card>
            <Markdown text={text.data} />
          </Card>
        </Sec>
      ) : null}
    </Page>
  );
}

/** A date field that says "not set" while it is empty (an empty date input shows nothing on the phone). */
function DayInput({ value, onChange, empty }: { value: string; onChange: (v: string) => void; empty: string }) {
  return (
    <span className={`k-board-day${value ? "" : " empty"}`} data-empty={empty}>
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}
