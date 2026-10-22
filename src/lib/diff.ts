// Myers' O(ND) difference algorithm over arrays (paragraphs, words, source lines), plus helpers
// to turn the edit script into change blocks and inline word changes.

export type Op<T> = { op: "eq" | "del" | "ins"; a?: T; b?: T; ai: number; bi: number };

/** Shortest edit script from `a` to `b`, compared by `key`. Falls back to a plain
 *  "all removed / all added" when the inputs are huge and very different (bounded work). */
export function diff<T>(a: T[], b: T[], key: (x: T) => string = (x) => String(x), maxD = 4000): Op<T>[] {
  const ka = a.map(key);
  const kb = b.map(key);
  // Common prefix / suffix first (cheap and makes the rest small).
  let pre = 0;
  while (pre < ka.length && pre < kb.length && ka[pre] === kb[pre]) pre++;
  let suf = 0;
  while (suf < ka.length - pre && suf < kb.length - pre && ka[ka.length - 1 - suf] === kb[kb.length - 1 - suf]) suf++;
  const A = ka.slice(pre, ka.length - suf);
  const B = kb.slice(pre, kb.length - suf);
  const mid = myers(A, B, maxD);
  const out: Op<T>[] = [];
  for (let i = 0; i < pre; i++) out.push({ op: "eq", a: a[i], b: b[i], ai: i, bi: i });
  for (const m of mid) {
    if (m.op === "eq") out.push({ op: "eq", a: a[pre + m.ai], b: b[pre + m.bi], ai: pre + m.ai, bi: pre + m.bi });
    else if (m.op === "del") out.push({ op: "del", a: a[pre + m.ai], ai: pre + m.ai, bi: pre + m.bi });
    else out.push({ op: "ins", b: b[pre + m.bi], ai: pre + m.ai, bi: pre + m.bi });
  }
  for (let i = 0; i < suf; i++) {
    const ai = ka.length - suf + i;
    const bi = kb.length - suf + i;
    out.push({ op: "eq", a: a[ai], b: b[bi], ai, bi });
  }
  return out;
}

function myers(a: string[], b: string[], maxD: number): { op: "eq" | "del" | "ins"; ai: number; bi: number }[] {
  const n = a.length;
  const m = b.length;
  if (!n && !m) return [];
  if (!n) return b.map((_, i) => ({ op: "ins" as const, ai: 0, bi: i }));
  if (!m) return a.map((_, i) => ({ op: "del" as const, ai: i, bi: 0 }));
  const max = Math.min(n + m, maxD);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
    if (found) break;
  }
  if (!found) {
    // Too different to be worth the work: everything changed.
    return [...a.map((_, i) => ({ op: "del" as const, ai: i, bi: 0 })), ...b.map((_, i) => ({ op: "ins" as const, ai: n, bi: i }))];
  }
  // Walk back through the saved frontiers.
  const ops: { op: "eq" | "del" | "ins"; ai: number; bi: number }[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vd[off + k - 1] < vd[off + k + 1]) ? k + 1 : k - 1;
    const prevX = vd[off + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      ops.push({ op: "eq", ai: x, bi: y });
    }
    if (d > 0) {
      if (x === prevX) {
        y--;
        ops.push({ op: "ins", ai: x, bi: y });
      } else {
        x--;
        ops.push({ op: "del", ai: x, bi: y });
      }
    }
  }
  return ops.reverse();
}

/** Consecutive non-equal operations grouped: each block has what was removed and what was added. */
export interface Block<T> {
  del: { item: T; i: number }[];
  ins: { item: T; i: number }[];
}

export function blocks<T>(ops: Op<T>[]): Block<T>[] {
  const out: Block<T>[] = [];
  let cur: Block<T> | null = null;
  for (const o of ops) {
    if (o.op === "eq") {
      cur = null;
      continue;
    }
    if (!cur) {
      cur = { del: [], ins: [] };
      out.push(cur);
    }
    if (o.op === "del") cur.del.push({ item: o.a as T, i: o.ai });
    else cur.ins.push({ item: o.b as T, i: o.bi });
  }
  return out;
}

const CJK = /[぀-ヿ㐀-鿿가-힯]/;

/** Words, numbers and punctuation (CJK characters one by one), with the spaces kept. */
export function tokens(s: string): string[] {
  const out: string[] = [];
  const re = /\s+|[A-Za-z0-9À-ɏ]+(?:[.,'’-][A-Za-z0-9À-ɏ]+)*|[぀-ヿ㐀-鿿가-힯]|[^\sA-Za-z0-9]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[0]);
  return out;
}

export type Piece = { t: "eq" | "del" | "ins"; s: string };

/** Inline word changes from one text to another (spaces don't count as changes). */
export function wordDiff(a: string, b: string): Piece[] {
  const ta = tokens(a);
  const tb = tokens(b);
  const ops = diff(ta, tb, (x) => (/^\s+$/.test(x) ? " " : x.normalize("NFKC").toLowerCase()), 3000);
  const out: Piece[] = [];
  const push = (t: Piece["t"], s: string) => {
    const last = out[out.length - 1];
    if (last && last.t === t) last.s += s;
    else out.push({ t, s });
  };
  for (const o of ops) {
    if (o.op === "eq") push("eq", o.b as string);
    else if (o.op === "del") push(/^\s+$/.test(o.a as string) ? "eq" : "del", o.a as string);
    else if (!/^\s+$/.test(o.b as string)) push("ins", o.b as string);
  }
  return out;
}

/** How similar two texts are by their words (0–1, Jaccard). */
export function similarity(a: string, b: string): number {
  const wa = new Set(tokens(a.toLowerCase()).filter((x) => /[A-Za-z0-9]/.test(x) || CJK.test(x)));
  const wb = new Set(tokens(b.toLowerCase()).filter((x) => /[A-Za-z0-9]/.test(x) || CJK.test(x)));
  if (!wa.size && !wb.size) return 1;
  let common = 0;
  wa.forEach((w) => wb.has(w) && common++);
  return common / (wa.size + wb.size - common);
}

/** Line diff as hunks with `context` unchanged lines around the changes (for source files). */
export interface HunkLine {
  t: "eq" | "del" | "ins";
  s: string;
  /** Line numbers (1-based) in the old / new file. */
  a?: number;
  b?: number;
}

export function lineHunks(a: string, b: string, context = 2): HunkLine[][] {
  const la = a.replace(/\r\n/g, "\n").split("\n");
  const lb = b.replace(/\r\n/g, "\n").split("\n");
  const ops = diff(la, lb, (x) => x.replace(/\s+$/, ""), 6000);
  const lines: HunkLine[] = ops.map((o) =>
    o.op === "eq" ? { t: "eq", s: o.b as string, a: o.ai + 1, b: o.bi + 1 } : o.op === "del" ? { t: "del", s: o.a as string, a: o.ai + 1 } : { t: "ins", s: o.b as string, b: o.bi + 1 },
  );
  const hunks: HunkLine[][] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].t === "eq") {
      i++;
      continue;
    }
    const start = Math.max(0, i - context);
    let end = i;
    // Extend while changes are within 2*context of each other.
    while (end < lines.length) {
      if (lines[end].t !== "eq") {
        end++;
        continue;
      }
      let j = end;
      while (j < lines.length && lines[j].t === "eq" && j - end < context * 2) j++;
      if (j < lines.length && lines[j].t !== "eq") end = j;
      else break;
    }
    const stop = Math.min(lines.length, end + context);
    hunks.push(lines.slice(start, stop));
    i = stop;
  }
  return hunks;
}
