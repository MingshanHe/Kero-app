import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Folder, FolderPlus, Minus, Search } from "lucide-react";
import type { Collection, PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { collectionPath, collectionTree, visibleRows } from "../../lib/collections";

/** A floating menu at a screen position, kept inside the window. */
export function Popover({
  x,
  y,
  onClose,
  children,
  className = "",
}: {
  x: number;
  y: number;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
    const top = y + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height) : y;
    setPos({ left, top });
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const id = window.setTimeout(() => {
      window.addEventListener("mousedown", down);
      window.addEventListener("contextmenu", down);
    });
    window.addEventListener("keydown", key);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("mousedown", down);
      window.removeEventListener("contextmenu", down);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={`popover ${className}`} style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  danger,
  disabled,
  hint,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <button className={`menu-item ${danger ? "danger" : ""}`} onClick={onClick} disabled={disabled}>
      <span className="menu-icon">{icon}</span>
      <span className="menu-label">{children}</span>
      {hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
}

/**
 * Collections with a check state for the given papers: ✓ all of them are in
 * it, – some are. Clicking adds all (or removes all when every paper is in).
 */
export function CollectionMenu({
  collections,
  papers,
  onToggle,
  onCreate,
}: {
  collections: Collection[];
  papers: PaperMeta[];
  onToggle: (collectionId: string, add: boolean) => void;
  onCreate?: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // The tree in sidebar order; a search matches the whole path ("robotics / grasping").
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rows = visibleRows(collectionTree(collections), new Set());
    return s
      ? rows.filter((r) => collectionPath(collections, r.c.id).toLowerCase().includes(s)).map((r) => ({ c: r.c, depth: 0, label: collectionPath(collections, r.c.id) }))
      : rows.map((r) => ({ c: r.c, depth: r.depth, label: r.c.name }));
  }, [collections, q]);

  const submit = () => {
    const n = (name ?? "").trim();
    setName(null);
    if (n && onCreate) onCreate(n);
  };

  return (
    <div className="coll-menu">
      {collections.length > 8 && (
        <div className="coll-search">
          <Search size={13} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("lib.findCollection")} />
        </div>
      )}
      <div className="coll-list">
        {collections.length === 0 && <div className="muted small pad">{t("lib.noCollections")}</div>}
        {shown.map(({ c, depth, label }) => {
          const n = papers.filter((p) => p.collections.includes(c.id)).length;
          const state = n === 0 ? "none" : n === papers.length ? "all" : "some";
          return (
            <button key={c.id} className={`menu-item coll-item ${state}`} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => onToggle(c.id, state !== "all")}>
              <span className="coll-check">{state === "all" ? <Check size={13} /> : state === "some" ? <Minus size={13} /> : null}</span>
              <Folder size={14} />
              <span className="menu-label">{label}</span>
            </button>
          );
        })}
      </div>
      {onCreate &&
        (name === null ? (
          <button className="menu-item" onClick={() => setName("")}>
            <span className="menu-icon">
              <FolderPlus size={14} />
            </span>
            <span className="menu-label">{t("lib.newCollectionAdd")}</span>
          </button>
        ) : (
          <input
            className="coll-new"
            autoFocus
            value={name}
            placeholder={t("lib.collectionName")}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") setName(null);
            }}
            onBlur={submit}
          />
        ))}
    </div>
  );
}

/** Pick existing papers to put into a collection. */
export function AddPapersModal({
  papers,
  collection,
  onClose,
  onAdd,
}: {
  papers: PaperMeta[];
  collection: Collection;
  onClose: () => void;
  onAdd: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const candidates = useMemo(() => papers.filter((p) => !p.collections.includes(collection.id)), [papers, collection.id]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return candidates.filter(
      (p) => !s || [p.title, p.authors.join(" "), p.venue, String(p.year ?? ""), p.tags.join(" ")].join(" ").toLowerCase().includes(s),
    );
  }, [candidates, q]);
  const allShown = shown.length > 0 && shown.every((p) => picked.has(p.id));

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide add-papers" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{t("lib.addPapersTo", { name: collection.name })}</h2>
        <div className="add-papers-bar">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("lib.searchPlaceholder")} />
          <label className="check">
            <input
              type="checkbox"
              checked={allShown}
              onChange={() =>
                setPicked((s) => {
                  const n = new Set(s);
                  shown.forEach((p) => (allShown ? n.delete(p.id) : n.add(p.id)));
                  return n;
                })
              }
            />
            {t("lib.selectAllShown")}
          </label>
        </div>
        <div className="add-papers-list">
          {candidates.length === 0 && <div className="muted pad">{t("lib.allInCollection")}</div>}
          {candidates.length > 0 && shown.length === 0 && <div className="muted pad">{t("lib.noMatch")}</div>}
          {shown.map((p) => (
            <label key={p.id} className={`add-paper-row ${picked.has(p.id) ? "on" : ""}`}>
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              <div>
                <b>{p.title || p.originalName || p.id}</b>
                <span className="muted small">
                  {p.authors.slice(0, 3).join(", ")}
                  {p.authors.length > 3 ? " et al." : ""} {p.year ?? ""} {p.venue ? `· ${p.venue}` : ""}
                </span>
              </div>
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={picked.size === 0} onClick={() => onAdd([...picked])}>
            {t("lib.addN", { n: picked.size })}
          </button>
        </div>
      </div>
    </div>
  );
}
