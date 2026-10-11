// Shared helpers for arXiv and Semantic Scholar (new-paper tracking and the citation graph).
// All requests go through the backend (`research_fetch`), which spaces them out per host.
import { api, errorText } from "./api";
import type { PaperMeta } from "./types";

export interface RemotePaper {
  /** Stable key: "arxiv:2401.01234", "doi:10.x/y" or "s2:<paperId>". */
  key: string;
  title: string;
  authors: string[];
  year: number | null;
  abstract: string;
  url: string;
  arxiv: string;
  doi: string;
  venue: string;
  /** ISO date (published / submitted) when known. */
  date: string;
  citations?: number;
}

const ARXIV = "https://export.arxiv.org/api/query";
const S2 = "https://api.semanticscholar.org/graph/v1";
const S2_FIELDS = "title,authors,year,abstract,externalIds,url,venue,publicationDate,citationCount";

export function stripArxivVersion(id: string): string {
  return id.trim().replace(/^arxiv:/i, "").replace(/v\d+$/i, "");
}

export function normDoi(doi: string): string {
  return doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:/i, "").toLowerCase();
}

export function remoteKey(p: { arxiv?: string; doi?: string; s2?: string }): string {
  if (p.arxiv) return `arxiv:${stripArxivVersion(p.arxiv)}`;
  if (p.doi) return `doi:${normDoi(p.doi)}`;
  return `s2:${p.s2 ?? ""}`;
}

/** Keys a library paper is known by (to tell "already in library"). */
export function libraryKeys(p: PaperMeta): string[] {
  const out: string[] = [];
  if (p.arxiv) out.push(`arxiv:${stripArxivVersion(p.arxiv)}`);
  if (p.doi) out.push(`doi:${normDoi(p.doi)}`);
  const m = /arxiv\.org\/(abs|pdf)\/([0-9.]+)/i.exec(p.url || "");
  if (m) out.push(`arxiv:${stripArxivVersion(m[2])}`);
  return out;
}

export function normTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, " ").trim();
}

/** Semantic Scholar id for a library paper, or null when it has no DOI/arXiv id. */
export function s2Id(p: PaperMeta): string | null {
  const keys = libraryKeys(p);
  const ax = keys.find((k) => k.startsWith("arxiv:"));
  if (ax) return `ARXIV:${ax.slice(6)}`;
  if (p.doi) return `DOI:${normDoi(p.doi)}`;
  return null;
}

async function fetchRetry(url: string): Promise<string> {
  try {
    return await api.researchFetch(url);
  } catch (e) {
    const msg = errorText(e);
    if (msg.includes("rate_limited")) {
      await new Promise((r) => setTimeout(r, 4000));
      return api.researchFetch(url);
    }
    throw e;
  }
}

// ---------------------------------------------------------------- arXiv

export function arxivQuery(kind: "keyword" | "author" | "category", q: string): string {
  const v = q.trim().replace(/"/g, "");
  if (kind === "category") return `cat:${v}`;
  if (kind === "author") return `au:"${v}"`;
  // Keywords: every comma/semicolon separated phrase must appear (title or abstract).
  const parts = v.split(/[,;，；]/).map((s) => s.trim()).filter(Boolean);
  return parts.map((p) => (p.includes(" ") ? `(ti:"${p}" OR abs:"${p}")` : `(ti:${p} OR abs:${p})`)).join(" AND ");
}

export async function arxivSearch(searchQuery: string, max = 25): Promise<RemotePaper[]> {
  const url = `${ARXIV}?search_query=${encodeURIComponent(searchQuery)}&sortBy=submittedDate&sortOrder=descending&max_results=${max}`;
  const xml = await fetchRetry(url);
  return parseArxivAtom(xml);
}

export function parseArxivAtom(xml: string): RemotePaper[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const out: RemotePaper[] = [];
  const entries = Array.from(doc.getElementsByTagName("entry"));
  for (const e of entries) {
    const text = (tag: string) => e.getElementsByTagName(tag)[0]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const idUrl = text("id");
    const m = /abs\/(.+)$/.exec(idUrl);
    if (!m) continue;
    const arxiv = stripArxivVersion(m[1]);
    const published = text("published");
    let doi = "";
    for (const el of Array.from(e.getElementsByTagName("*"))) {
      if (el.localName === "doi") doi = el.textContent?.trim() ?? "";
    }
    const cat = Array.from(e.getElementsByTagName("*")).find((el) => el.localName === "primary_category")?.getAttribute("term") ?? "";
    out.push({
      key: `arxiv:${arxiv}`,
      title: text("title"),
      authors: Array.from(e.getElementsByTagName("author")).map((a) => a.getElementsByTagName("name")[0]?.textContent?.trim() ?? "").filter(Boolean),
      year: published ? Number(published.slice(0, 4)) : null,
      abstract: text("summary"),
      url: `https://arxiv.org/abs/${arxiv}`,
      arxiv,
      doi,
      venue: cat ? `arXiv ${cat}` : "arXiv",
      date: published.slice(0, 10),
    });
  }
  return out;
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
  citationCount?: number;
}

export function fromS2(p: S2Paper): RemotePaper {
  const ext = p.externalIds ?? {};
  const arxiv = ext.ArXiv ? stripArxivVersion(ext.ArXiv) : "";
  const doi = ext.DOI ? normDoi(ext.DOI) : "";
  return {
    key: remoteKey({ arxiv, doi, s2: p.paperId }),
    title: p.title ?? "",
    authors: (p.authors ?? []).map((a) => a.name),
    year: p.year ?? null,
    abstract: p.abstract ?? "",
    url: arxiv ? `https://arxiv.org/abs/${arxiv}` : doi ? `https://doi.org/${doi}` : p.url ?? "",
    arxiv,
    doi,
    venue: p.venue ?? "",
    date: p.publicationDate ?? (p.year ? `${p.year}-01-01` : ""),
    citations: p.citationCount,
  };
}

/** Papers that cite `id` (newest first as far as the API allows). */
export async function s2Citations(id: string, limit = 100): Promise<RemotePaper[]> {
  const raw = await fetchRetry(`${S2}/paper/${encodeURIComponent(id)}/citations?fields=${S2_FIELDS}&limit=${limit}`);
  const v = JSON.parse(raw) as { data?: { citingPaper: S2Paper }[] };
  return (v.data ?? []).map((d) => d.citingPaper).filter((p) => p && p.paperId && p.title).map(fromS2);
}

/** Papers that `id` cites. */
export async function s2References(id: string, limit = 500): Promise<RemotePaper[]> {
  const raw = await fetchRetry(`${S2}/paper/${encodeURIComponent(id)}/references?fields=title,authors,year,externalIds,venue,citationCount&limit=${limit}`);
  const v = JSON.parse(raw) as { data?: { citedPaper: S2Paper }[] };
  return (v.data ?? []).map((d) => d.citedPaper).filter((p) => p && p.paperId && p.title).map(fromS2);
}

/** Library entry for a remote paper (then saved with api.libraryCreate). */
export function toPaperMeta(r: RemotePaper, tags: string[] = []): PaperMeta {
  const now = new Date().toISOString();
  return {
    id: "",
    title: r.title,
    authors: r.authors,
    year: r.year,
    venue: r.venue,
    entryType: r.arxiv && !r.doi ? "misc" : "article",
    volume: "",
    issue: "",
    pages: "",
    publisher: "",
    doi: r.doi,
    arxiv: r.arxiv,
    url: r.url,
    abstract: r.abstract,
    tags,
    collections: [],
    status: "unread",
    favorite: false,
    addedAt: now,
    updatedAt: now,
    pdf: null,
    sha256: "",
    originalName: "",
  };
}

/** Add a remote paper to the library, filling details from DOI/arXiv when possible. */
export async function addToLibrary(r: RemotePaper, tags: string[] = []): Promise<PaperMeta> {
  let meta = toPaperMeta(r, tags);
  const id = r.doi || (r.arxiv ? `arXiv:${r.arxiv}` : "");
  if (id) {
    try {
      const found = await api.lookupMetadata(id);
      meta = {
        ...meta,
        ...Object.fromEntries(Object.entries(found).filter(([k, v]) => k !== "id" && v !== "" && v !== null && !(Array.isArray(v) && v.length === 0))),
        tags,
        collections: [],
        status: "unread",
        id: "",
      } as PaperMeta;
    } catch {
      /* keep what the feed gave us */
    }
  }
  return api.libraryCreate(meta);
}
