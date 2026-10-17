// The notebook's left-hand tree: categories (the built-in 页面 / 实验 / 会议 and custom ones),
// folders inside them, and where every note shows up.
//
// Rules
// - A built-in category holds notes of its own type, plus folders (which in turn only hold that
//   type). A custom category holds anything.
// - A note sits under its `parent` when the category allows it there (in a built-in category the
//   parent must be a folder or a note of the same type); otherwise it shows at the top of the
//   built-in category for its type. That keeps older files (an experiment created under a page)
//   where they always were.
// - Only top-level items carry `section`; everything below inherits its parent's category.
import type { NbGroup, NbSection, NotePage, NoteType, Project } from "./types";

export const BUILTIN: NbSection[] = ["pages", "experiments", "meetings"];
export const SECTION_TYPE: Record<NbSection, NoteType> = { pages: "page", experiments: "experiment", meetings: "meeting" };
export const isBuiltin = (id: string): id is NbSection => (BUILTIN as string[]).includes(id);
/** The built-in category a type of note belongs to (folders default to 页面). */
export const typeSection = (type: NotePage["type"]): NbSection => (type === "experiment" ? "experiments" : type === "meeting" ? "meetings" : "pages");

export interface SectionInfo {
  id: string;
  builtin: NbSection | null;
  /** Own name ("" = the built-in one's default name). */
  name: string;
  icon?: string;
  hidden: boolean;
}

/** Categories in the user's order (missing ones appended). */
export function sectionList(project: Project): SectionInfo[] {
  const groups: NbGroup[] = project.nbGroups ?? [];
  const all: SectionInfo[] = [
    ...BUILTIN.map((b) => ({ id: b, builtin: b, name: project.nbNames?.[b] ?? "", hidden: (project.nbHidden ?? []).includes(b) })),
    ...groups.map((g) => ({ id: g.id, builtin: null, name: g.name, icon: g.icon, hidden: false })),
  ];
  const order = (project.nbSections ?? []).filter((id) => all.some((s) => s.id === id));
  return [...order.map((id) => all.find((s) => s.id === id)!), ...all.filter((s) => !order.includes(s.id))];
}

/** Can this item stand in this category at all (by type)? */
export function fitsSection(p: Pick<NotePage, "type">, sectionId: string): boolean {
  if (!isBuiltin(sectionId)) return true;
  return p.type === "folder" || SECTION_TYPE[sectionId] === p.type;
}

export interface NbNode {
  page: NotePage;
  depth: number;
  children: NbNode[];
  /** Notes (not folders) underneath, for folders. */
  count: number;
}

export interface NbModel {
  /** Top-level nodes per category id. */
  roots: Map<string, NbNode[]>;
  sectionOf: (id: string) => string;
  /** The parent the item is shown under ("" = top of its category). */
  shownParent: (id: string) => string;
  byId: Map<string, NotePage>;
}

const dateOf = (p: NotePage) => p.meet?.date || p.exp?.date || p.createdAt.slice(0, 10);

function sortItems(list: NotePage[], mode: NotePage["sort"] | undefined): NotePage[] {
  const byOrder = (a: NotePage, b: NotePage) => a.order - b.order || a.createdAt.localeCompare(b.createdAt);
  if (!mode || mode === "manual") return list.sort(byOrder);
  const folderFirst = (a: NotePage, b: NotePage) => Number(b.type === "folder") - Number(a.type === "folder");
  if (mode === "name") return list.sort((a, b) => folderFirst(a, b) || (a.title || "").localeCompare(b.title || "") || byOrder(a, b));
  if (mode === "updated") return list.sort((a, b) => folderFirst(a, b) || b.updatedAt.localeCompare(a.updatedAt));
  return list.sort((a, b) => folderFirst(a, b) || dateOf(b).localeCompare(dateOf(a)) || byOrder(a, b));
}

export function buildModel(pages: NotePage[], project: Project): NbModel {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const valid = new Set(sectionList(project).map((s) => s.id));
  const memoSection = new Map<string, string>();
  const memoParent = new Map<string, string>();

  const allowedUnder = (p: NotePage, par: NotePage, parSection: string) => {
    if (!isBuiltin(parSection)) return true;
    return fitsSection(p, parSection) && (par.type === "folder" || par.type === p.type);
  };

  const resolve = (p: NotePage, seen: Set<string>): void => {
    if (memoSection.has(p.id)) return;
    const par = p.parent && p.parent !== p.id ? byId.get(p.parent) : undefined;
    if (par && !seen.has(par.id)) {
      seen.add(p.id);
      resolve(par, seen);
      const ps = memoSection.get(par.id)!;
      if (allowedUnder(p, par, ps)) {
        memoSection.set(p.id, ps);
        memoParent.set(p.id, par.id);
        return;
      }
    }
    const own = p.section && valid.has(p.section) && fitsSection(p, p.section) ? p.section : typeSection(p.type);
    memoSection.set(p.id, own);
    memoParent.set(p.id, "");
  };
  for (const p of pages) resolve(p, new Set([p.id]));

  const kids = new Map<string, NotePage[]>();
  for (const p of pages) {
    const par = memoParent.get(p.id) ?? "";
    const key = par || `#${memoSection.get(p.id)}`;
    const list = kids.get(key) ?? [];
    list.push(p);
    kids.set(key, list);
  }
  const make = (key: string, depth: number, mode: NotePage["sort"] | undefined, seen: Set<string>): NbNode[] =>
    sortItems([...(kids.get(key) ?? [])], mode)
      .filter((p) => !seen.has(p.id) && (seen.add(p.id), true))
      .map((p) => {
        const children = make(p.id, depth + 1, p.type === "folder" ? p.sort : undefined, seen);
        const count = children.reduce((n, c) => n + c.count + (c.page.type === "folder" ? 0 : 1), 0);
        return { page: p, depth, children, count };
      });
  const roots = new Map<string, NbNode[]>();
  const seen = new Set<string>();
  for (const s of valid) roots.set(s, make(`#${s}`, 0, undefined, seen));
  return {
    roots,
    sectionOf: (id) => memoSection.get(id) ?? "pages",
    shownParent: (id) => memoParent.get(id) ?? "",
    byId,
  };
}

/** Rows as shown (collapsed folders / pages hide their children). */
export function visibleNodes(nodes: NbNode[], collapsed: Set<string>, filter?: Set<string>): NbNode[] {
  const out: NbNode[] = [];
  const walk = (ns: NbNode[]) => {
    for (const n of ns) {
      if (filter && !filter.has(n.page.id)) continue;
      out.push(n);
      if (filter || !collapsed.has(n.page.id)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** Ids matching a title filter, plus everything above them (so the path stays visible). */
export function filterIds(pages: NotePage[], model: NbModel, text: string): Set<string> | undefined {
  const q = text.trim().toLowerCase();
  if (!q) return undefined;
  const out = new Set<string>();
  for (const p of pages) {
    if (!(p.title || "").toLowerCase().includes(q)) continue;
    let id = p.id;
    const guard = new Set<string>();
    while (id && !guard.has(id)) {
      guard.add(id);
      out.add(id);
      id = model.shownParent(id);
    }
  }
  return out;
}

/** The item and everything filed under it (by `parent`). */
export function subtree(pages: NotePage[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const p of pages) if (p.parent === out[i] && !out.includes(p.id)) out.push(p.id);
  return out;
}

export type DropTarget = { kind: "into" | "before" | "after"; id: string } | { kind: "section"; section: string };

/** Why a drop isn't allowed (an i18n key), or the pages to save to carry it out. */
export function planMove(pages: NotePage[], project: Project, ids: string[], target: DropTarget): { error: string } | { changed: NotePage[] } {
  const model = buildModel(pages, project);
  const moving = ids.map((id) => model.byId.get(id)).filter((p): p is NotePage => !!p);
  if (!moving.length) return { changed: [] };
  let parent: string;
  let section: string;
  let anchor: { id: string; after: boolean } | null = null;
  if (target.kind === "section") {
    parent = "";
    section = target.section;
  } else {
    const t = model.byId.get(target.id);
    if (!t) return { changed: [] };
    if (target.kind === "into") {
      parent = t.id;
      section = model.sectionOf(t.id);
    } else {
      parent = model.shownParent(t.id);
      section = model.sectionOf(t.id);
      anchor = { id: t.id, after: target.kind === "after" };
    }
  }
  const parentPage = parent ? model.byId.get(parent) : undefined;
  for (const m of moving) {
    const tree = subtree(pages, m.id);
    if (parent && tree.includes(parent)) return { error: "nb.drop.intoItself" };
    if (anchor && tree.includes(anchor.id) && anchor.id !== m.id) return { error: "nb.drop.intoItself" };
    if (isBuiltin(section)) {
      if (!fitsSection(m, section)) return { error: "nb.drop.wrongType" };
      if (parentPage && parentPage.type !== "folder" && parentPage.type !== m.type) return { error: "nb.drop.wrongType" };
      // A folder going into a built-in category: everything in it must be of that type.
      if (m.type === "folder" && tree.some((id) => !fitsSection(model.byId.get(id)!, section))) return { error: "nb.drop.folderMixed" };
    }
  }
  const movingIds = new Set(moving.map((m) => m.id));
  const siblings = pages
    .filter((p) => !movingIds.has(p.id) && model.shownParent(p.id) === parent && (parent || model.sectionOf(p.id) === section))
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
  let index = siblings.length;
  if (anchor) {
    const i = siblings.findIndex((s) => s.id === anchor!.id);
    if (i >= 0) index = i + (anchor.after ? 1 : 0);
  }
  const placed: NotePage[] = moving.map((m) => ({ ...m, parent, section: parent || section === typeSection(m.type) ? undefined : section }));
  const list = [...siblings.slice(0, index), ...placed, ...siblings.slice(index)];
  const changed = list
    .map((p, i) => ({ ...p, order: i * 10 }))
    .filter((p) => {
      const old = model.byId.get(p.id)!;
      return old.order !== p.order || old.parent !== p.parent || (old.section ?? "") !== (p.section ?? "");
    });
  return { changed };
}

/** Number of notes (not folders) in a set of items and their contents. */
export function noteCount(pages: NotePage[], ids: string[]): number {
  const all = new Set(ids.flatMap((id) => subtree(pages, id)));
  return pages.filter((p) => all.has(p.id) && p.type !== "folder").length;
}

/** The node for an item (with what's shown under it). */
export function findNode(model: NbModel, id: string): NbNode | null {
  const walk = (ns: NbNode[]): NbNode | null => {
    for (const n of ns) {
      if (n.page.id === id) return n;
      const f = walk(n.children);
      if (f) return f;
    }
    return null;
  };
  for (const ns of model.roots.values()) {
    const f = walk(ns);
    if (f) return f;
  }
  return null;
}

/** "Experiments / Ablations / October": the category and folders above an item. */
export function pathOf(model: NbModel, id: string, sectionLabel: (sectionId: string) => string): string[] {
  const out: string[] = [];
  let cur = model.shownParent(id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.unshift(model.byId.get(cur)?.title || "…");
    cur = model.shownParent(cur);
  }
  out.unshift(sectionLabel(model.sectionOf(id)));
  return out;
}
