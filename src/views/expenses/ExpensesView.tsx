import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, Paperclip, Plus, Receipt, Search, Settings2, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  EXPENSES_DIR,
  PERIODS,
  SETTINGS_FILE,
  STATUSES,
  breakdown,
  defaultSettings,
  docsDone,
  duplicate,
  fromExpense,
  fyLabel,
  loadSettings,
  missingDocs,
  money,
  moneyList,
  newExpense,
  periodRange,
  saveSettings,
  statusLabel,
  toCsv,
  toExpense,
  totals,
  withStatus,
  type Expense,
  type ExpenseSettings,
  type ExpenseStatus,
  type Period,
} from "../../lib/expenses";
import { today } from "../../lib/records";
import type { AppInfo, JumpTarget, Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { ExpenseEditor } from "./ExpenseEditor";
import { ExpenseSettingsModal } from "./ExpenseSettingsModal";
import { PaneResizer } from "../../components/PaneResizer";

const PERIOD_KEY = "kero.expenses.period";
/** Not finished yet: always listed, whatever the period. */
const OUTSTANDING: ExpenseStatus[] = ["draft", "rejected", "submitted", "approved"];
const ORDER: Record<ExpenseStatus, number> = { rejected: 0, draft: 1, submitted: 2, approved: 3, paid: 4, self: 5 };

type Filter = ExpenseStatus | "missing" | null;

/** 报销: lab purchases, their documents and where each one is in the process. */
export function ExpensesView({ info, jump }: { info: AppInfo; jump: JumpTarget | null }) {
  const { t, lang, fmt } = useI18n();
  const [list, setList] = useState<Expense[] | null>(null);
  const [settings, setSettings] = useState<ExpenseSettings>(() => defaultSettings(lang));
  const [projects, setProjects] = useState<Project[]>([]);
  const [period, setPeriodState] = useState<Period>(() => {
    try {
      const v = localStorage.getItem(PERIOD_KEY) as Period | null;
      return v && PERIODS.includes(v) ? v : "fy";
    } catch {
      return "fy";
    }
  });
  const [project, setProject] = useState("");
  const [fund, setFund] = useState("");
  const [filter, setFilter] = useState<Filter>(null);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [claimDraft, setClaimDraft] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const setPeriod = (p: Period) => {
    setPeriodState(p);
    try {
      localStorage.setItem(PERIOD_KEY, p);
    } catch {
      /* ignore */
    }
  };
  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3000);
  };

  // ------------------------------------------------------------ saving (debounced per record)

  const pending = useRef(new Map<string, Expense>());
  const timer = useRef<number | undefined>(undefined);
  const lastWrite = useRef(0);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const items = [...pending.current.values()];
    pending.current.clear();
    for (const e of items) {
      try {
        lastWrite.current = Date.now();
        await api.recordSave(EXPENSES_DIR, fromExpense(e));
      } catch (err) {
        setError(errorText(err));
      }
    }
  }, []);

  const queueSave = useCallback(
    (e: Expense) => {
      pending.current.set(e.id, e);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 500);
    },
    [flush],
  );

  useEffect(() => () => void flush(), [flush]);

  const load = useCallback(() => {
    api
      .recordsList(EXPENSES_DIR)
      .then((rs) => setList(rs.map(toExpense)))
      .catch((e) => {
        setList([]);
        setError(errorText(e));
      });
  }, []);

  useEffect(() => {
    load();
    void loadSettings(lang).then(setSettings);
    api
      .projectsList()
      .then(setProjects)
      .catch(() => {});
    let un: (() => void) | undefined;
    let alive = true;
    api
      .onVaultChanged((paths) => {
        if (!paths.some((p) => p.startsWith(`${EXPENSES_DIR}/`))) return;
        if (paths.includes(SETTINGS_FILE)) void loadSettings(lang).then(setSettings);
        // Our own saves come back as changes too: only reload for edits from elsewhere (sync).
        if (!pending.current.size && Date.now() - lastWrite.current > 3000) load();
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [load, lang]);

  const update = (e: Expense) => {
    setList((xs) => (xs ?? []).map((x) => (x.id === e.id ? e : x)));
    queueSave(e);
  };

  const add = (e: Expense) => {
    setList((xs) => [e, ...(xs ?? [])]);
    queueSave(e);
    setSelected(e.id);
    setFilter(null);
  };

  const remove = async (ids: string[]) => {
    if (!ids.length) return;
    if (!(await api.confirm(ids.length === 1 ? t("exp.deleteConfirm") : t("exp.deleteManyConfirm", { n: ids.length })))) return;
    await flush();
    for (const id of ids) {
      try {
        await api.recordDelete(EXPENSES_DIR, id);
      } catch (e) {
        setError(errorText(e));
      }
    }
    lastWrite.current = Date.now();
    setList((xs) => (xs ?? []).filter((x) => !ids.includes(x.id)));
    setChecked(new Set());
    setSelected((s) => (s && ids.includes(s) ? null : s));
  };

  // Jumps from Today, a project or a mail: "new", "project:<id>" or a record id.
  useEffect(() => {
    if (!jump || jump.kind !== "expense") return;
    if (jump.key === "new") add(newExpense(settings));
    else if (jump.key.startsWith("project:")) {
      setProject(jump.key.slice("project:".length));
      setSelected(null);
    } else if (jump.key === "outstanding") {
      setFilter(null);
      setSelected(null);
    } else {
      setSelected(jump.key);
      // A record made from mail a moment ago may not be listed yet.
      if (list && !list.some((e) => e.id === jump.key)) load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.nonce]);

  // ------------------------------------------------------------ derived

  const projectName = useMemo(() => {
    const m = new Map(projects.map((p) => [p.id, p.name]));
    return (id: string) => (id ? m.get(id) ?? "" : "");
  }, [projects]);

  const range = periodRange(period, settings.fyStart);
  const inPeriod = (e: Expense) => !range || (e.date >= range[0] && e.date <= range[1]);
  const needle = q.trim().toLowerCase();
  const base = (list ?? []).filter(
    (e) =>
      (!project || e.project === project) &&
      (!fund || e.fund === fund) &&
      (!needle || [e.title, e.vendor, e.claim, e.fund, e.notes, projectName(e.project), ...e.items.map((i) => i.name)].some((s) => s.toLowerCase().includes(needle))),
  );
  const outstanding = base.filter((e) => OUTSTANDING.includes(e.status));
  const finished = base.filter((e) => !OUTSTANDING.includes(e.status) && inPeriod(e));
  const scope = [...outstanding, ...finished];
  const periodList = base.filter(inPeriod);
  const periodTotals = totals(periodList);
  const owed = totals(outstanding.filter((e) => e.paidBy === "me"));
  const shown = filter === "missing" ? scope.filter(missingDocs) : filter ? scope.filter((e) => e.status === filter) : scope;
  const countOf = (s: ExpenseStatus) => scope.filter((e) => e.status === s).length;
  const missingCount = scope.filter(missingDocs).length;

  const vendors = useMemo(() => [...new Set((list ?? []).map((e) => e.vendor.trim()).filter(Boolean))].sort(), [list]);
  const funds = useMemo(() => [...new Set([...settings.funds, ...(list ?? []).map((e) => e.fund.trim()).filter(Boolean)])], [list, settings.funds]);

  const periodName = (p: Period) =>
    p === "fy" ? (settings.fyStart === 1 ? t("exp.period.thisYear") : t("exp.period.fy", { fy: fyLabel(settings.fyStart) })) : p === "lastFy" ? (settings.fyStart === 1 ? t("exp.period.lastYear") : t("exp.period.lastFy")) : t(`exp.period.${p}` as TKey);
  const periodOptions = PERIODS.filter((p) => !(settings.fyStart === 1 && p === "year"));

  // Main currency for the progress bar and the breakdowns.
  const mainCurrency = periodTotals.has(settings.currency) || !periodTotals.size ? settings.currency : [...periodTotals.keys()][0];
  const main = periodTotals.get(mainCurrency);

  // Groups: things still in progress first, then finished ones by month.
  const groups: { key: string; label: string; items: Expense[] }[] = [];
  {
    const sortByDate = (a: Expense, b: Expense) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
    const open = shown.filter((e) => OUTSTANDING.includes(e.status)).sort((a, b) => ORDER[a.status] - ORDER[b.status] || sortByDate(a, b));
    const done = shown.filter((e) => !OUTSTANDING.includes(e.status)).sort(sortByDate);
    if (open.length) groups.push({ key: "open", label: t("exp.group.open"), items: open });
    const byMonth = new Map<string, Expense[]>();
    for (const e of done) {
      const k = e.date.slice(0, 7) || "—";
      byMonth.set(k, [...(byMonth.get(k) ?? []), e]);
    }
    for (const [k, items] of byMonth) {
      const [y, m] = k.split("-").map(Number);
      groups.push({ key: k, label: y && m ? fmt.month(new Date(y, m - 1, 1)) : k, items });
    }
  }

  const sel = selected ? (list ?? []).find((e) => e.id === selected) ?? null : null;
  const checkedList = (list ?? []).filter((e) => checked.has(e.id));
  const toggleCheck = (id: string) =>
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const exportCsv = async (rows: Expense[]) => {
    if (!rows.length) return;
    const path = await api.saveAsDialog(t("exp.export"), `kero-expenses-${today()}.csv`);
    if (!path) return;
    try {
      await flush();
      await api.saveTextFile(path, toCsv(rows, t, projectName));
      flash(t("exp.exported", { n: rows.length }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const bulkStatus = (s: ExpenseStatus) => {
    for (const e of checkedList) update(withStatus(e, s));
    flash(t("exp.bulkDone", { n: checkedList.length, status: t(`exp.status.${s}` as TKey) }));
  };

  const bulkClaim = (claim: string) => {
    for (const e of checkedList) update({ ...e, claim });
    setClaimDraft(null);
  };

  const sumOf = (items: Expense[]) => moneyList(totals(items), "total", lang, settings.currency);

  return (
    <div className="exp">
      <header className="exp-head" data-tauri-drag-region>
        <h1>
          <Receipt size={19} /> {t("exp.title")}
        </h1>
        <select className="exp-period" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {periodOptions.map((p) => (
            <option key={p} value={p}>
              {periodName(p)}
            </option>
          ))}
        </select>
        <select value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">{t("exp.allProjects")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {funds.length > 0 && (
          <select value={fund} onChange={(e) => setFund(e.target.value)}>
            <option value="">{t("exp.allFunds")}</option>
            {funds.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        )}
        <div className="exp-search">
          <Search size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("exp.searchPh")} />
        </div>
        <span className="spacer" />
        <button className="icon-btn" title={t("exp.settings")} onClick={() => setSettingsOpen(true)}>
          <Settings2 size={16} />
        </button>
        <button className="btn small ghost" onClick={() => void exportCsv(shown)} disabled={!shown.length}>
          <Download size={14} /> {t("exp.export")}
        </button>
        <button className="btn small primary" onClick={() => add(newExpense(settings, { project }))}>
          <Plus size={14} /> {t("exp.new")}
        </button>
      </header>

      <div className="exp-summary">
        <div className="exp-card owed">
          <span className="label">{t("exp.card.owed")}</span>
          <b>{moneyList(owed, "pending", lang, settings.currency)}</b>
          <span className="muted small">
            {t("exp.card.owedSplit", { a: moneyList(owed, "notSubmitted", lang, settings.currency), b: moneyList(owed, "inProcess", lang, settings.currency) })}
          </span>
        </div>
        <div className="exp-card">
          <span className="label">{t("exp.card.total", { period: periodName(period) })}</span>
          <b>{moneyList(periodTotals, "total", lang, settings.currency)}</b>
          <span className="muted small">{t("exp.card.count", { n: periodList.length })}</span>
        </div>
        <div className="exp-card">
          <span className="label">{t("exp.card.mine")}</span>
          <b>{moneyList(periodTotals, "mine", lang, settings.currency)}</b>
          <span className="muted small">{t("exp.card.received", { amount: moneyList(periodTotals, "received", lang, settings.currency) })}</span>
        </div>
        <div className="exp-card">
          <span className="label">{t("exp.card.self")}</span>
          <b>{moneyList(periodTotals, "selfPaid", lang, settings.currency)}</b>
          <span className="muted small">{t("exp.card.selfHint")}</span>
        </div>
        <div className="exp-card">
          <span className="label">{t("exp.card.lab")}</span>
          <b>{moneyList(periodTotals, "lab", lang, settings.currency)}</b>
          <span className="muted small">{t("exp.card.labHint")}</span>
        </div>
      </div>

      {main && main.mine > 0 && (
        <div className="exp-progress" title={t("exp.progressHint")}>
          <div className="exp-bar">
            {(
              [
                ["received", main.received],
                ["process", main.inProcess],
                ["todo", main.notSubmitted],
                ["self", main.selfPaid],
              ] as const
            ).map(([k, v]) => (v > 0 ? <i key={k} className={`seg ${k}`} style={{ width: `${(v / main.mine) * 100}%` }} /> : null))}
          </div>
          <div className="exp-legend small">
            <span>
              <i className="seg received" /> {t("exp.leg.received")} {money(main.received, mainCurrency, lang)}
            </span>
            <span>
              <i className="seg process" /> {t("exp.leg.process")} {money(main.inProcess, mainCurrency, lang)}
            </span>
            <span>
              <i className="seg todo" /> {t("exp.leg.todo")} {money(main.notSubmitted, mainCurrency, lang)}
            </span>
            <span>
              <i className="seg self" /> {t("exp.leg.self")} {money(main.selfPaid, mainCurrency, lang)}
            </span>
          </div>
        </div>
      )}

      <div className="exp-strip">
        <button className={filter === null ? "on" : ""} onClick={() => setFilter(null)}>
          {t("exp.all")} <em>{scope.length}</em>
        </button>
        {STATUSES.map((s) => (
          <button key={s} className={filter === s ? "on" : ""} onClick={() => setFilter(filter === s ? null : s)}>
            <i className={`exp-dot s-${s}`} /> {t(`exp.status.${s}` as TKey)} <em>{countOf(s)}</em>
          </button>
        ))}
        {missingCount > 0 && (
          <button className={`warn ${filter === "missing" ? "on" : ""}`} onClick={() => setFilter(filter === "missing" ? null : "missing")}>
            <AlertTriangle size={12} /> {t("exp.missing")} <em>{missingCount}</em>
          </button>
        )}
      </div>

      {error && (
        <div className="banner error pre exp-banner">
          <span className="grow">{error}</span>
          <button className="icon-btn tiny" onClick={() => setError(null)}>
            <X size={12} />
          </button>
        </div>
      )}

      <div className="exp-body">
        <section className="exp-list">
          {checked.size > 0 && (
            <div className="exp-bulk">
              <span>{t("exp.selected", { n: checked.size, amount: sumOf(checkedList) })}</span>
              <span className="spacer" />
              <select value="" onChange={(e) => e.target.value && bulkStatus(e.target.value as ExpenseStatus)}>
                <option value="">{t("exp.markAs")}</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`exp.status.${s}` as TKey)}
                  </option>
                ))}
              </select>
              {claimDraft === null ? (
                <button className="btn tiny ghost" onClick={() => setClaimDraft(checkedList[0]?.claim ?? "")}>
                  {t("exp.setClaim")}
                </button>
              ) : (
                <form
                  className="exp-claim-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    bulkClaim(claimDraft.trim());
                  }}
                >
                  <input autoFocus value={claimDraft} placeholder={t("exp.claimPh")} onChange={(e) => setClaimDraft(e.target.value)} />
                  <button className="btn tiny primary">{t("common.save")}</button>
                </form>
              )}
              <button className="icon-btn tiny" title={t("exp.export")} onClick={() => void exportCsv(checkedList)}>
                <Download size={13} />
              </button>
              <button className="icon-btn tiny danger" title={t("common.delete")} onClick={() => void remove([...checked])}>
                <Trash2 size={13} />
              </button>
              <button className="icon-btn tiny" title={t("common.cancel")} onClick={() => setChecked(new Set())}>
                <X size={13} />
              </button>
            </div>
          )}
          {list === null ? (
            <div className="empty-state small-pad muted">{t("common.loading")}</div>
          ) : !list.length ? (
            <div className="empty-state exp-empty">
              <div className="empty-icon">🧾</div>
              <h2>{t("exp.emptyTitle")}</h2>
              <p className="muted">{t("exp.emptyDesc")}</p>
              <button className="btn primary" onClick={() => add(newExpense(settings))}>
                <Plus size={14} /> {t("exp.new")}
              </button>
            </div>
          ) : !shown.length ? (
            <div className="empty-state small-pad muted">{t("exp.noMatch")}</div>
          ) : (
            groups.map((g) => (
              <div key={g.key} className={`exp-group ${g.key === "open" ? "open-group" : ""}`}>
                <div className="exp-group-head">
                  <b>{g.label}</b>
                  <em>{g.items.length}</em>
                  <span className="spacer" />
                  <span className="muted small">{sumOf(g.items)}</span>
                </div>
                {g.items.map((e) => {
                  const pn = projectName(e.project);
                  return (
                    <div key={e.id} className={`exp-row ${selected === e.id ? "selected" : ""}`} onClick={() => setSelected(e.id)}>
                      <input type="checkbox" checked={checked.has(e.id)} onClick={(ev) => ev.stopPropagation()} onChange={() => toggleCheck(e.id)} />
                      <i className={`exp-dot s-${e.status}`} title={statusLabel(e.status, e.paidBy, t)} />
                      <div className="exp-main">
                        <div className="exp-title">{e.title || t("exp.untitled")}</div>
                        <div className="exp-sub">
                          {e.date ? e.date.slice(5).replace("-", "/") : "—"}
                          {e.vendor ? ` · ${e.vendor}` : ""}
                          {pn ? ` · ${pn}` : ""}
                          {e.claim ? ` · #${e.claim}` : ""}
                          {e.paidBy === "lab" && <span className="exp-tag">{t("exp.paidBy.labShort")}</span>}
                        </div>
                      </div>
                      {e.docs.length > 0 && (
                        <span className={`exp-docs ${missingDocs(e) ? "warn" : docsDone(e) === e.docs.length ? "ok" : ""}`} title={t("exp.docsTitle")}>
                          <Paperclip size={11} /> {docsDone(e)}/{e.docs.length}
                        </span>
                      )}
                      <div className="exp-amt">
                        <b>{money(e.amount, e.currency, lang)}</b>
                        <span className={`exp-status s-${e.status}`}>{statusLabel(e.status, e.paidBy, t)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </section>

        <PaneResizer id="expenses-list" min={320} max={900} collapsible={false} />
        <section className="exp-side">
          {sel ? (
            <ExpenseEditor
              key={sel.id}
              expense={sel}
              projects={projects}
              vendors={vendors}
              funds={funds}
              dataDir={info.dataDir ?? ""}
              onChange={update}
              onDelete={() => void remove([sel.id])}
              onDuplicate={() => {
                add(duplicate(sel));
                flash(t("exp.duplicated"));
              }}
              onClose={() => setSelected(null)}
            />
          ) : (
            <Overview list={periodList.filter((e) => e.currency === mainCurrency)} currency={mainCurrency} projectName={projectName} periodLabel={periodName(period)} />
          )}
        </section>
      </div>

      {settingsOpen && (
        <ExpenseSettingsModal
          settings={settings}
          onSave={async (s) => {
            await saveSettings(s);
            setSettings(s);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/** Where the money went in this period: by category, project and budget. */
function Overview({ list, currency, projectName, periodLabel }: { list: Expense[]; currency: string; projectName: (id: string) => string; periodLabel: string }) {
  const { t, lang } = useI18n();
  const parts: { title: string; rows: { key: string; label: string; amount: number; count: number }[] }[] = [
    { title: t("exp.by.category"), rows: breakdown(list, (e) => e.category).map((r) => ({ ...r, label: t(`exp.cat.${r.key}` as TKey) })) },
    { title: t("exp.by.project"), rows: breakdown(list, (e) => e.project).map((r) => ({ ...r, label: projectName(r.key) || t("exp.noProject") })) },
    { title: t("exp.by.fund"), rows: breakdown(list, (e) => e.fund.trim()).map((r) => ({ ...r, label: r.key || t("exp.noFund") })) },
  ];
  return (
    <div className="exp-overview">
      <h3>{t("exp.overview", { period: periodLabel })}</h3>
      {!list.length ? (
        <p className="muted small">{t("exp.overviewEmpty")}</p>
      ) : (
        parts.map((p) => {
          const max = Math.max(1, ...p.rows.map((r) => r.amount));
          return (
            <div key={p.title} className="exp-break">
              <h4>{p.title}</h4>
              {p.rows.slice(0, 8).map((r) => (
                <div key={r.key || "-"} className="exp-break-row">
                  <span className="name" title={r.label}>
                    {r.label}
                  </span>
                  <span className="bar">
                    <i style={{ width: `${(r.amount / max) * 100}%` }} />
                  </span>
                  <span className="amt">{money(r.amount, currency, lang)}</span>
                </div>
              ))}
            </div>
          );
        })
      )}
      <p className="muted small exp-tip">{t("exp.tip")}</p>
    </div>
  );
}
