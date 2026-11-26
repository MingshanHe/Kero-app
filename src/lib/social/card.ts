// A pet's public card: what friends (and anyone on GitHub) see of it. It is the body of the pet's
// home issue in Kero-Agent/pet-plaza: a few lines for people, then the card as JSON in an HTML
// comment. Only the pet is on it — its name, look, level, mood and a short line about it, your
// GitHub name and your public key — never your research, journal, mail, or the pet's memory.
import { levelOf, stageOf, type PetProfile, type PetState, type Stage } from "../pet/engine";
import { ITEMS } from "../pet/catalog";
import { drawSvg, eggSvg, isPattern, isSpecies, petSvg, type EggPattern, type PixelOutfit, type PixelStage, type SpeciesId } from "../pet/pixel";
import { parseCustom, toDraw } from "../pet/custom";
import { isFurniture } from "../pet/room";

export type CardStatus = "focus" | "online" | "away";

export interface PetCard {
  v: 1;
  /** GitHub name: always the home issue's author when read, never what the card says. */
  login: string;
  name: string;
  species: SpeciesId | null;
  stage: Stage;
  pattern: EggPattern;
  outfit: PixelOutfit;
  /** A pet you drew (the .keropet text), when it wears one. */
  avatar?: string;
  /** Furniture out in its room. */
  room?: string[];
  level: number;
  mood: number;
  status: CardStatus;
  /** Last time Kero was open. */
  seen: string;
  bio: string;
  badges: string[];
  /** Public key for sealed messages (X25519, base64). */
  pk: string;
  /** Shown in the plaza. */
  plaza: boolean;
}

export const NAME_MAX = 24;
export const BIO_MAX = 140;
const AVATAR_MAX = 8000;
const STAGES: Stage[] = ["egg", "baby", "teen", "adult"];
const SLOTS = ["hat", "face", "neck"] as const;

/** A card is "online" while Kero is open (it is refreshed every 10–20 minutes). */
export const ONLINE_MS = 35 * 60_000;
/** `seen` of a card that doesn't share presence. */
export const NEVER = new Date(0).toISOString();
export const sharesPresence = (c: Pick<PetCard, "seen">) => new Date(c.seen).getTime() > 0;
export const isOnline = (c: Pick<PetCard, "seen">, now = Date.now()) => sharesPresence(c) && now - new Date(c.seen).getTime() < ONLINE_MS;

export function myCard(profile: PetProfile, state: PetState, opts: { login: string; pk: string; bio: string; plaza: boolean; status: CardStatus; presence?: boolean; avatar?: string; badges?: string[]; now?: Date }): PetCard {
  return {
    v: 1,
    login: opts.login,
    name: plain(profile.name || "", NAME_MAX),
    species: state.hatched ? (state.species ?? null) : null,
    stage: stageOf(state),
    pattern: state.pattern,
    outfit: cleanOutfit(state.outfit),
    ...(opts.avatar ? { avatar: opts.avatar.slice(0, AVATAR_MAX) } : {}),
    ...(state.room?.length ? { room: state.room.filter(isFurniture).slice(0, 12) } : {}),
    level: levelOf(state.exp),
    // In steps of 20, so the card doesn't change (and leave a public edit) every few minutes.
    mood: Math.round(state.stats.mood / 20) * 20,
    // Without presence, nothing on the card says when Kero is open.
    status: opts.presence ? opts.status : "online",
    seen: opts.presence ? (opts.now ?? new Date()).toISOString() : NEVER,
    bio: plain(opts.bio, BIO_MAX),
    badges: opts.badges ?? [],
    pk: opts.pk,
    plaza: opts.plaza,
  };
}

/** Plain one-line text: no control or direction characters, nothing that opens or closes a comment. */
function plain(s: string, max: number): string {
  return (
    String(s)
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
      .replace(/<!--|-->/g, "")
      .trim()
      .slice(0, max)
  );
}

function cleanOutfit(o: unknown): PixelOutfit {
  const out: PixelOutfit = {};
  if (!o || typeof o !== "object") return out;
  for (const slot of SLOTS) {
    const id = (o as Record<string, unknown>)[slot];
    if (typeof id === "string" && ITEMS.some((i) => i.id === id && i.kind === slot)) out[slot] = id;
  }
  return out;
}

const MARK = "<!-- kero-card v1";

/** The home issue's body: a few lines for people, then the card. */
export function cardBody(c: PetCard): string {
  const name = plain(c.name, NAME_MAX).replace(/[[\]*_`#>|\\]/g, "") || "🐾";
  const bio = plain(c.bio, BIO_MAX).replace(/[[\]*_`#>|\\]/g, "");
  // No "<" or ">" inside the JSON, so it can't end the comment early.
  const json = JSON.stringify(c, null, 1).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return [
    `### 🐾 ${name}`,
    "",
    ...(bio ? [`> ${bio}`, ""] : []),
    `Lv ${c.level}`,
    "",
    `*${c.login} 在 [Kero](https://github.com/MingshanHe/Kero-app) 里的宠物之家 · ${c.login}'s pet home in Kero.*`,
    "",
    MARK,
    json,
    "-->",
    "",
  ].join("\n");
}

/** The card in a home issue's body (checked field by field: anyone can write anything there). */
export function parseCard(body: string, login: string): PetCard | null {
  const at = body.lastIndexOf(MARK);
  if (at < 0) return null;
  const end = body.indexOf("-->", at + MARK.length);
  if (end < 0) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(body.slice(at + MARK.length, end));
  } catch {
    return null;
  }
  return cleanCard(raw, login);
}

export function cleanCard(raw: unknown, login: string): PetCard | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const pk = typeof r.pk === "string" && /^[A-Za-z0-9+/]{43}=$/.test(r.pk) ? r.pk : "";
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
  const seen = typeof r.seen === "string" && !Number.isNaN(Date.parse(r.seen)) ? new Date(r.seen).toISOString() : new Date(0).toISOString();
  const avatar = typeof r.avatar === "string" && r.avatar.length <= AVATAR_MAX && parseCustom(r.avatar).pet ? r.avatar : undefined;
  return {
    v: 1,
    login,
    name: plain(typeof r.name === "string" ? r.name : "", NAME_MAX),
    species: isSpecies(r.species) ? r.species : null,
    stage: STAGES.includes(r.stage as Stage) ? (r.stage as Stage) : "egg",
    pattern: isPattern(r.pattern) ? r.pattern : "dots",
    outfit: cleanOutfit(r.outfit),
    ...(avatar ? { avatar } : {}),
    ...(Array.isArray(r.room) && r.room.some((x) => typeof x === "string" && isFurniture(x)) ? { room: [...new Set(r.room.filter((x): x is string => typeof x === "string" && isFurniture(x)))].slice(0, 12) } : {}),
    level: num(r.level, 1, 999, 1),
    mood: num(r.mood, 0, 100, 50),
    status: r.status === "focus" || r.status === "away" ? r.status : "online",
    seen,
    bio: plain(typeof r.bio === "string" ? r.bio : "", BIO_MAX),
    badges: Array.isArray(r.badges) ? r.badges.filter((b): b is string => typeof b === "string" && /^[a-z0-9-]{1,32}$/.test(b)).slice(0, 40) : [],
    pk,
    plaza: r.plaza !== false,
  };
}

/** What the card's pet looks like. */
export function cardSvg(c: PetCard): string {
  if (c.stage === "egg") return eggSvg(c.pattern, 0);
  const stage = c.stage as PixelStage;
  const drawn = c.avatar ? parseCustom(c.avatar).pet : null;
  if (drawn) return drawSvg(toDraw(drawn), stage, c.pattern, c.outfit);
  return petSvg(c.species ?? "dino", stage, c.pattern, c.outfit);
}

/** Changes that are worth updating the home for (not the time it was last seen). */
export const cardKey = (c: PetCard) => JSON.stringify({ ...c, seen: "" });
