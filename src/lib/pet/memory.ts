// The pet's memory (part of its harness): what it knows about you, what you went through
// together and things about itself. Kept as plain JSON in the data folder (pet/memory.json,
// synced) so you can read, edit, pin and delete every entry in the pet house. Before each chat
// the most relevant entries are recalled on this computer (no extra service).
import { api } from "../api";

export type MemoryKind = "user" | "episode" | "self";

export interface Memory {
  id: string;
  kind: MemoryKind;
  text: string;
  /** 1–5. */
  importance: number;
  at: string;
  pinned?: boolean;
  source?: "chat" | "event" | "diary" | "you";
}

export interface MemoryStore {
  v: 1;
  /** What it knows about you, in a few lines (rewritten each night). */
  about: string;
  items: Memory[];
  /** Day the diary was last written ("YYYY-MM-DD"). */
  diaryDone?: string;
  /** Recording paused ("don't remember this"). */
  paused?: boolean;
}

export const MEMORY_FILE = "pet/memory.json";
export const CHAT_FILE = "pet/chat.json";
export const diaryFile = (month: string) => `pet/diary/${month}.md`;
const MAX_ITEMS = 400;

export const newMemoryId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function emptyMemory(): MemoryStore {
  return { v: 1, about: "", items: [] };
}

export async function loadMemory(): Promise<MemoryStore> {
  const raw = await api.dataRead(MEMORY_FILE).catch(() => "");
  if (!raw.trim()) return emptyMemory();
  try {
    const v = JSON.parse(raw) as Partial<MemoryStore>;
    return {
      v: 1,
      about: typeof v.about === "string" ? v.about : "",
      items: Array.isArray(v.items) ? v.items.filter((m) => m && typeof m.text === "string" && m.text.trim()) : [],
      diaryDone: v.diaryDone,
      paused: !!v.paused,
    };
  } catch {
    return emptyMemory();
  }
}

export async function saveMemory(m: MemoryStore): Promise<void> {
  await api.dataWrite(MEMORY_FILE, JSON.stringify(m, null, 1));
  void api.petNotify().catch(() => {});
}

/** Add memories (near-duplicates of an existing one replace it); keep the store bounded. */
export function remember(store: MemoryStore, items: Omit<Memory, "id" | "at">[], now = new Date()): MemoryStore {
  if (store.paused || !items.length) return store;
  let list = [...store.items];
  for (const it of items) {
    const text = it.text.trim().slice(0, 300);
    if (!text) continue;
    const dup = list.findIndex((m) => similarity(m.text, text) > 0.72);
    const entry: Memory = { id: newMemoryId(), at: now.toISOString(), ...it, text, importance: Math.max(1, Math.min(5, Math.round(it.importance || 3))) };
    if (dup >= 0) list[dup] = { ...list[dup], text, importance: Math.max(list[dup].importance, entry.importance), at: entry.at };
    else list.push(entry);
  }
  if (list.length > MAX_ITEMS) {
    // Drop the least important, oldest unpinned ones.
    const keep = [...list].sort((a, b) => score(b, now) - score(a, now)).slice(0, MAX_ITEMS);
    const ids = new Set(keep.map((m) => m.id));
    list = list.filter((m) => ids.has(m.id) || m.pinned);
  }
  return { ...store, items: list };
}

/** Remove memories that mention all the words of `what`. */
export function forget(store: MemoryStore, what: string): MemoryStore {
  const keys = tokens(what);
  if (!keys.size) return store;
  return { ...store, items: store.items.filter((m) => m.pinned || ![...keys].every((k) => tokens(m.text).has(k))) };
}

function score(m: Memory, now: Date): number {
  const days = Math.max(0, (now.getTime() - new Date(m.at).getTime()) / 86400e3);
  return m.importance * 2 + (m.pinned ? 100 : 0) + 3 / (1 + days / 14);
}

/** Words (latin) and character pairs (Chinese, Japanese, Korean) of a text. */
export function tokens(s: string): Set<string> {
  const out = new Set<string>();
  const lower = s.toLowerCase();
  for (const w of lower.match(/[a-z0-9]{2,}/g) ?? []) out.add(w);
  const cjk = lower.replace(/[^぀-ヿ㐀-鿿가-힯]/g, " ");
  for (const run of cjk.split(/\s+/)) {
    if (run.length === 1) out.add(run);
    for (let i = 0; i + 1 < run.length; i++) out.add(run.slice(i, i + 2));
  }
  return out;
}

function similarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return a.trim() === b.trim() ? 1 : 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / Math.min(A.size, B.size);
}

/** The memories to bring up for a message: relevant ones, important ones, recent ones, pinned ones. */
export function recall(store: MemoryStore, query: string, n = 12, now = new Date()): Memory[] {
  const q = tokens(query);
  const ranked = store.items.map((m) => {
    const t = tokens(m.text);
    let hit = 0;
    for (const x of q) if (t.has(x)) hit++;
    const rel = q.size ? hit / Math.sqrt(q.size * Math.max(1, t.size)) : 0;
    return { m, s: rel * 10 + score(m, now) };
  });
  ranked.sort((a, b) => b.s - a.s);
  const pinned = store.items.filter((m) => m.pinned);
  const out = [...pinned];
  for (const { m } of ranked) {
    if (out.length >= n + pinned.length) break;
    if (!m.pinned) out.push(m);
  }
  return out;
}

// ---------------------------------------------------------------- what the model writes back

export interface Parsed {
  /** The words to show (tags removed). */
  text: string;
  emote: string | null;
  remember: Omit<Memory, "id" | "at">[];
  forget: string[];
}

const EMOTES = ["happy", "sad", "wave", "eat", "sleep", "play", "shy", "think", "surprised"];

/** Pull [emote] and <remember>/<forget> tags out of the pet's reply. */
export function parseReply(raw: string): Parsed {
  const rem: Omit<Memory, "id" | "at">[] = [];
  const fg: string[] = [];
  let text = raw.replace(/<remember(?:\s+kind="(user|episode|self)")?(?:\s+importance="(\d)")?\s*>([\s\S]*?)<\/remember>/gi, (_, kind, imp, body) => {
    rem.push({ kind: (kind as MemoryKind) || "user", importance: Number(imp) || 3, text: String(body).trim(), source: "chat" });
    return "";
  });
  text = text.replace(/<forget>([\s\S]*?)<\/forget>/gi, (_, body) => {
    fg.push(String(body).trim());
    return "";
  });
  let emote: string | null = null;
  text = text.replace(/\[(\w+)\]/g, (m, w: string) => {
    const k = w.toLowerCase();
    if (EMOTES.includes(k)) {
      emote = emote ?? k;
      return "";
    }
    return m;
  });
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), emote, remember: rem, forget: fg };
}

// ---------------------------------------------------------------- short-term memory: the chat

export interface ChatLine {
  role: "user" | "assistant";
  content: string;
  at: string;
}

export async function loadChat(): Promise<ChatLine[]> {
  const raw = await api.dataRead(CHAT_FILE).catch(() => "");
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.content === "string") : [];
  } catch {
    return [];
  }
}

export async function saveChat(lines: ChatLine[]): Promise<void> {
  await api.dataWrite(CHAT_FILE, JSON.stringify(lines.slice(-60), null, 1));
}
