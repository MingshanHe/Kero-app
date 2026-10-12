// Citation graph: references of library papers from Semantic Scholar, cached on this computer.
import { api, errorText } from "./api";
import { libraryKeys, normTitle, s2Id, s2References, type RemotePaper } from "./research";
import type { PaperMeta } from "./types";

export interface RefLite {
  key: string;
  title: string;
  year: number | null;
  authors: string[];
  citations?: number;
  arxiv: string;
  doi: string;
  url: string;
  venue: string;
}

export interface RefEntry {
  at: string;
  refs?: RefLite[];
  error?: string;
}

export interface GraphCache {
  v: 1;
  refs: Record<string, RefEntry>;
}

const CACHE = "graph.json";
const STALE_DAYS = 30;

export async function loadGraphCache(): Promise<GraphCache> {
  try {
    const v = JSON.parse((await api.cacheRead(CACHE)) || "{}") as Partial<GraphCache>;
    return { v: 1, refs: v.refs ?? {} };
  } catch {
    return { v: 1, refs: {} };
  }
}

async function saveGraphCache(c: GraphCache) {
  await api.cacheWrite(CACHE, JSON.stringify(c));
}

const lite = (r: RemotePaper): RefLite => ({
  key: r.key,
  title: r.title,
  year: r.year,
  authors: r.authors.slice(0, 3),
  citations: r.citations,
  arxiv: r.arxiv,
  doi: r.doi,
  url: r.url,
  venue: r.venue,
});

/** Library papers that still need fetching (never fetched, stale, or failed earlier). */
export function needsFetch(papers: PaperMeta[], cache: GraphCache, force = false): PaperMeta[] {
  const old = Date.now() - STALE_DAYS * 86400_000;
  return papers.filter((p) => {
    if (!s2Id(p)) return false;
    const e = cache.refs[p.id];
    if (!e || force) return true;
    if (e.error && e.error !== "not_found") return true;
    return new Date(e.at).getTime() < old;
  });
}

/** Fetch references for the given papers, saving the cache as it goes. */
export async function fetchRefs(
  todo: PaperMeta[],
  cache: GraphCache,
  onProgress: (done: number, total: number) => void,
  cancelled: () => boolean,
): Promise<GraphCache> {
  for (let i = 0; i < todo.length; i++) {
    if (cancelled()) break;
    onProgress(i, todo.length);
    const p = todo[i];
    const id = s2Id(p)!;
    try {
      const refs = await s2References(id, 500);
      cache.refs[p.id] = { at: new Date().toISOString(), refs: refs.map(lite) };
    } catch (e) {
      const msg = errorText(e);
      cache.refs[p.id] = { at: new Date().toISOString(), error: msg.includes("not_found") ? "not_found" : msg.includes("rate_limited") ? "rate_limited" : msg };
      if (msg.includes("rate_limited")) await new Promise((r) => setTimeout(r, 5000));
    }
    if (i % 5 === 4) await saveGraphCache(cache);
  }
  onProgress(todo.length, todo.length);
  await saveGraphCache(cache);
  return cache;
}

// ---------------------------------------------------------------- graph model

export interface GNode {
  id: string;
  lib: boolean;
  title: string;
  year: number | null;
  authors: string[];
  /** Library papers citing this node (external) / degree inside the graph (library). */
  weight: number;
  citations?: number;
  ref?: RefLite;
  paper?: PaperMeta;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fixed?: boolean;
}

export interface GEdge {
  s: number;
  t: number;
  /** Both ends are library papers. */
  inner: boolean;
}

export interface Graph {
  nodes: GNode[];
  edges: GEdge[];
  /** External papers cited by several library papers, most-cited-by-you first. */
  missing: { node: GNode; citedBy: PaperMeta[] }[];
  fetched: number;
}

export function buildGraph(papers: PaperMeta[], cache: GraphCache, minShared: number, innerOnly: boolean): Graph {
  const byKey = new Map<string, PaperMeta>();
  const byTitle = new Map<string, PaperMeta>();
  for (const p of papers) {
    for (const k of libraryKeys(p)) byKey.set(k, p);
    const nt = normTitle(p.title);
    if (nt.length > 12) byTitle.set(nt, p);
  }
  const libEdges: [string, string][] = [];
  const ext = new Map<string, { ref: RefLite; citedBy: PaperMeta[] }>();
  let fetched = 0;
  for (const p of papers) {
    const e = cache.refs[p.id];
    if (!e?.refs) continue;
    fetched++;
    const seen = new Set<string>();
    for (const r of e.refs) {
      const hit = byKey.get(r.key) ?? byTitle.get(normTitle(r.title));
      if (hit) {
        if (hit.id !== p.id && !seen.has(hit.id)) {
          seen.add(hit.id);
          libEdges.push([p.id, hit.id]);
        }
        continue;
      }
      if (seen.has(r.key)) continue;
      seen.add(r.key);
      const cur = ext.get(r.key);
      if (cur) cur.citedBy.push(p);
      else ext.set(r.key, { ref: r, citedBy: [p] });
    }
  }

  const missingAll = [...ext.values()]
    .filter((x) => x.citedBy.length >= 2)
    .sort((a, b) => b.citedBy.length - a.citedBy.length || (b.ref.citations ?? 0) - (a.ref.citations ?? 0));

  const nodes: GNode[] = [];
  const index = new Map<string, number>();
  const addNode = (n: Omit<GNode, "x" | "y" | "vx" | "vy">) => {
    const angle = nodes.length * 2.399963; // golden angle spiral start
    const rad = 30 + 14 * Math.sqrt(nodes.length);
    index.set(n.id, nodes.length);
    nodes.push({ ...n, x: Math.cos(angle) * rad, y: Math.sin(angle) * rad, vx: 0, vy: 0 });
  };
  const deg = new Map<string, number>();
  for (const [a, b] of libEdges) {
    deg.set(a, (deg.get(a) ?? 0) + 1);
    deg.set(b, (deg.get(b) ?? 0) + 1);
  }
  const shown = innerOnly ? [] : missingAll.filter((x) => x.citedBy.length >= minShared).slice(0, 150);
  for (const x of shown) for (const p of x.citedBy) deg.set(p.id, (deg.get(p.id) ?? 0) + 1);
  for (const p of papers) {
    if (!deg.get(p.id) && !cache.refs[p.id]?.refs) continue;
    if (innerOnly && !deg.get(p.id)) continue;
    addNode({ id: p.id, lib: true, title: p.title, year: p.year, authors: p.authors, weight: deg.get(p.id) ?? 0, paper: p });
  }
  for (const x of shown) {
    addNode({ id: `ext:${x.ref.key}`, lib: false, title: x.ref.title, year: x.ref.year, authors: x.ref.authors, weight: x.citedBy.length, citations: x.ref.citations, ref: x.ref });
  }
  const edges: GEdge[] = [];
  for (const [a, b] of libEdges) {
    const s = index.get(a);
    const t = index.get(b);
    if (s !== undefined && t !== undefined) edges.push({ s, t, inner: true });
  }
  for (const x of shown) {
    const t = index.get(`ext:${x.ref.key}`)!;
    for (const p of x.citedBy) {
      const s = index.get(p.id);
      if (s !== undefined) edges.push({ s, t, inner: false });
    }
  }
  const missing = missingAll.slice(0, 40).map((x) => ({
    node: nodes[index.get(`ext:${x.ref.key}`) ?? -1] ?? {
      id: `ext:${x.ref.key}`,
      lib: false,
      title: x.ref.title,
      year: x.ref.year,
      authors: x.ref.authors,
      weight: x.citedBy.length,
      citations: x.ref.citations,
      ref: x.ref,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    },
    citedBy: x.citedBy,
  }));
  return { nodes, edges, missing, fetched };
}

/** One step of a simple force layout (repulsion + springs + gravity). Returns the movement. */
export function tick(g: Graph, alpha: number): number {
  const { nodes, edges } = g;
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < n; j++) {
      const b = nodes[j];
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) {
        dx = Math.random() - 0.5;
        dy = Math.random() - 0.5;
        d2 = 0.5;
      }
      if (d2 > 160000) continue;
      const f = (900 * alpha) / d2;
      a.vx += dx * f;
      a.vy += dy * f;
      b.vx -= dx * f;
      b.vy -= dy * f;
    }
  }
  for (const e of edges) {
    const a = nodes[e.s];
    const b = nodes[e.t];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const rest = e.inner ? 70 : 90;
    const f = ((d - rest) / d) * 0.06 * alpha;
    a.vx += dx * f;
    a.vy += dy * f;
    b.vx -= dx * f;
    b.vy -= dy * f;
  }
  let moved = 0;
  for (const a of nodes) {
    a.vx -= a.x * 0.004 * alpha;
    a.vy -= a.y * 0.004 * alpha;
    if (a.fixed) {
      a.vx = a.vy = 0;
      continue;
    }
    a.vx *= 0.6;
    a.vy *= 0.6;
    a.x += a.vx;
    a.y += a.vy;
    moved += Math.abs(a.vx) + Math.abs(a.vy);
  }
  return n ? moved / n : 0;
}

export function nodeRadius(n: GNode): number {
  return n.lib ? 5 + Math.min(9, Math.sqrt(n.weight) * 2.2) : 4 + Math.min(8, n.weight * 1.4);
}

/** Citations between papers that are both in the library: [citing id, cited id]. */
export function libraryCitations(papers: PaperMeta[], cache: GraphCache): [string, string][] {
  const byKey = new Map<string, PaperMeta>();
  const byTitle = new Map<string, PaperMeta>();
  for (const p of papers) {
    for (const k of libraryKeys(p)) byKey.set(k, p);
    const nt = normTitle(p.title);
    if (nt.length > 12) byTitle.set(nt, p);
  }
  const out: [string, string][] = [];
  for (const p of papers) {
    const refs = cache.refs[p.id]?.refs;
    if (!refs) continue;
    const seen = new Set<string>();
    for (const r of refs) {
      const hit = byKey.get(r.key) ?? byTitle.get(normTitle(r.title));
      if (hit && hit.id !== p.id && !seen.has(hit.id)) {
        seen.add(hit.id);
        out.push([p.id, hit.id]);
      }
    }
  }
  return out;
}
