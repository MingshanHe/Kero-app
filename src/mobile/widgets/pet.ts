// The pet for the home-screen widget: its pictures, how it will be over the next two days
// (after that it asks to open Kero), and what a tap on the widget's buttons would do — all
// from the pet's own engine (lib/pet/engine.ts), so the widget draws only what the app would
// show. The widget cannot run this code; it shows the moment that fits the clock.
import { api } from "../../lib/api";
import type { TFn, TKey } from "../../i18n";
import { ITEMS, type ItemKind } from "../../lib/pet/catalog";
import { advance, applyItem, eggProgress, isNight, levelOf, needsOf, pat, speciesFor, stageOf, type ActionResult, type PetProfile, type PetState } from "../../lib/pet/engine";
import { crackOf, drawSvg, eggSvg, petSvg } from "../../lib/pet/pixel";
import { parseCustom, toDraw } from "../../lib/pet/custom";
import { avatarFile, customAvatar, loadProfile, loadState } from "../../lib/pet/store";
import { baseAct, moodWord, petOff } from "../pet/shared";
import { isSpriteAct, spritePng, type SpriteAct } from "./sprite";

export type CareKind = "feed" | "wash" | "play" | "pat";
export const isCareKind = (k: string): k is CareKind => k === "feed" || k === "wash" || k === "play" || k === "pat";

/** What one tap changes (the needs go from 0 to 100). */
export interface PetUse {
  hunger?: number;
  clean?: number;
  mood?: number;
  energy?: number;
}

/** The pet at a moment. */
export interface PetFrame {
  at: number;
  /** Which picture. */
  act: string;
  say: string;
  hunger: number;
  clean: number;
  mood: number;
  energy: number;
  /** Out (at work, in class, visiting, boarded). */
  away?: boolean;
}

/** The pet's part of the widget snapshot (decoded by KeroWidget.swift: keep the names). */
export interface PetPart {
  name: string;
  level: string;
  egg: boolean;
  /** Picture name → PNG (base64). */
  sprites: Record<string, string>;
  /** Fullness, cleanliness, mood, energy. */
  labels: string[];
  frames: PetFrame[];
  feed: PetUse[];
  wash: PetUse[];
  play: PetUse[];
  pat?: PetUse;
  feedLabel: string;
  washLabel: string;
  playLabel: string;
  patLabel: string;
  feedSaid: string;
  washSaid: string;
  playSaid: string;
  patSaid: string;
}

// ---------------------------------------------------------------- a tap on a button

/** The plainest thing of a kind in the bag: a tap on the widget cannot choose, so it never uses up the cake. */
const plainest = (s: PetState, kind: ItemKind) => ITEMS.filter((i) => i.kind === kind && (s.items[i.id] ?? 0) > 0).sort((a, b) => a.price - b.price)[0];

/**
 * What a button on the widget does, by the rules of the pet's page: feeding and washing use
 * something from the bag, playing uses a toy (or is a pat when there is none, as the page's
 * play sheet offers). Not allowed (nothing in the bag, it is out, it is an egg) → not ok.
 */
export function careAction(s: PetState, kind: CareKind, at: Date): ActionResult {
  if (kind === "pat") return pat(s, at);
  if (kind === "play") {
    const toy = plainest(s, "toy");
    if (toy) return applyItem(s, toy.id, at);
    return s.hatched ? pat(s, at) : { ok: false, error: "egg" };
  }
  const item = plainest(s, kind === "feed" ? "food" : "clean");
  return item ? applyItem(s, item.id, at) : { ok: false, error: "noItem" };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function useOf(a: PetState, b: PetState): PetUse {
  const out: PetUse = {};
  for (const k of ["hunger", "clean", "mood", "energy"] as const) {
    const d = round2(b.stats[k] - a.stats[k]);
    if (d) out[k] = d;
  }
  return out;
}

/** What each of the next taps on a button would change, worked out by doing them on a copy. */
function plan(s: PetState, kind: CareKind, now: Date): PetUse[] {
  const out: PetUse[] = [];
  let cur = s;
  for (let i = 0; i < 6; i++) {
    // Twenty seconds apart: pats closer together than fifteen do not count.
    const r = careAction(cur, kind, new Date(now.getTime() + (i + 1) * 20_000));
    if (!r.ok || r.state === cur) break;
    out.push(useOf(cur, r.state));
    cur = r.state;
  }
  return out;
}

// ---------------------------------------------------------------- how it is, now and later

/** A few words about it at a moment (the pet page's line, for any time). */
function lineOf(t: TFn, s: PetState, p: PetProfile, at: Date): string {
  if (s.dead) return t("pet.dead");
  if (s.away) return t(`pet.away.${s.away.kind}` as TKey);
  if (s.sick) return t(s.sick === 2 ? "pet.sick2" : "pet.sick1");
  const need = needsOf(s)[0];
  if (need) return t(`pet.need.${need}` as TKey);
  if (s.asleep || isNight(at, p)) return t("k.pet.asleep");
  return moodWord(t, s);
}

const HOUR = 3600_000;

/** Now, then every full hour for a day, then every three hours for another day. */
function frameTimes(now: Date): number[] {
  const top = new Date(now);
  top.setMinutes(0, 0, 0);
  const out = [now.getTime()];
  for (let h = 1; h <= 24; h++) out.push(top.getTime() + h * HOUR);
  for (let h = 27; h <= 48; h += 3) out.push(top.getTime() + h * HOUR);
  return out;
}

const sameFrame = (a: PetFrame, b: PetFrame) =>
  a.act === b.act && a.say === b.say && a.hunger === b.hunger && a.clean === b.clean && a.mood === b.mood && a.energy === b.energy && !!a.away === !!b.away;

/** The hatched pet's drawing, as the pet's pages get it (usePetSvg), without a hook. */
async function drawingOf(p: PetProfile, s: PetState): Promise<string> {
  const stage = stageOf(s);
  if (stage === "egg") return eggSvg(s.pattern, crackOf(eggProgress(s)));
  const custom = customAvatar(p.avatar);
  if (custom) {
    const text = await api.dataRead(avatarFile(custom)).catch(() => "");
    const drawn = text ? parseCustom(text).pet : null;
    if (drawn) return drawSvg(toDraw(drawn), stage, s.pattern, s.outfit);
  }
  return petSvg(s.species ?? speciesFor(s.seed), stage, s.pattern, s.outfit);
}

/** The pet for the widget; undefined when there is none or it is off on this phone. */
export async function petPart(t: TFn, now = new Date()): Promise<PetPart | undefined> {
  if (petOff()) return undefined;
  const [p, saved] = await Promise.all([loadProfile(), loadState()]);
  if (!p || !saved) return undefined;
  const s = advance(saved, now, p).state;
  const egg = !s.hatched;
  const sprites: Record<string, string> = {};
  const frames: PetFrame[] = [];
  const push = (f: PetFrame) => {
    const last = frames[frames.length - 1];
    if (!last || !sameFrame(last, f)) frames.push(f);
  };

  let cur = s;
  // False once nothing more can be said ahead (it died, or the egg opened).
  let goesOn = true;
  const times = frameTimes(now);
  for (const ms of times) {
    const at = new Date(ms);
    if (ms > now.getTime()) cur = advance(cur, at, p).state;
    if (egg) {
      const none = { hunger: 0, clean: 0, mood: 0, energy: 0 };
      if (cur.hatched) {
        // It hatches while nobody is looking: who came out is for the app to show.
        sprites.egg3 ??= spritePng(eggSvg(s.pattern, 3), null);
        push({ at: ms, act: "egg3", say: t("k.wg.pet.hatching"), ...none });
        goesOn = false;
        break;
      }
      const progress = eggProgress(cur, at);
      const crack = crackOf(progress);
      sprites[`egg${crack}`] ??= spritePng(eggSvg(s.pattern, crack), null);
      push({ at: ms, act: `egg${crack}`, say: t("k.pet.eggPct", { n: Math.floor(progress * 100) }), ...none, away: cur.away ? true : undefined });
      continue;
    }
    const a = baseAct(cur, p, at);
    push({
      at: ms,
      act: isSpriteAct(a) ? a : "idle",
      say: lineOf(t, cur, p, at),
      hunger: Math.round(cur.stats.hunger),
      clean: Math.round(cur.stats.clean),
      mood: Math.round(cur.stats.mood),
      energy: Math.round(cur.stats.energy),
      away: cur.away && !cur.dead ? true : undefined,
    });
    if (cur.dead) {
      goesOn = false;
      break;
    }
  }
  // Nobody has worked out further than two days ahead: from then on it asks to open Kero.
  const last = frames[frames.length - 1];
  if (goesOn && last) frames.push({ ...last, at: times[times.length - 1] + HOUR, say: t("k.wg.pet.later") });

  if (!egg) {
    const svg = await drawingOf(p, s);
    // What it may be doing by itself, and what it does right after a tap.
    const acts = new Set<SpriteAct>(["idle", "happy", "eat", "bath", "play"]);
    for (const f of frames) if (isSpriteAct(f.act)) acts.add(f.act);
    for (const a of acts) sprites[a] = spritePng(svg, a);
  }
  for (const k of Object.keys(sprites)) if (!sprites[k]) delete sprites[k];

  return {
    name: p.name || t("pet.noName"),
    level: egg ? "" : `Lv ${levelOf(s.exp)}`,
    egg,
    sprites,
    labels: [t("pet.stat.hunger"), t("pet.stat.clean"), t("pet.stat.mood"), t("pet.stat.energy")],
    frames,
    feed: plan(s, "feed", now),
    wash: plan(s, "wash", now),
    play: plan(s, "play", now),
    pat: plan(s, "pat", now)[0],
    feedLabel: t("pet.feed"),
    washLabel: t("pet.bath"),
    playLabel: t("pet.play"),
    patLabel: t("pet.pat"),
    feedSaid: t("k.wg.said.feed"),
    washSaid: t("k.wg.said.wash"),
    playSaid: t("k.wg.said.play"),
    patSaid: t(egg ? "k.wg.said.egg" : "k.wg.said.pat"),
  };
}
