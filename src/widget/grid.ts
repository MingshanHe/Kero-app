// A small 12-column grid layout with vertical compaction, enough for the
// desktop overview's panels (drag to move, drag the corner to resize).

export type PanelType = "schedule" | "tasks" | "deadlines" | "note" | "mail" | "reading";

export interface Item {
  i: string;
  type: PanelType;
  x: number;
  y: number;
  w: number;
  h: number;
  collapsed?: boolean;
}

export const COLS = 12;
export const ROW_H = 34;
export const GAP = 10;

export const PANEL_TYPES: PanelType[] = ["schedule", "tasks", "deadlines", "note", "mail", "reading"];

export const MIN_SIZE: Record<PanelType, { w: number; h: number }> = {
  schedule: { w: 3, h: 3 },
  tasks: { w: 3, h: 3 },
  deadlines: { w: 3, h: 2 },
  note: { w: 3, h: 2 },
  mail: { w: 3, h: 2 },
  reading: { w: 3, h: 2 },
};

export const DEFAULT_SIZE: Record<PanelType, { w: number; h: number }> = {
  schedule: { w: 6, h: 6 },
  tasks: { w: 6, h: 6 },
  deadlines: { w: 4, h: 4 },
  note: { w: 8, h: 4 },
  mail: { w: 6, h: 4 },
  reading: { w: 6, h: 4 },
};

export const DEFAULT_LAYOUT: Item[] = [
  { i: "schedule", type: "schedule", x: 0, y: 0, w: 6, h: 6 },
  { i: "tasks", type: "tasks", x: 6, y: 0, w: 6, h: 6 },
  { i: "deadlines", type: "deadlines", x: 0, y: 6, w: 4, h: 4 },
  { i: "note", type: "note", x: 4, y: 6, w: 8, h: 4 },
  { i: "mail", type: "mail", x: 0, y: 10, w: 6, h: 4 },
  { i: "reading", type: "reading", x: 6, y: 10, w: 6, h: 4 },
];

export const effH = (it: Item) => (it.collapsed ? 1 : it.h);

export function collides(a: Item, b: Item): boolean {
  return a.i !== b.i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + effH(b) && b.y < a.y + effH(a);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Resolve overlaps and float every panel up as far as it goes. `pinned` keeps
 * its position (the one being dragged); the others make room around it.
 */
export function compact(items: Item[], pinned?: string): Item[] {
  const sorted = [...items].sort((a, b) => {
    if (a.i === pinned) return -1;
    if (b.i === pinned) return 1;
    return a.y - b.y || a.x - b.x;
  });
  const placed: Item[] = [];
  for (const it of sorted) {
    const w = clamp(it.w, 1, COLS);
    const n: Item = { ...it, w, x: clamp(it.x, 0, COLS - w), y: Math.max(0, it.y) };
    if (n.i !== pinned) {
      while (n.y > 0 && !placed.some((p) => collides({ ...n, y: n.y - 1 }, p))) n.y--;
    }
    while (placed.some((p) => collides(n, p))) n.y++;
    placed.push(n);
  }
  // Keep the original order for stable rendering.
  return items.map((it) => placed.find((p) => p.i === it.i)!);
}

/** Validate a layout loaded from the config; fall back to the default. */
export function loadLayout(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return DEFAULT_LAYOUT;
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const type = o.type as PanelType;
    const i = typeof o.i === "string" ? o.i : "";
    if (!PANEL_TYPES.includes(type) || !i || seen.has(i)) continue;
    seen.add(i);
    const min = MIN_SIZE[type];
    items.push({
      i,
      type,
      x: Number(o.x) || 0,
      y: Number(o.y) || 0,
      w: Math.max(min.w, Number(o.w) || DEFAULT_SIZE[type].w),
      h: Math.max(min.h, Number(o.h) || DEFAULT_SIZE[type].h),
      collapsed: !!o.collapsed,
    });
  }
  return items.length ? compact(items) : DEFAULT_LAYOUT;
}

/** Bottom row of the layout, in grid rows. */
export const layoutRows = (items: Item[]) => items.reduce((m, it) => Math.max(m, it.y + effH(it)), 0);

/** Pixel box of a grid item. */
export function boxOf(it: Item, colW: number) {
  const h = effH(it);
  return {
    left: it.x * (colW + GAP),
    top: it.y * (ROW_H + GAP),
    width: it.w * colW + (it.w - 1) * GAP,
    height: h * ROW_H + (h - 1) * GAP,
  };
}
