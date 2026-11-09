// A pet you design: a model draws a small pixel creature (from a picture or a description) in a
// plain-text format — a palette and a 32×32 map — and Kero adds the outlines, shading, face,
// outfits and animations. The same text is what's saved (pet/avatars/<id>.pixel), edited in
// follow-up requests, and exported as a .keropet file.
import { flatCells, type PixelDraw, type Px } from "./pixel";

const PARTS = ["body", "head", "ear-l", "ear-r", "arm-l", "arm-r", "leg-l", "leg-r", "tail", "wing-l", "wing-r"];
const G = 32;

export interface CustomPet {
  name: string;
  /** letter → colour and part. */
  palette: { ch: string; color: string; part: string }[];
  /** 32 rows of 32 characters ("." empty). */
  rows: string[];
  eyes: { l: [number, number]; r: [number, number] };
  mouth: [number, number];
}

export interface Parsed {
  pet: CustomPet | null;
  /** Fixed on the way (shown as small print). */
  notes: string[];
}

const num = (v: string | undefined) => (v === undefined ? NaN : Number(v));

/** Read a model's reply (or a .keropet file); fixes small mistakes, rejects nonsense. */
export function parseCustom(text: string): Parsed {
  const notes: string[] = [];
  const body = text.match(/<pixelpet>([\s\S]*?)<\/pixelpet>/i)?.[1] ?? text;
  const lines = body.split(/\r?\n/);
  const name = (body.match(/^\s*name\s*:\s*(.+)$/im)?.[1] ?? "").trim().slice(0, 30);
  const palette: CustomPet["palette"] = [];
  const rows: string[] = [];
  let mode: "" | "palette" | "map" = "";
  let eyes: CustomPet["eyes"] | null = null;
  let mouth: [number, number] | null = null;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const low = line.trim().toLowerCase();
    if (/^palette\s*:/.test(low)) {
      mode = "palette";
      continue;
    }
    if (/^map\s*:/.test(low)) {
      mode = "map";
      continue;
    }
    const e = low.match(/^eyes\s*:\s*(\d+)\s*[, ]\s*(\d+)\s*[,;]?\s*(\d+)\s*[, ]\s*(\d+)/);
    if (e) {
      eyes = { l: [num(e[1]), num(e[2])], r: [num(e[3]), num(e[4])] };
      mode = "";
      continue;
    }
    const m = low.match(/^mouth\s*:\s*(\d+)\s*[, ]\s*(\d+)/);
    if (m) {
      mouth = [num(m[1]), num(m[2])];
      mode = "";
      continue;
    }
    if (/^name\s*:/.test(low)) continue;
    if (mode === "palette") {
      const p = line.trim().match(/^(\S)\s*[:=]?\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b\s*([A-Za-z-]+)?/);
      if (p) {
        let color = p[2];
        if (color.length === 4) color = `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
        const part = PARTS.includes((p[3] ?? "").toLowerCase()) ? p[3].toLowerCase() : "body";
        if (p[1] !== "." && !palette.some((x) => x.ch === p[1])) palette.push({ ch: p[1], color: color.toUpperCase(), part });
        continue;
      }
      if (line.trim()) mode = "map";
    }
    if (mode === "map") {
      const r = line.replace(/^\s*`+|`+\s*$/g, "").replace(/\s/g, "");
      if (r) rows.push(r);
    }
  }
  if (!palette.length) return { pet: null, notes: ["no palette"] };
  if (rows.length < 8) return { pet: null, notes: ["no map"] };
  const known = new Set(palette.map((p) => p.ch));
  let grid = rows.slice(0, G).map((r) => [...r.slice(0, G).padEnd(G, ".")].map((ch) => (known.has(ch) ? ch : ".")).join(""));
  if (rows.length !== G) notes.push(`${rows.length} rows`);
  while (grid.length < G) grid.unshift(".".repeat(G));
  // Stand on the floor (bottom row free for the outline) and stay in the middle.
  const filled = grid.map((r) => /[^.]/.test(r));
  const bottom = filled.lastIndexOf(true);
  if (bottom < 0) return { pet: null, notes: ["empty map"] };
  const dy = 30 - bottom;
  const xs = grid.flatMap((r) => [...r].map((ch, x) => (ch === "." ? -1 : x)).filter((x) => x >= 0));
  const dx = Math.round(16 - (Math.min(...xs) + Math.max(...xs) + 1) / 2);
  if (dy || dx) {
    const shifted = Array.from({ length: G }, () => Array(G).fill("."));
    grid.forEach((r, y) =>
      [...r].forEach((ch, x) => {
        if (ch !== "." && y + dy >= 0 && y + dy < G && x + dx >= 0 && x + dx < G) shifted[y + dy][x + dx] = ch;
      }),
    );
    grid = shifted.map((r) => r.join(""));
    if (dy) notes.push("moved to the floor");
  }
  // A face needs a head: without one, the body is the head.
  const partOf = new Map(palette.map((p) => [p.ch, p.part]));
  const used = new Set(grid.join("").replace(/\./g, ""));
  if (![...used].some((ch) => partOf.get(ch) === "head")) {
    for (const p of palette) if (p.part === "body") p.part = "head";
    notes.push("body used as head");
  }
  // Eyes and mouth: as given (moved with the drawing), or guessed from the head.
  const isHead = new Set(palette.filter((p) => p.part === "head").map((p) => p.ch));
  const head: [number, number][] = [];
  grid.forEach((r, y) => [...r].forEach((ch, x) => isHead.has(ch) && head.push([x, y])));
  if (!head.length) return { pet: null, notes: ["no head"] };
  const hx0 = Math.min(...head.map((p) => p[0]));
  const hx1 = Math.max(...head.map((p) => p[0]));
  const hy0 = Math.min(...head.map((p) => p[1]));
  const hy1 = Math.max(...head.map((p) => p[1]));
  const ok = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x < G && y >= 0 && y < G;
  if (eyes) eyes = { l: [eyes.l[0] + dx, eyes.l[1] + dy], r: [eyes.r[0] + dx, eyes.r[1] + dy] };
  if (!eyes || !ok(...eyes.l) || !ok(...eyes.r)) {
    const cy = Math.round(hy0 + (hy1 - hy0) * 0.45);
    const w = hx1 - hx0;
    eyes = { l: [Math.round(hx0 + w * 0.28), cy], r: [Math.round(hx1 - w * 0.28) - 1, cy] };
    notes.push("eyes placed");
  }
  if (mouth) mouth = [mouth[0] + dx, mouth[1] + dy];
  if (!mouth || !ok(...mouth)) {
    mouth = [15, Math.min(hy1 - 1, eyes.l[1] + 4)];
    notes.push("mouth placed");
  }
  return { pet: { name: name || "", palette, rows: grid, eyes, mouth }, notes };
}

/** Cells per part, for the renderer. */
export function toDraw(p: CustomPet): PixelDraw {
  const by = new Map(p.palette.map((x) => [x.ch, x]));
  const cells: Record<string, Px[]> = {};
  p.rows.forEach((r, y) =>
    [...r].forEach((ch, x) => {
      const e = by.get(ch);
      if (e) (cells[e.part] ??= []).push([x, y, e.color]);
    }),
  );
  return { cells, eyes: p.eyes, mouth: p.mouth };
}

/** Back to text (saved, exported, sent back to the model to edit). */
export function customToText(p: CustomPet): string {
  return [
    "<pixelpet>",
    `name: ${p.name}`,
    "palette:",
    ...p.palette.map((x) => `${x.ch} ${x.color} ${x.part}`),
    "map:",
    ...p.rows,
    `eyes: ${p.eyes.l[0]} ${p.eyes.l[1]}, ${p.eyes.r[0]} ${p.eyes.r[1]}`,
    `mouth: ${p.mouth[0]} ${p.mouth[1]}`,
    "</pixelpet>",
  ].join("\n");
}

/** A built-in pet in the same format: the worked example in the prompt. */
function example(): string {
  const d = flatCells("cat", "teen");
  const letters = "BWPHEFKLMNQRSTUVXYZ";
  const palette: CustomPet["palette"] = [];
  const grid = Array.from({ length: G }, () => Array(G).fill("."));
  for (const [part, list] of Object.entries(d.cells))
    for (const [x, y, c] of list) {
      let e = palette.find((p) => p.part === part && p.color === c);
      if (!e) {
        e = { ch: letters[palette.length] ?? "Z", color: c, part };
        palette.push(e);
      }
      grid[y][x] = e.ch;
    }
  return customToText({ name: "lavender kitten", palette, rows: grid.map((r) => r.join("")), eyes: d.eyes, mouth: d.mouth });
}

/** The instructions for the model that draws. */
export function pixelSystem(): string {
  return `You are a pixel artist designing a cute chibi creature for a desktop pet game. You draw on a 32×32 grid and answer with ONE <pixelpet> block, nothing else.

Format:
<pixelpet>
name: a short species name (2–4 words)
palette:
one line per colour: a letter, a hex colour, the body part it belongs to
map:
exactly 32 lines of exactly 32 characters: palette letters, "." for empty
eyes: x y, x y        (top-left pixel of each 2×3 eye: left eye, right eye)
mouth: x y            (the mouth is 4 pixels wide starting at x-1)
</pixelpet>

Parts: head, body, ear-l, ear-r, arm-l, arm-r, leg-l, leg-r, tail, wing-l, wing-r ("-l" is the left side of the picture). Use only the parts the creature has; head and body are required. Every part is a separate group that moves on its own (ears twitch, legs walk, tail wags), so give each its own letters even if the colour is the same.

Style rules:
- Cute and chunky: a big round head (about 16–20 wide), a small body, short legs; facing the viewer, symmetric.
- The feet stand on row 30, centred on columns 15–16. Row 31 stays empty.
- Flat colours, 2–6 of them: a main colour, a lighter belly or muzzle, small accents (inner ears, cheeks, spots). No black outlines, no shading, no eyes, no mouth in the map — they are added automatically (eyes and mouth at the coordinates you give, on the head).
- Leave a 2×3 area of plain head colour where each eye goes, and room for the 4-pixel mouth below them.
- Keep it recognisable at 64 pixels: simple silhouette, a clear idea (ears, a tail, a pattern, an accessory).

Example (a lavender kitten):
${example()}`;
}

/** What to send for a new creature. */
export function drawPrompt(description: string, hasImage: boolean): string {
  const d = description.trim();
  if (hasImage) return `Draw a cute pixel-pet version of the creature or character in this picture${d ? ` (${d})` : ""}. Keep its key colours and features; make it chibi.`;
  return `Draw a cute pixel pet: ${d || "an original little creature"}.`;
}
