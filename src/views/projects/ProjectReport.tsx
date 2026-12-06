// Project → Report: the project's progress as report.html, where each new report continues the
// last one. "Update" gathers what is new since the newest edition; with AI the text is written
// for a reader and shown as a draft to check before it is saved; earlier editions stay in the
// report as short digests. The model, the prompts and the files are in lib/report.ts, the HTML in
// lib/reportHtml.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, ExternalLink, Eye, FileDown, History, Loader2, RefreshCw, ScrollText, Sparkles, Trash2, X } from "lucide-react";
import { api, errorText, isTauri } from "../../lib/api";
import { dataPath } from "../../lib/attachments";
import { useMeetingKinds } from "../../lib/meetings";
import type { Manuscript } from "../../lib/manuscripts";
import {
  CANCELLED,
  EMPTY_REPLY,
  NOTHING_NEW,
  READERS,
  REPORT_HTML,
  STALE,
  cancelJob,
  countsText,
  deleteNewest,
  draftEdition,
  editionTitle,
  ensureFile,
  gather,
  langTools,
  loadManuscripts,
  loadReport,
  newJob,
  parseSections,
  readerKey,
  reportMarkdown,
  saveEdition,
  sectionsMarkdown,
  type Draft,
  type Edition,
  type Job,
  type Reader,
  type ReportDoc,
  type Step,
} from "../../lib/report";
import { reportHtml } from "../../lib/reportHtml";
import type { AppInfo, Card, NotePage, PaperMeta, Project } from "../../lib/types";
import { LANGS, useI18n, type Lang, type TFn, type TKey } from "../../i18n";
import { showToast } from "../../components/Toast";
import { kindLabel } from "./MeetingForm";
import "./report.css";

const STEPS: Step[] = ["gather", "write", "digest", "save"];

/** Where a report being made is: gathering → writing → shortening earlier parts → saving. */
function Steps({ step }: { step: Step }) {
  const { t } = useI18n();
  const at = STEPS.indexOf(step);
  return (
    <ol className="report-steps">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "on" : ""}>
          {i === at && <Loader2 size={12} className="spin" />}
          {t(`report.step.${s}` as TKey)}
        </li>
      ))}
    </ol>
  );
}

/** The draft AI wrote, open for reading and editing; only saving makes it an edition. */
interface Review {
  title: string;
  /** The sections as Markdown under "## …" headings. */
  text: string;
  /** null while AI is still writing. */
  draft: Draft | null;
  step: Step | null;
  error: string | null;
}

export function ProjectReport({
  project,
  cards,
  pages,
  papers,
  info,
  onOpenSettings,
}: {
  project: Project;
  cards: Card[];
  pages: NotePage[];
  papers: PaperMeta[];
  info: AppInfo;
  onOpenSettings: () => void;
}) {
  const { t, lang } = useI18n();
  const ui = useMemo(() => langTools(lang), [lang]);
  const [kinds] = useMeetingKinds();
  const pid = project.id;
  const [doc, setDoc] = useState<ReportDoc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [manuscripts, setManuscripts] = useState<Manuscript[]>([]);
  const [reader, setReader] = useState<Reader>("advisor");
  const [outLang, setOutLang] = useState<Lang>(lang);
  const [useAi, setUseAi] = useState(true);
  const [busy, setBusy] = useState<Step | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const jobRef = useRef<Job | null>(null);
  // While a report is being made or a draft is open, a reload must not swap the editions under it.
  const quiet = useRef(true);
  quiet.current = !busy && !review;

  // AI needs a key and Pro (the backend refuses AI requests without it).
  const aiReady = info.ai.hasKey && info.license.pro;
  const ai = aiReady && useAi;

  // The project's report (again after "Refresh"), and its papers' versions for "what is new".
  useEffect(() => {
    let alive = true;
    setDoc(null);
    setLoadError(null);
    setShown(null);
    setError(null);
    setReview(null);
    setBusy(null);
    loadReport(pid)
      .then((d) => {
        if (!alive) return;
        setDoc(d);
        setReader(d.reader ?? "advisor");
      })
      .catch((e) => alive && setLoadError(errorText(e)));
    void loadManuscripts(pid).then((m) => alive && setManuscripts(m));
    return () => {
      alive = false;
      if (jobRef.current) cancelJob(jobRef.current);
    };
  }, [pid, attempt]);

  const refresh = useCallback(() => {
    loadReport(pid)
      .then((d) => {
        setDoc(d);
        setLoadError(null);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [pid]);

  // A report made on another computer arrived with the sync.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    let timer: number | undefined;
    api
      .onVaultChanged((paths) => {
        if (!paths.some((p) => p.startsWith(`projects/${pid}/reports/`))) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => quiet.current && refresh(), 800);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      window.clearTimeout(timer);
      un?.();
    };
  }, [pid, refresh]);

  const editions = doc?.editions ?? [];
  const newest = editions.length ? editions[editions.length - 1] : null;

  // What the next report would cover: counted here, before any AI is asked.
  const pending = useMemo(
    () => (doc ? gather({ project, cards, pages, papers, manuscripts, prev: newest, reader, t, kindName: (kind) => kindLabel(kind, kinds, t) }) : null),
    [doc, project, cards, pages, papers, manuscripts, newest, reader, t, kinds],
  );

  const render = useCallback((list: Edition[]) => reportHtml(project, list), [project]);

  // The edition in the preview: the report as it was up to that edition.
  const found = shown ? editions.findIndex((e) => e.id === shown) : -1;
  const at = found >= 0 ? found : editions.length - 1;
  const current = at >= 0 ? editions[at] : null;
  const isNewest = at === editions.length - 1;
  const html = useMemo(() => (doc && at >= 0 ? reportHtml(project, doc.editions.slice(0, at + 1)) : ""), [doc, at, project]);

  const day = (iso: string) => ui.fmtDate(new Date(iso));

  /** Why a run ended without a report, in a sentence. */
  const fail = (e: unknown) => {
    if (e === CANCELLED) showToast({ text: t("report.cancelled") });
    else if (e === NOTHING_NEW) setError(t("report.nothingNew"));
    else setError(e === EMPTY_REPLY ? t("report.err.empty") : e === STALE ? t("report.err.stale") : t("report.failed", { error: errorText(e) }));
  };

  const kindName = (kind: string, tl: TFn) => kindLabel(kind, kinds, tl);

  /** With AI: gather, let it write, and show the draft. Nothing is saved here. */
  const writeDraft = async () => {
    if (!doc) return;
    const job = newJob();
    jobRef.current = job;
    setError(null);
    setReview({ title: "", text: "", draft: null, step: "gather", error: null });
    const tl = langTools(outLang).t;
    try {
      const draft = await draftEdition({
        project,
        cards,
        pages,
        papers,
        doc,
        reader,
        lang: outLang,
        useAi: true,
        kindName,
        job,
        onStep: (step) => setReview((r) => r && { ...r, step }),
        onText: (title, detail) => setReview((r) => r && { ...r, title, text: sectionsMarkdown(detail, reader, tl) }),
      });
      setReview({ title: draft.title, text: sectionsMarkdown(draft.detail, draft.reader, tl), draft, step: null, error: null });
    } catch (e) {
      setReview(null);
      fail(e);
    } finally {
      if (jobRef.current === job) jobRef.current = null;
    }
  };

  /** Without AI: gather, list, shorten the edition before, save. */
  const makeByRule = async () => {
    if (!doc) return;
    const job = newJob();
    jobRef.current = job;
    setError(null);
    setBusy("gather");
    try {
      const draft = await draftEdition({ project, cards, pages, papers, doc, reader, lang: outLang, useAi: false, kindName, job, onStep: setBusy });
      setDoc(await saveEdition({ project, doc, draft, render, onStep: setBusy, job }));
      setShown(null);
      showToast({ text: t("report.done") });
    } catch (e) {
      fail(e);
      // A run that failed while saving may have written a part: show what is stored.
      if (e !== CANCELLED) refresh();
    } finally {
      setBusy(null);
      if (jobRef.current === job) jobRef.current = null;
    }
  };

  /** The draft as the user left it becomes this period's edition. */
  const saveDraft = async () => {
    if (!doc || !review?.draft) return;
    const draft = review.draft;
    const detail = parseSections(review.text, langTools(draft.lang).t).detail;
    if (!Object.keys(detail).length) {
      setReview({ ...review, error: t("report.draft.empty") });
      return;
    }
    const job = newJob();
    jobRef.current = job;
    setReview({ ...review, step: "digest", error: null });
    try {
      const next = await saveEdition({ project, doc, draft: { ...draft, title: review.title, detail }, render, job, onStep: (step) => setReview((r) => r && { ...r, step }) });
      setDoc(next);
      setShown(null);
      setReview(null);
      showToast({ text: t("report.done") });
    } catch (e) {
      // The draft stays open: stopped, or failed and can be tried again.
      const message = e === CANCELLED ? null : e === STALE ? t("report.err.stale") : t("report.failed", { error: errorText(e) });
      setReview((r) => r && { ...r, step: null, error: message });
    } finally {
      if (jobRef.current === job) jobRef.current = null;
    }
  };

  const stop = () => {
    if (jobRef.current) cancelJob(jobRef.current);
  };

  const remove = async () => {
    if (!doc || !newest || busy || review) return;
    const question = editions.length > 1 ? t("report.deleteConfirm", { date: day(newest.createdAt) }) : t("report.deleteOnly");
    if (!(await api.confirm(question))) return;
    try {
      setDoc(await deleteNewest(pid, doc, render));
      setShown(null);
      setError(null);
      showToast({ text: t("report.deleted") });
    } catch (e) {
      setError(errorText(e));
      refresh();
    }
  };

  const saveAs = async () => {
    if (!html) return;
    const name = `${project.name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "project"}-report.html`;
    try {
      const path = await api.saveFileDialog(t("report.saveTitle"), name);
      if (!path) return;
      await api.saveTextFile(path, html);
      showToast({ text: t("report.saved") });
    } catch (e) {
      setError(errorText(e));
    }
  };

  // The file in the data folder: report.html for the newest edition, an older one's dated copy.
  const fileName = current ? (isNewest ? REPORT_HTML : current.file) : "";
  const canOpen = !!fileName && (!isTauri || !!info.dataDir);
  const openOutside = async () => {
    if (!html || !fileName) return;
    try {
      if (!isTauri) {
        // The browser preview has no data folder: show the same document in a new tab.
        window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank");
        return;
      }
      // The newest file follows the report; an old copy is only written when it is missing here.
      if (isNewest) await ensureFile(pid, fileName, html);
      else if (!(await api.reportRead(pid, fileName))) await api.reportWrite(pid, fileName, html);
      await api.openDataFile(dataPath(info.dataDir ?? "", `projects/${pid}/reports/${fileName}`), false);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const copyMarkdown = async () => {
    if (!doc || at < 0) return;
    try {
      await navigator.clipboard.writeText(reportMarkdown(project, doc.editions.slice(0, at + 1)));
      showToast({ text: t("report.copied") });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const news = pending?.total ?? 0;
  const covers = !pending
    ? ""
    : news > 0
      ? newest
        ? t("report.covers", { date: day(newest.to), counts: countsText(pending.counts, t) })
        : t("report.firstCovers", { counts: countsText(pending.counts, t) })
      : !newest
        ? t("report.nothingYet")
        : pending.counts.updated > 0
          ? t("report.onlyEdits", { n: pending.counts.updated })
          : t("report.nothingNew");
  const ready = !!review && !!review.draft && !review.step;

  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <ScrollText size={15} /> {t("report.title")}
          </h3>
          <span className="spacer" />
          {newest && (
            <button className="btn small danger-ghost" disabled={!!busy} onClick={remove}>
              <Trash2 size={13} /> {t("report.delete")}
            </button>
          )}
        </div>

        {loadError ? (
          <div className="banner error pre">
            <span>{t("report.loadFailed", { error: loadError })}</span>
            <button className="btn small" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw size={13} /> {t("common.refresh")}
            </button>
          </div>
        ) : !doc ? (
          <p className="muted small">
            <Loader2 size={13} className="spin" /> {t("common.loading")}
          </p>
        ) : (
          <>
            {newest ? (
              <p className="report-latest">
                <b>{t("report.latest", { date: day(newest.createdAt) })}</b>
                <span className="muted">{countsText(newest.counts, t)}</span>
                <span className="chip">{t(newest.ai ? "report.ed.ai" : "report.ed.rule")}</span>
              </p>
            ) : (
              <p className="muted">{t("report.intro")}</p>
            )}

            <div className="field-row report-options">
              <label className="field">
                <span>{t("report.reader.label")}</span>
                <select value={reader} disabled={!!busy} onChange={(e) => setReader(e.target.value as Reader)}>
                  {READERS.map((r) => (
                    <option key={r} value={r}>
                      {t(readerKey(r))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("report.lang.label")}</span>
                <select value={outLang} disabled={!!busy} onChange={(e) => setOutLang(e.target.value as Lang)}>
                  {LANGS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <span className="muted small report-reader-hint">{t(`report.readerHint.${reader}` as TKey)}</span>
            </div>

            {aiReady ? (
              <>
                <label className="check report-ai">
                  <input type="checkbox" checked={useAi} disabled={!!busy} onChange={(e) => setUseAi(e.target.checked)} />
                  {t("report.useAi")}
                </label>
                {useAi && <p className="muted small">{t("report.aiSends")}</p>}
              </>
            ) : (
              <p className="muted small">
                {t(info.license.pro ? "report.aiHint" : "report.aiPro")}{" "}
                <button className="link small" onClick={onOpenSettings}>
                  {t(info.license.pro ? "report.openAi" : "report.openPro")}
                </button>
              </p>
            )}

            <div className="report-action">
              <button className="btn primary" disabled={!news || !!busy || !!review} onClick={() => void (ai ? writeDraft() : makeByRule())}>
                {ai ? <Sparkles size={14} /> : <RefreshCw size={14} />} {newest ? t("report.update") : t("report.makeFirst")}
              </button>
              <span className="muted small">{covers}</span>
            </div>

            {busy && (
              <div className="report-progress">
                <Steps step={busy} />
                {busy !== "save" && (
                  <button className="btn small ghost" onClick={stop}>
                    {t("common.cancel")}
                  </button>
                )}
              </div>
            )}
            {error && (
              <div className="banner error pre">
                <span>{error}</span>
                <button className="icon-btn" title={t("common.close")} onClick={() => setError(null)}>
                  <X size={14} />
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {doc && current && (
        <div className="report-body">
          <section className="card report-editions">
            <h3>
              <History size={15} /> {t("report.editions")}
            </h3>
            <ul className="report-list">
              {[...editions].reverse().map((e, i) => (
                <li key={e.id}>
                  <button className={e.id === current.id ? "on" : ""} onClick={() => setShown(i === 0 ? null : e.id)}>
                    <b>{day(e.to)}</b>
                    <span>{editionTitle(e, t)}</span>
                    <em>{[i === 0 ? t("report.ed.newest") : "", e.merged ? "" : t(e.ai ? "report.ed.ai" : "report.ed.rule"), e.merged ? "" : t(readerKey(e.reader))].filter(Boolean).join(" · ")}</em>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="card report-preview">
            <div className="subsection-head">
              <h3>
                <Eye size={15} /> {t("report.preview")}
              </h3>
              <div className="report-tools">
                <button className="btn small" onClick={saveAs}>
                  <FileDown size={13} /> {t("report.saveAs")}
                </button>
                {canOpen && (
                  <button className="btn small" onClick={openOutside}>
                    <ExternalLink size={13} /> {t("report.openBrowser")}
                  </button>
                )}
                <button className="btn small ghost" onClick={copyMarkdown}>
                  <Copy size={13} /> {t("report.copyMd")}
                </button>
              </div>
            </div>
            {!isNewest && (
              <p className="muted small">
                {t("report.oldHint", { date: day(current.to) })}{" "}
                <button className="link small" onClick={() => setShown(null)}>
                  {t("report.backToNewest")}
                </button>
              </p>
            )}
            {/* No scripts, no forms, no way out of the frame: the report is only shown. */}
            <iframe className="report-frame" title={t("report.preview")} sandbox="" srcDoc={html} />
          </section>
        </div>
      )}

      {review && (
        <div className="overlay">
          <div className="modal wide ai-draft report-draft">
            <div className="modal-title-row">
              <Sparkles size={17} className="accent" />
              <h2>{t("report.draft.title")}</h2>
              {review.step && <Loader2 size={16} className="spin muted" />}
            </div>
            {review.step ? <Steps step={review.step} /> : <div className="muted small report-draft-hint">{t("report.draft.hint")}</div>}
            {review.error && <div className="banner error pre">{review.error}</div>}
            <label className="field">
              <span>{t("report.draft.name")}</span>
              <input value={review.title} readOnly={!ready} onChange={(e) => setReview({ ...review, title: e.target.value })} />
            </label>
            <textarea
              className="ai-draft-text"
              value={review.text}
              readOnly={!ready}
              placeholder={review.draft ? "" : t("ai.thinking")}
              onChange={(e) => setReview({ ...review, text: e.target.value })}
            />
            <div className="modal-actions">
              {ready && (
                <button className="btn ghost" onClick={() => void writeDraft()}>
                  <RefreshCw size={14} /> {t("ai.regenerate")}
                </button>
              )}
              <span className="spacer" />
              {review.step && review.step !== "save" && (
                <button className="btn ghost" onClick={stop}>
                  {t("ai.stop")}
                </button>
              )}
              {ready && (
                <button className="btn ghost" onClick={() => setReview(null)}>
                  {t("report.draft.discard")}
                </button>
              )}
              {review.draft && (
                <button className="btn primary" disabled={!ready || !review.text.trim()} onClick={() => void saveDraft()}>
                  {t("report.draft.save")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
