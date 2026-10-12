// Files dragged from Finder / Explorer arrive through the desktop window (not as HTML drop
// events), with their paths and the pointer position. Editors register themselves as drop
// targets; a drop goes to the editor under the pointer.
import { api } from "./api";

type DropHandler = (paths: string[], x: number, y: number) => void;

interface Target {
  el: HTMLElement;
  onDrop: DropHandler;
}

const targets = new Set<Target>();
let installed = false;
let hovered: Target | null = null;

function targetAt(x: number, y: number): Target | null {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  for (const t of targets) if (t.el.contains(el)) return t;
  return null;
}

/** True when a file dragged at (x, y) would go into an editor (so other drop handlers skip it). */
export function overDropTarget(x?: number, y?: number): boolean {
  return x !== undefined && y !== undefined && targetAt(x, y) !== null;
}

function setHovered(t: Target | null) {
  if (hovered === t) return;
  hovered?.el.classList.remove("file-over");
  t?.el.classList.add("file-over");
  hovered = t;
}

function install() {
  if (installed) return;
  installed = true;
  void api.onFileDrop((e) => {
    const t = e.x !== undefined && e.y !== undefined ? targetAt(e.x, e.y) : null;
    if (e.type === "over") {
      setHovered(t);
      return;
    }
    setHovered(null);
    if (e.type === "drop" && t && e.paths.length) t.onDrop(e.paths, e.x!, e.y!);
  });
}

export function registerDropTarget(el: HTMLElement, onDrop: DropHandler): () => void {
  install();
  const t: Target = { el, onDrop };
  targets.add(t);
  return () => {
    targets.delete(t);
    if (hovered === t) setHovered(null);
  };
}
