// The notebook's left-hand tree: categories (built-in 页面 / 实验 / 会议 and custom ones), folders,
// pages. Everything is dragged with the pointer (the desktop app takes over native drag & drop for
// dropping files in, so HTML5 drag & drop doesn't work there): onto a row's middle = into it, near its
// top / bottom edge = before / after it, onto a category header = top of that category, onto a project
// in the project list = move to that project.
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowDownAZ,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  EyeOff,
  FileText,
  FlaskConical,
  FolderPlus,
  Folders,
  MoreHorizontal,
  Plus,
  Search,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import type { NbSection, NotePage, Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { pageIcon } from "../../lib/meetings";
import { BUILTIN, filterIds, isBuiltin, planMove, SECTION_TYPE, sectionList, visibleNodes, type DropTarget, type NbModel, type NbNode, type SectionInfo } from "../../lib/nbTree";
import { EXP_LABEL } from "./ProjectNotebook";

export type AddKind = NotePage["type"];

interface Props {
  project: Project;
  pages: NotePage[];
  model: NbModel;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (opts: { parent?: string; type: AddKind; section?: string }) => Promise<NotePage | void>;
  onRemove: (id: string) => void;
  onRemoveFolder: (id: string, withContents: boolean) => void;
  onDuplicate: (id: string) => void;
  onSaveMany: (ps: NotePage[]) => Promise<void>;
  onPatchProject: (patch: Partial<Project>) => void;
  onMoveToProject: (ids: string[], pid: string) => void;
  onMoveDialog: (ids: string[]) => void;
  /** Open a note in its own window. */
  onOpenWindow?: (id: string) => void;
  /** Rename this folder inline right away (just created). */
  renameRequest: string | null;
  onRenameDone: () => void;
}

const SECTION_ICON: Record<NbSection, typeof FileText> = { pages: FileText, experiments: FlaskConical, meetings: CalendarDays };
const SECTION_NEW: Record<NbSection, TKey> = { pages: "nb.newPage", experiments: "nb.sec.newExperiment", meetings: "meet.new" };
const NOTE_TYPES: { type: AddKind; label: TKey }[] = [
  { type: "page", label: "nb.newPage" },
  { type: "experiment", label: "nb.sec.newExperiment" },
  { type: "meeting", label: "meet.new" },
];

type Menu =
  | { kind: "item"; id: string; x: number; y: number }
  | { kind: "section"; id: string; x: number; y: number }
  | { kind: "add"; section: string; parent: string; x: number; y: number };

type Drag = { ids: string[]; x: number; y: number; target: DropTarget | null; error: string | null; proj: string | null; label: string };

const readSet = (key: string): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || "[]") as string[]);
  } catch {
    return new Set();
  }
};
const writeSet = (key: string, s: Set<string>) => {
  try {
    localStorage.setItem(key, JSON.stringify([...s]));
  } catch {
    /* storage unavailable */
  }
};

export function sectionName(s: SectionInfo, t: (k: TKey) => string): string {
  return s.name || (s.builtin ? t(`nb.sec.${s.builtin}` as TKey) : "");
}

export function folderIcon(p: NotePage, open = false): string {
  return p.icon || (open ? "📂" : "📁");
}

export function NotebookTree(props: Props) {
  const { project, pages, model, selected, onSelect, onAdd, onSaveMany, onPatchProject } = props;
  const { t } = useI18n();
  const pid = project.id;
  const [collapsed, setCollapsedState] = useState<Set<string>>(() => readSet(`kero.nb.collapsed.${pid}`));
  const [closed, setClosedState] = useState<Set<string>>(() => readSet(`kero.nb.closed.${pid}`));
  useEffect(() => {
    setCollapsedState(readSet(`kero.nb.collapsed.${pid}`));
    setClosedState(readSet(`kero.nb.closed.${pid}`));
  }, [pid]);
  const setCollapsed = (f: (s: Set<string>) => Set<string>) =>
    setCollapsedState((cur) => {
      const next = f(cur);
      writeSet(`kero.nb.collapsed.${pid}`, next);
      return next;
    });
  const setClosed = (f: (s: Set<string>) => Set<string>) =>
    setClosedState((cur) => {
      const next = f(cur);
      writeSet(`kero.nb.closed.${pid}`, next);
      return next;
    });
  const expand = (id: string) => setCollapsed((c) => (c.has(id) ? new Set([...c].filter((x) => x !== id)) : c));

  const [menu, setMenu] = useState<Menu | null>(null);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const lastClick = useRef<string | null>(null);
  const [renaming, setRenaming] = useState<{ kind: "item" | "section"; id: string } | null>(null);
  const [newGroup, setNewGroup] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [secDrag, setSecDrag] = useState<{ id: string; over: string | null } | null>(null);
  const suppressClick = useRef(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (props.renameRequest) {
      setRenaming({ kind: "item", id: props.renameRequest });
      props.onRenameDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.renameRequest]);

  const sections = useMemo(() => sectionList(project), [project]);
  const shown = sections.filter((s) => !s.hidden);
  const hiddenOnes = sections.filter((s) => s.hidden);
  const filterSet = useMemo(() => filterIds(pages, model, filter), [pages, model, filter]);
  const rowsBySection = useMemo(() => {
    const out = new Map<string, NbNode[]>();
    for (const s of sections) out.set(s.id, visibleNodes(model.roots.get(s.id) ?? [], collapsed, filterSet));
    return out;
  }, [sections, model, collapsed, filterSet]);
  const flatRows = shown.flatMap((s) => (closed.has(s.id) && !filterSet ? [] : rowsBySection.get(s.id) ?? []));

  // ---------------------------------------------------------------- clicks and selection

  const clickRow = (e: ReactMouseEvent, id: string) => {
    if (suppressClick.current) return;
    if (e.metaKey || e.ctrlKey) {
      setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...(p.length ? p : selected ? [selected] : []), id]));
      lastClick.current = id;
      return;
    }
    if (e.shiftKey && lastClick.current) {
      const ids = flatRows.map((r) => r.page.id);
      const a = ids.indexOf(lastClick.current);
      const b = ids.indexOf(id);
      if (a >= 0 && b >= 0) {
        setPicked(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
        return;
      }
    }
    lastClick.current = id;
    setPicked([]);
    onSelect(id);
  };

  // ---------------------------------------------------------------- drag (rows)

  const where = (x: number, y: number, ids: string[]): Pick<Drag, "target" | "error" | "proj"> => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const proj = el?.closest<HTMLElement>("[data-proj-drop]")?.dataset.projDrop;
    if (proj) return { target: null, error: null, proj: proj === pid ? null : proj };
    const row = el?.closest<HTMLElement>("[data-nb-row]");
    let target: DropTarget | null = null;
    if (row) {
      const id = row.dataset.nbRow!;
      const r = row.getBoundingClientRect();
      const f = (y - r.top) / r.height;
      target = f < 0.28 ? { kind: "before", id } : f > 0.72 ? { kind: "after", id } : { kind: "into", id };
      // The row right below an open folder: "after the folder" would mean "into it at the end" visually.
    } else {
      const sec = el?.closest<HTMLElement>("[data-nb-section]")?.dataset.nbSection;
      if (sec) target = { kind: "section", section: sec };
    }
    if (!target) return { target: null, error: null, proj: null };
    if (target.kind !== "section" && ids.includes(target.id)) return { target: null, error: null, proj: null };
    const plan = planMove(pages, project, ids, target);
    return { target, error: "error" in plan ? plan.error : null, proj: null };
  };

  const onRowPointerDown = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 || renaming?.id === id || (e.target as HTMLElement).closest("button, input")) return;
    const ids = picked.includes(id) ? picked : [id];
    const sx = e.clientX;
    const sy = e.clientY;
    let active = false;
    let state: Drag | null = null;
    let hoverTimer: number | undefined;
    let hoverId = "";
    let lastProjEl: HTMLElement | null = null;
    const label = ids.length > 1 ? t("nb.picked", { n: ids.length }) : model.byId.get(id)?.title || t("nb.untitled");
    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        active = true;
        document.body.classList.add("dragging-notes");
      }
      const w = where(ev.clientX, ev.clientY, ids);
      state = { ids, x: ev.clientX, y: ev.clientY, label, ...w };
      setDrag(state);
      // Highlight the project under the pointer in the project list.
      const projEl = w.proj ? (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-proj-drop]") ?? null : null;
      if (projEl !== lastProjEl) {
        lastProjEl?.classList.remove("drop-over");
        projEl?.classList.add("drop-over");
        lastProjEl = projEl;
      }
      // Hovering over a closed page / folder opens it after a moment.
      const into = w.target && w.target.kind === "into" ? w.target.id : "";
      if (into !== hoverId) {
        hoverId = into;
        window.clearTimeout(hoverTimer);
        if (into && collapsed.has(into)) hoverTimer = window.setTimeout(() => expand(into), 650);
      }
      // Near the top / bottom of the list: scroll.
      const box = list.current?.getBoundingClientRect();
      if (box && list.current) {
        if (ev.clientY < box.top + 28) list.current.scrollTop -= 14;
        else if (ev.clientY > box.bottom - 28) list.current.scrollTop += 14;
      }
    };
    const end = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
      window.clearTimeout(hoverTimer);
      lastProjEl?.classList.remove("drop-over");
      document.body.classList.remove("dragging-notes");
      setDrag(null);
      if (!active) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      const s = state;
      if (!commit || !s) return;
      if (s.proj) {
        props.onMoveToProject(ids, s.proj);
        return;
      }
      if (!s.target || s.error) return;
      const plan = planMove(pages, project, ids, s.target);
      if ("error" in plan) return;
      if (plan.changed.length) void onSaveMany(plan.changed);
      if (s.target.kind === "into") expand(s.target.id);
      if (s.target.kind === "section") setClosed((c) => (c.has((s.target as { section: string }).section) ? new Set([...c].filter((x) => x !== (s.target as { section: string }).section)) : c));
      setPicked([]);
    };
    const up = () => end(true);
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        end(false);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
  };

  // ---------------------------------------------------------------- drag (category headers: reorder)

  const onSectionPointerDown = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input")) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let active = false;
    let over: string | null = null;
    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        active = true;
      }
      over = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-nb-section]")?.dataset.nbSection ?? null;
      setSecDrag({ id, over });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSecDrag(null);
      if (!active) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      if (!over || over === id) return;
      const ids = sections.map((s) => s.id);
      const from = ids.indexOf(id);
      const to = ids.indexOf(over);
      ids.splice(from, 1);
      ids.splice(to, 0, id);
      onPatchProject({ nbSections: ids });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ---------------------------------------------------------------- categories

  const renameSection = (s: SectionInfo, name: string) => {
    const v = name.trim();
    if (s.builtin) {
      const names = { ...(project.nbNames ?? {}) };
      if (v && v !== t(`nb.sec.${s.builtin}` as TKey)) names[s.builtin] = v;
      else delete names[s.builtin];
      onPatchProject({ nbNames: names });
    } else if (v) {
      onPatchProject({ nbGroups: (project.nbGroups ?? []).map((g) => (g.id === s.id ? { ...g, name: v } : g)) });
    }
  };
  const hideSection = (b: NbSection, hide: boolean) => {
    const cur = new Set(project.nbHidden ?? []);
    if (hide) cur.add(b);
    else cur.delete(b);
    onPatchProject({ nbHidden: BUILTIN.filter((x) => cur.has(x)) });
  };
  const addGroup = (name: string) => {
    setNewGroup(null);
    const v = name.trim();
    if (!v) return;
    const id = `g${Date.now().toString(36)}`;
    onPatchProject({ nbGroups: [...(project.nbGroups ?? []), { id, name: v }], nbSections: [...sections.map((s) => s.id), id] });
  };
  const removeGroup = async (s: SectionInfo) => {
    if (!(await api.confirm(t("nb.group.deleteConfirm", { name: s.name })))) return;
    // Its top-level items go back to the category for their type (folders to 页面).
    const back = pages.filter((p) => p.section === s.id).map((p) => ({ ...p, section: undefined }));
    if (back.length) await onSaveMany(back);
    onPatchProject({ nbGroups: (project.nbGroups ?? []).filter((g) => g.id !== s.id), nbSections: sections.map((x) => x.id).filter((x) => x !== s.id) });
  };

  // ---------------------------------------------------------------- rendering

  const dropClass = (id: string) => {
    if (!drag?.target || drag.target.kind === "section" || drag.target.id !== id) return "";
    if (drag.error) return "drop-denied";
    return drag.target.kind === "into" ? "drop-inside" : `drop-${drag.target.kind}`;
  };

  const row = (n: NbNode) => {
    const p = n.page;
    const folder = p.type === "folder";
    const open = !collapsed.has(p.id) || !!filterSet;
    return (
      <div
        key={p.id}
        data-nb-row={p.id}
        className={`nb-row ${folder ? "folder" : ""} ${p.id === selected ? "on" : ""} ${picked.includes(p.id) ? "picked" : ""} ${drag?.ids.includes(p.id) ? "dragging" : ""} ${dropClass(p.id)}`}
        style={{ paddingLeft: 10 + n.depth * 14 }}
        onPointerDown={(e) => onRowPointerDown(e, p.id)}
        onClick={(e) => clickRow(e, p.id)}
        onDoubleClick={() => folder && setRenaming({ kind: "item", id: p.id })}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ kind: "item", id: p.id, x: e.clientX, y: e.clientY });
        }}
      >
        <button
          className={`nb-caret ${n.children.length ? "" : "hidden"}`}
          onClick={(e) => {
            e.stopPropagation();
            setCollapsed((c) => {
              const s = new Set(c);
              if (s.has(p.id)) s.delete(p.id);
              else s.add(p.id);
              return s;
            });
          }}
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <span className="nb-icon">{folder ? folderIcon(p, open && n.children.length > 0) : pageIcon(p)}</span>
        {renaming?.kind === "item" && renaming.id === p.id ? (
          <input
            className="nb-rename"
            autoFocus
            defaultValue={p.title}
            onFocus={(e) => e.target.select()}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              setRenaming(null);
              const v = e.target.value.trim();
              if (v !== p.title) void onSaveMany([{ ...p, title: v }]);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") {
                (e.target as HTMLInputElement).value = p.title;
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
        ) : (
          <span className="nb-title">{p.title || (folder ? t("nb.folder.new") : t("nb.untitled"))}</span>
        )}
        {folder && n.count > 0 && <em className="nb-count">{n.count}</em>}
        {p.type === "meeting" && p.meet?.date && <em className="nb-date">{p.meet.date.slice(5)}</em>}
        {p.type === "experiment" && p.exp && <i className={`exp-dot ${p.exp.status}`} title={t(EXP_LABEL[p.exp.status])} />}
        {p.type === "page" && p.status && <i className={`page-dot ${p.status}`} />}
        <span className="nb-row-actions">
          <button
            className="icon-btn"
            title={folder ? t("nb.newNoteIn") : t("nb.newSubpage")}
            onClick={(e) => {
              e.stopPropagation();
              const sec = model.sectionOf(p.id);
              if (folder && !isBuiltin(sec)) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setMenu({ kind: "add", section: sec, parent: p.id, x: r.left, y: r.bottom });
              } else {
                expand(p.id);
                void onAdd({ parent: p.id, type: folder ? SECTION_TYPE[sec as NbSection] : p.type });
              }
            }}
          >
            <Plus size={13} />
          </button>
          <button
            className="icon-btn"
            onClick={(e) => {
              e.stopPropagation();
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setMenu({ kind: "item", id: p.id, x: r.left, y: r.bottom });
            }}
          >
            <MoreHorizontal size={13} />
          </button>
        </span>
      </div>
    );
  };

  const menuItem = menu?.kind === "item" ? model.byId.get(menu.id) : undefined;
  const menuSection = menu?.kind === "section" ? sections.find((s) => s.id === menu.id) : undefined;
  const closeMenu = () => setMenu(null);

  return (
    <aside className="nb-tree" onClick={closeMenu}>
      <div className="nb-tree-head">
        <span>{t("proj.tab.notebook")}</span>
        <span className="spacer" />
        <button className="icon-btn tiny" title={t("nb.group.new")} onClick={() => setNewGroup("")}>
          <Folders size={13} />
        </button>
      </div>
      <label className="nb-filter">
        <Search size={12} />
        <input value={filter} placeholder={t("nb.filterPh")} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setFilter("")} />
        {filter && (
          <button className="icon-btn tiny" onClick={() => setFilter("")}>
            <X size={11} />
          </button>
        )}
      </label>
      {picked.length > 1 && (
        <div className="nb-picked">
          <span>{t("nb.picked", { n: picked.length })}</span>
          <button className="btn tiny ghost" onClick={() => props.onMoveDialog(picked)}>
            {t("nb.moveTo")}
          </button>
          <button className="icon-btn tiny" onClick={() => setPicked([])}>
            <X size={11} />
          </button>
        </div>
      )}
      <div className="nb-tree-list" ref={list}>
        {shown.map((s) => {
          const Icon = s.builtin ? SECTION_ICON[s.builtin] : Folders;
          const rows = rowsBySection.get(s.id) ?? [];
          const all = model.roots.get(s.id) ?? [];
          const count = countNotes(all);
          const isClosed = closed.has(s.id) && !filterSet;
          if (filterSet && rows.length === 0) return null;
          const sectionDrop = drag?.target?.kind === "section" && drag.target.section === s.id;
          return (
            <div
              key={s.id}
              data-nb-section={s.id}
              className={`nb-section ${secDrag?.over === s.id && secDrag.id !== s.id ? "sec-over" : ""} ${secDrag?.id === s.id ? "sec-dragging" : ""} ${sectionDrop ? (drag?.error ? "drop-denied" : "sec-over") : ""}`}
            >
              <div
                className="nb-section-head"
                onPointerDown={(e) => onSectionPointerDown(e, s.id)}
                onClick={() => !suppressClick.current && setClosed((c) => (c.has(s.id) ? new Set([...c].filter((x) => x !== s.id)) : new Set([...c, s.id])))}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ kind: "section", id: s.id, x: e.clientX, y: e.clientY });
                }}
                title={t("nb.sec.dragHint")}
              >
                {isClosed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                {s.icon ? <span className="nb-sec-emoji">{s.icon}</span> : <Icon size={13} />}
                {renaming?.kind === "section" && renaming.id === s.id ? (
                  <input
                    className="nb-rename"
                    autoFocus
                    defaultValue={sectionName(s, t)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      setRenaming(null);
                      renameSection(s, e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <span className="nb-sec-name">{sectionName(s, t)}</span>
                )}
                <em>{count}</em>
                <span className="spacer" />
                <button
                  className="icon-btn"
                  title={t("nb.newFolder")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setClosed((c) => new Set([...c].filter((x) => x !== s.id)));
                    void onAdd({ type: "folder", section: s.id });
                  }}
                >
                  <FolderPlus size={13} />
                </button>
                <button
                  className="icon-btn"
                  title={s.builtin ? t(SECTION_NEW[s.builtin]) : t("nb.newNoteIn")}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (s.builtin) {
                      setClosed((c) => new Set([...c].filter((x) => x !== s.id)));
                      void onAdd({ type: SECTION_TYPE[s.builtin], section: s.id });
                    } else {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setMenu({ kind: "add", section: s.id, parent: "", x: r.left, y: r.bottom });
                    }
                  }}
                >
                  <Plus size={13} />
                </button>
                <button
                  className="icon-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setMenu({ kind: "section", id: s.id, x: r.left, y: r.bottom });
                  }}
                >
                  <MoreHorizontal size={13} />
                </button>
              </div>
              {!isClosed && (
                <div className="nb-section-body">
                  {rows.map(row)}
                  {all.length === 0 && !filterSet && (
                    <button
                      className="nb-section-empty"
                      onClick={(e) => {
                        if (s.builtin) void onAdd({ type: SECTION_TYPE[s.builtin], section: s.id });
                        else {
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setMenu({ kind: "add", section: s.id, parent: "", x: r.left, y: r.bottom });
                        }
                      }}
                    >
                      <Plus size={12} /> {s.builtin ? t(SECTION_NEW[s.builtin]) : t("nb.newNoteIn")}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filterSet && filterSet.size === 0 && <p className="muted small pad">{t("nb.filterNone")}</p>}
        {newGroup !== null ? (
          <input
            className="nb-new-group"
            autoFocus
            placeholder={t("nb.group.namePh")}
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value)}
            onBlur={() => addGroup(newGroup)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addGroup(newGroup);
              if (e.key === "Escape") setNewGroup(null);
            }}
          />
        ) : (
          !filterSet && (
            <button className="nb-add-group" onClick={() => setNewGroup("")}>
              <Plus size={12} /> {t("nb.group.new")}
            </button>
          )
        )}
        {hiddenOnes.length > 0 && !filterSet && (
          <div className="nb-hidden-secs muted small">
            <EyeOff size={11} /> {t("nb.sec.hidden")}
            {hiddenOnes.map((s) => (
              <button key={s.id} className="btn tiny ghost" title={t("nb.sec.show")} onClick={() => s.builtin && hideSection(s.builtin, false)}>
                {sectionName(s, t)}
              </button>
            ))}
          </div>
        )}
      </div>

      {menu && (
        <div className="menu nb-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} onMouseLeave={closeMenu}>
          {menu.kind === "add" &&
            [...NOTE_TYPES, { type: "folder" as AddKind, label: "nb.newFolder" as TKey }].map((x) => (
              <button
                key={x.type}
                onClick={() => {
                  closeMenu();
                  if (menu.parent) expand(menu.parent);
                  void onAdd({ type: x.type, parent: menu.parent || undefined, section: menu.section });
                }}
              >
                {t(x.label)}
              </button>
            ))}
          {menuItem && <ItemMenu p={menuItem} model={model} t={t} close={closeMenu} props={props} onRename={() => setRenaming({ kind: "item", id: menuItem.id })} expand={expand} />}
          {menuSection && (
            <>
              <button onClick={() => (closeMenu(), void onAdd({ type: "folder", section: menuSection.id }))}>{t("nb.newFolder")}</button>
              <button onClick={() => (closeMenu(), setRenaming({ kind: "section", id: menuSection.id }))}>{t("common.rename")}</button>
              {menuSection.builtin && project.nbNames?.[menuSection.builtin] && (
                <button onClick={() => (closeMenu(), renameSection(menuSection, ""))}>{t("nb.sec.resetName")}</button>
              )}
              {menuSection.builtin ? (
                <button onClick={() => (closeMenu(), hideSection(menuSection.builtin!, true))}>{t("nb.sec.hide")}</button>
              ) : (
                <button className="danger" onClick={() => (closeMenu(), void removeGroup(menuSection))}>
                  {t("nb.group.delete")}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {drag && (
        <div className={`nb-drag-ghost ${drag.error ? "denied" : ""} ${drag.proj ? "to-project" : ""}`} style={{ left: drag.x + 14, top: drag.y + 10 }}>
          <span>{drag.label}</span>
          {drag.error && <em>{t(drag.error as TKey)}</em>}
          {drag.proj && <em>{t("nb.drop.toProject")}</em>}
        </div>
      )}
    </aside>
  );
}

function countNotes(nodes: NbNode[]): number {
  return nodes.reduce((n, c) => n + c.count + (c.page.type === "folder" ? 0 : 1), 0);
}

function ItemMenu({
  p,
  model,
  t,
  close,
  props,
  onRename,
  expand,
}: {
  p: NotePage;
  model: NbModel;
  t: (k: TKey, v?: Record<string, string | number>) => string;
  close: () => void;
  props: Props;
  onRename: () => void;
  expand: (id: string) => void;
}) {
  const sec = model.sectionOf(p.id);
  const builtin = isBuiltin(sec) ? sec : null;
  if (p.type === "folder") {
    const types = builtin ? NOTE_TYPES.filter((x) => x.type === SECTION_TYPE[builtin]) : NOTE_TYPES;
    return (
      <>
        {types.map((x) => (
          <button key={x.type} onClick={() => (close(), expand(p.id), void props.onAdd({ type: x.type, parent: p.id }))}>
            {t(x.label)}
          </button>
        ))}
        <button onClick={() => (close(), expand(p.id), void props.onAdd({ type: "folder", parent: p.id }))}>{t("nb.newSubfolder")}</button>
        <button onClick={() => (close(), onRename())}>{t("common.rename")}</button>
        <div className="menu-sub">
          <span className="menu-sub-title">
            <ArrowDownAZ size={12} /> {t("nb.sort.title")}
          </span>
          {(["manual", "name", "updated", "date"] as const).map((m) => (
            <button key={m} className={(p.sort ?? "manual") === m ? "on" : ""} onClick={() => (close(), void props.onSaveMany([{ ...p, sort: m === "manual" ? undefined : m }]))}>
              {t(`nb.sort.${m}` as TKey)}
            </button>
          ))}
        </div>
        <button onClick={() => (close(), props.onMoveDialog([p.id]))}>{t("nb.moveTo")}</button>
        <button className="danger" onClick={() => (close(), props.onRemoveFolder(p.id, false))}>
          {t("nb.deleteFolder")}
        </button>
        <button className="danger" onClick={() => (close(), props.onRemoveFolder(p.id, true))}>
          {t("nb.deleteFolderAll")}
        </button>
      </>
    );
  }
  return (
    <>
      <button onClick={() => (close(), expand(p.id), void props.onAdd({ parent: p.id, type: "page" }))}>{t("nb.newSubpage")}</button>
      <button onClick={() => (close(), expand(p.id), void props.onAdd({ parent: p.id, type: "experiment" }))}>{t("exp.newChild")}</button>
      <button onClick={() => (close(), expand(p.id), void props.onAdd({ parent: p.id, type: "meeting" }))}>{t("meet.newChild")}</button>
      {props.onOpenWindow && <button onClick={() => (close(), props.onOpenWindow!(p.id))}>{t("nb.openWindow")}</button>}
      <button onClick={() => (close(), props.onDuplicate(p.id))}>{t("nb.duplicate")}</button>
      <button onClick={() => (close(), props.onMoveDialog([p.id]))}>{t("nb.moveTo")}</button>
      <button className="danger" onClick={() => (close(), props.onRemove(p.id))}>
        {t("common.delete")}
      </button>
    </>
  );
}
