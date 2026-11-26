// Knowledge graph (Obsidian-style): data store, filtering, and a Barnes-Hut force layout.
import { api } from "./api";
import type { KEdge, KGraph, KNode, KNodeKind } from "./types";

// ---------------------------------------------------------------- data store

let cache: { data: KGraph; at: number } | null = null;
let pending: Promise<KGraph> | null = null;
let watching = false;
const listeners = new Set<() => void>();

function watch() {
  if (watching) return;
  watching = true;
  let timer: number | undefined;
  void api.onVaultChanged((paths) => {
    if (!paths.some((p) => /^(journal|weekly|library|projects|ideas|reviews|submissions)\//.test(p))) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      cache = null;
      for (const l of listeners) l();
    }, 1500);
  });
}

/** The graph from the local index (cached for a short while; refreshed when notes change). */
export async function loadGraph(force = false): Promise<KGraph> {
  watch();
  if (!force && cache && Date.now() - cache.at < 60_000) return cache.data;
  if (pending) return pending;
  pending = api
    .graphData()
    .then((data) => {
      cache = { data, at: Date.now() };
      return data;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Called when the graph data changed on disk. */
export function onGraphChanged(cb: () => void): () => void {
  watch();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// ---------------------------------------------------------------- nodes

export const KIND_ORDER: KNodeKind[] = ["paper", "page", "idea", "journal", "weekly", "project", "card", "review", "submission", "tag", "author"];

/** Default colours per node type (fixed so they mean the same thing everywhere). */
export const KIND_COLOR: Record<KNodeKind, string> = {
  paper: "#2a9d6a",
  page: "#3b82f6",
  idea: "#f5a524",
  journal: "#8b8fa3",
  weekly: "#8b5cf6",
  project: "#e5484d",
  card: "#14b8a6",
  review: "#6366f1",
  submission: "#d946ef",
  tag: "#94a3b8",
  author: "#b7791f",
};

export function nodeTitle(n: KNode): string {
  return n.info.title || n.id.slice(n.id.indexOf(":") + 1);
}

/** kero:// link that opens a node, when it can be opened. */
export function nodeHref(n: KNode | string): string | null {
  const id = typeof n === "string" ? n : n.id;
  const i = id.indexOf(":");
  const kind = id.slice(0, i);
  const key = id.slice(i + 1);
  if (["paper", "page", "journal", "weekly", "card", "idea", "project", "review", "submission"].includes(kind)) return `kero://${kind}/${key}`;
  return null;
}

export function createdMs(n: KNode): number {
  const c = n.info.created;
  if (!c) return 0;
  const t = Date.parse(c.length === 10 ? `${c}T00:00:00` : c);
  return isNaN(t) ? 0 : t;
}

/** Stable colour for a group name (projects, collections, tags…). */
export function hashColor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  const hue = Math.abs(h) % 360;
  return `hsl(${hue}, 62%, 52%)`;
}

// ---------------------------------------------------------------- filtering

export interface GraphFilter {
  query: string;
  kinds: KNodeKind[];
  tags: boolean;
  authors: boolean;
  citations: boolean;
  orphans: boolean;
  neighbors: boolean;
  /** Local graph: center node and depth. */
  center: string | null;
  depth: number;
}

export interface FilteredGraph {
  nodes: KNode[];
  edges: KEdge[];
  degree: Map<string, number>;
}

interface Query {
  text: string[];
  types: string[];
  tags: string[];
  years: number[];
}

function parseQuery(q: string): Query {
  const out: Query = { text: [], types: [], tags: [], years: [] };
  for (const tok of q.trim().split(/\s+/).filter(Boolean)) {
    const m = /^(type|tag|year):(.+)$/i.exec(tok);
    if (!m) out.text.push(tok.toLowerCase());
    else if (m[1].toLowerCase() === "type") out.types.push(m[2].toLowerCase());
    else if (m[1].toLowerCase() === "tag") out.tags.push(m[2].toLowerCase().replace(/^#/, ""));
    else {
      const y = Number(m[2]);
      if (y) out.years.push(y);
    }
  }
  return out;
}

const TYPE_ALIASES: Record<string, KNodeKind> = {
  paper: "paper", papers: "paper", 文献: "paper", 論文: "paper",
  page: "page", pages: "page", note: "page", 笔记: "page", ページ: "page",
  idea: "idea", ideas: "idea", 灵感: "idea", アイデア: "idea",
  journal: "journal", day: "journal", 日报: "journal", 日報: "journal",
  weekly: "weekly", week: "weekly", 周报: "weekly", 週報: "weekly",
  project: "project", 项目: "project", プロジェクト: "project",
  card: "card", task: "card", 卡片: "card", カード: "card",
  review: "review", 回顾: "review",
  submission: "submission", 投稿: "submission",
  tag: "tag", 标签: "tag", author: "author", 作者: "author",
};

function matches(n: KNode, q: Query): boolean {
  if (q.types.length && !q.types.some((t) => (TYPE_ALIASES[t] ?? t) === n.kind)) return false;
  if (q.tags.length) {
    const tags = (n.info.tags ?? []).map((t) => t.toLowerCase());
    if (n.kind === "tag") tags.push(nodeTitle(n).toLowerCase());
    if (!q.tags.every((t) => tags.some((x) => x.includes(t)))) return false;
  }
  if (q.years.length) {
    const y = n.info.year ?? (createdMs(n) ? new Date(createdMs(n)).getFullYear() : null);
    if (!y || !q.years.includes(y)) return false;
  }
  if (q.text.length) {
    const hay = `${nodeTitle(n)} ${(n.info.authors ?? []).join(" ")} ${(n.info.tags ?? []).join(" ")}`.toLowerCase();
    if (!q.text.every((t) => hay.includes(t))) return false;
  }
  return true;
}

/**
 * Apply the view settings: optional tag / author nodes and citation edges,
 * type toggles, search, local neighbourhood and orphans.
 */
export function filterGraph(g: KGraph, f: GraphFilter, citations: [string, string][] = []): FilteredGraph {
  let nodes = [...g.nodes];
  let edges = [...g.edges];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (f.citations) {
    for (const [a, b] of citations) {
      const s = `paper:${a}`;
      const t = `paper:${b}`;
      if (byId.has(s) && byId.has(t)) edges.push({ s, t, kind: "cites" });
    }
  }
  if (f.tags) {
    const tagNodes = new Map<string, KNode>();
    for (const n of g.nodes) {
      for (const tag of n.info.tags ?? []) {
        const id = `tag:${tag.toLowerCase()}`;
        if (!tagNodes.has(id)) tagNodes.set(id, { id, kind: "tag", info: { title: `#${tag}` } });
        edges.push({ s: n.id, t: id, kind: "tag" });
      }
    }
    nodes.push(...tagNodes.values());
  }
  if (f.authors) {
    const authorNodes = new Map<string, KNode>();
    const counts = new Map<string, number>();
    for (const n of g.nodes) for (const a of n.info.authors ?? []) counts.set(a, (counts.get(a) ?? 0) + 1);
    for (const n of g.nodes) {
      for (const a of n.info.authors ?? []) {
        if ((counts.get(a) ?? 0) < 2) continue; // only authors shared by several papers
        const id = `author:${a}`;
        if (!authorNodes.has(id)) authorNodes.set(id, { id, kind: "author", info: { title: a } });
        edges.push({ s: n.id, t: id, kind: "author" });
      }
    }
    nodes.push(...authorNodes.values());
  }
  // Type toggles (tag / author nodes follow their own switches).
  const kinds = new Set<KNodeKind>([...f.kinds, "tag", "author"]);
  nodes = nodes.filter((n) => kinds.has(n.kind));
  let keep = new Set(nodes.map((n) => n.id));
  edges = edges.filter((e) => keep.has(e.s) && keep.has(e.t));

  const adj = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  for (const e of edges) {
    link(e.s, e.t);
    link(e.t, e.s);
  }

  // Local graph: breadth-first from the centre.
  if (f.center && keep.has(f.center)) {
    const seen = new Set([f.center]);
    let frontier = [f.center];
    for (let d = 0; d < f.depth; d++) {
      const next: string[] = [];
      for (const id of frontier) for (const nb of adj.get(id) ?? []) if (!seen.has(nb)) (seen.add(nb), next.push(nb));
      frontier = next;
    }
    keep = seen;
  }

  // Search.
  const q = parseQuery(f.query);
  if (q.text.length || q.types.length || q.tags.length || q.years.length) {
    const hit = new Set(nodes.filter((n) => keep.has(n.id) && matches(n, q)).map((n) => n.id));
    if (f.neighbors) for (const id of [...hit]) for (const nb of adj.get(id) ?? []) if (keep.has(nb)) hit.add(nb);
    keep = hit;
  }

  nodes = nodes.filter((n) => keep.has(n.id));
  edges = edges.filter((e) => keep.has(e.s) && keep.has(e.t));
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.s, (degree.get(e.s) ?? 0) + 1);
    degree.set(e.t, (degree.get(e.t) ?? 0) + 1);
  }
  if (!f.orphans) nodes = nodes.filter((n) => (degree.get(n.id) ?? 0) > 0 || n.id === f.center);
  return { nodes, edges, degree };
}

// ---------------------------------------------------------------- force layout (Barnes-Hut)

export interface SimNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Pinned while dragged. */
  fixed?: boolean;
  mass: number;
  /** Drawn radius: nodes keep this much room (plus a little) around them. */
  r?: number;
}

export interface SimLink {
  s: number;
  t: number;
}

export interface Forces {
  /** Pull towards the middle. */
  center: number;
  /** How strongly nodes push each other apart. */
  repel: number;
  /** Spring strength of links. */
  link: number;
  /** Rest length of links. */
  distance: number;
}

export const DEFAULT_FORCES: Forces = { center: 0.06, repel: 1, link: 1, distance: 60 };

interface Cell {
  x0: number;
  y0: number;
  size: number;
  mass: number;
  cx: number;
  cy: number;
  /** Leaf: index of the single node (−1 when empty / internal). */
  node: number;
  kids: (Cell | null)[] | null;
}

function newCell(x0: number, y0: number, size: number): Cell {
  return { x0, y0, size, mass: 0, cx: 0, cy: 0, node: -1, kids: null };
}

export class Simulation {
  nodes: SimNode[];
  links: SimLink[];
  forces: Forces;
  alpha = 1;
  /** Optional point each node is pulled towards (collections in the paper graph). */
  anchors: ({ x: number; y: number } | null)[] | null = null;
  anchorStrength = 0;
  private deg: number[];

  constructor(nodes: SimNode[], links: SimLink[], forces: Forces) {
    this.nodes = nodes;
    this.links = links;
    this.forces = forces;
    this.deg = new Array(nodes.length).fill(0);
    for (const l of links) {
      this.deg[l.s]++;
      this.deg[l.t]++;
    }
  }

  reheat(a = 0.5) {
    this.alpha = Math.max(this.alpha, a);
  }

  get running() {
    return this.alpha > 0.005;
  }

  private insert(cell: Cell, i: number, depth: number) {
    const n = this.nodes[i];
    if (cell.kids === null && cell.node === -1 && cell.mass === 0) {
      cell.node = i;
      cell.mass = n.mass;
      cell.cx = n.x;
      cell.cy = n.y;
      return;
    }
    if (cell.kids === null) {
      // Split a leaf (stop splitting when points sit on top of each other).
      if (depth > 24) {
        cell.cx = (cell.cx * cell.mass + n.x * n.mass) / (cell.mass + n.mass);
        cell.cy = (cell.cy * cell.mass + n.y * n.mass) / (cell.mass + n.mass);
        cell.mass += n.mass;
        return;
      }
      const old = cell.node;
      cell.node = -1;
      cell.kids = [null, null, null, null];
      cell.mass = 0;
      cell.cx = 0;
      cell.cy = 0;
      if (old >= 0) this.insertKid(cell, old, depth);
    }
    this.insertKid(cell, i, depth);
  }

  private insertKid(cell: Cell, i: number, depth: number) {
    const n = this.nodes[i];
    const half = cell.size / 2;
    const qx = n.x >= cell.x0 + half ? 1 : 0;
    const qy = n.y >= cell.y0 + half ? 1 : 0;
    const k = qy * 2 + qx;
    let kid = cell.kids![k];
    if (!kid) kid = cell.kids![k] = newCell(cell.x0 + qx * half, cell.y0 + qy * half, half);
    this.insert(kid, i, depth + 1);
    const m = cell.mass + n.mass;
    cell.cx = (cell.cx * cell.mass + n.x * n.mass) / m;
    cell.cy = (cell.cy * cell.mass + n.y * n.mass) / m;
    cell.mass = m;
  }

  private repel(cell: Cell, i: number, strength: number) {
    const n = this.nodes[i];
    if (cell.mass === 0 || (cell.kids === null && cell.node === i)) return;
    const dx = cell.cx - n.x;
    const dy = cell.cy - n.y;
    let d2 = dx * dx + dy * dy;
    // Far enough away (Barnes-Hut θ = 0.9): treat the whole cell as one body.
    if (cell.kids === null || (cell.size * cell.size) / (d2 || 1e-9) < 0.81) {
      if (d2 < 1) {
        d2 = 1;
      }
      if (d2 > 4e6) return;
      const f = (strength * cell.mass * this.alpha) / d2;
      n.vx += dx * f;
      n.vy += dy * f;
      return;
    }
    for (const kid of cell.kids) if (kid) this.repel(kid, i, strength);
  }

  tick() {
    const ns = this.nodes;
    const n = ns.length;
    if (!n) return;
    const { center, repel, link, distance } = this.forces;
    // Repulsion.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of ns) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
    const size = Math.max(x1 - x0, y1 - y0, 1) + 1;
    const root = newCell(x0, y0, size);
    for (let i = 0; i < n; i++) this.insert(root, i, 0);
    const strength = -40 * repel;
    for (let i = 0; i < n; i++) this.repel(root, i, strength);
    // Links (springs), weaker for hubs.
    for (const l of this.links) {
      const a = ns[l.s];
      const b = ns[l.t];
      let dx = b.x + b.vx - a.x - a.vx;
      let dy = b.y + b.vy - a.y - a.vy;
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      const k = ((d - distance) / d) * this.alpha * link * (1 / Math.min(this.deg[l.s], this.deg[l.t]));
      dx *= k;
      dy *= k;
      const wa = this.deg[l.t] / (this.deg[l.s] + this.deg[l.t]);
      b.vx -= dx * (1 - wa);
      b.vy -= dy * (1 - wa);
      a.vx += dx * wa;
      a.vy += dy * wa;
    }
    // Collisions: nodes with a radius don't sit on top of each other (a grid of cells, so it stays
    // about linear in the number of nodes).
    let maxR = 0;
    for (const p of ns) if ((p.r ?? 0) > maxR) maxR = p.r ?? 0;
    if (maxR > 0 && n <= 5000) {
      const cell = maxR * 2 + 8;
      const key = (cx: number, cy: number) => (cx * 73856093) ^ (cy * 19349663);
      const grid = new Map<number, number[]>();
      for (let i = 0; i < n; i++) {
        const k = key(Math.floor(ns[i].x / cell), Math.floor(ns[i].y / cell));
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
      for (let i = 0; i < n; i++) {
        const p = ns[i];
        const cx = Math.floor(p.x / cell);
        const cy = Math.floor(p.y / cell);
        for (let gx = cx - 1; gx <= cx + 1; gx++)
          for (let gy = cy - 1; gy <= cy + 1; gy++) {
            const list = grid.get(key(gx, gy));
            if (!list) continue;
            for (const j of list) {
              if (j <= i) continue;
              const q = ns[j];
              let dx = q.x - p.x;
              let dy = q.y - p.y;
              const min = (p.r ?? 0) + (q.r ?? 0) + 4;
              const d2 = dx * dx + dy * dy;
              if (d2 >= min * min) continue;
              let d = Math.sqrt(d2);
              if (d < 1e-3) {
                dx = ((i * 7919 + j) % 13) / 13 - 0.5;
                dy = ((j * 104729 + i) % 17) / 17 - 0.5;
                d = Math.hypot(dx, dy) || 1;
              }
              const push = ((min - d) / d) * 0.35;
              dx *= push;
              dy *= push;
              if (!q.fixed) {
                q.vx += dx * 0.5;
                q.vy += dy * 0.5;
              }
              if (!p.fixed) {
                p.vx -= dx * 0.5;
                p.vy -= dy * 0.5;
              }
            }
          }
      }
    }
    // Gravity (towards the middle, or towards the node's anchor) + integration.
    const anchors = this.anchors;
    const ka = this.anchorStrength * this.alpha * 0.1;
    for (let i = 0; i < n; i++) {
      const p = ns[i];
      const a = anchors?.[i];
      if (a && ka) {
        p.vx += (a.x - p.x) * ka;
        p.vy += (a.y - p.y) * ka;
      } else {
        p.vx -= p.x * center * this.alpha * 0.1;
        p.vy -= p.y * center * this.alpha * 0.1;
      }
      if (p.fixed) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }
      p.vx *= 0.6;
      p.vy *= 0.6;
      p.x += p.vx;
      p.y += p.vy;
    }
    this.alpha += (0.001 - this.alpha) * 0.0228;
  }
}
