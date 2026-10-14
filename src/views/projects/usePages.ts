import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { descendants, emptyExperiment, emptyMeeting, fromPage, pagesDir, toPage } from "../../lib/notebook";
import { newId, today } from "../../lib/records";
import type { NotePage } from "../../lib/types";

export interface PagesApi {
  pages: NotePage[];
  /** Project the current pages belong to (null while loading another one). */
  forPid: string | null;
  loaded: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** Save immediately (state updates right away). */
  save: (p: NotePage) => Promise<void>;
  saveMany: (ps: NotePage[]) => Promise<void>;
  create: (init: Partial<NotePage>) => Promise<NotePage>;
  remove: (id: string) => Promise<void>;
}

/** Notebook pages of a project; moves the old single notebook (notes.md) into a first page. */
export function usePages(pid: string | null, firstPageTitle: string): PagesApi {
  const [pages, setPages] = useState<NotePage[]>([]);
  const [forPid, setForPid] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pidRef = useRef(pid);
  pidRef.current = pid;

  const reload = useCallback(async () => {
    const id = pidRef.current;
    if (!id) {
      setPages([]);
      setLoaded(true);
      return;
    }
    try {
      let list = (await api.recordsList(pagesDir(id))).map(toPage);
      if (list.length === 0) {
        const old = (await api.projectNotesRead(id).catch(() => "")).trim();
        if (old) {
          const now = new Date().toISOString();
          const first: NotePage = {
            id: newId("pg"),
            title: firstPageTitle,
            parent: "",
            order: 0,
            icon: "💡",
            status: "",
            type: "page",
            createdAt: now,
            updatedAt: now,
            body: old,
          };
          await api.recordSave(pagesDir(id), fromPage(first));
          await api.projectNotesWrite(id, "");
          list = [first];
        }
      }
      if (pidRef.current === id) {
        setPages(list);
        setForPid(id);
        setError(null);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoaded(true);
    }
  }, [firstPageTitle]);

  useEffect(() => {
    setLoaded(false);
    setPages([]);
    setForPid(null);
    void reload();
  }, [pid, reload]);

  // Synced changes from another computer.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    let timer: number | undefined;
    api
      .onVaultChanged((paths) => {
        const id = pidRef.current;
        if (!id || !paths.some((p) => p.startsWith(`projects/${id}/pages/`))) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void reload(), 600);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [reload]);

  const save = useCallback(async (p: NotePage) => {
    const id = pidRef.current;
    if (!id) return;
    const stamped = { ...p, updatedAt: new Date().toISOString() };
    setPages((ps) => (ps.some((x) => x.id === p.id) ? ps.map((x) => (x.id === p.id ? stamped : x)) : [...ps, stamped]));
    try {
      await api.recordSave(pagesDir(id), fromPage(stamped));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  const saveMany = useCallback(async (list: NotePage[]) => {
    for (const p of list) await save(p);
  }, [save]);

  const create = useCallback(
    async (init: Partial<NotePage>) => {
      const now = new Date().toISOString();
      const siblings = pages.filter((p) => p.parent === (init.parent ?? ""));
      const page: NotePage = {
        id: newId(init.type === "experiment" ? "ex" : init.type === "meeting" ? "mt" : "pg"),
        title: "",
        parent: "",
        order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 10 : 0,
        icon: init.type === "experiment" ? "🧪" : init.type === "meeting" ? "📅" : "",
        status: "",
        type: "page",
        createdAt: now,
        updatedAt: now,
        body: "",
        ...(Object.fromEntries(Object.entries(init).filter(([, v]) => v !== undefined)) as Partial<NotePage>),
      };
      if (page.type === "experiment" && !page.exp) page.exp = emptyExperiment(today());
      if (page.type === "meeting" && !page.meet) page.meet = emptyMeeting(today());
      await save(page);
      return page;
    },
    [pages, save],
  );

  const remove = useCallback(
    async (rootId: string) => {
      const id = pidRef.current;
      if (!id) return;
      const ids = descendants(pages, rootId);
      setPages((ps) => ps.filter((p) => !ids.includes(p.id)));
      for (const x of ids) {
        try {
          await api.recordDelete(pagesDir(id), x);
        } catch (e) {
          setError(errorText(e));
        }
      }
    },
    [pages],
  );

  return { pages, forPid, loaded, error, reload, save, saveMany, create, remove };
}
