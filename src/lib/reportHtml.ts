// A project's report as one HTML file (v1.5): inline CSS, no scripts, no requests to anywhere,
// light and dark by the reader's system, fine on paper. The same document is the preview in the
// Report tab and the file the user saves or opens in a browser.
//
// Everything a person or a model wrote is escaped. The app has no Markdown-to-HTML function of
// its own (notes are drawn by the editor), so the small one below makes the HTML: it escapes the
// text first and then adds only its own tags, and a link only for a web or mail address.
import { countsText, editionTitle, langTools, periodText, ruleDigest, sectionKey, sectionsOf, type Edition, type SectionId } from "./report";
import type { Lang } from "../i18n";
import type { Project } from "./types";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

// ---------------------------------------------------------------- Markdown → HTML

// Finished pieces of HTML wait in `kept` behind these two private-use characters while the
// rest of the line is still being worked on.
const OPEN = "\uE000";
const CLOSE = "\uE001";

/** One line's inline Markdown: code, **bold**, *italic*, ~~struck~~, links. Not _this_: names_like_this stay whole. */
function inline(src: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `${OPEN}${kept.push(html) - 1}${CLOSE}`;
  let s = src.replace(/[\uE000\uE001]/g, "");
  // Code first: nothing inside it is Markdown.
  s = s.replace(/`([^`\n]+)`/g, (_m, code: string) => keep(`<code>${esc(code)}</code>`));
  // A sign written with a backslash is that sign.
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!~|<>])/g, (_m, ch: string) => keep(esc(ch)));
  s = esc(s);
  // An image leaves its description; a link to anything but a web or mail address its text.
  s = s.replace(/(!?)\[([^\]\n]*)\]\(([^)\s]+)(?:\s[^)\n]*)?\)/g, (_m, bang: string, label: string, url: string) => {
    if (bang || !/^(https?:\/\/|mailto:)/i.test(url)) return label;
    return `${keep(`<a href="${url}" target="_blank" rel="noopener noreferrer">`)}${label}${keep("</a>")}`;
  });
  // A bare web address.
  s = s.replace(/(^|[\s(（:：])(https?:\/\/[^\s()（）\uE000\uE001]+)/g, (_m, before: string, found: string) => {
    // The address ends before a quote or an angle bracket (escaped by now) and before closing punctuation.
    const stop = found.search(/&quot;|&#39;|&lt;|&gt;/);
    const url = stop >= 0 ? found.slice(0, stop) : found;
    const tail = /[.,:!?。，；：！？、]+$/.exec(url)?.[0] ?? "";
    const href = tail ? url.slice(0, -tail.length) : url;
    return `${before}${keep(`<a href="${href}" target="_blank" rel="noopener noreferrer">${href}</a>`)}${found.slice(href.length)}`;
  });
  s = s
    .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, "$1<em>$2</em>")
    .replace(/~~([^~\n]+?)~~/g, "<del>$1</del>");
  // A kept piece can hold another one (a backslash sign inside a link's address).
  for (let pass = 0; pass < 3 && s.includes(OPEN); pass++) s = s.replace(/\uE000(\d+)\uE001/g, (_m, n: string) => kept[Number(n)] ?? "");
  return s;
}

const LIST = /^(\s*)(?:([-*+•])|\d{1,9}[.)])\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** A list item's text; "[ ]" and "[x]" become boxes. */
function itemHtml(text: string): string {
  const box = /^\[([ xX])\]\s+(.*)$/.exec(text);
  return box ? `${box[1] === " " ? "☐" : "☑"} ${inline(box[2])}` : inline(text);
}

/** The list that starts at line `start`: its HTML and the first line after it. Deeper items nest. */
function listHtml(lines: string[], start: number): [string, number] {
  const out: string[] = [];
  const stack: { indent: number; tag: "ul" | "ol" }[] = [];
  let i = start;
  for (; i < lines.length; i++) {
    const m = LIST.exec(lines[i]);
    if (!m) {
      // Indented text continues the item above; an empty line between two items does not end the list.
      if (lines[i].trim() && /^\s+/.test(lines[i])) {
        out.push(`<br>${inline(lines[i].trim())}`);
        continue;
      }
      if (!lines[i].trim() && i + 1 < lines.length && LIST.test(lines[i + 1])) continue;
      break;
    }
    const indent = m[1].length;
    const tag = m[2] ? "ul" : "ol";
    while (stack.length && indent < stack[stack.length - 1].indent) out.push(`</li></${stack.pop()!.tag}>`);
    const top = stack[stack.length - 1];
    if (!top || indent > top.indent) {
      stack.push({ indent, tag });
      out.push(`<${tag}>`);
    } else {
      out.push("</li>");
      if (top.tag !== tag) {
        out.push(`</${top.tag}><${tag}>`);
        top.tag = tag;
      }
    }
    out.push(`<li>${itemHtml(m[3])}`);
  }
  while (stack.length) out.push(`</li></${stack.pop()!.tag}>`);
  return [out.join(""), i];
}

/**
 * Markdown as safe HTML: paragraphs, headings (h3 to h5: the page has its own h1 and h2), lists,
 * quotes, tables, code, rules. Raw HTML in the text is shown as text.
 */
export function mdToHtml(md: string, depth = 0): string {
  const lines = md.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`);
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      const tag = heading[1].length <= 2 ? "h3" : heading[1].length === 3 ? "h4" : "h5";
      out.push(`<${tag}>${inline(heading[2])}</${tag}>`);
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push("<hr>");
      i++;
      continue;
    }
    if (/^\s*>/.test(line) && depth < 3) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${mdToHtml(quote.join("\n"), depth + 1)}</blockquote>`);
      continue;
    }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      flush();
      const cells = (l: string) =>
        l
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => inline(c.trim()));
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
      );
      continue;
    }
    if (LIST.test(line)) {
      flush();
      const [html, next] = listHtml(lines, i);
      out.push(html);
      i = next;
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return out.join("\n");
}

// ---------------------------------------------------------------- the document

const CSS = `
:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#1f2328;--mut:#667085;--card:#fff;--line:#e6e3dc;--soft:#f3f1ec;--acc:#2a9d6a}
@media (prefers-color-scheme:dark){:root{--bg:#16181c;--fg:#e8e6e1;--mut:#9aa1ad;--card:#1e2126;--line:#2d3138;--soft:#24272d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans","Microsoft YaHei","Apple SD Gothic Neo","Noto Sans CJK SC",sans-serif;-webkit-text-size-adjust:100%;overflow-wrap:anywhere}
main{max-width:820px;margin:0 auto;padding:40px 20px 56px}
.k{margin:0;color:var(--acc);font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}
h1{font-size:28px;line-height:1.25;margin:4px 0 6px}
h2{font-size:13px;margin:36px 0 10px;color:var(--mut);font-weight:600;letter-spacing:.06em;text-transform:uppercase}
h3{font-size:16px;margin:22px 0 6px}
h4{font-size:15px;margin:16px 0 4px}
h5{font-size:14px;margin:14px 0 4px;color:var(--mut)}
p{margin:0 0 10px}
ul,ol{margin:0 0 10px;padding-left:22px}
li{margin:2px 0}
li>ul,li>ol{margin:2px 0 4px}
a{color:var(--acc)}
code{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--soft);border-radius:4px;padding:1px 5px}
pre{background:var(--soft);border-radius:8px;padding:10px 12px;overflow-x:auto}
pre code{background:none;padding:0}
blockquote{margin:0 0 10px;padding:2px 14px;border-left:3px solid var(--line);color:var(--mut)}
table{border-collapse:collapse;margin:0 0 12px;font-size:14px}
th,td{border:1px solid var(--line);padding:4px 10px;text-align:left;vertical-align:top}
th{background:var(--soft)}
hr{border:none;border-top:1px solid var(--line);margin:16px 0}
.meta{color:var(--mut);font-size:13px;margin:0 0 4px}
.goal{font-size:16px;margin:0 0 8px;white-space:pre-wrap}
.kw{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0;padding:0;list-style:none}
.kw li{margin:0;border:1px solid var(--line);border-radius:999px;padding:0 10px;font-size:12px;color:var(--mut)}
.tl{display:flex;flex-wrap:wrap;gap:8px 0;margin:0;padding:0;list-style:none}
.tl li{flex:1 1 110px;max-width:200px;margin:0;padding:12px 12px 0 0;border-top:2px solid var(--line);position:relative;font-size:12px;color:var(--mut)}
.tl li::before{content:"";position:absolute;top:-6px;left:0;width:10px;height:10px;border-radius:50%;background:var(--bg);border:2px solid var(--line)}
.tl li.on{border-top-color:var(--acc);color:var(--fg)}
.tl li.on::before{background:var(--acc);border-color:var(--acc)}
.tl b{display:block;font-weight:600}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px 24px 12px}
.card>h3:first-child{margin-top:0;font-size:20px;line-height:1.35}
.minor{margin-top:22px;padding-top:2px;border-top:1px solid var(--line);color:var(--mut);font-size:13px}
.minor h3{font-size:13px;margin:12px 0 4px}
details{border:1px solid var(--line);border-radius:10px;background:var(--card);margin:0 0 10px;padding:0 16px}
summary{cursor:pointer;padding:10px 0;font-weight:600}
summary span{font-weight:400;color:var(--mut);font-size:13px;margin-left:8px}
details>div{padding:0 0 6px}
footer{margin-top:44px;padding-top:14px;border-top:1px solid var(--line);color:var(--mut);font-size:12px}
@media print{
:root{--bg:#fff;--fg:#000;--mut:#555;--card:#fff;--line:#ccc;--soft:#f2f2f2}
main{max-width:none;padding:0}
.card{border:none;padding:0}
details{border:none;padding:0;break-inside:avoid}
summary{list-style:none}
summary::-webkit-details-marker{display:none}
h2,h3,h4{break-after:avoid}
a{color:inherit;text-decoration:none}
}
`;

const HTML_LANG: Record<Lang, string> = { zh: "zh-CN", en: "en", ja: "ja", ko: "ko" };

/**
 * The report: title, goal, a timeline of editions, this period in full, the earlier ones as
 * digests. `editions` oldest first; the fixed words are in the newest edition's language.
 */
export function reportHtml(project: Project, editions: Edition[]): string {
  const newest = editions[editions.length - 1];
  if (!newest) return "";
  const lang = newest.lang;
  const { t, fmtDate } = langTools(lang);
  const earlier = editions.slice(0, -1).reverse();
  const made = fmtDate(new Date(newest.createdAt));
  const accent = /^#[0-9a-fA-F]{6}$/.test(project.color) ? project.color : "";
  const goal = (project.question ?? "").trim();
  const keywords = (project.keywords ?? []).filter((k) => k.trim());
  const sections = sectionsOf(newest.detail, newest.reader);

  const goalHtml =
    goal || project.description.trim() || keywords.length
      ? `<section><h2>${esc(t("report.goal"))}</h2>
${goal ? `<p class="goal">${esc(goal)}</p>` : ""}
${project.description.trim() ? `<p class="meta">${esc(project.description.trim())}</p>` : ""}
${keywords.length ? `<ul class="kw">${keywords.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>` : ""}
</section>`
      : "";

  const timeline = `<section><h2>${esc(t("report.timeline"))}</h2>
<ol class="tl">${editions
    .map((e) => `<li${e === newest ? ' class="on"' : ""}><b>${esc(fmtDate(new Date(e.to)))}</b>${esc(editionTitle(e, t))}</li>`)
    .join("")}</ol>
</section>`;

  // "Also updated" is a small note under the period, not a part of the news.
  const part = (id: SectionId) => {
    const html = `<h3>${esc(t(sectionKey(id)))}</h3>\n${mdToHtml(newest.detail[id] ?? "")}`;
    return id === "updated" ? `<div class="minor">${html}</div>` : html;
  };
  const now = `<section><h2>${esc(t("report.thisPeriod"))}</h2>
<div class="card">
<h3>${esc(editionTitle(newest, t))}</h3>
<p class="meta">${esc(periodText(newest, t, fmtDate))} · ${esc(countsText(newest.counts, t))}</p>
<p class="meta">${esc(t(newest.ai ? "report.byAi" : "report.byRule"))}</p>
${sections.length ? sections.map(part).join("\n") : mdToHtml(newest.digest)}
</div>
</section>`;

  const before = earlier.length
    ? `<section><h2>${esc(t("report.earlier"))}</h2>
${earlier
  .map(
    (e) => `<details open><summary>${esc(periodText(e, t, fmtDate))}<span>${esc(editionTitle(e, t))}</span></summary>
<div>${mdToHtml(e.digest.trim() || ruleDigest(e, t))}</div></details>`,
  )
  .join("\n")}
</section>`
    : "";

  return `<!doctype html>
<html lang="${HTML_LANG[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(t("report.docTitle", { name: project.name }))}</title>
<style>${CSS}${accent ? `:root{--acc:${accent}}\n` : ""}</style>
</head>
<body>
<main>
<header>
<p class="k">${esc(t("report.kicker"))}</p>
<h1>${esc(project.name)}</h1>
<p class="meta">${esc(t("report.madeOn", { date: made, n: editions.reduce((s, e) => s + (e.merged ?? 1), 0) }))}</p>
</header>
${goalHtml}
${timeline}
${now}
${before}
<footer>${esc(made)} · ${esc(t("report.madeWith"))}</footer>
</main>
</body>
</html>
`;
}
