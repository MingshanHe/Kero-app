// The pet's life, QQ-pet style: hunger, cleanliness, mood, energy and health change with real
// time (also while Kero is closed), it gets ill when neglected and can die. It starts as a
// digital egg with a random pattern that keeps you company for a few days (pats and research make
// it hatch sooner) and hatches into a random species — a blind box — then grows up. It earns coins
// from your research (and from jobs), learns in lessons, and can be boarded while you travel.
// Everything here is a pure function of the saved state and the time, so two windows (or two
// computers) arrive at the same pet.
import { BOARD_PER_DAY, ITEMS, itemById, jobById, lessonById, REVIVE_PRICE, type Attr, type Effect } from "./catalog";
import { EGG_PATTERNS, isPattern, isSpecies, SPECIES, type EggPattern, type SpeciesId } from "./pixel";

export interface Stats {
  /** Full (100) … starving (0). */
  hunger: number;
  clean: number;
  mood: number;
  energy: number;
  health: number;
}

export type Stage = "egg" | "baby" | "teen" | "adult";

export interface Away {
  kind: "work" | "school" | "board" | "visit";
  /** Job or lesson id ("" for boarding; the friend's GitHub name for a visit). */
  id: string;
  start: string;
  until: string;
}

export interface PetState {
  v: 1;
  born: string;
  /** null = still an egg. */
  hatched: string | null;
  /** The egg's pattern (the baby keeps its shell). */
  pattern: EggPattern;
  /** Decides what hatches (fixed at birth so every window agrees). */
  seed: number;
  /** null until it hatches. */
  species: SpeciesId | null;
  /** Hours the egg was brought forward by pats and research. */
  boost: number;
  /** When `stats` were true. */
  at: string;
  stats: Stats;
  /** Lights off (sent to bed). Night-time sleep doesn't need it. */
  asleep: boolean;
  /** 0 healthy, 1 a cold (medicine), 2 seriously ill (doctor). */
  sick: 0 | 1 | 2;
  /** Time of death; null = alive. */
  dead: string | null;
  exp: number;
  coins: number;
  attrs: Record<Attr, number>;
  affinity: number;
  /** Item id → how many (toys and outfits: 1). */
  items: Record<string, number>;
  outfit: { hat?: string; face?: string; neck?: string };
  /** Furniture put out in the pet's room (owned items of kind "furniture"). */
  room?: string[];
  away: Away | null;
  /** Research rewards already given: key → when. */
  awards: Record<string, string>;
  /** Coins earned from research today (capped), egg hours from pats today (capped). */
  day: { date: string; coins: number; pats?: number };
  /** Pats on the egg (hatches it sooner) and the last pat. */
  pats: number;
  lastPat: string;
  /** Last time a toy gave experience (at most every half hour). */
  lastToy?: string;
  updatedAt: string;
}

export interface PetProfile {
  v: 1;
  name: string;
  /** "pixel" (the built-in pixel pet) or "custom:<id>". */
  avatar: string;
  /** Free text: how it talks and behaves (for the chat). */
  personality: string;
  created: string;
  /** Night-time sleep, hours (local time). */
  sleepFrom: number;
  sleepTo: number;
}

export type PetEvent =
  | { type: "hatched"; species: SpeciesId }
  | { type: "sick"; level: 1 | 2 }
  | { type: "died" }
  | { type: "back"; kind: Away["kind"]; id: string; coins?: number; gain?: Partial<Record<Attr, number>> }
  | { type: "levelUp"; level: number }
  | { type: "stage"; stage: Stage };

const H = 3600_000;
const STEP = 10 * 60_000;
/** A pet left alone longer than this is simply dead (and we don't simulate further). */
const MAX_SIM = 45 * 24 * H;

/** An egg left alone hatches after three days… */
const RELEASE_HATCH_MS = 72 * H;
/** …or after half an hour in beta builds, so testers see it hatch (set with `setTestHatch`). */
export let HATCH_MS = RELEASE_HATCH_MS;
export const isTestHatch = () => HATCH_MS !== RELEASE_HATCH_MS;
/** Beta builds ("1.0.0-beta.1"): eggs hatch in 30 minutes. Call before using the pet. */
export function setTestHatch(version: string) {
  HATCH_MS = /-/.test(version) ? 30 * 60_000 : RELEASE_HATCH_MS;
}
/** …and pats and research can bring that forward by up to two days. */
export const MAX_BOOST = 48;
/** Egg hours a pat gives, and the most pats can give in a day. */
export const PAT_BOOST = 0.1;
export const PAT_BOOST_DAY = 2;
export const DAILY_COIN_CAP = 200;

const pick = <T>(list: T[], n: number) => list[Math.abs(Math.floor(n)) % list.length];
const hashOf = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** What a seed hatches into. */
export const speciesFor = (seed: number): SpeciesId => pick(SPECIES, Math.floor(seed / 7));

/** How far the egg is (0…1) at `now`. Boosts are hours of the three-day egg, scaled with it. */
export function eggProgress(s: PetState, now = new Date()): number {
  if (s.hatched) return 1;
  const ms = now.getTime() - new Date(s.born).getTime() + Math.min(MAX_BOOST, s.boost) * H * (HATCH_MS / RELEASE_HATCH_MS);
  return Math.max(0, Math.min(1, ms / HATCH_MS));
}

export const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v * 100) / 100));

export function newPet(now = new Date(), rand: () => number = Math.random): PetState {
  const t = now.toISOString();
  return {
    v: 1,
    born: t,
    hatched: null,
    pattern: pick(EGG_PATTERNS, rand() * 1e6),
    seed: Math.floor(rand() * 1e9),
    species: null,
    boost: 0,
    at: t,
    stats: { hunger: 80, clean: 90, mood: 80, energy: 90, health: 100 },
    asleep: false,
    sick: 0,
    dead: null,
    exp: 0,
    coins: 150,
    attrs: { int: 5, str: 5, charm: 5 },
    affinity: 0,
    items: { cookie: 3, onigiri: 2, soap: 2 },
    outfit: {},
    away: null,
    awards: {},
    day: { date: localDate(now), coins: 0 },
    pats: 0,
    lastPat: "",
    updatedAt: t,
  };
}

export function newProfile(avatar: string, name: string, now = new Date()): PetProfile {
  return { v: 1, name, avatar, personality: "", created: now.toISOString(), sleepFrom: 0, sleepTo: 7 };
}

/** Fill in what an older or partial file lacks. */
export function normalizeState(raw: unknown): PetState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<PetState>;
  if (typeof r.born !== "string") return null;
  const h = hashOf(r.born);
  const base = newPet(new Date(r.born), () => (h % 1e6) / 1e6);
  const seed = Number.isFinite(r.seed) ? Number(r.seed) : h;
  const s: PetState = {
    ...base,
    ...r,
    pattern: isPattern(r.pattern) ? r.pattern : base.pattern,
    seed,
    species: isSpecies(r.species) ? r.species : r.hatched ? speciesFor(seed) : null,
    boost: Number.isFinite(r.boost) ? Number(r.boost) : 0,
    stats: { ...base.stats, ...(r.stats ?? {}) },
    attrs: { ...base.attrs, ...(r.attrs ?? {}) },
    items: { ...(r.items ?? {}) },
    outfit: { ...(r.outfit ?? {}) },
    room: Array.isArray(r.room) ? r.room.filter((x): x is string => typeof x === "string") : [],
    awards: { ...(r.awards ?? {}) },
    day: r.day ?? base.day,
    v: 1,
  };
  return s;
}

export function normalizeProfile(raw: unknown): PetProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<PetProfile>;
  if (typeof r.avatar !== "string") return null;
  return {
    v: 1,
    name: typeof r.name === "string" ? r.name : "",
    avatar: r.avatar.startsWith("custom:") ? r.avatar : "pixel",
    personality: typeof r.personality === "string" ? r.personality : "",
    created: typeof r.created === "string" ? r.created : new Date().toISOString(),
    sleepFrom: Number.isFinite(r.sleepFrom) ? Number(r.sleepFrom) : 0,
    sleepTo: Number.isFinite(r.sleepTo) ? Number(r.sleepTo) : 7,
  };
}

export function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- growth

/** Experience needed for a level: 0, 40, 120, 240… */
export const expFor = (level: number) => 20 * level * (level - 1);
export const levelOf = (exp: number) => Math.max(1, Math.floor((1 + Math.sqrt(1 + Math.max(0, exp) / 5)) / 2));

/** Levels where it grows: 幼年期 (in its shell) → 成长期 → 成熟期. */
export const TEEN_LEVEL = 4;
export const ADULT_LEVEL = 20;

export function stageOf(s: PetState): Stage {
  if (!s.hatched) return "egg";
  const l = levelOf(s.exp);
  return l < TEEN_LEVEL ? "baby" : l < ADULT_LEVEL ? "teen" : "adult";
}

/** Asleep at this moment: night-time (local) or sent to bed. */
export function isNight(t: Date, p: Pick<PetProfile, "sleepFrom" | "sleepTo">): boolean {
  const h = t.getHours() + t.getMinutes() / 60;
  const { sleepFrom: a, sleepTo: b } = p;
  if (a === b) return false;
  return a < b ? h >= a && h < b : h >= a || h < b;
}

// ---------------------------------------------------------------- time passes

/** The pet at `now`, and what happened on the way there. */
export function advance(state: PetState, now: Date, profile: Pick<PetProfile, "sleepFrom" | "sleepTo">): { state: PetState; events: PetEvent[] } {
  const s: PetState = { ...state, stats: { ...state.stats }, attrs: { ...state.attrs } };
  const events: PetEvent[] = [];
  let t = new Date(s.at).getTime();
  const end = now.getTime();
  if (!Number.isFinite(t) || end <= t) return { state: s, events };
  if (end - t > MAX_SIM) t = end - MAX_SIM;
  const level0 = levelOf(s.exp);
  const stage0 = stageOf(s);
  while (t < end && !s.dead) {
    const dt = Math.min(STEP, end - t);
    const h = dt / H;
    t += dt;
    const at = new Date(t);
    // An egg only waits to hatch (and comes back from the hotel).
    if (!s.hatched) {
      if (s.away && t >= new Date(s.away.until).getTime()) {
        events.push({ type: "back", kind: s.away.kind, id: s.away.id });
        s.away = null;
      }
      if (eggProgress(s, at) >= 1) {
        s.hatched = at.toISOString();
        s.species = speciesFor(s.seed);
        s.stats = { hunger: 100, clean: 100, mood: 90, energy: 100, health: 100 };
        events.push({ type: "hatched", species: s.species });
      }
      continue;
    }
    // Away: boarding freezes everything; work and lessons end with their reward.
    if (s.away) {
      const until = new Date(s.away.until).getTime();
      if (s.away.kind === "board") {
        if (t < until) continue;
        events.push({ type: "back", kind: "board", id: "" });
        s.away = null;
      } else if (t >= until) {
        const hours = (until - new Date(s.away.start).getTime()) / H;
        if (s.away.kind === "work") {
          const job = jobById(s.away.id);
          const coins = Math.round((job?.rate ?? 8) * hours);
          s.coins += coins;
          s.exp += Math.round(3 * hours);
          events.push({ type: "back", kind: "work", id: s.away.id, coins });
        } else if (s.away.kind === "visit") {
          // Back from a friend's place: happy, a little wiser in the ways of the world, and a souvenir.
          s.stats.mood = clamp(s.stats.mood + 12);
          s.attrs.charm = (s.attrs.charm ?? 0) + 0.3;
          s.exp += 3;
          s.coins += VISIT_SOUVENIR;
          s.awards = { ...s.awards, [`visit:${s.away.start}`]: at.toISOString() };
          events.push({ type: "back", kind: "visit", id: s.away.id, coins: VISIT_SOUVENIR });
        } else {
          const lesson = lessonById(s.away.id);
          const gain = lesson?.gain ?? {};
          for (const [k, v] of Object.entries(gain)) s.attrs[k as Attr] = (s.attrs[k as Attr] ?? 0) + (v ?? 0);
          s.exp += Math.round(5 * hours);
          events.push({ type: "back", kind: "school", id: s.away.id, gain });
        }
        s.away = null;
      }
    }
    const away = !!s.away;
    const night = isNight(at, profile);
    if (s.asleep && !night && s.stats.energy >= 100) s.asleep = false;
    const sleeping = !away && (night || s.asleep);
    const st = s.stats;
    st.hunger -= (sleeping ? 2.5 : away ? 6.5 : 5) * h;
    st.clean -= (sleeping ? 1.5 : away ? 4 : 3) * h;
    st.energy += (sleeping ? 12 : away ? -6 : -4) * h;
    if (!sleeping && !away) st.mood -= (st.hunger < 30 || st.clean < 30 ? 4 : 2) * h;
    let dh = 0;
    if (st.hunger < 20) dh -= 2;
    if (st.clean < 20) dh -= 1.5;
    if (s.sick) dh -= 0.5 * s.sick;
    if (!dh && st.hunger >= 60 && st.clean >= 60 && st.mood >= 50) dh = 1;
    st.health += dh * h;
    for (const k of Object.keys(st) as (keyof Stats)[]) st[k] = clamp(st[k]);
    if (st.health < 60 && s.sick === 0) {
      s.sick = 1;
      events.push({ type: "sick", level: 1 });
    }
    if (st.health < 30 && s.sick < 2) {
      s.sick = 2;
      events.push({ type: "sick", level: 2 });
    }
    // A newborn can fall ill but not die in its first three days (you may not have seen it hatch).
    if (s.hatched && t - new Date(s.hatched).getTime() < 72 * H) st.health = Math.max(st.health, 25);
    if (st.health <= 0) {
      s.dead = at.toISOString();
      events.push({ type: "died" });
      break;
    }
    s.exp += h;
  }
  s.exp = Math.round(s.exp * 100) / 100;
  s.at = new Date(end).toISOString();
  const level1 = levelOf(s.exp);
  if (level1 > level0) events.push({ type: "levelUp", level: level1 });
  const stage1 = stageOf(s);
  if (stage1 !== stage0 && stage0 !== "egg") events.push({ type: "stage", stage: stage1 });
  return { state: s, events };
}

/**
 * What changed between two moments of the same pet — what a window announces. Comparing states
 * (not the events of one `advance`) means a hatching or a level-up is announced even when another
 * window (or computer) noticed and saved it first.
 */
export function changes(prev: PetState, cur: PetState): PetEvent[] {
  if (prev.born !== cur.born) return [];
  const out: PetEvent[] = [];
  if (!prev.hatched && cur.hatched) out.push({ type: "hatched", species: cur.species ?? speciesFor(cur.seed) });
  if (cur.sick > prev.sick && !cur.dead) out.push({ type: "sick", level: cur.sick as 1 | 2 });
  if (!prev.dead && cur.dead) out.push({ type: "died" });
  if (prev.away && !cur.away && !cur.dead) out.push({ type: "back", kind: prev.away.kind, id: prev.away.id, coins: prev.away.kind === "work" ? Math.max(0, Math.round(cur.coins - prev.coins)) : undefined });
  const l0 = levelOf(prev.exp);
  const l1 = levelOf(cur.exp);
  if (cur.hatched && prev.hatched && l1 > l0) out.push({ type: "levelUp", level: l1 });
  const s0 = stageOf(prev);
  const s1 = stageOf(cur);
  if (s0 !== "egg" && s1 !== s0) out.push({ type: "stage", stage: s1 });
  return out;
}

// ---------------------------------------------------------------- what it needs

export type Need = "hungry" | "dirty" | "sad" | "tired" | "sick";

export function needsOf(s: PetState): Need[] {
  if (!s.hatched || s.dead) return [];
  const out: Need[] = [];
  if (s.sick) out.push("sick");
  if (s.stats.hunger < 25) out.push("hungry");
  if (s.stats.clean < 25) out.push("dirty");
  if (s.stats.mood < 25) out.push("sad");
  if (s.stats.energy < 15) out.push("tired");
  return out;
}

// ---------------------------------------------------------------- actions

export type ActionResult = { ok: true; state: PetState; act?: "eat" | "bath" | "play" | "medicine" | "happy" | "sleep" } | { ok: false; error: ActionError };
export type ActionError = "dead" | "egg" | "away" | "noItem" | "coins" | "notSick" | "tooWeak" | "needs" | "alive" | "notYet" | "full" | "unknown";

function busy(s: PetState): ActionError | null {
  if (s.dead) return "dead";
  if (!s.hatched) return "egg";
  if (s.away) return "away";
  return null;
}

function touch(s: PetState, now: Date): PetState {
  return { ...s, stats: { ...s.stats }, attrs: { ...s.attrs }, items: { ...s.items }, outfit: { ...s.outfit }, updatedAt: now.toISOString() };
}

function apply(s: PetState, e: Effect) {
  const st = s.stats;
  if (e.hunger) st.hunger = clamp(st.hunger + e.hunger);
  if (e.clean) st.clean = clamp(st.clean + e.clean);
  if (e.mood) st.mood = clamp(st.mood + e.mood);
  if (e.energy) st.energy = clamp(st.energy + e.energy);
  if (e.health) st.health = clamp(st.health + e.health);
  if (e.exp) s.exp += e.exp;
}

/** Feed, wash, give medicine or play with an item the pet owns. */
export function applyItem(state: PetState, id: string, now = new Date()): ActionResult {
  const err = busy(state);
  if (err) return { ok: false, error: err };
  const item = itemById(id);
  if (!item || !item.effect) return { ok: false, error: "unknown" };
  if ((state.items[id] ?? 0) <= 0) return { ok: false, error: "noItem" };
  if (item.kind === "medicine" && item.effect.cure && !state.sick) return { ok: false, error: "notSick" };
  if (item.kind === "medicine" && item.effect.cure && item.effect.cure < state.sick) return { ok: false, error: "tooWeak" };
  if (item.kind === "toy" && state.stats.energy < 10) return { ok: false, error: "needs" };
  const s = touch(state, now);
  s.asleep = false;
  const toyExp = item.kind === "toy" && (!state.lastToy || now.getTime() - new Date(state.lastToy).getTime() >= 30 * 60_000);
  apply(s, item.kind === "toy" && !toyExp ? { ...item.effect, exp: 0 } : item.effect);
  if (item.kind === "toy" && toyExp) s.lastToy = now.toISOString();
  if (item.effect.cure) s.sick = 0;
  if (!item.effect.exp && item.kind !== "toy") s.exp += 1;
  s.affinity += 1;
  if (item.consumable) s.items[id] = (s.items[id] ?? 1) - 1;
  if (s.items[id] <= 0) delete s.items[id];
  return { ok: true, state: s, act: item.kind === "food" ? "eat" : item.kind === "clean" ? "bath" : item.kind === "toy" ? "play" : "medicine" };
}

export function buy(state: PetState, id: string, n = 1, now = new Date()): ActionResult {
  const item = itemById(id);
  if (!item) return { ok: false, error: "unknown" };
  if (state.dead && id !== "revive") return { ok: false, error: "dead" };
  const count = item.consumable ? Math.max(1, Math.floor(n)) : 1;
  if (!item.consumable && state.items[id]) return { ok: true, state };
  const cost = item.price * count;
  if (state.coins < cost) return { ok: false, error: "coins" };
  const s = touch(state, now);
  s.coins -= cost;
  s.items[id] = (s.items[id] ?? 0) + count;
  // New furniture goes straight into the room.
  if (item.kind === "furniture" && !(s.room ?? []).includes(id)) s.room = [...(s.room ?? []), id];
  return { ok: true, state: s };
}

/** Put a piece of furniture out in the room, or away. */
export function arrange(state: PetState, id: string, on: boolean, now = new Date()): ActionResult {
  const item = itemById(id);
  if (!item || item.kind !== "furniture") return { ok: false, error: "unknown" };
  if (on && !state.items[id]) return { ok: false, error: "noItem" };
  const s = touch(state, now);
  const room = (s.room ?? []).filter((x) => x !== id);
  s.room = on ? [...room, id] : room;
  return { ok: true, state: s };
}

/** A pat on the head (or on the egg: a little warmth, a few minutes sooner). At most one every 15 s counts. */
export function pat(state: PetState, now = new Date()): ActionResult {
  if (state.dead) return { ok: false, error: "dead" };
  if (state.away) return { ok: false, error: "away" };
  if (state.lastPat && now.getTime() - new Date(state.lastPat).getTime() < 15_000) return { ok: true, state };
  const s = touch(state, now);
  s.lastPat = now.toISOString();
  if (!s.hatched) {
    s.pats += 1;
    const today = localDate(now);
    const day = s.day.date === today ? s.day : { date: today, coins: 0 };
    const used = day.pats ?? 0;
    const add = Math.max(0, Math.min(PAT_BOOST, PAT_BOOST_DAY - used));
    s.day = { ...day, pats: Math.round((used + add) * 100) / 100 };
    s.boost = Math.round((s.boost + add) * 100) / 100;
    return { ok: true, state: s };
  }
  s.stats.mood = clamp(s.stats.mood + 3);
  s.affinity += 1;
  return { ok: true, state: s, act: "happy" };
}

/** A chat makes it happier and closer (at most once a minute counts). */
export function chatted(state: PetState, now = new Date()): ActionResult {
  if (state.dead || !state.hatched) return { ok: true, state };
  if (state.lastPat && now.getTime() - new Date(state.lastPat).getTime() < 60_000) return { ok: true, state };
  const s = touch(state, now);
  s.lastPat = now.toISOString();
  s.stats.mood = clamp(s.stats.mood + 3);
  s.affinity += 2;
  return { ok: true, state: s };
}

export function setAsleep(state: PetState, asleep: boolean, now = new Date()): ActionResult {
  const err = busy(state);
  if (err) return { ok: false, error: err };
  const s = touch(state, now);
  s.asleep = asleep;
  return { ok: true, state: s, act: asleep ? "sleep" : "happy" };
}

/** Can it take this job (attributes, health, hunger, energy)? */
export function canWork(s: PetState, jobId: string): ActionError | null {
  const err = busy(s);
  if (err) return err;
  const job = jobById(jobId);
  if (!job) return "unknown";
  for (const [k, v] of Object.entries(job.needs ?? {})) if ((s.attrs[k as Attr] ?? 0) < (v ?? 0)) return "notYet";
  if (s.sick || s.stats.hunger < 20 || s.stats.energy < 20) return "needs";
  return null;
}

export function goWork(state: PetState, jobId: string, hours: number, now = new Date()): ActionResult {
  const err = canWork(state, jobId);
  if (err) return { ok: false, error: err };
  const s = touch(state, now);
  s.asleep = false;
  s.away = { kind: "work", id: jobId, start: now.toISOString(), until: new Date(now.getTime() + hours * H).toISOString() };
  return { ok: true, state: s };
}

export function goSchool(state: PetState, lessonId: string, now = new Date()): ActionResult {
  const err = busy(state);
  if (err) return { ok: false, error: err };
  const lesson = lessonById(lessonId);
  if (!lesson) return { ok: false, error: "unknown" };
  if (state.coins < lesson.price) return { ok: false, error: "coins" };
  if (state.sick || state.stats.energy < 15) return { ok: false, error: "needs" };
  const s = touch(state, now);
  s.coins -= lesson.price;
  s.asleep = false;
  s.away = { kind: "school", id: lessonId, start: now.toISOString(), until: new Date(now.getTime() + lesson.hours * H).toISOString() };
  return { ok: true, state: s };
}

export function board(state: PetState, days: number, now = new Date()): ActionResult {
  // An egg can stay at the hotel too (it may hatch there, and is looked after until you're back).
  const err = state.hatched ? busy(state) : state.dead ? "dead" : state.away ? "away" : null;
  if (err) return { ok: false, error: err };
  const d = Math.max(1, Math.min(30, Math.floor(days)));
  const cost = d * BOARD_PER_DAY;
  if (state.coins < cost) return { ok: false, error: "coins" };
  const s = touch(state, now);
  s.coins -= cost;
  s.away = { kind: "board", id: "", start: now.toISOString(), until: new Date(now.getTime() + d * 24 * H).toISOString() };
  return { ok: true, state: s };
}

// ---------------------------------------------------------------- friends (pet social)

/** A visit to a friend's home lasts this long. */
export const VISIT_MIN = 30;
/** Coins a pet brings back from a visit. */
export const VISIT_SOUVENIR = 5;
/** Coins one gift may carry. */
export const GIFT_COINS_MAX = 50;
/** Gifts the pet takes in a day (the rest wait until tomorrow). */
export const GIFTS_PER_DAY = 6;

export function goVisit(state: PetState, friend: string, now = new Date()): ActionResult {
  const err = busy(state);
  if (err) return { ok: false, error: err };
  if (state.sick || state.stats.energy < 15) return { ok: false, error: "needs" };
  const s = touch(state, now);
  s.asleep = false;
  s.away = { kind: "visit", id: friend, start: now.toISOString(), until: new Date(now.getTime() + VISIT_MIN * 60_000).toISOString() };
  return { ok: true, state: s };
}

export interface Gift {
  /** A consumable item (food, soap, medicine). */
  item?: string;
  n?: number;
  coins?: number;
}

/** Whether a gift's content is something a pet can give (and take). */
export function giftOk(g: Gift): boolean {
  const coins = g.coins ?? 0;
  const n = g.n ?? 1;
  const item = g.item ? ITEMS.find((i) => i.id === g.item) : undefined;
  if (g.item && (!item || !item.consumable)) return false;
  if (!Number.isInteger(n) || n < 1 || n > 3) return false;
  if (!Number.isInteger(coins) || coins < 0 || coins > GIFT_COINS_MAX) return false;
  return !!item || coins > 0;
}

/** Give something from the backpack (or some coins) to a friend. */
export function giveAway(state: PetState, g: Gift, now = new Date()): ActionResult {
  if (state.dead) return { ok: false, error: "dead" };
  if (!giftOk(g)) return { ok: false, error: "unknown" };
  const n = g.n ?? 1;
  if (g.item && (state.items[g.item] ?? 0) < n) return { ok: false, error: "noItem" };
  if ((g.coins ?? 0) > state.coins) return { ok: false, error: "coins" };
  const s = touch(state, now);
  if (g.item) {
    s.items[g.item] = (s.items[g.item] ?? 0) - n;
    if (s.items[g.item] <= 0) delete s.items[g.item];
  }
  s.coins -= g.coins ?? 0;
  return { ok: true, state: s, act: "happy" };
}

/** Gifts taken today (from the ledger). */
export const giftsToday = (s: PetState, now = new Date()) =>
  Object.entries(s.awards).filter(([k, at]) => k.startsWith("gift:") && localDate(new Date(at)) === localDate(now)).length;

/** Take a friend's gift — once (`key` goes in the ledger, so another computer won't give it again). */
export function receiveGift(state: PetState, key: string, g: Gift, now = new Date()): ActionResult {
  if (state.awards[key]) return { ok: true, state };
  if (state.dead) return { ok: false, error: "dead" };
  if (!giftOk(g)) return { ok: false, error: "unknown" };
  if (giftsToday(state, now) >= GIFTS_PER_DAY) return { ok: false, error: "full" };
  const s = touch(state, now);
  if (g.item) s.items[g.item] = (s.items[g.item] ?? 0) + (g.n ?? 1);
  s.coins += g.coins ?? 0;
  if (s.hatched) s.stats.mood = clamp(s.stats.mood + 5);
  s.awards = { ...s.awards, [key]: now.toISOString() };
  return { ok: true, state: s, act: "happy" };
}

export interface Grant {
  coins?: number;
  item?: string;
  n?: number;
}

/** A reward from pet friends (studying together, an event) — once per key, in the ledger. */
export function grant(state: PetState, key: string, g: Grant, now = new Date()): ActionResult {
  if (state.awards[key]) return { ok: true, state };
  if (state.dead) return { ok: false, error: "dead" };
  const item = g.item ? itemById(g.item) : undefined;
  if (g.item && !item) return { ok: false, error: "unknown" };
  const s = touch(state, now);
  s.coins += Math.max(0, Math.min(500, Math.floor(g.coins ?? 0)));
  if (item) {
    s.items[item.id] = item.consumable ? (s.items[item.id] ?? 0) + Math.max(1, Math.min(5, g.n ?? 1)) : 1;
    if (item.kind === "furniture" && !(s.room ?? []).includes(item.id)) s.room = [...(s.room ?? []), item.id];
  }
  if (s.hatched) s.stats.mood = clamp(s.stats.mood + 5);
  s.awards = { ...s.awards, [key]: now.toISOString() };
  return { ok: true, state: s, act: "happy" };
}

/** Call it back early (no pay, no refund). */
export function recall(state: PetState, now = new Date()): ActionResult {
  if (!state.away) return { ok: true, state };
  const s = touch(state, now);
  s.away = null;
  return { ok: true, state: s };
}

export function equip(state: PetState, slot: "hat" | "face" | "neck", id: string | null, now = new Date()): ActionResult {
  if (id && !state.items[id]) return { ok: false, error: "noItem" };
  const s = touch(state, now);
  if (id) s.outfit[slot] = id;
  else delete s.outfit[slot];
  return { ok: true, state: s };
}

/** Journal entries and focus sessions since it died (the revival task asks for three). */
export function reviveProgress(s: PetState): number {
  if (!s.dead) return 0;
  const since = new Date(s.dead).getTime();
  return Object.entries(s.awards).filter(([k, at]) => /^(journal|focus):/.test(k) && new Date(at).getTime() >= since).length;
}
export const REVIVE_TASK = 3;

export function revive(state: PetState, by: "medicine" | "task", now = new Date()): ActionResult {
  if (!state.dead) return { ok: false, error: "alive" };
  if (by === "medicine" && state.coins < REVIVE_PRICE) return { ok: false, error: "coins" };
  if (by === "task" && reviveProgress(state) < REVIVE_TASK) return { ok: false, error: "notYet" };
  const s = touch(state, now);
  if (by === "medicine") s.coins -= REVIVE_PRICE;
  s.dead = null;
  s.sick = 0;
  s.asleep = false;
  s.away = null;
  s.stats = { hunger: 60, clean: 60, mood: 50, energy: 70, health: 60 };
  // Keeps its level, loses a little of the progress, and is a bit shy at first.
  s.exp = Math.round(s.exp * 0.9 * 100) / 100;
  s.affinity = Math.max(0, s.affinity - 100);
  s.at = now.toISOString();
  return { ok: true, state: s };
}

// ---------------------------------------------------------------- research rewards

export type ActivityKind = "journal" | "focus" | "task" | "paper" | "submit" | "accepted";

export interface Activity {
  /** Unique and stable ("journal:2026-11-09", "focus:<id>"…). */
  key: string;
  kind: ActivityKind;
  label: string;
  /** Focus minutes. */
  minutes?: number;
  at: string;
}

export interface Reward {
  key: string;
  kind: ActivityKind;
  label: string;
  coins: number;
  exp: number;
  /** Egg hours (before it hatches). */
  egg?: number;
}

const REWARD: Record<ActivityKind, { coins: number; exp: number; mood?: number; attr?: [Attr, number]; capped: boolean; egg: number }> = {
  journal: { coins: 20, exp: 15, mood: 5, attr: ["charm", 0.5], capped: true, egg: 4 },
  focus: { coins: 15, exp: 10, mood: 2, attr: ["str", 0.5], capped: true, egg: 2 },
  task: { coins: 8, exp: 5, mood: 2, capped: true, egg: 1 },
  paper: { coins: 10, exp: 8, attr: ["int", 1], capped: true, egg: 1 },
  submit: { coins: 100, exp: 50, mood: 20, capped: false, egg: 12 },
  accepted: { coins: 300, exp: 120, mood: 40, capped: false, egg: 24 },
};

/** Hours an activity brings the egg forward. */
export const eggHoursOf = (a: Pick<Activity, "kind" | "minutes">) => REWARD[a.kind].egg * (a.kind === "focus" ? Math.max(0.2, (a.minutes ?? 25) / 25) : 1);

/** Give what the new activities earn (each once; research coins capped per day). */
export function award(state: PetState, acts: Activity[], now = new Date()): { state: PetState; rewards: Reward[] } {
  const fresh = acts.filter((a) => !state.awards[a.key]);
  if (!fresh.length) return { state, rewards: [] };
  const s = touch(state, now);
  s.awards = { ...state.awards };
  const today = localDate(now);
  if (s.day.date !== today) s.day = { date: today, coins: 0 };
  const rewards: Reward[] = [];
  for (const a of fresh) {
    s.awards[a.key] = now.toISOString();
    // An egg grows warmer (hatches sooner) instead.
    if (!s.hatched && !s.dead) {
      const hours = Math.round(Math.min(eggHoursOf(a), Math.max(0, MAX_BOOST - s.boost)) * 100) / 100;
      s.boost = Math.round((s.boost + hours) * 100) / 100;
      if (hours > 0) rewards.push({ key: a.key, kind: a.kind, label: a.label, coins: 0, exp: 0, egg: hours });
      continue;
    }
    // A dead pet earns nothing, but journals and focus count towards its revival.
    if (s.dead) continue;
    const r = REWARD[a.kind];
    const units = a.kind === "focus" ? Math.max(0.2, (a.minutes ?? 25) / 25) : 1;
    let coins = Math.round(r.coins * units);
    if (r.capped) {
      coins = Math.max(0, Math.min(coins, DAILY_COIN_CAP - s.day.coins));
      s.day = { ...s.day, coins: s.day.coins + coins };
    }
    const exp = Math.round(r.exp * units);
    s.coins += coins;
    s.exp += exp;
    if (r.mood) s.stats.mood = clamp(s.stats.mood + r.mood);
    if (r.attr) s.attrs[r.attr[0]] = Math.round(((s.attrs[r.attr[0]] ?? 0) + r.attr[1] * units) * 10) / 10;
    rewards.push({ key: a.key, kind: a.kind, label: a.label, coins, exp });
  }
  // Keep the ledger small: journal days and focus sessions can't come back after two months
  // (activity is looked up at most two weeks back); tasks, papers and submissions are kept for
  // good, or editing one later would pay it out again.
  const cutoff = now.getTime() - 62 * 24 * H;
  for (const [k, at] of Object.entries(s.awards)) if (/^(journal|focus):/.test(k) && new Date(at).getTime() < cutoff) delete s.awards[k];
  return { state: s, rewards };
}

/** At birth: what already happened counts as seen (no flood of old rewards). */
export function seedAwards(state: PetState, acts: Activity[]): PetState {
  const awards = { ...state.awards };
  for (const a of acts) awards[a.key] = state.born;
  return { ...state, awards };
}
