// What the pet's pages share: the pet itself (kept moving with time, as on the computer), the
// small pieces every page draws, and this phone's own on/off switch.
import { useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/api";
import { useI18n, type TFn, type TKey } from "../../i18n";
import { PetSprite, type Act } from "../../components/pet/PetSprite";
import { usePet, usePetSvg, type UsePet } from "../../lib/pet/store";
import { eggProgress, isNight, levelOf, needsOf, setTestHatch, stageOf, type ActionResult, type PetEvent, type PetProfile, type PetState } from "../../lib/pet/engine";
import type { Effect } from "../../lib/pet/catalog";
import { useM } from "../context";
import { toast } from "../ui";

// ---------------------------------------------------------------- on this phone or not

/** localStorage: "1" = the pet stays off Today on this phone. */
const OFF_KEY = "kero.m.pet.off";
const offSubs = new Set<() => void>();

export function petOff(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
}

export function setPetOff(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, "1");
    else localStorage.removeItem(OFF_KEY);
  } catch {
    /* private mode */
  }
  offSubs.forEach((f) => f());
}

export function usePetOff(): boolean {
  const [off, setOff] = useState(petOff);
  useEffect(() => {
    const on = () => setOff(petOff());
    offSubs.add(on);
    return () => {
      offSubs.delete(on);
    };
  }, []);
  return off;
}

// ---------------------------------------------------------------- the pet

/**
 * The pet on this phone: the same hook the computer's windows use (state + time, saved through
 * the store, reloaded when a sync or another page changed it).
 */
export function useThePet(onEvents?: (e: PetEvent[], s: PetState) => void, tickMs = 20_000): UsePet {
  const m = useM();
  // Beta builds hatch eggs in half an hour, here as on the computer.
  setTestHatch(m.info.version);
  return usePet(onEvents, tickMs);
}

// Things that happened while only the small pet on Today (or the hub's tile) was looking — it
// came back from work, it levelled up — are kept until the pet's page opens and tells them.
const missed: PetEvent[] = [];
let pagesOpen = 0;

export function noteEvents(events: PetEvent[]) {
  if (pagesOpen > 0) return;
  for (const e of events) {
    const k = JSON.stringify(e);
    if (!missed.some((x) => JSON.stringify(x) === k)) missed.push(e);
  }
  if (missed.length > 6) missed.splice(0, missed.length - 6);
}

/** The pet's page opened (it tells what happens itself): what was missed, and how to say it closed. */
export function openPetPage(): { missed: PetEvent[]; close: () => void } {
  pagesOpen++;
  return {
    missed: missed.splice(0),
    close: () => {
      pagesOpen--;
    },
  };
}

/** What it is doing when nothing else is going on. */
export function baseAct(s: PetState, p: PetProfile, now = new Date()): Act {
  if (s.dead) return "dead";
  if (s.asleep || isNight(now, p)) return "sleep";
  if (s.sick) return "sick";
  const needs = needsOf(s);
  return needs.includes("hungry") ? "hungry" : needs.includes("dirty") ? "dirty" : needs.includes("sad") ? "sad" : "idle";
}

/** A few words when something is up (what it needs, where it is); "" when all is well. */
export function sayOf(t: TFn, s: PetState, p: PetProfile): string {
  if (s.dead) return t("pet.dead");
  if (!s.hatched) return t("k.pet.eggPct", { n: Math.floor(eggProgress(s) * 100) });
  if (s.away) return t(`pet.away.${s.away.kind}` as TKey);
  if (s.sick) return t(s.sick === 2 ? "pet.sick2" : "pet.sick1");
  const need = needsOf(s)[0];
  if (need) return t(`pet.need.${need}` as TKey);
  if (s.asleep || isNight(new Date(), p)) return t("k.pet.asleep");
  return "";
}

/** Its mood in a word or two. */
export function moodWord(t: TFn, s: PetState): string {
  const v = s.stats.mood;
  return t(v >= 70 ? "k.pet.mood.good" : v >= 40 ? "k.pet.mood.ok" : "k.pet.mood.low");
}

/** One short line for a tile: what is up, or its level and mood. */
export function infoOf(t: TFn, s: PetState, p: PetProfile): string {
  return sayOf(t, s, p) || `Lv ${levelOf(s.exp)} · ${moodWord(t, s)}`;
}

/** The pet, drawn and alive. `act` replaces what it would be doing by itself for a moment. */
export function Sprite({ pet, size, act }: { pet: UsePet; size: number; act?: Act | null }) {
  const svg = usePetSvg(pet.profile, pet.state);
  const s = pet.state;
  const p = pet.profile;
  if (!s || !p || !svg) return null;
  const stage = stageOf(s);
  return <PetSprite svg={svg} act={act ?? baseAct(s, p)} stage={stage} outfit={s.outfit} size={size} className={stage === "egg" && eggProgress(s) >= 0.9 ? "pet-egg-hot" : undefined} />;
}

/** Do something to the pet: errors are told, and the pet acts it out for a moment. */
export function useRun(pet: UsePet) {
  const { t } = useI18n();
  const [act, setAct] = useState<Act | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const play = (a: Act, ms = 2800) => {
    window.clearTimeout(timer.current);
    setAct(a);
    timer.current = window.setTimeout(() => setAct(null), ms);
  };
  const run = async (fn: (s: PetState) => ActionResult, ok?: string): Promise<boolean> => {
    try {
      const r = await pet.act(fn);
      if (!r.ok) {
        toast(t(`pet.err.${r.error}` as TKey));
        return false;
      }
      if (ok) toast(ok);
      if (r.act) play(r.act, r.act === "sleep" ? 1500 : 3000);
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    }
  };
  return { act, run, play };
}

// ---------------------------------------------------------------- small pieces

/** One of its needs as a bar (0…100). */
export function Bar({ label, value }: { label: string; value: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <span className="k-pet-bar">
      <span className="k-pet-bar-label">{label}</span>
      <span className="k-pet-bar-num">{Math.round(v)}</span>
      <span className={`k-pet-bar-track${v < 25 ? " low" : v < 50 ? " mid" : ""}`}>
        <i style={{ width: `${v}%` }} />
      </span>
    </span>
  );
}

/** A thin line of progress (experience, the egg, a task). */
export function Progress({ value }: { value: number }) {
  return (
    <div className="k-pet-progress">
      <i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
    </div>
  );
}

/** An amount of coins. */
export function Coins({ n }: { n: number }) {
  const { t } = useI18n();
  return (
    <span className="k-pet-coins" aria-label={`${Math.floor(n)} ${t("pet.coins")}`}>
      <i aria-hidden />
      {Math.floor(n)}
    </span>
  );
}

/** A catalogue picture (the catalogue draws its things as emoji). */
export function Pic({ emoji }: { emoji: string }) {
  return (
    <span className="k-pet-pic" aria-hidden>
      {emoji}
    </span>
  );
}

/** What an item does, in a few words ("饱食 +30 · 心情 +5"). */
export function effectText(e: Effect | undefined, t: TFn): string {
  if (!e) return "";
  const parts: string[] = [];
  const add = (k: "hunger" | "clean" | "mood" | "energy" | "health", v?: number) => {
    if (v) parts.push(`${t(`pet.stat.${k}` as TKey)} ${v > 0 ? "+" : ""}${v}`);
  };
  add("hunger", e.hunger);
  add("clean", e.clean);
  add("mood", e.mood);
  add("energy", e.energy);
  add("health", e.health);
  if (e.cure) parts.push(t(e.cure === 2 ? "pet.cure2" : "pet.cure1"));
  return parts.join(" · ");
}
