// Events without a time yet (v0.18): things to do that aren't scheduled — kept by Kero in
// calendar/undated.json (synced), shown in the calendar's summary, given a time when you're ready
// (then they become a normal calendar event and leave this list).
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

export interface UndatedItem {
  id: string;
  title: string;
  /** Calendar category id. */
  cat?: string;
  location?: string;
  notes?: string;
  done?: boolean;
  doneAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UndatedStore {
  version: 1;
  items: UndatedItem[];
}

export const UNDATED_FILE = "calendar/undated.json";
export const newUndatedId = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function parseUndated(raw: string): UndatedStore {
  if (!raw.trim()) return { version: 1, items: [] };
  try {
    const v = JSON.parse(raw) as Partial<UndatedStore>;
    return { version: 1, items: Array.isArray(v.items) ? v.items.filter((x) => x && typeof x.id === "string" && typeof x.title === "string") : [] };
  } catch {
    return { version: 1, items: [] };
  }
}

export async function loadUndated(): Promise<UndatedStore> {
  return parseUndated(await api.dataRead(UNDATED_FILE).catch(() => ""));
}

/** The list, kept in sync with the data folder and other views of this window. */
export function useUndated() {
  const [store, setStore] = useState<UndatedStore>({ version: 1, items: [] });
  const [loaded, setLoaded] = useState(false);
  const ref = useRef(store);
  ref.current = store;

  const reload = useCallback(() => {
    void loadUndated().then((s) => {
      setStore(s);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    reload();
    let un: (() => void) | undefined;
    let alive = true;
    void api.onVaultChanged((paths) => paths.includes(UNDATED_FILE) && reload()).then((u) => (alive ? (un = u) : u()));
    window.addEventListener("kero:undated-changed", reload);
    return () => {
      alive = false;
      un?.();
      window.removeEventListener("kero:undated-changed", reload);
    };
  }, [reload]);

  const write = useCallback(async (items: UndatedItem[]) => {
    const next: UndatedStore = { version: 1, items };
    setStore(next);
    ref.current = next;
    await api.dataWrite(UNDATED_FILE, JSON.stringify(next, null, 1));
    window.dispatchEvent(new Event("kero:undated-changed"));
  }, []);

  const add = useCallback(
    async (p: Omit<UndatedItem, "id" | "createdAt" | "updatedAt">) => {
      const now = new Date().toISOString();
      const item: UndatedItem = { ...p, id: newUndatedId(), createdAt: now, updatedAt: now };
      await write([item, ...ref.current.items]);
      return item;
    },
    [write],
  );

  const patch = useCallback(
    async (id: string, p: Partial<UndatedItem>) => {
      const now = new Date().toISOString();
      await write(ref.current.items.map((x) => (x.id === id ? { ...x, ...p, updatedAt: now } : x)));
    },
    [write],
  );

  const remove = useCallback(async (id: string) => write(ref.current.items.filter((x) => x.id !== id)), [write]);

  return { items: store.items, loaded, add, patch, remove, write };
}
