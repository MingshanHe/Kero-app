// Shared drawing for the graph canvases (paper, knowledge, local and citation graphs): a dot grid
// that moves with the view, gently curved links with arrow heads that follow the curve, a soft
// shine on nodes, labels with a halo, and a placer that keeps labels from piling up.
// Everything is drawn in world coordinates (the context is already translated and scaled by k).

export interface View {
  x: number;
  y: number;
  k: number;
}
type Ctx = CanvasRenderingContext2D;
type Pt = { x: number; y: number };

/** Dots every 32 world units (doubled or halved so they stay 14–28 px apart on screen). */
export function dotGrid(ctx: Ctx, v: View, w: number, h: number, color: string) {
  let step = 32;
  while (step * v.k < 14) step *= 2;
  while (step * v.k >= 28) step /= 2;
  const x0 = (-w / 2 - v.x) / v.k;
  const x1 = (w / 2 - v.x) / v.k;
  const y0 = (-h / 2 - v.y) / v.k;
  const y1 = (h / 2 - v.y) / v.k;
  const r = 0.85 / v.k;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = color;
  for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
    for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  ctx.restore();
}

/** Control point of a link's curve: a little to the side of the middle. */
export function bendOf(a: Pt, b: Pt, bend = 0.1): Pt {
  return { x: (a.x + b.x) / 2 - (b.y - a.y) * bend, y: (a.y + b.y) / 2 + (b.x - a.x) * bend };
}

export function curve(ctx: Ctx, a: Pt, b: Pt, c: Pt) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
  ctx.stroke();
}

/** An arrow head at `b`, along the curve's direction there, stopping `gap` before the point. */
export function arrowHead(ctx: Ctx, b: Pt, c: Pt, gap: number, size: number) {
  const dx = b.x - c.x;
  const dy = b.y - c.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const tx = b.x - ux * gap;
  const ty = b.y - uy * gap;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - ux * size - uy * size * 0.5, ty - uy * size + ux * size * 0.5);
  ctx.lineTo(tx - ux * size + uy * size * 0.5, ty - uy * size - ux * size * 0.5);
  ctx.closePath();
  ctx.fill();
}

/** A soft highlight over a filled node (light from the top left, a little shade at the rim). */
export function shine(ctx: Ctx, x: number, y: number, r: number) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, "rgba(255,255,255,0.5)");
  g.addColorStop(0.5, "rgba(255,255,255,0.08)");
  g.addColorStop(1, "rgba(0,0,0,0.14)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Text with a halo in the background colour, so it stays readable over links. */
export function haloText(ctx: Ctx, text: string, x: number, y: number, halo: string, k: number) {
  ctx.lineJoin = "round";
  ctx.lineWidth = 3.5 / k;
  ctx.strokeStyle = halo;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/** Keeps labels from overlapping: a label is drawn only where there is room (important ones always). */
export class LabelPlacer {
  private boxes: number[] = [];
  /** Is the box free? Adds it when it is (or when forced). */
  take(x0: number, y0: number, x1: number, y1: number, force = false): boolean {
    const b = this.boxes;
    if (!force)
      for (let i = 0; i < b.length; i += 4) {
        if (x0 < b[i + 2] && x1 > b[i] && y0 < b[i + 3] && y1 > b[i + 1]) return false;
      }
    b.push(x0, y0, x1, y1);
    return true;
  }
}

/** Is a CSS colour dark (for picking the shine and halo strength)? Only #rgb / #rrggbb. */
export function isDark(color: string): boolean {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return false;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** Ease a view towards a target (zoom is eased in log space). Returns a cancel function. */
export function animateView(from: View, to: View, onStep: (v: View) => void, ms = 380): () => void {
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    onStep(to);
    return () => {};
  }
  const t0 = performance.now();
  let raf = 0;
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - p, 3);
    onStep({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k * Math.pow(to.k / from.k, e) });
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
