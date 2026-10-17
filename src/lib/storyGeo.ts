// Where the research story's arrows go: which side of a box they leave and enter, spreading
// several arrows along one side, and the path (rounded right angles, a curve or a straight line)
// that keeps clear of the boxes in between.
import type { StoryEdge, StoryGraph, StorySide } from "./types";

export interface Pt {
  x: number;
  y: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DIR: Record<StorySide, Pt> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
const horizontal = (s: StorySide) => s === "left" || s === "right";
const center = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Sides facing each other, by which gap between the boxes is bigger. */
export function autoSides(a: Box, b: Box): [StorySide, StorySide] {
  const ca = center(a);
  const cb = center(b);
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (gapX >= gapY) return cb.x >= ca.x ? ["right", "left"] : ["left", "right"];
  return cb.y >= ca.y ? ["bottom", "top"] : ["top", "bottom"];
}

/** A point on a side, `f` of the way along it (0 … 1). */
export function sidePoint(b: Box, s: StorySide, f = 0.5): Pt {
  if (s === "top") return { x: b.x + b.w * f, y: b.y };
  if (s === "bottom") return { x: b.x + b.w * f, y: b.y + b.h };
  if (s === "left") return { x: b.x, y: b.y + b.h * f };
  return { x: b.x + b.w, y: b.y + b.h * f };
}

/** The side of a box nearest to a point (where an arrow was dropped). */
export function nearestSide(b: Box, p: Pt): StorySide {
  const d: [StorySide, number][] = [
    ["top", Math.abs(p.y - b.y)],
    ["bottom", Math.abs(p.y - (b.y + b.h))],
    ["left", Math.abs(p.x - b.x)],
    ["right", Math.abs(p.x - (b.x + b.w))],
  ];
  return d.sort((a, c) => a[1] - c[1])[0][0];
}

function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    out.push(p);
    // Drop the middle one of three points on a line.
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      if ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5)) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}

/** Right-angled route between two side points, with a short straight piece out of / into each box. */
export function orthRoute(P: Pt, sP: StorySide, Q: Pt, sQ: StorySide, stub = 18, shift = 0): Pt[] {
  const p1 = { x: P.x + DIR[sP].x * stub, y: P.y + DIR[sP].y * stub };
  const q1 = { x: Q.x + DIR[sQ].x * stub, y: Q.y + DIR[sQ].y * stub };
  let mid: Pt[];
  if (horizontal(sP) && horizontal(sQ)) {
    const mx = (p1.x + q1.x) / 2 + shift;
    mid = [
      { x: mx, y: p1.y },
      { x: mx, y: q1.y },
    ];
  } else if (!horizontal(sP) && !horizontal(sQ)) {
    const my = (p1.y + q1.y) / 2 + shift;
    mid = [
      { x: p1.x, y: my },
      { x: q1.x, y: my },
    ];
  } else if (horizontal(sP)) mid = [{ x: q1.x, y: p1.y }];
  else mid = [{ x: p1.x, y: q1.y }];
  return simplify([P, p1, ...mid, q1, Q]);
}

function segHitsBox(a: Pt, b: Pt, r: Box): boolean {
  // Axis-aligned segments only (the right-angled routes).
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
}

/** Does a route run along (on top of) a piece of another one? */
function overlapsAny(pts: Pt[], placed: Pt[][]): boolean {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    for (const r of placed)
      for (let j = 1; j < r.length; j++) {
        const c = r[j - 1];
        const d = r[j];
        if (Math.abs(a.y - b.y) < 0.5 && Math.abs(c.y - d.y) < 0.5 && Math.abs(a.y - c.y) < 3) {
          const o = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
          if (o > 12) return true;
        }
        if (Math.abs(a.x - b.x) < 0.5 && Math.abs(c.x - d.x) < 0.5 && Math.abs(a.x - c.x) < 3) {
          const o = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
          if (o > 12) return true;
        }
      }
  }
  return false;
}

export function routeHits(pts: Pt[], boxes: Box[]): boolean {
  for (let i = 1; i < pts.length; i++) for (const b of boxes) if (segHitsBox(pts[i - 1], pts[i], b)) return true;
  return false;
}

const grow = (b: Box, m: number): Box => ({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m });

/** Around the top or the bottom of everything in between (when the direct way is blocked). */
function detour(a: Box, b: Box, over: boolean, others: Box[]): { pts: Pt[]; sP: StorySide; sQ: StorySide } {
  const sP: StorySide = over ? "top" : "bottom";
  const P = sidePoint(a, sP);
  const Q = sidePoint(b, sP);
  const x0 = Math.min(P.x, Q.x);
  const x1 = Math.max(P.x, Q.x);
  const between = others.filter((o) => o.x + o.w > x0 && o.x < x1);
  const y = over ? Math.min(a.y, b.y, ...between.map((o) => o.y)) - 22 : Math.max(a.y + a.h, b.y + b.h, ...between.map((o) => o.y + o.h)) + 22;
  return { pts: simplify([P, { x: P.x, y }, { x: Q.x, y }, Q]), sP, sQ: sP };
}

export interface EdgeGeo {
  e: StoryEdge;
  /** SVG path. */
  d: string;
  /** Where the label goes. */
  mid: Pt;
  P: Pt;
  Q: Pt;
}

function roundedPath(pts: Pt[], r = 9): string {
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1];
    const p = pts[i];
    const p2 = pts[i + 1];
    const l1 = Math.hypot(p.x - p0.x, p.y - p0.y);
    const l2 = Math.hypot(p2.x - p.x, p2.y - p.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const a = { x: p.x + ((p0.x - p.x) / (l1 || 1)) * rr, y: p.y + ((p0.y - p.y) / (l1 || 1)) * rr };
    const b = { x: p.x + ((p2.x - p.x) / (l2 || 1)) * rr, y: p.y + ((p2.y - p.y) / (l2 || 1)) * rr };
    d += ` L${a.x},${a.y} Q${p.x},${p.y} ${b.x},${b.y}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last.x},${last.y}`;
}

function midOf(pts: Pt[]): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let half = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (half <= l) {
      const f = l ? half / l : 0;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f };
    }
    half -= l;
  }
  return pts[0];
}

/** Paths for all arrows. Arrows sharing a side of a box are spread along it. */
export function layoutEdges(g: StoryGraph, boxOf: (id: string) => Box | null): EdgeGeo[] {
  const mode = g.line ?? "orth";
  const boxes = new Map<string, Box>();
  for (const n of g.nodes) {
    const b = boxOf(n.id);
    if (b) boxes.set(n.id, b);
  }
  // 1. Sides (and fixed routes for detours).
  type Plan = { e: StoryEdge; a: Box; b: Box; sP: StorySide; sQ: StorySide; detour: Pt[] | null };
  const plans: Plan[] = [];
  for (const e of g.edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b || e.from === e.to) continue;
    const others = [...boxes.entries()].filter(([id]) => id !== e.from && id !== e.to).map(([, x]) => grow(x, 6));
    const [sP0, sQ0] = autoSides(a, b);
    // Sides the user picked are kept unless that way would run through a box (its own two included:
    // e.g. leaving at the bottom for a box above); then it's routed as if no side had been picked.
    if (e.fromSide || e.toSide) {
      const fs = e.fromSide ?? sP0;
      const ts = e.toSide ?? sQ0;
      const r = orthRoute(sidePoint(a, fs), fs, sidePoint(b, ts), ts);
      if (mode !== "orth" || !routeHits(r, [...others, grow(a, -2), grow(b, -2)])) {
        plans.push({ e, a, b, sP: fs, sQ: ts, detour: null });
        continue;
      }
    }
    const sP = sP0;
    const sQ = sQ0;
    if (mode === "orth") {
      const direct = orthRoute(sidePoint(a, sP), sP, sidePoint(b, sQ), sQ);
      if (routeHits(direct, others)) {
        // Try the other pair of facing sides (e.g. bottom → top through the gap between rows) …
        const ca = center(a);
        const cb = center(b);
        const alt: [StorySide, StorySide] = horizontal(sP) ? (cb.y >= ca.y ? ["bottom", "top"] : ["top", "bottom"]) : cb.x >= ca.x ? ["right", "left"] : ["left", "right"];
        const altRoute = orthRoute(sidePoint(a, alt[0]), alt[0], sidePoint(b, alt[1]), alt[1]);
        if (!routeHits(altRoute, others)) {
          plans.push({ e, a, b, sP: alt[0], sQ: alt[1], detour: null });
          continue;
        }
        // … then around the top or the bottom of everything in between.
        const over = detour(a, b, true, others);
        const under = detour(a, b, false, others);
        const pick = !routeHits(over.pts, others) ? over : !routeHits(under.pts, others) ? under : null;
        if (pick) {
          plans.push({ e, a, b, sP: pick.sP, sQ: pick.sQ, detour: pick.pts });
          continue;
        }
      }
    }
    plans.push({ e, a, b, sP, sQ, detour: null });
  }
  // 2. Spread arrows that share a side of a box, ordered by where the other end is.
  const slots = new Map<string, { key: string; along: number }[]>();
  const add = (node: string, side: StorySide, key: string, other: Box) => {
    const k = `${node}|${side}`;
    const c = center(other);
    const list = slots.get(k) ?? [];
    list.push({ key, along: horizontal(side) ? c.y : c.x });
    slots.set(k, list);
  };
  for (const p of plans) {
    add(p.e.from, p.sP, `${p.e.id}|from`, p.b);
    add(p.e.to, p.sQ, `${p.e.id}|to`, p.a);
  }
  const frac = new Map<string, number>();
  for (const list of slots.values()) {
    list.sort((x, y) => x.along - y.along);
    list.forEach((s, i) => frac.set(s.key, (i + 1) / (list.length + 1)));
  }
  // 3. Paths (right-angled ones that would run along another are shifted a little).
  const placed: Pt[][] = [];
  return plans.map((p) => {
    const P = sidePoint(p.a, p.sP, frac.get(`${p.e.id}|from`) ?? 0.5);
    const Q = sidePoint(p.b, p.sQ, frac.get(`${p.e.id}|to`) ?? 0.5);
    if (mode === "straight") return { e: p.e, d: `M${P.x},${P.y} L${Q.x},${Q.y}`, mid: { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 }, P, Q };
    if (mode === "curve") {
      const k = Math.max(40, Math.hypot(Q.x - P.x, Q.y - P.y) * 0.35);
      const c1 = { x: P.x + DIR[p.sP].x * k, y: P.y + DIR[p.sP].y * k };
      const c2 = { x: Q.x + DIR[p.sQ].x * k, y: Q.y + DIR[p.sQ].y * k };
      const mid = { x: 0.125 * P.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * Q.x, y: 0.125 * P.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * Q.y };
      return { e: p.e, d: `M${P.x},${P.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${Q.x},${Q.y}`, mid, P, Q };
    }
    let pts: Pt[] = [];
    for (const shift of [0, 8, -8, 16, -16]) {
      if (p.detour) {
        // Keep the detour's height, move its ends to the spread points.
        const y = p.detour[1].y + (p.sP === "top" ? -Math.abs(shift) : Math.abs(shift));
        pts = simplify([P, { x: P.x, y }, { x: Q.x, y }, Q]);
      } else pts = orthRoute(P, p.sP, Q, p.sQ, 18, shift);
      if (!overlapsAny(pts, placed)) break;
    }
    placed.push(pts);
    return { e: p.e, d: roundedPath(pts), mid: midOf(pts), P, Q };
  });
}

/** Boxes in columns by how far along the arrows they are (left to right), keeping their vertical order. */
export function autoLayout(g: StoryGraph, sizeOf: (id: string) => { w: number; h: number }): StoryGraph {
  const ids = g.nodes.map((n) => n.id);
  const has = new Set(ids);
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of g.edges) if (has.has(e.from) && has.has(e.to) && e.from !== e.to) out.get(e.from)!.push(e.to);
  // Drop arrows that close a loop (found depth-first, starting from the left-most boxes), so the
  // rest can be put in columns; then each box goes one column right of its furthest predecessor.
  const order = [...g.nodes].sort((a, b) => a.x - b.x || a.y - b.y).map((n) => n.id);
  const state = new Map<string, 0 | 1 | 2>();
  const finish: string[] = [];
  const keep = new Map<string, string[]>(ids.map((id) => [id, []]));
  const visit = (id: string) => {
    state.set(id, 1);
    for (const to of out.get(id)!) {
      const st = state.get(to) ?? 0;
      if (st === 1) continue; // back to a box on the current path: a loop
      keep.get(id)!.push(to);
      if (st === 0) visit(to);
    }
    state.set(id, 2);
    finish.push(id);
  };
  for (const id of order) if (!state.get(id)) visit(id);
  const rank = new Map(ids.map((id) => [id, 0]));
  for (const id of finish.reverse()) for (const to of keep.get(id)!) rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1));
  const cols = new Map<number, typeof g.nodes>();
  for (const n of g.nodes) {
    const r = rank.get(n.id)!;
    cols.set(r, [...(cols.get(r) ?? []), n]);
  }
  const tallest = Math.max(1, ...[...cols.values()].map((c) => c.length));
  const maxRank = Math.max(0, ...cols.keys());
  // A long chain wraps into rows of four columns (like the template) instead of one wide line.
  const perRow = maxRank >= 5 && tallest <= 2 ? 4 : maxRank + 1;
  const gap = 40;
  const full = Math.max(...[...cols.values()].map((list) => list.reduce((s, n) => s + sizeOf(n.id).h, 0) + gap * (list.length - 1)), tallest * 110 + gap * (tallest - 1));
  const pos = new Map<string, Pt>();
  for (const [r, list] of cols) {
    list.sort((a, b) => a.y - b.y || a.x - b.x);
    const heights = list.map((n) => sizeOf(n.id).h);
    const total = heights.reduce((s, h) => s + h, 0) + gap * (list.length - 1);
    const row = Math.floor(r / perRow);
    let y = row * (full + 80) + Math.max(0, (full - total) / 2);
    list.forEach((n, i) => {
      pos.set(n.id, { x: (r % perRow) * 270, y: Math.round(y) });
      y += heights[i] + gap;
    });
  }
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, ...pos.get(n.id)! })) };
}
