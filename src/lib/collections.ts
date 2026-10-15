// Library collections as a tree: library/collections.json stays a flat list, each collection
// may name a parent (sub-collections, any depth) and an order among its siblings.
import type { Collection } from "./types";

export interface CollNode {
  c: Collection;
  depth: number;
  children: CollNode[];
}

/** collections.json → list; parents that don't exist or loop are dropped (the collection goes to the top). */
export function parseCollections(raw: string): Collection[] {
  let list: Collection[] = [];
  try {
    const v = JSON.parse(raw);
    list = Array.isArray(v) ? v.filter((c) => c && typeof c.id === "string" && typeof c.name === "string") : [];
  } catch {
    return [];
  }
  const byId = new Map(list.map((c) => [c.id, c]));
  return list.map((c) => {
    const out: Collection = { ...c };
    if (typeof out.parent !== "string" || !byId.has(out.parent) || loops(byId, c.id)) delete out.parent;
    if (typeof out.order !== "number") delete out.order;
    if (!Array.isArray(out.paperOrder)) delete out.paperOrder;
    return out;
  });
}

function loops(byId: Map<string, Collection>, id: string): boolean {
  const seen = new Set<string>([id]);
  let cur = byId.get(id)?.parent;
  while (cur) {
    if (seen.has(cur)) return true;
    seen.add(cur);
    cur = byId.get(cur)?.parent;
  }
  return false;
}

const siblingSort = (list: Collection[]) => (a: Collection, b: Collection) =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || list.indexOf(a) - list.indexOf(b);

/** Children of a collection ("" = top level), in sidebar order. */
export function childrenOf(cols: Collection[], parent: string): Collection[] {
  return cols.filter((c) => (c.parent ?? "") === parent).sort(siblingSort(cols));
}

export function collectionTree(cols: Collection[]): CollNode[] {
  const build = (parent: string, depth: number): CollNode[] =>
    childrenOf(cols, parent).map((c) => ({ c, depth, children: build(c.id, depth + 1) }));
  return build("", 0);
}

/** Rows the sidebar shows (children of closed collections hidden). */
export function visibleRows(nodes: CollNode[], closed: Set<string>): CollNode[] {
  const out: CollNode[] = [];
  const walk = (ns: CollNode[]) => {
    for (const n of ns) {
      out.push(n);
      if (!closed.has(n.c.id)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** The collection and everything under it. */
export function descendantIds(cols: Collection[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const c of cols) if (c.parent === out[i] && !out.includes(c.id)) out.push(c.id);
  return out;
}

/** "Robotics / Grasping / Tactile". */
export function collectionPath(cols: Collection[], id: string, sep = " / "): string {
  const names: string[] = [];
  const seen = new Set<string>();
  let cur = cols.find((c) => c.id === id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    names.unshift(cur.name);
    cur = cur.parent ? cols.find((c) => c.id === cur!.parent) : undefined;
  }
  return names.join(sep);
}

/** The top-level collection a collection sits under (itself when it is top-level). */
export function rootOf(cols: Collection[], id: string): string {
  let cur = cols.find((c) => c.id === id);
  const seen = new Set<string>();
  while (cur?.parent && !seen.has(cur.id)) {
    seen.add(cur.id);
    const up = cols.find((c) => c.id === cur!.parent);
    if (!up) break;
    cur = up;
  }
  return cur?.id ?? id;
}

/**
 * Move a collection: into `parent` ("" = top level), before `before` (a sibling id) or at the end.
 * Refuses (returns the list unchanged) to move a collection into itself or its own sub-collections.
 */
export function moveCollection(cols: Collection[], id: string, parent: string, before?: string): Collection[] {
  if (parent && descendantIds(cols, id).includes(parent)) return cols;
  const moving = cols.find((c) => c.id === id);
  if (!moving) return cols;
  const siblings = childrenOf(cols, parent).filter((c) => c.id !== id);
  let at = before ? siblings.findIndex((c) => c.id === before) : -1;
  if (at < 0) at = siblings.length;
  siblings.splice(at, 0, moving);
  const order = new Map(siblings.map((c, i) => [c.id, i * 10]));
  return cols.map((c) => {
    if (!order.has(c.id)) return c;
    const next: Collection = { ...c, order: order.get(c.id) };
    if (c.id === id) {
      if (parent) next.parent = parent;
      else delete next.parent;
    }
    return next;
  });
}

/** Every level sorted by name. */
export function sortCollectionsByName(cols: Collection[], locale?: string): Collection[] {
  const order = new Map<string, number>();
  const parents = new Set(["", ...cols.map((c) => c.id)]);
  for (const p of parents) {
    childrenOf(cols, p)
      .sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }))
      .forEach((c, i) => order.set(c.id, i * 10));
  }
  return cols.map((c) => ({ ...c, order: order.get(c.id) ?? c.order }));
}
