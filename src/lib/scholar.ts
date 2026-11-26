// The academic homepage (Library › Academic homepage): your publications and their citations,
// authors you follow and papers recommended for you. Kero never visits Google Scholar itself:
// - numbers, works, who cites you, followed authors' new papers and related papers come from
//   OpenAlex (open data, through the backend's research_fetch);
// - a Google Scholar profile you open in Chrome can be sent by the extension (1.1): "this is me"
//   (scholar/google-me.json) or "follow" (scholar/google-follows.json).
// Everything lives in the data folder (scholar/), so both computers see the same.
import { api } from "./api";
import { libraryKeys, normDoi, type RemotePaper } from "./research";
import type { PaperMeta } from "./types";

const OA = "https://api.openalex.org";
const LINKS = "scholar/links.json";
const CACHE = "scholar/cache.json";
export const NEWS = "scholar/news.json";
export const REFRESH_H = 20;

export interface GoogleProfile {
  user: string;
  name: string;
  affiliation: string;
  interests?: string[];
  photo?: string;
  stats?: { citations?: { all: number; recent: number }; h?: { all: number; recent: number }; i10?: { all: number; recent: number } };
  recentLabel?: string;
  perYear?: { year: number; count: number }[];
  papers?: { title: string; authors: string; venue: string; year: number | null; cites: number; link: string }[];
  url: string;
  importedAt: string;
}

export interface OaAuthor {
  id: string;
  name: string;
  institution: string;
  works: number;
  cites: number;
  h: number;
  i10: number;
  orcid: string;
}

export interface OaWork {
  id: string;
  title: string;
  year: number | null;
  date: string;
  venue: string;
  doi: string;
  cites: number;
  authors: string[];
  url: string;
}

/** A paper citing yours: which of yours it cites, and whether you're among its authors. */
export interface CitingWork extends OaWork {
  /** Ids of your works it cites (older caches: missing). */
  mine?: string[];
  self?: boolean;
}

export interface Follow {
  /** OpenAlex author id ("A123…"), once known. */
  openalex?: string;
  /** Google Scholar profile id, when followed from Scholar. */
  scholarUser?: string;
  name: string;
  institution: string;
  addedAt: string;
}

export interface Links {
  me?: { openalex: string; name: string; linkedAt: string };
  follows: Follow[];
}

export interface Cache {
  at: string;
  me?: { author: OaAuthor; byYear: { year: number; cites: number }[]; works: OaWork[]; citing: CitingWork[] };
  /** Citing papers already looked at (the rest are "new"). */
  citingSeen?: string[];
  /** Citations per work at the last refresh (what's new since). */
  prev?: Record<string, number>;
  /** New citations found by the last refreshes, per work, until you look. */
  fresh?: Record<string, number>;
  follows?: { at: string; works: (OaWork & { by: string })[] };
  recs?: { at: string; items: (OaWork & { because: string })[] };
}

async function readJson<T>(rel: string, fallback: T): Promise<T> {
  try {
    const raw = await api.dataRead(rel);
    return raw.trim() ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (rel: string, v: unknown) => api.dataWrite(rel, JSON.stringify(v, null, 1));

export const loadLinks = () => readJson<Links>(LINKS, { follows: [] }).then((l) => ({ ...l, follows: Array.isArray(l.follows) ? l.follows : [] }));
export const saveLinks = (l: Links) => writeJson(LINKS, l);
export const loadCache = () => readJson<Cache>(CACHE, { at: "" });
export const saveCache = (c: Cache) => writeJson(CACHE, c);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const pair = (v: unknown) => {
  const o = (v && typeof v === "object" ? v : {}) as { all?: unknown; recent?: unknown };
  return { all: num(o.all), recent: num(o.recent) };
};
/** A Scholar snapshot as the extension sent it, made safe to show (it comes from a web page). */
function googleProfile(v: unknown): GoogleProfile | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const stats = (r.stats && typeof r.stats === "object" ? r.stats : {}) as Record<string, unknown>;
  return {
    user: str(r.user),
    name: str(r.name),
    affiliation: str(r.affiliation),
    interests: Array.isArray(r.interests) ? r.interests.map(str).filter(Boolean) : [],
    photo: str(r.photo),
    stats: { citations: pair(stats.citations), h: pair(stats.h), i10: pair(stats.i10) },
    recentLabel: str(r.recentLabel),
    perYear: Array.isArray(r.perYear) ? r.perYear.map((x) => ({ year: num((x as { year?: unknown })?.year), count: num((x as { count?: unknown })?.count) })).filter((x) => x.year > 1900) : [],
    papers: Array.isArray(r.papers)
      ? r.papers.map((p) => {
          const q = (p ?? {}) as Record<string, unknown>;
          return { title: str(q.title), authors: str(q.authors), venue: str(q.venue), year: num(q.year) || null, cites: num(q.cites), link: str(q.link) };
        })
      : [],
    url: /^https:\/\/scholar\.google\./.test(str(r.url)) ? str(r.url) : "",
    importedAt: str(r.importedAt) || new Date(0).toISOString(),
  };
}
export const loadGoogleMe = () => readJson<unknown>("scholar/google-me.json", null).then(googleProfile);
export const loadGoogleFollows = () => readJson<unknown>("scholar/google-follows.json", []).then((v) => (Array.isArray(v) ? v.map(googleProfile).filter((x): x is GoogleProfile => !!x && !!x.user) : []));

// ---------------------------------------------------------------- OpenAlex

const short = (id: string) => id.replace(/^https?:\/\/openalex\.org\//, "");

interface RawAuthor {
  id: string;
  display_name: string;
  orcid?: string | null;
  works_count?: number;
  cited_by_count?: number;
  summary_stats?: { h_index?: number; i10_index?: number };
  last_known_institutions?: { display_name?: string }[];
  counts_by_year?: { year: number; cited_by_count: number }[];
}
interface RawWork {
  id: string;
  display_name?: string;
  title?: string;
  publication_year?: number | null;
  publication_date?: string;
  doi?: string | null;
  cited_by_count?: number;
  primary_location?: { source?: { display_name?: string } | null; landing_page_url?: string | null } | null;
  authorships?: { author?: { id?: string; display_name?: string } }[];
  related_works?: string[];
  referenced_works?: string[];
}

function author(a: RawAuthor): OaAuthor {
  return {
    id: short(a.id),
    name: a.display_name,
    institution: a.last_known_institutions?.[0]?.display_name ?? "",
    works: a.works_count ?? 0,
    cites: a.cited_by_count ?? 0,
    h: a.summary_stats?.h_index ?? 0,
    i10: a.summary_stats?.i10_index ?? 0,
    orcid: (a.orcid ?? "").replace(/^https?:\/\/orcid\.org\//, ""),
  };
}

function work(w: RawWork): OaWork {
  const doi = w.doi ? normDoi(w.doi) : "";
  return {
    id: short(w.id),
    title: (w.display_name ?? w.title ?? "").replace(/<[^>]+>/g, ""),
    year: w.publication_year ?? null,
    date: w.publication_date ?? "",
    venue: w.primary_location?.source?.display_name ?? "",
    doi,
    cites: w.cited_by_count ?? 0,
    authors: (w.authorships ?? []).map((x) => x.author?.display_name ?? "").filter(Boolean),
    url: doi ? `https://doi.org/${doi}` : (w.primary_location?.landing_page_url ?? `https://openalex.org/${short(w.id)}`),
  };
}

const WORK_FIELDS = "id,display_name,publication_year,publication_date,doi,cited_by_count,primary_location,authorships";
const get = async <T>(url: string): Promise<T> => JSON.parse(await api.researchFetch(url)) as T;

/** Authors matching a name (or one ORCID). */
export async function searchAuthors(q: string): Promise<OaAuthor[]> {
  const orcid = q.trim().match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i)?.[0];
  if (orcid) {
    const a = await get<RawAuthor>(`${OA}/authors/orcid:${orcid}`).catch(() => null);
    return a?.id ? [author(a)] : [];
  }
  const v = await get<{ results?: RawAuthor[] }>(`${OA}/authors?search=${encodeURIComponent(q.trim())}&per-page=8`);
  return (v.results ?? []).map(author);
}

/** Your numbers, works (newest first) and the latest papers citing them. */
export async function fetchMe(id: string): Promise<NonNullable<Cache["me"]>> {
  const a = await get<RawAuthor>(`${OA}/authors/${id}`);
  const works: OaWork[] = [];
  for (let page = 1; page <= 3; page++) {
    const v = await get<{ results?: RawWork[]; meta?: { count?: number } }>(`${OA}/works?filter=author.id:${id}&sort=publication_date:desc&per-page=200&page=${page}&select=${WORK_FIELDS}`);
    works.push(...(v.results ?? []).map(work));
    if ((v.results ?? []).length < 200) break;
  }
  const citing = await fetchCiting(id, works);
  return {
    author: author(a),
    byYear: (a.counts_by_year ?? []).map((c) => ({ year: c.year, cites: c.cited_by_count })).sort((x, y) => x.year - y.year),
    works,
    citing,
  };
}

/**
 * Papers of the last 12 months citing your works (the 150 most cited, 50 per request), newest
 * first, each with the works of yours it cites and whether it's a self-citation.
 */
export async function fetchCiting(myId: string, works: OaWork[]): Promise<CitingWork[]> {
  const ids = [...works].filter((w) => w.cites > 0).sort((x, y) => y.cites - x.cites).slice(0, 150).map((w) => w.id);
  const mine = new Set(works.map((w) => w.id));
  const since = new Date(Date.now() - 365 * 86400e3).toISOString().slice(0, 10);
  const out = new Map<string, CitingWork>();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const v = await get<{ results?: RawWork[] }>(
      `${OA}/works?filter=cites:${chunk.join("|")},from_publication_date:${since}&sort=publication_date:desc&per-page=100&select=${WORK_FIELDS},referenced_works`,
    ).catch(() => ({ results: [] as RawWork[] }));
    for (const r of v.results ?? []) {
      const w = work(r);
      const refs = (r.referenced_works ?? []).map(short).filter((x) => mine.has(x) && x !== w.id);
      const self = (r.authorships ?? []).some((a) => !!a.author?.id && short(a.author.id) === myId);
      const prev = out.get(w.id);
      out.set(w.id, { ...w, mine: [...new Set([...(prev?.mine ?? []), ...refs])], self });
    }
  }
  return [...out.values()].sort((a, b) => (b.date || String(b.year ?? "")).localeCompare(a.date || String(a.year ?? ""))).slice(0, 200);
}

/** Citing papers not looked at yet. */
export const newCiting = (c: Cache | null) => {
  const seen = new Set(c?.citingSeen ?? []);
  return c?.citingSeen ? (c.me?.citing ?? []).filter((w) => !seen.has(w.id)) : [];
};

/** Followed authors' papers from the last two months. */
export async function fetchFollows(follows: Follow[]): Promise<NonNullable<Cache["follows"]>> {
  const ids = follows.map((f) => f.openalex).filter((x): x is string => !!x);
  const out: (OaWork & { by: string })[] = [];
  const since = new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10);
  for (let i = 0; i < ids.length; i += 25) {
    const chunk = ids.slice(i, i + 25);
    const v = await get<{ results?: RawWork[] }>(
      `${OA}/works?filter=author.id:${chunk.join("|")},from_publication_date:${since}&sort=publication_date:desc&per-page=100&select=${WORK_FIELDS}`,
    );
    for (const r of v.results ?? []) {
      const by = (r.authorships ?? []).map((x) => x.author).find((x) => x?.id && chunk.includes(short(x.id)));
      out.push({ ...work(r), by: by?.display_name ?? "" });
    }
  }
  return { at: new Date().toISOString(), works: out };
}

/** Papers related to your most cited works (and starred papers), not yet in the library. */
export async function fetchRecs(me: OaWork[], library: PaperMeta[]): Promise<NonNullable<Cache["recs"]>> {
  const have = new Set(library.flatMap(libraryKeys));
  const seeds = [...me].sort((x, y) => y.cites - x.cites).slice(0, 8);
  const because = new Map<string, string>();
  for (const s of seeds) {
    const v = await get<RawWork>(`${OA}/works/${s.id}?select=id,related_works`).catch(() => null);
    for (const r of (v?.related_works ?? []).slice(0, 6)) if (!because.has(short(r))) because.set(short(r), s.title);
  }
  const ids = [...because.keys()].slice(0, 40);
  if (!ids.length) return { at: new Date().toISOString(), items: [] };
  const v = await get<{ results?: RawWork[] }>(`${OA}/works?filter=openalex:${ids.join("|")}&per-page=50&select=${WORK_FIELDS}`);
  const items = (v.results ?? [])
    .map(work)
    .filter((w) => !(w.doi && have.has(`doi:${w.doi}`)))
    .map((w) => ({ ...w, because: because.get(w.id) ?? "" }))
    .sort((x, y) => (y.year ?? 0) - (x.year ?? 0));
  return { at: new Date().toISOString(), items };
}

let running: Promise<Cache> | null = null;

/** Refresh everything that's due (one refresh at a time); new citations are counted and told to the pet. */
export function refresh(links: Links, library: PaperMeta[], force = false): Promise<Cache> {
  if (running) return running;
  running = refreshNow(links, library, force).finally(() => (running = null));
  return running;
}

async function refreshNow(links: Links, library: PaperMeta[], force: boolean): Promise<Cache> {
  const cache = await loadCache();
  const due = force || !cache.at || Date.now() - new Date(cache.at).getTime() > REFRESH_H * 3600e3;
  if (!due) return cache;
  const next: Cache = { ...cache, at: new Date().toISOString() };
  let failure: unknown = null;
  if (links.me) {
    try {
      const me = await fetchMe(links.me.openalex);
      // `prev` is the highest count seen per work, so a count that dips and recovers isn't "new".
      const prev = cache.prev ?? {};
      const fresh = { ...(cache.fresh ?? {}) };
      let gained = 0;
      if (cache.prev)
        for (const w of me.works) {
          const d = w.cites - (prev[w.id] ?? w.cites);
          if (d > 0) {
            fresh[w.id] = (fresh[w.id] ?? 0) + d;
            gained += d;
          }
        }
      next.me = me;
      // The first time, what's there counts as seen; later ones are "new" until looked at.
      if (!cache.citingSeen) next.citingSeen = me.citing.map((w) => w.id);
      next.prev = { ...prev, ...Object.fromEntries(me.works.map((w) => [w.id, Math.max(w.cites, prev[w.id] ?? 0)])) };
      next.fresh = fresh;
      if (gained > 0) await writeJson(NEWS, { at: next.at, cites: gained });
      next.recs = await fetchRecs(me.works, library).catch(() => cache.recs);
    } catch (e) {
      failure = e;
    }
  }
  if (links.follows.some((f) => f.openalex)) next.follows = await fetchFollows(links.follows).catch(() => cache.follows);
  if (failure) {
    // Keep what we had; try again next time instead of waiting 20 hours.
    await saveCache({ ...next, at: cache.at });
    throw failure;
  }
  await saveCache(next);
  return next;
}

/** A work as a remote paper (to add it to the library). */
export function toRemote(w: OaWork): RemotePaper {
  return {
    key: w.doi ? `doi:${w.doi}` : `oa:${w.id}`,
    title: w.title,
    authors: w.authors,
    year: w.year,
    abstract: "",
    url: w.url,
    arxiv: "",
    doi: w.doi,
    venue: w.venue,
    date: w.date,
    citations: w.cites,
  };
}

/** A title for comparison: letters and digits of any script, lower case. */
const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Is this work in the library already? */
export function inLibrary(w: OaWork, library: PaperMeta[]): PaperMeta | undefined {
  const t = titleKey(w.title);
  return library.find((p) => (w.doi && normDoi(p.doi || "") === w.doi) || (t.length >= 6 && titleKey(p.title) === t));
}
