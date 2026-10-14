import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  BookMarked,
  BookOpen,
  ChevronDown,
  ClipboardCopy,
  Clock,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Library,
  Link2,
  Network,
  BellRing,
  Pencil,
  Plus,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { subDays } from "date-fns";
import { api, errorText, isMac } from "../../lib/api";
import { toBibtexAll } from "../../lib/bibtex";
import { findIdentifier, openPdf, pagesText } from "../../lib/pdf";
import type { BulkPatch, Collection, JumpTarget, PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { mergeLookup, PaperDetails, STATUS_LABEL } from "./PaperDetails";
import { Reader } from "./Reader";
import { AddPapersModal, CollectionMenu, MenuItem, Popover } from "./CollectionMenu";
import { FeedsPane } from "./FeedsPane";
import { overDropTarget } from "../../lib/fileDrop";
import { GraphPane } from "./GraphPane";
import { KnowledgeGraph } from "./KnowledgeGraph";
import { PaperGraph } from "./PaperGraph";
import { loadState, newCount } from "../../lib/feeds";
import { PaneResizer } from "../../components/PaneResizer";

type Menu =
  | { kind: "paper"; x: number; y: number }
  | { kind: "collection"; x: number; y: number; c: Collection }
  | { kind: "bulk-coll"; x: number; y: number }
  | { kind: "bulk-status"; x: number; y: number };

const STATUSES = ["unread", "reading", "read"] as const;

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
  dataDir,
}: {
  jump: JumpTarget | null;
  aiReady: boolean;
  onOpenSettings: () => void;
  dataDir?: string;
}) {
  const { t, fmt } = useI18n();
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [group, setGroup] = useState<Group>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("added");
  // Selected papers (in click order) and the anchor for shift-click ranges.
  const [sel, setSel] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const selectedId = sel.length === 1 ? sel[0] : null;
  const setSelectedId = useCallback((id: string | null) => {
    setSel(id ? [id] : []);
    setAnchor(id);
  }, []);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [addPapersOpen, setAddPapersOpen] = useState(false);
  const [ghost, setGhost] = useState<{ x: number; y: number; n: number } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dragRef = useRef<{ ids: string[]; x: number; y: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const groupRef = useRef<Group>("all");
  const [readerId, setReaderId] = useState<string | null>(null);
  const [readerAt, setReaderAt] = useState<{ page?: number; highlight?: string; nonce: number } | null>(null);
  const [pane, setPane] = useState<"papers" | "feeds" | "graph">("papers");
  const [graphMode, setGraphModeState] = useState<GraphMode>(() => {
    try {
      const v = localStorage.getItem("kero.graphMode");
      return v === "knowledge" || v === "citations" ? v : "papers";
    } catch {
      return "papers";
    }
  });
  const setGraphMode = useCallback((m: GraphMode) => {
    setGraphModeState(m);
    try {
      localStorage.setItem("kero.graphMode", m);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const [graphFocus, setGraphFocus] = useState<string | null>(null);
  const [feedNew, setFeedNew] = useState(0);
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
    void loadState().then((s) => setFeedNew(newCount(s))).catch(() => {});
  }, []);

  useEffect(() => {
    if (jump?.kind === "paper") {
      // "id" or "id#page=3&h=<highlight>" (links from notebook pages).
      const [id, frag] = jump.key.split("#");
      setPane("papers");
      setGroup("all");
      setQuery("");
      setSelectedId(id);
      if (frag) {
        const params = new URLSearchParams(frag);
        const page = Number(params.get("page")) || undefined;
        const highlight = params.get("h") || undefined;
        setReaderAt({ page, highlight, nonce: jump.nonce });
        setReaderId(id);
      } else {
        setReaderAt(null);
        setReaderId(null);
      }
    } else if (jump?.kind === "feeds" || jump?.kind === "graph") {
      setReaderId(null);
      setPane(jump.kind);
      if (jump.kind === "graph" && jump.key) {
        setGraphMode(jump.key.startsWith("paper:") ? "papers" : "knowledge");
        setGraphFocus(jump.key);
      }
    }
  }, [jump, setSelectedId, setGraphMode]);

  const openFromPane = useCallback(
    (id: string) => {
      setPane("papers");
      setGroup("all");
      setQuery("");
      setSelectedId(id);
    },
    [setSelectedId],
  );
  const addedFromPane = useCallback((p: PaperMeta) => setPapers((ps) => (ps.some((x) => x.id === p.id) ? ps : [p, ...ps])), []);

  useEffect(() => {
    groupRef.current = group;
  }, [group]);

  const savePaper = useCallback(async (p: PaperMeta) => {
    const saved = await api.libraryUpdate(p);
    setPapers((ps) => ps.map((x) => (x.id === saved.id ? saved : x)));
  }, []);

  const bulk = useCallback(
    async (ids: string[], patch: BulkPatch) => {
      if (!ids.length) return;
      try {
        const updated = await api.libraryBulkUpdate(ids, patch);
        const byId = new Map(updated.map((p) => [p.id, p]));
        setPapers((ps) => ps.map((p) => byId.get(p.id) ?? p));
      } catch (e) {
        showToast(errorText(e), true);
      }
    },
    [showToast],
  );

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
        const g = groupRef.current;
        let added = res.added;
        if (g.startsWith("c:") && added.length) {
          const cid = g.slice(2);
          added = added.map((p) => ({ ...p, collections: p.collections.includes(cid) ? p.collections : [...p.collections, cid] }));
          void api.libraryBulkUpdate(
            added.map((p) => p.id),
            { addCollections: [cid] },
          );
        }
        setPapers((ps) => [...added, ...ps]);
        if (added[0]) setSelectedId(added[0].id);
        const parts = [t("lib.imported", { n: res.added.length })];
        if (res.duplicates.length) parts.push(t("lib.duplicates", { n: res.duplicates.length }));
        if (res.errors.length) parts.push(res.errors.join("; "));
        showToast(parts.join(" · "), res.errors.length > 0);
        if (added.length) void identify(added);
      } catch (e) {
        showToast(errorText(e), true);
      }
    },
    [identify, showToast, t, setSelectedId],
  );

  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    api
      .onFileDrop((e) => {
        // Files dropped onto a notes editor go into the note, not the library.
        const intoEditor = overDropTarget(e.x, e.y);
        if (e.type === "over") setDragOver(!intoEditor);
        else if (e.type === "leave") setDragOver(false);
        else {
          setDragOver(false);
          if (!intoEditor) void importPaths(e.paths);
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

  /** Create a collection; returns it so callers can put papers in right away. */
  const createCollection = (name: string): Collection | null => {
    const n = name.trim();
    if (!n) return null;
    const c = { id: `c-${Date.now().toString(36)}`, name: n };
    void saveCollections([...collections, c]);
    return c;
  };

  const addCollection = (name: string) => {
    setNewCollection(null);
    createCollection(name);
  };

  const deleteCollection = async (c: Collection) => {
    if (!(await api.confirm(t("lib.deleteCollectionConfirm", { name: c.name })))) return;
    if (group === `c:${c.id}`) setGroup("all");
    await saveCollections(collections.filter((x) => x.id !== c.id));
    const members = papers.filter((p) => p.collections.includes(c.id)).map((p) => p.id);
    if (members.length) void bulk(members, { removeCollections: [c.id] });
  };

  const collName = (id: string) => collections.find((c) => c.id === id)?.name ?? "";

  const toggleCollection = (ids: string[], cid: string, add: boolean) => {
    void bulk(ids, add ? { addCollections: [cid] } : { removeCollections: [cid] });
    showToast(t(add ? "lib.addedTo" : "lib.removedFrom", { n: ids.length, name: collName(cid) }));
  };

  const createAndAdd = (ids: string[], name: string) => {
    const c = createCollection(name);
    if (c && ids.length) {
      void bulk(ids, { addCollections: [c.id] });
      showToast(t("lib.addedTo", { n: ids.length, name: c.name }));
    }
  };

  const dropOn = (target: string, ids: string[]) => {
    if (target.startsWith("c:")) toggleCollection(ids, target.slice(2), true);
    else if (target === "favorite") {
      void bulk(ids, { favorite: true });
      showToast(t("lib.markedFavorite", { n: ids.length }));
    } else if ((STATUSES as readonly string[]).includes(target)) {
      void bulk(ids, { status: target });
      showToast(t("lib.statusSet", { n: ids.length, status: t(STATUS_LABEL[target] ?? "lib.status.unread") }));
    }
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
  const selPapers = useMemo(() => papers.filter((p) => sel.includes(p.id)), [papers, sel]);
  const currentCollection = group.startsWith("c:") ? collections.find((c) => c.id === group.slice(2)) ?? null : null;

  // Drop selections that are no longer visible (filter changed, paper deleted).
  useEffect(() => {
    setSel((s) => {
      const keep = s.filter((id) => visible.some((p) => p.id === id));
      return keep.length === s.length ? s : keep;
    });
  }, [visible]);

  const onRowClick = (e: ReactMouseEvent, id: string) => {
    if (suppressClick.current) return;
    if (e.shiftKey && anchor) {
      const ids = visible.map((p) => p.id);
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setSel(ids.slice(lo, hi + 1));
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      toggleSel(id);
      return;
    }
    setSelectedId(id);
  };

  const toggleSel = (id: string) => {
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    setAnchor(id);
  };

  const onRowContextMenu = (e: ReactMouseEvent, id: string) => {
    e.preventDefault();
    if (!sel.includes(id)) setSelectedId(id);
    setMenu({ kind: "paper", x: e.clientX, y: e.clientY });
  };

  // Pointer-based drag (HTML5 drag & drop is unreliable inside the Windows webview).
  const onRowPointerDown = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, a")) return;
    const ids = sel.includes(id) ? sel : [id];
    dragRef.current = { ids, x: e.clientX, y: e.clientY, active: false };
    const target = (ev: PointerEvent) =>
      (document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-drop]") as HTMLElement | null)?.dataset.drop ?? null;
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.active) {
        if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
        d.active = true;
        if (!sel.includes(id)) setSelectedId(id);
        document.body.classList.add("dragging-papers");
      }
      setGhost({ x: ev.clientX, y: ev.clientY, n: d.ids.length });
      setDropTarget(target(ev));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const d = dragRef.current;
      dragRef.current = null;
      document.body.classList.remove("dragging-papers");
      setGhost(null);
      setDropTarget(null);
      if (!d?.active) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      const to = target(ev);
      if (to) dropOn(to, d.ids);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const menuOpen = useRef(false);
  useEffect(() => {
    menuOpen.current = menu !== null;
  }, [menu]);
  // ⌘A selects the visible papers, Esc clears the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.closest("input, textarea, select, [contenteditable='true']") || readerId)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSel(visible.map((p) => p.id));
      } else if (e.key === "Escape") {
        // The first Esc closes an open menu, the next one clears the selection.
        if (menuOpen.current) return;
        setSel([]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, readerId]);

  // Menus about the selection go away with it.
  useEffect(() => {
    if (sel.length === 0) setMenu((m) => (m && m.kind !== "collection" ? null : m));
  }, [sel.length]);

  const deleteSelected = async () => {
    const ids = [...sel];
    if (!ids.length) return;
    const msg = ids.length === 1 ? t("lib.deleteConfirm", { title: selPapers[0]?.title || ids[0] }) : t("lib.deleteManyConfirm", { n: ids.length });
    if (!(await api.confirm(msg))) return;
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await api.libraryDelete(id);
      } catch (e) {
        failed.push(errorText(e));
      }
    }
    setPapers((ps) => ps.filter((p) => !ids.includes(p.id) || failed.length > 0));
    setSel([]);
    if (failed.length) {
      showToast(failed.join("; "), true);
      void reload();
    }
  };

  const copyBib = (list: PaperMeta[]) => {
    navigator.clipboard?.writeText(toBibtexAll(list)).then(
      () => showToast(t("lib.bibCopiedN", { n: list.length })),
      () => showToast(t("lib.copyFailed"), true),
    );
  };

  const allFav = selPapers.length > 0 && selPapers.every((p) => p.favorite);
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
        onBack={() => {
          setReaderId(null);
          setReaderAt(null);
        }}
        initial={readerAt}
        dataDir={dataDir}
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
            <button
              key={id}
              className={`lib-group ${pane === "papers" && group === id ? "active" : ""} ${dropTarget === id ? "drop-hover" : ""}`}
              data-drop={id === "favorite" || (STATUSES as readonly string[]).includes(id) ? id : undefined}
              onClick={() => {
                setPane("papers");
                setGroup(id);
              }}
            >
              <Icon size={15} />
              <span>{t(label)}</span>
              <em>{count(id)}</em>
            </button>
          ))}
        </div>

        <div className="lib-side-head">
          <span>{t("lib.discover")}</span>
        </div>
        <div className="lib-side-section">
          <button className={`lib-group ${pane === "feeds" ? "active" : ""}`} onClick={() => setPane("feeds")}>
            <BellRing size={15} />
            <span>{t("feeds.title")}</span>
            {feedNew > 0 && <em className="badge-new">{feedNew}</em>}
          </button>
          <button className={`lib-group ${pane === "graph" ? "active" : ""}`} onClick={() => setPane("graph")}>
            <Network size={15} />
            <span>{t("kg.nav")}</span>
          </button>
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
              <div
                key={c.id}
                className={`lib-group ${pane === "papers" && group === `c:${c.id}` ? "active" : ""} ${dropTarget === `c:${c.id}` ? "drop-hover" : ""}`}
                data-drop={`c:${c.id}`}
                onClick={() => { setPane("papers"); setGroup(`c:${c.id}`); }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ kind: "collection", x: e.clientX, y: e.clientY, c });
                }}
              >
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
          {collections.length === 0 && newCollection === null && <div className="muted small pad">{t("lib.noCollectionsHint")}</div>}
        </div>

        {tags.length > 0 && (
          <>
            <div className="lib-side-head">
              <span>{t("lib.field.tags")}</span>
            </div>
            <div className="lib-tags">
              {tags.map(([tag, n]) => (
                <button key={tag} className={`chip ${group === `t:${tag}` ? "on" : ""}`} onClick={() => { setPane("papers"); setGroup(group === `t:${tag}` ? "all" : `t:${tag}`); }}>
                  <Tag size={11} /> {tag} <em>{n}</em>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>
      <PaneResizer id="library-side" />

      {pane === "feeds" && (
        <section className="lib-main">
          <FeedsPane papers={papers} onAdded={addedFromPane} onOpenPaper={openFromPane} onCount={setFeedNew} />
        </section>
      )}
      {pane === "graph" && (
        <section className="lib-main">
          {graphMode === "papers" ? (
            <PaperGraph
              papers={papers}
              collections={collections}
              focus={graphFocus}
              onOpenPaper={openFromPane}
              switcher={<GraphSwitch mode={graphMode} onMode={setGraphMode} />}
              notesToggle={<NotesToggle on={false} onChange={() => setGraphMode("knowledge")} />}
            />
          ) : graphMode === "knowledge" ? (
            <KnowledgeGraph
              papers={papers}
              focus={graphFocus}
              switcher={<GraphSwitch mode={graphMode} onMode={setGraphMode} />}
              notesToggle={<NotesToggle on onChange={() => setGraphMode("papers")} />}
            />
          ) : (
            <GraphPane
              papers={papers}
              onAdded={addedFromPane}
              onOpenPaper={openFromPane}
              switcher={<GraphSwitch mode={graphMode} onMode={setGraphMode} />}
            />
          )}
        </section>
      )}
      <section className="lib-main" hidden={pane !== "papers"}>
        <header className="lib-toolbar" data-tauri-drag-region>
          <input className="lib-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("lib.searchPlaceholder")} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="lib-sort">
            <option value="added">{t("lib.sort.added")}</option>
            <option value="year">{t("lib.sort.year")}</option>
            <option value="title">{t("lib.sort.title")}</option>
          </select>
          <span className="spacer" />
          {currentCollection && (
            <button className="btn" onClick={() => setAddPapersOpen(true)}>
              <Plus size={15} /> {t("lib.addPapers")}
            </button>
          )}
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

        {sel.length > 1 && (
          <div className="bulk-bar">
            <b>{t("lib.selectedN", { n: sel.length })}</b>
            <button className="btn small" onClick={(e) => setMenu({ kind: "bulk-coll", x: e.currentTarget.getBoundingClientRect().left, y: e.currentTarget.getBoundingClientRect().bottom + 4 })}>
              <FolderInput size={14} /> {t("lib.addToCollection")} <ChevronDown size={12} />
            </button>
            {currentCollection && (
              <button className="btn small" onClick={() => toggleCollection(sel, currentCollection.id, false)}>
                <FolderMinus size={14} /> {t("lib.removeFromThis")}
              </button>
            )}
            <button className="btn small" onClick={() => void bulk(sel, { favorite: !allFav })}>
              <Star size={14} fill={allFav ? "currentColor" : "none"} /> {allFav ? t("lib.unfavorite") : t("lib.favorite")}
            </button>
            <button className="btn small" onClick={(e) => setMenu({ kind: "bulk-status", x: e.currentTarget.getBoundingClientRect().left, y: e.currentTarget.getBoundingClientRect().bottom + 4 })}>
              {t("lib.field.status")} <ChevronDown size={12} />
            </button>
            <button className="btn small ghost" onClick={() => copyBib(selPapers)}>
              <ClipboardCopy size={14} /> BibTeX
            </button>
            <button className="btn small danger-ghost" onClick={deleteSelected}>
              <Trash2 size={14} /> {t("common.delete")}
            </button>
            <span className="spacer" />
            <button className="icon-btn" title={t("lib.clearSelection")} onClick={() => setSel([])}>
              <X size={15} />
            </button>
          </div>
        )}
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
            ) : visible.length === 0 && currentCollection && !query.trim() ? (
              <div className="empty-state">
                <Folder size={34} className="muted" />
                <h2>{t("lib.emptyCollection", { name: currentCollection.name })}</h2>
                <p className="muted">{t("lib.emptyCollectionHint")}</p>
                <button className="btn primary" onClick={() => setAddPapersOpen(true)}>
                  <Plus size={15} /> {t("lib.addPapers")}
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
                    <th className="c-check">
                      <input
                        type="checkbox"
                        checked={sel.length > 0 && sel.length === visible.length}
                        ref={(el) => {
                          if (el) el.indeterminate = sel.length > 0 && sel.length < visible.length;
                        }}
                        onChange={() => setSel(sel.length === visible.length ? [] : visible.map((p) => p.id))}
                      />
                    </th>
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
                      className={sel.includes(p.id) ? "selected" : ""}
                      onClick={(e) => onRowClick(e, p.id)}
                      onDoubleClick={() => p.pdf && setReaderId(p.id)}
                      onContextMenu={(e) => onRowContextMenu(e, p.id)}
                      onPointerDown={(e) => onRowPointerDown(e, p.id)}
                    >
                      <td className="c-check">
                        <input type="checkbox" checked={sel.includes(p.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleSel(p.id)} />
                      </td>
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
                        {p.collections.length > 0 && !currentCollection && (
                          <div className="lib-colls">
                            {p.collections.map(collName).filter(Boolean).slice(0, 3).map((n) => (
                              <span key={n}>
                                <Folder size={10} /> {n}
                              </span>
                            ))}
                          </div>
                        )}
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
          {selected && <PaneResizer id="library-detail" target="next" />}
          {selected && (
            <aside className="lib-detail">
              <button className="icon-btn close" onClick={() => setSelectedId(null)}>
                <X size={16} />
              </button>
              <PaperDetails
                paper={selected}
                collections={collections}
                onCreateCollection={createCollection}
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
      {ghost && (
        <div className="drag-ghost" style={{ left: ghost.x + 14, top: ghost.y + 10 }}>
          <FileText size={13} /> {t("lib.dragN", { n: ghost.n })}
        </div>
      )}
      {menu?.kind === "paper" && selPapers.length > 0 && (
        <Popover x={menu.x} y={menu.y} onClose={() => setMenu(null)} className="ctx-menu">
          {selPapers.length === 1 && selPapers[0].pdf && (
            <MenuItem
              icon={<BookOpen size={14} />}
              onClick={() => {
                setMenu(null);
                setReaderId(selPapers[0].id);
              }}
            >
              {t("lib.read")}
            </MenuItem>
          )}
          <MenuItem
            icon={<Star size={14} fill={allFav ? "currentColor" : "none"} />}
            onClick={() => {
              setMenu(null);
              void bulk(sel, { favorite: !allFav });
            }}
          >
            {allFav ? t("lib.unfavorite") : t("lib.favorite")}
          </MenuItem>
          <div className="menu-row">
            {STATUSES.map((s) => (
              <button
                key={s}
                className={`status-pill ${s} ${selPapers.every((p) => (p.status || "unread") === s) ? "on" : ""}`}
                onClick={() => {
                  setMenu(null);
                  void bulk(sel, { status: s });
                }}
              >
                {t(STATUS_LABEL[s])}
              </button>
            ))}
          </div>
          <div className="menu-sep" />
          <div className="menu-head">{t("lib.collections")}</div>
          <CollectionMenu
            collections={collections}
            papers={selPapers}
            onToggle={(cid, add) => toggleCollection(sel, cid, add)}
            onCreate={(name) => {
              setMenu(null);
              createAndAdd(sel, name);
            }}
          />
          {currentCollection && (
            <MenuItem
              icon={<FolderMinus size={14} />}
              onClick={() => {
                setMenu(null);
                toggleCollection(sel, currentCollection.id, false);
              }}
            >
              {t("lib.removeFromThis")}
            </MenuItem>
          )}
          <div className="menu-sep" />
          {selPapers.length === 1 && selPapers[0].pdf && (
            <MenuItem
              icon={<FolderOpen size={14} />}
              onClick={async () => {
                setMenu(null);
                const path = await api.paperPdfPath(selPapers[0].id);
                if (path) await api.revealInFolder(path);
              }}
            >
              {isMac ? t("common.revealMac") : t("common.revealWin")}
            </MenuItem>
          )}
          <MenuItem
            icon={<ClipboardCopy size={14} />}
            onClick={() => {
              setMenu(null);
              copyBib(selPapers);
            }}
          >
            {t("lib.copyBib")}
          </MenuItem>
          <MenuItem
            icon={<Trash2 size={14} />}
            danger
            onClick={() => {
              setMenu(null);
              void deleteSelected();
            }}
          >
            {selPapers.length > 1 ? t("lib.deleteN", { n: selPapers.length }) : t("common.delete")}
          </MenuItem>
        </Popover>
      )}
      {menu?.kind === "bulk-coll" && (
        <Popover x={menu.x} y={menu.y} onClose={() => setMenu(null)} className="ctx-menu">
          <CollectionMenu
            collections={collections}
            papers={selPapers}
            onToggle={(cid, add) => toggleCollection(sel, cid, add)}
            onCreate={(name) => {
              setMenu(null);
              createAndAdd(sel, name);
            }}
          />
        </Popover>
      )}
      {menu?.kind === "bulk-status" && (
        <Popover x={menu.x} y={menu.y} onClose={() => setMenu(null)} className="ctx-menu">
          {STATUSES.map((s) => (
            <MenuItem
              key={s}
              onClick={() => {
                setMenu(null);
                void bulk(sel, { status: s });
              }}
            >
              {t(STATUS_LABEL[s])}
            </MenuItem>
          ))}
        </Popover>
      )}
      {menu?.kind === "collection" && (
        <Popover x={menu.x} y={menu.y} onClose={() => setMenu(null)} className="ctx-menu">
          <MenuItem
            icon={<Plus size={14} />}
            onClick={() => {
              setMenu(null);
              setGroup(`c:${menu.c.id}`);
              setAddPapersOpen(true);
            }}
          >
            {t("lib.addPapers")}
          </MenuItem>
          <MenuItem
            icon={<Pencil size={14} />}
            onClick={() => {
              setMenu(null);
              setRenaming({ id: menu.c.id, name: menu.c.name });
            }}
          >
            {t("common.rename")}
          </MenuItem>
          <MenuItem
            icon={<Trash2 size={14} />}
            danger
            onClick={() => {
              const c = menu.c;
              setMenu(null);
              void deleteCollection(c);
            }}
          >
            {t("lib.deleteCollection")}
          </MenuItem>
        </Popover>
      )}
      {addPapersOpen && currentCollection && (
        <AddPapersModal
          papers={papers}
          collection={currentCollection}
          onClose={() => setAddPapersOpen(false)}
          onAdd={(ids) => {
            setAddPapersOpen(false);
            toggleCollection(ids, currentCollection.id, true);
          }}
        />
      )}
      {addOpen && (
        <AddByIdModal
          onClose={() => setAddOpen(false)}
          onCreated={(p) => {
            setAddOpen(false);
            const g = groupRef.current;
            if (g.startsWith("c:")) {
              const cid = g.slice(2);
              p = { ...p, collections: [...p.collections, cid] };
              void api.libraryBulkUpdate([p.id], { addCollections: [cid] });
            }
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

type GraphMode = "papers" | "knowledge" | "citations";

/** "Show notes": the paper graph ⇄ the full knowledge graph (notes, journal, projects…). */
function NotesToggle({ on, onChange }: { on: boolean; onChange: () => void }) {
  const { t } = useI18n();
  return (
    <label className="check small kg-notes-toggle" title={t("pg.showNotesHint")}>
      <input type="checkbox" checked={on} onChange={onChange} /> {t("pg.showNotes")}
    </label>
  );
}

function GraphSwitch({ mode, onMode }: { mode: GraphMode; onMode: (m: GraphMode) => void }) {
  const { t } = useI18n();
  return (
    <div className="segmented small-seg">
      <button className={mode !== "citations" ? "on" : ""} onClick={() => onMode(mode === "knowledge" ? "knowledge" : "papers")}>
        {t("pg.modeGraph")}
      </button>
      <button className={mode === "citations" ? "on" : ""} onClick={() => onMode("citations")}>
        {t("kg.modeCitations")}
      </button>
    </div>
  );
}
