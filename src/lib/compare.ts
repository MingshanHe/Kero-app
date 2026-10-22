// Comparing two versions of a paper: only what changed — paragraphs of text (layout changes such
// as line breaks, page breaks and fonts don't count), figures and tables (matched by their
// captions, compared as pictures), and the LaTeX / Word sources when both versions have them.
import { blocks, diff, lineHunks, similarity, wordDiff, type HunkLine, type Piece } from "./diff";
import { openPdf, type PDFDocumentProxy } from "./pdf";
import { readDocText, type Caption, type DocText, type Para } from "./pdftext";

export interface TextChange {
  kind: "mod" | "add" | "del";
  /** Pages in the old / new version. */
  pageA?: number;
  pageB?: number;
  /** Inline changes (mod), or the whole text (add / del). */
  pieces: Piece[];
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FigSide {
  caption: Caption;
  img: string;
}

export interface FigChange {
  kind: Caption["kind"];
  status: "changed" | "added" | "removed";
  a?: FigSide;
  b?: FigSide;
  /** Where the picture changed (0–1 of the new / old picture). */
  boxes: Box[];
  /** The caption text changed. */
  captionPieces?: Piece[];
  /** Text inside the figure / table changed (table cells, axis labels). */
  textPieces?: Piece[];
  /** Only the caption changed, not the picture. */
  captionOnly?: boolean;
}

export interface CompareResult {
  text: TextChange[];
  figures: FigChange[];
  figuresSame: number;
  pagesA: number;
  pagesB: number;
  wordsA: number;
  wordsB: number;
  docA: DocText;
  docB: DocText;
}

// ---------------------------------------------------------------- text

function textChanges(a: Para[], b: Para[]): TextChange[] {
  const pa = a.filter((p) => !p.caption);
  const pb = b.filter((p) => !p.caption);
  const ops = diff(pa, pb, (p) => p.key);
  const out: TextChange[] = [];
  for (const blk of blocks(ops)) {
    const del = blk.del.map((d) => d.item);
    const ins = blk.ins.map((d) => d.item);
    if (del.length && ins.length) {
      // Joined, so a paragraph split or merged at a page break isn't a change.
      const pieces = wordDiff(del.map((p) => p.text).join("\n"), ins.map((p) => p.text).join("\n"));
      if (!pieces.some((x) => x.t !== "eq" && x.s.trim())) continue;
      // Long unchanged stretches inside a block are shortened around the changes.
      out.push({ kind: "mod", pageA: del[0].page, pageB: ins[0].page, pieces: trimEqual(pieces) });
    } else if (ins.length) {
      out.push({ kind: "add", pageB: ins[0].page, pieces: [{ t: "ins", s: ins.map((p) => p.text).join("\n") }] });
    } else if (del.length) {
      out.push({ kind: "del", pageA: del[0].page, pieces: [{ t: "del", s: del.map((p) => p.text).join("\n") }] });
    }
  }
  return out;
}

/** Keep ~140 characters of unchanged text around each change; the rest becomes "…". */
function trimEqual(pieces: Piece[], keep = 140): Piece[] {
  return pieces.map((p, i) => {
    if (p.t !== "eq" || p.s.length <= keep * 2 + 20) return p;
    const first = i === 0;
    const last = i === pieces.length - 1;
    if (first) return { t: "eq", s: `… ${p.s.slice(-keep)}` };
    if (last) return { t: "eq", s: `${p.s.slice(0, keep)} …` };
    return { t: "eq", s: `${p.s.slice(0, keep)} … ${p.s.slice(-keep)}` };
  });
}

// ---------------------------------------------------------------- figures and tables

const RENDER_SCALE = 2;

class PageCanvases {
  private cache = new Map<number, Promise<HTMLCanvasElement>>();
  constructor(private doc: PDFDocumentProxy) {}
  get(n: number): Promise<HTMLCanvasElement> {
    let p = this.cache.get(n);
    if (!p) {
      p = (async () => {
        const page = await this.doc.getPage(n);
        const vp = page.getViewport({ scale: RENDER_SCALE });
        const c = document.createElement("canvas");
        c.width = Math.floor(vp.width);
        c.height = Math.floor(vp.height);
        const ctx = c.getContext("2d");
        if (!ctx) throw new Error("no canvas");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        return c;
      })();
      this.cache.set(n, p);
    }
    return p;
  }
}

/** The figure's region cut out of its page and trimmed to its ink. */
async function crop(pages: PageCanvases, cap: Caption): Promise<HTMLCanvasElement | null> {
  if (!cap.region) return null;
  const page = await pages.get(cap.page);
  const r = cap.region;
  const sx = Math.max(0, Math.floor(r.x * page.width));
  const sy = Math.max(0, Math.floor(r.y * page.height));
  const sw = Math.min(page.width - sx, Math.ceil(r.w * page.width));
  const sh = Math.min(page.height - sy, Math.ceil(r.h * page.height));
  if (sw < 8 || sh < 8) return null;
  const data = page.getContext("2d")!.getImageData(sx, sy, sw, sh);
  // Ink bounds (anything darker than near-white).
  let x0 = sw;
  let y0 = sh;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 4;
      if (data.data[i] < 240 || data.data[i + 1] < 240 || data.data[i + 2] < 240) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0 || y1 < y0) return null;
  const pad = 4;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(sw - 1, x1 + pad);
  y1 = Math.min(sh - 1, y1 + pad);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext("2d")!.drawImage(page, sx + x0, sy + y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function gray(c: HTMLCanvasElement, w: number, h: number): Uint8ClampedArray {
  const t = document.createElement("canvas");
  t.width = w;
  t.height = h;
  const ctx = t.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(c, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0;
  return g;
}

/** Do two pictures differ, and where (boxes 0–1)? Small shifts of a pixel or two don't count. */
export function pictureDiff(a: HTMLCanvasElement, b: HTMLCanvasElement): { changed: boolean; boxes: Box[] } {
  const ra = a.width / a.height;
  const rb = b.width / b.height;
  if (Math.abs(ra - rb) / Math.max(ra, rb) > 0.12) return { changed: true, boxes: [{ x: 0, y: 0, w: 1, h: 1 }] };
  const W = Math.max(120, Math.min(480, Math.round((a.width + b.width) / 2)));
  const H = Math.max(24, Math.round(W / ((ra + rb) / 2)));
  const ga = gray(a, W, H);
  const gb = gray(b, W, H);
  // A pixel differs when no neighbour within 1 px in the other picture is close (tolerates
  // anti-aliasing and tiny shifts).
  const marked = new Uint8Array(W * H);
  let count = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = ga[y * W + x];
      let best = 255;
      for (let dy = -1; dy <= 1 && best > 40; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || xx < 0 || yy >= H || xx >= W) continue;
          best = Math.min(best, Math.abs(v - gb[yy * W + xx]));
        }
      }
      if (best > 40) {
        marked[y * W + x] = 1;
        count++;
      }
    }
  }
  if (count < Math.max(6, W * H * 0.0008)) return { changed: false, boxes: [] };
  // Cells with differences, merged into boxes.
  const C = 12;
  const cw = W / C;
  const rows = Math.max(1, Math.round(H / cw));
  const ch = H / rows;
  const cell = new Uint8Array(C * rows);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (marked[y * W + x]) cell[Math.min(rows - 1, Math.floor(y / ch)) * C + Math.min(C - 1, Math.floor(x / cw))]++;
  const hot = (i: number) => cell[i] > Math.max(2, cw * ch * 0.01);
  const seen = new Uint8Array(C * rows);
  const boxes: Box[] = [];
  for (let i = 0; i < C * rows; i++) {
    if (seen[i] || !hot(i)) continue;
    let minX = C;
    let minY = rows;
    let maxX = -1;
    let maxY = -1;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      const cx = j % C;
      const cy = Math.floor(j / C);
      minX = Math.min(minX, cx);
      maxX = Math.max(maxX, cx);
      minY = Math.min(minY, cy);
      maxY = Math.max(maxY, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= C || ny >= rows) continue;
        const k = ny * C + nx;
        if (!seen[k] && hot(k)) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    boxes.push({ x: minX / C, y: minY / rows, w: (maxX - minX + 1) / C, h: (maxY - minY + 1) / rows });
  }
  return { changed: boxes.length > 0, boxes };
}

/** Pair the figures / tables of two versions by caption text (numbers may change). */
function matchCaptions(a: Caption[], b: Caption[]): { pairs: [Caption, Caption][]; added: Caption[]; removed: Caption[] } {
  const scores: { i: number; j: number; s: number }[] = [];
  a.forEach((ca, i) =>
    b.forEach((cb, j) => {
      if (ca.kind !== cb.kind) return;
      const s = similarity(ca.body, cb.body) + (ca.num === cb.num ? 0.05 : 0);
      scores.push({ i, j, s });
    }),
  );
  scores.sort((x, y) => y.s - x.s);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  const pairs: [Caption, Caption][] = [];
  for (const { i, j, s } of scores) {
    if (s < 0.45 || usedA.has(i) || usedB.has(j)) continue;
    usedA.add(i);
    usedB.add(j);
    pairs.push([a[i], b[j]]);
  }
  // Same number and kind, caption rewritten a lot.
  for (const { i, j, s } of scores) {
    if (s < 0.15 || usedA.has(i) || usedB.has(j) || a[i].num !== b[j].num) continue;
    usedA.add(i);
    usedB.add(j);
    pairs.push([a[i], b[j]]);
  }
  pairs.sort((x, y) => x[1].page - y[1].page);
  return { pairs, added: b.filter((_, j) => !usedB.has(j)), removed: a.filter((_, i) => !usedA.has(i)) };
}

const toImg = (c: HTMLCanvasElement | null) => (c ? c.toDataURL("image/png") : "");

/** The words printed inside a figure / table's region (cells, axis labels), in reading order. */
function regionText(doc: DocText, cap: Caption): string {
  const r = cap.region;
  const page = doc.pages[cap.page - 1];
  if (!r || !page) return "";
  return page.lines
    .filter((l) => {
      const cx = l.x + l.w / 2;
      const cy = l.y + l.h / 2;
      return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((l) => l.text)
    .join(" ");
}

// ---------------------------------------------------------------- the whole comparison

export async function comparePdfs(dataA: ArrayBuffer, dataB: ArrayBuffer, onProgress?: (step: string, done: number, total: number) => void): Promise<CompareResult> {
  const [da, db] = await Promise.all([openPdf(dataA), openPdf(dataB)]);
  try {
    const docA = await readDocText(da, (d, t) => onProgress?.("textA", d, t));
    const docB = await readDocText(db, (d, t) => onProgress?.("textB", d, t));
    const text = textChanges(docA.paras, docB.paras);
    const pa = new PageCanvases(da);
    const pb = new PageCanvases(db);
    const { pairs, added, removed } = matchCaptions(docA.captions, docB.captions);
    const figures: FigChange[] = [];
    let same = 0;
    const total = pairs.length + added.length + removed.length;
    let done = 0;
    for (const [ca, cb] of pairs) {
      onProgress?.("figures", ++done, total);
      const [ia, ib] = await Promise.all([crop(pa, ca), crop(pb, cb)]);
      const capPieces = wordDiff(ca.body, cb.body);
      const capChanged = capPieces.some((p) => p.t !== "eq" && p.s.trim());
      const txtPieces = wordDiff(regionText(docA, ca), regionText(docB, cb));
      const txtChanged = txtPieces.some((p) => p.t !== "eq" && p.s.trim());
      let pic = { changed: false, boxes: [] as Box[] };
      if (ia && ib) pic = pictureDiff(ia, ib);
      else if (!!ia !== !!ib) pic = { changed: true, boxes: [] };
      // Text inside changed even if the picture looked the same at this size (a digit in a table).
      if (txtChanged && !pic.changed) pic = { changed: true, boxes: [] };
      if (!pic.changed && !capChanged) {
        same++;
        continue;
      }
      figures.push({
        kind: cb.kind,
        status: "changed",
        a: { caption: ca, img: toImg(ia) },
        b: { caption: cb, img: toImg(ib) },
        boxes: pic.boxes,
        captionPieces: capChanged ? capPieces : undefined,
        textPieces: txtChanged ? trimEqual(txtPieces, 60) : undefined,
        captionOnly: !pic.changed,
      });
    }
    for (const c of added) {
      onProgress?.("figures", ++done, total);
      figures.push({ kind: c.kind, status: "added", b: { caption: c, img: toImg(await crop(pb, c)) }, boxes: [] });
    }
    for (const c of removed) {
      onProgress?.("figures", ++done, total);
      figures.push({ kind: c.kind, status: "removed", a: { caption: c, img: toImg(await crop(pa, c)) }, boxes: [] });
    }
    return { text, figures, figuresSame: same, pagesA: da.numPages, pagesB: db.numPages, wordsA: docA.words, wordsB: docB.words, docA, docB };
  } finally {
    void da.destroy();
    void db.destroy();
  }
}

// ---------------------------------------------------------------- sources

export interface SourceChange {
  path: string;
  status: "added" | "removed" | "modified";
  /** Text files: the changed lines with a little context. */
  hunks?: HunkLine[][];
  binary?: boolean;
}

/** "proj-abc123/main.tex" → "main.tex" when every path shares one top folder (GitHub archives). */
function stripTop<T extends { path: string }>(list: T[]): T[] {
  if (list.length < 1) return list;
  const first = list[0].path.split("/")[0];
  if (!list.every((x) => x.path.includes("/") && x.path.split("/")[0] === first)) return list;
  return list.map((x) => ({ ...x, path: x.path.slice(first.length + 1) }));
}

const PICTURE = /\.(png|jpe?g|pdf|eps|svg|gif|tiff?|bmp|webp)$/i;

export function compareSources(
  textsA: { path: string; text: string }[],
  textsB: { path: string; text: string }[],
  entriesA: { path: string; size: number; crc: number }[],
  entriesB: { path: string; size: number; crc: number }[],
): SourceChange[] {
  const ta = new Map(stripTop(textsA).map((x) => [x.path, x.text]));
  const tb = new Map(stripTop(textsB).map((x) => [x.path, x.text]));
  const out: SourceChange[] = [];
  for (const path of [...new Set([...ta.keys(), ...tb.keys()])].sort()) {
    const a = ta.get(path);
    const b = tb.get(path);
    if (a === undefined) out.push({ path, status: "added", hunks: lineHunks("", b ?? "", 0) });
    else if (b === undefined) out.push({ path, status: "removed", hunks: lineHunks(a, "", 0) });
    else if (a !== b) {
      const hunks = lineHunks(a, b);
      if (hunks.length) out.push({ path, status: "modified", hunks });
    }
  }
  const ea = new Map(stripTop(entriesA).filter((e) => PICTURE.test(e.path) || e.path.startsWith("word/media/")).map((e) => [e.path, e]));
  const eb = new Map(stripTop(entriesB).filter((e) => PICTURE.test(e.path) || e.path.startsWith("word/media/")).map((e) => [e.path, e]));
  for (const path of [...new Set([...ea.keys(), ...eb.keys()])].sort()) {
    const a = ea.get(path);
    const b = eb.get(path);
    if (!a) out.push({ path, status: "added", binary: true });
    else if (!b) out.push({ path, status: "removed", binary: true });
    else if (a.crc !== b.crc || a.size !== b.size) out.push({ path, status: "modified", binary: true });
  }
  return out;
}

export { similarity };
