// To-dos and deadlines from every corner of the data folder: submissions,
// course assignments, board cards and meeting action items.
import { useMemo, useState } from "react";
import { CircleCheckBig } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { useM } from "./context";
import { dueGroup, type DueGroup, type DueKind } from "./data";
import { DueRow } from "./rows";
import { Empty, LargeTitle, Section } from "./ui";
import { SampleBanner } from "./Today";

type Filter = "all" | DueKind;
const FILTERS: Filter[] = ["all", "submission", "assignment", "card", "action"];
const GROUPS: DueGroup[] = ["overdue", "today", "tomorrow", "week", "later"];

export function TodoScreen() {
  const { t } = useI18n();
  const m = useM();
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
    </div>
  );
}
