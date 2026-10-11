import type { PaperMeta } from "./types";

function lastName(author: string): string {
  const a = author.trim();
  if (a.includes(",")) return a.split(",")[0].trim();
  const parts = a.split(/\s+/);
  return parts[parts.length - 1] ?? a;
}

function ascii(s: string): string {
  return s.normalize("NFKD").replace(/[^\w]/g, "").toLowerCase();
}

export function bibKey(p: PaperMeta): string {
  const first = p.authors[0] ? ascii(lastName(p.authors[0])) : "anon";
  const word = (p.title.split(/\s+/).find((w) => ascii(w).length > 3) ?? p.title.split(/\s+/)[0] ?? "").trim();
  return `${first || "anon"}${p.year ?? ""}${ascii(word)}` || p.id;
}

function esc(s: string): string {
  return s.replace(/([&%$#_])/g, "\\$1").replace(/\s+/g, " ").trim();
}

export function toBibtex(p: PaperMeta): string {
  const type =
    p.entryType === "inproceedings" ? "inproceedings" : p.entryType === "book" ? "book" : p.entryType === "article" ? "article" : "misc";
  const fields: [string, string][] = [];
  const add = (k: string, v: string | number | null | undefined, raw = false) => {
    if (v === null || v === undefined || String(v).trim() === "") return;
    fields.push([k, raw ? String(v) : esc(String(v))]);
  };
  add("title", `{${esc(p.title)}}`, true);
  add("author", p.authors.map(esc).join(" and "), true);
  add("year", p.year);
  if (type === "inproceedings") add("booktitle", p.venue);
  else if (type === "article") add("journal", p.venue);
  else if (p.venue && p.venue !== "arXiv") add("howpublished", p.venue);
  add("volume", p.volume);
  add("number", p.issue);
  add("pages", p.pages.replace(/-+/g, "--"));
  add("publisher", p.publisher);
  add("doi", p.doi, true);
  if (p.arxiv) {
    add("eprint", p.arxiv, true);
    add("archivePrefix", "arXiv", true);
  }
  add("url", p.url, true);
  const body = fields.map(([k, v]) => `  ${k} = {${v}}`).join(",\n");
  return `@${type}{${bibKey(p)},\n${body}\n}`;
}

export function toBibtexAll(papers: PaperMeta[]): string {
  const seen = new Map<string, number>();
  return (
    papers
      .map((p) => {
        let entry = toBibtex(p);
        const key = bibKey(p);
        const n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        if (n > 0) entry = entry.replace(`{${key},`, `{${key}${String.fromCharCode(97 + n)},`);
        return entry;
      })
      .join("\n\n") + "\n"
  );
}
