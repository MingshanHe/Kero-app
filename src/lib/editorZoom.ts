// Zoom for note editors, like a browser's: ⌘/Ctrl + = / - / 0, Ctrl + wheel, trackpad pinch.
// Each kind of editor keeps its own level (all journal days share one, all notebook pages another…),
// remembered on this computer only — a 4K monitor and a laptop want different sizes.
import { useCallback, useSyncExternalStore } from "react";

export const ZOOM_LEVELS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
export const ZOOM_MIN = ZOOM_LEVELS[0];
export const ZOOM_MAX = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];

export interface ZoomState {
  /** 0.5–2. */
  zoom: number;
  /** No maximum width for the text. */
  wide: boolean;
}

const DEFAULT: ZoomState = { zoom: 1, wide: false };
const PREFIX = "kero.zoom.";
const cache = new Map<string, ZoomState>();
const listeners = new Map<string, Set<() => void>>();

export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

export function parseZoom(raw: string | null): ZoomState {
  if (!raw) return DEFAULT;
  try {
    const v = JSON.parse(raw) as Partial<ZoomState>;
    const z = Number(v.zoom);
    return { zoom: Number.isFinite(z) && z > 0 ? clampZoom(z) : 1, wide: v.wide === true };
  } catch {
    return DEFAULT;
  }
}

export function readZoom(key: string): ZoomState {
  const hit = cache.get(key);
  if (hit) return hit;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PREFIX + key);
  } catch {
    /* storage unavailable: defaults */
  }
  const v = parseZoom(raw);
  cache.set(key, v);
  return v;
}

export function writeZoom(key: string, next: ZoomState) {
  const v = { zoom: clampZoom(next.zoom), wide: next.wide };
  cache.set(key, v);
  try {
    if (v.zoom === 1 && !v.wide) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(v));
  } catch {
    /* ignore */
  }
  listeners.get(key)?.forEach((f) => f());
}

/** The next level up / down from z (z itself may be in between, after a pinch). */
export function stepZoom(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_LEVELS.find((l) => l > z + 0.001) ?? ZOOM_MAX;
  return [...ZOOM_LEVELS].reverse().find((l) => l < z - 0.001) ?? ZOOM_MIN;
}

export const zoomLabel = (z: number) => `${Math.round(z * 100)}%`;

/** Zoom of one kind of editor ("journal", "notebook"…); undefined key = no zoom (always 100%). */
export function useEditorZoom(key: string | undefined) {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      return () => set!.delete(cb);
    },
    [key],
  );
  const state = useSyncExternalStore(subscribe, () => (key ? readZoom(key) : DEFAULT));
  const set = useCallback((p: Partial<ZoomState>) => key && writeZoom(key, { ...readZoom(key), ...p }), [key]);
  return { ...state, set };
}
