import { useMemo, useState } from "react";
import { FlaskConical, GitCompare, Plus, X } from "lucide-react";
import { EXP_STATUSES } from "../../lib/notebook";
import type { Experiment, NotePage } from "../../lib/types";
import { useI18n } from "../../i18n";
import { EXP_LABEL } from "./ProjectNotebook";

type SortKey = "date" | "title" | "status" | string;

export function ProjectExperiments({
  pages,
  onOpen,
  onNew,
}: {
  pages: NotePage[];
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Experiment["status"] | "">("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "date", desc: true });
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);

  const exps = pages.filter((p) => p.type === "experiment" && p.exp);
  const paramKeys = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of exps) for (const k of Object.keys(p.exp!.params)) count.set(k, (count.get(k) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
  }, [exps]);
  const parentTitle = (p: NotePage) => pages.find((x) => x.id === p.parent)?.title ?? "";

  const s = q.trim().toLowerCase();
  const rows = exps
    .filter((p) => !status || p.exp!.status === status)
    .filter((p) => !s || `${p.title} ${p.exp!.goal} ${p.exp!.result} ${p.exp!.conclusion} ${Object.entries(p.exp!.params).flat().join(" ")} ${parentTitle(p)}`.toLowerCase().includes(s))
    .sort((a, b) => {
      const val = (p: NotePage) =>
        sort.key === "date" ? p.exp!.date : sort.key === "title" ? p.title : sort.key === "status" ? p.exp!.status : p.exp!.params[sort.key] ?? "";
      const x = val(a);
      const y = val(b);
      const nx = Number(x);
      const ny = Number(y);
      const c = x !== "" && y !== "" && isFinite(nx) && isFinite(ny) ? nx - ny : String(x).localeCompare(String(y));
      return sort.desc ? -c : c;
    });

  const th = (key: SortKey, label: string) => (
    <th onClick={() => setSort((o) => ({ key, desc: o.key === key ? !o.desc : key === "date" }))} className={sort.key === key ? "sorted" : ""}>
      {label} {sort.key === key ? (sort.desc ? "↓" : "↑") : ""}
    </th>
  );

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? [...p.slice(1), id] : [...p, id]));
  const chosen = exps.filter((p) => picked.includes(p.id));
  const counts = EXP_STATUSES.map((st) => [st, exps.filter((p) => p.exp!.status === st).length] as const);

  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <FlaskConical size={15} /> {t("exp.title")}
          </h3>
          <span className="spacer" />
          <button className="btn small" disabled={picked.length < 2} onClick={() => setCompare(true)}>
            <GitCompare size={13} /> {t("exp.compare", { n: picked.length })}
          </button>
          <button className="btn small primary" onClick={onNew}>
            <Plus size={13} /> {t("exp.new")}
          </button>
        </div>
        <div className="exp-filters">
          <div className="segmented">
            <button className={status === "" ? "on" : ""} onClick={() => setStatus("")}>
              {t("exp.all")} <em>{exps.length}</em>
            </button>
            {counts.map(([st, n]) => (
              <button key={st} className={status === st ? "on" : ""} onClick={() => setStatus(st)}>
                {t(EXP_LABEL[st])} <em>{n}</em>
              </button>
            ))}
          </div>
          <input className="exp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("exp.search")} />
        </div>
        {exps.length === 0 ? (
          <p className="muted small">{t("exp.none")}</p>
        ) : (
          <div className="exp-table-wrap">
            <table className="exp-table">
              <thead>
                <tr>
                  <th />
                  {th("date", t("exp.date"))}
                  {th("title", t("exp.name"))}
                  {th("status", t("exp.status"))}
                  {paramKeys.map((k) => th(k, k))}
                  <th>{t("exp.result")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className={picked.includes(p.id) ? "picked" : ""}>
                    <td>
                      <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
                    </td>
                    <td className="nowrap">{p.exp!.date}</td>
                    <td>
                      <button className="link" onClick={() => onOpen(p.id)}>
                        {p.title || t("nb.untitled")}
                      </button>
                      {parentTitle(p) && <div className="muted small">↳ {parentTitle(p)}</div>}
                    </td>
                    <td>
                      <span className={`exp-pill ${p.exp!.status}`}>{t(EXP_LABEL[p.exp!.status])}</span>
                    </td>
                    {paramKeys.map((k) => (
                      <td key={k} className="mono">
                        {p.exp!.params[k] ?? ""}
                      </td>
                    ))}
                    <td className="exp-result" title={p.exp!.result || p.exp!.conclusion || undefined}>
                      <div className="exp-result-text">{p.exp!.result || p.exp!.conclusion}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {compare && chosen.length >= 2 && (
        <div className="overlay" onMouseDown={() => setCompare(false)}>
          <div className="modal wide" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-title-row">
              <GitCompare size={17} />
              <h2>{t("exp.compareTitle")}</h2>
              <button className="icon-btn" onClick={() => setCompare(false)}>
                <X size={16} />
              </button>
            </div>
            <CompareTable exps={chosen} />
          </div>
        </div>
      )}
    </div>
  );
}

function CompareTable({ exps }: { exps: NotePage[] }) {
  const { t } = useI18n();
  const keys = [...new Set(exps.flatMap((p) => Object.keys(p.exp!.params)))];
  const differs = (vals: string[]) => new Set(vals).size > 1;
  const row = (label: string, vals: string[], mono = false) => (
    <tr key={label} className={differs(vals) ? "diff" : ""}>
      <th>{label}</th>
      {vals.map((v, i) => (
        <td key={i} className={mono ? "mono" : ""}>
          {v || "—"}
        </td>
      ))}
    </tr>
  );
  return (
    <div className="exp-table-wrap">
      <table className="exp-compare">
        <thead>
          <tr>
            <th />
            {exps.map((p) => (
              <th key={p.id}>{p.title || t("nb.untitled")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {row(t("exp.date"), exps.map((p) => p.exp!.date))}
          {row(t("exp.status"), exps.map((p) => t(EXP_LABEL[p.exp!.status])))}
          {row(t("exp.goal"), exps.map((p) => p.exp!.goal))}
          {keys.map((k) => row(k, exps.map((p) => p.exp!.params[k] ?? ""), true))}
          {row(t("exp.data"), exps.map((p) => p.exp!.data), true)}
          {row(t("exp.commit"), exps.map((p) => p.exp!.commit), true)}
          {row(t("exp.result"), exps.map((p) => p.exp!.result))}
          {row(t("exp.conclusion"), exps.map((p) => p.exp!.conclusion))}
        </tbody>
      </table>
      <p className="muted small">{t("exp.diffHint")}</p>
    </div>
  );
}
