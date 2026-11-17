// The pet in the data folder (pet/, synced): who it is (profile.json) and how it's doing
// (state.json). Windows that show the pet keep the state moving with time; actions and rewards
// are written back and announced to the other windows.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import {
  advance,
  award,
  changes,
  eggProgress,
  newPet,
  newProfile,
  normalizeProfile,
  normalizeState,
  seedAwards,
  speciesFor,
  stageOf,
  type Activity,
  type ActionResult,
  type PetEvent,
  type PetProfile,
  type PetState,
  type Reward,
} from "./engine";
import { crackOf, drawSvg, eggSvg, petSvg, speciesColor, type PixelStage } from "./pixel";
import { parseCustom, toDraw } from "./custom";

export const PET_DIR = "pet";
/** localStorage: "0" = the pet doesn't start conversations (set in the pet house). */
export const CHATTY_KEY = "kero.pet.chatty";
export const PROFILE_FILE = "pet/profile.json";
export const STATE_FILE = "pet/state.json";
/** A pet you designed (custom.ts text). */
export const avatarFile = (id: string) => `pet/avatars/${id}.pixel`;

export async function loadProfile(): Promise<PetProfile | null> {
  const raw = await api.dataRead(PROFILE_FILE).catch(() => "");
  try {
    return raw.trim() ? normalizeProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export async function loadState(): Promise<PetState | null> {
  const raw = await api.dataRead(STATE_FILE).catch(() => "");
  try {
    return raw.trim() ? normalizeState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

async function writeJson(rel: string, v: unknown) {
  await api.dataWrite(rel, JSON.stringify(v, null, 1));
  void api.petNotify().catch(() => {});
}

export const saveProfile = (p: PetProfile) => writeJson(PROFILE_FILE, p);
export const saveState = (s: PetState) => writeJson(STATE_FILE, s);

/** A drawn avatar's id ("custom:<id>"), or null for the built-in pixel pet. */
export function customAvatar(a: string | undefined): string | null {
  return a?.startsWith("custom:") ? a.slice(7) || null : null;
}

/**
 * What the pet looks like now: its egg (more cracked as it gets closer), or the creature that
 * hatched at its stage, wearing its outfit (a baby still sits in its shell). A custom avatar
 * replaces the creature once hatched.
 */
export function usePetSvg(profile: PetProfile | null, state: PetState | null): string {
  const custom = customAvatar(profile?.avatar);
  const [customText, setCustomText] = useState("");
  useEffect(() => {
    if (!custom) {
      setCustomText("");
      return;
    }
    let alive = true;
    const read = () =>
      void api
        .dataRead(avatarFile(custom))
        .catch(() => "")
        .then((text) => alive && setCustomText(text));
    read();
    // It may arrive by sync after the profile that points to it.
    let un: (() => void) | undefined;
    void api.onVaultChanged((paths) => paths.includes(avatarFile(custom)) && read()).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [custom]);
  const draw = useMemo(() => {
    const p = customText ? parseCustom(customText).pet : null;
    return p ? toDraw(p) : null;
  }, [customText]);
  const stage = state ? stageOf(state) : "egg";
  const crack = state && !state.hatched ? crackOf(eggProgress(state)) : 0;
  const outfit = state?.outfit;
  const outfitKey = `${outfit?.hat ?? ""}|${outfit?.face ?? ""}|${outfit?.neck ?? ""}`;
  return useMemo(() => {
    if (!state) return "";
    if (stage === "egg") return eggSvg(state.pattern, crack);
    if (draw) return drawSvg(draw, stage as PixelStage, state.pattern, state.outfit);
    return petSvg(state.species ?? speciesFor(state.seed), stage as PixelStage, state.pattern, state.outfit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.pattern, state?.species, state?.seed, stage, crack, draw, outfitKey]);
}

/** An accent colour for the pet (its species, or its egg). */
export function petColor(state: PetState | null): string {
  if (!state) return "#7ED6A0";
  return speciesColor(state.species ?? speciesFor(state.seed));
}

/**
 * Change the pet from outside a pet window (pet friends: a gift went out, a visit began): read it,
 * bring it up to now, apply, save — the windows hear about it and reload.
 */
export async function actNow(fn: (s: PetState) => ActionResult): Promise<ActionResult> {
  const [p, s] = await Promise.all([loadProfile(), loadState()]);
  if (!p || !s) return { ok: false, error: "unknown" };
  const cur = advance(s, new Date(), p).state;
  const r = fn(cur);
  if (r.ok && r.state !== cur) await saveState(r.state);
  return r;
}

export interface UsePet {
  loaded: boolean;
  profile: PetProfile | null;
  /** The state now (time applied), not necessarily saved yet. */
  state: PetState | null;
  /** Apply an action; saves when it succeeded. */
  act: (fn: (s: PetState) => ActionResult) => Promise<ActionResult>;
  /** Give rewards for new research activity; saves when anything new. */
  reward: (acts: Activity[]) => Promise<Reward[]>;
  /** Take a new egg (replaces any current pet). */
  create: (name: string, seed: Activity[]) => Promise<void>;
  updateProfile: (p: Partial<PetProfile>) => Promise<void>;
  reload: () => void;
}

/**
 * The pet, kept up to date with time and with the other windows. `onEvents` hears what happened
 * while time passed (hatched, fell ill, came back from work…) — the window that notices saves it.
 */
export function usePet(onEvents?: (e: PetEvent[], s: PetState) => void, tickMs = 20_000): UsePet {
  const [loaded, setLoaded] = useState(false);
  const [profile, setProfile] = useState<PetProfile | null>(null);
  const [saved, setSaved] = useState<PetState | null>(null);
  const [now, setNow] = useState(() => new Date());
  const evRef = useRef(onEvents);
  evRef.current = onEvents;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const savedRef = useRef(saved);
  savedRef.current = saved;

  const reload = useCallback(() => {
    void Promise.all([loadProfile(), loadState()]).then(([p, s]) => {
      setProfile(p);
      setSaved(s);
      setLoaded(true);
      setNow(new Date());
    });
  }, []);

  useEffect(() => {
    reload();
    let alive = true;
    const unsubs: (() => void)[] = [];
    void api.onPetChanged(reload).then((u) => (alive ? unsubs.push(u) : u()));
    void api.onVaultChanged((paths) => paths.some((p) => p.startsWith(PET_DIR + "/")) && reload()).then((u) => (alive ? unsubs.push(u) : u()));
    return () => {
      alive = false;
      unsubs.forEach((u) => u());
    };
  }, [reload]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);

  // The state at `now`. Whatever happened on the way (hatched, ill, back, levelled up…) is written
  // down for everyone; what changed since this window last looked is announced here.
  const [state, setState] = useState<PetState | null>(null);
  const seenRef = useRef<PetState | null>(null);
  useEffect(() => {
    if (!saved || !profile) {
      setState(saved);
      return;
    }
    const { state: s, events } = advance(saved, now, profile);
    setState(s);
    if (events.length) {
      setSaved(s);
      void saveState(s);
    }
    const prev = seenRef.current && seenRef.current.born === s.born ? seenRef.current : saved;
    seenRef.current = s;
    const news = changes(prev, s);
    if (news.length) evRef.current?.(news, s);
  }, [saved, profile, now]);

  const current = useCallback((): PetState | null => {
    const s = savedRef.current;
    const p = profileRef.current;
    if (!s || !p) return s;
    return advance(s, new Date(), p).state;
  }, []);

  const act = useCallback(
    async (fn: (s: PetState) => ActionResult) => {
      const s = current();
      if (!s) return { ok: false, error: "unknown" } as ActionResult;
      const r = fn(s);
      // A throttled pat changes nothing: don't rewrite the file (and wake every window) for it.
      if (r.ok && r.state !== s) {
        setSaved(r.state);
        setNow(new Date());
        await saveState(r.state);
      }
      return r;
    },
    [current],
  );

  const reward = useCallback(
    async (acts: Activity[]) => {
      const s = current();
      if (!s || !acts.length) return [];
      const { state: next, rewards } = award(s, acts);
      if (next !== s) {
        setSaved(next);
        await saveState(next);
      }
      return rewards;
    },
    [current],
  );

  const create = useCallback(async (name: string, seed: Activity[]) => {
    const now = new Date();
    const p = { ...newProfile("pixel", name, now), ...(profileRef.current ? { personality: profileRef.current.personality, sleepFrom: profileRef.current.sleepFrom, sleepTo: profileRef.current.sleepTo } : {}) };
    const s = seedAwards(newPet(now), seed);
    // Saved first: if writing fails, the error shows and nothing pretends to be adopted.
    await saveState(s);
    await saveProfile(p);
    setProfile(p);
    setSaved(s);
  }, []);

  const updateProfile = useCallback(async (patch: Partial<PetProfile>) => {
    const p = profileRef.current;
    if (!p) return;
    const next = { ...p, ...patch };
    await saveProfile(next);
    setProfile(next);
  }, []);

  return { loaded, profile, state, act, reward, create, updateProfile, reload };
}
