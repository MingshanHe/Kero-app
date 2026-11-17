// The pet's room (小窝): a wall, a floor and the furniture you bought and put out, drawn as pixel
// art on a 128×72 grid. Every piece has its own place, so nothing needs arranging by hand and two
// pieces never overlap; the pet stands in the middle (drawn on top by the page).
import type { Names } from "./catalog";

export interface Furniture {
  id: string;
  emoji: string;
  price: number;
  name: Names;
  /** Drawn in front of the pet's spot (rug, bed…) or behind it. */
  front?: boolean;
}

export const FURNITURE: Furniture[] = [
  { id: "window", emoji: "🪟", price: 120, name: { zh: "窗户", en: "Window", ja: "窓", ko: "창문" } },
  { id: "poster", emoji: "🖼️", price: 60, name: { zh: "海报", en: "Poster", ja: "ポスター", ko: "포스터" } },
  { id: "bookshelf", emoji: "📚", price: 160, name: { zh: "书架", en: "Bookshelf", ja: "本棚", ko: "책장" } },
  { id: "globe", emoji: "🌍", price: 90, name: { zh: "地球仪", en: "Globe", ja: "地球儀", ko: "지구본" } },
  { id: "telescope", emoji: "🔭", price: 180, name: { zh: "望远镜", en: "Telescope", ja: "望遠鏡", ko: "망원경" } },
  { id: "desk", emoji: "🪑", price: 150, name: { zh: "书桌", en: "Desk", ja: "机", ko: "책상" } },
  { id: "lamp", emoji: "💡", price: 70, name: { zh: "台灯", en: "Lamp", ja: "スタンド", ko: "스탠드" } },
  { id: "plant", emoji: "🪴", price: 50, name: { zh: "绿植", en: "Plant", ja: "観葉植物", ko: "화분" } },
  { id: "rug", emoji: "🟪", price: 80, name: { zh: "地毯", en: "Rug", ja: "ラグ", ko: "러그" }, front: true },
  { id: "fishtank", emoji: "🐠", price: 200, name: { zh: "鱼缸", en: "Fish tank", ja: "水槽", ko: "어항" }, front: true },
  { id: "beanbag", emoji: "🛋️", price: 110, name: { zh: "懒人沙发", en: "Beanbag", ja: "ビーズクッション", ko: "빈백" }, front: true },
  { id: "bed", emoji: "🛏️", price: 220, name: { zh: "小床", en: "Little bed", ja: "小さなベッド", ko: "작은 침대" }, front: true },
];

export const isFurniture = (id: string) => FURNITURE.some((f) => f.id === id);

type Px = [x: number, y: number, w: number, h: number, color: string];

const BOOK = ["#D9534F", "#5B8DEF", "#F0C05A", "#6BBF7A", "#B07CD8", "#F08A5D"];

/** The pixels of a piece (some depend on what else is out: the lamp stands on the desk if there is one). */
function art(id: string, has: Set<string>): Px[] {
  switch (id) {
    case "window":
      return [
        [10, 5, 26, 23, "#8B6B4E"],
        [12, 7, 10, 9, "#BFE3F5"],
        [24, 7, 10, 9, "#BFE3F5"],
        [12, 18, 10, 8, "#CDEAF8"],
        [24, 18, 10, 8, "#CDEAF8"],
        [14, 9, 5, 2, "#FFFFFF"],
        [27, 20, 5, 2, "#FFFFFF"],
        [8, 28, 30, 2, "#A07E5E"],
      ];
    case "poster":
      return [
        [86, 6, 18, 22, "#5B6B8C"],
        [87, 7, 16, 20, "#F7E3A8"],
        [96, 9, 4, 4, "#E8743B"],
        [88, 20, 14, 6, "#6BA77A"],
        [91, 17, 6, 9, "#4F8A5E"],
        [88, 25, 14, 1, "#3F7350"],
      ];
    case "bookshelf": {
      const px: Px[] = [
        [2, 16, 17, 34, "#8B5E3C"],
        [3, 17, 15, 32, "#6B4529"],
        [3, 27, 15, 1, "#8B5E3C"],
        [3, 38, 15, 1, "#8B5E3C"],
      ];
      // three rows of books
      const rows: [number, number][] = [
        [18, 27],
        [28, 38],
        [39, 49],
      ];
      rows.forEach(([top, bottom], r) => {
        let x = 4;
        let i = r * 2;
        while (x < 16) {
          const w = 2 + ((i * 7) % 2);
          const h = bottom - top - 1 - ((i * 5) % 3);
          px.push([x, bottom - h, Math.min(w, 17 - x), h, BOOK[i % BOOK.length]]);
          x += w + (i % 3 === 2 ? 1 : 0);
          i++;
        }
      });
      return px;
    }
    case "globe":
      return [
        [24, 36, 6, 1, "#3D86C0"],
        [23, 37, 8, 7, "#4FA3D9"],
        [24, 44, 6, 1, "#3D86C0"],
        [24, 38, 3, 2, "#6BBF7A"],
        [28, 40, 2, 3, "#6BBF7A"],
        [25, 42, 2, 1, "#6BBF7A"],
        [22, 38, 1, 6, "#C9A15A"],
        [26, 45, 2, 3, "#8B6B4E"],
        [23, 48, 8, 2, "#8B6B4E"],
      ];
    case "telescope":
      return [
        [38, 30, 5, 3, "#5D6D8A"],
        [42, 28, 5, 3, "#5D6D8A"],
        [46, 26, 4, 3, "#6E7FA0"],
        [50, 25, 1, 4, "#BFE3F5"],
        [43, 31, 1, 18, "#4A4A4A"],
        [41, 37, 1, 6, "#4A4A4A"],
        [40, 43, 1, 6, "#4A4A4A"],
        [45, 37, 1, 6, "#4A4A4A"],
        [46, 43, 1, 6, "#4A4A4A"],
      ];
    case "desk":
      return [
        [88, 34, 32, 3, "#A0714A"],
        [89, 37, 2, 13, "#7A5233"],
        [117, 37, 2, 13, "#7A5233"],
        [104, 37, 11, 6, "#8B6240"],
        [109, 39, 2, 1, "#E8C27A"],
        [92, 31, 9, 3, "#5B8DEF"],
        [93, 30, 7, 1, "#F0C05A"],
      ];
    case "lamp": {
      const onDesk = has.has("desk");
      const base = onDesk ? 33 : 49;
      return [
        [109, 20, 9, 5, "#F6D27A"],
        [110, 19, 7, 1, "#F6D27A"],
        [108, 25, 11, 1, "#FFF3C4"],
        [113, 25, 2, base - 25, "#555B66"],
        [110, base, 8, 1, "#555B66"],
      ];
    }
    case "plant":
      return [
        [121, 38, 2, 9, "#4F9A5B"],
        [124, 36, 2, 11, "#4F9A5B"],
        [118, 41, 3, 2, "#6BBF7A"],
        [126, 40, 2, 2, "#6BBF7A"],
        [120, 43, 7, 2, "#6BBF7A"],
        [119, 47, 9, 2, "#B85F40"],
        [120, 49, 7, 6, "#C76B4A"],
      ];
    case "rug":
      return [
        [50, 63, 32, 7, "#C9A0DC"],
        [47, 64, 38, 5, "#C9A0DC"],
        [53, 65, 26, 3, "#E2C6EE"],
        [47, 69, 38, 1, "#B387C8"],
      ];
    case "fishtank":
      return [
        [2, 51, 19, 1, "#6A8FA6"],
        [3, 52, 17, 10, "#9FD6EE"],
        [3, 52, 17, 2, "#7FC4E4"],
        [7, 56, 3, 2, "#F08A5D"],
        [10, 57, 1, 1, "#F08A5D"],
        [14, 58, 2, 1, "#F0C05A"],
        [17, 56, 1, 6, "#4F9A5B"],
        [5, 59, 1, 3, "#4F9A5B"],
        [2, 62, 19, 7, "#8B5E3C"],
        [4, 64, 15, 1, "#A07E5E"],
      ];
    case "beanbag":
      return [
        [26, 58, 12, 2, "#E07A8A"],
        [24, 60, 16, 9, "#E07A8A"],
        [23, 63, 18, 5, "#E07A8A"],
        [27, 60, 5, 2, "#F29BA8"],
        [24, 68, 16, 1, "#C25F70"],
      ];
    case "bed":
      return [
        [96, 55, 3, 15, "#8B5E3C"],
        [99, 61, 26, 5, "#F4F1EA"],
        [107, 60, 18, 6, "#7FA7E0"],
        [107, 60, 18, 1, "#9DBDEB"],
        [100, 58, 6, 3, "#FFFFFF"],
        [96, 66, 30, 3, "#8B5E3C"],
        [97, 69, 2, 1, "#6B4529"],
        [123, 69, 2, 1, "#6B4529"],
      ];
    default:
      return [];
  }
}

const BACK: Px[] = [
  [0, 0, 128, 46, "#F4ECDF"],
  [0, 38, 128, 7, "#ECE0CC"],
  [0, 45, 128, 1, "#B8936A"],
  [0, 46, 128, 26, "#D9B88F"],
  [0, 54, 128, 1, "#CFAE84"],
  [0, 63, 128, 1, "#CFAE84"],
];

const rects = (list: Px[]) => list.map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`).join("");

/** The room with what's placed (unknown ids are ignored). `part` draws only the back or the front. */
export function roomSvg(placed: string[], part: "all" | "back" | "front" = "all"): string {
  const has = new Set(placed.filter(isFurniture));
  const pieces = FURNITURE.filter((f) => has.has(f.id) && (part === "all" || (part === "front") === !!f.front));
  const body = (part === "front" ? "" : rects(BACK)) + pieces.map((f) => rects(art(f.id, has))).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 72" shape-rendering="crispEdges" preserveAspectRatio="xMidYMax slice">${body}</svg>`;
}
