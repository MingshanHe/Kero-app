// 招聘 (test): postdoc, PhD, RA … positions, filtered by kind / country / status / deadline, each
// with its details and where you are in applying. Turned on in Settings → General → Labs.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Briefcase, ExternalLink, FlaskConical, Plus, Search, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { daysUntil, newId, today } from "../../lib/records";
import { fromJob, JOB_KINDS, JOB_STATUSES, JOBS_DIR, newJobEntryId, sampleJobs, toJob, type Job, type JobKind, type JobStatus } from "../../lib/jobs";
import type { AppInfo } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { DateField } from "../../components/DateField";
import { TagInput } from "../../components/TagInput";
import { AddToCalendar } from "../../components/AddToCalendar";
import { PaneResizer } from "../../components/PaneResizer";

type KindFilter = "all" | JobKind;
const ACTIVE: JobStatus[] = ["new", "interested", "preparing", "applied", "interview"];

export function JobsView({ info }: { info: AppInfo }) {
  const { t, fmt, lang } = useI18n();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [kind, setKind] = useState<KindFilter>("all");
  const [q, setQ] = useState("");
  const [country, setCountry] = useState("");
  const [status, setStatus] = useState<"" | "active" | JobStatus>("active");
  const [soon, setSoon] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setJobs((await api.recordsList(JOBS_DIR)).map(toJob));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (j: Job) => {
    const next = { ...j, updatedAt: new Date().toISOString() };
    setJobs((js) => (js.some((x) => x.id === j.id) ? js.map((x) => (x.id === j.id ? next : x)) : [...js, next]));
    try {
      await api.recordSave(JOBS_DIR, fromJob(next));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const create = async (init: Partial<Job> = {}) => {
    const now = new Date().toISOString();
    const j: Job = {
      id: newId("jb"),
      title: "",
      kind: kind === "all" ? "postdoc" : kind,
      institution: "",
      group: "",
      city: "",
      country: "",
      fields: [],
      deadline: "",
      start: "",
      duration: "",
      funding: "",
      requirements: "",
      url: "",
      source: "",
      foundAt: today(),
      status: "new",
      history: [{ id: newJobEntryId(), date: today(), status: "new", note: "" }],
      sample: false,
      createdAt: now,
      updatedAt: now,
      body: "",
      ...init,
    };
    await save(j);
    return j;
  };

  const addSamples = async () => {
    for (const s of sampleJobs(lang)) await create({ ...s, history: [{ id: newJobEntryId(), date: today(), status: s.status, note: "" }] });
  };
  const removeSamples = async () => {
    if (!(await api.confirm(t("jobs.removeSamplesConfirm")))) return;
    for (const j of jobs.filter((x) => x.sample)) await api.recordDelete(JOBS_DIR, j.id).catch(() => {});
    setJobs((js) => js.filter((x) => !x.sample));
    setSelectedId(null);
  };
  const remove = async (j: Job) => {
    if (!(await api.confirm(t("jobs.deleteConfirm", { title: j.title || t("jobs.untitled") })))) return;
    await api.recordDelete(JOBS_DIR, j.id).catch((e) => setError(errorText(e)));
    setJobs((js) => js.filter((x) => x.id !== j.id));
    setSelectedId(null);
  };

  const countries = useMemo(() => [...new Set(jobs.map((j) => j.country).filter(Boolean))].sort(), [jobs]);
  const needle = q.trim().toLowerCase();
  const visible = jobs
    .filter((j) => kind === "all" || j.kind === kind)
    .filter((j) => !country || j.country === country)
    .filter((j) => (status === "" ? true : status === "active" ? ACTIVE.includes(j.status) : j.status === status))
    .filter((j) => {
      if (!soon) return true;
      const n = daysUntil(j.deadline);
      return n !== null && n >= 0 && n <= 14;
    })
    .filter((j) => !needle || [j.title, j.institution, j.group, j.city, j.country, j.fields.join(" ")].join(" ").toLowerCase().includes(needle))
    // Open deadlines first (soonest on top), then no deadline, then the ones already closed.
    .sort((a, b) => {
      const rank = (j: Job) => {
        const n = daysUntil(j.deadline);
        return n === null ? 1 : n < 0 ? 2 : 0;
      };
      return rank(a) - rank(b) || (rank(a) === 2 ? b.deadline.localeCompare(a.deadline) : a.deadline.localeCompare(b.deadline)) || b.createdAt.localeCompare(a.createdAt);
    });
  const selected = jobs.find((j) => j.id === selectedId) ?? null;
  const kindCount = (k: KindFilter) => (k === "all" ? jobs.length : jobs.filter((j) => j.kind === k).length);

  const dueLabel = (d: string) => {
    const n = daysUntil(d);
    if (n === null) return "";
    if (n < 0) return t("jobs.closed");
    if (n === 0) return t("jobs.dueToday");
    return t("jobs.dueIn", { n });
  };

  return (
    <div className="subs jobs">
      <section className="subs-main">
        <header className="lib-toolbar" data-tauri-drag-region>
          <h1 className="jobs-title">
            <Briefcase size={17} /> {t("jobs.title")} <em className="beta-badge">{t("jobs.test")}</em>
          </h1>
          <div className="status-filters">
            {(["all", ...JOB_KINDS] as KindFilter[]).map((k) => (
              <button key={k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>
                {k === "all" ? t("jobs.kind.all") : t(`jobs.kind.${k}` as TKey)} <em>{kindCount(k)}</em>
              </button>
            ))}
          </div>
          <span className="spacer" />
          <button className="btn primary" onClick={() => void create().then((j) => setSelectedId(j.id))}>
            <Plus size={15} /> {t("jobs.new")}
          </button>
        </header>
        <div className="jobs-filters">
          <label className="jobs-search">
            <Search size={13} />
            <input value={q} placeholder={t("jobs.searchPh")} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">{t("jobs.allCountries")}</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="active">{t("jobs.status.active")}</option>
            <option value="">{t("jobs.status.all")}</option>
            {JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`jobs.status.${s}` as TKey)}
              </option>
            ))}
          </select>
          <label className="check small">
            <input type="checkbox" checked={soon} onChange={(e) => setSoon(e.target.checked)} /> {t("jobs.soon")}
          </label>
          {jobs.some((j) => j.sample) && (
            <button className="btn tiny ghost" onClick={() => void removeSamples()}>
              {t("jobs.removeSamples")}
            </button>
          )}
        </div>
        {error && (
          <div className="banner error board-banner">
            <span>{error}</span>
            <button className="icon-btn" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        <div className="lib-content">
          <div className="lib-table-wrap">
            {loaded && jobs.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">💼</div>
                <h2>{t("jobs.emptyTitle")}</h2>
                <p className="muted">{t("jobs.emptyDesc")}</p>
                <div className="inline-row">
                  <button className="btn primary" onClick={() => void addSamples()}>
                    <FlaskConical size={15} /> {t("jobs.addSamples")}
                  </button>
                  <button className="btn" onClick={() => void create().then((j) => setSelectedId(j.id))}>
                    <Plus size={15} /> {t("jobs.new")}
                  </button>
                </div>
              </div>
            ) : (
              <table className="lib-table">
                <thead>
                  <tr>
                    <th>{t("jobs.field.title")}</th>
                    <th className="c-venue">{t("jobs.field.where")}</th>
                    <th className="c-status2">{t("jobs.field.status")}</th>
                    <th className="c-deadline">{t("jobs.field.deadline")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((j) => {
                    const n = daysUntil(j.deadline);
                    return (
                      <tr key={j.id} className={j.id === selectedId ? "selected" : ""} onClick={() => setSelectedId(j.id)}>
                        <td>
                          <div className="lib-title">
                            <span className={`job-kind ${j.kind}`}>{t(`jobs.kind.${j.kind}` as TKey)}</span> {j.title || t("jobs.untitled")}
                            {j.sample && <em className="job-sample">{t("jobs.sample")}</em>}
                          </div>
                          <div className="lib-authors">{[j.group, j.fields.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}</div>
                        </td>
                        <td className="c-venue">
                          {j.institution}
                          {(j.city || j.country) && <div className="lib-authors">{[j.city, j.country].filter(Boolean).join(", ")}</div>}
                        </td>
                        <td className="c-status2">
                          <span className={`job-pill ${j.status}`}>{t(`jobs.status.${j.status}` as TKey)}</span>
                        </td>
                        <td className="c-deadline">
                          {j.deadline && (
                            <span className={`due ${n !== null && n < 0 ? "overdue" : n !== null && n <= 7 ? "soon" : ""}`}>
                              {fmt.monthDay(new Date(`${j.deadline}T00:00`))} · {dueLabel(j.deadline)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={4} className="muted small pad">
                        {t("jobs.noMatch")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
          {selected && <PaneResizer id="job-detail" target="next" min={340} max={900} />}
          {selected && <JobDetail key={selected.id} job={selected} info={info} onChange={(j) => void save(j)} onDelete={() => void remove(selected)} onClose={() => setSelectedId(null)} />}
        </div>
      </section>
    </div>
  );
}

function JobDetail({ job, info, onChange, onDelete, onClose }: { job: Job; info: AppInfo; onChange: (j: Job) => void; onDelete: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(job);
  const latest = useRef(job);
  const timer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (JSON.stringify(latest.current) !== JSON.stringify(job)) onChange(latest.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const update = (patch: Partial<Job>, now = false) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    window.clearTimeout(timer.current);
    if (now) onChange(next);
    else timer.current = window.setTimeout(() => onChange(latest.current), 600);
  };
  const setStatus = (status: JobStatus) => {
    if (status === draft.status) return;
    update({ status, history: [...draft.history, { id: newJobEntryId(), date: today(), status, note: "" }] }, true);
  };
  // Newest first; on the same day, the later entry first.
  const hist = draft.history
    .map((h, i) => ({ h, i }))
    .sort((a, b) => b.h.date.localeCompare(a.h.date) || b.i - a.i)
    .map((x) => x.h);
  const field = (key: keyof Job, label: TKey, ph?: string) => (
    <label className="field grow">
      <span>{t(label)}</span>
      <input value={draft[key] as string} placeholder={ph} onChange={(e) => update({ [key]: e.target.value } as Partial<Job>)} />
    </label>
  );

  return (
    <aside className="sub-detail job-detail">
      <div className="pd-actions">
        <select className="sub-status-select" value={draft.status} onChange={(e) => setStatus(e.target.value as JobStatus)}>
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`jobs.status.${s}` as TKey)}
            </option>
          ))}
        </select>
        <select value={draft.kind} onChange={(e) => update({ kind: e.target.value as JobKind }, true)}>
          {JOB_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`jobs.kind.${k}` as TKey)}
            </option>
          ))}
        </select>
        {draft.sample && <em className="job-sample">{t("jobs.sample")}</em>}
        <span className="spacer" />
        {draft.url && (
          <button className="icon-btn" title={t("jobs.openLink")} onClick={() => void api.openUrl(draft.url)}>
            <ExternalLink size={16} />
          </button>
        )}
        <button className="icon-btn danger" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={16} />
        </button>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <textarea className="pd-title" rows={2} value={draft.title} placeholder={t("jobs.untitled")} onChange={(e) => update({ title: e.target.value })} />
      <div className="field-row">
        {field("institution", "jobs.field.institution")}
        {field("group", "jobs.field.group")}
      </div>
      <div className="field-row">
        {field("city", "jobs.field.city")}
        {field("country", "jobs.field.country")}
      </div>
      <div className="field">
        <span>{t("jobs.field.fields")}</span>
        <TagInput values={draft.fields} onChange={(fields) => update({ fields }, true)} placeholder={t("jobs.fieldsPh")} />
      </div>
      <div className="field">
        <span>{t("jobs.field.deadline")}</span>
        <div className="inline-row">
          <DateField value={draft.deadline} onChange={(deadline) => update({ deadline }, true)} />
          <AddToCalendar accounts={info.accounts} title={`${t("jobs.deadlineEvent")}: ${draft.title}${draft.institution ? ` (${draft.institution})` : ""}`} date={draft.deadline} description="Kero" />
        </div>
      </div>
      <div className="field-row">
        <label className="field grow">
          <span>{t("jobs.field.start")}</span>
          <DateField value={draft.start} onChange={(start) => update({ start }, true)} />
        </label>
        {field("duration", "jobs.field.duration")}
      </div>
      <div className="field-row">
        {field("funding", "jobs.field.funding")}
        {field("source", "jobs.field.source")}
      </div>
      {field("url", "jobs.field.url", "https://")}
      <label className="field">
        <span>{t("jobs.field.requirements")}</span>
        <textarea rows={3} value={draft.requirements} onChange={(e) => update({ requirements: e.target.value })} />
      </label>
      <h3 className="sub-section">{t("jobs.timeline")}</h3>
      <ol className="timeline editable job-timeline">
        {hist.map((h) => (
          <li key={h.id}>
            <span className={`job-pill ${h.status}`}>{t(`jobs.status.${h.status}` as TKey)}</span>
            <DateField
              className="timeline-date"
              value={h.date}
              clearable={false}
              live={false}
              onChange={(date) => update({ history: draft.history.map((x) => (x.id === h.id ? { ...x, date } : x)) }, true)}
            />
            <input
              className="timeline-note"
              value={h.note}
              placeholder={t("sub.addNote")}
              onChange={(e) => update({ history: draft.history.map((x) => (x.id === h.id ? { ...x, note: e.target.value } : x)) })}
            />
            <button className="icon-btn tiny timeline-del" title={t("sub.deleteEntry")} onClick={() => update({ history: draft.history.filter((x) => x.id !== h.id) }, true)}>
              <X size={12} />
            </button>
          </li>
        ))}
      </ol>
      <label className="field">
        <span>{t("jobs.notes")}</span>
        <textarea rows={6} value={draft.body} placeholder={t("jobs.notesPh")} onChange={(e) => update({ body: e.target.value })} />
      </label>
    </aside>
  );
}
