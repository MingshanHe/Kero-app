// The paper radar's sources. Every request goes through the backend, which spaces them out per
// host (arXiv: one every 3 s) and keeps the optional OpenAlex / Semantic Scholar keys.
//
// - arXiv: the official daily RSS of the chosen categories (everything announced that day); days
//   Kero wasn't open are fetched from the API by submission date.
// - OpenAlex: followed journals and conferences, each direction's keywords, followed people.
// - Journal RSS / Atom (IEEE Xplore, ScienceDirect, Springer, Nature… tables of contents).
// - Semantic Scholar: recommendations from the seed papers (👎 ones as negative examples),
//   new papers citing library papers.
import { api, errorText } from "../api";
import { normDoi, s2Citations, stripArxivVersion, type RemotePaper } from "../research";
import type { Direction, Sources, Venue } from "./model";

/** A fetched paper before scoring. */
export interface Raw extends RemotePaper {
  src: string[];
  comment?: string;
  /** arXiv categories. */
  cats?: string[];
  noAbstract?: boolean;
}

const OA = "https://api.openalex.org";
const ARXIV_API = "https://export.arxiv.org/api/query";
const S2_FIELDS = "title,authors,year,abstract,externalIds,url,venue,publicationDate";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A research request, retried with back-off when the service says "too many requests". */
export async function getRetry(url: string, tries = 3): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      return await api.researchFetch(url);
    } catch (e) {
      if (!errorText(e).includes("rate_limited") || i >= tries - 1) throw e;
      await sleep(5000 * 2 ** i);
    }
  }
}

const clean = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const decode = (s: string) => {
  if (!/&[#a-z0-9]+;/i.test(s)) return s;
  const t = document.createElement("textarea");
  t.innerHTML = s;
  return t.value;
};

// ---------------------------------------------------------------- arXiv

/** Today's arXiv announcements in these categories (RSS: new papers, and cross-lists if asked). */
export async function arxivToday(cats: string[], cross: boolean): Promise<Raw[]> {
  if (!cats.length) return [];
  const out = new Map<string, Raw>();
  // One request carries several categories ("cs.RO+cs.CV"); keep URLs short.
  for (let i = 0; i < cats.length; i += 6) {
    const group = cats.slice(i, i + 6);
    const xml = await getRetry(`https://rss.arxiv.org/rss/${group.map(encodeURIComponent).join("+")}`);
    for (const r of parseArxivRss(xml, group, cross)) {
      const prev = out.get(r.key);
      if (prev) prev.src = [...new Set([...prev.src, ...r.src])];
      else out.set(r.key, r);
    }
  }
  return [...out.values()];
}

export function parseArxivRss(xml: string, asked: string[], cross: boolean): Raw[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const out: Raw[] = [];
  for (const it of Array.from(doc.getElementsByTagName("item"))) {
    const kids = Array.from(it.children);
    const get = (name: string) => kids.find((k) => k.localName === name)?.textContent?.trim() ?? "";
    const type = get("announce_type") || (/Announce Type:\s*(\S+)/.exec(get("description"))?.[1] ?? "new");
    if (type !== "new" && !(cross && type === "cross")) continue;
    const m = /arxiv\.org\/abs\/([^\s?#]+)/.exec(get("link")) ?? /oai:arXiv\.org:([^\s]+)/.exec(get("guid"));
    if (!m) continue;
    const arxiv = stripArxivVersion(m[1]);
    const cats = kids.filter((k) => k.localName === "category").map((k) => k.textContent?.trim() ?? "").filter(Boolean);
    const desc = get("description");
    const abstract = clean(desc.replace(/^[\s\S]*?Abstract:\s*/i, ""));
    const authors = get("creator")
      .split(/,\s*(?![^()]*\))/)
      .map((a) => a.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const date = (() => {
      const d = new Date(get("pubDate"));
      return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
    })();
    const main = asked.find((c) => cats[0] === c) ?? asked.find((c) => cats.includes(c)) ?? cats[0] ?? "";
    out.push({
      key: `arxiv:${arxiv}`,
      title: clean(get("title")),
      authors,
      year: date ? Number(date.slice(0, 4)) : null,
      abstract,
      url: `https://arxiv.org/abs/${arxiv}`,
      arxiv,
      doi: "",
      venue: cats[0] ? `arXiv ${cats[0]}` : "arXiv",
      date,
      src: [`${type === "cross" ? "cross" : "arxiv"}:${main}`],
      cats,
    });
  }
  return out;
}

const ymd = (d: string) => d.replace(/-/g, "");

/** Papers submitted in [from, to] (YYYY-MM-DD) in these categories, from the arXiv API. */
export async function arxivRange(cats: string[], from: string, to: string, max = 1500): Promise<Raw[]> {
  if (!cats.length) return [];
  const q = `(${cats.map((c) => `cat:${c}`).join(" OR ")}) AND submittedDate:[${ymd(from)}0000 TO ${ymd(to)}2359]`;
  const out: Raw[] = [];
  for (let start = 0; start < max; start += 200) {
    const xml = await getRetry(`${ARXIV_API}?search_query=${encodeURIComponent(q)}&sortBy=submittedDate&sortOrder=descending&start=${start}&max_results=200`);
    const page = parseAtom(xml, cats);
    out.push(...page);
    if (page.length < 200) break;
  }
  return out;
}

/** arXiv API (Atom) entries, with categories and comments. */
export function parseAtom(xml: string, asked: string[] = []): Raw[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const out: Raw[] = [];
  for (const e of Array.from(doc.getElementsByTagName("entry"))) {
    const all = Array.from(e.getElementsByTagName("*"));
    const text = (tag: string) => all.find((x) => x.localName === tag && x.parentElement === e)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const m = /abs\/(.+)$/.exec(text("id"));
    if (!m) continue;
    const arxiv = stripArxivVersion(m[1]);
    const published = text("published");
    const primary = all.find((x) => x.localName === "primary_category")?.getAttribute("term") ?? "";
    const cats = [primary, ...all.filter((x) => x.localName === "category").map((x) => x.getAttribute("term") ?? "")].filter((c, i, a) => c && a.indexOf(c) === i);
    const main = asked.includes(primary) ? primary : (asked.find((c) => cats.includes(c)) ?? primary);
    out.push({
      key: `arxiv:${arxiv}`,
      title: text("title"),
      authors: all.filter((x) => x.localName === "author").map((a) => a.getElementsByTagName("name")[0]?.textContent?.trim() ?? "").filter(Boolean),
      year: published ? Number(published.slice(0, 4)) : null,
      abstract: text("summary"),
      url: `https://arxiv.org/abs/${arxiv}`,
      arxiv,
      doi: all.find((x) => x.localName === "doi")?.textContent?.trim() ?? "",
      venue: primary ? `arXiv ${primary}` : "arXiv",
      date: published.slice(0, 10),
      src: [`${asked.length && !asked.includes(primary) ? "cross" : "arxiv"}:${main}`],
      cats,
      comment: text("comment") || undefined,
    });
  }
  return out;
}

/** An author's newest arXiv papers (people followed without an OpenAlex id). */
export async function arxivAuthor(name: string, max = 10): Promise<Raw[]> {
  const xml = await getRetry(`${ARXIV_API}?search_query=${encodeURIComponent(`au:"${name.replace(/"/g, "")}"`)}&sortBy=submittedDate&sortOrder=descending&max_results=${max}`);
  return parseAtom(xml).map((r) => ({ ...r, src: [`author:${name}`] }));
}

// ---------------------------------------------------------------- OpenAlex

interface OaWork {
  id: string;
  display_name?: string;
  publication_year?: number | null;
  publication_date?: string;
  doi?: string | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  primary_location?: { source?: { id?: string; display_name?: string; type?: string } | null; landing_page_url?: string | null } | null;
  locations?: { landing_page_url?: string | null; source?: { display_name?: string } | null }[];
  authorships?: { author?: { id?: string; display_name?: string } }[];
  ids?: Record<string, string>;
}
const OA_SELECT = "id,display_name,publication_year,publication_date,doi,abstract_inverted_index,primary_location,locations,authorships,ids";

/** OpenAlex keeps abstracts as word → positions. */
export function unInvert(ix: Record<string, number[]> | null | undefined): string {
  if (!ix) return "";
  const words: string[] = [];
  for (const [w, pos] of Object.entries(ix)) for (const p of pos) if (p < 3000) words[p] = w;
  return words.filter(Boolean).join(" ");
}

export function fromOpenAlex(w: OaWork, src: string): Raw {
  const doi = w.doi ? normDoi(w.doi) : "";
  const arxivUrl = (w.locations ?? []).map((l) => l.landing_page_url ?? "").find((u) => /arxiv\.org\/abs\//.test(u)) ?? "";
  const arxiv = arxivUrl ? stripArxivVersion(arxivUrl.replace(/^.*arxiv\.org\/abs\//, "")) : "";
  const abstract = unInvert(w.abstract_inverted_index);
  return {
    key: doi ? `doi:${doi}` : arxiv ? `arxiv:${arxiv}` : `oa:${w.id.replace(/^https?:\/\/openalex\.org\//, "")}`,
    title: clean(w.display_name ?? ""),
    authors: (w.authorships ?? []).map((a) => a.author?.display_name ?? "").filter(Boolean),
    year: w.publication_year ?? null,
    abstract,
    url: doi ? `https://doi.org/${doi}` : [w.primary_location?.landing_page_url ?? "", arxivUrl].find((u) => /^https?:\/\//i.test(u)) ?? "",
    arxiv,
    doi,
    venue: w.primary_location?.source?.display_name ?? "",
    date: w.publication_date ?? "",
    src: [src],
    ...(abstract ? {} : { noAbstract: true }),
  };
}

async function oaWorks(filter: string, src: string, extra = "", perPage = 100): Promise<Raw[]> {
  const raw = await getRetry(`${OA}/works?filter=${filter}&sort=publication_date:desc&per-page=${perPage}&select=${OA_SELECT}${extra}`);
  const v = JSON.parse(raw) as { results?: OaWork[] };
  return (v.results ?? []).filter((w) => w?.id && w.display_name).map((w) => fromOpenAlex(w, src));
}

export interface OaSource {
  id: string;
  name: string;
  type: string;
  issn: string;
  works: number;
}

/** Journals and conference proceedings matching a name (to follow them). */
export async function searchVenues(q: string): Promise<OaSource[]> {
  const raw = await getRetry(`${OA}/sources?search=${encodeURIComponent(q.trim())}&per-page=12&select=id,display_name,type,issn_l,works_count`);
  const v = JSON.parse(raw) as { results?: { id: string; display_name: string; type?: string; issn_l?: string | null; works_count?: number }[] };
  return (v.results ?? []).map((s) => ({ id: s.id.replace(/^https?:\/\/openalex\.org\//, ""), name: s.display_name, type: s.type ?? "", issn: s.issn_l ?? "", works: s.works_count ?? 0 }));
}

/** A conference's proceedings of this year and last year (each year is its own source in OpenAlex). */
async function conferenceIds(v: Venue): Promise<string[]> {
  const year = new Date().getFullYear();
  const name = v.name.replace(/\b(19|20)\d{2}\b/g, "").replace(/\s+/g, " ").trim();
  const found = await searchVenues(name);
  const ids = found
    .filter((s) => s.type === "conference" && [year, year - 1].some((y) => s.name.includes(String(y))))
    .map((s) => s.id);
  return ids.length ? ids.slice(0, 4) : v.ids;
}

/**
 * New works in followed journals / conferences published since `since` (YYYY-MM-DD).
 * Returns the venues too, with conference ids refreshed once a month.
 */
export async function venueWorks(venues: Venue[], since: string): Promise<{ papers: Raw[]; venues: Venue[] }> {
  const next: Venue[] = [];
  for (const v of venues) {
    if (v.kind === "conference" && (!v.idsAt || Date.now() - new Date(v.idsAt).getTime() > 30 * 86400e3)) {
      const ids = await conferenceIds(v).catch(() => v.ids);
      next.push({ ...v, ids, idsAt: new Date().toISOString() });
    } else next.push(v);
  }
  const papers: Raw[] = [];
  for (const v of next) {
    if (!v.ids.length) continue;
    papers.push(...(await oaWorks(`primary_location.source.id:${v.ids.join("|")},from_publication_date:${since}`, `venue:${v.name}`)));
  }
  return { papers, venues: next };
}

/** Journal and conference papers anywhere matching a direction's keywords. */
export async function topicWorks(d: Direction, since: string): Promise<Raw[]> {
  const words = (d.must.length ? d.must : d.plus).slice(0, 8);
  if (!words.length) return [];
  // Boolean search over titles and abstracts (OpenAlex's `search` takes AND / OR / quotes).
  const q = words.map((w) => (/\s/.test(w) ? `"${w.replace(/"/g, "")}"` : w.replace(/[(),:|"]/g, ""))).join(" OR ");
  return oaWorks(`from_publication_date:${since},primary_location.source.type:journal|conference`, "topic", `&search=${encodeURIComponent(q)}`, 60);
}

/** New works of followed people with an OpenAlex id. */
export async function authorWorks(ids: { name: string; openalex: string }[], since: string): Promise<Raw[]> {
  const out: Raw[] = [];
  for (let i = 0; i < ids.length; i += 25) {
    const part = ids.slice(i, i + 25);
    const got = await oaWorks(`author.id:${part.map((a) => a.openalex).join("|")},from_publication_date:${since}`, "author", "", 100);
    out.push(...got);
  }
  return out;
}

// ---------------------------------------------------------------- RSS / Atom

/** A journal's table of contents (RSS 2.0, RSS 1.0 / RDF or Atom). */
export function parseFeed(xml: string, name: string): Raw[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return [];
  const items = Array.from(doc.getElementsByTagName("item")).concat(Array.from(doc.getElementsByTagName("entry")));
  const out: Raw[] = [];
  for (const it of items) {
    const kids = Array.from(it.getElementsByTagName("*"));
    const all = (n: string) => kids.filter((k) => k.localName === n);
    const get = (n: string) => all(n)[0]?.textContent?.trim() ?? "";
    const title = clean(decode(get("title")));
    if (!title) continue;
    const linkEl = all("link")[0];
    const rawLink = (linkEl?.getAttribute("href") ?? linkEl?.textContent ?? "").trim();
    // Only web links (a feed is outside data).
    const link = /^https?:\/\//i.test(rawLink) ? rawLink : "";
    const ident = [get("doi"), ...all("identifier").map((x) => x.textContent ?? ""), link].join(" ");
    const doiM = /(10\.\d{4,9}\/[^\s"<>]+)/.exec(decodeURIComponent(ident));
    const doi = doiM ? normDoi(doiM[1].replace(/[.,;]+$/, "")) : "";
    const desc = clean(decode(get("description") || get("summary") || get("content") || get("abstract")));
    const authors = [...all("creator"), ...all("author").map((a) => a.getElementsByTagName("name")[0] ?? a)]
      .flatMap((x) => (x.textContent ?? "").split(/;\s*|,\s*(?=[A-Z][^,]*\s)/))
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter((s) => s && s.length < 80);
    const when = get("pubDate") || get("date") || get("published") || get("updated") || get("publicationDate");
    const d = new Date(when);
    const date = Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
    out.push({
      key: doi ? `doi:${doi}` : `url:${link || title.toLowerCase()}`,
      title,
      authors: [...new Set(authors)],
      year: date ? Number(date.slice(0, 4)) : null,
      // Some feeds put only the journal issue in the description.
      abstract: desc.length > 120 ? desc : "",
      url: doi ? `https://doi.org/${doi}` : link,
      arxiv: "",
      doi,
      venue: name,
      date,
      src: [`rss:${name}`],
      ...(desc.length > 120 ? {} : { noAbstract: true }),
    });
  }
  return out;
}

export async function feedWorks(feeds: Sources["rss"]): Promise<{ papers: Raw[]; errors: string[] }> {
  const papers: Raw[] = [];
  const errors: string[] = [];
  for (const f of feeds) {
    try {
      papers.push(...parseFeed(await api.researchFeed(f.url), f.name));
    } catch (e) {
      errors.push(`${f.name}: ${errorText(e)}`);
    }
  }
  return { papers, errors };
}

// ---------------------------------------------------------------- Semantic Scholar

interface S2Paper {
  paperId: string;
  title?: string;
  authors?: { name: string }[];
  year?: number | null;
  abstract?: string | null;
  externalIds?: Record<string, string> | null;
  url?: string;
  venue?: string;
  publicationDate?: string | null;
}

function fromS2(p: S2Paper, src: string): Raw {
  const ext = p.externalIds ?? {};
  const arxiv = ext.ArXiv ? stripArxivVersion(ext.ArXiv) : "";
  const doi = ext.DOI ? normDoi(ext.DOI) : "";
  return {
    key: arxiv ? `arxiv:${arxiv}` : doi ? `doi:${doi}` : `s2:${p.paperId}`,
    title: p.title ?? "",
    authors: (p.authors ?? []).map((a) => a.name),
    year: p.year ?? null,
    abstract: p.abstract ?? "",
    url: arxiv ? `https://arxiv.org/abs/${arxiv}` : doi ? `https://doi.org/${doi}` : (p.url ?? ""),
    arxiv,
    doi,
    venue: p.venue ?? "",
    date: p.publicationDate ?? (p.year ? `${p.year}-01-01` : ""),
    src: [src],
    ...(p.abstract ? {} : { noAbstract: true }),
  };
}

/** Recent papers like the positive ones and unlike the negative ones (ids "ARXIV:…" / "DOI:…"). */
export async function s2Recommend(positive: string[], negative: string[], limit = 100): Promise<Raw[]> {
  if (!positive.length) return [];
  const raw = await api.researchPost(`https://api.semanticscholar.org/recommendations/v1/papers?fields=${S2_FIELDS}&limit=${limit}`, {
    positivePaperIds: positive.slice(0, 100),
    negativePaperIds: negative.slice(0, 100),
  });
  const v = JSON.parse(raw) as { recommendedPapers?: S2Paper[] };
  return (v.recommendedPapers ?? []).filter((p) => p?.paperId && p.title).map((p) => fromS2(p, "s2rec"));
}

/** New papers citing a library paper (this year and last). */
export async function citing(id: string, title: string): Promise<Raw[]> {
  const year = new Date().getFullYear();
  return (await s2Citations(id, 100)).filter((r) => !r.year || r.year >= year - 1).map((r) => ({ ...r, src: [`cites:${title.slice(0, 40)}`], ...(r.abstract ? {} : { noAbstract: true }) }));
}

/** "ARXIV:…" / "DOI:…" for Semantic Scholar, or null. */
export function s2Ref(p: { arxiv?: string; doi?: string }): string | null {
  if (p.arxiv) return `ARXIV:${stripArxivVersion(p.arxiv)}`;
  if (p.doi) return `DOI:${normDoi(p.doi)}`;
  return null;
}
