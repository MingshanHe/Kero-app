import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { descendants, emptyExperiment, emptyMeeting, fromPage, pagesDir, toPage } from "../../lib/notebook";
import { newId, today } from "../../lib/records";
import type { NotePage } from "../../lib/types";
import { stampExp } from "../../lib/plan";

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
  /** Delete just this record (not what's filed under it). */
  removeOnly: (id: string) => Promise<void>;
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

  // Saves of one page run one after another, in order (the text and then the status a moment later
  // used to race and could leave the older version on disk).
  const queues = useRef(new Map<string, Promise<void>>());
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const save = useCallback(async (page: NotePage) => {
    const id = pidRef.current;
    if (!id) return;
    // An experiment started or finished: note the day (for the timeline).
    const before = pagesRef.current.find((x) => x.id === page.id);
    const p = page.type === "experiment" && page.exp ? { ...page, exp: stampExp(page.exp, before?.exp) } : page;
    const stamped = { ...p, updatedAt: new Date().toISOString() };
    setPages((ps) => (ps.some((x) => x.id === p.id) ? ps.map((x) => (x.id === p.id ? stamped : x)) : [...ps, stamped]));
    const key = `${id}/${p.id}`;
    const prev = queues.current.get(key) ?? Promise.resolve();
    const next = prev.then(async () => {
      try {
        await api.recordSave(pagesDir(id), fromPage(stamped));
      } catch (e) {
        setError(errorText(e));
      }
    });
    queues.current.set(key, next);
    await next;
    if (queues.current.get(key) === next) queues.current.delete(key);
  }, []);

  const saveMany = useCallback(async (list: NotePage[]) => {
    for (const p of list) await save(p);
  }, [save]);

  const create = useCallback(
    async (init: Partial<NotePage>) => {
      const now = new Date().toISOString();
      const type = init.type ?? "page";
      // Siblings as the notebook shows them: same kind, under the same parent of that kind (or top level).
      const shown = (parent: string) => (parent && pages.some((x) => x.id === parent && x.type === type) ? parent : "");
      const group = shown(init.parent ?? "");
      const siblings = pages.filter((p) => p.type === type && shown(p.parent) === group);
      // New pages go last in their section; meetings go first, so the latest is on top.
      const order = !siblings.length
        ? 0
        : type === "meeting"
          ? Math.min(...siblings.map((s) => s.order)) - 10
          : Math.max(...siblings.map((s) => s.order)) + 10;
      const page: NotePage = {
        id: newId(type === "experiment" ? "ex" : type === "meeting" ? "mt" : type === "folder" ? "fd" : "pg"),
        title: "",
        parent: "",
        order,
        icon: type === "experiment" ? "🧪" : type === "meeting" ? "📅" : "",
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

  const removeOnly = useCallback(async (rid: string) => {
    const id = pidRef.current;
    if (!id) return;
    setPages((ps) => ps.filter((p) => p.id !== rid));
    try {
      await api.recordDelete(pagesDir(id), rid);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  return { pages, forPid, loaded, error, reload, save, saveMany, create, remove, removeOnly };
}
