// "My papers" for the radar: your own papers as seeds (a direction can use them). Imported from
// the Google Scholar profile the browser extension sent ("This is me"), a BibTeX file (Scholar's
// profile can export one), or an author id at OpenAlex / Semantic Scholar / ORCID. Kept in
// feeds/mine.json.
import { api } from "../api";
import { normDoi, normTitle, stripArxivVersion } from "../research";
import { loadGoogleMe, loadLinks } from "../scholar";
import { getRetry, unInvert } from "./fetch";

export const MINE = "feeds/mine.json";

export interface MinePaper {
  title: string;
  abstract?: string;
  year?: number | null;
  doi?: string;
  arxiv?: string;
}

export interface Mine {
  papers: MinePaper[];
  /** Where they came from: "scholar", "bibtex", "openalex", "orcid", "s2". */
  from: string[];
  at: string;
}

export async function loadMineFile(): Promise<Mine> {
  try {
    const raw = await api.dataRead(MINE);
    const v = raw.trim() ? (JSON.parse(raw) as Partial<Mine>) : {};
    return { papers: Array.isArray(v.papers) ? v.papers.filter((p) => p && typeof p.title === "string" && p.title.trim()) : [], from: Array.isArray(v.from) ? v.from : [], at: String(v.at ?? "") };
  } catch {
    return { papers: [], from: [], at: "" };
  }
}
export const loadMine = async () => (await loadMineFile()).papers;
export const saveMine = (m: Mine) => api.dataWrite(MINE, JSON.stringify({ ...m, at: new Date().toISOString() }, null, 1));

/** Add papers (same title = same paper; a new abstract or id fills in). */
export function mergeMine(list: MinePaper[], more: MinePaper[]): MinePaper[] {
  const byTitle = new Map(list.map((p) => [normTitle(p.title), { ...p }]));
  for (const p of more) {
    const k = normTitle(p.title);
    if (k.length < 6) continue;
    const prev = byTitle.get(k);
    if (prev) Object.assign(prev, { abstract: prev.abstract || p.abstract, doi: prev.doi || p.doi, arxiv: prev.arxiv || p.arxiv, year: prev.year ?? p.year });
    else byTitle.set(k, p);
  }
  return [...byTitle.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, 400);
}

// ---------------------------------------------------------------- BibTeX

/** Entries of a BibTeX file (title, abstract, year, DOI, arXiv id). */
export function parseBibtex(text: string): MinePaper[] {
  const out: MinePaper[] = [];
  const entries = text.split(/(?=@\w+\s*[{(])/);
  for (const e of entries) {
    if (!/^@\w+\s*[{(]/.test(e) || /^@(comment|string|preamble)/i.test(e)) continue;
    const field = (name: string) => {
      const m = new RegExp(`(?:^|[,\\s])${name}\\s*=\\s*`, "i").exec(e);
      if (!m) return "";
      let i = m.index + m[0].length;
      const open = e[i];
      if (open === "{") {
        let depth = 0;
        const start = ++i;
        for (; i < e.length; i++) {
          if (e[i] === "{") depth++;
          else if (e[i] === "}") {
            if (depth === 0) break;
            depth--;
          }
        }
        return e.slice(start, i);
      }
      if (open === '"') {
        const end = e.indexOf('"', i + 1);
        return end > i ? e.slice(i + 1, end) : "";
      }
      return /^[^,}\s]+/.exec(e.slice(i))?.[0] ?? "";
    };
    const tidy = (s: string) => s.replace(/[{}]/g, "").replace(/\\[a-zA-Z]+\s?/g, "").replace(/\s+/g, " ").trim();
    const title = tidy(field("title"));
    if (!title) continue;
    const eprint = tidy(field("eprint")) || /arxiv[.:\s]*(\d{4}\.\d{4,5})/i.exec(`${field("journal")} ${field("note")} ${field("url")}`)?.[1] || "";
    out.push({
      title,
      abstract: tidy(field("abstract")) || undefined,
      year: Number(tidy(field("year"))) || null,
      doi: field("doi") ? normDoi(tidy(field("doi"))) : undefined,
      arxiv: eprint ? stripArxivVersion(eprint) : undefined,
    });
  }
  return out;
}

// ---------------------------------------------------------------- services

const OA = "https://api.openalex.org";

/** Works of an OpenAlex author ("A123…"), newest first, with abstracts. */
export async function openAlexWorks(id: string): Promise<MinePaper[]> {
  const raw = await getRetry(`${OA}/works?filter=author.id:${encodeURIComponent(id)}&sort=publication_date:desc&per-page=200&select=display_name,publication_year,doi,abstract_inverted_index,locations`);
  const v = JSON.parse(raw) as { results?: { display_name?: string; publication_year?: number; doi?: string | null; abstract_inverted_index?: Record<string, number[]> | null; locations?: { landing_page_url?: string | null }[] }[] };
  return (v.results ?? [])
    .filter((w) => w.display_name)
    .map((w) => {
      const ax = (w.locations ?? []).map((l) => l.landing_page_url ?? "").find((u) => /arxiv\.org\/abs\//.test(u));
      return {
        title: w.display_name!.replace(/<[^>]+>/g, ""),
        abstract: unInvert(w.abstract_inverted_index) || undefined,
        year: w.publication_year ?? null,
        doi: w.doi ? normDoi(w.doi) : undefined,
        arxiv: ax ? stripArxivVersion(ax.replace(/^.*arxiv\.org\/abs\//, "")) : undefined,
      };
    });
}

/** Works by ORCID (through OpenAlex). */
export async function orcidWorks(orcid: string): Promise<MinePaper[]> {
  const o = /\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i.exec(orcid)?.[0];
  if (!o) throw new Error("ORCID 格式不对（0000-0000-0000-0000）");
  const a = JSON.parse(await getRetry(`${OA}/authors/orcid:${o}`)) as { id?: string };
  if (!a.id) throw new Error("not_found");
  return openAlexWorks(a.id.replace(/^https?:\/\/openalex\.org\//, ""));
}

/** Works of a Semantic Scholar author id (the number in semanticscholar.org/author/…/123). */
export async function s2Works(id: string): Promise<MinePaper[]> {
  const n = /(\d{3,})\/?$/.exec(id.trim())?.[1];
  if (!n) throw new Error("Semantic Scholar 作者 ID 格式不对");
  const raw = await getRetry(`https://api.semanticscholar.org/graph/v1/author/${n}/papers?fields=title,abstract,year,externalIds&limit=500`);
  const v = JSON.parse(raw) as { data?: { title?: string; abstract?: string | null; year?: number | null; externalIds?: Record<string, string> | null }[] };
  return (v.data ?? [])
    .filter((p) => p.title)
    .map((p) => ({ title: p.title!, abstract: p.abstract ?? undefined, year: p.year ?? null, doi: p.externalIds?.DOI ? normDoi(p.externalIds.DOI) : undefined, arxiv: p.externalIds?.ArXiv ? stripArxivVersion(p.externalIds.ArXiv) : undefined }));
}

/** The Scholar profile the extension sent ("This is me"): titles only. */
export async function scholarMine(): Promise<MinePaper[]> {
  const me = await loadGoogleMe();
  return (me?.papers ?? []).filter((p) => p.title).map((p) => ({ title: p.title, year: p.year }));
}

/** The academic homepage's "this is me" OpenAlex author, if linked. */
export async function linkedAuthor(): Promise<string | null> {
  const l = await loadLinks().catch(() => null);
  return l?.me?.openalex ?? null;
}
