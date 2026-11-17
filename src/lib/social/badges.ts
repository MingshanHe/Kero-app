// Badges on the pet's card: earned by research (from the pet's reward ledger), with friends (from
// the social log) and by raising the pet. Worked out again whenever the card is put up, so there
// is nothing to keep in sync.
import { levelOf, type PetState } from "../pet/engine";
import { cofocusMinutes, type SocialEvent } from "./local";

export interface Badge {
  id: string;
  emoji: string;
  group: "research" | "social" | "pet";
}

export const BADGES: Badge[] = [
  { id: "first-submit", emoji: "📮", group: "research" },
  { id: "accepted", emoji: "🎉", group: "research" },
  { id: "focus-100", emoji: "⏱️", group: "research" },
  { id: "journal-30", emoji: "📝", group: "research" },
  { id: "first-friend", emoji: "🤝", group: "social" },
  { id: "visits-10", emoji: "🏡", group: "social" },
  { id: "cofocus-10h", emoji: "📚", group: "social" },
  { id: "hatched", emoji: "🐣", group: "pet" },
  { id: "lv-20", emoji: "⭐", group: "pet" },
  { id: "room-6", emoji: "🏠", group: "pet" },
];

export const badgeById = (id: string) => BADGES.find((b) => b.id === id);

/** The longest run of days with a journal entry (from "journal:YYYY-MM-DD" rewards). */
export function journalStreak(keys: string[]): number {
  const days = [...new Set(keys.filter((k) => /^journal:\d{4}-\d{2}-\d{2}$/.test(k)).map((k) => k.slice(8)))].sort();
  let best = 0;
  let run = 0;
  let prev = 0;
  for (const d of days) {
    const t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
    run = prev && t - prev === 86_400_000 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

export function earnedBadges(s: PetState, log: SocialEvent[], friends: number): string[] {
  const keys = Object.keys(s.awards);
  const count = (prefix: string) => keys.filter((k) => k.startsWith(prefix)).length;
  const got: Record<string, boolean> = {
    "first-submit": count("submit:") > 0,
    accepted: count("accepted:") > 0,
    "focus-100": count("focus:") >= 100,
    "journal-30": journalStreak(keys) >= 30,
    "first-friend": friends > 0 || log.some((e) => e.kind === "friend"),
    "visits-10": log.filter((e) => e.kind === "visit" && e.dir === "out").length >= 10,
    "cofocus-10h": cofocusMinutes(log) >= 600,
    hatched: !!s.hatched,
    "lv-20": levelOf(s.exp) >= 20,
    "room-6": (s.room ?? []).length >= 6,
  };
  return BADGES.filter((b) => got[b.id]).map((b) => b.id);
}
