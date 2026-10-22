// "New version" of a project paper: drop / pick the PDF together with its sources (a LaTeX folder
// is saved as a zip without build files, Overleaf's "Source" zip or a .docx as they are) and
// supplements; name it, say what changed, mark it; carry the questions not dealt with yet over
// to the new version (found again by their quoted text).
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FilePlus2, Folder, FolderOpen, Github, Loader2, X } from "lucide-react";
import { api, errorText, isTauri } from "../../lib/api";
import { today } from "../../lib/records";
import type { MsInspected } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { DateField } from "../../components/DateField";
import {
  fmtSize,
  latest,
  mainPdf,
  MS_FILE_KINDS,
  MS_MARKS,
  nextNumber,
  readReview,
  SYNC_LIMIT,
  versionDir,
  writeReview,
  type Manuscript,
  type MsFileKind,
  type MsMark,
  type MsQuestion,
  type MsVersion,
} from "../../lib/manuscripts";
import { openPdf } from "../../lib/pdf";
import { locateQuote, readDocText } from "../../lib/pdftext";

export const LABEL_PRESETS: TKey[] = ["ms.label.draft", "ms.label.internal", "ms.label.submitted", "ms.label.r1", "ms.label.r2", "ms.label.camera", "ms.label.arxiv", "ms.label.final"];

interface Item extends MsInspected {
  use: MsFileKind;
}

function defaultUse(x: MsInspected, hasPdf: boolean): MsFileKind {
  if (x.kind === "pdf") return hasPdf ? "supp" : "pdf";
  if (x.kind === "folder" || x.kind === "source") return "source";
  if (x.kind === "word") return "word";
  return "supp";
}

/** Questions still open on `from`, carried to version `to` and found again in its PDF. */
export async function carryQuestions(pid: string, ms: Manuscript, from: MsVersion, to: MsVersion): Promise<{ moved: number; lost: number }> {
  const prev = await readReview(pid, ms.id, from.n);
  const open = prev.questions.filter((q) => q.status === "open");
  if (!open.length) return { moved: 0, lost: 0 };
  const pdf = mainPdf(to);
  let doc: Awaited<ReturnType<typeof readDocText>> | null = null;
  if (pdf) {
    try {
      const pdfDoc = await openPdf(await api.assetBytes(versionDir(pid, ms.id, to.n), pdf.name));
      doc = await readDocText(pdfDoc);
      void pdfDoc.destroy();
    } catch {
      doc = null;
    }
  }
  let lost = 0;
  const now = new Date().toISOString();
  const carried: MsQuestion[] = open.map((q) => {
    const base: MsQuestion = { ...q, id: `${q.id.slice(0, 20)}-v${to.n}`, from: { v: from.n, id: q.id }, createdAt: q.createdAt, updatedAt: now, lost: false };
    if (!q.anchor) return base;
    const found = doc && q.anchor.quote ? locateQuote(doc, q.anchor.quote, q.anchor.page) : null;
    if (found) return { ...base, anchor: { ...q.anchor, page: found.page, rects: found.rects } };
    lost++;
    return { ...base, lost: true };
  });
  const cur = await readReview(pid, ms.id, to.n);
  const have = new Set(cur.questions.map((q) => q.id));
  await writeReview(pid, ms.id, to.n, { ...cur, questions: [...cur.questions, ...carried.filter((q) => !have.has(q.id))] });
  return { moved: carried.length, lost };
}

export function VersionUpload({
  pid,
  ms,
  repo,
  initialPaths,
  preset,
  onSave,
  onClose,
}: {
  pid: string;
  ms: Manuscript;
  /** GitHub repository for "source from GitHub". */
  repo?: string;
  initialPaths?: string[];
  preset?: { label?: string; notes?: string; marks?: MsMark[]; submission?: string };
  /** Saves the manuscript record (with the new version added). */
  onSave: (ms: Manuscript, v: MsVersion) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const n = nextNumber(ms);
  const prev = latest(ms);
  const [items, setItems] = useState<Item[]>([]);
  const [label, setLabel] = useState(preset?.label ?? (ms.versions.length ? "" : t("ms.label.draft")));
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState(preset?.notes ?? "");
  const [marks, setMarks] = useState<MsMark[]>(preset?.marks ?? []);
  const [commit, setCommit] = useState("");
  const [gh, setGh] = useState<{ on: boolean; repo: string; ref: string }>({ on: false, repo: ms.repo || repo || "", ref: "" });
  const [carry, setCarry] = useState(true);
  const [openCount, setOpenCount] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!prev) return;
    void readReview(pid, ms.id, prev.n).then((r) => setOpenCount(r.questions.filter((q) => q.status === "open").length));
  }, [pid, ms.id, prev]);

  const add = async (paths: string[]) => {
    const fresh = paths.filter((p) => !items.some((i) => i.path === p));
    if (!fresh.length) return;
    setError(null);
    setBusy(t("ms.up.reading"));
    try {
      const found = await api.manuscriptInspect(fresh);
      setItems((cur) => {
        let hasPdf = cur.some((i) => i.use === "pdf");
        const next = [...cur];
        for (const f of found) {
          const use = defaultUse(f, hasPdf);
          if (use === "pdf") hasPdf = true;
          next.push({ ...f, use });
        }
        return next;
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    if (initialPaths?.length) void addRef.current(initialPaths);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Files dropped onto the window while the dialog is open.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onFileDrop((e) => {
        if (busyRef.current) return;
        if (e.type === "over") setOver(true);
        else if (e.type === "leave") setOver(false);
        else {
          setOver(false);
          void addRef.current(e.paths);
        }
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  const pdfItem = items.find((i) => i.use === "pdf");
  const dupOf = useMemo(() => {
    if (!pdfItem?.sha256) return null;
    return ms.versions.find((v) => v.files.some((f) => f.sha256 && f.sha256 === pdfItem.sha256)) ?? null;
  }, [pdfItem, ms.versions]);
  const tooBig = items.filter((i) => i.size > SYNC_LIMIT);

  const save = async () => {
    if (!items.length && !gh.on) return;
    busyRef.current = true;
    setError(null);
    try {
      setBusy(items.some((i) => i.isDir) ? t("ms.up.zipping") : t("ms.up.copying"));
      const stored = items.length ? await api.manuscriptImport(pid, ms.id, n, items.map((i) => ({ path: i.path, kind: i.use }))) : [];
      let sha = commit.trim();
      if (gh.on && gh.repo.trim()) {
        setBusy(t("ms.up.github"));
        const f = await api.manuscriptImportGithub(pid, ms.id, n, gh.repo.trim(), gh.ref.trim());
        stored.push(f);
        const m = f.name.match(/-([0-9a-f]{7,12})\.zip$/);
        if (!sha && m) sha = m[1];
      }
      const version: MsVersion = {
        n,
        label: label.trim() || t("ms.vN", { n }),
        date: date || today(),
        notes: notes.trim(),
        files: stored.map((f) => ({ name: f.name, size: f.size, sha256: f.sha256, kind: (MS_FILE_KINDS.includes(f.kind as MsFileKind) ? f.kind : "other") as MsFileKind })),
        marks: marks.length ? marks : undefined,
        submission: preset?.submission,
        commit: sha || undefined,
        createdAt: new Date().toISOString(),
      };
      setBusy(t("ms.up.saving"));
      await onSave({ ...ms, versions: [...ms.versions, version] }, version);
      if (carry && prev && openCount > 0) {
        setBusy(t("ms.up.carrying"));
        await carryQuestions(pid, ms, prev, version).catch(() => null);
      }
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const pickFiles = async () => add(await api.pickFiles(t("ms.up.pickFiles")));
  const pickFolder = async () => {
    const f = await api.pickFolder(t("ms.up.pickFolder"));
    if (f) await add([f]);
  };

  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className={`modal wide ms-upload ${over ? "drop-over" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <FilePlus2 size={17} />
          <h2>{t("ms.up.title", { n, title: ms.title || t("ms.untitled") })}</h2>
          <button className="icon-btn" onClick={onClose} disabled={!!busy}>
            <X size={16} />
          </button>
        </div>

        <div className="ms-drop">
          <p className="muted small">{t("ms.up.dropHint")}</p>
          <div className="inline-row">
            <button className="btn small" onClick={() => void pickFiles()} disabled={!!busy}>
              <FilePlus2 size={13} /> {t("ms.up.pickFiles")}
            </button>
            <button className="btn small" onClick={() => void pickFolder()} disabled={!!busy}>
              <FolderOpen size={13} /> {t("ms.up.pickFolder")}
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="ms-up-items">
            {items.map((i) => (
              <div key={i.path} className="ms-up-item">
                {i.isDir ? <Folder size={15} className="muted" /> : <span className={`ms-file-dot ${i.use}`} />}
                <div className="ms-up-name">
                  <span title={i.path}>{i.isDir ? `${i.name}/` : i.name}</span>
                  <em className="muted small">
                    {i.isDir ? t("ms.up.folderInfo", { n: i.files, size: fmtSize(i.size) }) : fmtSize(i.size)}
                    {i.size > SYNC_LIMIT && <span className="warn"> · {t("ms.up.tooBigSync")}</span>}
                  </em>
                </div>
                <select value={i.use} onChange={(e) => setItems((cur) => cur.map((x) => (x.path === i.path ? { ...x, use: e.target.value as MsFileKind } : x)))}>
                  {MS_FILE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`ms.kind.${k}` as TKey)}
                    </option>
                  ))}
                </select>
                <button className="icon-btn" onClick={() => setItems((cur) => cur.filter((x) => x.path !== i.path))} disabled={!!busy}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        {items.length > 0 && !pdfItem && (
          <p className="ms-warn">
            <AlertTriangle size={14} /> {t("ms.up.noPdf")}
          </p>
        )}
        {dupOf && (
          <p className="ms-warn">
            <AlertTriangle size={14} /> {t("ms.up.duplicate", { v: `v${dupOf.n}${dupOf.label ? ` ${dupOf.label}` : ""}` })}
          </p>
        )}
        {tooBig.length > 0 && (
          <p className="ms-warn">
            <AlertTriangle size={14} /> {t("ms.up.tooBigHint")}
          </p>
        )}

        <div className="field-row">
          <label className="field grow">
            <span>{t("ms.v.label")}</span>
            <input list="ms-label-presets" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("ms.v.labelPh")} />
            <datalist id="ms-label-presets">
              {LABEL_PRESETS.map((k) => (
                <option key={k} value={t(k)} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>{t("ms.v.date")}</span>
            <DateField value={date} clearable={false} onChange={setDate} />
          </label>
        </div>
        <label className="field">
          <span>{t("ms.v.notes")}</span>
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("ms.v.notesPh")} />
        </label>
        <div className="field">
          <span>{t("ms.v.marks")}</span>
          <div className="inline-row wrap">
            {MS_MARKS.map((m) => (
              <button key={m} type="button" className={`chip ${marks.includes(m) ? "on" : ""}`} onClick={() => setMarks((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]))}>
                {t(`ms.mark.${m}` as TKey)}
              </button>
            ))}
          </div>
        </div>
        <details className="ms-up-more">
          <summary>{t("ms.up.more")}</summary>
          <label className="check">
            <input type="checkbox" checked={gh.on} onChange={(e) => setGh({ ...gh, on: e.target.checked })} />
            <Github size={13} /> {t("ms.up.fromGithub")}
          </label>
          {gh.on && (
            <div className="field-row">
              <label className="field grow">
                <span>{t("ms.repo")}</span>
                <input value={gh.repo} onChange={(e) => setGh({ ...gh, repo: e.target.value })} placeholder="owner/name" />
              </label>
              <label className="field">
                <span>{t("ms.up.ref")}</span>
                <input value={gh.ref} onChange={(e) => setGh({ ...gh, ref: e.target.value })} placeholder="main / a1b2c3d" />
              </label>
            </div>
          )}
          <label className="field">
            <span>{t("ms.v.commit")}</span>
            <input value={commit} onChange={(e) => setCommit(e.target.value)} placeholder={t("ms.v.commitPh")} />
          </label>
        </details>
        {prev && openCount > 0 && (
          <label className="check">
            <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
            {t("ms.up.carry", { n: openCount, v: `v${prev.n}` })}
          </label>
        )}
        {!isTauri && <p className="muted small">{t("ms.up.previewNote")}</p>}
        {error && <div className="banner error pre">{error}</div>}
        <div className="modal-actions">
          {busy && (
            <span className="muted small ms-busy">
              <Loader2 size={13} className="spin" /> {busy}
            </span>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={!!busy}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={() => void save()} disabled={!!busy || (!items.length && !gh.on)}>
            {t("ms.up.save", { n })}
          </button>
        </div>
      </div>
    </div>
  );
}
