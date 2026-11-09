// The project's "Papers" tab: your own manuscripts (a conference paper, the journal extension, a
// thesis chapter…), each with its versions — PDF and sources, what changed, where it went —
// questions and highlights per version, comparisons, and new versions taken from a local LaTeX /
// Word file or an Overleaf download.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  FileArchive,
  FilePlus2,
  FileText,
  FolderOpen,
  GitCommitHorizontal,
  GitCompare,
  Link2,
  Loader2,
  MessageCircleQuestion,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { api, errorText, isMac } from "../../lib/api";
import { newHistoryId, newId, SUBMISSIONS_DIR, today, toSubmission, fromSubmission } from "../../lib/records";
import { dataPath } from "../../lib/attachments";
import type { PathStatus, Project, Submission, ZipEntry } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { TagInput } from "../../components/TagInput";
import { DateField } from "../../components/DateField";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { showToast } from "../../components/Toast";
import { openKeroHref } from "../../lib/notebook";
import { useWatch } from "../../lib/watch";
import { STATUS_KEY } from "../submissions/SubmissionsView";
import {
  currentVersion,
  fmtSize,
  latest,
  mainPdf,
  manuscriptLink,
  MS_MARKS,
  MS_STATUSES,
  newManuscript,
  readLocal,
  readReview,
  SYNC_LIMIT,
  versionByN,
  versionDir,
  writeLocal,
  type LocalLink,
  type Manuscript,
  type MsMark,
  type MsTarget,
  type MsVersion,
} from "../../lib/manuscripts";
import { LABEL_PRESETS, VersionUpload } from "./VersionUpload";
import { ManuscriptReader } from "./ManuscriptReader";
import { ManuscriptCompare } from "./ManuscriptCompare";

type MsHook = {
  list: Manuscript[];
  loaded: boolean;
  save: (ms: Manuscript) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

type View =
  | { mode: "list" }
  | { mode: "page"; mid: string }
  | { mode: "read"; mid: string; v: number; page?: number; q?: string; nonce: number }
  | { mode: "compare"; mid: string; a: number; b: number };

const stem = (path: string) => (path.split(/[\\/]/).pop() ?? path).replace(/\.[^.]+$/, "");

/** What the tab showed for each project (back where you were after visiting another tab). */
const lastViews = new Map<string, View>();
/** The link target last applied (a remount doesn't apply it again). */
let appliedTarget = 0;

export function ProjectManuscripts({
  project,
  ms,
  dataDir,
  target,
}: {
  project: Project;
  ms: MsHook;
  dataDir: string;
  target: MsTarget | null;
}) {
  const { t } = useI18n();
  const [view, setViewState] = useState<View>(() => lastViews.get(project.id) ?? { mode: "list" });
  const setView = useCallback(
    (v: View) => {
      lastViews.set(project.id, v);
      setViewState(v);
    },
    [project.id],
  );
  const [upload, setUpload] = useState<{ mid: string; paths?: string[]; preset?: { label?: string; marks?: MsMark[]; submission?: string } } | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  const viewRef = useRef(view);
  viewRef.current = view;
  const listRef = useRef(ms.list);
  listRef.current = ms.list;

  // Another project: where its tab was left.
  useEffect(() => {
    setViewState(lastViews.get(project.id) ?? { mode: "list" });
  }, [project.id]);

  // A link to a paper / version / page / question.
  useEffect(() => {
    if (!target || target.nonce === appliedTarget) return;
    appliedTarget = target.nonce;
    if (target.compare) setView({ mode: "compare", mid: target.mid, a: target.compare[0], b: target.compare[1] });
    else if (target.v || target.page || target.q) {
      const found = listRef.current.find((m) => m.id === target.mid);
      const v = target.v ?? (found ? currentVersion(found)?.n : undefined);
      if (v) setView({ mode: "read", mid: target.mid, v, page: target.page, q: target.q, nonce: target.nonce });
      else setView({ mode: "page", mid: target.mid });
    } else setView({ mode: "page", mid: target.mid });
  }, [target, setView]);

  // A link that came before the list had loaded: settle the version once it has.
  useEffect(() => {
    const v = viewRef.current;
    if (v.mode === "page" && ms.loaded && !ms.list.some((m) => m.id === v.mid)) setView({ mode: "list" });
  }, [ms.loaded, ms.list]);

  const create = async (title: string, paths?: string[]) => {
    setCreating(null);
    if (!title.trim()) return;
    const m = newManuscript(title.trim(), (ms.list[ms.list.length - 1]?.order ?? 0) + 1000);
    await ms.save(m);
    setView({ mode: "page", mid: m.id });
    if (paths?.length) setUpload({ mid: m.id, paths });
  };
  const createRef = useRef(create);
  createRef.current = create;

  // A PDF dropped onto the list starts a new paper with it as v1; onto a paper, a new version.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onFileDrop((e) => {
        if (uploadRef.current) return;
        const v = viewRef.current;
        if (v.mode !== "list" && v.mode !== "page") return;
        if (e.type === "over") setOver(true);
        else if (e.type === "leave") setOver(false);
        else {
          setOver(false);
          if (!e.paths.length) return;
          if (v.mode === "page") setUpload({ mid: v.mid, paths: e.paths });
          else {
            const pdf = e.paths.find((p) => /\.pdf$/i.test(p)) ?? e.paths[0];
            void createRef.current(stem(pdf), e.paths);
          }
        }
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cur = view.mode !== "list" ? ms.list.find((m) => m.id === view.mid) : undefined;
  const uploadMs = upload ? ms.list.find((m) => m.id === upload.mid) : undefined;

  const uploadDialog = upload && uploadMs && (
    <VersionUpload
      pid={project.id}
      ms={uploadMs}
      repo={project.repo}
      initialPaths={upload.paths}
      preset={upload.preset}
      onSave={async (next, v) => {
        await ms.save(next);
        showToast({
          text: t("ms.up.saved", { v: `v${v.n}` }),
          actions: mainPdf(v) ? [{ label: t("ms.open"), onClick: () => setView({ mode: "read", mid: next.id, v: v.n, nonce: Date.now() }) }] : [],
        });
        const local = readLocal(project.id, next.id);
        if (local.pdf || local.folder || local.word) {
          const st = await api.manuscriptPathStatus([local.pdf, local.folder ?? local.word].filter((x): x is string => !!x)).catch(() => [] as PathStatus[]);
          writeLocal(project.id, next.id, {
            ...local,
            savedPdf: st.find((s) => s.path === local.pdf)?.modified ?? local.savedPdf,
            savedSrc: st.find((s) => s.path === (local.folder ?? local.word))?.modified ?? local.savedSrc,
          });
        }
      }}
      onClose={() => setUpload(null)}
    />
  );

  if (view.mode === "read" && cur) {
    const v = versionByN(cur, view.v) ?? latest(cur);
    if (v)
      return (
        <div className="ms-full">
          <ManuscriptReader
            key={`${cur.id}-${v.n}`}
            pid={project.id}
            ms={cur}
            version={v}
            initial={view.page || view.q ? { page: view.page, q: view.q, nonce: view.nonce } : null}
            onBack={() => setView({ mode: "page", mid: cur.id })}
            onSwitch={(n) => setView({ mode: "read", mid: cur.id, v: n, nonce: Date.now() })}
            onCompare={(a, b) => setView({ mode: "compare", mid: cur.id, a, b })}
            onAppendNotes={(text) => void ms.save({ ...cur, body: `${cur.body.trimEnd()}\n\n${text}` })}
          />
        </div>
      );
  }
  if (view.mode === "compare" && cur) {
    return (
      <div className="ms-full">
        <ManuscriptCompare
          pid={project.id}
          ms={cur}
          a={view.a}
          b={view.b}
          onBack={() => setView({ mode: "page", mid: cur.id })}
          onChange={(a, b) => setView({ mode: "compare", mid: cur.id, a, b })}
          onOpen={(v, page) => setView({ mode: "read", mid: cur.id, v, page, nonce: Date.now() })}
        />
      </div>
    );
  }
  if (view.mode === "page" && cur) {
    return (
      <>
        <MsPage
          key={cur.id}
          project={project}
          m={cur}
          dataDir={dataDir}
          over={over}
          onBack={() => setView({ mode: "list" })}
          onSave={ms.save}
          onDelete={async () => {
            if (!(await api.confirm(t("ms.deleteConfirm", { title: cur.title || t("ms.untitled") })))) return;
            await ms.remove(cur.id);
            setView({ mode: "list" });
          }}
          onUpload={(paths, preset) => setUpload({ mid: cur.id, paths, preset })}
          onRead={(v, page) => setView({ mode: "read", mid: cur.id, v, page, nonce: Date.now() })}
          onCompare={(a, b) => setView({ mode: "compare", mid: cur.id, a, b })}
        />
        {uploadDialog}
      </>
    );
  }

  // ---------------------------------------------------------------- list
  return (
    <div className={`proj-pane ms-list-pane ${over ? "drop-over" : ""}`}>
      <div className="ms-list-head">
        <h2>{t("ms.title")}</h2>
        <span className="muted small">{t("ms.listHint")}</span>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setCreating("")}>
          <Plus size={15} /> {t("ms.new")}
        </button>
      </div>
      {creating !== null && (
        <input
          className="lib-inline-input ms-new-input"
          autoFocus
          placeholder={t("ms.titlePh")}
          value={creating}
          onChange={(e) => setCreating(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void create(creating);
            if (e.key === "Escape") setCreating(null);
          }}
          onBlur={() => void create(creating)}
        />
      )}
      {ms.loaded && ms.list.length === 0 && creating === null && (
        <div className="empty-state">
          <div className="empty-icon">📄</div>
          <h2>{t("ms.emptyTitle")}</h2>
          <p className="muted">{t("ms.emptyDesc")}</p>
          <button className="btn primary" onClick={() => setCreating("")}>
            <Plus size={15} /> {t("ms.new")}
          </button>
        </div>
      )}
      <div className="ms-cards">
        {ms.list.map((m) => (
          <MsCard key={m.id} m={m} pid={project.id} onOpen={() => setView({ mode: "page", mid: m.id })} />
        ))}
      </div>
      {uploadDialog}
    </div>
  );
}

function MsCard({ m, pid, onOpen }: { m: Manuscript; pid: string; onOpen: () => void }) {
  const { t, fmt } = useI18n();
  const v = latest(m);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (!v) return;
    let alive = true;
    void readReview(pid, m.id, v.n).then((r) => alive && setOpen(r.questions.filter((q) => q.status === "open").length));
    return () => {
      alive = false;
    };
  }, [pid, m.id, v]);
  return (
    <button className="ms-card" onClick={onOpen}>
      <div className="ms-card-top">
        <FileText size={16} className="muted" />
        <strong>{m.title || t("ms.untitled")}</strong>
      </div>
      <div className="ms-card-meta">
        <span className={`ms-status ${m.status}`}>{t(`ms.status.${m.status}` as TKey)}</span>
        {m.venue && <span>{m.venue}</span>}
      </div>
      {v ? (
        <div className="ms-card-ver muted small">
          v{v.n}
          {v.label ? ` · ${v.label}` : ""} · {v.date ? fmt.monthDay(new Date(`${v.date}T00:00`)) : ""}
          {m.versions.length > 1 && ` · ${t("ms.nVersions", { n: m.versions.length })}`}
        </div>
      ) : (
        <div className="ms-card-ver muted small">{t("ms.noVersions")}</div>
      )}
      {m.authors.length > 0 && <div className="ms-card-authors muted small">{m.authors.join(", ")}</div>}
      {!!open && (
        <div className="ms-card-q">
          <MessageCircleQuestion size={12} /> {t("ms.openQuestions", { n: open })}
        </div>
      )}
    </button>
  );
}

// ---------------------------------------------------------------- one paper

function MsPage({
  project,
  m,
  dataDir,
  over,
  onBack,
  onSave,
  onDelete,
  onUpload,
  onRead,
  onCompare,
}: {
  project: Project;
  m: Manuscript;
  dataDir: string;
  over: boolean;
  onBack: () => void;
  onSave: (m: Manuscript) => Promise<void>;
  onDelete: () => void;
  onUpload: (paths?: string[], preset?: { label?: string; marks?: MsMark[]; submission?: string }) => void;
  onRead: (v: number, page?: number) => void;
  onCompare: (a: number, b: number) => void;
}) {
  const { t } = useI18n();
  const [menu, setMenu] = useState(false);
  const [usage, setUsage] = useState<number | null>(null);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [zip, setZip] = useState<{ v: number; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cmpA, setCmpA] = useState<number | null>(null);
  const { store: watch } = useWatch();
  const latestRef = useRef(m);
  latestRef.current = m;
  const bodyTimer = useRef<number | undefined>(undefined);
  const ref = `${project.id}/${m.id}`;
  const current = currentVersion(m);

  const patch = useCallback((p: Partial<Manuscript>) => void onSave({ ...latestRef.current, ...p }).catch((e) => setError(errorText(e))), [onSave]);
  const patchVersion = (n: number, p: Partial<MsVersion>) => patch({ versions: latestRef.current.versions.map((v) => (v.n === n ? { ...v, ...p } : v)) });

  useEffect(() => {
    void api.manuscriptDiskUsage(project.id, m.id).then(setUsage).catch(() => setUsage(null));
  }, [project.id, m.id, m.versions.length]);

  const loadSubs = useCallback(() => {
    void api
      .recordsList(SUBMISSIONS_DIR)
      .then((rs) => setSubs(rs.map(toSubmission).filter((s) => s.manuscript === ref)))
      .catch(() => setSubs([]));
  }, [ref]);
  useEffect(loadSubs, [loadSubs]);

  useEffect(
    () => () => {
      window.clearTimeout(bodyTimer.current);
    },
    [],
  );

  const submit = async () => {
    const v = current;
    const now = new Date().toISOString();
    const s: Submission = {
      id: newId("s"),
      title: m.title || t("ms.untitled"),
      venue: m.venue,
      status: "submitted",
      manuscriptId: "",
      submittedAt: today(),
      deadline: "",
      decisionAt: "",
      papers: [],
      projectId: project.id,
      manuscript: ref,
      coauthors: m.authors,
      history: [{ id: newHistoryId(), date: today(), status: "submitted", note: "", version: v?.n }],
      reviews: [],
      createdAt: now,
      updatedAt: now,
      body: "",
    };
    try {
      await api.recordSave(SUBMISSIONS_DIR, fromSubmission(s));
      if (v)
        patch({
          status: m.status === "drafting" ? "submitted" : m.status,
          versions: m.versions.map((x) => (x.n === v.n ? { ...x, submission: s.id, marks: [...new Set([...(x.marks ?? []), "submitted" as MsMark])] } : x)),
        });
      else if (m.status === "drafting") patch({ status: "submitted" });
      loadSubs();
      showToast({ text: t("ms.sub.created", { venue: m.venue || t("ms.sub.noVenue") }), actions: [{ label: t("ms.open"), onClick: () => openKeroHref(`kero://submission/${s.id}`) }] });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const removeVersion = async (v: MsVersion) => {
    if (!(await api.confirm(t("ms.v.deleteConfirm", { v: `v${v.n}${v.label ? ` ${v.label}` : ""}` })))) return;
    try {
      await api.manuscriptVersionDelete(project.id, m.id, v.n);
      patch({ versions: latestRef.current.versions.filter((x) => x.n !== v.n), current: m.current === v.n ? undefined : m.current });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openFile = async (v: MsVersion, name: string, reveal = false) => {
    try {
      await api.openDataFile(dataPath(dataDir, `${versionDir(project.id, m.id, v.n)}/${name}`), reveal);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const removeFile = async (v: MsVersion, name: string) => {
    if (!(await api.confirm(t("ms.file.removeConfirm", { name })))) return;
    try {
      await api.assetTrash(versionDir(project.id, m.id, v.n), name);
      patchVersion(v.n, { files: v.files.filter((f) => f.name !== name) });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const addFiles = async (v: MsVersion) => {
    const paths = await api.pickFiles(t("ms.file.add"));
    if (!paths.length) return;
    try {
      const found = await api.manuscriptInspect(paths);
      const stored = await api.manuscriptImport(
        project.id,
        m.id,
        v.n,
        found.map((f) => ({ path: f.path, kind: f.kind === "pdf" ? (v.files.some((x) => x.kind === "pdf") ? "supp" : "pdf") : f.kind === "folder" || f.kind === "source" ? "source" : f.kind === "word" ? "word" : "supp" })),
      );
      const cur = versionByN(latestRef.current, v.n) ?? v;
      patchVersion(v.n, { files: [...cur.files, ...stored.map((f) => ({ name: f.name, size: f.size, sha256: f.sha256, kind: f.kind as MsVersion["files"][number]["kind"] }))] });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const copyLink = async (v?: MsVersion) => {
    const md = `[${m.title || t("ms.untitled")}${v ? ` v${v.n}` : ""}](${manuscriptLink(project.id, m.id, v ? { v: v.n } : {})})`;
    try {
      await navigator.clipboard.writeText(md);
      showToast({ text: t("ms.linkCopied") });
    } catch {
      /* clipboard unavailable */
    }
  };

  const versions = [...m.versions].reverse();
  const big = m.versions.flatMap((v) => v.files.filter((f) => f.size > SYNC_LIMIT).map((f) => `v${v.n}/${f.name}`));
  const venues = useMemo(() => watch.items.map((w) => (w.short && w.short !== w.name ? `${w.short} — ${w.name}` : w.name)), [watch.items]);

  return (
    <div className={`proj-pane ms-page ${over ? "drop-over" : ""}`}>
      <div className="ms-page-head">
        <button className="btn subtle" onClick={onBack}>
          <ArrowLeft size={16} /> {t("ms.all")}
        </button>
        <input
          key={`t-${m.title}`}
          className="ms-title-input"
          defaultValue={m.title}
          placeholder={t("ms.titlePh")}
          onBlur={(e) => e.target.value.trim() !== m.title && patch({ title: e.target.value.trim() })}
        />
        <select className={`ms-status-select ${m.status}`} value={m.status} onChange={(e) => patch({ status: e.target.value as Manuscript["status"] })}>
          {MS_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`ms.status.${s}` as TKey)}
            </option>
          ))}
        </select>
        <button className="btn primary" onClick={() => onUpload()}>
          <FilePlus2 size={15} /> {t("ms.newVersion")}
        </button>
        <div className="menu-wrap">
          <button className="icon-btn" onClick={() => setMenu((x) => !x)}>
            <MoreHorizontal size={18} />
          </button>
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              <button onClick={() => (setMenu(false), void copyLink())}>{t("ms.copyLink")}</button>
              <button className="danger" onClick={() => (setMenu(false), onDelete())}>
                {t("ms.delete")}
              </button>
            </div>
          )}
        </div>
      </div>
      {error && (
        <div className="banner error pre">
          <span>{error}</span>
          <button className="icon-btn" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      <section className="card ms-info">
        <div className="field-row">
          <label className="field grow">
            <span>{t("ms.venue")}</span>
            <input key={`v-${m.venue}`} list={`ms-venues-${m.id}`} defaultValue={m.venue} placeholder={t("ms.venuePh")} onBlur={(e) => e.target.value !== m.venue && patch({ venue: e.target.value })} />
            <datalist id={`ms-venues-${m.id}`}>
              {venues.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </label>
          <label className="field grow">
            <span>{t("ms.overleaf")}</span>
            <div className="inline-row">
              <input key={`o-${m.overleaf ?? ""}`} defaultValue={m.overleaf ?? ""} placeholder="https://www.overleaf.com/project/…" onBlur={(e) => e.target.value.trim() !== (m.overleaf ?? "") && patch({ overleaf: e.target.value.trim() || undefined })} />
              {m.overleaf && /^https?:\/\//.test(m.overleaf) && (
                <button className="icon-btn" title={t("ms.openOverleaf")} onClick={() => void api.openUrl(m.overleaf!)}>
                  <ExternalLink size={14} />
                </button>
              )}
            </div>
          </label>
        </div>
        <div className="field">
          <span>{t("ms.authors")}</span>
          <TagInput values={m.authors} onChange={(authors) => patch({ authors })} placeholder={t("ms.addAuthor")} />
        </div>
        {m.overleaf && <p className="muted small ms-hint">{t("ms.overleafHint")}</p>}
      </section>

      <LocalBox pid={project.id} mid={m.id} last={latest(m)} onSave={(paths) => onUpload(paths)} />

      <section className="card">
        <div className="subsection-head">
          <h3>{t("ms.versions")}</h3>
          {usage !== null && usage > 0 && <span className="muted small">{t("ms.usage", { size: fmtSize(usage) })}</span>}
          <span className="spacer" />
          {m.versions.filter((v) => mainPdf(v)).length >= 2 && (
            <span className="ms-cmp-pick">
              <select value={cmpA ?? ""} onChange={(e) => setCmpA(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{t("ms.compareWhich")}</option>
                {m.versions
                  .filter((v) => mainPdf(v))
                  .map((v) => (
                    <option key={v.n} value={v.n}>
                      v{v.n} {v.label}
                    </option>
                  ))}
              </select>
              {cmpA !== null && (
                <button className="btn small" onClick={() => onCompare(cmpA, (current && current.n !== cmpA ? current : latest(m))!.n)}>
                  <GitCompare size={13} /> {t("ms.compareWithCurrent", { v: `v${(current && current.n !== cmpA ? current : latest(m))!.n}` })}
                </button>
              )}
            </span>
          )}
        </div>
        {big.length > 0 && <p className="ms-warn small">{t("ms.bigFiles", { files: big.join(", ") })}</p>}
        {versions.length === 0 && (
          <div className="ms-drop-empty" onClick={() => onUpload()}>
            <FilePlus2 size={22} />
            <p>{t("ms.firstVersionHint")}</p>
          </div>
        )}
        <div className="ms-versions">
          {versions.map((v) => {
            const prev = m.versions.filter((x) => x.n < v.n).pop();
            return (
              <VersionCard
                key={v.n}
                pid={project.id}
                m={m}
                v={v}
                isCurrent={current?.n === v.n}
                isLatest={latest(m)?.n === v.n}
                prev={prev}
                subs={subs}
                onPatch={(p) => patchVersion(v.n, p)}
                onRead={(page) => onRead(v.n, page)}
                onCompare={() => prev && onCompare(prev.n, v.n)}
                onCurrent={() => patch({ current: latest(m)?.n === v.n ? undefined : v.n })}
                onOpenFile={(name, reveal) => void openFile(v, name, reveal)}
                onZip={(name) => setZip({ v: v.n, name })}
                onRemoveFile={(name) => void removeFile(v, name)}
                onAddFiles={() => void addFiles(v)}
                onDelete={() => void removeVersion(v)}
                onCopyLink={() => void copyLink(v)}
              />
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="subsection-head">
          <h3>{t("ms.subs")}</h3>
          <span className="spacer" />
          <button className="btn small" onClick={() => void submit()} title={t("ms.sub.hint")}>
            <Send size={13} /> {m.venue ? t("ms.sub.submitTo", { venue: m.venue }) : t("ms.sub.submit")}
          </button>
        </div>
        {subs.length === 0 && <p className="muted small">{t("ms.sub.none")}</p>}
        <ul className="ms-subs">
          {subs.map((s) => (
            <li key={s.id}>
              <span className={`sub-pill ${s.status}`}>{t(STATUS_KEY[s.status])}</span>
              <button className="link" onClick={() => openKeroHref(`kero://submission/${s.id}`)}>
                {s.venue || s.title}
              </button>
              <span className="muted small">{s.submittedAt}</span>
              {m.versions.filter((v) => v.submission === s.id).map((v) => (
                <span key={v.n} className="chip small">
                  v{v.n}
                </span>
              ))}
            </li>
          ))}
        </ul>
      </section>

      <section className="card ms-notes">
        <div className="subsection-head">
          <h3>{t("ms.notes")}</h3>
        </div>
        <MarkdownEditor
          docKey={`ms-${m.id}`}
          value={m.body}
          onChange={(body) => {
            latestRef.current = { ...latestRef.current, body };
            window.clearTimeout(bodyTimer.current);
            bodyTimer.current = window.setTimeout(() => void onSave(latestRef.current), 800);
          }}
          placeholder={t("ms.notesPh")}
          className="compact"
          zoomKey="manuscript"
          assetBase={dataPath(dataDir, `projects/${project.id}`)}
          attachDir={`projects/${project.id}/assets`}
          onLink={openKeroHref}
        />
      </section>
      {zip && <ZipBrowser pid={project.id} mid={m.id} v={zip.v} name={zip.name} onClose={() => setZip(null)} />}
    </div>
  );
}

function VersionCard({
  pid,
  m,
  v,
  isCurrent,
  isLatest,
  prev,
  subs,
  onPatch,
  onRead,
  onCompare,
  onCurrent,
  onOpenFile,
  onZip,
  onRemoveFile,
  onAddFiles,
  onDelete,
  onCopyLink,
}: {
  pid: string;
  m: Manuscript;
  v: MsVersion;
  isCurrent: boolean;
  isLatest: boolean;
  prev?: MsVersion;
  subs: Submission[];
  onPatch: (p: Partial<MsVersion>) => void;
  onRead: (page?: number) => void;
  onCompare: () => void;
  onCurrent: () => void;
  onOpenFile: (name: string, reveal?: boolean) => void;
  onZip: (name: string) => void;
  onRemoveFile: (name: string) => void;
  onAddFiles: () => void;
  onDelete: () => void;
  onCopyLink: () => void;
}) {
  const { t, fmt } = useI18n();
  const [edit, setEdit] = useState(false);
  const [menu, setMenu] = useState(false);
  const [qs, setQs] = useState<{ open: number; all: number } | null>(null);
  const pdf = mainPdf(v);
  const sub = v.submission ? subs.find((s) => s.id === v.submission) : undefined;

  useEffect(() => {
    let alive = true;
    void readReview(pid, m.id, v.n).then((r) => alive && setQs({ open: r.questions.filter((q) => q.status === "open").length, all: r.questions.length }));
    return () => {
      alive = false;
    };
  }, [pid, m.id, v.n]);

  const toggleMark = (mk: MsMark) => {
    const cur = v.marks ?? [];
    const next = cur.includes(mk) ? cur.filter((x) => x !== mk) : [...cur, mk];
    onPatch({ marks: next.length ? next : undefined });
  };

  return (
    <div className={`ms-version ${isCurrent ? "current" : ""}`}>
      <div className="ms-v-head">
        <span className="ms-v-n">v{v.n}</span>
        <strong className="ms-v-label">{v.label}</strong>
        <span className="muted small">{v.date ? fmt.date(new Date(`${v.date}T00:00`)) : ""}</span>
        {isCurrent && !isLatest && (
          <span className="chip small on" title={t("ms.v.currentHint")}>
            <Star size={10} /> {t("ms.v.current")}
          </span>
        )}
        {(v.marks ?? []).map((mk) => (
          <span key={mk} className={`ms-mark ${mk}`}>
            {t(`ms.mark.${mk}` as TKey)}
            {mk === "preprint" && v.arxiv ? ` ${v.arxiv}` : ""}
            {mk === "final" && v.doi ? ` ${v.doi}` : ""}
          </span>
        ))}
        {sub && (
          <button className="ms-mark sub" onClick={() => openKeroHref(`kero://submission/${sub.id}`)} title={t("ms.v.toSubmission")}>
            <Send size={10} /> {sub.venue || sub.title}
          </button>
        )}
        {v.commit && (
          <span className="ms-commit muted small" title={t("ms.v.commit")}>
            <GitCommitHorizontal size={11} /> {v.commit.slice(0, 7)}
          </span>
        )}
        <span className="spacer" />
        {qs && qs.all > 0 && (
          <button className="ms-v-qs" onClick={() => onRead()} title={t("ms.q.title")}>
            <MessageCircleQuestion size={12} /> {qs.open > 0 ? t("ms.openQuestions", { n: qs.open }) : t("ms.allDone", { n: qs.all })}
          </button>
        )}
        {pdf && (
          <button className="btn small" onClick={() => onRead()}>
            {t("ms.v.read")}
          </button>
        )}
        {prev && pdf && mainPdf(prev) && (
          <button className="btn small ghost" onClick={onCompare} title={t("ms.compareWith", { v: `v${prev.n}` })}>
            <GitCompare size={13} /> {t("ms.compareShort", { v: `v${prev.n}` })}
          </button>
        )}
        <button className={`icon-btn ${edit ? "on" : ""}`} title={t("ms.v.edit")} onClick={() => setEdit((e) => !e)}>
          <Pencil size={14} />
        </button>
        <div className="menu-wrap">
          <button className="icon-btn" onClick={() => setMenu((x) => !x)}>
            <MoreHorizontal size={16} />
          </button>
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              <button onClick={() => (setMenu(false), onCurrent())}>{isCurrent && !isLatest ? t("ms.v.unsetCurrent") : t("ms.v.setCurrent")}</button>
              <button onClick={() => (setMenu(false), onAddFiles())}>{t("ms.file.add")}</button>
              <button onClick={() => (setMenu(false), onCopyLink())}>{t("ms.copyLink")}</button>
              <button className="danger" onClick={() => (setMenu(false), onDelete())}>
                {t("ms.v.delete")}
              </button>
            </div>
          )}
        </div>
      </div>
      {!edit && v.notes && <p className="ms-v-notes">{v.notes}</p>}
      {edit && (
        <div className="ms-v-edit">
          <div className="field-row">
            <label className="field grow">
              <span>{t("ms.v.label")}</span>
              <input list="ms-label-presets-edit" defaultValue={v.label} onBlur={(e) => e.target.value !== v.label && onPatch({ label: e.target.value })} />
              <datalist id="ms-label-presets-edit">
                {LABEL_PRESETS.map((k) => (
                  <option key={k} value={t(k)} />
                ))}
              </datalist>
            </label>
            <label className="field">
              <span>{t("ms.v.date")}</span>
              <DateField value={v.date} clearable={false} onChange={(date) => onPatch({ date })} />
            </label>
          </div>
          <label className="field">
            <span>{t("ms.v.notes")}</span>
            <textarea rows={3} defaultValue={v.notes} placeholder={t("ms.v.notesPh")} onBlur={(e) => e.target.value !== v.notes && onPatch({ notes: e.target.value })} />
          </label>
          <div className="field">
            <span>{t("ms.v.marks")}</span>
            <div className="inline-row wrap">
              {MS_MARKS.map((mk) => (
                <button key={mk} type="button" className={`chip ${(v.marks ?? []).includes(mk) ? "on" : ""}`} onClick={() => toggleMark(mk)}>
                  {t(`ms.mark.${mk}` as TKey)}
                </button>
              ))}
            </div>
          </div>
          <div className="field-row">
            {(v.marks ?? []).includes("preprint") && (
              <label className="field grow">
                <span>arXiv</span>
                <input defaultValue={v.arxiv ?? ""} placeholder="2410.01234v2" onBlur={(e) => e.target.value !== (v.arxiv ?? "") && onPatch({ arxiv: e.target.value.trim() || undefined })} />
              </label>
            )}
            {(v.marks ?? []).includes("final") && (
              <label className="field grow">
                <span>DOI</span>
                <input defaultValue={v.doi ?? ""} placeholder="10.1109/…" onBlur={(e) => e.target.value !== (v.doi ?? "") && onPatch({ doi: e.target.value.trim() || undefined })} />
              </label>
            )}
            <label className="field grow">
              <span>{t("ms.v.commit")}</span>
              <input defaultValue={v.commit ?? ""} placeholder={t("ms.v.commitPh")} onBlur={(e) => e.target.value !== (v.commit ?? "") && onPatch({ commit: e.target.value.trim() || undefined })} />
            </label>
          </div>
        </div>
      )}
      <div className="ms-files">
        {v.files.map((f) => {
          const zipLike = /\.(zip|docx)$/i.test(f.name);
          return (
            <span key={f.name} className={`ms-file ${f.kind}`}>
              <span className={`ms-file-dot ${f.kind}`} />
              <button
                className="ms-file-name"
                title={`${t(`ms.kind.${f.kind}` as TKey)} · ${fmtSize(f.size)}`}
                onClick={() => (f.kind === "pdf" ? onRead() : zipLike ? onZip(f.name) : onOpenFile(f.name))}
              >
                {f.name}
              </button>
              <em>{fmtSize(f.size)}</em>
              {zipLike && (
                <button className="icon-btn tiny" title={t("ms.file.browse")} onClick={() => onZip(f.name)}>
                  <FileArchive size={11} />
                </button>
              )}
              <button className="icon-btn tiny" title={t("common.open")} onClick={() => onOpenFile(f.name)}>
                <ExternalLink size={11} />
              </button>
              <button className="icon-btn tiny" title={isMac ? t("common.revealMac") : t("common.revealWin")} onClick={() => onOpenFile(f.name, true)}>
                <FolderOpen size={11} />
              </button>
              {edit && (
                <button className="icon-btn tiny danger" title={t("common.remove")} onClick={() => onRemoveFile(f.name)}>
                  <Trash2 size={11} />
                </button>
              )}
            </span>
          );
        })}
        {v.files.length === 0 && <span className="muted small">{t("ms.v.noFiles")}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- linked local files

function LocalBox({ pid, mid, last, onSave }: { pid: string; mid: string; last?: MsVersion; onSave: (paths: string[]) => void }) {
  const { t, fmt } = useI18n();
  const [link, setLink] = useState<LocalLink>(() => readLocal(pid, mid));
  const [status, setStatus] = useState<PathStatus[]>([]);
  const [checking, setChecking] = useState(false);
  const linkRef = useRef(link);
  linkRef.current = link;

  const set = (next: LocalLink) => {
    setLink(next);
    writeLocal(pid, mid, next);
  };

  const check = useCallback(async () => {
    const l = linkRef.current;
    const paths = [l.pdf, l.folder, l.word].filter((x): x is string => !!x);
    if (!paths.length) {
      setStatus([]);
      return;
    }
    setChecking(true);
    try {
      setStatus(await api.manuscriptPathStatus(paths));
    } catch {
      setStatus([]);
    } finally {
      setChecking(false);
    }
  }, []);

  // Look again every few seconds while the page is open and when Kero comes to the front.
  useEffect(() => {
    void check();
    const id = window.setInterval(() => document.visibilityState === "visible" && void check(), 8000);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [check, link.pdf, link.folder, link.word]);

  // A link saved on another computer's data isn't here; start fresh per paper.
  useEffect(() => setLink(readLocal(pid, mid)), [pid, mid]);

  const st = (p?: string) => (p ? status.find((s) => s.path === p) : undefined);
  const pdfSt = st(link.pdf);
  const srcPath = link.folder ?? link.word;
  const srcSt = st(srcPath);
  const newer = (s: PathStatus | undefined, saved?: number) => !!s?.exists && s.modified > 0 && (!saved || s.modified > saved + 1000);
  const changed = newer(pdfSt, link.savedPdf) || newer(srcSt, link.savedSrc);
  const has = !!(link.pdf || link.folder || link.word);
  const name = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const when = (s?: PathStatus) => (s?.exists && s.modified ? `${fmt.monthDay(new Date(s.modified))} ${fmt.time(new Date(s.modified))}` : "");

  const pickPdf = async () => {
    const [p] = await api.pickPdfs(t("ms.local.pickPdf"), false);
    if (p) set({ ...link, pdf: p, savedPdf: undefined });
  };
  const pickFolder = async () => {
    const f = await api.pickFolder(t("ms.local.pickFolder"));
    if (f) set({ ...link, folder: f, word: undefined, savedSrc: undefined });
  };
  const pickWord = async () => {
    const [f] = await api.pickFiles(t("ms.local.pickWord"));
    if (f) set({ ...link, word: f, folder: undefined, savedSrc: undefined });
  };

  return (
    <section className={`card ms-local ${changed ? "changed" : ""}`}>
      <div className="subsection-head">
        <h3>{t("ms.local.title")}</h3>
        <span className="muted small">{t("ms.local.thisComputer")}</span>
        <span className="spacer" />
        {has && (
          <button className="icon-btn" title={t("ms.local.check")} onClick={() => void check()}>
            {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
          </button>
        )}
      </div>
      {!has && <p className="muted small">{t("ms.local.hint")}</p>}
      <div className="ms-local-rows">
        {link.pdf ? (
          <div className="ms-local-row">
            <FileText size={14} className="muted" />
            <span className="ms-local-name" title={link.pdf}>
              {name(link.pdf)}
            </span>
            <span className={`muted small ${pdfSt && !pdfSt.exists ? "warn" : ""}`}>{pdfSt && !pdfSt.exists ? t("ms.local.missing") : when(pdfSt)}</span>
            {newer(pdfSt, link.savedPdf) && <span className="ms-local-new">{t("ms.local.updated")}</span>}
            <button className="icon-btn tiny" onClick={() => set({ ...link, pdf: undefined, savedPdf: undefined })}>
              <X size={12} />
            </button>
          </div>
        ) : (
          <button className="btn small ghost" onClick={() => void pickPdf()}>
            <Link2 size={12} /> {t("ms.local.linkPdf")}
          </button>
        )}
        {srcPath ? (
          <div className="ms-local-row">
            {link.folder ? <FolderOpen size={14} className="muted" /> : <FileText size={14} className="muted" />}
            <span className="ms-local-name" title={srcPath}>
              {name(srcPath)}
              {link.folder ? "/" : ""}
            </span>
            <span className={`muted small ${srcSt && !srcSt.exists ? "warn" : ""}`}>{srcSt && !srcSt.exists ? t("ms.local.missing") : when(srcSt)}</span>
            {newer(srcSt, link.savedSrc) && <span className="ms-local-new">{t("ms.local.updated")}</span>}
            <button className="icon-btn tiny" onClick={() => set({ ...link, folder: undefined, word: undefined, savedSrc: undefined })}>
              <X size={12} />
            </button>
          </div>
        ) : (
          <span className="inline-row">
            <button className="btn small ghost" onClick={() => void pickFolder()}>
              <FolderOpen size={12} /> {t("ms.local.linkFolder")}
            </button>
            <button className="btn small ghost" onClick={() => void pickWord()}>
              <FileText size={12} /> {t("ms.local.linkWord")}
            </button>
          </span>
        )}
      </div>
      {has && (
        <div className="ms-local-foot">
          <span className="muted small">
            {changed ? t("ms.local.changedHint", { v: last ? `v${last.n}` : "" }) : last ? t("ms.local.sameHint", { v: `v${last.n}` }) : t("ms.local.firstHint")}
          </span>
          <span className="spacer" />
          <button className={`btn small ${changed ? "primary" : ""}`} onClick={() => onSave([link.pdf, srcPath].filter((x): x is string => !!x))}>
            <FilePlus2 size={13} /> {t("ms.local.save")}
          </button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- inside a zip / .docx

function ZipBrowser({ pid, mid, v, name, onClose }: { pid: string; mid: string; v: number; name: string; onClose: () => void }) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<ZipEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ path: string; text?: string; img?: string } | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    void api
      .manuscriptZipList(pid, mid, v, name)
      .then(setEntries)
      .catch((e) => setError(errorText(e)));
  }, [pid, mid, v, name]);

  useEffect(() => () => void (open?.img && URL.revokeObjectURL(open.img)), [open]);

  const show = async (e: ZipEntry) => {
    try {
      const bytes = await api.manuscriptZipRead(pid, mid, v, name, e.path);
      if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(e.path)) {
        const type = /\.svg$/i.test(e.path) ? "image/svg+xml" : `image/${(e.path.split(".").pop() ?? "png").toLowerCase().replace("jpg", "jpeg")}`;
        setOpen({ path: e.path, img: URL.createObjectURL(new Blob([bytes], { type })) });
      } else if (/\.(tex|bib|txt|md|sty|cls|bst|bbl|csv|json|xml|py|m|r)$/i.test(e.path) || e.size < 200_000) {
        setOpen({ path: e.path, text: new TextDecoder().decode(bytes) });
      } else setOpen({ path: e.path, text: t("ms.zip.binary") });
    } catch (err) {
      setError(errorText(err));
    }
  };

  const list = (entries ?? []).filter((e) => !q || e.path.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide ms-zip" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <FileArchive size={17} />
          <h2>
            {name} <span className="muted small">v{v}</span>
          </h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {error && <div className="banner error pre">{error}</div>}
        <div className="ms-zip-body">
          <div className="ms-zip-list">
            <input className="ms-zip-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("ms.zip.search")} />
            {!entries && !error && <div className="muted small pad">{t("common.loading")}</div>}
            {list.map((e) => (
              <button key={e.path} className={`ms-zip-row ${open?.path === e.path ? "on" : ""}`} onClick={() => void show(e)}>
                <span>{e.path}</span>
                <em>{fmtSize(e.size)}</em>
              </button>
            ))}
          </div>
          <div className="ms-zip-view">
            {!open && <div className="muted small pad">{t("ms.zip.pick", { n: entries?.length ?? 0 })}</div>}
            {open?.img && <img src={open.img} alt={open.path} />}
            {open?.text !== undefined && <pre>{open.text}</pre>}
          </div>
        </div>
      </div>
    </div>
  );
}
