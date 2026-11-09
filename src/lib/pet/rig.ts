// The pet's avatar format: one SVG (viewBox 0 0 200 200, feet on y = 190) split into named parts
// that Kero's animation engine moves — the built-in pixel pets (pixel.ts) and the ones a model draws
// from a picture or a description all follow it, so every pet can walk, eat, bathe, sleep…
//
//   <g data-part="tail" data-pivot="x y">      optional, swings around the pivot
//   <g data-part="leg-l|leg-r" data-pivot>     optional, swing when walking
//   <g data-part="body">                       required
//   <g data-part="arm-l|arm-r|wing-l|wing-r" data-pivot>   optional
//   <g data-part="head" data-pivot data-hat="x y w">       required; holds the face:
//      <g data-part="ear-l|ear-r" data-pivot>  optional
//      <g data-part="eye-l|eye-r"> with <g data-state="open|closed|happy|sad">  (open + closed required)
//      <g data-part="mouth"> with <g data-state="smile|open|sad|o">           (smile + open required)
//      <g data-part="blush">                   optional
//
// Only drawing elements are kept (no scripts, text, images, links or styles), so a drawn avatar
// can't do anything but be looked at.

export const VIEWBOX = "0 0 200 200";
export const GROUND_Y = 190;

export const PARTS = [
  "body",
  "head",
  "eye-l",
  "eye-r",
  "mouth",
  "ear-l",
  "ear-r",
  "arm-l",
  "arm-r",
  "wing-l",
  "wing-r",
  "leg-l",
  "leg-r",
  "tail",
  "blush",
] as const;
export type PartName = (typeof PARTS)[number];
export const REQUIRED_PARTS: PartName[] = ["body", "head", "eye-l", "eye-r", "mouth"];
export const EYE_STATES = ["open", "closed", "happy", "sad"] as const;
export const MOUTH_STATES = ["smile", "open", "sad", "o"] as const;
export type EyeState = (typeof EYE_STATES)[number];
export type MouthState = (typeof MOUTH_STATES)[number];

const ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "title",
]);

const ALLOWED_ATTRS = new Set([
  "viewbox",
  "xmlns",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "width",
  "height",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-miterlimit",
  "opacity",
  "transform",
  "clip-path",
  "clip-rule",
  "id",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientunits",
  "gradienttransform",
  "fx",
  "fy",
  "spreadmethod",
  "data-part",
  "data-pivot",
  "data-state",
  "data-hat",
  "pathlength",
]);

/** CSS properties a model may put in style="" that we turn into attributes. */
const STYLE_PROPS = new Set(["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "opacity", "fill-rule"]);

export interface RigCheck {
  /** Usable (the required parts are there). */
  ok: boolean;
  /** The cleaned SVG. */
  svg: string;
  /** What's wrong (for the model to fix, or to show). */
  problems: string[];
  /** The body's colour (for the egg and the UI). */
  color: string;
}

/** The SVG inside a model's answer (```svg fences, text around it). */
export function extractSvg(text: string): string | null {
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  return text.slice(start, end + 6);
}

const NUM = /^-?\d+(?:\.\d+)?$/;

/** "x y" (or "x,y") → [x, y]. */
export function parsePivot(v: string | null | undefined): [number, number] | null {
  const parts = (v ?? "").trim().split(/[\s,]+/);
  if (parts.length < 2 || !NUM.test(parts[0]) || !NUM.test(parts[1])) return null;
  return [Number(parts[0]), Number(parts[1])];
}

function safeUrl(v: string): boolean {
  const m = v.match(/url\(([^)]*)\)/gi);
  if (!m) return !/javascript:|data:|expression\(/i.test(v);
  return m.every((u) => /^url\(\s*["']?#[\w-]+["']?\s*\)$/i.test(u));
}

/** Clean an avatar SVG and check it follows the format. Needs a DOM (DOMParser). */
export function sanitizeRig(raw: string): RigCheck {
  const problems: string[] = [];
  const src = extractSvg(raw);
  if (!src) return { ok: false, svg: "", problems: ["no <svg> element found"], color: "#cccccc" };
  if (src.length > 120_000) problems.push("the SVG is too large (keep it under 60 KB)");
  const doc = new DOMParser().parseFromString(src, "image/svg+xml");
  if (doc.getElementsByTagName("parsererror").length) {
    return { ok: false, svg: "", problems: ["the SVG is not well-formed XML"], color: "#cccccc" };
  }
  const root = doc.documentElement;
  if (root.tagName.toLowerCase() !== "svg") return { ok: false, svg: "", problems: ["the root element is not <svg>"], color: "#cccccc" };

  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase().replace(/^svg:/, "");
      if (!ALLOWED_TAGS.has(tag)) {
        child.remove();
        continue;
      }
      clean(child);
      walk(child);
    }
  };
  const clean = (el: Element) => {
    // style="fill: …" → attributes; everything else in style is dropped.
    const style = el.getAttribute("style");
    if (style) {
      for (const decl of style.split(";")) {
        const [k, ...rest] = decl.split(":");
        const prop = k?.trim().toLowerCase();
        const val = rest.join(":").trim();
        if (prop && STYLE_PROPS.has(prop) && val && safeUrl(val) && !el.hasAttribute(prop)) el.setAttribute(prop, val);
      }
    }
    for (const a of Array.from(el.attributes)) {
      const name = a.name.toLowerCase();
      if (!ALLOWED_ATTRS.has(name) || !safeUrl(a.value)) el.removeAttribute(a.name);
    }
  };
  clean(root);
  walk(root);
  root.setAttribute("viewBox", VIEWBOX);
  root.removeAttribute("width");
  root.removeAttribute("height");
  root.setAttribute("xmlns", "http://www.w3.org/2000/svg");

  // Parts: known names, and no transform on the part itself (the engine animates it): move it inside.
  const parts = new Map<string, Element>();
  for (const el of Array.from(root.querySelectorAll("[data-part]"))) {
    const name = el.getAttribute("data-part") ?? "";
    if (!(PARTS as readonly string[]).includes(name)) {
      el.removeAttribute("data-part");
      continue;
    }
    if (parts.has(name)) {
      problems.push(`data-part="${name}" is used twice`);
      el.removeAttribute("data-part");
      continue;
    }
    parts.set(name, el);
    const tr = el.getAttribute("transform");
    if (tr) {
      const inner = doc.createElementNS("http://www.w3.org/2000/svg", "g");
      inner.setAttribute("transform", tr);
      while (el.firstChild) inner.appendChild(el.firstChild);
      el.appendChild(inner);
      el.removeAttribute("transform");
    }
    const pv = el.getAttribute("data-pivot");
    if (pv && !parsePivot(pv)) el.removeAttribute("data-pivot");
  }
  for (const p of REQUIRED_PARTS) if (!parts.has(p)) problems.push(`missing the required part data-part="${p}"`);
  const head = parts.get("head");
  for (const p of ["eye-l", "eye-r", "mouth"]) {
    const el = parts.get(p);
    if (el && head && !head.contains(el)) problems.push(`data-part="${p}" must be inside the head group`);
  }
  for (const eye of ["eye-l", "eye-r"]) {
    const el = parts.get(eye);
    if (!el) continue;
    for (const st of ["open", "closed"]) if (!el.querySelector(`[data-state="${st}"]`)) problems.push(`${eye} needs a data-state="${st}" group`);
  }
  const mouth = parts.get("mouth");
  if (mouth) for (const st of ["smile", "open"]) if (!mouth.querySelector(`[data-state="${st}"]`)) problems.push(`mouth needs a data-state="${st}" group`);
  for (const p of ["leg-l", "leg-r", "arm-l", "arm-r", "wing-l", "wing-r", "tail", "ear-l", "ear-r", "head"]) {
    const el = parts.get(p);
    if (el && !el.getAttribute("data-pivot")) problems.push(`data-part="${p}" has no data-pivot (the point it turns around)`);
  }
  // Drawn into the canvas, not off it.
  const count = root.querySelectorAll("path,circle,ellipse,rect,polygon,polyline,line").length;
  if (count < 6) problems.push("the drawing has very few shapes");
  if (count > 600) problems.push("the drawing has too many shapes (keep it under 300)");

  const svg = new XMLSerializer().serializeToString(root);
  const fatal = problems.some((p) => p.startsWith("missing") || p.includes("must be inside") || p.includes("needs a data-state"));
  return { ok: !fatal, svg, problems, color: bodyColor(parts.get("body")) };
}

function bodyColor(body: Element | undefined): string {
  if (!body) return "#cccccc";
  for (const el of Array.from(body.querySelectorAll("[fill]"))) {
    const f = el.getAttribute("fill") ?? "";
    if (/^#[0-9a-f]{3,8}$/i.test(f) && !/^#(fff|ffffff|000|000000)$/i.test(f)) return f;
  }
  return "#cccccc";
}

/** Make ids unique per drawing (several avatars on one page share none). */
export function prefixIds(svg: string, prefix: string): string {
  const ids = new Set<string>();
  svg.replace(/\sid="([\w-]+)"/g, (_, id: string) => (ids.add(id), ""));
  if (!ids.size) return svg;
  let out = svg;
  for (const id of ids) {
    out = out.split(`id="${id}"`).join(`id="${prefix}${id}"`).split(`url(#${id})`).join(`url(#${prefix}${id})`);
  }
  return out;
}

/** Fill in pivots the drawing forgot, from the part's box (needs the SVG in the page). */
export function ensurePivots(root: SVGSVGElement) {
  for (const el of Array.from(root.querySelectorAll<SVGGraphicsElement>("[data-part]"))) {
    if (el.getAttribute("data-pivot")) continue;
    const name = el.getAttribute("data-part") ?? "";
    let b: DOMRect;
    try {
      b = el.getBBox();
    } catch {
      continue;
    }
    const cx = b.x + b.width / 2;
    // Ears turn at their base, limbs and the head where they join the body, the tail where it starts.
    const y = name.startsWith("ear") ? b.y + b.height : name === "head" ? b.y + b.height * 0.92 : b.y;
    el.setAttribute("data-pivot", `${Math.round(cx)} ${Math.round(y)}`);
  }
}

/** The rules, for the model that draws an avatar. */
export const RIG_SPEC = `Draw a cute, chunky cartoon character as ONE standalone SVG, following this format exactly:

- <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">. The character stands with its feet on y = 190, centred on x = 100, fully inside x 15–185 and y 10–190. Big head, small body (chibi proportions: the head about as wide as the body or wider). Transparent background — no background shapes.
- Only these elements: g, path, circle, ellipse, rect, line, polyline, polygon, defs, linearGradient, radialGradient, stop, clipPath. No text, image, use, style, script, foreignObject, filter, mask or external links. Colours as #hex. A soft dark outline (stroke about 2–3) looks best. Keep it under 250 shapes.
- Split the character into groups marked with data-part, drawn in this order (later ones on top):
  1. <g data-part="tail" data-pivot="x y"> (optional) — pivot where it joins the body.
  2. <g data-part="leg-l" data-pivot="x y"> and <g data-part="leg-r" data-pivot="x y"> (optional) — pivot at the hip.
  3. <g data-part="body"> (required) — torso, belly patch, markings.
  4. <g data-part="arm-l" data-pivot="x y">, <g data-part="arm-r" data-pivot="x y"> (optional; or wing-l / wing-r for wings) — pivot at the shoulder.
  5. <g data-part="head" data-pivot="x y" data-hat="x y w"> (required) — pivot at the neck; data-hat = the top centre of the head and its width, where a hat would sit. Everything on the head goes INSIDE this group, in this order:
     - <g data-part="ear-l" data-pivot="x y">, <g data-part="ear-r" data-pivot="x y"> (optional, drawn first so the head overlaps their base) — pivot at the base; horns, comb or mane can be inside the head group without a data-part;
     - the head shape and face markings;
     - <g data-part="eye-l"> and <g data-part="eye-r">, each containing four alternative drawings of that eye: <g data-state="open"> (e.g. a dark oval with a small white highlight), <g data-state="closed"> (a short curved line), <g data-state="happy"> (an upward arc ^), <g data-state="sad"> (a drooping arc). Only one state is shown at a time;
     - <g data-part="mouth"> containing <g data-state="smile">, <g data-state="open"> (a small open mouth), <g data-state="sad">, <g data-state="o"> (a small round "o");
     - <g data-part="blush"> (optional) — two soft pink ovals on the cheeks.
- No transform attribute on the data-part groups themselves (put transforms on shapes inside them). Pivots are in the 0–200 coordinates.
- l / r mean the character's left and right as you see them on the left and right of the picture.
Answer with the SVG only, in one \`\`\`svg block.`;
