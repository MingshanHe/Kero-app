// What the pet can eat, use, wear and do: the shop, jobs and lessons. Names are in the four
// languages right here (the catalogue is data, not interface text).
import { FURNITURE } from "./room";
import type { Lang } from "../../i18n";

export type Names = Record<Lang, string>;
export const nameOf = (n: Names, lang: Lang) => n[lang] ?? n.en;

export type ItemKind = "food" | "clean" | "medicine" | "toy" | "hat" | "face" | "neck" | "furniture";

export interface Effect {
  hunger?: number;
  clean?: number;
  mood?: number;
  energy?: number;
  health?: number;
  /** Cures this level of illness (1 = cold, 2 = serious). */
  cure?: 1 | 2;
  exp?: number;
}

export interface Item {
  id: string;
  kind: ItemKind;
  name: Names;
  price: number;
  emoji: string;
  /** Used up (food, soap, medicine) — toys and outfits are kept. */
  consumable: boolean;
  effect?: Effect;
  /** Outfits: SVG in a 40-wide box (see PetSprite). */
  svg?: string;
}

const OL = "#4A3B36";

export const ITEMS: Item[] = [
  // food
  { id: "cookie", kind: "food", emoji: "🍪", price: 10, consumable: true, effect: { hunger: 15, mood: 2 }, name: { zh: "小饼干", en: "Cookie", ja: "クッキー", ko: "쿠키" } },
  { id: "milk", kind: "food", emoji: "🥛", price: 15, consumable: true, effect: { hunger: 12, energy: 10 }, name: { zh: "牛奶", en: "Milk", ja: "牛乳", ko: "우유" } },
  { id: "veggie", kind: "food", emoji: "🥦", price: 15, consumable: true, effect: { hunger: 18, health: 4 }, name: { zh: "青菜", en: "Greens", ja: "野菜", ko: "채소" } },
  { id: "onigiri", kind: "food", emoji: "🍙", price: 20, consumable: true, effect: { hunger: 30 }, name: { zh: "饭团", en: "Rice ball", ja: "おにぎり", ko: "주먹밥" } },
  { id: "noodles", kind: "food", emoji: "🍜", price: 35, consumable: true, effect: { hunger: 50, mood: 5 }, name: { zh: "拉面", en: "Ramen", ja: "ラーメン", ko: "라멘" } },
  { id: "bento", kind: "food", emoji: "🍱", price: 45, consumable: true, effect: { hunger: 65, mood: 8, health: 2 }, name: { zh: "便当", en: "Bento", ja: "お弁当", ko: "도시락" } },
  { id: "cake", kind: "food", emoji: "🎂", price: 80, consumable: true, effect: { hunger: 45, mood: 30 }, name: { zh: "蛋糕", en: "Cake", ja: "ケーキ", ko: "케이크" } },
  // clean
  { id: "towel", kind: "clean", emoji: "🧻", price: 10, consumable: true, effect: { clean: 18 }, name: { zh: "湿毛巾", en: "Wet towel", ja: "おしぼり", ko: "물수건" } },
  { id: "soap", kind: "clean", emoji: "🧼", price: 20, consumable: true, effect: { clean: 45, mood: 3 }, name: { zh: "肥皂", en: "Soap", ja: "せっけん", ko: "비누" } },
  { id: "bubblebath", kind: "clean", emoji: "🛁", price: 45, consumable: true, effect: { clean: 85, mood: 12 }, name: { zh: "泡泡浴", en: "Bubble bath", ja: "泡風呂", ko: "거품 목욕" } },
  // medicine
  { id: "coldmed", kind: "medicine", emoji: "💊", price: 40, consumable: true, effect: { cure: 1, health: 20 }, name: { zh: "感冒药", en: "Cold medicine", ja: "かぜ薬", ko: "감기약" } },
  { id: "doctor", kind: "medicine", emoji: "🏥", price: 120, consumable: true, effect: { cure: 2, health: 40 }, name: { zh: "看医生", en: "See a doctor", ja: "お医者さん", ko: "병원 진료" } },
  { id: "vitamin", kind: "medicine", emoji: "🍊", price: 25, consumable: true, effect: { health: 12, energy: 5 }, name: { zh: "维生素", en: "Vitamins", ja: "ビタミン", ko: "비타민" } },
  // toys
  { id: "ball", kind: "toy", emoji: "⚽", price: 60, consumable: false, effect: { mood: 20, energy: -8, hunger: -4, exp: 3 }, name: { zh: "皮球", en: "Ball", ja: "ボール", ko: "공" } },
  { id: "yarn", kind: "toy", emoji: "🧶", price: 50, consumable: false, effect: { mood: 16, energy: -5, exp: 2 }, name: { zh: "毛线球", en: "Yarn ball", ja: "毛糸玉", ko: "털실 공" } },
  { id: "blocks", kind: "toy", emoji: "🧩", price: 90, consumable: false, effect: { mood: 14, energy: -4, exp: 5 }, name: { zh: "拼图", en: "Puzzle", ja: "パズル", ko: "퍼즐" } },
  // outfits
  {
    id: "partyhat",
    kind: "hat",
    emoji: "🎉",
    price: 80,
    consumable: false,
    name: { zh: "生日帽", en: "Party hat", ja: "パーティー帽", ko: "생일 모자" },
    svg: `<path d="M-13 0 L0 -30 L13 0 Z" fill="#7C9CF5" stroke="${OL}" stroke-width="2.2" stroke-linejoin="round"/><path d="M-8 -11 L6 -6 M-4 -20 L4 -17" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/><circle cx="0" cy="-31" r="4" fill="#F7D35C" stroke="${OL}" stroke-width="1.8"/>`,
  },
  {
    id: "gradcap",
    kind: "hat",
    emoji: "🎓",
    price: 300,
    consumable: false,
    name: { zh: "学位帽", en: "Graduation cap", ja: "角帽", ko: "학사모" },
    svg: `<path d="M-13 -9 L-13 0 Q0 5 13 0 L13 -9 Z" fill="#2B2F3A" stroke="${OL}" stroke-width="2"/><path d="M-26 -12 L0 -21 L26 -12 L0 -3 Z" fill="#2B2F3A" stroke="${OL}" stroke-width="2" stroke-linejoin="round"/><path d="M0 -12 L18 -10 L18 2" fill="none" stroke="#F7C948" stroke-width="2"/><circle cx="18" cy="3" r="2.5" fill="#F7C948"/>`,
  },
  {
    id: "crown",
    kind: "hat",
    emoji: "👑",
    price: 500,
    consumable: false,
    name: { zh: "皇冠", en: "Crown", ja: "王冠", ko: "왕관" },
    svg: `<path d="M-17 0 L-19 -18 L-8 -9 L0 -22 L8 -9 L19 -18 L17 0 Z" fill="#F7C948" stroke="${OL}" stroke-width="2.2" stroke-linejoin="round"/><circle cx="0" cy="-6" r="2.6" fill="#E84A4A"/><circle cx="-10" cy="-5" r="2" fill="#5B8DEF"/><circle cx="10" cy="-5" r="2" fill="#5B8DEF"/>`,
  },
  {
    id: "flower",
    kind: "hat",
    emoji: "🌸",
    price: 40,
    consumable: false,
    name: { zh: "小花", en: "Flower", ja: "お花", ko: "꽃" },
    svg: `<g transform="translate(14 -6)"><circle cx="0" cy="-7" r="5.5" fill="#FF9EB5" stroke="${OL}" stroke-width="1.6"/><circle cx="6.6" cy="-2" r="5.5" fill="#FF9EB5" stroke="${OL}" stroke-width="1.6"/><circle cx="4" cy="6" r="5.5" fill="#FF9EB5" stroke="${OL}" stroke-width="1.6"/><circle cx="-4" cy="6" r="5.5" fill="#FF9EB5" stroke="${OL}" stroke-width="1.6"/><circle cx="-6.6" cy="-2" r="5.5" fill="#FF9EB5" stroke="${OL}" stroke-width="1.6"/><circle cx="0" cy="0" r="4" fill="#F7D35C" stroke="${OL}" stroke-width="1.6"/></g>`,
  },
  {
    id: "beanie",
    kind: "hat",
    emoji: "🧢",
    price: 70,
    consumable: false,
    name: { zh: "毛线帽", en: "Beanie", ja: "ニット帽", ko: "비니" },
    svg: `<path d="M-22 2 Q-22 -24 0 -24 Q22 -24 22 2 Z" fill="#5BB89A" stroke="${OL}" stroke-width="2.2"/><rect x="-24" y="-4" width="48" height="9" rx="4" fill="#3F9A7E" stroke="${OL}" stroke-width="2"/><circle cx="0" cy="-26" r="5.5" fill="#FFFFFF" stroke="${OL}" stroke-width="1.8"/>`,
  },
  {
    id: "glasses",
    kind: "face",
    emoji: "👓",
    price: 60,
    consumable: false,
    name: { zh: "圆眼镜", en: "Round glasses", ja: "丸メガネ", ko: "동그란 안경" },
    svg: `<circle cx="-18" cy="0" r="10" fill="#FFFFFF" fill-opacity="0.18" stroke="${OL}" stroke-width="2.4"/><circle cx="18" cy="0" r="10" fill="#FFFFFF" fill-opacity="0.18" stroke="${OL}" stroke-width="2.4"/><path d="M-8 -1 Q0 -5 8 -1" fill="none" stroke="${OL}" stroke-width="2.2"/>`,
  },
  {
    id: "sunglasses",
    kind: "face",
    emoji: "🕶️",
    price: 90,
    consumable: false,
    name: { zh: "墨镜", en: "Sunglasses", ja: "サングラス", ko: "선글라스" },
    svg: `<path d="M-29 -6 L-7 -6 Q-6 8 -18 8 Q-29 8 -29 -6 Z" fill="#2B2F3A" stroke="${OL}" stroke-width="2"/><path d="M29 -6 L7 -6 Q6 8 18 8 Q29 8 29 -6 Z" fill="#2B2F3A" stroke="${OL}" stroke-width="2"/><path d="M-7 -4 L7 -4" stroke="${OL}" stroke-width="2.4"/><path d="M-24 -3 L-17 -3" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>`,
  },
  {
    id: "scarf",
    kind: "neck",
    emoji: "🧣",
    price: 70,
    consumable: false,
    name: { zh: "围巾", en: "Scarf", ja: "マフラー", ko: "목도리" },
    svg: `<path d="M-26 -4 Q0 8 26 -4 L26 4 Q0 16 -26 4 Z" fill="#E84A4A" stroke="${OL}" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 6 L18 24 L8 26 L6 9 Z" fill="#E84A4A" stroke="${OL}" stroke-width="2.2" stroke-linejoin="round"/><path d="M-18 1 L-18 7 M-8 4 L-8 10 M2 5 L2 11" stroke="#FFFFFF" stroke-width="1.6" opacity="0.6"/>`,
  },
  {
    id: "bowtie",
    kind: "neck",
    emoji: "🎀",
    price: 50,
    consumable: false,
    name: { zh: "蝴蝶结", en: "Bow tie", ja: "蝶ネクタイ", ko: "나비넥타이" },
    svg: `<path d="M0 0 L-14 -8 L-14 8 Z" fill="#E86AA0" stroke="${OL}" stroke-width="2" stroke-linejoin="round"/><path d="M0 0 L14 -8 L14 8 Z" fill="#E86AA0" stroke="${OL}" stroke-width="2" stroke-linejoin="round"/><circle cx="0" cy="0" r="4" fill="#C84D84" stroke="${OL}" stroke-width="1.8"/>`,
  },
  // furniture for the pet's room (room.ts draws it)
  ...FURNITURE.map((f): Item => ({ id: f.id, kind: "furniture", name: f.name, price: f.price, emoji: f.emoji, consumable: false })),
];

export const itemById = (id: string) => ITEMS.find((i) => i.id === id);

// ---------------------------------------------------------------- jobs and lessons

export type Attr = "int" | "str" | "charm";

export interface Job {
  id: string;
  name: Names;
  emoji: string;
  /** Coins per hour. */
  rate: number;
  needs?: Partial<Record<Attr, number>>;
}

export const JOBS: Job[] = [
  { id: "flyers", emoji: "📄", rate: 8, name: { zh: "发传单", en: "Hand out flyers", ja: "チラシ配り", ko: "전단지 배포" } },
  { id: "delivery", emoji: "📦", rate: 12, needs: { str: 10 }, name: { zh: "送快递", en: "Deliver parcels", ja: "宅配", ko: "택배 배달" } },
  { id: "library", emoji: "📚", rate: 15, needs: { int: 15 }, name: { zh: "图书馆管理员", en: "Library assistant", ja: "図書館の手伝い", ko: "도서관 도우미" } },
  { id: "cafe", emoji: "☕", rate: 16, needs: { charm: 15 }, name: { zh: "咖啡店店员", en: "Café staff", ja: "カフェ店員", ko: "카페 직원" } },
  { id: "labtech", emoji: "🧪", rate: 22, needs: { int: 35 }, name: { zh: "实验室助理", en: "Lab assistant", ja: "実験助手", ko: "실험 조교" } },
  { id: "coach", emoji: "🏋️", rate: 22, needs: { str: 35 }, name: { zh: "健身教练", en: "Fitness coach", ja: "フィットネストレーナー", ko: "헬스 트레이너" } },
  { id: "tutor", emoji: "✏️", rate: 30, needs: { int: 60, charm: 20 }, name: { zh: "家教", en: "Tutor", ja: "家庭教師", ko: "과외 선생님" } },
  { id: "singer", emoji: "🎤", rate: 32, needs: { charm: 60, str: 20 }, name: { zh: "驻唱歌手", en: "Café singer", ja: "歌手", ko: "가수" } },
  { id: "researcher", emoji: "🔬", rate: 45, needs: { int: 90, str: 30, charm: 30 }, name: { zh: "研究员", en: "Researcher", ja: "研究員", ko: "연구원" } },
];

export interface Lesson {
  id: string;
  name: Names;
  emoji: string;
  hours: number;
  price: number;
  gain: Partial<Record<Attr, number>>;
}

export const LESSONS: Lesson[] = [
  { id: "math", emoji: "➗", hours: 2, price: 30, gain: { int: 3 }, name: { zh: "数学课", en: "Maths", ja: "算数", ko: "수학" } },
  { id: "coding", emoji: "💻", hours: 4, price: 60, gain: { int: 6 }, name: { zh: "编程课", en: "Programming", ja: "プログラミング", ko: "코딩" } },
  { id: "writing", emoji: "📝", hours: 3, price: 50, gain: { int: 4, charm: 1 }, name: { zh: "论文写作课", en: "Academic writing", ja: "論文の書き方", ko: "논문 작성" } },
  { id: "pe", emoji: "🏃", hours: 2, price: 30, gain: { str: 3 }, name: { zh: "体育课", en: "PE", ja: "体育", ko: "체육" } },
  { id: "swim", emoji: "🏊", hours: 4, price: 60, gain: { str: 6 }, name: { zh: "游泳课", en: "Swimming", ja: "水泳", ko: "수영" } },
  { id: "music", emoji: "🎵", hours: 2, price: 30, gain: { charm: 3 }, name: { zh: "音乐课", en: "Music", ja: "音楽", ko: "음악" } },
  { id: "manners", emoji: "🎩", hours: 4, price: 60, gain: { charm: 6 }, name: { zh: "礼仪课", en: "Etiquette", ja: "マナー", ko: "예절" } },
];

export const jobById = (id: string) => JOBS.find((j) => j.id === id);
export const lessonById = (id: string) => LESSONS.find((l) => l.id === id);

/** Boarding: coins per day. */
export const BOARD_PER_DAY = 20;
/** Reviving with medicine instead of the revival task. */
export const REVIVE_PRICE = 500;
