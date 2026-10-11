import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import type { TFn } from "../i18n";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

interface Options {
  /** Document key, e.g. "2026-10-11" or "2026-W41". */
  docKey: string;
  /** Path relative to the data folder, used to match file-change events. */
  rel: string;
  read: (key: string) => Promise<string | null>;
  template: (key: string) => Promise<string>;
  write: (key: string, content: string) => Promise<void>;
  onSaved?: () => void;
  onVaultChange?: (paths: string[]) => void;
}

export interface VaultDoc {
  key: string;
  content: string;
  /** Bumped whenever the editor must reload `content`. */
  rev: number;
  exists: boolean;
}

const SAVE_DELAY = 700;

/**
 * Loads a Markdown document from the data folder, autosaves edits, and
 * reacts to the file being changed by a cloud-drive sync from another machine.
 */
export function useVaultDoc(opts: Options) {
  const o = useRef(opts);
  o.current = opts;

  const [doc, setDoc] = useState<VaultDoc | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  /** Newer content found on disk while the user had unsaved edits. */
  const [external, setExternal] = useState<string | null>(null);

  const pending = useRef<{ key: string; content: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const lastSaved = useRef(new Map<string, string>());
  const current = useRef<string>("");
  const keyRef = useRef(opts.docKey);
  keyRef.current = opts.docKey;
  /** Key of the document currently shown in the editor. */
  const loadedKey = useRef<string | null>(null);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setStatus("saving");
    try {
      await o.current.write(p.key, p.content);
      lastSaved.current.set(p.key, p.content);
      setStatus(pending.current ? "pending" : "saved");
      setError(null);
      if (p.key === keyRef.current) setDoc((d) => (d && d.key === p.key ? { ...d, exists: true } : d));
      o.current.onSaved?.();
    } catch (e) {
      if (!pending.current) pending.current = p;
      setStatus("error");
      setError(errorText(e));
    }
  }, []);

  const schedule = useCallback(
    (key: string, content: string) => {
      pending.current = { key, content };
      setStatus("pending");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY);
    },
    [flush],
  );

  const load = useCallback(async (key: string) => {
    const disk = await o.current.read(key);
    const content = disk ?? (await o.current.template(key));
    if (keyRef.current !== key) return;
    if (disk !== null) lastSaved.current.set(key, disk);
    current.current = content;
    loadedKey.current = key;
    setExternal(null);
    setDoc((prev) => ({ key, content, exists: disk !== null, rev: (prev?.rev ?? 0) + 1 }));
  }, []);

  // Load on key change (saving the previous document first).
  useEffect(() => {
    let alive = true;
    (async () => {
      await flush();
      if (!alive) return;
      try {
        await load(opts.docKey);
        setStatus("idle");
      } catch (e) {
        setStatus("error");
        setError(errorText(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [opts.docKey, flush, load]);

  // Save on unmount / window close.
  useEffect(() => {
    const onUnload = () => void flush();
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      void flush();
    };
  }, [flush]);

  // React to synced changes from the other computer.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    api
      .onVaultChanged(async (paths) => {
        o.current.onVaultChange?.(paths);
        if (!paths.includes(o.current.rel)) return;
        const key = keyRef.current;
        const disk = await o.current.read(key);
        if (disk === null || keyRef.current !== key) return;
        if (disk === lastSaved.current.get(key) || disk === current.current) return;
        if (pending.current?.key === key) {
          setExternal(disk);
        } else {
          lastSaved.current.set(key, disk);
          current.current = disk;
          setDoc((d) => (d && d.key === key ? { ...d, content: disk, exists: true, rev: d.rev + 1 } : d));
        }
      })
      .then((u) => {
        if (disposed) u();
        else unlisten = u;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const onChange = useCallback(
    (content: string) => {
      // Ignore edits that land while a different document is still loading.
      if (loadedKey.current !== keyRef.current) return;
      current.current = content;
      schedule(keyRef.current, content);
    },
    [schedule],
  );

  /** Replace the content programmatically (and save it). */
  const replaceContent = useCallback(
    (content: string) => {
      current.current = content;
      setDoc((d) => (d ? { ...d, content, rev: d.rev + 1 } : d));
      schedule(keyRef.current, content);
    },
    [schedule],
  );

  const acceptExternal = useCallback(() => {
    if (external === null) return;
    window.clearTimeout(timer.current);
    pending.current = null;
    const key = keyRef.current;
    lastSaved.current.set(key, external);
    current.current = external;
    setDoc((d) => (d ? { ...d, content: external, exists: true, rev: d.rev + 1 } : d));
    setExternal(null);
    setStatus("saved");
  }, [external]);

  const keepMine = useCallback(() => {
    setExternal(null);
    void flush();
  }, [flush]);

  const reload = useCallback(async () => {
    await flush();
    await load(keyRef.current);
  }, [flush, load]);

  return { doc, status, error, external, onChange, replaceContent, acceptExternal, keepMine, reload, flush, current };
}

export function statusLabel(s: SaveStatus, exists: boolean, t: TFn): string {
  switch (s) {
    case "pending":
      return t("save.pending");
    case "saving":
      return t("save.saving");
    case "saved":
      return t("save.saved");
    case "error":
      return t("save.error");
    default:
      return exists ? t("save.synced") : t("save.new");
  }
}
