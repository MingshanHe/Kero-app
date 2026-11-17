// A photo of two pets together (合影): your room (or a plain wall), the two pets side by side, a
// caption. Made as one SVG, then turned into a PNG in the web view.
import { roomSvg } from "../pet/room";

/** A pet's SVG with one face (the live sprite keeps every eye and mouth shape and picks with CSS). */
export function freezePet(svg: string, eyes = "happy", mouth = "smile"): string {
  if (!svg || typeof DOMParser === "undefined") return svg;
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName !== "svg") return "";
  for (const part of Array.from(root.querySelectorAll("[data-part]"))) {
    const states = Array.from(part.children).filter((c) => c.hasAttribute("data-state"));
    if (!states.length) continue;
    const name = part.getAttribute("data-part") ?? "";
    const want = name.includes("eye") ? [eyes, "open"] : name.includes("mouth") ? [mouth, "smile"] : [];
    const have = states.map((s) => s.getAttribute("data-state"));
    const keep = want.find((w) => have.includes(w)) ?? have[0];
    for (const s of states) if (s.getAttribute("data-state") !== keep) s.remove();
  }
  return new XMLSerializer().serializeToString(root);
}

/** Put an SVG at a place and size inside another one. */
function place(svg: string, x: number, y: number, size: number): string {
  return svg.replace(/^<svg\b/, `<svg x="${x}" y="${y}" width="${size}" height="${size}"`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const PHOTO_W = 800;
export const PHOTO_H = 500;

export function photoSvg(a: { svg: string; name: string }, b: { svg: string; name: string }, room: string[], caption: string): string {
  const scene = roomSvg(room).replace(/^<svg\b/, `<svg x="0" y="0" width="${PHOTO_W}" height="440"`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PHOTO_W}" height="${PHOTO_H}" viewBox="0 0 ${PHOTO_W} ${PHOTO_H}">`,
    `<rect width="${PHOTO_W}" height="${PHOTO_H}" fill="#ffffff"/>`,
    scene,
    place(freezePet(a.svg), 150, 160, 280),
    place(freezePet(b.svg), 370, 160, 280),
    `<text x="400" y="120" text-anchor="middle" font-size="44" fill="#E0607E">♥</text>`,
    `<rect x="0" y="440" width="${PHOTO_W}" height="60" fill="#ffffff"/>`,
    `<text x="24" y="478" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="22" fill="#1f2328">${esc(`${a.name} & ${b.name}`)}</text>`,
    `<text x="${PHOTO_W - 24}" y="478" text-anchor="end" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="16" fill="#6b7076">${esc(caption)}</text>`,
    `</svg>`,
  ].join("");
}

/** The photo as PNG (base64, without the data: prefix), at twice the size for sharp pixels. */
export async function photoPng(svg: string): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_W * 2;
  canvas.height = PHOTO_H * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png").split(",")[1] ?? "";
}
