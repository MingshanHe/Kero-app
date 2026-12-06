// Data for the phone's module pages: load once, show what was loaded last time
// at once, and load again when the data folder changes (a sync, a save).
//
//   const { data, loading, error, reload } = useLoad("expenses", loadExpenses);
//
// `key` names the data; two pages with the same key share it.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";

const cache = new Map<string, unknown>();
let version = 0;
const subs = new Set<() => void>();

/** Everything is stale (the sample data was switched, a sync brought files in). */
export function invalidateAll(clear = false) {
  if (clear) cache.clear();
  version++;
  subs.forEach((f) => f());
}

/** One key is stale (after a save on another page). */
export function invalidate(prefix: string) {
  for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
  version++;
  subs.forEach((f) => f());
}

let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  let timer: number | undefined;
  void api
    .onVaultChanged(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => invalidateAll(), 1200);
    })
    .catch(() => {});
}

export interface Loaded<T> {
  data: T | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
  /** Replace the loaded value (after a local edit), without loading again. */
  set: (v: T) => void;
}

export function useLoad<T>(key: string, load: () => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | undefined>(() => cache.get(key) as T | undefined);
  const [loading, setLoading] = useState(!cache.has(key));
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(version);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    watch();
    const on = () => setTick(version);
    subs.add(on);
    return () => {
      subs.delete(on);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    if (cache.has(key)) setData(cache.get(key) as T);
    else setLoading(true);
    loader
      .current()
      .then((v) => {
        cache.set(key, v);
        if (!alive) return;
        setData(v);
        setError(null);
      })
      .catch((e) => alive && setError(errorText(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [key, tick]);
  const reload = useCallback(() => {
    version++;
    setTick(version);
  }, []);
  const set = useCallback(
    (v: T) => {
      cache.set(key, v);
      setData(v);
    },
    [key],
  );
  return { data, loading, error, reload, set };
}
