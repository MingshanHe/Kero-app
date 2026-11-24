// The radar's first pass, on this computer: how close each new paper is to each direction.
//
// Similarity is to the direction's seed papers (library collections / tags, your own papers),
// to its description and keywords, and to what you liked (👍, added, later) minus what you didn't
// (👎) — with word vectors (TF-IDF over titles and abstracts, nothing sent anywhere) or, when a
// vector model is set, the AI's vectors. Keywords, followed people, categories and sources add to it.
// Like zotero-arxiv-daily, papers added to the library recently weigh more.
import type { RemotePaper } from "../research";
import type { Direction, DirScore, Marks } from "./model";
import type { Raw } from "./fetch";

// ---------------------------------------------------------------- words

const STOP = new Set(
  (
    "a an the and or of to in on for with by from as at is are was were be been being this that these those it its we our us they their them " +
    "which who whom whose what when where how than then there here such can could may might will would shall should must do does did done " +
    "not no nor only also very more most less least much many few several each every other another any all both either neither some same " +
    "into onto over under between among through during before after above below up down out off again further once about against within without " +
    "via per while whereas however therefore thus hence moreover furthermore although though because since unless until upon " +
    "paper propose proposed proposes present presents presented introduce introduces introduced show shows shown demonstrate demonstrates " +
    "approach approaches method methods methodology result results work works study studies novel new existing based using use used uses " +
    "achieve achieves achieved state art significantly significant extensive experiment experiments experimental outperform outperforms " +
    "performance task tasks problem problems framework frameworks recent recently first one two three well able enable enables enabling " +
    "provide provides provided including include includes various different large small high low key main simple effective efficient " +
    "et al code available github https http www com org project page"
  ).split(" "),
);

/** Lower-case words without stop words, with a light plural / -ing trim (policies → policy). */
export function words(text: string): string[] {
  const out: string[] = [];
  for (let w of text.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, " ").split(" ")) {
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
    if (w.endsWith("ies") && w.length > 5) w = w.slice(0, -3) + "y";
    else if (w.endsWith("sses")) w = w.slice(0, -2);
    else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is") && w.length > 4) w = w.slice(0, -1);
    out.push(w);
  }
  return out;
}

/** Text for matching keywords: lower-case, single spaces, the same plural trim, padded. */
export function plain(text: string): string {
  return ` ${words(text).join(" ")} `;
}

/** A keyword or phrase in `plain` form (" diffusion policy "), or "" when it has no words left. */
export function phrase(k: string): string {
  const w = words(k);
  return w.length ? ` ${w.join(" ")} ` : "";
}

export type Vec = Map<string, number>;

/** Term counts of a paper: title words count twice, plus word pairs (diffusion policy). */
function counts(title: string, abstract: string): Map<string, number> {
  const m = new Map<string, number>();
  const add = (ws: string[], w: number) => {
    ws.forEach((t, i) => {
      m.set(t, (m.get(t) ?? 0) + w);
      if (i > 0) {
        const bi = `${ws[i - 1]} ${t}`;
        m.set(bi, (m.get(bi) ?? 0) + w * 0.8);
      }
    });
  };
  add(words(title), 2);
  add(words(abstract.slice(0, 3000)), 1);
  return m;
}

/** Word vectors for a set of documents (TF-IDF, unit length). */
export function tfidf(docs: { title: string; abstract: string }[]): Vec[] {
  const tfs = docs.map((d) => counts(d.title, d.abstract));
  const df = new Map<string, number>();
  for (const tf of tfs) for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length;
  return tfs.map((tf) => {
    const v: Vec = new Map();
    let norm = 0;
    for (const [t, c] of tf) {
      const d = df.get(t) ?? 1;
      // Words in almost every document say little; words in only one say little about closeness.
      if (n > 20 && d > n * 0.5) continue;
      const w = (1 + Math.log(c)) * (Math.log((n + 1) / (d + 1)) + 1);
      v.set(t, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [t, w] of v) v.set(t, w / norm);
    return v;
  });
}

export function dot(a: Vec, b: Vec): number {
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  let x = 0;
  for (const [t, w] of s) {
    const o = l.get(t);
    if (o) x += w * o;
  }
  return x;
}

/** Weighted mean of unit vectors, made unit again. */
export function centroid(vs: Vec[], ws?: number[]): Vec | null {
  if (!vs.length) return null;
  const c: Vec = new Map();
  vs.forEach((v, i) => {
    const w = ws?.[i] ?? 1;
    for (const [t, x] of v) c.set(t, (c.get(t) ?? 0) + x * w);
  });
  let norm = 0;
  for (const x of c.values()) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  for (const [t, x] of c) c.set(t, x / norm);
  return c;
}

/** Dense vectors (AI embeddings) as the same Map shape, unit length. */
export function denseVec(v: number[]): Vec {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  const m: Vec = new Map();
  v.forEach((x, i) => m.set(String(i), x / norm));
  return m;
}

// ---------------------------------------------------------------- people

/** "Jane Q. Doe" / "Doe, Jane" → "doe|j" (last name and first initial). */
export function personKey(name: string): string {
  let n = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  if (n.includes(",")) {
    const [last, first] = n.split(",", 2);
    n = `${first.trim()} ${last.trim()}`;
  }
  const parts = n.replace(/[^a-z\s-]/g, " ").split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  const last = parts[parts.length - 1];
  return `${last}|${parts.length > 1 ? parts[0][0] : ""}`;
}

// ---------------------------------------------------------------- scoring

/** A seed: a paper like the ones wanted in a direction, with a weight (recent ones more). */
export interface Seed {
  title: string;
  abstract: string;
  weight: number;
}

export interface DirInput {
  dir: Direction;
  seeds: Seed[];
}

/** Papers you rated, for learning (positive: 👍 / added / later; negative: 👎). */
export function feedback(marks: Marks, dirId: string): { pos: Seed[]; neg: Seed[] } {
  const pos: Seed[] = [];
  const neg: Seed[] = [];
  for (const m of Object.values(marks)) {
    if (!m.paper || (m.dir && m.dir !== dirId)) continue;
    const s = { title: m.paper.title, abstract: m.paper.abstract, weight: m.dir ? 1 : 0.5 };
    if (m.vote === "down") neg.push(s);
    else if (m.vote === "up" || m.state === "added") pos.push(s);
    else if (m.state === "later") pos.push({ ...s, weight: s.weight * 0.5 });
  }
  return { pos: pos.slice(-200), neg: neg.slice(-200) };
}

const SRC_BOOST: [RegExp, number][] = [
  [/^cites:/, 0.15],
  [/^scholar$/, 0.12],
  [/^s2rec$/, 0.08],
  [/^venue:/, 0.04],
  [/^topic$/, 0.03],
];

export interface ScoreOptions {
  /** Vectors from the AI (same order as [papers, then each direction's seeds/desc/feedback]); null = word vectors. */
  embed?: (texts: string[]) => Promise<number[][]>;
}

/** Text a paper is compared by. */
export const paperText = (p: { title: string; abstract: string }) => `${p.title}. ${p.abstract}`.slice(0, 4000);

/**
 * First-pass scores (0–1) of every paper in every direction. Papers a direction's "must have"
 * words rule out get 0 there (unless a followed person wrote them).
 */
export async function localScores(papers: Raw[], dirs: DirInput[], marks: Marks, opts: ScoreOptions = {}): Promise<{ scores: Record<string, DirScore>[]; followed: string[][]; learned: Record<string, { up: string[]; down: string[] }>; vectors: "words" | "ai" }> {
  // All documents: papers, then per direction: description, seeds, liked, disliked.
  type Doc = { title: string; abstract: string };
  const docs: Doc[] = papers.map((p) => ({ title: p.title, abstract: p.abstract }));
  const layout = dirs.map((d) => {
    const fb = feedback(marks, d.dir.id);
    const desc: Doc = { title: `${d.dir.name}. ${[...d.dir.must, ...d.dir.plus].join(", ")}`, abstract: d.dir.desc };
    const start = docs.length;
    docs.push(desc, ...d.seeds, ...fb.pos, ...fb.neg);
    return { start, seeds: d.seeds, pos: fb.pos, neg: fb.neg };
  });
  let vecs: Vec[];
  let kind: "words" | "ai" = "words";
  if (opts.embed) {
    const dense = await opts.embed(docs.map(paperText));
    vecs = dense.map(denseVec);
    kind = "ai";
  } else vecs = tfidf(docs);

  const plains = papers.map((p) => ({ title: plain(p.title), all: plain(`${p.title} ${p.abstract}`) }));
  const scores: Record<string, DirScore>[] = papers.map(() => ({}));
  const followed: string[][] = papers.map(() => []);
  const learned: Record<string, { up: string[]; down: string[] }> = {};

  dirs.forEach((d, di) => {
    const L = layout[di];
    let k = L.start;
    const descV = vecs[k++];
    const seedV = L.seeds.map(() => vecs[k++]);
    const posV = L.pos.map(() => vecs[k++]);
    const negV = L.neg.map(() => vecs[k++]);
    const seedC = centroid(seedV, L.seeds.map((s) => s.weight));
    const posC = centroid(posV, L.pos.map((s) => s.weight));
    const negC = centroid(negV);
    if (kind === "words") learned[d.dir.id] = learnedWords(posC, negC);
    const must = d.dir.must.map(phrase).filter(Boolean);
    const plus = d.dir.plus.map(phrase).filter(Boolean);
    const excl = d.dir.exclude.map(phrase).filter(Boolean);
    const people = new Map(d.dir.authors.map((a) => [personKey(a.name), a.name]));
    const cats = new Set(d.dir.cats);

    // Raw similarity of each paper.
    const sims = papers.map((_, i) => {
      const v = vecs[i];
      let s = dot(v, descV);
      if (seedC) {
        const each = seedV.map((x) => dot(v, x)).sort((a, b) => b - a);
        const top = each.slice(0, 3);
        const near = top.reduce((a, b) => a + b, 0) / (top.length || 1);
        s = 0.25 * s + 0.75 * (0.6 * dot(v, seedC) + 0.4 * near);
      }
      if (posC) s += 0.35 * dot(v, posC);
      if (negC) s -= 0.35 * dot(v, negC);
      return s;
    });
    // Rank within today's papers, mixed with how close they are compared to the seeds themselves.
    const sorted = [...sims].sort((a, b) => a - b);
    const ref = refSimilarity(seedV, kind) || (kind === "ai" ? sorted[Math.floor(sorted.length * 0.98)] || 0.8 : 0.3);
    const base = kind === "ai" ? (sorted.length >= 30 ? sorted[Math.floor(sorted.length * 0.5)] : Math.min(...sorted, ref - 0.2)) || 0 : 0;
    papers.forEach((p, i) => {
      const abs = Math.max(0, Math.min(1, (sims[i] - base) / Math.max(1e-6, ref - base)));
      // The rank among today's papers says something only when there are enough of them (a
      // 6-hourly run brings a handful, and the best of a handful isn't necessarily good).
      const pct = sorted.length >= 30 ? lowerBound(sorted, sims[i]) / (sorted.length - 1) : abs;
      let l = 0.6 * (0.55 * pct + 0.45 * abs);
      const t = plains[i];
      let kw = 0;
      for (const w of plus) kw += t.title.includes(w) ? 0.12 : t.all.includes(w) ? 0.06 : 0;
      l += Math.min(0.36, kw);
      let ex = 0;
      for (const w of excl) if (t.all.includes(w)) ex += 0.25;
      l -= Math.min(0.5, ex);
      const pc = p.cats ?? [];
      if (pc.length && cats.has(pc[0])) l += 0.05;
      else if (pc.some((c) => cats.has(c))) l += 0.02;
      for (const s of p.src) for (const [re, b] of SRC_BOOST) if (re.test(s)) l += b;
      const who = p.authors.map((a) => people.get(personKey(a))).filter((x): x is string => !!x);
      if (who.length) {
        l += 0.4;
        followed[i].push(...who);
      }
      if (must.length && !who.length && !must.some((w) => t.all.includes(w))) l = 0;
      l = Math.max(0, Math.min(1, l));
      scores[i][d.dir.id] = { l: Math.round(l * 1000) / 1000, f: Math.round(l * 100) / 10 };
    });
  });
  return { scores, followed: followed.map((f) => [...new Set(f)]), learned, vectors: kind };
}

function lowerBound(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** How close the seeds are to one another: what "clearly relevant" looks like. */
function refSimilarity(seeds: Vec[], kind: "words" | "ai"): number {
  if (seeds.length < 3) return 0;
  const sample = seeds.slice(0, 60);
  const sims: number[] = [];
  for (let i = 0; i < sample.length; i++) for (let j = i + 1; j < sample.length; j++) sims.push(dot(sample[i], sample[j]));
  sims.sort((a, b) => a - b);
  const q = sims[Math.floor(sims.length * 0.75)] ?? 0;
  return kind === "words" ? Math.max(0.12, q) : q;
}

/** The words that pull a direction up (👍) or down (👎) most. */
function learnedWords(pos: Vec | null, neg: Vec | null): { up: string[]; down: string[] } {
  const diff = new Map<string, number>();
  if (pos) for (const [t, w] of pos) diff.set(t, w);
  if (neg) for (const [t, w] of neg) diff.set(t, (diff.get(t) ?? 0) - w);
  const all = [...diff.entries()];
  return {
    up: all.filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t),
    down: all.filter(([, w]) => w < 0).sort((a, b) => a[1] - b[1]).slice(0, 12).map(([t]) => t),
  };
}

/**
 * The papers that go on: per direction the best `perDir` with a score above a floor, and always
 * the ones by followed people. Returns their indexes.
 */
export function shortlist(scores: Record<string, DirScore>[], followed: string[][], dirIds: string[], perDir: number, floor = 0.12): number[] {
  const keep = new Set<number>();
  for (const id of dirIds) {
    scores
      .map((s, i) => [i, s[id]?.l ?? 0] as const)
      .filter(([, l]) => l >= floor)
      .sort((a, b) => b[1] - a[1])
      .slice(0, perDir)
      .forEach(([i]) => keep.add(i));
  }
  followed.forEach((f, i) => f.length && keep.add(i));
  return [...keep];
}

/** Whether a paper's abstract or comments mention code (GitHub, a project page). */
export function mentionsCode(p: Pick<RemotePaper, "abstract"> & { comment?: string }): boolean {
  return /github\.com|gitlab\.com|huggingface\.co|code (is|will be) (publicly )?(available|released)|open[- ]source[ds]? (our|the) code|project page/i.test(`${p.abstract} ${p.comment ?? ""}`);
}
