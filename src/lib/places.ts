// Places on the map: places/<id>.md (name, coordinates, tags, status, rating, visits; notes in the body).
import type { RecordFile } from "./types";

export const PLACES_DIR = "places";
export const PLACE_ASSETS = "places/assets";
export const placeLink = (id: string) => `kero://place/${id}`;

export type PlaceStatus = "want" | "been";

export interface Place {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  tags: string[];
  status: PlaceStatus;
  /** 0 = not rated, 1–5 stars. */
  rating: number;
  price: string;
  /** Dates visited (YYYY-MM-DD). */
  visits: string[];
  url: string;
  createdAt: string;
  updatedAt: string;
  body: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() && isFinite(Number(v)) ? Number(v) : d);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function toPlace(r: RecordFile): Place {
  const m = r.meta;
  return {
    id: r.id,
    name: str(m.name),
    address: str(m.address),
    lat: num(m.lat),
    lng: num(m.lng),
    tags: strs(m.tags),
    status: m.status === "been" ? "been" : "want",
    rating: Math.max(0, Math.min(5, Math.round(num(m.rating)))),
    price: str(m.price),
    visits: strs(m.visits).sort(),
    url: str(m.url),
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromPlace(p: Place): RecordFile {
  const { id, body, ...meta } = p;
  return { id, body, meta: { ...meta, updatedAt: new Date().toISOString() } };
}

/** Suggested tags (the user can type any). */
export const DEFAULT_TAGS: Record<string, string[]> = {
  zh: ["🍜 美食", "☕ 咖啡", "🍰 甜品", "🍺 酒吧", "📚 书店", "🎓 会场", "🏨 住宿", "🌳 景点", "🛒 购物", "🔬 研究机构"],
  en: ["🍜 Food", "☕ Coffee", "🍰 Dessert", "🍺 Bar", "📚 Bookshop", "🎓 Venue", "🏨 Hotel", "🌳 Sights", "🛒 Shopping", "🔬 Institute"],
  ja: ["🍜 グルメ", "☕ カフェ", "🍰 スイーツ", "🍺 バー", "📚 書店", "🎓 会場", "🏨 宿泊", "🌳 観光", "🛒 買い物", "🔬 研究機関"],
  ko: ["🍜 맛집", "☕ 카페", "🍰 디저트", "🍺 바", "📚 서점", "🎓 행사장", "🏨 숙소", "🌳 명소", "🛒 쇼핑", "🔬 연구기관"],
};

const LEAD_EMOJI = /^\s*(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*)/u;

/** The emoji a tag starts with ("🍜 美食" → "🍜"), or "". */
export function tagEmoji(tag: string): string {
  return LEAD_EMOJI.exec(tag)?.[1] ?? "";
}

/** The pin for a place: the first tag's emoji, or a dot. */
export const placeEmoji = (p: Place) => p.tags.map(tagEmoji).find(Boolean) ?? "";

const COLORS = ["#e5484d", "#f59e0b", "#22a06b", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];
export function tagColor(tag: string): string {
  let h = 0;
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

/** Coordinates (and a name, when present) from a Google Maps / OpenStreetMap / Apple Maps link. */
export function parseMapLink(url: string): { lat: number; lng: number; name: string } | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const s = decodeURIComponent(u.href);
  const ok = (lat: number, lng: number) => isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  let name = "";
  const place = /\/place\/([^/@]+)/.exec(u.pathname);
  if (place) name = decodeURIComponent(place[1]).replace(/\+/g, " ");
  // Exact place pin first (!3d…!4d…), then the map centre (@lat,lng,zoom).
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(s);
  if (pin && ok(+pin[1], +pin[2])) return { lat: +pin[1], lng: +pin[2], name };
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(s);
  if (at && ok(+at[1], +at[2])) return { lat: +at[1], lng: +at[2], name };
  for (const key of ["q", "query", "ll", "destination", "center"]) {
    const v = u.searchParams.get(key);
    const m = v && /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(v);
    if (m && ok(+m[1], +m[2])) return { lat: +m[1], lng: +m[2], name };
    if (v && !name && key === "q") name = v;
  }
  // openstreetmap.org/#map=zoom/lat/lng, ?mlat=&mlon=
  const osm = /map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(u.hash);
  if (osm && ok(+osm[1], +osm[2])) return { lat: +osm[1], lng: +osm[2], name };
  const mlat = Number(u.searchParams.get("mlat"));
  const mlon = Number(u.searchParams.get("mlon"));
  if (u.searchParams.has("mlat") && ok(mlat, mlon)) return { lat: mlat, lng: mlon, name };
  return null;
}

export const googleMapsUrl = (p: Pick<Place, "lat" | "lng" | "name">) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
export const directionsUrl = (p: Pick<Place, "lat" | "lng">) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
export const osmUrl = (p: Pick<Place, "lat" | "lng">) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`;

// ---------------------------------------------------------------- Web Mercator

export const TILE = 256;
export const worldSize = (z: number) => TILE * 2 ** z;
export function project(lat: number, lng: number, z: number): { x: number; y: number } {
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  const w = worldSize(z);
  return { x: ((lng + 180) / 360) * w, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * w };
}
export function unproject(x: number, y: number, z: number): { lat: number; lng: number } {
  const w = worldSize(z);
  const lng = (x / w) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / w;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

/** Centre and zoom that show all points in a box of the given size. */
export function fitBounds(points: { lat: number; lng: number }[], width: number, height: number): { lat: number; lng: number; zoom: number } | null {
  if (!points.length) return null;
  if (points.length === 1) return { lat: points[0].lat, lng: points[0].lng, zoom: 15 };
  for (let z = 18; z >= 2; z--) {
    const ps = points.map((p) => project(p.lat, p.lng, z));
    const xs = ps.map((p) => p.x);
    const ys = ps.map((p) => p.y);
    if (Math.max(...xs) - Math.min(...xs) < width - 80 && Math.max(...ys) - Math.min(...ys) < height - 80) {
      const c = unproject((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, z);
      return { ...c, zoom: z };
    }
  }
  return { lat: points[0].lat, lng: points[0].lng, zoom: 2 };
}
