// Text of a PDF as lines and paragraphs in reading order (two-column papers included), with
// running headers / footers and page numbers removed, hyphenation undone, and figure / table
// captions with the region of the page they describe. Used to compare two versions of a paper
// and to find a question's quoted text again in a new version.
import { pdfjs, type PDFDocumentProxy } from "./pdf";

/** One line of text; coordinates are 0–1 of the page (top-down). */
export interface TLine {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Font height in PDF points. */
  size: number;
}

export interface PageText {
  page: number;
  width: number;
  height: number;
  lines: TLine[];
}

export interface Para {
  page: number;
  y: number;
  text: string;
  /** Normalised text (comparison key). */
  key: string;
  caption?: Caption;
}

export interface Caption {
  kind: "figure" | "table";
  /** The number as written ("3", "IV"). */
  num: string;
  /** Caption text without "Figure 3:". */
  body: string;
  page: number;
  /** Region of the figure / table on its page (0–1), without the caption. */
  region: { x: number; y: number; w: number; h: number } | null;
}

export interface DocText {
  pages: PageText[];
  paras: Para[];
  captions: Caption[];
  words: number;
  bodySize: number;
}

const CJK = /[぀-ヿ㐀-鿿가-힯豈-﫿]/;

/** Comparison form: NFKC (ligatures), one space, no soft hyphens, straight quotes, lower case. */
export function normText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/­/g, "")
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Join two pieces of text that were on separate lines (undoing "exam-\nple"). */
function joinLines(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  if (CJK.test(a.slice(-1)) && CJK.test(b[0])) return a + b;
  return `${a} ${b}`;
}

interface Item {
  x: number;
  base: number;
  top: number;
  w: number;
  h: number;
  str: string;
}

/** Lines of one page: items on the same baseline, split where a wide gap separates columns. */
async function pageLines(doc: PDFDocumentProxy, n: number): Promise<PageText> {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items: Item[] = [];
  for (const it of content.items) {
    if (!("str" in it) || !it.str.trim()) continue;
    const tx = pdfjs.Util.transform(vp.transform, it.transform) as number[];
    // Rotated text (an arXiv stamp in the margin, rotated table headers) is left out.
    if (Math.abs(tx[1]) > 0.01 * Math.abs(tx[0]) + 0.01 || Math.abs(tx[2]) > 0.01 * Math.abs(tx[3]) + 0.01) continue;
    const h = Math.hypot(tx[2], tx[3]) || it.height || 10;
    items.push({ x: tx[4], base: tx[5], top: tx[5] - h, w: it.width, h, str: it.str });
  }
  items.sort((a, b) => a.base - b.base || a.x - b.x);
  // Group by baseline.
  const rows: Item[][] = [];
  for (const it of items) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].base - it.base) < Math.min(row[0].h, it.h) * 0.45) row.push(it);
    else rows.push([it]);
  }
  const lines: TLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let cur: Item[] = [];
    const flush = () => {
      if (!cur.length) return;
      let text = "";
      let end = -Infinity;
      for (const it of cur) {
        const gap = it.x - end;
        if (text && gap > it.h * 0.12 && !text.endsWith(" ") && !it.str.startsWith(" ")) text += CJK.test(text.slice(-1)) && CJK.test(it.str[0]) ? "" : " ";
        text += it.str;
        end = Math.max(end, it.x + it.w);
      }
      const x0 = cur[0].x;
      const top = Math.min(...cur.map((i) => i.top));
      const bottom = Math.max(...cur.map((i) => i.base));
      const size = cur.reduce((m, i) => Math.max(m, i.h), 0);
      const t = text.replace(/\s+/g, " ").trim();
      if (t) lines.push({ page: n, x: x0 / vp.width, y: top / vp.height, w: (end - x0) / vp.width, h: (bottom - top) / vp.height, text: t, size });
      cur = [];
    };
    for (const it of row) {
      const last = cur[cur.length - 1];
      // A gap wider than ~2 characters' height on one baseline: another column or table cell.
      if (last && it.x - (last.x + last.w) > Math.max(last.h, it.h) * 1.8) flush();
      cur.push(it);
    }
    flush();
  }
  page.cleanup();
  return { page: n, width: vp.width, height: vp.height, lines };
}

const PAGE_NUM = /^(page\s*)?[-–—]?\s*([0-9]{1,4}|[ivxlcdm]{1,7})\s*[-–—]?(\s*(of|\/)\s*[0-9]{1,4})?$/i;
const CAPTION = /^\s*(fig(?:ure)?\.?|table|tab\.|图|表)\s*([0-9]+|[ivxlc]+)(?:\s*[.:：|]|\s{2,}|(?=\s*[㐀-鿿]))\s*(.*)$/i;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Read a whole document: lines, paragraphs, captions. `onProgress(done, total)` per page. */
export async function readDocText(doc: PDFDocumentProxy, onProgress?: (done: number, total: number) => void): Promise<DocText> {
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    pages.push(await pageLines(doc, i));
    onProgress?.(i, doc.numPages);
  }
  // Body font size: the most common size, weighted by characters.
  const bySize = new Map<number, number>();
  for (const p of pages) for (const l of p.lines) bySize.set(Math.round(l.size * 2) / 2, (bySize.get(Math.round(l.size * 2) / 2) ?? 0) + l.text.length);
  const bodySize = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;

  // Running headers / footers: the same text (digits aside) near the top / bottom of many pages.
  const edgeKey = (l: TLine) => normText(l.text).replace(/[0-9]+/g, "#");
  const counts = new Map<string, number>();
  for (const p of pages) {
    const seen = new Set<string>();
    for (const l of p.lines) if (l.y < 0.08 || l.y + l.h > 0.92) seen.add(edgeKey(l));
    seen.forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1));
  }
  const repeated = (l: TLine) => pages.length >= 2 && (counts.get(edgeKey(l)) ?? 0) >= Math.max(2, pages.length * 0.4);
  // Removed header / footer lines still bound a figure's region (their ink is on the page).
  const edges = new Map<number, TLine[]>();
  for (const p of pages) {
    const gone: TLine[] = [];
    p.lines = p.lines.filter((l) => {
      const edge = l.y < 0.08 || l.y + l.h > 0.92;
      if (!edge) return true;
      const drop = PAGE_NUM.test(l.text.trim()) || repeated(l);
      if (drop) gone.push(l);
      return !drop;
    });
    edges.set(p.page, gone);
  }

  // Reading order and paragraphs.
  const paras: Para[] = [];
  const captions: Caption[] = [];
  let words = 0;
  let cur: { page: number; y: number; text: string; lines: TLine[]; caption: boolean } | null = null;
  let prev: TLine | null = null;
  let prevColRight = 1;
  const pushPara = () => {
    if (!cur) return;
    const text = cur.text.trim();
    if (text) {
      const para: Para = { page: cur.page, y: cur.y, text, key: normText(text) };
      if (cur.caption) {
        const m = text.match(CAPTION);
        if (m) {
          const c: Caption = { kind: /^(tab|表)/i.test(m[1]) ? "table" : "figure", num: m[2], body: m[3].trim(), page: cur.page, region: null };
          para.caption = c;
          captions.push(c);
          (c as Caption & { _lines?: TLine[] })._lines = cur.lines;
        }
      }
      paras.push(para);
      words += text.split(/\s+/).filter(Boolean).length + (text.match(new RegExp(CJK.source, "g"))?.length ?? 0);
    }
    cur = null;
  };
  for (const p of pages) {
    const body = p.lines.filter((l) => l.size >= bodySize * 0.78 || CAPTION.test(l.text));
    if (!body.length) continue;
    const minX = Math.min(...body.map((l) => l.x));
    const maxX = Math.max(...body.map((l) => l.x + l.w));
    const mid = (minX + maxX) / 2;
    // Two columns if many lines end before the middle and many start after it.
    const leftish = body.filter((l) => l.x + l.w < mid + 0.02).length;
    const rightish = body.filter((l) => l.x > mid - 0.02).length;
    const twoCol = leftish > body.length * 0.25 && rightish > body.length * 0.25;
    const col = (l: TLine) => (!twoCol ? 0 : l.x + l.w <= mid + 0.03 ? 1 : l.x >= mid - 0.03 ? 2 : 0);
    // Pieces on one baseline in the same column are one line (table cells: "Ours | 84% | 1").
    const merged: TLine[] = [];
    for (const l of [...body].sort((a, b) => a.y - b.y || a.x - b.x)) {
      let host: TLine | undefined;
      for (let k = merged.length - 1; k >= 0 && merged[k].y > l.y - 0.03; k--) {
        const m = merged[k];
        if (col(m) === col(l) && Math.abs(m.y + m.h - (l.y + l.h)) < Math.min(m.h, l.h) * 0.35) {
          host = m;
          break;
        }
      }
      if (!host) {
        merged.push({ ...l });
        continue;
      }
      const [first, second] = host.x <= l.x ? [host.text, l.text] : [l.text, host.text];
      const x0 = Math.min(host.x, l.x);
      const x1 = Math.max(host.x + host.w, l.x + l.w);
      const y0 = Math.min(host.y, l.y);
      const y1 = Math.max(host.y + host.h, l.y + l.h);
      Object.assign(host, { text: `${first} | ${second}`, x: x0, w: x1 - x0, y: y0, h: y1 - y0, size: Math.max(host.size, l.size) });
    }
    // Bands separated by full-width lines; inside a band the left column, then the right.
    const sorted = [...merged].sort((a, b) => a.y - b.y);
    const ordered: TLine[] = [];
    let band: TLine[] = [];
    const flushBand = () => {
      ordered.push(...band.filter((l) => col(l) === 1), ...band.filter((l) => col(l) === 2));
      band = [];
    };
    for (const l of sorted) {
      if (col(l) === 0) {
        flushBand();
        ordered.push(l);
      } else band.push(l);
    }
    flushBand();

    // Where lines of this part of the column usually end (a short line ends a paragraph).
    const refRight = ordered.map((l, i) => {
      let r = l.x + l.w;
      for (let j = Math.max(0, i - 3); j <= Math.min(ordered.length - 1, i + 3); j++) if (col(ordered[j]) === col(l)) r = Math.max(r, ordered[j].x + ordered[j].w);
      return r;
    });
    let prevRef = 1;
    ordered.forEach((l, li) => {
      const c = col(l);
      const colLeft = c === 2 ? mid : minX;
      const colRight = refRight[li];
      const isCaption = CAPTION.test(l.text) && (l.size < bodySize * 0.98 || /^\s*\S+\s*\S+\s*[.:：|]/.test(l.text));
      let start = true;
      if (cur && prev && !isCaption) {
        const samePage = prev.page === l.page;
        const sameCol = samePage && col(prev) === c;
        const lineH = Math.max(prev.h, l.h);
        if (cur.caption) {
          // A caption goes on while lines follow closely in the same font.
          start = !(sameCol && l.y - (prev.y + prev.h) < lineH * 0.9 && Math.abs(l.size - prev.size) < 0.6);
        } else if (sameCol) {
          const gap = l.y - (prev.y + prev.h);
          const prevShort = prev.x + prev.w < prevRef - (prevRef - colLeft) * 0.1;
          const indented = l.x > colLeft + (colRight - colLeft) * 0.025 && l.x - prev.x > l.size / p.width * 0.8;
          const sizeChange = Math.abs(l.size - prev.size) > 1;
          start = gap > lineH * 0.9 || prevShort || indented || sizeChange;
        } else {
          // A new column or page: carry on when the last line ran to the edge without ending a sentence.
          const ranFull = prev.x + prev.w > prevColRight - 0.04;
          start = !(ranFull && !/[.?!:;。？！：]$/.test(prev.text) && Math.abs(l.size - prev.size) < 0.6);
        }
      }
      if (start) {
        pushPara();
        cur = { page: l.page, y: l.y, text: l.text, lines: [l], caption: isCaption };
      } else if (cur) {
        cur.text = joinLines(cur.text, l.text);
        cur.lines.push(l);
      }
      prev = l;
      prevColRight = colRight;
      prevRef = colRight;
    });
  }
  pushPara();

  // Where each figure / table is on its page.
  for (const c of captions) {
    const lines = (c as Caption & { _lines?: TLine[] })._lines ?? [];
    delete (c as Caption & { _lines?: TLine[] })._lines;
    c.region = regionFor(pages[c.page - 1], lines, c.kind, bodySize, edges.get(c.page) ?? []);
  }
  return { pages, paras, captions, words, bodySize };
}

/** The part of the page a caption describes: the space above a figure caption (below a table
 *  caption) up to the nearest line of running text, within the caption's column. */
function regionFor(page: PageText | undefined, capLines: TLine[], kind: Caption["kind"], bodySize: number, edgeLines: TLine[]): Caption["region"] {
  if (!page || !capLines.length) return null;
  const all = page.lines;
  const minX = Math.min(...all.map((l) => l.x));
  const maxX = Math.max(...all.map((l) => l.x + l.w));
  const mid = (minX + maxX) / 2;
  const cx0 = Math.min(...capLines.map((l) => l.x));
  const cx1 = Math.max(...capLines.map((l) => l.x + l.w));
  const capTop = Math.min(...capLines.map((l) => l.y));
  const capBottom = Math.max(...capLines.map((l) => l.y + l.h));
  const full = cx1 - cx0 > (maxX - minX) * 0.6 || (cx0 < mid - 0.05 && cx1 > mid + 0.05);
  const x0 = full ? minX : cx1 <= mid + 0.03 ? minX : mid;
  const x1 = full ? maxX : cx1 <= mid + 0.03 ? mid : maxX;
  const colW = x1 - x0;
  // Running text: a line of body size across most of the column, overlapping it.
  const isText = (l: TLine) => l.size >= bodySize * 0.9 && l.w >= colW * 0.55 && l.x < x1 && l.x + l.w > x0 && !capLines.includes(l);
  const overlaps = (l: TLine) => l.x < x1 && l.x + l.w > x0;
  const textAbove = [...all.filter((l) => isText(l) && l.y + l.h <= capTop + 0.002), ...edgeLines.filter((l) => overlaps(l) && l.y + l.h <= capTop)].map((l) => l.y + l.h);
  const textBelow = [...all.filter((l) => isText(l) && l.y >= capBottom - 0.002), ...edgeLines.filter((l) => overlaps(l) && l.y >= capBottom)].map((l) => l.y);
  // Without text in between, up to the paper's edge (the picture is trimmed to its ink later).
  const pageTop = 0.015;
  const pageBottom = 0.985;
  let y0: number;
  let y1: number;
  const above = { y0: textAbove.length ? Math.max(...textAbove) + 0.004 : pageTop, y1: capTop - 0.004 };
  const below = { y0: capBottom + 0.004, y1: textBelow.length ? Math.min(...textBelow) - 0.004 : pageBottom };
  if (kind === "figure") ({ y0, y1 } = above.y1 - above.y0 > 0.03 ? above : below);
  else ({ y0, y1 } = below.y1 - below.y0 > 0.03 ? below : above);
  if (y1 - y0 < 0.02) return null;
  return { x: Math.max(0, x0 - 0.005), y: y0, w: Math.min(1, colW + 0.01), h: y1 - y0 };
}

/** Median of the numbers, for summaries. */
export const medianOf = median;

// ---------------------------------------------------------------- finding text again

/** Where a quoted text is in a document: its page and the line boxes covering it. Pages near
 *  `hint` are tried first; a shortened quote (start or end) is tried when the whole isn't found. */
export function locateQuote(doc: DocText | { pages: PageText[] }, quote: string, hint = 1): { page: number; rects: { x: number; y: number; w: number; h: number }[] } | null {
  const q = normText(quote);
  if (q.length < 4) return null;
  const order = doc.pages.map((p) => p.page).sort((a, b) => Math.abs(a - hint) - Math.abs(b - hint));
  const tries = [q];
  if (q.length > 40) tries.push(q.slice(0, 40), q.slice(-40));
  for (const needle of tries) {
    for (const n of order) {
      const page = doc.pages[n - 1];
      if (!page) continue;
      // The page's lines joined, remembering where each line starts.
      let text = "";
      const starts: number[] = [];
      for (const l of page.lines) {
        const t = normText(l.text);
        const sep = text && !(/-$/.test(text) && /^[a-z]/.test(t)) ? " " : "";
        if (sep === "" && text.endsWith("-")) text = text.slice(0, -1);
        starts.push(text.length + sep.length);
        text += sep + t;
      }
      const at = text.indexOf(needle);
      if (at < 0) continue;
      const end = at + (needle === q ? q.length : needle.length);
      const rects: { x: number; y: number; w: number; h: number }[] = [];
      page.lines.forEach((l, i) => {
        const s = starts[i];
        const e = i + 1 < starts.length ? starts[i + 1] - 1 : text.length;
        if (e <= at || s >= end) return;
        const len = Math.max(1, e - s);
        const a = Math.max(0, (at - s) / len);
        const b = Math.min(1, (end - s) / len);
        rects.push({ x: l.x + l.w * a, y: l.y, w: Math.max(0.01, l.w * (b - a)), h: l.h });
      });
      if (rects.length) return { page: n, rects };
    }
  }
  return null;
}
