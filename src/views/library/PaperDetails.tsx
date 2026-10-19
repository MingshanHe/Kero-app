import { useEffect, useState } from "react";
import { BookOpen, Lightbulb, NotebookPen, ClipboardCopy, FileUp, Folder, FolderOpen, Loader2, Plus, Search, Star, Trash2, X } from "lucide-react";
import { api, errorText, isMac } from "../../lib/api";
import { toBibtex } from "../../lib/bibtex";
import type { Backlink, Collection, PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { collectionPath } from "../../lib/collections";
import { CollectionMenu, Popover } from "./CollectionMenu";
import { openKeroHref } from "../../lib/notebook";
import { LocalGraph } from "../../components/LocalGraph";
import { Mentions } from "./KnowledgeGraph";

export const STATUS_LABEL: Record<string, TKey> = {
  unread: "lib.status.unread",
  reading: "lib.status.reading",
  read: "lib.status.read",
};

const TYPE_LABEL: Record<string, TKey> = {
  article: "lib.type.article",
  inproceedings: "lib.type.inproceedings",
  preprint: "lib.type.preprint",
  book: "lib.type.book",
  misc: "lib.type.misc",
};

const LOOKUP_FIELDS: (keyof PaperMeta)[] = [
  "issn",
  "title",
  "authors",
  "year",
  "venue",
  "entryType",
  "volume",
  "issue",
  "pages",
  "publisher",
  "doi",
  "arxiv",
  "url",
  "abstract",
];

/** Copy non-empty looked-up fields onto a paper. */
export function mergeLookup(p: PaperMeta, found: PaperMeta, overwrite: boolean): PaperMeta {
  const next: PaperMeta = { ...p };
  for (const k of LOOKUP_FIELDS) {
    const v = found[k];
    const empty = v === null || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) continue;
    const cur = p[k];
    const curEmpty = cur === null || cur === "" || (Array.isArray(cur) && cur.length === 0);
    if (overwrite || curEmpty || k === "title") (next as unknown as Record<string, unknown>)[k] = v;
  }
  return next;
}

interface Props {
  paper: PaperMeta;
  collections: Collection[];
  onChange: (p: PaperMeta) => Promise<void> | void;
  onOpen?: () => void;
  onDeleted?: () => void;
  /** Create a collection (for the "+ collection" menu). */
  onCreateCollection?: (name: string) => Collection | null;
}

export function PaperDetails({ paper, collections, onChange, onOpen, onDeleted, onCreateCollection }: Props) {
  const { t } = useI18n();
  const [collMenu, setCollMenu] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState(paper);
  const [lookupQ, setLookupQ] = useState(paper.doi || (paper.arxiv ? `arXiv:${paper.arxiv}` : ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(paper);
    setLookupQ(paper.doi || (paper.arxiv ? `arXiv:${paper.arxiv}` : ""));
    setMsg(null);
    setError(null);
  }, [paper]);

  const commit = (patch: Partial<PaperMeta>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    Promise.resolve(onChange(next)).catch((e) => setError(errorText(e)));
  };

  const text = (k: "title" | "venue" | "volume" | "issue" | "pages" | "publisher" | "doi" | "arxiv" | "url" | "abstract") => ({
    value: draft[k],
    onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value }),
    onBlur: () => draft[k] !== paper[k] && commit({}),
  });

  const lookup = async () => {
    if (!lookupQ.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api.lookupMetadata(lookupQ.trim());
      commit(mergeLookup(draft, found, true));
      setMsg(t("lib.lookupDone"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const attach = async () => {
    const [path] = await api.pickPdfs(t("lib.attachPdf"), false);
    if (!path) return;
    try {
      const m = await api.paperAttachPdf(paper.id, path);
      await onChange({ ...draft, pdf: m.pdf, sha256: m.sha256 });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const reveal = async () => {
    const p = await api.paperPdfPath(paper.id);
    if (p) await api.revealInFolder(p);
  };

  const remove = async () => {
    if (!(await api.confirm(t("lib.deleteConfirm", { title: paper.title || paper.id })))) return;
    try {
      await api.libraryDelete(paper.id);
      onDeleted?.();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const copyBib = () => {
    navigator.clipboard?.writeText(toBibtex(draft)).then(
      () => setMsg(t("lib.bibCopied")),
      () => setError(t("lib.copyFailed")),
    );
  };

  return (
    <div className="paper-details">
      <div className="pd-actions">
        {paper.pdf ? (
          <button className="btn primary" onClick={onOpen} disabled={!onOpen}>
            <BookOpen size={15} /> {t("lib.read")}
          </button>
        ) : (
          <button className="btn primary" onClick={attach}>
            <FileUp size={15} /> {t("lib.attachPdf")}
          </button>
        )}
        <button
          className={`icon-btn star ${draft.favorite ? "on" : ""}`}
          title={t("lib.favorite")}
          onClick={() => commit({ favorite: !draft.favorite })}
        >
          <Star size={17} fill={draft.favorite ? "currentColor" : "none"} />
        </button>
        <span className="spacer" />
        <button className="icon-btn" title={t("lib.copyBib")} onClick={copyBib}>
          <ClipboardCopy size={16} />
        </button>
        {paper.pdf && (
          <button className="icon-btn" title={isMac ? t("common.revealMac") : t("common.revealWin")} onClick={reveal}>
            <FolderOpen size={16} />
          </button>
        )}
        <button className="icon-btn danger" title={t("common.delete")} onClick={remove}>
          <Trash2 size={16} />
        </button>
      </div>
      {msg && <div className="banner ok">{msg}</div>}
      {error && <div className="banner error pre">{error}</div>}

      <textarea className="pd-title" rows={2} placeholder={t("lib.field.title")} {...text("title")} />

      <div className="pd-colls">
        {draft.collections
          .map((id) => collections.find((c) => c.id === id))
          .filter((c): c is Collection => !!c)
          .map((c) => (
            <span key={c.id} className="chip coll-chip">
              <Folder size={11} /> {collectionPath(collections, c.id)}
              <button title={t("lib.removeFromCollection")} onClick={() => commit({ collections: draft.collections.filter((x) => x !== c.id) })}>
                <X size={11} />
              </button>
            </span>
          ))}
        <button
          className="chip add"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setCollMenu({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <Plus size={11} /> {t("lib.addToCollection")}
        </button>
      </div>
      {collMenu && (
        <Popover x={collMenu.x} y={collMenu.y} onClose={() => setCollMenu(null)} className="ctx-menu">
          <CollectionMenu
            collections={collections}
            papers={[draft]}
            onToggle={(cid, add) =>
              commit({ collections: add ? [...draft.collections.filter((x) => x !== cid), cid] : draft.collections.filter((x) => x !== cid) })
            }
            onCreate={
              onCreateCollection
                ? (name) => {
                    const c = onCreateCollection(name);
                    setCollMenu(null);
                    if (c) commit({ collections: [...draft.collections, c.id] });
                  }
                : undefined
            }
          />
        </Popover>
      )}

      <div className="pd-lookup">
        <input value={lookupQ} onChange={(e) => setLookupQ(e.target.value)} placeholder={t("lib.lookupPlaceholder")} onKeyDown={(e) => e.key === "Enter" && lookup()} />
        <button className="btn" onClick={lookup} disabled={busy || !lookupQ.trim()}>
          {busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />} {t("lib.lookup")}
        </button>
      </div>

      <label className="field">
        <span>{t("lib.field.authors")}</span>
        <textarea
          rows={Math.min(5, Math.max(2, draft.authors.length))}
          value={draft.authors.join("\n")}
          onChange={(e) => setDraft({ ...draft, authors: e.target.value.split("\n") })}
          onBlur={() => commit({ authors: draft.authors.map((a) => a.trim()).filter(Boolean) })}
        />
      </label>
      <div className="field-row">
        <label className="field">
          <span>{t("lib.field.year")}</span>
          <input
            value={draft.year ?? ""}
            onChange={(e) => setDraft({ ...draft, year: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || null : null })}
            onBlur={() => draft.year !== paper.year && commit({})}
          />
        </label>
        <label className="field grow">
          <span>{t("lib.field.type")}</span>
          <select value={draft.entryType || "article"} onChange={(e) => commit({ entryType: e.target.value })}>
            {Object.entries(TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>{t("lib.field.venue")}</span>
        <input {...text("venue")} />
      </label>
      <div className="field-row">
        <label className="field">
          <span>{t("lib.field.volume")}</span>
          <input {...text("volume")} />
        </label>
        <label className="field">
          <span>{t("lib.field.issue")}</span>
          <input {...text("issue")} />
        </label>
        <label className="field">
          <span>{t("lib.field.pages")}</span>
          <input {...text("pages")} />
        </label>
      </div>
      <div className="field-row">
        <label className="field grow">
          <span>DOI</span>
          <input {...text("doi")} />
        </label>
        <label className="field grow">
          <span>arXiv</span>
          <input {...text("arxiv")} />
        </label>
      </div>
      <label className="field">
        <span>URL</span>
        <input {...text("url")} />
      </label>

      <div className="field-row">
        <label className="field grow">
          <span>{t("lib.field.status")}</span>
          <select value={draft.status || "unread"} onChange={(e) => commit({ status: e.target.value })}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <TagEditor tags={draft.tags} onChange={(tags) => commit({ tags })} />
      <PaperBacklinks id={paper.id} />
      <LocalGraph id={`paper:${paper.id}`} height={180} />
      <Mentions id={`paper:${paper.id}`} compact />


      <label className="field">
        <span>{t("lib.field.abstract")}</span>
        <textarea rows={6} {...text("abstract")} />
      </label>
      {paper.originalName && <p className="muted small">{t("lib.originalFile", { name: paper.originalName })}</p>}
    </div>
  );
}

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const add = () => {
    const parts = input
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => !tags.includes(s));
    if (parts.length) onChange([...tags, ...parts]);
    setInput("");
  };
  return (
    <div className="field">
      <span>{t("lib.field.tags")}</span>
      <div className="tag-editor">
        {tags.map((tag) => (
          <span key={tag} className="chip">
            {tag}
            <button onClick={() => onChange(tags.filter((x) => x !== tag))}>×</button>
          </span>
        ))}
        <input
          value={input}
          placeholder={t("lib.addTag")}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !input && tags.length) onChange(tags.slice(0, -1));
          }}
          onBlur={add}
        />
      </div>
    </div>
  );
}

/** Notebook pages and ideas that cite this paper. Clicking one opens it (handled by the app shell). */
function PaperBacklinks({ id }: { id: string }) {
  const { t } = useI18n();
  const [links, setLinks] = useState<Backlink[] | null>(null);
  useEffect(() => {
    let alive = true;
    setLinks(null);
    api
      .paperBacklinks(id)
      .then((l) => alive && setLinks(l))
      .catch(() => alive && setLinks([]));
    return () => {
      alive = false;
    };
  }, [id]);
  if (!links || links.length === 0) return null;
  return (
    <div className="field">
      <span>{t("lib.citedIn", { n: links.length })}</span>
      <div className="backlinks">
        {links.map((b) => (
          <button
            key={`${b.kind}:${b.key}`}
            className="backlink"
            onClick={() => openKeroHref(b.kind === "page" ? `kero://page/${b.key}` : `kero://idea/${b.key}`)}
          >
            {b.kind === "page" ? <NotebookPen size={12} /> : <Lightbulb size={12} />} {b.title || "…"}
          </button>
        ))}
      </div>
    </div>
  );
}
