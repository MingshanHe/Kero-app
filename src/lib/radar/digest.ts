// A day of the paper radar as a file to share: Markdown (also inserted into the journal) or one
// self-contained HTML page (for the lab, or your own site). Each direction: its report, then the
// must-read and worth-a-look papers with their summaries and links.
import type { TKey } from "../../i18n";
import type { DayFile, Direction, RadarPaper } from "./model";
import { MUST, WORTH } from "./run";

type T = (key: TKey, vars?: Record<string, string | number>) => string;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : "");

function perDir(day: DayFile, d: Direction) {
  const list = day.papers.filter((p) => p.d[d.id]).sort((a, b) => (b.d[d.id]?.f ?? 0) - (a.d[d.id]?.f ?? 0));
  const hasAi = list.some((p) => p.d[d.id]?.ai !== undefined);
  const must = hasAi ? list.filter((p) => p.d[d.id].f >= MUST) : list.slice(0, 5);
  const worth = hasAi ? list.filter((p) => p.d[d.id].f >= WORTH && p.d[d.id].f < MUST) : list.slice(5, 15);
  const report = day.reports[d.id];
  const refs = report ? report.papers.map((k) => day.papers.find((p) => p.key === k)) : [];
  return { must, worth, report, refs };
}

/** "[P3]" → a link to the paper (Markdown). */
const mdRefs = (md: string, refs: (RadarPaper | undefined)[]) =>
  md.replace(/\[P(\d+)\]/g, (all, n) => {
    const p = refs[Number(n) - 1];
    return p && safeUrl(p.url) ? `[[${n}]](${p.url})` : all;
  });

export function digestMarkdown(day: DayFile, dirs: Direction[], t: T, forJournal = false): string {
  const out: string[] = [forJournal ? `## ${t("radar.title")}` : `# ${t("radar.title")} · ${day.date}`, ""];
  for (const d of dirs) {
    const { must, worth, report, refs } = perDir(day, d);
    if (!must.length && !worth.length) continue;
    out.push(`${forJournal ? "###" : "##"} ${d.name}`, "");
    if (report && !forJournal) out.push(mdRefs(report.md.replace(/^#{3}\s/gm, "### ").replace(/^#{4}\s/gm, "#### "), refs), "");
    const line = (p: RadarPaper) => `- ${safeUrl(p.url) ? `[${p.title}](${p.url})` : p.title}${p.sum ? ` — ${p.sum}` : ""} (${p.d[d.id].f.toFixed(1)})`;
    if (must.length) out.push(`**${t("radar.g.must")}**`, "", ...must.map(line), "");
    if (worth.length && !forJournal) out.push(`**${t("radar.g.worth")}**`, "", ...worth.map(line), "");
  }
  if (!forJournal) out.push("---", t("radar.thanksArxiv"));
  return out.join("\n");
}

/** Inline Markdown of a report line (bold, [Pn]) as safe HTML. */
function inlineHtml(s: string, refs: (RadarPaper | undefined)[]): string {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[P(\d+)\]/g, (all, n) => {
      const p = refs[Number(n) - 1];
      return p && safeUrl(p.url) ? `<a href="${esc(p.url)}" title="${esc(p.title)}">[${n}]</a>` : all;
    });
}

function reportHtml(md: string, refs: (RadarPaper | undefined)[]): string {
  const out: string[] = [];
  let list = false;
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    if (li) {
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${inlineHtml(li[1], refs)}</li>`);
      continue;
    }
    if (list) out.push("</ul>");
    list = false;
    if (!line.trim()) continue;
    if (/^###\s/.test(line)) out.push(`<h3>${inlineHtml(line.replace(/^###\s*/, ""), refs)}</h3>`);
    else if (/^#{2,6}\s/.test(line)) out.push(`<h4>${inlineHtml(line.replace(/^#+\s*/, ""), refs)}</h4>`);
    else out.push(`<p>${inlineHtml(line, refs)}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("\n");
}

export function digestHtml(day: DayFile, dirs: Direction[], t: T): string {
  const sections: string[] = [];
  for (const d of dirs) {
    const { must, worth, report, refs } = perDir(day, d);
    if (!must.length && !worth.length) continue;
    const card = (p: RadarPaper) => `<li class="p"><a href="${esc(safeUrl(p.url))}">${esc(p.title)}</a><span class="s">${p.d[d.id].f.toFixed(1)}</span>
<div class="a">${esc(p.authors.slice(0, 6).join(", "))}${p.authors.length > 6 ? " et al." : ""}${p.venue ? ` · ${esc(p.venue)}` : ""}</div>${p.sum ? `<div class="m">${esc(p.sum)}</div>` : ""}${p.why ? `<div class="w">→ ${esc(p.why)}</div>` : ""}</li>`;
    sections.push(`<section><h2>${esc(d.name)}</h2>${report ? `<div class="r">${reportHtml(report.md, refs)}</div>` : ""}
${must.length ? `<h4>${esc(t("radar.g.must"))}</h4><ol>${must.map(card).join("")}</ol>` : ""}
${worth.length ? `<h4>${esc(t("radar.g.worth"))}</h4><ol>${worth.map(card).join("")}</ol>` : ""}</section>`);
  }
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t("radar.title"))} · ${esc(day.date)}</title>
<style>
:root{--bg:#fbfaf7;--fg:#1f2328;--mut:#667085;--card:#fff;--line:#e6e3dc;--acc:#3b6fd8}
@media (prefers-color-scheme:dark){:root{--bg:#16181c;--fg:#e8e6e1;--mut:#9aa1ad;--card:#1e2126;--line:#2d3138;--acc:#7da2f0}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans","Noto Sans CJK SC",sans-serif}
main{max-width:860px;margin:0 auto;padding:28px 16px 48px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:19px;margin:32px 0 8px;padding-top:16px;border-top:1px solid var(--line)}
h3{font-size:16px;margin:10px 0 4px}h4{font-size:14px;margin:18px 0 6px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.r{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:4px 16px}
ol{padding-left:22px}.p{margin:0 0 12px}.p a{color:var(--fg);font-weight:600;text-decoration:none}.p a:hover{color:var(--acc)}
.s{margin-left:8px;font-size:12px;color:var(--acc);font-variant-numeric:tabular-nums}.a,.w{color:var(--mut);font-size:13px}.m{margin-top:2px}
a{color:var(--acc)}footer{margin-top:40px;color:var(--mut);font-size:12px}
</style></head><body><main>
<h1>${esc(t("radar.title"))}</h1><div class="a">${esc(day.date)} · ${esc(t("radar.summary", { fetched: day.fetched, kept: day.papers.length, must: day.papers.filter((p) => Object.values(p.d).some((s) => s.f >= MUST)).length }))}</div>
${sections.join("\n")}
<footer>${esc(t("radar.thanksArxiv"))} · Kero</footer>
</main></body></html>`;
}
