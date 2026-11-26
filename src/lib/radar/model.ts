// The paper radar's data: research directions (profile), sources and settings, what you did with
// each paper (marks), the papers of each day with their scores and the daily reports. Everything is
// in the data folder under feeds/, so all your computers share it (vectors are cached per computer).
import { api } from "../api";
import { loadSubs, loadState as loadOldState, type FeedSub } from "../feeds";
import { localDate } from "../pet/engine";
import { newId } from "../records";
import type { RemotePaper } from "../research";

export const PROFILE = "feeds/profile.json";
export const SOURCES = "feeds/sources.json";
export const MARKS = "feeds/marks.json";
export const SEEN = "feeds/seen.json";
export const RADAR = "feeds/radar.json";
export const CLAIM = "feeds/claim.json";
/** Written by the assistant (or an agent) to ask for an update now. */
export const REQUEST = "feeds/request.json";
export const dayPath = (date: string) => `feeds/days/${date}.json`;
/** Day files are kept this long. */
export const KEEP_DAYS = 60;

// ---------------------------------------------------------------- types

export interface Direction {
  id: string;
  name: string;
  /** What you work on in this direction, what you care about and what you don't (for the AI). */
  desc: string;
  /** 0.5 (side interest) … 2 (main direction); multiplies the score. */
  weight: number;
  /** arXiv categories (cs.RO, cs.CV…). */
  cats: string[];
  /** At least one must appear (title or abstract), or the paper isn't in this direction. */
  must: string[];
  /** Raise the score (more in the title than in the abstract). */
  plus: string[];
  /** Lower the score. */
  exclude: string[];
  /** Followed people: their new papers always show, and rank higher. */
  authors: { name: string; openalex?: string }[];
  /** Library papers like the ones you want: collections, tags, your own papers. */
  seeds: { collections: string[]; tags: string[]; mine: boolean };
  off?: boolean;
}

export interface Profile {
  v: 1;
  directions: Direction[];
  /** The paragraph the directions were last made from. */
  about: string;
  updated: string;
}

export interface Venue {
  /** OpenAlex source ids (a journal has one; a conference has one per year's proceedings). */
  ids: string[];
  name: string;
  kind: "journal" | "conference";
  /** When the conference's yearly proceedings were last looked up. */
  idsAt?: string;
}

export interface FeedUrl {
  id: string;
  url: string;
  name: string;
}

export interface Sources {
  v: 1;
  arxiv: boolean;
  /** Also papers whose main category is another one (cross-lists). */
  cross: boolean;
  /** Days of arXiv to fetch when Kero wasn't open. */
  catchupDays: number;
  venues: Venue[];
  rss: FeedUrl[];
  /** OpenAlex search with each direction's keywords (journals and conferences anywhere). */
  topics: boolean;
  /** Semantic Scholar recommendations from the seed papers. */
  s2rec: boolean;
  /** Google Scholar alerts in Gmail. */
  scholarMail: boolean;
  /** Library papers whose new citations to follow. */
  cites: string[];
  /** Check on its own while Kero is open. */
  auto: boolean;
  /** Papers kept per direction by the first (local) pass. */
  perDir: number;
  /** Score with AI; at most this many papers a day. */
  ai: boolean;
  aiDaily: number;
  /** Write each direction's daily report with AI. */
  reports: boolean;
  notify: boolean;
  /** A short AI summary for every paper kept (not only the ones scored by AI). */
  sumAll: boolean;
  /** Language of the AI's summaries, reasons and reports: zh / en / ja / ko. */
  sumLang: SumLang;
  /** One line, or two or three sentences. */
  sumLen: SumLen;
}

export const SUM_LANGS = ["zh", "en", "ja", "ko"] as const;
export type SumLang = (typeof SUM_LANGS)[number];
export type SumLen = "line" | "para";

export type Vote = "up" | "down";

/** A paper as kept with a mark (enough to learn from and to list it later). */
export type Lite = Pick<RemotePaper, "key" | "title" | "authors" | "year" | "abstract" | "url" | "arxiv" | "doi" | "venue" | "date">;

export interface Mark {
  at: string;
  /** later: read later; added: in the library; read: looked at / marked read. */
  state?: "later" | "added" | "read";
  vote?: Vote;
  /** Why not (with 👎): off / basic / known. */
  why?: string;
  /** The direction it was rated in. */
  dir?: string;
  paperId?: string;
  paper?: Lite;
}

export type Marks = Record<string, Mark>;

/** Scores of one paper in one direction. */
export interface DirScore {
  /** First pass (this computer's word or AI vectors, keywords, people), 0–1. */
  l: number;
  /** The AI's relevance, 0–10. */
  ai?: number;
  /** Final: relevance × weight + followed author; 0–10+. */
  f: number;
}

export interface RadarPaper extends RemotePaper {
  /** Where it came from: "arxiv:cs.RO", "cross:cs.LG", "venue:T-RO", "rss:<name>", "topic", "s2rec",
   *  "author:<name>", "scholar", "cites:<title>". */
  src: string[];
  /** arXiv comments (project pages, code). */
  comment?: string;
  /** Per direction id. */
  d: Record<string, DirScore>;
  /** The AI's short summary, why it's relevant, and tags (code, real, sim, dataset, benchmark, survey, theory). */
  sum?: string;
  /** Language of `sum` and `why` (older days: the app's language then). */
  sl?: string;
  why?: string;
  tags?: string[];
  /** Followed authors on it. */
  followed?: string[];
  /** No abstract (common for IEEE in OpenAlex): ranked by title only. */
  noAbstract?: boolean;
  /** When it was found (ISO). */
  found: string;
}

export interface Report {
  md: string;
  at: string;
  model: string;
  /** Keys of the papers it was written from. */
  papers: string[];
}

export interface RunLog {
  at: string;
  by: string;
  manual: boolean;
  /** Papers per source. */
  counts: Record<string, number>;
  errors: string[];
  ai: { requests: number; papers: number; input: number; output: number };
}

export interface DayFile {
  v: 1;
  date: string;
  runs: RunLog[];
  /** Papers fetched today (after removing duplicates and ones you have). */
  fetched: number;
  /** Papers that passed the first pass, with scores. */
  papers: RadarPaper[];
  /** Daily report per direction id. */
  reports: Record<string, Report>;
  /** Mondays: the week's report per direction. */
  weekly?: Record<string, Report>;
}

/** When each source was last read (shared, so the other computer doesn't fetch it again). */
export interface RadarState {
  /** Last arXiv listing read (ISO). */
  arxiv?: string;
  /** Last check of journals, feeds, recommendations, people and mail (ISO). */
  other?: string;
  /** The last finished run. */
  last?: string;
}

// ---------------------------------------------------------------- files

async function readJson<T>(rel: string): Promise<T | null> {
  try {
    const raw = await api.dataRead(rel);
    return raw.trim() ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
const writeJson = (rel: string, v: unknown, pretty = 1) => api.dataWrite(rel, JSON.stringify(v, null, pretty));

const strs = (v: unknown, max = 40): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()).slice(0, max) : []);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

export function newDirection(name = "", o: Partial<Direction> = {}): Direction {
  return { id: newId("dir"), name, desc: "", weight: 1, cats: [], must: [], plus: [], exclude: [], authors: [], seeds: { collections: [], tags: [], mine: false }, ...o };
}

function cleanDirection(v: unknown): Direction | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  const seeds = (r.seeds && typeof r.seeds === "object" ? r.seeds : {}) as Record<string, unknown>;
  return {
    id: r.id,
    name: typeof r.name === "string" ? r.name : "",
    desc: typeof r.desc === "string" ? r.desc : "",
    weight: num(r.weight, 0.25, 3, 1),
    cats: strs(r.cats),
    must: strs(r.must),
    plus: strs(r.plus, 80),
    exclude: strs(r.exclude),
    authors: Array.isArray(r.authors)
      ? r.authors
          .filter((a): a is { name: string; openalex?: string } => !!a && typeof (a as { name?: unknown }).name === "string")
          .map((a) => ({ name: a.name, ...(typeof a.openalex === "string" && a.openalex ? { openalex: a.openalex } : {}) }))
          .slice(0, 80)
      : [],
    seeds: { collections: strs(seeds.collections), tags: strs(seeds.tags), mine: seeds.mine === true },
    ...(r.off === true ? { off: true } : {}),
  };
}

export async function loadProfile(): Promise<Profile | null> {
  const p = await readJson<Partial<Profile>>(PROFILE);
  if (!p) return null;
  return {
    v: 1,
    directions: (Array.isArray(p.directions) ? p.directions : []).map(cleanDirection).filter((d): d is Direction => !!d),
    about: typeof p.about === "string" ? p.about : "",
    updated: typeof p.updated === "string" ? p.updated : "",
  };
}
export const saveProfile = (p: Profile) => writeJson(PROFILE, { ...p, updated: new Date().toISOString() }, 2);

export const defaultSources = (): Sources => ({
  v: 1,
  arxiv: true,
  cross: true,
  catchupDays: 7,
  venues: [],
  rss: [],
  topics: true,
  s2rec: true,
  scholarMail: false,
  cites: [],
  auto: true,
  perDir: 50,
  ai: true,
  aiDaily: 200,
  reports: true,
  notify: true,
  sumAll: true,
  sumLang: "zh",
  sumLen: "line",
});

export async function loadSources(): Promise<Sources> {
  const s = await readJson<Partial<Sources>>(SOURCES);
  const d = defaultSources();
  if (!s) return d;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    v: 1,
    arxiv: bool(s.arxiv, d.arxiv),
    cross: bool(s.cross, d.cross),
    catchupDays: num(s.catchupDays, 1, 14, d.catchupDays),
    venues: (Array.isArray(s.venues) ? s.venues : [])
      .filter((x): x is Venue => !!x && typeof x.name === "string")
      .map((x): Venue => ({ ids: strs(x.ids, 12).filter((i) => /^S\d+$/.test(i)), name: x.name, kind: x.kind === "conference" ? "conference" : "journal", ...(typeof x.idsAt === "string" ? { idsAt: x.idsAt } : {}) }))
      .slice(0, 60),
    rss: (Array.isArray(s.rss) ? s.rss : []).filter((x): x is FeedUrl => !!x && typeof x.url === "string" && /^https:\/\//.test(x.url)).map((x) => ({ id: String(x.id || newId("rss")), url: x.url, name: String(x.name || x.url) })).slice(0, 60),
    topics: bool(s.topics, d.topics),
    s2rec: bool(s.s2rec, d.s2rec),
    scholarMail: bool(s.scholarMail, d.scholarMail),
    cites: strs(s.cites, 60),
    auto: bool(s.auto, d.auto),
    perDir: Math.round(num(s.perDir, 10, 150, d.perDir)),
    ai: bool(s.ai, d.ai),
    aiDaily: Math.round(num(s.aiDaily, 10, 2000, d.aiDaily)),
    reports: bool(s.reports, d.reports),
    notify: bool(s.notify, d.notify),
    sumAll: bool(s.sumAll, d.sumAll),
    sumLang: (SUM_LANGS as readonly string[]).includes(String(s.sumLang)) ? (s.sumLang as SumLang) : d.sumLang,
    sumLen: s.sumLen === "para" ? "para" : "line",
  };
}
export const saveSources = (s: Sources) => writeJson(SOURCES, s, 2);

export async function loadMarks(): Promise<Marks> {
  const m = await readJson<Marks>(MARKS);
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}

/** Marks without old "read" ones (90 days) and with at most 600 kept papers. */
export function trimMarks(m: Marks): Marks {
  const cutoff = Date.now() - 90 * 86400e3;
  const entries = Object.entries(m).filter(([, v]) => v && (v.state !== "read" || v.vote || new Date(v.at).getTime() > cutoff));
  const withPaper = entries.filter(([, v]) => v.paper).sort((a, b) => b[1].at.localeCompare(a[1].at));
  const drop = new Set(withPaper.slice(600).filter(([, v]) => v.state !== "later" && v.state !== "added").map(([k]) => k));
  return Object.fromEntries(entries.filter(([k]) => !drop.has(k)));
}
export const saveMarks = (m: Marks) => writeJson(MARKS, trimMarks(m), 0);

export function lite(p: RemotePaper): Lite {
  return { key: p.key, title: p.title, authors: p.authors.slice(0, 8), year: p.year, abstract: p.abstract.slice(0, 900), url: p.url, arxiv: p.arxiv, doi: p.doi, venue: p.venue, date: p.date };
}

/** Keys shown or fetched before (so feeds that repeat don't show the same paper again), by day. */
export type Seen = Record<string, string[]>;
export async function loadSeen(): Promise<Seen> {
  const s = await readJson<Seen>(SEEN);
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
}
export function saveSeen(s: Seen, today: string) {
  const cutoff = localDate(new Date(new Date(today + "T12:00").getTime() - 45 * 86400e3));
  return writeJson(SEEN, Object.fromEntries(Object.entries(s).filter(([d]) => d >= cutoff)), 0);
}

export const loadRadarState = async (): Promise<RadarState> => (await readJson<RadarState>(RADAR)) ?? {};
export const saveRadarState = (s: RadarState) => writeJson(RADAR, s);

export async function loadDay(date: string): Promise<DayFile | null> {
  const d = await readJson<DayFile>(dayPath(date));
  if (!d || !Array.isArray(d.papers)) return null;
  return { v: 1, date, runs: Array.isArray(d.runs) ? d.runs : [], fetched: Number(d.fetched) || 0, papers: d.papers.filter((p) => p && typeof p.key === "string"), reports: d.reports ?? {}, ...(d.weekly ? { weekly: d.weekly } : {}) };
}
export const saveDay = (d: DayFile) => writeJson(dayPath(d.date), d, 0);
export const emptyDay = (date: string): DayFile => ({ v: 1, date, runs: [], fetched: 0, papers: [], reports: {} });

/** The days that have a file, newest first (looked up from the last `n` days). */
export async function recentDays(n = KEEP_DAYS, from = new Date()): Promise<string[]> {
  return (await recentDayFiles(n, from)).map((d) => d.date);
}

/** The day files of the last `n` days, newest first (read in parallel). */
export async function recentDayFiles(n = KEEP_DAYS, from = new Date()): Promise<DayFile[]> {
  const dates = Array.from({ length: n }, (_, i) => localDate(new Date(from.getTime() - i * 86400e3)));
  const files = await Promise.all(dates.map((d) => loadDay(d).catch(() => null)));
  return files.filter((f): f is DayFile => !!f);
}

// ---------------------------------------------------------------- the first profile

/** The arXiv categories offered (more can be typed). */
export const CATEGORIES = [
  "cs.RO", "cs.CV", "cs.LG", "cs.AI", "cs.CL", "cs.HC", "cs.IR", "cs.MA", "cs.NE", "cs.SY", "eess.SY", "eess.SP", "eess.IV", "eess.AS",
  "stat.ML", "math.OC", "physics.app-ph", "physics.bio-ph", "cond-mat.soft", "q-bio.NC", "q-bio.QM",
];

/**
 * The profile, made the first time from the old subscriptions (keywords → "加分" words, authors,
 * categories; "cites" → a source), so nothing set up before is lost.
 */
export async function loadOrMigrate(name: string): Promise<{ profile: Profile; sources: Sources; migrated: boolean }> {
  const [p, s] = await Promise.all([loadProfile(), loadSources()]);
  if (p) return { profile: p, sources: s, migrated: false };
  const subs: FeedSub[] = await loadSubs();
  const active = subs.filter((x) => !x.paused);
  const profile: Profile = { v: 1, directions: [], about: "", updated: "" };
  if (active.some((x) => x.kind !== "cites")) {
    const d = newDirection(name);
    for (const x of active) {
      if (x.kind === "category") d.cats.push(x.query.trim());
      if (x.kind === "author") d.authors.push({ name: x.query.trim() });
      if (x.kind === "keyword") d.plus.push(...x.query.split(/[,;，；]/).map((k) => k.trim()).filter(Boolean));
    }
    d.cats = [...new Set(d.cats)];
    d.plus = [...new Set(d.plus)];
    profile.directions.push(d);
  }
  s.cites = [...new Set([...s.cites, ...active.filter((x) => x.kind === "cites").map((x) => x.query)])];
  // Papers kept for later in the old list stay "later".
  const old = await loadOldState().catch(() => null);
  const later = (old?.items ?? []).filter((i) => i.state === "later");
  if (later.length) {
    const m = await loadMarks();
    for (const i of later) m[i.key] = { at: i.foundAt, state: "later", paper: lite(i) };
    await saveMarks(m);
  }
  if (profile.directions.length || s.cites.length) {
    await saveProfile(profile);
    await saveSources(s);
  }
  return { profile, sources: s, migrated: profile.directions.length > 0 || s.cites.length > 0 };
}
