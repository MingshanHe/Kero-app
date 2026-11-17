// The nightly part of the pet's harness: once a day it writes yesterday's diary in its own voice
// and tidies up what it knows about you (the "about you" summary is rewritten, lasting moments
// become memories). One small request a day with the pet's model; nothing without AI.
import { runAi } from "../ai";
import { api } from "../api";
import type { Lang } from "../../i18n";
import { diaryPrompt, parseDiary } from "./brain";
import { localDate, type PetProfile, type PetState } from "./engine";
import { diaryFile, loadChat, loadMemory, remember, saveMemory, type MemoryStore } from "./memory";

const LOCK = "kero.pet.diaryLock";
/** The day whose diary was last attempted (one try a day, even if the model got it wrong). */
const TRIED = "kero.pet.diaryTried";

const KIND_TEXT: Record<string, string> = {
  journal: "your owner wrote their journal",
  focus: "a focus session",
  task: "a finished task",
  paper: "a paper read",
  submit: "a paper submitted",
  accepted: "a paper accepted",
  gift: "a gift from a friend",
  visit: "a visit to a friend's home",
  cofocus: "studying together with a friend",
  event: "a pet plaza event finished",
};

/** What happened on `day`, from the research rewards it noted. */
function eventsOf(s: PetState, day: string): string {
  const counts: Record<string, number> = {};
  for (const [key, at] of Object.entries(s.awards)) {
    if (localDate(new Date(at)) !== day) continue;
    const kind = key.split(":")[0];
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  const parts = Object.entries(counts).map(([k, n]) => `${n} × ${KIND_TEXT[k] ?? k}`);
  if (s.hatched && localDate(new Date(s.hatched)) === day) parts.unshift("you hatched from your digital egg today!");
  return parts.join("; ");
}

/**
 * Write yesterday's diary if it isn't written yet (and the pet was around yesterday).
 * Returns the day written, or null. Safe to call often.
 */
export async function writeDiaryIfDue(profile: PetProfile, state: PetState, lang: Lang, now = new Date()): Promise<string | null> {
  if (!state.hatched || state.dead) return null;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const day = localDate(y);
  if (localDate(new Date(state.hatched)) > day) return null;
  const mem = await loadMemory();
  if (mem.diaryDone && mem.diaryDone >= day) return null;
  try {
    if (localStorage.getItem(TRIED) === day) return null;
  } catch {
    /* ignore */
  }
  // One window at a time (the lock expires on its own).
  try {
    const held = Number(localStorage.getItem(LOCK) || 0);
    if (Date.now() - held < 5 * 60_000) return null;
    localStorage.setItem(LOCK, String(Date.now()));
  } catch {
    /* no storage: go ahead */
  }
  try {
    try {
      localStorage.setItem(TRIED, day);
    } catch {
      /* ignore */
    }
    const chat = (await loadChat())
      .filter((l) => localDate(new Date(l.at)) === day)
      .map((l) => `${l.role === "user" ? "Owner" : "You"}: ${l.content}`)
      .join("\n")
      .slice(-6000);
    const raw = await runAi({
      messages: [{ role: "user", content: diaryPrompt(profile, mem, day, chat, eventsOf(state, day), lang, state) }],
      purpose: "pet",
      system: "You are a small digital pet writing in your diary. Follow the requested format exactly.",
    }).promise;
    const d = parseDiary(raw);
    if (!d.diary) return null;
    const month = day.slice(0, 7);
    const before = await api.dataRead(diaryFile(month)).catch(() => "");
    await api.dataWrite(diaryFile(month), `${before.trimEnd()}${before.trim() ? "\n\n" : ""}## ${day}\n\n${d.diary.trim()}\n`);
    let next: MemoryStore = { ...mem, diaryDone: day };
    if (d.about.trim() && !mem.paused) next.about = d.about.trim();
    next = remember(
      next,
      d.memories.map((m) => ({ ...m, source: "diary" as const })),
      now,
    );
    await saveMemory(next);
    return day;
  } finally {
    try {
      localStorage.removeItem(LOCK);
    } catch {
      /* ignore */
    }
  }
}
