// Google Scholar alerts as a radar source. Google Scholar has no public API and doesn't allow
// automated access to its pages, so Kero never visits it: you create alerts in Scholar (keywords,
// authors, "new citations to my articles") and Kero reads those e-mails in your connected Gmail —
// only messages from scholaralerts-noreply@google.com, read-only (nothing is marked or moved).
import { api } from "../api";
import { normDoi, stripArxivVersion } from "../research";
import { GMAIL_SCOPE } from "../types";
import type { Raw } from "./fetch";

export const SCHOLAR_FROM = "scholaralerts-noreply@google.com";

/** The real address behind a Scholar redirect link (scholar_url?url=…). */
function realUrl(href: string): string {
  try {
    const u = new URL(href, "https://scholar.google.com");
    const inner = u.searchParams.get("url");
    if (inner && /^https?:\/\//i.test(inner)) return inner;
    return /^https?:$/.test(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}

/** Papers in one alert e-mail (title links, the authors / venue line, the snippet). */
export function parseAlert(html: string): Raw[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>("a.gse_alrt_title, h3 a"));
  const out: Raw[] = [];
  const seen = new Set<string>();
  for (const a of links) {
    const title = (a.textContent ?? "").replace(/\s+/g, " ").replace(/^\[(PDF|HTML)\]\s*/i, "").trim();
    if (title.length < 8 || seen.has(title)) continue;
    seen.add(title);
    const url = realUrl(a.getAttribute("href") ?? "");
    // The next blocks: "A Author, B Author - Venue, 2026" and the snippet.
    const block = a.closest("h3") ?? a;
    const line = (block.nextElementSibling?.textContent ?? "").replace(/\s+/g, " ").trim();
    const snippetEl = block.nextElementSibling?.nextElementSibling;
    const snippet = (snippetEl?.classList.contains("gse_alrt_sni") || snippetEl?.tagName === "DIV" ? snippetEl.textContent ?? "" : "").replace(/\s+/g, " ").trim();
    const [who = "", where = ""] = line.split(/\s+-\s+/, 2);
    const arxivM = /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i.exec(url) ?? /arXiv:(\d{4}\.\d{4,5})/i.exec(line);
    const doiM = /(10\.\d{4,9}\/[^\s?#&]+)/.exec(decodeURIComponent(url));
    const arxiv = arxivM ? stripArxivVersion(arxivM[1]) : "";
    const doi = doiM ? normDoi(doiM[1]) : "";
    const year = Number(/\b(19|20)\d{2}\b/.exec(where)?.[0]) || null;
    out.push({
      key: arxiv ? `arxiv:${arxiv}` : doi ? `doi:${doi}` : `url:${url || title.toLowerCase()}`,
      title,
      authors: who.split(/,\s*/).map((s) => s.replace(/…/g, "").trim()).filter((s) => s && s.length < 60),
      year,
      abstract: snippet,
      url: arxiv ? `https://arxiv.org/abs/${arxiv}` : doi ? `https://doi.org/${doi}` : url,
      arxiv,
      doi,
      venue: where.replace(/,\s*(19|20)\d{2}.*$/, "").trim(),
      date: "",
      src: ["scholar"],
      // Scholar's snippet is a few lines, not the abstract.
      ...(snippet.length > 200 ? {} : { noAbstract: true }),
    });
  }
  return out;
}

/** Papers from Scholar alerts received since `since` (ISO; default the last 3 days), in every Gmail account. */
export async function scholarAlerts(since?: string): Promise<Raw[]> {
  const info = await api.getAppInfo();
  const accounts = info.accounts.filter((a) => (a.scopes ?? []).includes(GMAIL_SCOPE)).map((a) => a.email);
  if (!accounts.length) throw new Error("没有连接 Gmail（设置 → 账号）");
  const days = since ? Math.min(14, Math.max(1, Math.ceil((Date.now() - new Date(since).getTime()) / 86400e3) + 1)) : 3;
  const list = await api.gmailList({ accounts, label: null, query: `from:${SCHOLAR_FROM} newer_than:${days}d`, pageTokens: {} });
  const out: Raw[] = [];
  for (const t of list.threads.slice(0, 30)) {
    const msgs = await api.gmailThread(t.account, t.id).catch(() => []);
    for (const m of msgs) if (m.fromEmail.toLowerCase() === SCHOLAR_FROM && m.html) out.push(...parseAlert(m.html));
  }
  return out;
}
