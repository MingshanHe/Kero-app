// The pixel pets. Every creature, egg, outfit and prop is drawn here on a 32×32 grid: simple
// shapes are rasterised per body part, shaded and outlined, then the face (eyes, mouth, blush) is
// stamped on. The result is a rig SVG (rig.ts: data-part / data-state / data-pivot) at 6 units per
// pixel, so PetSprite animates it like any avatar — in whole-pixel steps (data-pixel="1").
//
// The pet starts as a digital egg with a random pattern (a blind box). After a few days it hatches
// into one of the species below, sitting in what's left of its own egg, and then grows up.

export type SpeciesId = "dino" | "cat" | "bun" | "peng";
export const SPECIES: SpeciesId[] = ["dino", "cat", "bun", "peng"];
export type EggPattern = "dots" | "zigzag" | "stars" | "hearts" | "waves" | "diamonds";
export const EGG_PATTERNS: EggPattern[] = ["dots", "zigzag", "stars", "hearts", "waves", "diamonds"];
export type PixelStage = "baby" | "teen" | "adult";
export type Crack = 0 | 1 | 2 | 3;

const G = 32;
const PX = 6;
const X0 = 4;
const Y0 = 0;
const DK = "#221D33";
const WH = "#FFFFFF";
const OUT = "#2A2440";
const GLOW = "#FFE58A";

// ---------------------------------------------------------------- shapes

type Test = (x: number, y: number) => boolean;
const ell =
  (cx: number, cy: number, rx: number, ry: number, a = 0): Test =>
  (x, y) => {
    const c = Math.cos((a * Math.PI) / 180);
    const s = Math.sin((a * Math.PI) / 180);
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
  };
const poly =
  (...p: [number, number][]): Test =>
  (x, y) => {
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i];
      const [xj, yj] = p[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
const rect =
  (x0: number, y0: number, x1: number, y1: number): Test =>
  (x, y) =>
    x >= x0 && x < x1 && y >= y0 && y < y1;
const and =
  (...f: Test[]): Test =>
  (x, y) =>
    f.every((g) => g(x, y));
const or =
  (...f: Test[]): Test =>
  (x, y) =>
    f.some((g) => g(x, y));
const mir =
  (f: Test): Test =>
  (x, y) =>
    f(32 - x, y);

interface Shape {
  t: Test;
  f: string;
  s: string;
  part: string;
  /** Per-pixel [fill, shade] (patterned eggs). */
  fc?: (x: number, y: number) => [string, string];
  /** Offsets whose emptiness shades a pixel (default one down-right). */
  sd?: [number, number][];
  /** Shade against this outline too (a pattern inside an egg). */
  rim?: Test;
  hl?: Test;
  l?: string;
  /** Outlined where it sits on shapes of the same part drawn before it. */
  line?: boolean;
  /** Spikes and the like: not the top of the head (hats sit below them). */
  crest?: boolean;
}
const S = (t: Test, f: string, s: string, part: string, o: Partial<Shape> = {}): Shape => ({ t, f, s, part, ...o });

export type Px = [number, number, string];

// ---------------------------------------------------------------- faces
type EyeKind = "open" | "closed" | "happy" | "sad";
type MouthKind = "smile" | "open" | "sad" | "o";
const EYE: Record<"m" | "s", Record<EyeKind, Px[]>> = {
  m: {
    open: [[0, 0, DK], [1, 0, WH], [0, 1, DK], [1, 1, DK], [0, 2, DK], [1, 2, DK]],
    closed: [[-1, 1, DK], [0, 2, DK], [1, 2, DK], [2, 1, DK]],
    happy: [[-1, 1, DK], [0, 0, DK], [1, 0, DK], [2, 1, DK]],
    sad: [[0, 1, DK], [1, 1, WH], [0, 2, DK], [1, 2, DK], [-1, -1, DK], [0, -1, DK], [1, -2, DK]],
  },
  s: {
    open: [[0, 0, DK], [1, 0, WH], [0, 1, DK], [1, 1, DK]],
    closed: [[-1, 0, DK], [0, 1, DK], [1, 1, DK], [2, 0, DK]],
    happy: [[-1, 1, DK], [0, 0, DK], [1, 0, DK], [2, 1, DK]],
    sad: [[0, 1, DK], [1, 1, DK], [-1, -1, DK], [0, -1, DK], [1, -2, DK]],
  },
};
const mirrorStamp = (st: Px[]): Px[] => st.map(([x, y, c]) => [1 - x, y, c]);
const MOUTH: Record<MouthKind, Px[]> = {
  smile: [[-1, 0, DK], [0, 1, DK], [1, 1, DK], [2, 0, DK]],
  open: [[-1, 0, DK], [0, 0, DK], [1, 0, DK], [2, 0, DK], [-1, 1, DK], [0, 1, "#FF7F9B"], [1, 1, "#FF7F9B"], [2, 1, DK], [0, 2, DK], [1, 2, DK]],
  sad: [[-1, 1, DK], [0, 0, DK], [1, 0, DK], [2, 1, DK]],
  o: [[0, 0, DK], [1, 0, DK], [0, 1, DK], [1, 1, DK]],
};
const beak = (Y: string, y: string): Record<MouthKind, Px[]> => ({
  smile: [[0, 0, Y], [1, 0, Y], [0, 1, y], [1, 1, y]],
  open: [[0, 0, Y], [1, 0, Y], [-1, 1, DK], [0, 1, "#FF7F9B"], [1, 1, "#FF7F9B"], [2, 1, DK], [0, 2, y], [1, 2, y]],
  sad: [[0, 0, y], [1, 0, y], [0, 1, Y], [1, 1, Y]],
  o: [[0, 0, Y], [1, 0, Y], [0, 1, DK], [1, 1, DK], [0, 2, y], [1, 2, y]],
});

interface Spec {
  shapes: Shape[];
  eyes?: { size: "m" | "s"; l: [number, number]; r: [number, number] };
  mouth?: { x: number; y: number; kind?: Record<MouthKind, Px[]> };
  blush?: [number, number][];
  /** Pixels drawn on top: [x, y, colour, part]. */
  overlay?: [number, number, string, string?][];
  /** A ring of light around the outline. */
  halo?: string;
  /** Row for scarves and bow ties (default: just under the head). */
  neck?: number;
  /** The glint in the eyes (white creatures need a tinted one). */
  shine?: string;
}

// ---------------------------------------------------------------- outfits (pixel art)
export interface PixelOutfit {
  hat?: string;
  face?: string;
  neck?: string;
}
/** Ascii art, letters are colours; outlined automatically. */
const ART: Record<string, { rows: string[]; pal: Record<string, string>; outline?: boolean }> = {
  partyhat: { rows: ["...yy...", "...bb...", "..bpbb..", "..bbpb..", ".bpbbpb.", ".bbbpbb.", "bpbbbbpb"], pal: { b: "#5AA9FF", p: "#FF7FB0", y: "#FFD34D" }, outline: true },
  gradcap: { rows: ["....dd....", "..dddddd..", "dddddddddd", "..dddddd.y", "...dddd..y"], pal: { d: "#3A3F58", y: "#FFD34D" }, outline: true },
  crown: { rows: ["y..yy..y", "yy.yy.yy", "yyyyyyyy", "yryybyry", "yyyyyyyy"], pal: { y: "#FFD34D", r: "#FF5C7A", b: "#5AA9FF" }, outline: true },
  flower: { rows: [".p.", "pyp", ".pg", "..g"], pal: { p: "#FF8FB5", y: "#FFE07A", g: "#5DBB63" }, outline: true },
  beanie: { rows: ["....ww....", "..rrrrrr..", ".rrrrrrrr.", "rrrrrrrrrr", "wwwwwwwwww"], pal: { r: "#FF6F6F", w: "#FFF4E6" }, outline: true },
  scarf: { rows: ["rrwrrwrrwrrw", "rrrrrrrrrrrr", "........rr..", "........rw..", "........rr.."], pal: { r: "#FF6F6F", w: "#FFFFFF" }, outline: true },
  bowtie: { rows: ["rr..rr", "rrrdrr", "rr..rr"], pal: { r: "#FF5C7A", d: "#C93A5A" }, outline: true },
};
function art(name: string, ox: number, oy: number): Px[] {
  const a = ART[name];
  if (!a) return [];
  const on = new Set<string>();
  const out: Px[] = [];
  a.rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === ".") return;
      on.add(`${x},${y}`);
      out.push([ox + x, oy + y, a.pal[ch] ?? DK]);
    }),
  );
  if (a.outline) {
    const ring = new Set<string>();
    for (const k of on) {
      const [x, y] = k.split(",").map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on.has(`${x + dx},${y + dy}`)) ring.add(`${x + dx},${y + dy}`);
    }
    for (const k of ring) {
      const [x, y] = k.split(",").map(Number);
      out.unshift([ox + x, oy + y, OUT]);
    }
  }
  return out;
}
const widthOf = (name: string) => ART[name]?.rows[0].length ?? 0;
const heightOf = (name: string) => ART[name]?.rows.length ?? 0;

// ---------------------------------------------------------------- the raster
function render(spec: Spec, outfit?: PixelOutfit): string {
  const groups = new Map<string, Shape[]>();
  for (const s of spec.shapes) groups.set(s.part, [...(groups.get(s.part) ?? []), s]);
  const parts: Record<string, Px[]> = {};
  let headTop = G;
  let headBottom = 0;
  for (const [part, shapes] of groups) {
    const owner: number[][] = Array.from({ length: G }, () => Array(G).fill(-1));
    shapes.forEach((s, i) => {
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (s.t(x + 0.5, y + 0.5)) owner[y][x] = i;
    });
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= G || y >= G ? -1 : owner[y][x]);
    const px: (string | null)[][] = Array.from({ length: G }, () => Array(G).fill(null));
    for (let y = 0; y < G; y++)
      for (let x = 0; x < G; x++) {
        const i = owner[y][x];
        if (i < 0) continue;
        const s = shapes[i];
        const [f0, s0] = s.fc ? s.fc(x + 0.5, y + 0.5) : [s.f, s.s];
        let c = f0;
        const edge = (s.sd ?? [[1, 1]]).some(([dx, dy]) => !s.t(x + dx + 0.5, y + dy + 0.5));
        const rim = !!s.rim && ([[1, 1], [2, 1], [1, 2]] as const).some(([dx, dy]) => !s.rim!(x + dx + 0.5, y + dy + 0.5));
        if (s0 && (edge || rim)) c = s0;
        if (s.hl && s.hl(x + 0.5, y + 0.5)) c = s.l ?? WH;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const j = at(x + dx, y + dy);
          if (j > i && shapes[j].line) c = OUT;
        }
        px[y][x] = c;
        if (part === "head" && !s.crest && (x === 15 || x === 16)) {
          headTop = Math.min(headTop, y);
          headBottom = Math.max(headBottom, y);
        }
      }
    // the part's outline
    for (let y = 0; y < G; y++)
      for (let x = 0; x < G; x++)
        if (owner[y][x] < 0 && ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => at(x + dx, y + dy) >= 0)) px[y][x] = OUT;
    if (spec.halo && part === "body") {
      const ring: [number, number][] = [];
      for (let y = 0; y < G; y++)
        for (let x = 0; x < G; x++)
          if (!px[y][x] && ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => px[y + dy]?.[x + dx] === OUT && at(x + dx, y + dy) < 0)) ring.push([x, y]);
      for (const [x, y] of ring) px[y][x] = spec.halo;
    }
    const list: Px[] = [];
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (px[y][x]) list.push([x, y, px[y][x]!]);
    parts[part] = list;
  }
  for (const [x, y, c, part] of spec.overlay ?? []) if (x >= 0 && y >= 0 && x < G && y < G) (parts[part ?? "body"] ??= []).push([x, y, c]);

  const stamp = (st: Px[], ox: number, oy: number): Px[] => st.map(([x, y, c]) => [ox + x, oy + y, c]);
  const states: Record<string, Record<string, Px[]>> = {};
  if (spec.eyes) {
    const E = EYE[spec.eyes.size];
    for (const side of ["l", "r"] as const) {
      const [ex, ey] = spec.eyes[side];
      const flip = side === "r" ? mirrorStamp : (s: Px[]) => s;
      const glint = (st: Px[]): Px[] => (spec.shine ? st.map(([x, y, c]) => [x, y, c === WH ? spec.shine! : c]) : st);
      states[`eye-${side}`] = { open: stamp(glint(E.open), ex, ey), closed: stamp(flip(E.closed), ex, ey), happy: stamp(flip(E.happy), ex, ey), sad: stamp(glint(flip(E.sad)), ex, ey) };
    }
  }
  if (spec.mouth) {
    const M = spec.mouth.kind ?? MOUTH;
    states.mouth = Object.fromEntries(Object.entries(M).map(([k, v]) => [k, stamp(v, spec.mouth!.x, spec.mouth!.y)]));
  }
  // outfits, at the head's top, the eyes and the chin
  const worn: Px[] = [];
  if (outfit && parts.head) {
    if (outfit.hat && ART[outfit.hat]) {
      const w = widthOf(outfit.hat);
      const h = heightOf(outfit.hat);
      if (outfit.hat === "flower") worn.push(...art("flower", 20, headTop - 1));
      else worn.push(...art(outfit.hat, 16 - Math.ceil(w / 2), headTop - h + 1));
    }
    if (outfit.neck && ART[outfit.neck] && spec.eyes) {
      const w = widthOf(outfit.neck);
      worn.push(...art(outfit.neck, 16 - Math.ceil(w / 2), spec.neck ?? headBottom));
    }
    if (outfit.face && spec.eyes) {
      const [lx, ly] = spec.eyes.l;
      const [rx] = spec.eyes.r;
      const sun = outfit.face === "sunglasses";
      const F = sun ? DK : "#7A4E2D";
      for (const ex of [lx, rx]) {
        if (sun) {
          for (let x = ex - 1; x <= ex + 2; x++) for (let y = ly; y <= ly + 2; y++) worn.push([x, y, DK]);
          worn.push([ex, ly, "#7C86B8"]);
        } else {
          for (let x = ex - 1; x <= ex + 2; x++) worn.push([x, ly - 1, F], [x, ly + 3, F]);
          for (let y = ly; y <= ly + 2; y++) worn.push([ex - 1, y, F], [ex + 2, y, F]);
        }
      }
      for (let x = lx + 3; x <= rx - 2; x++) worn.push([x, ly + (sun ? 0 : 0), F]);
    }
  }

  const runs = (list: Px[]) => {
    const rows: Record<number, [number, string][]> = {};
    for (const [x, y, c] of list) {
      const r = (rows[y] ??= []);
      const k = r.findIndex((p) => p[0] === x);
      if (k >= 0) r[k] = [x, c];
      else r.push([x, c]);
    }
    let out = "";
    for (const y of Object.keys(rows).map(Number)) {
      const r = rows[y].sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < r.length; ) {
        let j = i;
        while (j + 1 < r.length && r[j + 1][0] === r[j][0] + 1 && r[j + 1][1] === r[i][1]) j++;
        out += `<rect x="${X0 + r[i][0] * PX}" y="${Y0 + y * PX}" width="${(j - i + 1) * PX}" height="${PX}" fill="${r[i][1]}"/>`;
        i = j + 1;
      }
    }
    return out;
  };
  const pivot = (list: Px[]) => {
    const xs = list.map((p) => p[0]);
    const ys = list.map((p) => p[1]);
    return `${X0 + ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * PX} ${Y0 + (Math.max(...ys) + 1) * PX}`;
  };
  const grp = (name: string) => (parts[name]?.length ? `<g data-part="${name}" data-pivot="${pivot(parts[name])}">${runs(parts[name])}</g>` : "");
  const face =
    Object.entries(states)
      .map(([name, st]) => `<g data-part="${name}">${Object.entries(st).map(([k, v]) => `<g data-state="${k}">${runs(v)}</g>`).join("")}</g>`)
      .join("") +
    (spec.blush ? `<g data-part="blush" opacity="0.75">${runs(spec.blush.flatMap(([x, y]): Px[] => [[x, y, "#FF9DB6"], [x + 1, y, "#FF9DB6"]]))}</g>` : "") +
    (worn.length ? `<g data-worn="1">${runs(worn)}</g>` : "");
  const back = ["wing-l", "wing-r", "tail", "leg-l", "leg-r", "body", "arm-l", "arm-r"];
  const front = ["shell"];
  const head = parts.head?.length ? `<g data-part="head" data-pivot="${pivot(parts.head)}">${grp("ear-l")}${grp("ear-r")}${runs(parts.head)}${face}</g>` : `${grp("ear-l")}${grp("ear-r")}`;
  const rest = Object.keys(parts).filter((p) => ![...back, ...front, "head", "ear-l", "ear-r"].includes(p));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" shape-rendering="crispEdges" data-pixel="1"><rect x="58" y="192" width="84" height="5" fill="#000" opacity="0.1"/>${back.map(grp).join("")}${rest.map(grp).join("")}${head}${front.map(grp).join("")}</svg>`;
}

// ---------------------------------------------------------------- species
interface Species {
  baby: Spec;
  teen: Spec;
  adult: Spec;
  /** How far the baby rises out of its shell. */
  lift: number;
  color: string;
}

const dino = (): Species => {
  const b = "#7ED6A0";
  const s = "#52B07C";
  const l = "#C3F5D6";
  const bel = "#FFF3CF";
  const bels = "#EAD39A";
  const sp = "#FFB547";
  const sps = "#E3842A";
  return {
    lift: 3,
    color: b,
    baby: {
      shapes: [S(poly([14.5, 17.5], [16, 14.5], [17.5, 17.5]), sp, sps, "ear-l"), S(ell(16, 23, 6.5, 5.6), b, s, "head", { hl: rect(12, 19, 14, 20), l })],
      eyes: { size: "s", l: [13, 21], r: [17, 21] },
      mouth: { x: 15, y: 23 },
      blush: [[11, 23], [19, 23]],
    },
    teen: {
      shapes: [
        S(or(ell(24, 27.5, 4.6, 2.1, -15), ell(27.5, 25.8, 1.8, 1.3)), b, s, "tail"),
        S(ell(12.5, 30, 2.6, 1.3), b, s, "leg-l"),
        S(ell(19.5, 30, 2.6, 1.3), b, s, "leg-r"),
        S(ell(16, 25.2, 6.6, 5.4), b, s, "body"),
        S(ell(16, 26.4, 3.8, 3.4), bel, bels, "body"),
        S(ell(9.8, 24.5, 1.5, 2.2, 20), b, s, "arm-l"),
        S(ell(22.2, 24.5, 1.5, 2.2, -20), b, s, "arm-r"),
        S(or(poly([11.5, 11.5], [12.5, 7], [15, 10.5]), poly([14, 10], [16, 5.5], [18, 10]), poly([17, 10.5], [19.5, 7], [20.5, 11.5])), sp, sps, "head", { crest: true }),
        S(ell(16, 16, 8.6, 6.6), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(10, 11, 12, 12), rect(9, 12, 10, 13)), l }),
      ],
      eyes: { size: "m", l: [12, 15], r: [18, 15] },
      mouth: { x: 15, y: 19 },
      blush: [[9, 18], [21, 18]],
    },
    adult: {
      shapes: [
        S(or(ell(25, 25.5, 6, 2.5, -20), ell(29.5, 22.5, 1.8, 1.5)), b, s, "tail"),
        S(or(poly([26, 23.5], [27, 20.5], [28.5, 23]), poly([22.5, 25.5], [23.5, 22.5], [25, 25])), sp, sps, "tail"),
        S(ell(11.5, 30, 3.2, 1.4), b, s, "leg-l"),
        S(ell(20.5, 30, 3.2, 1.4), b, s, "leg-r"),
        S(ell(16, 23.5, 8.4, 7.4), b, s, "body", { sd: [[1, 1], [0, 2]] }),
        S(ell(16, 25, 5, 5), bel, bels, "body"),
        S(ell(8.2, 22.5, 1.8, 2.8, 25), b, s, "arm-l"),
        S(ell(23.8, 22.5, 1.8, 2.8, -25), b, s, "arm-r"),
        S(or(poly([8, 7], [8.5, 2], [12.5, 5]), poly([11.5, 5], [13.5, 1.2], [16, 4.5]), poly([16, 4.5], [18.5, 1.2], [20.5, 5]), poly([19.5, 5], [23.5, 2], [24, 7])), sp, sps, "head", { crest: true }),
        S(ell(16, 11.8, 10, 7.6), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(9, 6, 12, 7), rect(8, 7, 9, 8)), l }),
      ],
      eyes: { size: "m", l: [11, 10], r: [19, 10] },
      mouth: { x: 15, y: 15 },
      blush: [[8, 14], [22, 14]],
    },
  };
};

const cat = (): Species => {
  const b = "#BDB6EC";
  const s = "#9087CF";
  const l = "#E6E2FF";
  const pink = "#FFA9C6";
  const earL = poly([8, 14.5], [9, 7], [14.5, 11]);
  const earInL = poly([9.6, 12.5], [10.2, 9.2], [12.6, 11]);
  const bigEar = poly([5.5, 10.5], [6.5, 1.6], [13.5, 5.5]);
  const bigEarIn = poly([7.2, 8], [7.8, 3.6], [11.2, 5.8]);
  const babyEar = poly([10, 23], [11, 17.5], [14.5, 21]);
  return {
    lift: 7,
    color: b,
    baby: {
      shapes: [
        S(babyEar, b, s, "ear-l"),
        S(mir(babyEar), b, s, "ear-r"),
        S(ell(16, 25.6, 7.2, 5.4), b, s, "head", { hl: rect(11, 22, 13, 23), l }),
        S(ell(16, 28.5, 3.6, 2), WH, "#E3E0F4", "head"),
      ],
      eyes: { size: "s", l: [12, 24], r: [18, 24] },
      mouth: { x: 15, y: 27 },
      blush: [[10, 26], [20, 26]],
    },
    teen: {
      shapes: [
        S(or(ell(22.5, 29.2, 2.2, 1.3), ell(24.6, 27.6, 1.4, 1.8), ell(25.6, 25, 1.25, 2), ell(25.4, 22.3, 1.2, 1.7), ell(24.6, 20.6, 1.3, 1.2)), b, s, "tail"),
        S(ell(13, 30, 2.3, 1.3), b, s, "leg-l"),
        S(ell(19, 30, 2.3, 1.3), b, s, "leg-r"),
        S(ell(16, 25.6, 6, 5.2), b, s, "body"),
        S(ell(16, 26.8, 3.2, 3.4), WH, "#E3E0F4", "body"),
        S(earL, b, s, "ear-l"),
        S(earInL, pink, pink, "ear-l"),
        S(mir(earL), b, s, "ear-r"),
        S(mir(earInL), pink, pink, "ear-r"),
        S(ell(16, 16.4, 8.8, 6.4), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(10, 12, 12, 13), rect(9, 13, 10, 14)), l }),
        S(ell(16, 19.4, 3.2, 2.2), WH, "#E3E0F4", "head"),
      ],
      eyes: { size: "m", l: [12, 15], r: [18, 15] },
      mouth: { x: 15, y: 19 },
      blush: [[9, 18], [21, 18]],
    },
    adult: {
      shapes: [
        S(or(ell(23.5, 29, 3, 1.4), ell(26.5, 27, 1.6, 2), ell(27.6, 24, 1.4, 2.2), ell(27.4, 20.8, 1.3, 2), ell(26.5, 18.4, 1.5, 1.4)), b, s, "tail"),
        S(ell(12, 30, 2.8, 1.4), b, s, "leg-l"),
        S(ell(20, 30, 2.8, 1.4), b, s, "leg-r"),
        S(ell(16, 24, 7.6, 7), b, s, "body", { sd: [[1, 1], [0, 2]] }),
        S(ell(16, 25.5, 4.2, 4.6), WH, "#E3E0F4", "body"),
        S(rect(9, 18, 23, 19.4), "#FF6F8E", "#D94F70", "body", { line: true }),
        S(ell(16, 20, 1.4, 1.4), "#FFD447", "#E0A92A", "body", { line: true }),
        S(bigEar, b, s, "ear-l"),
        S(bigEarIn, pink, pink, "ear-l"),
        S(mir(bigEar), b, s, "ear-r"),
        S(mir(bigEarIn), pink, pink, "ear-r"),
        S(ell(16, 11.4, 10, 7.4), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(9, 6, 12, 7), rect(8, 7, 9, 8)), l }),
        S(ell(16, 14.8, 3.6, 2.4), WH, "#E3E0F4", "head"),
      ],
      eyes: { size: "m", l: [11, 10], r: [19, 10] },
      mouth: { x: 15, y: 14 },
      blush: [[8, 13], [22, 13]],
    },
  };
};

const bun = (): Species => {
  const b = "#FFF9F4";
  const s = "#E6D6CC";
  const pink = "#FFB3C7";
  const pinks = "#F48FAA";
  return {
    lift: 8,
    color: "#FFB3C7",
    baby: {
      shapes: [S(ell(12.5, 20, 1.6, 2.4, -15), b, s, "ear-l"), S(ell(19.5, 20, 1.6, 2.4, 15), b, s, "ear-r"), S(ell(16, 26, 7.6, 5), b, s, "head", { hl: rect(11, 23, 13, 24) })],
      eyes: { size: "m", l: [12, 24], r: [18, 24] },
      mouth: { x: 15, y: 28 },
      blush: [[9, 27], [21, 27]],
      shine: "#B8CCFF",
    },
    teen: {
      shapes: [
        S(ell(22.6, 28.6, 1.6, 1.5), b, s, "tail"),
        S(ell(13, 30, 2.3, 1.3), b, s, "leg-l"),
        S(ell(19, 30, 2.3, 1.3), b, s, "leg-r"),
        S(ell(16, 25.8, 5.6, 5), b, s, "body"),
        S(ell(11.8, 6.8, 2.2, 5.6, -12), b, s, "ear-l"),
        S(ell(11.9, 7.4, 0.9, 4, -12), pink, pink, "ear-l"),
        S(ell(20.2, 6.8, 2.2, 5.6, 12), b, s, "ear-r"),
        S(ell(20.1, 7.4, 0.9, 4, 12), pink, pink, "ear-r"),
        S(ell(16, 17, 8.4, 6.4), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(10, 13, 12, 14), rect(9, 14, 10, 15)) }),
      ],
      eyes: { size: "m", l: [12, 16], r: [18, 16] },
      mouth: { x: 15, y: 20 },
      blush: [[9, 19], [21, 19]],
      shine: "#B8CCFF",
    },
    adult: {
      shapes: [
        S(ell(23.8, 27.5, 2, 1.9), b, s, "tail"),
        S(ell(12, 30, 2.8, 1.4), b, s, "leg-l"),
        S(ell(20, 30, 2.8, 1.4), b, s, "leg-r"),
        S(ell(16, 24.2, 7.2, 6.8), b, s, "body", { sd: [[1, 1], [0, 2]] }),
        S(or(ell(10.5, 5.6, 2.4, 4.6, -18), ell(6.6, 9.4, 2.4, 2.2)), b, s, "ear-l"),
        S(ell(10.5, 5.8, 1, 3.2, -18), pink, pink, "ear-l"),
        S(ell(20.6, 5, 2.4, 5.2, 10), b, s, "ear-r"),
        S(ell(20.6, 5.2, 1, 3.8, 10), pink, pink, "ear-r"),
        S(ell(16, 13.2, 9.4, 7.2), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(9, 8, 12, 9), rect(8, 9, 9, 10)) }),
        S(or(poly([8, 19], [24, 19], [23, 21.5], [9, 21.5]), poly([18, 20], [22, 20], [23, 25], [19.5, 24.5])), pink, pinks, "shell"),
      ],
      eyes: { size: "m", l: [11, 12], r: [19, 12] },
      mouth: { x: 15, y: 16 },
      blush: [[8, 15], [22, 15]],
      shine: "#B8CCFF",
    },
  };
};

const peng = (): Species => {
  const b = "#4C5FA8";
  const s = "#37468A";
  const l = "#7387D0";
  const Y = "#FFC043";
  const y = "#E39A26";
  return {
    lift: 6,
    color: "#7387D0",
    baby: {
      shapes: [
        S(poly([15.5, 20], [16.5, 17.5], [17.5, 20.5]), "#B9BFCF", "#959CB0", "ear-l"),
        S(ell(16, 25.6, 7.2, 5.8), "#B9BFCF", "#959CB0", "head", { hl: rect(11, 21, 13, 22), l: "#DDE1EA" }),
        S(ell(16, 25.8, 4.6, 3.6), WH, "#E3E6EE", "head"),
      ],
      eyes: { size: "s", l: [13, 24], r: [17, 24] },
      mouth: { x: 15, y: 26, kind: beak(Y, y) },
      blush: [[11, 26], [19, 26]],
    },
    teen: {
      shapes: [
        S(ell(13, 30.4, 2.2, 1), Y, y, "leg-l"),
        S(ell(19, 30.4, 2.2, 1), Y, y, "leg-r"),
        S(ell(7.6, 23, 1.6, 3.6, 25), b, s, "arm-l"),
        S(ell(24.4, 23, 1.6, 3.6, -25), b, s, "arm-r"),
        S(ell(16, 21.6, 8.2, 8.8), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(10, 15, 12, 16), rect(9, 16, 10, 17)), l }),
        S(or(ell(12.8, 18.6, 3.4, 3), ell(19.2, 18.6, 3.4, 3), ell(16, 25, 5.2, 5)), WH, "#E3E6EE", "head"),
      ],
      eyes: { size: "m", l: [12, 17], r: [18, 17] },
      mouth: { x: 15, y: 20, kind: beak(Y, y) },
      blush: [[10, 20], [20, 20]],
      neck: 23,
    },
    adult: {
      shapes: [
        S(ell(12, 30.4, 2.8, 1.1), Y, y, "leg-l"),
        S(ell(20, 30.4, 2.8, 1.1), Y, y, "leg-r"),
        S(ell(5.6, 19.5, 1.9, 4.8, 28), b, s, "arm-l"),
        S(ell(26.4, 19.5, 1.9, 4.8, -28), b, s, "arm-r"),
        S(ell(16, 17.8, 10, 13), b, s, "head", { sd: [[1, 1], [0, 2]], hl: or(rect(9, 9, 12, 10), rect(8, 10, 9, 11)), l }),
        S(or(ell(12.4, 12.8, 3.8, 3.4), ell(19.6, 12.8, 3.8, 3.4), ell(16, 22.5, 7, 8)), WH, "#E3E6EE", "head"),
        S(or(ell(7.6, 14.5, 1.4, 2), ell(24.4, 14.5, 1.4, 2)), Y, y, "head"),
        S(or(poly([7, 17], [25, 17], [24, 19.6], [8, 19.6]), poly([19, 18], [23, 18], [24, 24], [20.5, 23.5])), "#FF6F6F", "#D84E50", "head", { line: true }),
      ],
      eyes: { size: "m", l: [11, 11], r: [19, 11] },
      mouth: { x: 15, y: 14, kind: beak(Y, y) },
      blush: [[9, 14], [21, 14]],
      neck: 20,
    },
  };
};

const BUILD: Record<SpeciesId, () => Species> = { dino, cat, bun, peng };
const cache = new Map<SpeciesId, Species>();
const species = (id: SpeciesId) => {
  if (!cache.has(id)) cache.set(id, BUILD[id]());
  return cache.get(id)!;
};
export const speciesColor = (id: SpeciesId) => species(id).color;
export const isSpecies = (v: unknown): v is SpeciesId => typeof v === "string" && (SPECIES as string[]).includes(v);
export const isPattern = (v: unknown): v is EggPattern => typeof v === "string" && (EGG_PATTERNS as string[]).includes(v);

// ---------------------------------------------------------------- eggs
const EGG = ell(16, 20.5, 8.4, 10.3);
const zz = (x: number) => [0, 1, 2, 1][Math.floor(x) % 4];
const STAMP: Record<string, string[]> = {
  heart: [".X.X.", "XXXXX", "XXXXX", ".XXX.", "..X.."],
  heartS: ["X.X", "XXX", ".X."],
  star: ["..X..", ".XXX.", "XXXXX", ".XXX.", ".X.X."],
  starS: [".X.", "XXX", ".X."],
  dot: [".XX.", "XXXX", "XXXX", ".XX."],
  dotS: ["XX", "XX"],
};
const stamps = (...list: [string, number, number][]): Test => {
  const set = new Set<string>();
  for (const [name, ox, oy] of list) STAMP[name].forEach((row, y) => [...row].forEach((ch, x) => ch === "X" && set.add(`${ox + x},${oy + y}`)));
  return (x, y) => set.has(`${Math.floor(x)},${Math.floor(y)}`);
};
interface Pattern {
  base: [string, string];
  pat: [string, string];
  t: Test;
  pat2?: [string, string];
  t2?: Test;
}
const PATTERNS: Record<EggPattern, Pattern> = {
  dots: { base: ["#FFF3D6", "#E9D5AA"], pat: ["#FF8FA3", "#E86F86"], t: stamps(["dot", 10, 14], ["dotS", 18, 12], ["dot", 16, 19], ["dotS", 11, 24], ["dot", 19, 24], ["dotS", 15, 28], ["dotS", 21, 17], ["dotS", 9, 19]) },
  zigzag: {
    base: ["#DDF1FF", "#B4D6F0"],
    pat: ["#4C8DF0", "#3569C4"],
    t: (x, y) => y >= 17 + zz(x) && y < 20 + zz(x),
    pat2: ["#FFD34D", "#E5AC2A"],
    t2: (x, y) => (y >= 22 + zz(x) && y < 23 + zz(x)) || (y >= 12 + zz(x) && y < 13 + zz(x)),
  },
  stars: { base: ["#E9E2FF", "#C6BAF0"], pat: ["#FFD34D", "#E5AC2A"], t: stamps(["star", 10, 13], ["star", 17, 19], ["starS", 11, 25], ["starS", 18, 11], ["starS", 21, 26], ["starS", 9, 20]) },
  hearts: { base: ["#FFE6EE", "#F3C0D0"], pat: ["#FF5C8A", "#D93E6B"], t: stamps(["heart", 10, 14], ["heart", 17, 20], ["heartS", 11, 25], ["heartS", 18, 12], ["heartS", 21, 26], ["heartS", 9, 20]) },
  waves: {
    base: ["#DDF7E7", "#AEDCC0"],
    pat: ["#3FBF7F", "#2C9A63"],
    t: (x, y) => {
      const w = Math.round(Math.sin(x * 0.95) * 1.1);
      return (y >= 14 + w && y < 16 + w) || (y >= 21 + w && y < 23 + w) || (y >= 27.5 + w && y < 29 + w);
    },
  },
  diamonds: {
    base: ["#FFFFFF", "#DADAE6"],
    pat: ["#8B6CFF", "#6A4CD9"],
    t: or(
      (_x, y) => y < 13.4,
      (_x, y) => y >= 27.6,
      (x, y) => {
        const cx = Math.floor((x - 1) / 5) * 5 + 3.5;
        return Math.abs(x - cx) + Math.abs(y - 20.5) <= 2.4;
      },
    ),
    pat2: ["#FFD34D", "#E5AC2A"],
    t2: (_x, y) => y >= 13.4 && y < 14.4,
  },
};
export const patternColor = (p: EggPattern) => PATTERNS[p].pat[0];
const colorOf =
  (P: Pattern) =>
  (x: number, y: number): [string, string] =>
    P.t2 && P.t2(x, y) ? P.pat2! : P.t(x, y) ? P.pat : P.base;
const eggShape = (P: Pattern, test: Test = EGG, part = "body", o: Partial<Shape> = {}) =>
  S(test, P.base[0], P.base[1], part, { fc: colorOf(P), sd: [], rim: test, hl: or(rect(10, 13, 11, 16), rect(11, 12, 12, 13)), l: WH, ...o });
const crackLine = (x0: number, x1: number, y0: number): Px[] => {
  const out: Px[] = [];
  for (let x = x0; x <= x1; x++) out.push([x, y0 + zz(x), DK]);
  return out;
};
const sparkle = (x: number, y: number, c = GLOW): Px[] => [[x, y, c], [x - 1, y, c], [x + 1, y, c], [x, y - 1, c], [x, y + 1, c]];
const CRACKS: Record<Crack, Px[]> = {
  0: [],
  1: [[18, 11, DK], [19, 12, DK], [18, 13, DK], [19, 14, DK]],
  2: [[18, 11, DK], [19, 12, DK], ...crackLine(10, 22, 14), [12, 16, DK], [13, 17, DK]],
  3: [
    [18, 11, DK],
    [19, 12, DK],
    ...crackLine(8, 24, 16),
    ...crackLine(8, 24, 16)
      .filter(([x]) => x % 4 === 2)
      .map(([x, y]): Px => [x, y + 1, GLOW]),
    [12, 19, DK],
    [11, 20, DK],
    [21, 20, DK],
    [22, 21, DK],
  ],
};
const SPARKLES: Px[] = [...sparkle(4, 10), ...sparkle(28, 14), ...sparkle(3, 23), ...sparkle(29, 26)];

/** The digital egg; more cracks as it gets closer to hatching. */
export function eggSvg(pattern: EggPattern, crack: Crack = 0): string {
  const P = PATTERNS[pattern] ?? PATTERNS.dots;
  return render({
    shapes: [eggShape(P)],
    overlay: [...CRACKS[crack], ...(crack >= 3 ? SPARKLES : [])].map(([x, y, c]): [number, number, string, string] => [x, y, c, "body"]),
    halo: crack >= 3 ? GLOW : undefined,
  });
}

/** The moment it opens: the top flies off and light pours out. */
export function hatchingSvg(pattern: EggPattern): string {
  const P = PATTERNS[pattern] ?? PATTERNS.dots;
  const bottom = and(EGG, (x, y) => y > 22 + zz(x));
  const top: Test = (x, y) => {
    const a = (20 * Math.PI) / 180;
    const dx = x - 16;
    const dy = y + 8 - 12;
    const X = 16 + dx * Math.cos(a) - dy * Math.sin(a);
    const Y = 12 + dx * Math.sin(a) + dy * Math.cos(a);
    return EGG(X, Y) && Y < 22 + zz(X);
  };
  const rays: Px[] = [];
  for (const [x, y] of [[16, 5], [6, 13], [26, 13], [3, 20], [29, 20], [8, 6], [24, 6]]) rays.push(...sparkle(x, y));
  return render({
    shapes: [S(ell(16, 20.5, 6.8, 5), "#FFF6C2", "#FFE58A", "body"), eggShape(P, top, "head", { hl: undefined }), eggShape(P, bottom, "shell", { hl: undefined })],
    overlay: [...rays, ...sparkle(16, 20, WH)].map(([x, y, c]): [number, number, string, string] => [x, y, c, "body"]),
  });
}

/** Egg progress (0…1) → how cracked it looks. */
export const crackOf = (p: number): Crack => (p >= 0.9 ? 3 : p >= 0.6 ? 2 : p >= 0.3 ? 1 : 0);

// ---------------------------------------------------------------- the pet
const cacheSvg = new Map<string, string>();

/** The pet at a stage (a baby sits in its egg's shell), wearing pixel outfits. */
export function petSvg(id: SpeciesId, stage: PixelStage, pattern: EggPattern, outfit?: PixelOutfit): string {
  const key = `${id}|${stage}|${pattern}|${outfit?.hat ?? ""}|${outfit?.face ?? ""}|${outfit?.neck ?? ""}`;
  const hit = cacheSvg.get(key);
  if (hit) return hit;
  const sp = species(isSpecies(id) ? id : "dino");
  let spec: Spec;
  if (stage === "baby") {
    const P = PATTERNS[pattern] ?? PATTERNS.dots;
    const lift = sp.lift;
    const up = ([x, y]: [number, number]): [number, number] => [x, y - lift];
    const bottom = and(EGG, (x, y) => y > 24 - (Math.floor(x) % 4 === 1 ? 1 : 0));
    spec = {
      ...sp.baby,
      shapes: [...sp.baby.shapes.map((s) => ({ ...s, t: (x: number, y: number) => s.t(x, y + lift) })), eggShape(P, bottom, "shell", { hl: undefined })],
      eyes: sp.baby.eyes && { ...sp.baby.eyes, l: up(sp.baby.eyes.l), r: up(sp.baby.eyes.r) },
      mouth: sp.baby.mouth && { ...sp.baby.mouth, y: sp.baby.mouth.y - lift },
      blush: sp.baby.blush?.map(up),
    };
  } else spec = stage === "teen" ? sp.teen : sp.adult;
  const svg = render(spec, outfit);
  if (cacheSvg.size > 80) cacheSvg.clear();
  cacheSvg.set(key, svg);
  return svg;
}

/** Who's inside? A dark shape with a question mark. */
export function mysterySvg(): string {
  return render({
    shapes: [
      S(or(ell(8.5, 21, 2.6, 4, -30), ell(23.5, 21, 2.6, 4, 30)), "#4A4466", "#3A3555", "wing-l"),
      S(or(ell(16, 23, 7, 7.3), poly([15, 16.5], [14, 11], [17.5, 13.5], [17.5, 16.5]), ell(14.6, 11.4, 1.5, 1.5)), "#5A5378", "#433D5E", "body"),
    ],
    overlay: ([[15, 19], [16, 19], [17, 19], [14, 20], [18, 20], [18, 21], [17, 22], [16, 23], [16, 25]] as [number, number][]).map(([x, y]): [number, number, string, string] => [x, y, WH, "body"]),
  });
}

// ---------------------------------------------------------------- props (pixel art, same grid)
const PROPS: Record<string, { rows: string[]; pal: Record<string, string>; at: [number, number]; cls: string }[]> = {
  eat: [{ rows: ["..yoyo....", "wwwwwwwwww", "bbbbbbbbbb", ".bbbbbbbb.", "..bbbbbb.."], pal: { y: "#F2B45C", o: "#FFDE8A", w: "#F7E3A1", b: "#8FB8E8" }, at: [11, 26], cls: "pp-bowl" }],
  bath: [
    { rows: [".b.", "b.b", ".b."], pal: { b: "#8CC4EE" }, at: [4, 22], cls: "pp-bub" },
    { rows: [".bb.", "b..b", "b..b", ".bb."], pal: { b: "#8CC4EE" }, at: [25, 19], cls: "pp-bub d1" },
    { rows: [".b.", "b.b", ".b."], pal: { b: "#8CC4EE" }, at: [6, 11], cls: "pp-bub d2" },
    { rows: [".b.", "b.b", ".b."], pal: { b: "#8CC4EE" }, at: [24, 8], cls: "pp-bub d3" },
  ],
  play: [{ rows: [".rr.", "rwrr", "rrrr", ".rr."], pal: { r: "#F76C6C", w: "#FFFFFF" }, at: [26, 27], cls: "pp-ball" }],
  sleep: [
    { rows: ["zzz", "..z", ".z.", "zzz"], pal: { z: "#7C8DB5" }, at: [23, 6], cls: "pp-z" },
    { rows: ["zz", ".z", "zz"], pal: { z: "#7C8DB5" }, at: [27, 2], cls: "pp-z d1" },
  ],
  sick: [
    { rows: ["b.b.b", "b.b.b", ".....", "b.b.b"], pal: { b: "#6F8FD8" }, at: [13, 1], cls: "pp-sick" },
    { rows: [".b", "bb", "bb"], pal: { b: "#9AD8FF" }, at: [25, 9], cls: "pp-drop" },
  ],
  read: [{ rows: ["wwww.wwww", "wggw.wggw", "wwwwwwwww", "bbbbbbbbb"], pal: { w: "#FFFFFF", g: "#9AA3B5", b: "#7CA7E8" }, at: [11, 26], cls: "pp-book" }],
  happy: [
    { rows: ["p.p", "ppp", ".p."], pal: { p: "#FF6F91" }, at: [4, 9], cls: "pp-heart" },
    { rows: ["p.p", "ppp", ".p."], pal: { p: "#FF6F91" }, at: [26, 6], cls: "pp-heart d1" },
    { rows: ["p.p", "ppp", ".p."], pal: { p: "#FF6F91" }, at: [27, 15], cls: "pp-heart d2" },
  ],
  dirty: [
    { rows: ["d.", ".d", "d.", ".d"], pal: { d: "#9AA36A" }, at: [8, 2], cls: "pp-stink" },
    { rows: ["d.", ".d", "d.", ".d"], pal: { d: "#9AA36A" }, at: [22, 1], cls: "pp-stink d1" },
    { rows: ["mm", "m."], pal: { m: "#8A6A4A" }, at: [12, 25], cls: "" },
    { rows: ["m"], pal: { m: "#8A6A4A" }, at: [19, 22], cls: "" },
  ],
  dead: [{ rows: [".yyyyyy.", "y......y", ".yyyyyy."], pal: { y: "#F7D35C" }, at: [12, 0], cls: "pp-halo" }],
  medicine: [{ rows: ["pppww", "pppww"], pal: { p: "#F27C9A", w: "#FFFFFF" }, at: [22, 20], cls: "pp-pill" }],
};
PROPS.wave = PROPS.happy;

/** Things around a pixel pet for an action (an SVG's inner markup, viewBox 200). */
export function pixelProps(act: string): string {
  const list = PROPS[act];
  if (!list) return "";
  return list
    .map((p) => {
      let out = "";
      p.rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
          if (ch === ".") return;
          out += `<rect x="${X0 + (p.at[0] + x) * PX}" y="${Y0 + (p.at[1] + y) * PX}" width="${PX}" height="${PX}" fill="${p.pal[ch] ?? DK}"/>`;
        }),
      );
      return `<g class="${p.cls}">${out}</g>`;
    })
    .join("");
}

// ---------------------------------------------------------------- drawn by hand (or by a model)

/** A creature as coloured cells per part (flat colours: shading and outlines are added). */
export interface PixelDraw {
  cells: Record<string, Px[]>;
  /** Top-left of each 2×3 eye. */
  eyes: { l: [number, number]; r: [number, number] };
  /** Mouth: its 4 pixels start one left of x. */
  mouth: [number, number];
}

const darken = (hex: string, k = 0.8) => {
  const m = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)))
    .toString(16)
    .padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
};

/** A built-in form as flat cells (the example a model is shown). */
export function flatCells(id: SpeciesId, stage: "teen" | "adult"): PixelDraw {
  const sp = species(id)[stage];
  const cells: Record<string, Px[]> = {};
  // Each part whole (later shapes of a part paint over earlier ones).
  for (const s of sp.shapes) {
    const list = (cells[s.part] ??= []);
    for (let y = 0; y < G; y++)
      for (let x = 0; x < G; x++) {
        if (!s.t(x + 0.5, y + 0.5)) continue;
        const k = list.findIndex((p) => p[0] === x && p[1] === y);
        const c = s.fc ? s.fc(x + 0.5, y + 0.5)[0] : s.f;
        if (k >= 0) list[k] = [x, y, c];
        else list.push([x, y, c]);
      }
  }
  return { cells, eyes: { l: sp.eyes!.l, r: sp.eyes!.r }, mouth: [sp.mouth!.x, sp.mouth!.y] };
}

/** Render a drawn creature at a stage: a baby sits in its egg's shell. */
export function drawSvg(d: PixelDraw, stage: PixelStage, pattern: EggPattern, outfit?: PixelOutfit): string {
  const lift = stage === "baby" ? Math.max(0, Math.min(10, d.mouth[1] - 20)) : 0;
  const shapes: Shape[] = Object.entries(d.cells).map(([part, list]) => {
    const map = new Map(list.map(([x, y, c]) => [`${x},${y}`, c]));
    const at = (x: number, y: number) => map.get(`${Math.floor(x)},${Math.floor(y) + lift}`);
    return S((x, y) => at(x, y) !== undefined, "#000", "#000", part, { fc: (x, y) => [at(x, y)!, darken(at(x, y)!)] });
  });
  if (stage === "baby") {
    const P = PATTERNS[pattern] ?? PATTERNS.dots;
    shapes.push(eggShape(P, and(EGG, (x, y) => y > 24 - (Math.floor(x) % 4 === 1 ? 1 : 0)), "shell", { hl: undefined }));
  }
  const spec: Spec = {
    shapes,
    eyes: { size: "m", l: [d.eyes.l[0], d.eyes.l[1] - lift], r: [d.eyes.r[0], d.eyes.r[1] - lift] },
    mouth: { x: d.mouth[0], y: d.mouth[1] - lift },
    blush: [
      [d.eyes.l[0] - 3, d.eyes.l[1] + 3 - lift],
      [d.eyes.r[0] + 3, d.eyes.r[1] + 3 - lift],
    ],
  };
  return render(spec, outfit);
}
