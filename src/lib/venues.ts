// Journal / conference metrics for the library (sort by impact factor) and the watch list.
//
// The official Journal Impact Factor belongs to Clarivate (JCR) and can't be fetched freely, so a
// venue's IF is the one you type in; without it Kero shows OpenAlex's "2-year mean citedness"
// (open data, computed like the IF; OpenAlex calls it that too, the numbers differ from JCR), marked
// "≈". Stored in library/venues.json (synced).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { PaperMeta } from "./types";

export interface VenueInfo {
  /** Normalised name (the lookup key). */
  key: string;
  /** Name as the papers write it. */
  name: string;
  /** Other normalised spellings of the same venue. */
  aliases: string[];
  issn?: string;
  openalexId?: string;
  /** OpenAlex's name for it. */
  oaName?: string;
  /** The official IF you typed in. */
  impact?: number;
  impactYear?: number;
  /** OpenAlex 2-year mean citedness. */
  citedness?: number;
  hIndex?: number;
  homepage?: string;
  type?: string;
  publisher?: string;
  checkedAt?: string;
  /** Looked up and nothing matched. */
  notFound?: boolean;
}

export interface VenueStore {
  version: 1;
  venues: VenueInfo[];
}

export const VENUES_FILE = "library/venues.json";

/** "IEEE Transactions on Robotics (T-RO)" → "ieee transactions on robotics t ro" */
export function normVenue(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9一-鿿]+/g, " ")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/^the /, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Venues that are never journals: preprint servers and empty names. */
export const skipVenue = (name: string) => !normVenue(name) || /^(arxiv|biorxiv|medrxiv|ssrn|preprint|techrxiv|research square)\b/.test(normVenue(name));

export async function loadVenues(): Promise<VenueStore> {
  try {
    const raw = await api.dataRead(VENUES_FILE);
    const v = raw.trim() ? (JSON.parse(raw) as Partial<VenueStore>) : {};
    return { version: 1, venues: Array.isArray(v.venues) ? v.venues.filter((x) => x && typeof x.key === "string") : [] };
  } catch {
    return { version: 1, venues: [] };
  }
}

export async function saveVenues(store: VenueStore) {
  await api.dataWrite(VENUES_FILE, JSON.stringify(store, null, 1));
}

/** The venue entry for a paper's venue name (by key or alias). */
export function findVenue(store: VenueStore, name: string): VenueInfo | undefined {
  const k = normVenue(name);
  if (!k) return undefined;
  return store.venues.find((v) => v.key === k || v.aliases.includes(k));
}

/** The number to sort / show: your IF, else OpenAlex's ≈ value. */
export function venueMetric(v: VenueInfo | undefined): { value: number; approx: boolean } | null {
  if (!v) return null;
  if (typeof v.impact === "number" && v.impact > 0) return { value: v.impact, approx: false };
  if (typeof v.citedness === "number" && v.citedness > 0) return { value: v.citedness, approx: true };
  return null;
}

export const fmtMetric = (m: { value: number; approx: boolean }) => `${m.approx ? "≈" : ""}${m.value >= 100 ? Math.round(m.value) : m.value.toFixed(m.value >= 10 ? 1 : 2)}`;

// ---------------------------------------------------------------- OpenAlex

export interface OaSource {
  id: string;
  name: string;
  /** Abbreviations and other names ("IEEE Trans. Robot.", "NeurIPS"). */
  alt?: string[];
  issn?: string;
  homepage?: string;
  type?: string;
  publisher?: string;
  citedness?: number;
  hIndex?: number;
  works?: number;
}

const OA = "https://api.openalex.org";
const SELECT = "id,display_name,abbreviated_title,alternate_titles,issn_l,issn,homepage_url,type,summary_stats,host_organization_name,works_count";

function toSource(r: Record<string, unknown>): OaSource {
  const stats = (r.summary_stats ?? {}) as Record<string, number>;
  return {
    id: String(r.id ?? "").replace("https://openalex.org/", ""),
    name: String(r.display_name ?? ""),
    alt: [r.abbreviated_title as string, ...((r.alternate_titles as string[] | null) ?? [])].filter((x): x is string => typeof x === "string" && !!x),
    issn: (r.issn_l as string) || ((r.issn as string[] | null) ?? [])[0] || undefined,
    homepage: (r.homepage_url as string) || undefined,
    type: (r.type as string) || undefined,
    publisher: (r.host_organization_name as string) || undefined,
    citedness: typeof stats["2yr_mean_citedness"] === "number" ? stats["2yr_mean_citedness"] : undefined,
    hIndex: typeof stats.h_index === "number" ? stats.h_index : undefined,
    works: typeof r.works_count === "number" ? r.works_count : undefined,
  };
}

/** Journals / conferences matching a name (or an ISSN like 1552-3098). */
export async function searchSources(q: string, n = 8): Promise<OaSource[]> {
  const query = q.trim();
  if (!query) return [];
  if (/^\d{4}-?\d{3}[\dxX]$/.test(query)) {
    const issn = query.replace(/^(\d{4})-?/, "$1-").toUpperCase();
    try {
      const one = JSON.parse(await api.researchFetch(`${OA}/sources/issn:${issn}?select=${SELECT}`)) as Record<string, unknown>;
      return [toSource(one)];
    } catch {
      return [];
    }
  }
  const raw = await api.researchFetch(`${OA}/sources?search=${encodeURIComponent(query)}&per-page=${n}&select=${SELECT}`);
  const data = JSON.parse(raw) as { results?: Record<string, unknown>[] };
  return (data.results ?? []).map(toSource);
}

const STOP = new Set(["of", "on", "and", "the", "for", "in", "ieee", "acm", "international", "journal", "conference", "proceedings", "transactions", "letters"]);
/** "International Journal of Robotics Research" → "ijrr"; "IEEE Robotics and Automation Letters" → "ral". */
function acronyms(name: string): string[] {
  const words = normVenue(name).split(" ").filter(Boolean);
  const all = words.map((w) => w[0]).join("");
  const key = words.filter((w) => !STOP.has(w)).map((w) => w[0]).join("");
  return [all, key, words.filter((w) => w !== "the" && w !== "of" && w !== "and" && w !== "on" && w !== "for" && w !== "in").map((w) => w[0]).join("")];
}

/** How sure a search hit is the venue: 1 = same name (or abbreviation). */
export function matchScore(name: string, s: OaSource): number {
  const a = normVenue(name);
  if (!a) return 0;
  let best = 0;
  for (const cand of [s.name, ...(s.alt ?? [])]) {
    const b = normVenue(cand);
    if (!b) continue;
    if (a === b || a.replace(/ /g, "") === b.replace(/ /g, "")) return 1;
    const ta = new Set(a.split(" "));
    const tb = new Set(b.split(" "));
    const common = [...ta].filter((x) => tb.has(x)).length;
    best = Math.max(best, common / Math.max(ta.size, tb.size));
  }
  // An abbreviation written as initials ("IJRR", "RA-L", "T-RO" partly).
  const compact = a.replace(/ /g, "");
  if (compact.length >= 3 && compact.length <= 8 && acronyms(s.name).includes(compact)) best = Math.max(best, 0.9);
  return best;
}

export function applySource(v: VenueInfo, s: OaSource): VenueInfo {
  return {
    ...v,
    openalexId: s.id,
    oaName: s.name,
    issn: v.issn || s.issn,
    homepage: v.homepage || s.homepage,
    type: s.type,
    publisher: s.publisher,
    citedness: s.citedness,
    hIndex: s.hIndex,
    checkedAt: new Date().toISOString(),
    notFound: false,
  };
}

/** Venues of the library's papers, counted, with their entries (new ones created empty). */
export function libraryVenues(papers: PaperMeta[], store: VenueStore): { info: VenueInfo; papers: number }[] {
  const out = new Map<string, { info: VenueInfo; papers: number }>();
  for (const p of papers) {
    if (!p.venue || skipVenue(p.venue)) continue;
    const found = findVenue(store, p.venue);
    const info = found ?? { key: normVenue(p.venue), name: p.venue.trim(), aliases: [], issn: p.issn || undefined };
    const cur = out.get(info.key);
    if (cur) cur.papers++;
    else out.set(info.key, { info, papers: 1 });
  }
  return [...out.values()].sort((a, b) => b.papers - a.papers || a.info.name.localeCompare(b.info.name));
}

/** Look up the venues that have no OpenAlex data yet; confident matches are applied, the rest
 *  marked "not found" (fix them by hand in the dialog). */
export async function fillFromOpenAlex(
  store: VenueStore,
  list: VenueInfo[],
  onProgress?: (done: number, total: number) => void,
  signal?: { cancelled: boolean },
): Promise<VenueStore> {
  let venues = [...store.venues];
  const todo = list.filter((v) => !v.openalexId && !v.notFound);
  let done = 0;
  for (const v of todo) {
    if (signal?.cancelled) break;
    let next: VenueInfo = { ...v, checkedAt: new Date().toISOString() };
    try {
      const hits = await searchSources(v.issn || v.name, 5);
      const best = hits.map((h) => ({ h, s: v.issn && h.issn === v.issn ? 1 : matchScore(v.name, h) })).sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= 0.8) next = applySource(next, best.h);
      else next.notFound = true;
    } catch {
      /* offline / rate limited: try again later */
      break;
    }
    venues = [...venues.filter((x) => x.key !== next.key), next];
    onProgress?.(++done, todo.length);
  }
  return { version: 1, venues };
}

/** The venue store, reloaded when another computer changes it. */
export function useVenues() {
  const [store, setStore] = useState<VenueStore>({ version: 1, venues: [] });
  const reload = useCallback(() => void loadVenues().then(setStore), []);
  useEffect(() => {
    reload();
    let un: (() => void) | undefined;
    let alive = true;
    void api.onVaultChanged((paths) => paths.includes(VENUES_FILE) && reload()).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [reload]);
  const save = useCallback(async (next: VenueStore) => {
    setStore(next);
    await saveVenues(next);
  }, []);
  return { store, save, reload };
}
