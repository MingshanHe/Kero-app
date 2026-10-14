// A small OpenStreetMap map: tiles, drag to pan, wheel / pinch / buttons to zoom, emoji pins.
import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef, type PointerEvent as RPointerEvent } from "react";
import { Crosshair, Minus, Plus } from "lucide-react";
import { tileUrl } from "../lib/api";
import { fitBounds, project, TILE, unproject } from "../lib/places";

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  emoji: string;
  color: string;
  label: string;
  dim?: boolean;
}

export interface MapView {
  lat: number;
  lng: number;
  zoom: number;
}

export interface SlippyMapHandle {
  fit: (points?: { lat: number; lng: number }[]) => void;
  flyTo: (lat: number, lng: number, zoom?: number) => void;
}

interface Props {
  view: MapView;
  onView: (v: MapView) => void;
  pins: MapPin[];
  selected?: string | null;
  /** A temporary marker (search result / clicked point). */
  draft?: { lat: number; lng: number } | null;
  onPin?: (id: string) => void;
  /** Click on the map itself (not after a drag). */
  onMapClick?: (lat: number, lng: number) => void;
  crosshair?: boolean;
  attribution: string;
}

const MIN_Z = 2;
const MAX_Z = 19;

export const SlippyMap = forwardRef<SlippyMapHandle, Props>(function SlippyMap({ view, onView, pins, selected, draft, onPin, onMapClick, crosshair, attribution }, ref) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const wheelAcc = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const z = Math.round(view.zoom);
  const c = project(view.lat, view.lng, z);
  const left = c.x - size.w / 2;
  const top = c.y - size.h / 2;
  const n = 2 ** z;

  const zoomAround = useCallback(
    (dz: number, px?: number, py?: number) => {
      const v = viewRef.current;
      const z0 = Math.round(v.zoom);
      const z1 = Math.max(MIN_Z, Math.min(MAX_Z, z0 + dz));
      if (z1 === z0) return;
      const r = wrap.current?.getBoundingClientRect();
      const w = r?.width ?? size.w;
      const h = r?.height ?? size.h;
      const ax = px ?? w / 2;
      const ay = py ?? h / 2;
      // Keep the point under the cursor in place.
      const c0 = project(v.lat, v.lng, z0);
      const world = { x: c0.x - w / 2 + ax, y: c0.y - h / 2 + ay };
      const ll = unproject(world.x, world.y, z0);
      const p1 = project(ll.lat, ll.lng, z1);
      const centre = unproject(p1.x - ax + w / 2, p1.y - ay + h / 2, z1);
      onView({ lat: centre.lat, lng: centre.lng, zoom: z1 });
    },
    [onView, size.w, size.h],
  );

  useImperativeHandle(
    ref,
    () => ({
      fit: (points) => {
        const f = fitBounds(points ?? pins, size.w, size.h);
        if (f) onView({ lat: f.lat, lng: f.lng, zoom: f.zoom });
      },
      flyTo: (lat, lng, zoom) => onView({ lat, lng, zoom: zoom ?? Math.max(viewRef.current.zoom, 15) }),
    }),
    [pins, size.w, size.h, onView],
  );

  // Native wheel listener (passive: false) so the page doesn't scroll.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheelAcc.current += e.deltaY * (e.ctrlKey ? 3 : 1);
      if (Math.abs(wheelAcc.current) < 60) return;
      const r = el.getBoundingClientRect();
      zoomAround(wheelAcc.current < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
      wheelAcc.current = 0;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAround]);

  const onDown = (e: RPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".map-pin, .map-ctrl")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, moved: false };
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (!d.moved) return;
    const w = 2 ** z * TILE;
    const x = (((d.cx - dx) % w) + w) % w;
    const y = Math.max(0, Math.min(w, d.cy - dy));
    const ll = unproject(x, y, z);
    onView({ lat: ll.lat, lng: ll.lng, zoom: z });
  };
  const onUp = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && onMapClick) {
      const r = wrap.current!.getBoundingClientRect();
      const ll = unproject(left + (e.clientX - r.left), top + (e.clientY - r.top), z);
      onMapClick(ll.lat, ll.lng);
    }
  };

  // Tiles covering the view (wrapping around the date line).
  const tiles: { key: string; src: string; x: number; y: number }[] = [];
  const x0 = Math.floor(left / TILE);
  const x1 = Math.floor((left + size.w) / TILE);
  const y0 = Math.max(0, Math.floor(top / TILE));
  const y1 = Math.min(n - 1, Math.floor((top + size.h) / TILE));
  for (let ty = y0; ty <= y1; ty++)
    for (let tx = x0; tx <= x1; tx++) {
      const wx = ((tx % n) + n) % n;
      tiles.push({ key: `${z}/${tx}/${ty}`, src: tileUrl(z, wx, ty), x: tx * TILE - left, y: ty * TILE - top });
    }

  const at = (lat: number, lng: number) => {
    const p = project(lat, lng, z);
    // Pick the copy of the point nearest the view centre.
    const w = 2 ** z * TILE;
    let x = p.x - left;
    while (x < -w / 2) x += w;
    while (x > w / 2 + size.w) x -= w;
    return { x, y: p.y - top };
  };

  return (
    <div className={`slippy ${crosshair ? "picking" : ""}`} ref={wrap} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
      <div className="slippy-tiles">
        {tiles.map((t) => (
          <img
            key={t.key}
            src={t.src}
            alt=""
            draggable={false}
            style={{ left: t.x, top: t.y }}
            onError={(e) => (e.currentTarget.style.visibility = "hidden")}
            onLoad={(e) => (e.currentTarget.style.visibility = "")}
          />
        ))}
      </div>
      {pins.map((p) => {
        const q = at(p.lat, p.lng);
        if (q.x < -40 || q.y < -40 || q.x > size.w + 40 || q.y > size.h + 40) return null;
        return (
          <button
            key={p.id}
            className={`map-pin ${p.id === selected ? "on" : ""} ${p.dim ? "dim" : ""}`}
            style={{ left: q.x, top: q.y, ["--pin" as string]: p.color }}
            title={p.label}
            onClick={() => onPin?.(p.id)}
          >
            <span>
              <i>{p.emoji || "•"}</i>
            </span>
            {(p.id === selected || view.zoom >= 15) && <em>{p.label}</em>}
          </button>
        );
      })}
      {draft &&
        (() => {
          const q = at(draft.lat, draft.lng);
          return <div className="map-draft" style={{ left: q.x, top: q.y }} />;
        })()}
      <div className="map-ctrl">
        <button onClick={() => zoomAround(1)}>
          <Plus size={15} />
        </button>
        <button onClick={() => zoomAround(-1)}>
          <Minus size={15} />
        </button>
        {pins.length > 0 && (
          <button
            onClick={() => {
              const f = fitBounds(pins, size.w, size.h);
              if (f) onView({ lat: f.lat, lng: f.lng, zoom: f.zoom });
            }}
          >
            <Crosshair size={14} />
          </button>
        )}
      </div>
      <div className="map-attrib">{attribution}</div>
    </div>
  );
});
