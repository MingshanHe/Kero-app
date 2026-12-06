// The pet as small pictures for the home-screen widget, which cannot run the page's drawing code.
// A pixel pet's SVG (lib/pet/pixel.ts) is nothing but squares on a 32×32 grid, in groups that
// name the states of its face. This paints the same squares on a canvas, one canvas pixel
// each, with the face and the things around it that PetSprite shows for an action; the widget
// scales the picture up without smoothing.
import { pixelProps } from "../../lib/pet/pixel";
import type { EyeState, MouthState } from "../../lib/pet/rig";

/** The grid of pixel.ts: 32 cells of 6 units, starting 4 units from the left. */
const CELLS = 32;
const UNIT = 6;
const LEFT = 4;

/** The pictures a widget may ask for: PetSprite's actions that make sense standing still. */
export type SpriteAct = "idle" | "happy" | "sleep" | "hungry" | "dirty" | "sad" | "sick" | "dead" | "eat" | "bath" | "play";

/** The faces PetSprite puts on (its FACE table). */
const FACE: Record<SpriteAct, [EyeState, MouthState]> = {
  idle: ["open", "smile"],
  happy: ["happy", "open"],
  sleep: ["closed", "o"],
  hungry: ["sad", "o"],
  dirty: ["sad", "sad"],
  sad: ["sad", "sad"],
  sick: ["sad", "sad"],
  dead: ["closed", "smile"],
  eat: ["happy", "open"],
  bath: ["happy", "o"],
  play: ["happy", "open"],
};

export const isSpriteAct = (a: string): a is SpriteAct => Object.prototype.hasOwnProperty.call(FACE, a);

/** Paint the squares of a pixel SVG, leaving out the face's other states. */
function paint(ctx: CanvasRenderingContext2D, root: Element, eyes: EyeState, mouth: MouthState) {
  const walk = (el: Element, alpha: number) => {
    for (const c of Array.from(el.children)) {
      const tag = c.tagName.toLowerCase();
      const o = Number(c.getAttribute("opacity") ?? "1");
      const a = alpha * (Number.isFinite(o) ? o : 1);
      if (tag === "g") {
        const state = c.getAttribute("data-state");
        if (state && state !== (el.getAttribute("data-part") === "mouth" ? mouth : eyes)) continue;
        walk(c, a);
      } else if (tag === "rect") {
        const n = (k: string) => Number(c.getAttribute(k) ?? "0");
        const x = Math.round((n("x") - LEFT) / UNIT);
        const y = Math.round(n("y") / UNIT);
        const w = Math.round(n("width") / UNIT);
        const h = Math.round(n("height") / UNIT);
        const fill = c.getAttribute("fill");
        // The soft shadow under the pet lies below the grid: left out.
        if (!fill || w <= 0 || h <= 0 || y >= CELLS) continue;
        ctx.globalAlpha = a;
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, w, h);
      }
    }
  };
  walk(root, 1);
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}.${h >>> 0}`;
};

const cache = new Map<string, string>();

/**
 * One picture of the pet as a PNG in base64 ("" where there is no canvas to draw on).
 * `act` null = as drawn, no face to choose (an egg).
 */
export function spritePng(svg: string, act: SpriteAct | null): string {
  const key = `${act ?? ""}|${hash(svg)}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let out = "";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = CELLS;
    canvas.height = CELLS;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const parse = (text: string) => new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
      const [eyes, mouth] = FACE[act ?? "idle"];
      paint(ctx, parse(svg), eyes, mouth);
      const props = act ? pixelProps(act) : "";
      if (props) paint(ctx, parse(`<svg xmlns="http://www.w3.org/2000/svg">${props}</svg>`), eyes, mouth);
      out = canvas.toDataURL("image/png").split(",")[1] ?? "";
    }
  } catch {
    out = "";
  }
  if (cache.size > 80) cache.clear();
  cache.set(key, out);
  return out;
}
