import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  BookMarked,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Gauge,
  SortAsc,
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
  Radar,
  GraduationCap,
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
import { findVenue, fmtMetric, skipVenue, useVenues, venueMetric } from "../../lib/venues";
import { VenuesDialog } from "./VenuesDialog";
import { Reader } from "./Reader";
import { AddPapersModal, CollectionMenu, MenuItem, Popover } from "./CollectionMenu";
import { RadarPane } from "./radar/RadarPane";
import { ScholarPane } from "./ScholarPane";
import { overDropTarget } from "../../lib/fileDrop";
import { GraphPane } from "./GraphPane";
import { KnowledgeGraph } from "./KnowledgeGraph";
import { PaperGraph } from "./PaperGraph";
import { loadState, newCount } from "../../lib/feeds";
import { PaneResizer } from "../../components/PaneResizer";
import { ConnectorTip, LibraryConnectorButton } from "../../components/ConnectorGuide";
import { collectionPath, collectionTree, descendantIds, moveCollection, parseCollections, rootOf, sortCollectionsByName, visibleRows } from "../../lib/collections";

type Menu =
  | { kind: "paper"; x: number; y: number }
  | { kind: "collection"; x: number; y: number; c: Collection }
  | { kind: "bulk-coll"; x: number; y: number }
  | { kind: "bulk-status"; x: number; y: number };

const STATUSES = ["unread", "reading", "read"] as const;

type Group = "all" | "favorite" | "unread" | "reading" | "read" | "recent" | `c:${string}` | `t:${string}`;
type SortKey = "added" | "updated" | "opened" | "year" | "title" | "author" | "venue" | "impact" | "status" | "manual";
type Dir = "asc" | "desc";
interface SortPref {
  k: SortKey;
  d: Dir;
}
const SORT_KEYS: SortKey[] = ["added", "updated", "opened", "year", "title", "author", "venue", "impact", "status", "manual"];
/** Newest / biggest first for dates and years, A→Z for text. */
const DEFAULT_DIR: Record<SortKey, Dir> = { added: "desc", updated: "desc", opened: "desc", year: "desc", title: "asc", author: "asc", venue: "asc", impact: "desc", status: "asc", manual: "asc" };
const SORT_LABEL: Record<SortKey, TKey> = {
  added: "lib.sort.added",
  updated: "lib.sort.updated",
  opened: "lib.sort.opened",
  year: "lib.sort.year",
  title: "lib.sort.title",
  author: "lib.sort.author",
  venue: "lib.sort.venue",
  impact: "lib.sort.impact",
  status: "lib.sort.status",
  manual: "lib.sort.manual",
};
const STATUS_RANK: Record<string, number> = { unread: 0, reading: 1, read: 2 };

/** Small per-computer settings (sort per collection, last opened, folded collections). */
function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

const SMART: { id: Group; label: TKey; icon: typeof Library }[] = [
  { id: "all", label: "lib.group.all", icon: Library },
  { id: "favorite", label: "lib.group.favorite", icon: Star },
  { id: "recent", label: "lib.group.recent", icon: Clock },
  { id: "unread", label: "lib.status.unread", icon: BookMarked },
  { id: "reading", label: "lib.status.reading", icon: BookOpen },
  { id: "read", label: "lib.status.read", icon: FileText },
];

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
  const venues = useVenues();
  const [venuesOpen, setVenuesOpen] = useState(false);
  const metricOf = useCallback((p: PaperMeta) => (p.venue && !skipVenue(p.venue) ? venueMetric(findVenue(venues.store, p.venue)) : null), [venues.store]);
  // Sort per group (each collection remembers its own), on this computer.
  const [sortPrefs, setSortPrefs] = useState<Record<string, SortPref>>(() => readLocal("kero.lib.sort", {}));
  const [opened, setOpened] = useState<Record<string, string>>(() => readLocal("kero.lib.opened", {}));
  const [includeSub, setIncludeSubState] = useState<boolean>(() => readLocal("kero.lib.includeSub", true));
  const setIncludeSub = (v: boolean) => {
    setIncludeSubState(v);
    writeLocal("kero.lib.includeSub", v);
  };
  const [closedColls, setClosedColls] = useState<Set<string>>(() => new Set(readLocal<string[]>("kero.lib.collClosed", [])));
  const toggleClosed = (id: string) =>
    setClosedColls((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      writeLocal("kero.lib.collClosed", [...n]);
      return n;
    });
  const [newChildOf, setNewChildOf] = useState<{ parent: string; name: string } | null>(null);
  const [collDrag, setCollDrag] = useState<{ id: string; x: number; y: number; over: string | null; zone: "before" | "after" | "inside" | "top"; active: boolean } | null>(null);
  const [rowDrop, setRowDrop] = useState<{ id: string; after: boolean } | null>(null);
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
  const [pane, setPane] = useState<"papers" | "feeds" | "graph" | "scholar">("papers");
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

  // "Recently opened" sort: when each paper was last opened in the reader (this computer).
  useEffect(() => {
    if (!readerId) return;
    setOpened((o) => {
      const next = { ...o, [readerId]: new Date().toISOString() };
      writeLocal("kero.lib.opened", next);
      return next;
    });
  }, [readerId]);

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

  /** Create a collection (under `parent` for a sub-collection); returns it so callers can put papers in right away. */
  const createCollection = (name: string, parent = ""): Collection | null => {
    const n = name.trim();
    if (!n) return null;
    const c: Collection = { id: `c-${Date.now().toString(36)}`, name: n };
    if (parent) c.parent = parent;
    void saveCollections([...collections, c]);
    if (parent && closedColls.has(parent)) toggleClosed(parent);
    return c;
  };

  const addCollection = (name: string) => {
    setNewCollection(null);
    createCollection(name);
  };

  const addSubCollection = () => {
    const d = newChildOf;
    setNewChildOf(null);
    if (d) createCollection(d.name, d.parent);
  };

  /** Delete one collection; its sub-collections move up a level. Papers are never deleted. */
  const deleteCollection = async (c: Collection) => {
    const kids = collections.filter((x) => x.parent === c.id);
    const msg = kids.length ? t("lib.deleteCollectionMoveUp", { name: c.name, n: kids.length }) : t("lib.deleteCollectionConfirm", { name: c.name });
    if (!(await api.confirm(msg))) return;
    if (group === `c:${c.id}`) setGroup("all");
    await saveCollections(
      collections
        .filter((x) => x.id !== c.id)
        .map((x) => {
          if (x.parent !== c.id) return x;
          const next = { ...x };
          if (c.parent) next.parent = c.parent;
          else delete next.parent;
          return next;
        }),
    );
    const members = papers.filter((p) => p.collections.includes(c.id)).map((p) => p.id);
    if (members.length) void bulk(members, { removeCollections: [c.id] });
  };

  /** Delete a collection together with everything under it. */
  const deleteCollectionTree = async (c: Collection) => {
    const ids = descendantIds(collections, c.id);
    if (!(await api.confirm(t("lib.deleteCollectionTreeConfirm", { name: c.name, n: ids.length - 1 })))) return;
    if (group.startsWith("c:") && ids.includes(group.slice(2))) setGroup("all");
    await saveCollections(collections.filter((x) => !ids.includes(x.id)));
    const members = papers.filter((p) => p.collections.some((x) => ids.includes(x))).map((p) => p.id);
    if (members.length) void bulk(members, { removeCollections: ids });
  };

  const collName = (id: string) => collectionPath(collections, id);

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

  // Each collection with everything under it (when "include sub-collections" is on).
  const scope = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const c of collections) m.set(c.id, new Set(includeSub ? descendantIds(collections, c.id) : [c.id]));
    return m;
  }, [collections, includeSub]);

  const inGroup = useCallback(
    (p: PaperMeta, g: Group) => {
      if (g === "all") return true;
      if (g === "favorite") return p.favorite;
      if (g === "recent") return new Date(p.addedAt) >= subDays(new Date(), 30);
      if (g === "unread" || g === "reading" || g === "read") return (p.status || "unread") === g;
      if (g.startsWith("c:")) {
        const ids = scope.get(g.slice(2));
        return ids ? p.collections.some((x) => ids.has(x)) : p.collections.includes(g.slice(2));
      }
      if (g.startsWith("t:")) return p.tags.includes(g.slice(2));
      return true;
    },
    [scope],
  );

  const currentCollection = group.startsWith("c:") ? collections.find((c) => c.id === group.slice(2)) ?? null : null;
  const hasSub = !!currentCollection && collections.some((c) => c.parent === currentCollection.id);
  const sortPref: SortPref = (() => {
    const p = sortPrefs[group] ?? sortPrefs.all ?? { k: "added", d: "desc" };
    return p.k === "manual" && !currentCollection ? { k: "added", d: "desc" } : p;
  })();
  const setSortPref = (k: SortKey, d?: Dir) => {
    const next = { ...sortPrefs, [group]: { k, d: d ?? (k === sortPref.k ? sortPref.d : DEFAULT_DIR[k]) } };
    setSortPrefs(next);
    writeLocal("kero.lib.sort", next);
  };
  /** Clicking a column header: sort by it, or flip the direction when it already is. */
  const sortBy = (k: SortKey) => setSortPref(k, k === sortPref.k ? (sortPref.d === "asc" ? "desc" : "asc") : DEFAULT_DIR[k]);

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
    const { k, d } = sortPref;
    const text = (p: PaperMeta) =>
      k === "title" ? p.title || p.originalName : k === "author" ? p.authors[0] ?? "" : k === "venue" ? p.venue : "";
    const time = (p: PaperMeta) => (k === "added" ? p.addedAt : k === "updated" ? p.updatedAt : k === "opened" ? opened[p.id] ?? "" : "");
    const manual = k === "manual" ? currentCollection?.paperOrder ?? [] : [];
    const cmp = (a: PaperMeta, b: PaperMeta): number => {
      switch (k) {
        case "year":
          return (a.year ?? 0) - (b.year ?? 0);
        case "impact": {
          // Without a value: last, whichever the direction.
          const x = metricOf(a)?.value;
          const y = metricOf(b)?.value;
          if (x === undefined || y === undefined) return x !== undefined ? -1 : y !== undefined ? 1 : 0;
          return x - y;
        }
        case "status":
          return (STATUS_RANK[a.status || "unread"] ?? 0) - (STATUS_RANK[b.status || "unread"] ?? 0);
        case "title":
        case "author":
        case "venue": {
          // Empty values last, whichever the direction.
          const x = text(a);
          const y = text(b);
          if (!x || !y) return x ? -1 : y ? 1 : 0;
          return x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
        }
        case "manual": {
          // Papers not placed yet come after the placed ones, newest first.
          const x = manual.indexOf(a.id);
          const y = manual.indexOf(b.id);
          if (x < 0 || y < 0) return x >= 0 ? -1 : y >= 0 ? 1 : b.addedAt.localeCompare(a.addedAt);
          return x - y;
        }
        default:
          return time(a).localeCompare(time(b));
      }
    };
    const flip = d === "desc" && k !== "manual" ? -1 : 1;
    const emptyLast = k === "title" || k === "author" || k === "venue";
    return [...list].sort((a, b) => {
      if (emptyLast && (!text(a) || !text(b))) return cmp(a, b);
      if (k === "impact" && (!metricOf(a) || !metricOf(b))) return cmp(a, b) || b.addedAt.localeCompare(a.addedAt);
      return cmp(a, b) * flip || b.addedAt.localeCompare(a.addedAt);
    });
  }, [papers, group, query, sortPref.k, sortPref.d, inGroup, opened, currentCollection, metricOf]);

  const count = (g: Group) => papers.filter((p) => inGroup(p, g)).length;
  const selected = papers.find((p) => p.id === selectedId) ?? null;
  const selPapers = useMemo(() => papers.filter((p) => sel.includes(p.id)), [papers, sel]);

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

  // The paper graph draws one area per top-level collection (sub-collections count as their top level).
  const rootCollections = useMemo(() => collections.filter((c) => !c.parent), [collections]);
  const rootPapers = useMemo(
    () => (collections.some((c) => c.parent) ? papers.map((p) => ({ ...p, collections: [...new Set(p.collections.map((id) => rootOf(collections, id)))] })) : papers),
    [papers, collections],
  );
  const collRows = useMemo(() => visibleRows(collectionTree(collections), closedColls), [collections, closedColls]);

  /** Drag a collection: onto another one = becomes its sub-collection; near its top / bottom edge = reorder. */
  const onCollPointerDown = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input")) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let state: { over: string | null; zone: "before" | "after" | "inside" | "top" } = { over: null, zone: "inside" };
    let active = false;
    const where = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-coll]") as HTMLElement | null;
      if (!el) return { over: null, zone: "inside" as const };
      const over = el.dataset.coll ?? null;
      if (over === "") return { over: "", zone: "top" as const };
      const r = el.getBoundingClientRect();
      const y = (ev.clientY - r.top) / r.height;
      return { over, zone: y < 0.28 ? ("before" as const) : y > 0.72 ? ("after" as const) : ("inside" as const) };
    };
    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        active = true;
        document.body.classList.add("dragging-coll");
      }
      state = where(ev);
      if (state.over && (state.over === id || descendantIds(collections, id).includes(state.over))) state = { over: null, zone: "inside" };
      setCollDrag({ id, x: ev.clientX, y: ev.clientY, over: state.over, zone: state.zone, active: true });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("dragging-coll");
      setCollDrag(null);
      if (!active) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      const { over, zone } = state;
      if (over === null) return;
      let next = collections;
      if (zone === "top") next = moveCollection(collections, id, "");
      else if (zone === "inside") {
        next = moveCollection(collections, id, over);
        if (closedColls.has(over)) toggleClosed(over);
      } else {
        const target = collections.find((c) => c.id === over);
        const parent = target?.parent ?? "";
        const sibs = collections.filter((c) => (c.parent ?? "") === parent && c.id !== id);
        const ordered = visibleRows(collectionTree(collections), new Set()).map((r) => r.c.id).filter((x) => sibs.some((c) => c.id === x));
        const before = zone === "before" ? over : ordered[ordered.indexOf(over) + 1];
        next = moveCollection(collections, id, parent, before);
      }
      if (next !== collections) void saveCollections(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const manualMode = sortPref.k === "manual" && !!currentCollection;

  /** Manual order inside the current collection: put `ids` before / after `targetId`. */
  const reorderManual = (ids: string[], targetId: string, after: boolean) => {
    const coll = currentCollection;
    if (!coll || ids.includes(targetId)) return;
    const moving = visible.map((p) => p.id).filter((id) => ids.includes(id));
    const order = visible.map((p) => p.id).filter((id) => !ids.includes(id));
    order.splice(order.indexOf(targetId) + (after ? 1 : 0), 0, ...moving);
    const rest = (coll.paperOrder ?? []).filter((id) => !order.includes(id));
    void saveCollections(collections.map((c) => (c.id === coll.id ? { ...c, paperOrder: [...order, ...rest] } : c)));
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
      const tgt = target(ev);
      setDropTarget(tgt);
      // Manual order: dropping on another row puts the papers before / after it.
      if (manualMode && !tgt) {
        const tr = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("tr[data-row]") as HTMLElement | null;
        const rid = tr?.dataset.row;
        if (tr && rid && !d.ids.includes(rid)) {
          const r = tr.getBoundingClientRect();
          setRowDrop({ id: rid, after: ev.clientY > r.top + r.height / 2 });
        } else setRowDrop(null);
      } else setRowDrop(null);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const d = dragRef.current;
      dragRef.current = null;
      document.body.classList.remove("dragging-papers");
      setGhost(null);
      setDropTarget(null);
      setRowDrop(null);
      if (!d?.active) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      const to = target(ev);
      if (to) dropOn(to, d.ids);
      else if (manualMode) {
        const tr = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("tr[data-row]") as HTMLElement | null;
        const rid = tr?.dataset.row;
        if (tr && rid) {
          const r = tr.getBoundingClientRect();
          reorderManual(d.ids, rid, ev.clientY > r.top + r.height / 2);
        }
      }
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
            <Radar size={15} />
            <span>{t("radar.title")}</span>
            {feedNew > 0 && <em className="badge-new">{feedNew}</em>}
          </button>
          <button className={`lib-group ${pane === "graph" ? "active" : ""}`} onClick={() => setPane("graph")}>
            <Network size={15} />
            <span>{t("kg.nav")}</span>
          </button>
          <button className={`lib-group ${pane === "scholar" ? "active" : ""}`} onClick={() => setPane("scholar")}>
            <GraduationCap size={15} />
            <span>{t("sch.title")}</span>
          </button>
        </div>

        <div className="lib-side-head">
          <span>{t("lib.collections")}</span>
          {collections.length > 1 && (
            <button className="icon-btn" title={t("lib.sortCollectionsByName")} onClick={() => void saveCollections(sortCollectionsByName(collections))}>
              <SortAsc size={14} />
            </button>
          )}
          <button className="icon-btn" title={t("lib.newCollection")} onClick={() => setNewCollection("")}>
            <FolderPlus size={15} />
          </button>
        </div>
        <div className="lib-side-section">
          {collRows.map(({ c, depth, children }) => (
            <div key={c.id} className="coll-tree-item">
              {renaming?.id === c.id ? (
                <input
                  className="lib-inline-input"
                  style={{ marginLeft: depth * 14 }}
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
                  className={`lib-group coll-row ${pane === "papers" && group === `c:${c.id}` ? "active" : ""} ${dropTarget === `c:${c.id}` ? "drop-hover" : ""} ${
                    collDrag?.active && collDrag.over === c.id ? `coll-drop-${collDrag.zone}` : ""
                  } ${collDrag?.active && collDrag.id === c.id ? "coll-dragging" : ""}`}
                  style={{ paddingLeft: 4 + depth * 14 }}
                  data-drop={`c:${c.id}`}
                  data-coll={c.id}
                  onPointerDown={(e) => onCollPointerDown(e, c.id)}
                  onClick={() => {
                    if (suppressClick.current) return;
                    setPane("papers");
                    setGroup(`c:${c.id}`);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ kind: "collection", x: e.clientX, y: e.clientY, c });
                  }}
                  title={t("lib.dragCollectionHint")}
                >
                  <button
                    className={`coll-caret ${children.length ? "" : "hidden"}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleClosed(c.id);
                    }}
                  >
                    {closedColls.has(c.id) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>
                  {closedColls.has(c.id) || !children.length ? <Folder size={15} /> : <FolderOpen size={15} />}
                  <span>{c.name}</span>
                  <em>{count(`c:${c.id}`)}</em>
                  <button
                    className="mini"
                    title={t("lib.newSubCollection")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setNewChildOf({ parent: c.id, name: "" });
                      if (closedColls.has(c.id)) toggleClosed(c.id);
                    }}
                  >
                    <FolderPlus size={12} />
                  </button>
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
              )}
              {newChildOf?.parent === c.id && (
                <input
                  className="lib-inline-input"
                  style={{ marginLeft: (depth + 1) * 14 + 4 }}
                  autoFocus
                  placeholder={t("lib.subCollectionName")}
                  value={newChildOf.name}
                  onChange={(e) => setNewChildOf({ parent: c.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addSubCollection();
                    if (e.key === "Escape") setNewChildOf(null);
                  }}
                  onBlur={addSubCollection}
                />
              )}
            </div>
          ))}
          {collDrag?.active && (
            <div className={`coll-top-drop ${collDrag.over === "" ? "on" : ""}`} data-coll="">
              {t("lib.dropTopLevel")}
            </div>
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
          <RadarPane papers={papers} onAdded={addedFromPane} onOpenPaper={openFromPane} onCount={setFeedNew} />
        </section>
      )}
      {pane === "scholar" && (
        <section className="lib-main">
          <ScholarPane papers={papers} onAdded={addedFromPane} onOpenPaper={openFromPane} />
        </section>
      )}
      {pane === "graph" && (
        <section className="lib-main">
          {graphMode === "papers" ? (
            <PaperGraph
              papers={rootPapers}
              collections={rootCollections}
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
          <div className="lib-sort-group">
            <SortAsc size={14} className="muted" />
            <select value={sortPref.k} onChange={(e) => setSortPref(e.target.value as SortKey)} className="lib-sort" title={t("lib.sort.title2")}>
              {SORT_KEYS.filter((k) => k !== "manual" || currentCollection).map((k) => (
                <option key={k} value={k}>
                  {t(SORT_LABEL[k])}
                </option>
              ))}
            </select>
            {sortPref.k !== "manual" && (
              <button
                className="icon-btn"
                title={sortPref.d === "asc" ? t("lib.sort.asc") : t("lib.sort.desc")}
                onClick={() => setSortPref(sortPref.k, sortPref.d === "asc" ? "desc" : "asc")}
              >
                {sortPref.d === "asc" ? <ArrowUpNarrowWide size={15} /> : <ArrowDownNarrowWide size={15} />}
              </button>
            )}
          </div>
          {hasSub && (
            <button className={`chip lib-sub-toggle ${includeSub ? "on" : ""}`} onClick={() => setIncludeSub(!includeSub)} title={t("lib.includeSubHint")}>
              <FolderTree size={12} /> {includeSub ? t("lib.includeSub") : t("lib.onlyThis")}
            </button>
          )}
          {manualMode && <span className="muted small lib-manual-hint">{t("lib.sort.manualHint")}</span>}
          <span className="spacer" />
          <button className="btn ghost" onClick={() => setVenuesOpen(true)} title={t("venue.manageHint")}>
            <Gauge size={15} /> {t("venue.manage")}
          </button>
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
          <LibraryConnectorButton />
          <button className="btn primary" onClick={pickAndImport}>
            <FilePlus2 size={15} /> {t("lib.import")}
          </button>
        </header>
        <ConnectorTip />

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
                <p className="muted small">{t("conn.emptyHint")}</p>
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
                    <SortTh k="title" cur={sortPref} onSort={sortBy}>
                      {t("lib.field.title")}
                    </SortTh>
                    <SortTh k="year" cur={sortPref} onSort={sortBy} className="c-year">
                      {t("lib.field.year")}
                    </SortTh>
                    <SortTh k="venue" cur={sortPref} onSort={sortBy} className="c-venue">
                      {t("lib.field.venue")}
                    </SortTh>
                    <SortTh k="status" cur={sortPref} onSort={sortBy} className="c-status">
                      {t("lib.field.status")}
                    </SortTh>
                    <SortTh k="added" cur={sortPref} onSort={sortBy} className="c-added">
                      {t("lib.added")}
                    </SortTh>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((p) => (
                    <tr
                      key={p.id}
                      data-row={p.id}
                      className={`${sel.includes(p.id) ? "selected" : ""} ${rowDrop?.id === p.id ? (rowDrop.after ? "row-drop-after" : "row-drop-before") : ""}`}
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
                        {(() => {
                          // Inside a collection: which of its sub-collections the paper is in; elsewhere: full paths.
                          const ids = currentCollection
                            ? p.collections.filter((id) => id !== currentCollection.id && scope.get(currentCollection.id)?.has(id))
                            : p.collections;
                          const names = ids
                            .map((id) => (currentCollection ? collections.find((c) => c.id === id)?.name ?? "" : collName(id)))
                            .filter(Boolean)
                            .slice(0, 3);
                          return names.length ? (
                            <div className="lib-colls">
                              {names.map((n) => (
                                <span key={n}>
                                  <Folder size={10} /> {n}
                                </span>
                              ))}
                            </div>
                          ) : null;
                        })()}
                        <div className="lib-authors">
                          {p.authors.slice(0, 4).join(", ")}
                          {p.authors.length > 4 ? " et al." : ""}
                        </div>
                      </td>
                      <td className="c-year">{p.year ?? ""}</td>
                      <td className="c-venue">
                        {p.venue}
                        {(() => {
                          const m = metricOf(p);
                          return m ? (
                            <em className={`venue-if ${m.approx ? "approx" : ""}`} title={m.approx ? t("venue.approxHint") : t("venue.ifHint")}>
                              {fmtMetric(m)}
                            </em>
                          ) : null;
                        })()}
                      </td>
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
            icon={<FolderPlus size={14} />}
            onClick={() => {
              setMenu(null);
              setNewChildOf({ parent: menu.c.id, name: "" });
              if (closedColls.has(menu.c.id)) toggleClosed(menu.c.id);
            }}
          >
            {t("lib.newSubCollection")}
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
          {menu.c.parent && (
            <MenuItem
              icon={<FolderInput size={14} />}
              onClick={() => {
                const c = menu.c;
                setMenu(null);
                void saveCollections(moveCollection(collections, c.id, ""));
              }}
            >
              {t("lib.moveToTop")}
            </MenuItem>
          )}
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
          {collections.some((x) => x.parent === menu.c.id) && (
            <MenuItem
              icon={<Trash2 size={14} />}
              danger
              onClick={() => {
                const c = menu.c;
                setMenu(null);
                void deleteCollectionTree(c);
              }}
            >
              {t("lib.deleteCollectionTree")}
            </MenuItem>
          )}
        </Popover>
      )}
      {venuesOpen && <VenuesDialog papers={papers} venues={venues} onClose={() => setVenuesOpen(false)} />}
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

/** A column header that sorts the list. */
function SortTh({ k, cur, onSort, className = "", children }: { k: SortKey; cur: SortPref; onSort: (k: SortKey) => void; className?: string; children: ReactNode }) {
  const on = cur.k === k;
  return (
    <th className={`${className} sortable ${on ? "sorted" : ""}`} onClick={() => onSort(k)}>
      {children}
      {on && <span className="sort-arrow">{cur.d === "asc" ? "↑" : "↓"}</span>}
    </th>
  );
}
