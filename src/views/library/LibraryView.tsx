import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookMarked,
  BookOpen,
  Clock,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  Library,
  Link2,
  Pencil,
  Star,
  Tag,
  Upload,
  X,
} from "lucide-react";
import { subDays } from "date-fns";
import { api, errorText } from "../../lib/api";
import { toBibtexAll } from "../../lib/bibtex";
import { findIdentifier, openPdf, pagesText } from "../../lib/pdf";
import type { Collection, JumpTarget, PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { mergeLookup, PaperDetails, STATUS_LABEL } from "./PaperDetails";
import { Reader } from "./Reader";

type Group = "all" | "favorite" | "unread" | "reading" | "read" | "recent" | `c:${string}` | `t:${string}`;
type Sort = "added" | "year" | "title";

const SMART: { id: Group; label: TKey; icon: typeof Library }[] = [
  { id: "all", label: "lib.group.all", icon: Library },
  { id: "favorite", label: "lib.group.favorite", icon: Star },
  { id: "recent", label: "lib.group.recent", icon: Clock },
  { id: "unread", label: "lib.status.unread", icon: BookMarked },
  { id: "reading", label: "lib.status.reading", icon: BookOpen },
  { id: "read", label: "lib.status.read", icon: FileText },
];

function parseCollections(raw: string): Collection[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((c) => c && typeof c.id === "string" && typeof c.name === "string") : [];
  } catch {
    return [];
  }
}

export function LibraryView({
  jump,
  aiReady,
  onOpenSettings,
}: {
  jump: JumpTarget | null;
  aiReady: boolean;
  onOpenSettings: () => void;
}) {
  const { t, fmt } = useI18n();
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [group, setGroup] = useState<Group>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("added");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [readerId, setReaderId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newCollection, setNewCollection] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((text: string, error = false, sticky = false) => {
    setToast({ text, error });
    window.clearTimeout(toastTimer.current);
    if (!sticky) toastTimer.current = window.setTimeout(() => setToast(null), error ? 8000 : 4000);
  }, []);

  const reload = useCallback(async () => {
    try {
      const [list, cols] = await Promise.all([api.libraryList(), api.collectionsRead()]);
      setPapers(list);
      setCollections(parseCollections(cols));
    } catch (e) {
      showToast(errorText(e), true);
    }
  }, [showToast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Changes synced from the other computer.
  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    let timer: number | undefined;
    api
      .onVaultChanged((paths) => {
        if (paths.some((p) => p.startsWith("library/"))) {
          window.clearTimeout(timer);
          timer = window.setTimeout(() => void reload(), 400);
        }
      })
      .then((u) => (disposed ? u() : (un = u)));
    return () => {
      disposed = true;
      un?.();
    };
  }, [reload]);

  useEffect(() => {
    if (jump?.kind === "paper") {
      setGroup("all");
      setQuery("");
      setSelectedId(jump.key);
      setReaderId(null);
    }
  }, [jump]);

  const savePaper = useCallback(async (p: PaperMeta) => {
    const saved = await api.libraryUpdate(p);
    setPapers((ps) => ps.map((x) => (x.id === saved.id ? saved : x)));
  }, []);

  // ---------------------------------------------------------------- import

  const identify = useCallback(
    async (added: PaperMeta[]) => {
      let done = 0;
      for (const p of added) {
        done++;
        showToast(t("lib.identifying", { n: done, total: added.length }), false, true);
        try {
          const buf = await api.paperPdf(p.id);
          const doc = await openPdf(buf);
          const text = await pagesText(doc, 2);
          void doc.destroy();
          const id = findIdentifier(text);
          if (!id) continue;
          const found = await api.lookupMetadata(id);
          await savePaper(mergeLookup(p, found, false));
        } catch {
          /* best effort: keep the file-name title */
        }
      }
      showToast(t("lib.identifyDone"));
    },
    [savePaper, showToast, t],
  );

  const importPaths = useCallback(
    async (paths: string[]) => {
      const pdfs = paths.filter((p) => p.toLowerCase().endsWith(".pdf"));
      if (!pdfs.length) {
        showToast(t("lib.onlyPdf"), true);
        return;
      }
      showToast(t("lib.importing", { n: pdfs.length }), false, true);
      try {
        const res = await api.libraryImport(pdfs);
        setPapers((ps) => [...res.added, ...ps]);
        if (res.added[0]) setSelectedId(res.added[0].id);
        const parts = [t("lib.imported", { n: res.added.length })];
        if (res.duplicates.length) parts.push(t("lib.duplicates", { n: res.duplicates.length }));
        if (res.errors.length) parts.push(res.errors.join("; "));
        showToast(parts.join(" · "), res.errors.length > 0);
        if (res.added.length) void identify(res.added);
      } catch (e) {
        showToast(errorText(e), true);
      }
    },
    [identify, showToast, t],
  );

  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    api
      .onFileDrop((e) => {
        if (e.type === "over") setDragOver(true);
        else if (e.type === "leave") setDragOver(false);
        else {
          setDragOver(false);
          void importPaths(e.paths);
        }
      })
      .then((u) => (disposed ? u() : (un = u)));
    return () => {
      disposed = true;
      un?.();
    };
  }, [importPaths]);

  const pickAndImport = async () => {
    const paths = await api.pickPdfs(t("lib.import"), true);
    if (paths.length) await importPaths(paths);
  };

  // ---------------------------------------------------------------- collections

  const saveCollections = async (next: Collection[]) => {
    setCollections(next);
    try {
      await api.collectionsWrite(JSON.stringify(next, null, 2));
    } catch (e) {
      showToast(errorText(e), true);
    }
  };

  const addCollection = (name: string) => {
    const n = name.trim();
    setNewCollection(null);
    if (!n) return;
    void saveCollections([...collections, { id: `c-${Date.now().toString(36)}`, name: n }]);
  };

  const deleteCollection = async (c: Collection) => {
    if (!(await api.confirm(t("lib.deleteCollectionConfirm", { name: c.name })))) return;
    if (group === `c:${c.id}`) setGroup("all");
    await saveCollections(collections.filter((x) => x.id !== c.id));
  };

  // ---------------------------------------------------------------- filtering

  const tags = useMemo(() => {
    const m = new Map<string, number>();
    papers.forEach((p) => p.tags.forEach((tag) => m.set(tag, (m.get(tag) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [papers]);

  const inGroup = useCallback(
    (p: PaperMeta, g: Group) => {
      if (g === "all") return true;
      if (g === "favorite") return p.favorite;
      if (g === "recent") return new Date(p.addedAt) >= subDays(new Date(), 30);
      if (g === "unread" || g === "reading" || g === "read") return (p.status || "unread") === g;
      if (g.startsWith("c:")) return p.collections.includes(g.slice(2));
      if (g.startsWith("t:")) return p.tags.includes(g.slice(2));
      return true;
    },
    [],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = papers.filter((p) => {
      if (!inGroup(p, group)) return false;
      if (!q) return true;
      return [p.title, p.authors.join(" "), p.venue, String(p.year ?? ""), p.tags.join(" "), p.doi, p.arxiv]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    const sorted = [...list];
    if (sort === "year") sorted.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    else if (sort === "title") sorted.sort((a, b) => a.title.localeCompare(b.title));
    else sorted.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    return sorted;
  }, [papers, group, query, sort, inGroup]);

  const count = (g: Group) => papers.filter((p) => inGroup(p, g)).length;
  const selected = papers.find((p) => p.id === selectedId) ?? null;
  const reading = papers.find((p) => p.id === readerId) ?? null;

  const exportBib = async () => {
    if (!visible.length) return;
    const path = await api.saveFileDialog(t("lib.exportBib"), "references.bib");
    if (!path) return;
    try {
      await api.saveTextFile(path, toBibtexAll(visible));
      showToast(t("lib.exported", { n: visible.length }));
    } catch (e) {
      showToast(errorText(e), true);
    }
  };

  if (reading) {
    return (
      <Reader
        paper={reading}
        collections={collections}
        onBack={() => setReaderId(null)}
        aiReady={aiReady}
        onOpenSettings={onOpenSettings}
        onChange={savePaper}
        onDeleted={() => {
          setReaderId(null);
          setSelectedId(null);
          void reload();
        }}
      />
    );
  }

  return (
    <div className="library">
      <aside className="lib-side">
        <div className="side-top" data-tauri-drag-region />
        <div className="lib-side-section">
          {SMART.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`lib-group ${group === id ? "active" : ""}`} onClick={() => setGroup(id)}>
              <Icon size={15} />
              <span>{t(label)}</span>
              <em>{count(id)}</em>
            </button>
          ))}
        </div>

        <div className="lib-side-head">
          <span>{t("lib.collections")}</span>
          <button className="icon-btn" title={t("lib.newCollection")} onClick={() => setNewCollection("")}>
            <FolderPlus size={15} />
          </button>
        </div>
        <div className="lib-side-section">
          {collections.map((c) =>
            renaming?.id === c.id ? (
              <input
                key={c.id}
                className="lib-inline-input"
                autoFocus
                value={renaming.name}
                onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(null);
                }}
                onBlur={() => {
                  const name = renaming.name.trim();
                  setRenaming(null);
                  if (name && name !== c.name) void saveCollections(collections.map((x) => (x.id === c.id ? { ...x, name } : x)));
                }}
              />
            ) : (
              <div key={c.id} className={`lib-group ${group === `c:${c.id}` ? "active" : ""}`} onClick={() => setGroup(`c:${c.id}`)}>
                <Folder size={15} />
                <span>{c.name}</span>
                <em>{count(`c:${c.id}`)}</em>
                <button
                  className="mini"
                  title={t("common.rename")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenaming({ id: c.id, name: c.name });
                  }}
                >
                  <Pencil size={12} />
                </button>
                <button
                  className="mini"
                  title={t("common.delete")}
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteCollection(c);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ),
          )}
          {newCollection !== null && (
            <input
              className="lib-inline-input"
              autoFocus
              placeholder={t("lib.collectionName")}
              value={newCollection}
              onChange={(e) => setNewCollection(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addCollection(newCollection);
                if (e.key === "Escape") setNewCollection(null);
              }}
              onBlur={() => addCollection(newCollection)}
            />
          )}
          {collections.length === 0 && newCollection === null && <div className="muted small pad">{t("lib.noCollections")}</div>}
        </div>

        {tags.length > 0 && (
          <>
            <div className="lib-side-head">
              <span>{t("lib.field.tags")}</span>
            </div>
            <div className="lib-tags">
              {tags.map(([tag, n]) => (
                <button key={tag} className={`chip ${group === `t:${tag}` ? "on" : ""}`} onClick={() => setGroup(group === `t:${tag}` ? "all" : `t:${tag}`)}>
                  <Tag size={11} /> {tag} <em>{n}</em>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>

      <section className="lib-main">
        <header className="lib-toolbar" data-tauri-drag-region>
          <input className="lib-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("lib.searchPlaceholder")} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="lib-sort">
            <option value="added">{t("lib.sort.added")}</option>
            <option value="year">{t("lib.sort.year")}</option>
            <option value="title">{t("lib.sort.title")}</option>
          </select>
          <span className="spacer" />
          <button className="btn ghost" onClick={exportBib} disabled={!visible.length} title={t("lib.exportBibHint")}>
            <Download size={15} /> BibTeX
          </button>
          <button className="btn" onClick={() => setAddOpen(true)}>
            <Link2 size={15} /> {t("lib.addById")}
          </button>
          <button className="btn primary" onClick={pickAndImport}>
            <FilePlus2 size={15} /> {t("lib.import")}
          </button>
        </header>

        <div className="lib-content">
          <div className="lib-table-wrap">
            {papers.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">📚</div>
                <h2>{t("lib.emptyTitle")}</h2>
                <p className="muted">{t("lib.emptyDesc")}</p>
                <button className="btn primary" onClick={pickAndImport}>
                  <Upload size={15} /> {t("lib.import")}
                </button>
              </div>
            ) : visible.length === 0 ? (
              <div className="empty-state">
                <p className="muted">{t("lib.noMatch")}</p>
              </div>
            ) : (
              <table className="lib-table">
                <thead>
                  <tr>
                    <th className="c-star" />
                    <th>{t("lib.field.title")}</th>
                    <th className="c-year">{t("lib.field.year")}</th>
                    <th className="c-venue">{t("lib.field.venue")}</th>
                    <th className="c-status">{t("lib.field.status")}</th>
                    <th className="c-added">{t("lib.added")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((p) => (
                    <tr
                      key={p.id}
                      className={p.id === selectedId ? "selected" : ""}
                      onClick={() => setSelectedId(p.id)}
                      onDoubleClick={() => p.pdf && setReaderId(p.id)}
                    >
                      <td className="c-star">
                        <button
                          className={`icon-btn star ${p.favorite ? "on" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void savePaper({ ...p, favorite: !p.favorite });
                          }}
                        >
                          <Star size={14} fill={p.favorite ? "currentColor" : "none"} />
                        </button>
                      </td>
                      <td>
                        <div className="lib-title">
                          {!p.pdf && <span className="no-pdf" title={t("lib.noPdf")}>∅</span>}
                          {p.title || p.originalName || p.id}
                        </div>
                        <div className="lib-authors">
                          {p.authors.slice(0, 4).join(", ")}
                          {p.authors.length > 4 ? " et al." : ""}
                        </div>
                      </td>
                      <td className="c-year">{p.year ?? ""}</td>
                      <td className="c-venue">{p.venue}</td>
                      <td className="c-status">
                        <span className={`status-pill ${p.status || "unread"}`}>{t(STATUS_LABEL[p.status] ?? "lib.status.unread")}</span>
                      </td>
                      <td className="c-added">{p.addedAt ? fmt.monthDay(new Date(p.addedAt)) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {selected && (
            <aside className="lib-detail">
              <button className="icon-btn close" onClick={() => setSelectedId(null)}>
                <X size={16} />
              </button>
              <PaperDetails
                paper={selected}
                collections={collections}
                onChange={savePaper}
                onOpen={() => setReaderId(selected.id)}
                onDeleted={() => {
                  setSelectedId(null);
                  setPapers((ps) => ps.filter((x) => x.id !== selected.id));
                }}
              />
            </aside>
          )}
        </div>
      </section>

      {dragOver && (
        <div className="drop-overlay">
          <Upload size={36} />
          <div>{t("lib.dropHere")}</div>
        </div>
      )}
      {toast && <div className={`toast ${toast.error ? "error" : ""}`}>{toast.text}</div>}
      {addOpen && (
        <AddByIdModal
          onClose={() => setAddOpen(false)}
          onCreated={(p) => {
            setAddOpen(false);
            setPapers((ps) => [p, ...ps]);
            setSelectedId(p.id);
          }}
        />
      )}
    </div>
  );
}

function AddByIdModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: PaperMeta) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api.lookupMetadata(q.trim());
      onCreated(await api.libraryCreate(found));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{t("lib.addById")}</h2>
        <p className="muted">{t("lib.addByIdHint")}</p>
        {error && <div className="banner error pre">{error}</div>}
        <label className="field">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="10.1038/nature14539 · arXiv:1707.06347" onKeyDown={(e) => e.key === "Enter" && submit()} />
        </label>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !q.trim()}>
            {busy ? t("lib.looking") : t("common.add")}
          </button>
        </div>
      </div>
    </div>
  );
}
