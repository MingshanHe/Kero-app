// Mail cache: thread lists and recently read threads, kept in memory and in the app's cache folder on
// this computer (never in the data folder, never synced), so the mail view opens instantly and
// refreshes in the background instead of starting from scratch every time.
import { api } from "./api";
import type { MailMessage, ThreadSummary } from "./types";

export interface CachedList {
  threads: ThreadSummary[];
  pageTokens: Record<string, string>;
  at: number;
}

interface CachedThread {
  messages: MailMessage[];
  /** The thread summary's date / message count when cached: a new reply changes them. */
  date: number;
  count: number;
  at: number;
}

const LISTS_FILE = "mail-lists.json";
const THREADS_FILE = "mail-threads.json";
const MAX_LISTS = 10;
const MAX_LIST_THREADS = 150;
const MAX_THREADS_MEM = 100;
const MAX_THREADS_DISK = 40;
const MAX_THREAD_CHARS = 400_000;

const lists = new Map<string, CachedList>();
/** Insertion order = least recently used first. */
const threads = new Map<string, CachedThread>();
let ready: Promise<void> | null = null;

export const listKey = (account: string | null, folder: string, query: string) => `${account ?? "*"}|${folder}|${query.trim()}`;
const threadKey = (account: string, id: string) => `${account}:${id}`;

function isList(v: unknown): v is CachedList {
  return !!v && typeof v === "object" && Array.isArray((v as CachedList).threads);
}

function isThread(v: unknown): v is CachedThread {
  return !!v && typeof v === "object" && Array.isArray((v as CachedThread).messages);
}

/** Load what earlier sessions left on disk (once). */
export function initMailCache(): Promise<void> {
  ready ??= (async () => {
    try {
      const v = JSON.parse((await api.cacheRead(LISTS_FILE)) || "{}") as Record<string, unknown>;
      for (const [k, e] of Object.entries(v)) if (isList(e) && !lists.has(k)) lists.set(k, { ...e, pageTokens: e.pageTokens ?? {} });
    } catch {
      /* no cache yet */
    }
    try {
      const v = JSON.parse((await api.cacheRead(THREADS_FILE)) || "{}") as Record<string, unknown>;
      for (const [k, e] of Object.entries(v)) if (isThread(e) && !threads.has(k)) threads.set(k, e);
    } catch {
      /* no cache yet */
    }
  })();
  return ready;
}

let timer: number | undefined;
function persistSoon() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void persist(), 1500);
}

async function persist() {
  // Lists: only the plain folders (searches are one-off).
  const ls: Record<string, CachedList> = {};
  for (const [k, e] of lists) if (k.endsWith("|")) ls[k] = e;
  // Threads: the most recently read ones, skipping huge newsletters.
  const ts: Record<string, CachedThread> = {};
  const recent = [...threads.entries()].reverse();
  let n = 0;
  for (const [k, e] of recent) {
    if (n >= MAX_THREADS_DISK) break;
    const size = e.messages.reduce((s, m) => s + (m.html?.length ?? 0) + (m.text?.length ?? 0), 0);
    if (size > MAX_THREAD_CHARS) continue;
    ts[k] = e;
    n++;
  }
  try {
    await api.cacheWrite(LISTS_FILE, JSON.stringify(ls));
    await api.cacheWrite(THREADS_FILE, JSON.stringify(ts));
  } catch {
    /* the cache is only a convenience */
  }
}

export function cachedList(key: string): CachedList | undefined {
  return lists.get(key);
}

export function storeList(key: string, list: ThreadSummary[], pageTokens: Record<string, string>) {
  lists.delete(key);
  lists.set(key, { threads: list.slice(0, MAX_LIST_THREADS), pageTokens, at: Date.now() });
  while (lists.size > MAX_LISTS) lists.delete(lists.keys().next().value as string);
  persistSoon();
}

/** Cached messages of a thread; `fresh` = nothing new arrived since they were cached. */
export function cachedThread(th: ThreadSummary): { messages: MailMessage[]; fresh: boolean } | null {
  const k = threadKey(th.account, th.id);
  const e = threads.get(k);
  if (!e) return null;
  threads.delete(k);
  threads.set(k, e);
  return { messages: e.messages, fresh: e.count === th.count && e.date === th.date };
}

export function storeThread(th: ThreadSummary, messages: MailMessage[]) {
  const k = threadKey(th.account, th.id);
  threads.delete(k);
  threads.set(k, { messages, date: th.date, count: th.count, at: Date.now() });
  while (threads.size > MAX_THREADS_MEM) threads.delete(threads.keys().next().value as string);
  persistSoon();
}

export const hasThread = (th: ThreadSummary) => threads.has(threadKey(th.account, th.id));

const same = (a: ThreadSummary, b: { account: string; id: string }) => a.id === b.id && a.account === b.account;

/** Keep every cached list in step with a change made in the app (read, starred…). */
export function patchCached(th: { account: string; id: string }, patch: Partial<ThreadSummary>) {
  for (const e of lists.values()) e.threads = e.threads.map((x) => (same(x, th) ? { ...x, ...patch } : x));
  persistSoon();
}

/** Archived / trashed: gone from the cached inbox lists. */
export function dropCached(th: { account: string; id: string }) {
  for (const e of lists.values()) e.threads = e.threads.filter((x) => !same(x, th));
  threads.delete(threadKey(th.account, th.id));
  persistSoon();
}

/** Forget accounts that were removed from Kero. */
export function keepAccounts(emails: string[]) {
  const keep = new Set(emails);
  let changed = false;
  for (const [k, e] of lists) {
    const acct = k.split("|")[0];
    if (acct !== "*" && !keep.has(acct)) {
      lists.delete(k);
      changed = true;
      continue;
    }
    const before = e.threads.length;
    e.threads = e.threads.filter((t) => keep.has(t.account));
    changed ||= before !== e.threads.length;
  }
  for (const k of [...threads.keys()]) {
    if (!keep.has(k.slice(0, k.lastIndexOf(":")))) {
      threads.delete(k);
      changed = true;
    }
  }
  if (changed) persistSoon();
}

/** Fetch a few threads ahead of time (one at a time) so opening them is instant. */
export async function prefetchThreads(list: ThreadSummary[], alive: () => boolean, max = 6) {
  const todo = list.filter((th) => {
    const c = cachedThread(th);
    return !c || !c.fresh;
  });
  for (const th of todo.slice(0, max)) {
    if (!alive()) return;
    try {
      storeThread(th, await api.gmailThread(th.account, th.id));
    } catch {
      return; // offline or rate-limited: try again next time
    }
    await new Promise((r) => window.setTimeout(r, 250));
  }
}
