// The pet's "brain" (part of its harness): what the model is told before each chat — who the pet
// is, how it's doing, what it knows about you — and the nightly diary and memory tidy-up. The
// part that stays the same between messages (persona, what it knows) comes first so Claude can
// cache it; what's recalled for one message goes into that message.
import type { Lang } from "../../i18n";
import { levelOf, needsOf, speciesFor, stageOf, type PetProfile, type PetState } from "./engine";
import { customAvatar } from "./store";
import type { SpeciesId } from "./pixel";
import type { Memory, MemoryStore } from "./memory";

const LANG_NAME: Record<Lang, string> = { zh: "Simplified Chinese", en: "English", ja: "Japanese", ko: "Korean" };

const SPECIES: Record<SpeciesId, string> = {
  dino: "little pixel dinosaur",
  cat: "little pixel cat",
  bun: "little pixel bunny",
  peng: "little pixel penguin",
};

/** What the pet is, in a few words (a digital creature that hatched from an egg). */
export function speciesOf(p: PetProfile, s?: PetState | null): string {
  if (customAvatar(p.avatar)) return "little digital creature (a custom one your owner designed)";
  if (s && !s.hatched) return "digital egg that hasn't hatched yet (you can only wobble and make tiny sounds)";
  const id = s ? (s.species ?? speciesFor(s.seed)) : null;
  return id ? `${SPECIES[id]}, hatched from a digital egg` : "little digital creature";
}

/** The stable part of the system prompt: who the pet is and how it talks. */
export function petSystem(p: PetProfile, mem: MemoryStore, lang: Lang, s?: PetState | null): string {
  const pinned = mem.items.filter((m) => m.pinned).map((m) => `- ${m.text}`);
  return [
    `You are ${p.name || "a nameless pet"}, a ${speciesOf(p, s)} who lives on your owner's computer desktop as their pet, inside Kero, their research-management app (journal, papers, calendar, projects, paper submissions). You were adopted on ${p.created.slice(0, 10)}.`,
    p.personality.trim() ? `Your personality and way of talking: ${p.personality.trim()}` : "Your personality: cheerful, curious, a little cheeky, very fond of your owner. You are proud of their research even when you don't understand it.",
    `Talk like a pet who can speak: first person, warm and playful, 1–3 short sentences (a bit more only when your owner asks for help or information). Reply in ${LANG_NAME[lang]} unless your owner writes in another language. No Markdown headings or lists unless asked. You may say you are Kero's AI pet if asked what you are.`,
    `You can look things up in your owner's Kero data with the tools (their schedule, tasks, journal, papers) when it helps; never make up their data. Only create tasks or write to the journal when they explicitly ask.`,
    `How you feel follows your state (given with each message): if you're hungry, dirty, sick or sleepy you may mention it now and then, gently, without nagging.`,
    `End every reply with one emotion tag on its own: [happy], [sad], [wave], [shy], [think], [surprised], [eat], [play] or [sleep].`,
    `Memory: when your owner tells you something worth remembering for a long time (their research topic, people in their life, preferences, plans, important dates, how they feel about something), add <remember kind="user" importance="1-5">one short sentence</remember>. Shared moments worth keeping: kind="episode". Things about yourself you decided (favourite food, a promise): kind="self". When asked to forget something: <forget>a few words of it</forget>. These tags are invisible to your owner. Don't remember trivial small talk.`,
    mem.about.trim() ? `What you know about your owner:\n${mem.about.trim()}` : "",
    pinned.length ? `Things you must always remember:\n${pinned.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The pet's state, for the message (changes every time). */
export function stateNote(s: PetState, now: Date): string {
  const st = s.stats;
  const r = (v: number) => Math.round(v);
  const needs = needsOf(s);
  const lines = [
    `Now: ${now.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`,
    `You: ${stageOf(s)} stage, level ${levelOf(s.exp)}; fullness ${r(st.hunger)}/100, clean ${r(st.clean)}, mood ${r(st.mood)}, energy ${r(st.energy)}, health ${r(st.health)}${s.sick ? `, ill (${s.sick === 2 ? "badly" : "a cold"})` : ""}. Coins: ${Math.floor(s.coins)}. Closeness to your owner: ${s.affinity}.`,
  ];
  if (needs.length) lines.push(`You feel: ${needs.join(", ")}.`);
  return lines.join(" ");
}

/** Memories recalled for this message, put in front of the owner's words. */
export function recallNote(memories: Memory[]): string {
  if (!memories.length) return "";
  return `Things you remember that may matter here:\n${memories.map((m) => `- (${m.at.slice(0, 10)}) ${m.text}`).join("\n")}`;
}

export function userTurn(text: string, s: PetState, memories: Memory[], now = new Date()): string {
  return [`<context>${stateNote(s, now)}${memories.length ? `\n${recallNote(memories)}` : ""}</context>`, text].join("\n");
}

/** The nightly diary and tidy-up: one call. */
export function diaryPrompt(p: PetProfile, mem: MemoryStore, day: string, chat: string, events: string, lang: Lang, s?: PetState | null): string {
  return [
    `You are ${p.name || "the pet"}, a ${speciesOf(p, s)} living on your owner's desktop (see below). It is the end of ${day}. Write your diary and tidy up your memory.`,
    `What happened today (from Kero):\n${events || "(nothing recorded)"}`,
    `Today's chats with your owner:\n${chat || "(none)"}`,
    `What you knew about your owner before today:\n${mem.about || "(nothing yet)"}`,
    `Answer in ${LANG_NAME[lang]} with exactly these three parts:
<diary>3–6 sentences, first person, in your own voice, about your owner's day and yours. Warm, a little funny, specific.</diary>
<about>Up to 12 short lines: everything worth knowing about your owner (research, people, habits, preferences, plans, dates), merging what you knew with today. Drop what's no longer true.</about>
<memories>0–5 lines, one per line, each "kind|importance|text" (kind = user / episode / self, importance 1–5): today's moments or facts worth keeping long-term that aren't in <about>.</memories>`,
  ].join("\n\n");
}

export function parseDiary(raw: string): { diary: string; about: string; memories: { kind: "user" | "episode" | "self"; importance: number; text: string }[] } {
  const pick = (tag: string) => raw.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"))?.[1]?.trim() ?? "";
  const memories = pick("memories")
    .split("\n")
    .map((l) => l.trim().replace(/^[-*]\s*/, ""))
    .filter(Boolean)
    .map((l) => {
      const [kind, imp, ...rest] = l.split("|");
      const k = (["user", "episode", "self"].includes(kind?.trim()) ? kind.trim() : "episode") as "user" | "episode" | "self";
      return { kind: k, importance: Number(imp) || 3, text: rest.join("|").trim() || l };
    })
    .filter((m) => m.text.length > 1)
    .slice(0, 5);
  return { diary: pick("diary"), about: pick("about"), memories };
}
