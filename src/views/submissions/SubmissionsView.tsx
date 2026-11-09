import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, CheckSquare, ExternalLink, Eye, FilePlus2, FileText, FolderOpen, Paperclip, Plus, Square, Trash2, Trophy, X } from "lucide-react";
import { api, errorText, isMac } from "../../lib/api";
import { daysUntil, fromSubmission, newHistoryId, newId, STATUSES, SUBMISSIONS_DIR, today, toSubmission } from "../../lib/records";
import type { AppInfo, FileEntry, HistoryEntry, JumpTarget, PaperMeta, Project, ReviewItem, Submission, SubmissionStatus } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { TagInput } from "../../components/TagInput";
import { AddToCalendar } from "../../components/AddToCalendar";
import { PaperPicker } from "../../components/PaperPicker";
import { PaneResizer } from "../../components/PaneResizer";
import { DateField } from "../../components/DateField";
import { Leaderboards } from "./Leaderboards";
import { WatchView } from "./WatchView";
import { VersionUpload } from "../projects/VersionUpload";
import { fromManuscript, manuscriptLink, msDir, toManuscript, type Manuscript } from "../../lib/manuscripts";
import { openKeroHref } from "../../lib/notebook";

export const STATUS_KEY: Record<SubmissionStatus, TKey> = {
  drafting: "sub.status.drafting",
  submitted: "sub.status.submitted",
  under_review: "sub.status.under_review",
  major_revision: "sub.status.major_revision",
  minor_revision: "sub.status.minor_revision",
  accepted: "sub.status.accepted",
  rejected: "sub.status.rejected",
  withdrawn: "sub.status.withdrawn",
};

const ACTIVE: SubmissionStatus[] = ["drafting", "submitted", "under_review", "major_revision", "minor_revision"];
const DECISIONS: SubmissionStatus[] = ["accepted", "rejected", "major_revision", "minor_revision"];
/** Statuses that end the story: no "still going" range after them. */
const FINAL: SubmissionStatus[] = ["accepted", "rejected", "withdrawn"];

const dayMs = 86400e3;
const ymdTime = (d: string) => new Date(`${d}T00:00`).getTime();
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((ymdTime(b) - ymdTime(a)) / dayMs));

export interface Stage {
  h: HistoryEntry;
  /** Index in the sorted timeline. */
  i: number;
  /** Explicit end, else the next status's start; "" while still going. */
  end: string;
  auto: boolean;
  ongoing: boolean;
  days: number;
}

/** Each status as a date range (sorted timeline in, same order out). */
export function stages(sorted: HistoryEntry[], todayYmd = today()): Stage[] {
  return sorted.map((h, i) => {
    const next = sorted[i + 1];
    const auto = !h.end;
    const end = h.end || next?.date || "";
    const last = i === sorted.length - 1;
    const ongoing = !end && last && !FINAL.includes(h.status);
    const days = h.date ? daysBetween(h.date, end || (ongoing ? todayYmd : h.date)) : 0;
    return { h, i, end, auto, ongoing, days };
  });
}

/** Days in the current stage ("under review · day 32"), or null for a finished story. */
export function currentStageDays(s: Submission): number | null {
  const sorted = fromHistory(s.history).history ?? [];
  const st = stages(sorted);
  const cur = st[st.length - 1];
  return cur && cur.ongoing ? cur.days + 1 : null;
}

/** The timeline in date order, the current status (newest entry) and the dates that follow from it. */
export function fromHistory(history: HistoryEntry[]): Partial<Submission> {
  const sorted = history
    .map((h, i) => ({ h, i }))
    .sort((a, b) => (a.h.date || "").localeCompare(b.h.date || "") || a.i - b.i)
    .map((x) => x.h);
  const patch: Partial<Submission> = { history: sorted };
  const latest = sorted[sorted.length - 1];
  if (latest) patch.status = latest.status;
  const submitted = sorted.find((h) => h.status === "submitted" && h.date);
  if (submitted) patch.submittedAt = submitted.date;
  const decision = [...sorted].reverse().find((h) => DECISIONS.includes(h.status) && h.date);
  if (decision) patch.decisionAt = decision.date;
  return patch;
}
type Filter = "active" | "all" | SubmissionStatus;

export function SubmissionsView({ info, jump }: { info: AppInfo; jump: JumpTarget | null }) {
  const { t, fmt } = useI18n();
  const [subs, setSubs] = useState<Submission[]>([]);
  const [filter, setFilter] = useState<Filter>("active");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [mode, setModeState] = useState<"list" | "board" | "watch">(() => {
    try {
      const m = localStorage.getItem("kero.subs.mode");
      return m === "board" || m === "watch" ? m : "list";
    } catch {
      return "list";
    }
  });
  const setMode = (m: "list" | "board" | "watch") => {
    setModeState(m);
    try {
      localStorage.setItem("kero.subs.mode", m);
    } catch {
      /* storage unavailable */
    }
  };

  const load = useCallback(async () => {
    try {
      setSubs((await api.recordsList(SUBMISSIONS_DIR)).map(toSubmission));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void load();
    api.libraryList().then(setPapers).catch(() => {});
    api.projectsList().then(setProjects).catch(() => {});
  }, [load]);

  useEffect(() => {
    if (jump?.kind === "submission") {
      setModeState("list");
      setFilter("all");
      setSelectedId(jump.key);
    }
  }, [jump]);

  const editing = useRef(false);
  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    api
      .onVaultChanged((paths) => {
        if (paths.some((p) => p.startsWith("submissions/")) && !editing.current) void load();
      })
      .then((u) => (disposed ? u() : (un = u)));
    return () => {
      disposed = true;
      un?.();
    };
  }, [load]);

  const save = useCallback(async (s: Submission) => {
    setSubs((list) => (list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s]));
    try {
      await api.recordSave(SUBMISSIONS_DIR, fromSubmission(s));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  const create = async (init: { venue?: string; deadline?: string } = {}) => {
    const now = new Date().toISOString();
    const s: Submission = {
      id: newId("s"),
      title: t("sub.untitled"),
      venue: init.venue ?? "",
      status: "drafting",
      manuscriptId: "",
      submittedAt: "",
      deadline: init.deadline ?? "",
      decisionAt: "",
      papers: [],
      projectId: "",
      coauthors: [],
      history: [{ id: newHistoryId(), date: today(), status: "drafting", note: "" }],
      reviews: [],
      createdAt: now,
      updatedAt: now,
      body: "",
    };
    await save(s);
    setFilter("active");
    setSelectedId(s.id);
    setMode("list");
  };

  const remove = async (s: Submission) => {
    if (!(await api.confirm(t("sub.deleteConfirm", { title: s.title })))) return;
    setSelectedId(null);
    setSubs((list) => list.filter((x) => x.id !== s.id));
    try {
      await api.recordDelete(SUBMISSIONS_DIR, s.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    subs.forEach((s) => m.set(s.status, (m.get(s.status) ?? 0) + 1));
    return m;
  }, [subs]);

  const visible = useMemo(() => {
    const list = subs.filter((s) => (filter === "all" ? true : filter === "active" ? ACTIVE.includes(s.status) : s.status === filter));
    return list.sort((a, b) => {
      const da = daysUntil(a.deadline);
      const db = daysUntil(b.deadline);
      if (da !== null && db !== null && da >= 0 && db >= 0) return da - db;
      if (da !== null && da >= 0) return -1;
      if (db !== null && db >= 0) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [subs, filter]);

  const selected = subs.find((s) => s.id === selectedId) ?? null;

  const deadlineLabel = (d: string) => {
    const n = daysUntil(d);
    if (n === null) return "";
    if (n < 0) return t("sub.overdue", { n: -n });
    if (n === 0) return t("sub.dueToday");
    return t("sub.dueIn", { n });
  };

  return (
    <div className="subs">
      <section className="subs-main">
        <header className="lib-toolbar" data-tauri-drag-region>
          <div className="segmented small-seg">
            <button className={mode === "list" ? "on" : ""} onClick={() => setMode("list")}>
              {t("lb.tabSubs")}
            </button>
            <button className={mode === "watch" ? "on" : ""} onClick={() => setMode("watch")}>
              <Eye size={12} /> {t("watch.tab")}
            </button>
            <button className={mode === "board" ? "on" : ""} onClick={() => setMode("board")}>
              <Trophy size={12} /> {t("lb.tab")}
            </button>
          </div>
          {mode === "list" && (
          <div className="status-filters">
            <button className={`chip ${filter === "active" ? "on" : ""}`} onClick={() => setFilter("active")}>
              {t("sub.filter.active")} <em>{subs.filter((s) => ACTIVE.includes(s.status)).length}</em>
            </button>
            {STATUSES.filter((s) => counts.get(s)).map((s) => (
              <button key={s} className={`chip ${filter === s ? "on" : ""}`} onClick={() => setFilter(s)}>
                {t(STATUS_KEY[s])} <em>{counts.get(s)}</em>
              </button>
            ))}
            <button className={`chip ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>
              {t("sub.filter.all")} <em>{subs.length}</em>
            </button>
          </div>
          )}
          <span className="spacer" />
          {mode === "list" && (
            <button className="btn primary" onClick={() => void create()}>
              <Plus size={15} /> {t("sub.new")}
            </button>
          )}
        </header>
        {mode === "board" && <Leaderboards />}
        {mode === "watch" && <WatchView info={info} onStart={(venue, deadline) => void create({ venue, deadline })} />}
        {error && (
          <div className="banner error board-banner">
            <span>{error}</span>
            <button className="icon-btn" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        <div className="lib-content" hidden={mode !== "list"}>
          <div className="lib-table-wrap">
            {subs.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">📝</div>
                <h2>{t("sub.emptyTitle")}</h2>
                <p className="muted">{t("sub.emptyDesc")}</p>
                <button className="btn primary" onClick={() => void create()}>
                  <Plus size={15} /> {t("sub.new")}
                </button>
              </div>
            ) : (
              <table className="lib-table">
                <thead>
                  <tr>
                    <th>{t("sub.field.title")}</th>
                    <th className="c-venue">{t("sub.field.venue")}</th>
                    <th className="c-status2">{t("lib.field.status")}</th>
                    <th className="c-deadline">{t("sub.field.deadline")}</th>
                    <th className="c-added">{t("sub.updated")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => {
                    const n = daysUntil(s.deadline);
                    const pending = s.reviews.filter((r) => !r.done).length;
                    return (
                      <tr key={s.id} className={s.id === selectedId ? "selected" : ""} onClick={() => setSelectedId(s.id)}>
                        <td>
                          <div className="lib-title">{s.title}</div>
                          <div className="lib-authors">
                            {[
                              s.manuscriptId ? `#${s.manuscriptId}` : "",
                              s.reviews.length ? t("sub.reviewProgress", { done: s.reviews.length - pending, total: s.reviews.length }) : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </td>
                        <td className="c-venue">{s.venue}</td>
                        <td className="c-status2">
                          <span className={`sub-pill ${s.status}`}>{t(STATUS_KEY[s.status])}</span>
                          {(() => {
                            const d = currentStageDays(s);
                            return d ? <em className="stage-days">{t("sub.dayN", { n: d })}</em> : null;
                          })()}
                        </td>
                        <td className="c-deadline">
                          {s.deadline && (
                            <span className={`due ${n !== null && n < 0 ? "overdue" : n !== null && n <= 7 ? "soon" : ""}`}>
                              {fmt.monthDay(new Date(`${s.deadline}T00:00`))} · {deadlineLabel(s.deadline)}
                            </span>
                          )}
                        </td>
                        <td className="c-added">{s.updatedAt ? fmt.monthDay(new Date(s.updatedAt)) : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {selected && <PaneResizer id="sub-detail" target="next" min={340} max={900} />}
          {selected && (
            <SubmissionDetail
              key={selected.id}
              sub={selected}
              info={info}
              papers={papers}
              projects={projects}
              onChange={save}
              onEditing={(v) => (editing.current = v)}
              onDelete={() => remove(selected)}
              onClose={() => setSelectedId(null)}
            />
          )}
        </div>
      </section>
    </div>
  );
}

function SubmissionDetail({
  sub,
  info,
  papers,
  projects,
  onChange,
  onEditing,
  onDelete,
  onClose,
}: {
  sub: Submission;
  info: AppInfo;
  papers: PaperMeta[];
  projects: Project[];
  onChange: (s: Submission) => void;
  onEditing: (v: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t, fmt } = useI18n();
  const [draft, setDraft] = useState(sub);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msList, setMsList] = useState<Manuscript[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const latest = useRef(sub);
  const timer = useRef<number | undefined>(undefined);

  const loadFiles = useCallback(() => {
    api.submissionFiles(sub.id).then(setFiles).catch(() => setFiles([]));
  }, [sub.id]);
  useEffect(loadFiles, [loadFiles]);

  // The project's own papers (to link this submission to one and see its versions).
  const loadMs = useCallback(() => {
    if (!draft.projectId) return setMsList([]);
    api
      .recordsList(msDir(draft.projectId))
      .then((rs) => setMsList(rs.map(toManuscript)))
      .catch(() => setMsList([]));
  }, [draft.projectId]);
  useEffect(loadMs, [loadMs]);
  const linkedMs = msList.find((m) => `${draft.projectId}/${m.id}` === draft.manuscript);
  const revisions = (fromHistory(draft.history).history ?? []).filter((h) => h.status === "major_revision" || h.status === "minor_revision").length;

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (JSON.stringify(latest.current) !== JSON.stringify(sub)) onChange(latest.current);
      onEditing(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const update = (patch: Partial<Submission>, immediate = false) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    onEditing(true);
    window.clearTimeout(timer.current);
    const commit = () => {
      onChange(latest.current);
      onEditing(false);
    };
    if (immediate) commit();
    else timer.current = window.setTimeout(commit, 600);
  };

  const setStatus = (status: SubmissionStatus) => {
    if (status === draft.status) return;
    const hist = fromHistory(draft.history).history ?? [];
    const last = hist[hist.length - 1];
    let next: HistoryEntry[];
    if (last && last.date === today() && !last.note.trim()) {
      // Changed again the same day without a note: most likely a mis-click, so fix that entry.
      next = [...hist.slice(0, -1), { ...last, status }];
      const prev = next[next.length - 2];
      if (prev && prev.status === status) next = next.slice(0, -1);
    } else next = [...hist, { id: newHistoryId(), date: today(), status, note: "" }];
    update({ ...fromHistory(next), status }, true);
  };

  const setHistory = (history: HistoryEntry[], immediate = false) => update(fromHistory(history), immediate);
  const sortedHistory = fromHistory(draft.history).history ?? [];
  const stageList = stages(sortedHistory);
  const patchEntry = (i: number, p: Partial<HistoryEntry>, immediate = true) =>
    setHistory(sortedHistory.map((x, j) => (j === i ? { ...x, ...p } : x)), immediate);

  // The dates above come from the timeline; changing them changes the matching status's start.
  const submittedIdx = sortedHistory.findIndex((h) => h.status === "submitted");
  let decisionIdx = -1;
  sortedHistory.forEach((h, i) => DECISIONS.includes(h.status) && (decisionIdx = i));
  const setSubmittedAt = (date: string) => {
    if (submittedIdx >= 0) patchEntry(submittedIdx, { date });
    else setHistory([...sortedHistory, { id: newHistoryId(), date, status: "submitted", note: "" }], true);
  };
  const setDecisionAt = (date: string) => {
    if (decisionIdx >= 0) patchEntry(decisionIdx, { date });
    else update({ decisionAt: date }, true);
  };

  const setReview = (id: string, patch: Partial<ReviewItem>, immediate = false) =>
    update({ reviews: draft.reviews.map((r) => (r.id === id ? { ...r, ...patch } : r)) }, immediate);

  const attach = async () => {
    const paths = await api.pickFiles(t("sub.attach"));
    if (!paths.length) return;
    try {
      await api.submissionAttach(sub.id, paths);
      loadFiles();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const fileAction = async (f: FileEntry, action: "open" | "reveal" | "remove") => {
    try {
      if (action === "remove") {
        if (!(await api.confirm(t("sub.removeFileConfirm", { name: f.name })))) return;
        await api.submissionRemoveFile(sub.id, f.name);
        loadFiles();
      } else {
        await api.submissionOpenFile(sub.id, f.name, action === "reveal");
      }
    } catch (e) {
      setError(errorText(e));
    }
  };

  const linked = draft.papers.map((id) => papers.find((p) => p.id === id)).filter((p): p is PaperMeta => !!p);
  const done = draft.reviews.filter((r) => r.done).length;

  return (
    <aside className="sub-detail">
      <div className="pd-actions">
        <select className={`sub-status-select ${draft.status}`} value={draft.status} onChange={(e) => setStatus(e.target.value as SubmissionStatus)}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(STATUS_KEY[s])}
            </option>
          ))}
        </select>
        <span className="spacer" />
        <button className="icon-btn danger" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={16} />
        </button>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {error && <div className="banner error pre">{error}</div>}
      <textarea className="pd-title" rows={2} value={draft.title} onChange={(e) => update({ title: e.target.value })} />

      <div className="field-row">
        <label className="field grow">
          <span>{t("sub.field.venue")}</span>
          <input value={draft.venue} onChange={(e) => update({ venue: e.target.value })} placeholder="IROS 2027 / IEEE RA-L" />
        </label>
        <label className="field grow">
          <span>{t("sub.field.manuscriptId")}</span>
          <input value={draft.manuscriptId} onChange={(e) => update({ manuscriptId: e.target.value })} />
        </label>
      </div>
      <div className="field-row">
        <label className="field grow" title={t("sub.fromTimeline")}>
          <span>{t("sub.field.submittedAt")}</span>
          <DateField value={draft.submittedAt} clearable={false} live={false} onChange={setSubmittedAt} />
        </label>
        <label className="field grow" title={decisionIdx < 0 ? t("sub.decisionNone") : t("sub.fromTimeline")}>
          <span>{t("sub.field.decisionAt")}</span>
          <DateField value={draft.decisionAt} clearable={false} live={false} disabled={decisionIdx < 0 && !draft.decisionAt} onChange={setDecisionAt} />
        </label>
      </div>
      <div className="field">
        <span>{t("sub.field.deadline")}</span>
        <div className="inline-row">
          <DateField value={draft.deadline} onChange={(deadline) => update({ deadline }, true)} />
          <AddToCalendar
            accounts={info.accounts}
            title={`${t("sub.deadlineEvent")}: ${draft.title}${draft.venue ? ` (${draft.venue})` : ""}`}
            date={draft.deadline}
            description="Kero"
          />
        </div>
      </div>
      <div className="field">
        <span>{t("sub.field.coauthors")}</span>
        <TagInput values={draft.coauthors} onChange={(coauthors) => update({ coauthors }, true)} placeholder={t("sub.addCoauthor")} />
      </div>
      <div className="field-row">
        <label className="field grow">
          <span>{t("nav.projects")}</span>
          <select value={draft.projectId} onChange={(e) => update({ projectId: e.target.value, manuscript: undefined }, true)}>
            <option value="">—</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {draft.projectId && (
          <label className="field grow">
            <span>{t("sub.manuscript")}</span>
            <select value={linkedMs ? linkedMs.id : ""} onChange={(e) => update({ manuscript: e.target.value ? `${draft.projectId}/${e.target.value}` : undefined }, true)}>
              <option value="">{msList.length ? "—" : t("sub.noManuscripts")}</option>
              {msList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title || t("ms.untitled")}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {linkedMs && (
        <div className="field sub-ms">
          <span>
            {t("sub.msVersions")}
            <button className="btn tiny ghost" onClick={() => setUploadOpen(true)}>
              <FilePlus2 size={12} /> {t("sub.uploadRevision")}
            </button>
          </span>
          {linkedMs.versions.length === 0 && <em className="muted small">{t("ms.noVersions")}</em>}
          <ul className="sub-ms-versions">
            {[...linkedMs.versions]
              .reverse()
              .slice(0, 8)
              .map((v) => (
                <li key={v.n}>
                  <button className="link" onClick={() => openKeroHref(manuscriptLink(draft.projectId, linkedMs.id, { v: v.n }))}>
                    v{v.n}
                    {v.label ? ` · ${v.label}` : ""}
                  </button>
                  <span className="muted small">{v.date}</span>
                  {v.submission === sub.id && <span className="ms-mark submitted">{t("sub.thisSubmission")}</span>}
                </li>
              ))}
          </ul>
        </div>
      )}
      {uploadOpen && linkedMs && (
        <VersionUpload
          pid={draft.projectId}
          ms={linkedMs}
          repo={projects.find((p) => p.id === draft.projectId)?.repo}
          preset={{ label: revisions > 0 ? t("ms.label.rN", { n: revisions }) : "", submission: sub.id }}
          onSave={async (next) => {
            await api.recordSave(msDir(draft.projectId), fromManuscript(next));
            setMsList((l) => l.map((m) => (m.id === next.id ? next : m)));
          }}
          onClose={() => setUploadOpen(false)}
        />
      )}
      <div className="field">
        <span>{t("proj.papers")}</span>
        <div className="linked-papers">
          {linked.map((p) => (
            <span key={p.id} className="chip">
              <BookOpen size={11} /> {p.title || p.id}
              <button onClick={() => update({ papers: draft.papers.filter((x) => x !== p.id) }, true)}>×</button>
            </span>
          ))}
          <PaperPicker papers={papers} exclude={draft.papers} onPick={(id) => update({ papers: [...draft.papers, id] }, true)} />
        </div>
      </div>

      <h3 className="sub-section">
        {t("sub.timeline")}
        <button className="btn tiny ghost" onClick={() => setHistory([...sortedHistory, { id: newHistoryId(), date: today(), status: draft.status, note: "" }], true)}>
          <Plus size={12} /> {t("sub.addEntry")}
        </button>
      </h3>
      {stageList.length > 1 && <StageBar list={stageList} />}
      <ol className="timeline editable">
        {[...stageList].reverse().map(({ h, i, end, auto, ongoing, days }) => {
          const next = sortedHistory[i + 1];
          const isFinal = FINAL.includes(h.status) && !next && !h.end;
          return (
            <li key={h.id ?? `row-${i}`}>
              <select
                className={`sub-pill timeline-status ${h.status}`}
                value={h.status}
                onChange={(e) => patchEntry(i, { status: e.target.value as SubmissionStatus })}
              >
                {STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {t(STATUS_KEY[st])}
                  </option>
                ))}
              </select>
              <span className="timeline-range">
                <DateField
                  className="timeline-date"
                  value={h.date}
                  clearable={false}
                  live={false}
                  title={`${t("sub.start")}${h.date ? ` · ${fmt.date(new Date(`${h.date}T00:00`))}` : ""}`}
                  onChange={(date) => patchEntry(i, { date })}
                />
                {!isFinal && (
                  <>
                    <span className="timeline-arrow">→</span>
                    {ongoing ? (
                      <button className="timeline-now" title={t("sub.setEnd")} onClick={() => patchEntry(i, { end: today() })}>
                        {t("sub.toNow")}
                      </button>
                    ) : (
                      <DateField
                        className={`timeline-date ${auto ? "auto" : ""}`}
                        value={end}
                        min={h.date || undefined}
                        live={false}
                        title={auto ? t("sub.endAuto") : t("sub.end")}
                        onChange={(v) => patchEntry(i, { end: v || undefined })}
                      />
                    )}
                    {!auto && (
                      <button className="icon-btn tiny timeline-reset" title={next ? t("sub.endReset") : t("sub.endClear")} onClick={() => patchEntry(i, { end: undefined })}>
                        ↺
                      </button>
                    )}
                    {h.date && <em className={`timeline-days ${ongoing ? "ongoing" : ""}`}>{ongoing ? t("sub.dayN", { n: days + 1 }) : t("sub.days", { n: days })}</em>}
                  </>
                )}
              </span>
              {linkedMs && linkedMs.versions.length > 0 && (
                <select className="timeline-version" value={h.version ?? ""} title={t("sub.entryVersion")} onChange={(e) => patchEntry(i, { version: e.target.value ? Number(e.target.value) : undefined })}>
                  <option value="">v?</option>
                  {linkedMs.versions.map((v) => (
                    <option key={v.n} value={v.n}>
                      v{v.n}
                      {v.label ? ` ${v.label}` : ""}
                    </option>
                  ))}
                </select>
              )}
              <input
                className="timeline-note"
                value={h.note}
                placeholder={t("sub.addNote")}
                onChange={(e) => patchEntry(i, { note: e.target.value }, false)}
              />
              <button className="icon-btn tiny timeline-del" title={t("sub.deleteEntry")} onClick={() => setHistory(sortedHistory.filter((_, j) => j !== i), true)}>
                <X size={12} />
              </button>
            </li>
          );
        })}
        {sortedHistory.length === 0 && <li className="muted small">{t("sub.noEntries")}</li>}
      </ol>

      <h3 className="sub-section">
        {t("sub.reviews")}
        {draft.reviews.length > 0 && <em className="muted small">{t("sub.reviewProgress", { done, total: draft.reviews.length })}</em>}
      </h3>
      {draft.reviews.length > 0 && (
        <div className="review-progress">
          <i style={{ width: `${(done / draft.reviews.length) * 100}%` }} />
        </div>
      )}
      <div className="reviews">
        {draft.reviews.map((r, idx) => (
          <div key={r.id} className={`review ${r.done ? "done" : ""}`}>
            <div className="review-head">
              <button className="icon-btn" onClick={() => setReview(r.id, { done: !r.done }, true)} title={t("sub.markDone")}>
                {r.done ? <CheckSquare size={16} /> : <Square size={16} />}
              </button>
              <input className="review-who" value={r.reviewer} onChange={(e) => setReview(r.id, { reviewer: e.target.value })} placeholder={`R${idx + 1}`} />
              <span className="spacer" />
              <button className="icon-btn danger" onClick={() => update({ reviews: draft.reviews.filter((x) => x.id !== r.id) }, true)}>
                <Trash2 size={14} />
              </button>
            </div>
            <textarea rows={2} value={r.comment} onChange={(e) => setReview(r.id, { comment: e.target.value })} placeholder={t("sub.comment")} />
            <textarea rows={2} className="response" value={r.response} onChange={(e) => setReview(r.id, { response: e.target.value })} placeholder={t("sub.response")} />
          </div>
        ))}
        <button
          className="btn small ghost"
          onClick={() =>
            update({ reviews: [...draft.reviews, { id: newId("r"), reviewer: `R${draft.reviews.length + 1}`, comment: "", response: "", done: false }] }, true)
          }
        >
          <Plus size={13} /> {t("sub.addReview")}
        </button>
      </div>

      <h3 className="sub-section">
        {t("sub.files")}
        <button className="btn small ghost" onClick={attach}>
          <Paperclip size={13} /> {t("sub.attach")}
        </button>
      </h3>
      <div className="files">
        {files.length === 0 && <div className="muted small">{t("sub.noFiles")}</div>}
        {files.map((f) => (
          <div key={f.name} className="file-row">
            <FileText size={14} className="muted" />
            <button className="file-name" onClick={() => fileAction(f, "open")} title={t("common.open")}>
              {f.name}
            </button>
            <span className="muted small">{(f.size / 1024 / 1024 >= 1 ? `${(f.size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`)}</span>
            <button className="icon-btn" title={t("common.open")} onClick={() => fileAction(f, "open")}>
              <ExternalLink size={13} />
            </button>
            <button className="icon-btn" title={isMac ? t("common.revealMac") : t("common.revealWin")} onClick={() => fileAction(f, "reveal")}>
              <FolderOpen size={13} />
            </button>
            <button className="icon-btn danger" title={t("common.remove")} onClick={() => fileAction(f, "remove")}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>

      <h3 className="sub-section">{t("sub.notes")}</h3>
      <div className="sub-notes">
        <MarkdownEditor docKey={sub.id} value={sub.body} onChange={(body) => update({ body })} placeholder={t("sub.notesPlaceholder")} className="compact" zoomKey="submission" />
      </div>
    </aside>
  );
}

/** The timeline as one bar: each status as long as it lasted. */
function StageBar({ list }: { list: Stage[] }) {
  const { t, fmt } = useI18n();
  const shown = list.filter((x) => x.h.date && (x.days > 0 || x.ongoing));
  const total = shown.reduce((n, x) => n + Math.max(1, x.days), 0);
  if (!shown.length) return null;
  const first = shown[0].h.date;
  const lastStage = shown[shown.length - 1];
  const lastDate = lastStage.ongoing ? today() : lastStage.end || lastStage.h.date;
  return (
    <div className="stage-bar-wrap">
      <div className="stage-bar">
        {shown.map((x) => (
          <span
            key={`${x.i}-${x.h.date}`}
            className={`sub-pill ${x.h.status} ${x.ongoing ? "ongoing" : ""}`}
            style={{ flexGrow: Math.max(1, x.days), flexBasis: 0 }}
            title={`${t(STATUS_KEY[x.h.status])} · ${fmt.monthDay(new Date(`${x.h.date}T00:00`))} → ${x.ongoing ? t("sub.toNow") : fmt.monthDay(new Date(`${x.end || x.h.date}T00:00`))} · ${t("sub.days", { n: x.days })}`}
          >
            {x.days / total > 0.12 ? t(STATUS_KEY[x.h.status]) : ""}
          </span>
        ))}
      </div>
      <div className="stage-bar-dates muted small">
        <span>{fmt.monthDay(new Date(`${first}T00:00`))}</span>
        <span>{t("sub.days", { n: daysBetween(first, lastDate) })}</span>
        <span>{lastStage.ongoing ? t("sub.toNow") : fmt.monthDay(new Date(`${lastDate}T00:00`))}</span>
      </div>
    </div>
  );
}
