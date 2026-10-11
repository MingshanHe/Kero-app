// New-paper tracking: subscriptions (keywords, authors, arXiv categories, "cites a library paper")
// checked against arXiv and Semantic Scholar about once a day. Stored in the data folder (feeds/)
// so both computers see the same subscriptions and the same "seen" state.
import { api } from "./api";
import { arxivQuery, arxivSearch, libraryKeys, normTitle, s2Citations, s2Id, type RemotePaper } from "./research";
import type { PaperMeta } from "./types";

export type SubKind = "keyword" | "author" | "category" | "cites";

export interface FeedSub {
  id: string;
  kind: SubKind;
  /** Keyword text, author name, category (cs.LG) or library paper id. */
  query: string;
  label: string;
  createdAt: string;
  paused?: boolean;
}

export type ItemState = "new" | "later" | "dismissed" | "added";

export interface FeedItem extends RemotePaper {
  subs: string[];
  foundAt: string;
  state: ItemState;
  /** Library paper id once added. */
  paperId?: string;
}

export interface FeedState {
  lastRun: string;
  items: FeedItem[];
  errors?: { sub: string; message: string }[];
}

const SUBS = "feeds/subscriptions.json";
const STATE = "feeds/state.json";
const MAX_ITEMS = 400;
export const CHECK_EVERY_H = 20;

export async function loadSubs(): Promise<FeedSub[]> {
  try {
    const v = JSON.parse((await api.dataRead(SUBS)) || "[]");
    return Array.isArray(v) ? v.filter((s) => s && s.id && s.kind && s.query) : [];
  } catch {
    return [];
  }
}

export async function saveSubs(subs: FeedSub[]): Promise<void> {
  await api.dataWrite(SUBS, JSON.stringify(subs, null, 2));
}

export async function loadState(): Promise<FeedState> {
  try {
    const v = JSON.parse((await api.dataRead(STATE)) || "{}") as Partial<FeedState>;
    return { lastRun: v.lastRun ?? "", items: Array.isArray(v.items) ? v.items : [], errors: v.errors ?? [] };
  } catch {
    return { lastRun: "", items: [] };
  }
}

export async function saveState(s: FeedState): Promise<void> {
  await api.dataWrite(STATE, JSON.stringify(s, null, 1));
}

export function isDue(s: FeedState): boolean {
  if (!s.lastRun) return true;
  return Date.now() - new Date(s.lastRun).getTime() > CHECK_EVERY_H * 3600_000;
}

export function newCount(s: FeedState | null): number {
  return s ? s.items.filter((i) => i.state === "new").length : 0;
}

/** Fetch one subscription. Only fairly recent papers are kept. */
async function fetchSub(sub: FeedSub, papers: PaperMeta[]): Promise<RemotePaper[]> {
  if (sub.kind === "cites") {
    const p = papers.find((x) => x.id === sub.query);
    const id = p ? s2Id(p) : null;
    if (!id) throw new Error("no_id");
    const year = new Date().getFullYear();
    return (await s2Citations(id, 100)).filter((r) => !r.year || r.year >= year - 1);
  }
  return arxivSearch(arxivQuery(sub.kind, sub.query), 30);
}

/**
 * Check all subscriptions and merge new papers into the state.
 * `onProgress` reports (done, total). Returns the new state and how many papers were new.
 */
export async function runFeeds(
  subs: FeedSub[],
  papers: PaperMeta[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ state: FeedState; added: number }> {
  const state = await loadState();
  const known = new Map(state.items.map((i) => [i.key, i]));
  const libKeys = new Set(papers.flatMap(libraryKeys));
  const libTitles = new Set(papers.map((p) => normTitle(p.title)).filter((t) => t.length > 12));
  const cutoff = Date.now() - 45 * 86400_000; // first run: don't flood with old papers
  const now = new Date().toISOString();
  const errors: { sub: string; message: string }[] = [];
  let added = 0;
  const active = subs.filter((s) => !s.paused);
  for (let i = 0; i < active.length; i++) {
    const sub = active[i];
    onProgress?.(i, active.length);
    try {
      const found = await fetchSub(sub, papers);
      for (const r of found) {
        if (!r.title) continue;
        const prev = known.get(r.key);
        if (prev) {
          if (!prev.subs.includes(sub.id)) prev.subs.push(sub.id);
          continue;
        }
        if (libKeys.has(r.key) || libTitles.has(normTitle(r.title))) continue;
        if (sub.kind !== "cites" && r.date && new Date(r.date).getTime() < cutoff) continue;
        const item: FeedItem = { ...r, subs: [sub.id], foundAt: now, state: "new" };
        known.set(r.key, item);
        state.items.unshift(item);
        added++;
      }
    } catch (e) {
      errors.push({ sub: sub.id, message: e instanceof Error ? e.message : String(e) });
    }
  }
  onProgress?.(active.length, active.length);
  // Keep the list bounded: drop old dismissed ones first.
  let items = state.items;
  if (items.length > MAX_ITEMS) {
    const keep = items.filter((i) => i.state !== "dismissed");
    items = keep.length > MAX_ITEMS ? keep.slice(0, MAX_ITEMS) : [...keep, ...items.filter((i) => i.state === "dismissed")].slice(0, MAX_ITEMS);
  }
  const next: FeedState = { lastRun: now, items, errors };
  await saveState(next);
  return { state: next, added };
}

export async function setItemState(key: string, st: ItemState, paperId?: string): Promise<FeedState> {
  const s = await loadState();
  s.items = s.items.map((i) => (i.key === key ? { ...i, state: st, ...(paperId ? { paperId } : {}) } : i));
  await saveState(s);
  return s;
}

export async function setManyStates(keys: string[], st: ItemState): Promise<FeedState> {
  const s = await loadState();
  const set = new Set(keys);
  s.items = s.items.map((i) => (set.has(i.key) ? { ...i, state: st } : i));
  await saveState(s);
  return s;
}

/** Check in the background when due; used by the Today page and the library. */
let running: Promise<{ state: FeedState; added: number } | null> | null = null;
export function checkIfDue(papers: () => Promise<PaperMeta[]>): Promise<{ state: FeedState; added: number } | null> {
  if (running) return running;
  running = (async () => {
    const [subs, state] = await Promise.all([loadSubs(), loadState()]);
    if (!subs.length || !isDue(state)) return null;
    return runFeeds(subs, await papers());
  })()
    .catch(() => null)
    .finally(() => {
      setTimeout(() => (running = null), 1000);
    });
  return running;
}
