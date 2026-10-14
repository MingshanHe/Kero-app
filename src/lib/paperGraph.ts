// Paper graph: library papers only, linked by citations and shared authors, grouped by collection.
import type { PaperMeta } from "./types";

/** Comparable form of an author name: case, accents, punctuation and "Last, First" order ignored. */
export function authorKey(name: string, loose = false): string {
  let s = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").trim();
  // "He, Mingshan" → "Mingshan He"
  const comma = s.split(",");
  if (comma.length === 2 && comma[0].trim() && comma[1].trim()) s = `${comma[1]} ${comma[0]}`;
  const parts = s
    .toLowerCase()
    .replace(/[.\-‐–'’`"]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "";
  // Names without spaces (Chinese / Japanese / Korean) compare as written.
  if (parts.length === 1) return parts[0];
  if (!loose) return parts.join(" ");
  return `${parts[parts.length - 1]} ${parts[0][0]}`;
}

export interface CoauthorLink {
  s: number;
  t: number;
  /** Shared author names (as written on the first paper). */
  shared: string[];
}

export interface PaperGraphData {
  papers: PaperMeta[];
  /** [citing, cited] as indices into papers. */
  cites: [number, number][];
  coauthors: CoauthorLink[];
  citedBy: number[];
}

export function buildPaperGraph(papers: PaperMeta[], citations: [string, string][], opts: { coauthors: boolean; loose: boolean; minShared: number }): PaperGraphData {
  const index = new Map(papers.map((p, i) => [p.id, i]));
  const seen = new Set<string>();
  const cites: [number, number][] = [];
  const citedBy = new Array(papers.length).fill(0);
  for (const [a, b] of citations) {
    const s = index.get(a);
    const t = index.get(b);
    if (s === undefined || t === undefined || s === t) continue;
    const k = `${s}>${t}`;
    if (seen.has(k)) continue;
    seen.add(k);
    cites.push([s, t]);
    citedBy[t]++;
  }

  const coauthors: CoauthorLink[] = [];
  if (opts.coauthors) {
    const byAuthor = new Map<string, { papers: number[]; name: string }>();
    papers.forEach((p, i) => {
      const keys = new Set<string>();
      for (const a of p.authors) {
        const k = authorKey(a, opts.loose);
        if (!k || keys.has(k)) continue;
        keys.add(k);
        const e = byAuthor.get(k) ?? { papers: [], name: a.trim() };
        e.papers.push(i);
        byAuthor.set(k, e);
      }
    });
    const pairs = new Map<string, CoauthorLink>();
    for (const { papers: list, name } of byAuthor.values()) {
      if (list.length < 2) continue;
      for (let x = 0; x < list.length; x++)
        for (let y = x + 1; y < list.length; y++) {
          const k = `${list[x]}-${list[y]}`;
          const e = pairs.get(k) ?? { s: list[x], t: list[y], shared: [] };
          e.shared.push(name);
          pairs.set(k, e);
        }
    }
    for (const e of pairs.values()) if (e.shared.length >= opts.minShared) coauthors.push(e);
  }
  return { papers, cites, coauthors, citedBy };
}

const PALETTE = ["#3b82f6", "#e5484d", "#22a06b", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#6366f1", "#84cc16", "#06b6d4", "#d946ef"];

/** Distinct colours for collections, in list order. */
export function collectionColors(ids: string[]): Map<string, string> {
  return new Map(ids.map((id, i) => [id, PALETTE[i % PALETTE.length]]));
}

/** Where each collection's papers gather: evenly around a circle. */
export function groupAnchors(ids: string[], total: number): Map<string, { x: number; y: number }> {
  const r = ids.length <= 1 ? 0 : Math.max(170, 55 * Math.sqrt(total) + ids.length * 30);
  return new Map(ids.map((id, i) => [id, { x: Math.cos((i / ids.length) * Math.PI * 2 - Math.PI / 2) * r, y: Math.sin((i / ids.length) * Math.PI * 2 - Math.PI / 2) * r }]));
}
