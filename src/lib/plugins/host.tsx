// Runs the plugins. Each code plugin's main script lives in a hidden sandboxed frame; its pages and
// Today cards are frames too (PluginFrame). Frames talk to Kero only by messages, and every call is
// checked here against what the plugin declared and the user allowed.
//
// Also here: content packs (themes, pets, project templates), the command list for Ctrl / ⌘ + K,
// events for plugins (task done, paper added, focus ended, a new day), a watchdog, safe mode (after
// a start that hung) and a check that the sandbox really is one on this computer.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, errorText, isMac, isPhone } from "../api";
import { useI18n, type Lang } from "../../i18n";
import { usePrefs } from "../prefs";
import { runAi } from "../ai";
import { showToast } from "../../components/Toast";
import { cardsDir, fromCard, newId, toCard, today as todayStr } from "../records";
import { toPage } from "../notebook";
import { cardState, columnFor, expState, stampCard } from "../plan";
import { onSession } from "../focus";
import type { PluginInfo, ViewId } from "../types";
import { cmpVersion, METHOD_PERMISSION, onPhone, parseManifest, text, type Manifest, type Permission, type Text } from "./manifest";
import { frameDoc, shellDoc, themeSnapshot, type FrameEnv } from "./sdk";

export interface PluginEntry {
  info: PluginInfo;
  manifest: Manifest | null;
  errors: string[];
  /** Why its code isn't running right now (null: running, or nothing to run). */
  blocked: null | "off" | "needsKero" | "permissions" | "safeMode" | "sandbox" | "unresponsive" | "invalid" | "listed";
  /** A newer version in the directory (installed from there). */
  update?: IndexPlugin;
}

/** A plugin in the directory (Kero-Agent/kero-plugins index.json). */
export interface IndexPlugin {
  id: string;
  repo: string;
  kind: string;
  name: Text;
  description: Text;
  author: string;
  tags: string[];
  version: string;
  minKero: string;
  permissions: string[];
  network: string[];
  url: string;
  sha256: string;
  size: number;
  downloads: number;
  publishedAt: string;
}

export interface PluginIndex {
  updatedAt: string;
  plugins: IndexPlugin[];
  blocked: string[];
  blockedVersions: string[];
}

export interface LogLine {
  at: number;
  level: string;
  text: string;
}

interface Frame {
  pluginId: string;
  kind: "main" | "view" | "card";
  viewId?: string;
  onHeight?: (px: number) => void;
}

export interface PluginCommand {
  id: string;
  pluginId: string;
  command: string;
  title: string;
}

interface Ctx {
  entries: PluginEntry[];
  loaded: boolean;
  safeMode: boolean;
  setSafeMode: (on: boolean) => void;
  sandboxBroken: boolean;
  reload: () => Promise<void>;
  /** Turn on (with the permissions the plugin asks for) or off. */
  setEnabled: (id: string, on: boolean) => Promise<void>;
  uninstall: (id: string, deleteData: boolean) => Promise<void>;
  commands: PluginCommand[];
  runCommand: (pluginId: string, command: string) => Promise<void>;
  logs: (pluginId: string) => LogLine[];
  logsVersion: number;
  /** The document of a page or card frame. */
  frameSource: (pluginId: string, kind: "view" | "card", entry: string, viewId?: string) => Promise<string>;
  registerFrame: (win: Window, f: Frame) => void;
  unregisterFrame: (win: Window) => void;
  /** Settings of a plugin (not the secret ones). */
  getSettings: (pluginId: string) => Promise<Record<string, unknown>>;
  setSetting: (pluginId: string, key: string, value: unknown) => Promise<void>;
  /** Where "Open" of a plugin page goes (set by the shell). */
  setNavigator: (go: (v: ViewId) => void) => void;
  /** The plugins' own frames reload (development folder changed). */
  generation: (pluginId: string) => number;
  /** The plugin directory (loaded once a day, or when asked). */
  index: PluginIndex | null;
  indexError: string | null;
  loadIndex: (force: boolean) => Promise<void>;
  /** Install (or update) from the directory. */
  installFromIndex: (p: IndexPlugin) => Promise<void>;
  /** Install a repository's latest plugin.zip (not in the directory). */
  installFromGithub: (repo: string) => Promise<string>;
  autoUpdate: boolean;
  setAutoUpdate: (on: boolean) => void;
}

const C = createContext<Ctx | null>(null);
export const usePlugins = () => useContext(C);

const BOOT = "kero.plugins.booting";

/** Events that tell about your work, and the permission a plugin needs to hear the details. */
const EVENT_PERMISSION: Record<string, Permission> = { "task.created": "read:projects", "task.done": "read:projects", "paper.added": "read:library", "focus.end": "read:projects" };
/** What a plugin without that permission hears instead (nothing that names your work). */
const EVENT_BARE: Record<string, (d: unknown) => unknown> = { "focus.end": (d) => ({ minutes: Number((d as { minutes?: unknown } | null)?.minutes) || 0 }) };
const SAFE = "kero.plugins.safe";
const AI_PER_DAY = 50;
const INDEX_CACHE = "kero.plugins.index";
const AUTO_UPDATE = "kero.plugins.autoUpdate";

/** A short message: the desktop's toast, or the phone's own (mobile/ui.tsx listens for this event). */
const notify = (message: string) => {
  if (isPhone) window.dispatchEvent(new CustomEvent("kero:m-toast", { detail: message }));
  else showToast({ text: message });
};
/** kero.env.platform. The phone first: an iPhone's user agent says "like Mac OS X". */
export const hostPlatform = (): string => (isPhone ? (/Android/i.test(navigator.userAgent) ? "android" : "ios") : isMac ? "macos" : navigator.userAgent.includes("Windows") ? "windows" : "other");
/** On the phone a plugin that says it is not for phones ("mobile": false) does not run. */
const runsHere = (m: Manifest) => !isPhone || onPhone(m);

const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

/** What a plugin asks to be given: its permissions, and each web host it may reach ("net:<host>"). */
export function grantsOf(m: Manifest): string[] {
  return [...m.permissions, ...(m.permissions.includes("network") ? m.network.map((h) => `net:${h.toLowerCase()}`) : [])];
}

/** Running code is allowed: on, valid, new enough Kero, and every permission it asks for was given. */
function blockedOf(info: PluginInfo, m: Manifest | null, version: string, safe: boolean, sandboxBroken: boolean, stopped: Set<string>, index: PluginIndex | null): PluginEntry["blocked"] {
  if (!m) return "invalid";
  // Taken off the directory (harmful): never runs, whatever the source.
  if (index && (index.blocked.includes(info.id) || index.blockedVersions.includes(`${info.id}@${m.version}`))) return "listed";
  if (!info.enabled) return "off";
  if (m.minKero && cmpVersion(version.split("-")[0], m.minKero) < 0) return "needsKero";
  if (grantsOf(m).some((p) => !info.granted.includes(p))) return "permissions";
  if (m.kind !== "code") return null;
  if (safe) return "safeMode";
  if (sandboxBroken) return "sandbox";
  if (stopped.has(info.id)) return "unresponsive";
  return null;
}

// Events for plugins, from anywhere in the app.
type Emitter = (event: string, data: unknown) => void;
let emitter: Emitter | null = null;
export function emitPluginEvent(event: string, data: unknown) {
  emitter?.(event, data);
}

export function PluginProvider({ children, version, hasData }: { children: ReactNode; version: string; hasData: boolean }) {
  const { t, lang } = useI18n();
  const { prefs } = usePrefs();
  const [infos, setInfos] = useState<PluginInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [safeMode, setSafe] = useState(() => lsGet(SAFE) === "1" || lsGet(BOOT) !== null);
  const [sandboxBroken, setSandboxBroken] = useState(false);
  const [stopped, setStopped] = useState<Set<string>>(new Set());
  const [registered, setRegistered] = useState<Set<string>>(new Set());
  const [logsVersion, setLogsVersion] = useState(0);
  const [gens, setGens] = useState<Record<string, number>>({});
  const [index, setIndex] = useState<PluginIndex | null>(() => {
    try {
      const c = JSON.parse(lsGet(INDEX_CACHE) || "null") as { at: number; index: PluginIndex } | null;
      return c?.index ?? null;
    } catch {
      return null;
    }
  });
  const [indexError, setIndexError] = useState<string | null>(null);
  const [autoUpdate, setAuto] = useState(() => lsGet(AUTO_UPDATE) !== "0");
  /** The plugins' own windows (inside their shells), once they've said something. */
  const frames = useRef(new Map<Window, Frame>());
  /** The shell frames Kero created (each holds one plugin frame; see shellDoc). */
  const shells = useRef(new Map<Window, Frame>());
  const logs = useRef(new Map<string, LogLine[]>());
  const subs = useRef(new Map<string, Set<string>>());
  const stores = useRef(new Map<string, Record<string, unknown>>());
  const storeTimers = useRef(new Map<string, number>());
  const nav = useRef<(v: ViewId) => void>(() => {});
  const pending = useRef(new Map<string, { res: () => void; rej: (e: Error) => void; timer: number }>());
  const lastPong = useRef(new Map<string, number>());
  const lastPetSay = useRef(new Map<string, number>());
  const libCache = useRef<{ at: number; list: Awaited<ReturnType<typeof api.libraryList>> } | null>(null);

  const reload = useCallback(async () => {
    if (!hasData) return;
    try {
      setInfos(await api.pluginsList());
    } catch {
      setInfos([]);
    } finally {
      setLoaded(true);
    }
  }, [hasData]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const entries = useMemo<PluginEntry[]>(
    () =>
      infos.map((info) => {
        const { manifest, errors } = parseManifest(info.manifest);
        if (manifest && manifest.id !== info.id) errors.push("id differs from its folder");
        const m = errors.length ? null : manifest;
        const listed = index?.plugins.find((p) => p.id === info.id && p.repo.toLowerCase() === info.repo.toLowerCase());
        const update = m && listed && cmpVersion(listed.version, m.version) > 0 && cmpVersion(version.split("-")[0], listed.minKero || "0.0.0") >= 0 ? listed : undefined;
        return { info, manifest: m, errors, blocked: blockedOf(info, m, version, safeMode, sandboxBroken, stopped, index), update };
      }),
    [infos, version, safeMode, sandboxBroken, stopped, index],
  );
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;

  // Synced from another computer, or a development folder changed.
  useEffect(() => {
    let alive = true;
    const uns: (() => void)[] = [];
    void api.onVaultChanged((paths) => paths.some((p) => p === "plugins/installed.json" || /^plugins\/[^/]+\/kero-plugin\.json$/.test(p)) && void reload()).then((u) => (alive ? uns.push(u) : u()));
    void api
      .onPluginDevChanged((id) => {
        setGens((g) => ({ ...g, [id]: (g[id] ?? 0) + 1 }));
        setRegistered((r) => new Set([...r].filter((x) => !x.startsWith(`${id}:`))));
        void reload();
      })
      .then((u) => (alive ? uns.push(u) : u()));
    return () => {
      alive = false;
      uns.forEach((u) => u());
    };
  }, [reload]);

  // Safe mode after a start that hung: the flag is cleared once plugins ran for a while.
  useEffect(() => {
    if (safeMode || !entries.some((e) => e.manifest?.kind === "code" && !e.blocked)) return;
    lsSet(BOOT, String(Date.now()));
    if (isPhone) {
      // The phone's app is often closed seconds after it opened. Going to the background shows
      // it did not hang (a hung page could not answer the event), and so does a shorter wait.
      const clear = () => lsSet(BOOT, null);
      const onHide = () => {
        if (document.visibilityState === "hidden") clear();
      };
      const timer = window.setTimeout(clear, 6000);
      document.addEventListener("visibilitychange", onHide);
      window.addEventListener("pagehide", clear);
      return () => {
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", onHide);
        window.removeEventListener("pagehide", clear);
      };
    }
    const id = window.setTimeout(() => lsSet(BOOT, null), 20_000);
    return () => window.clearTimeout(id);
  }, [safeMode, entries]);

  const setSafeMode = (on: boolean) => {
    lsSet(SAFE, on ? "1" : null);
    lsSet(BOOT, null);
    setSafe(on);
  };

  // ---------------------------------------------------------------- logs

  const log = useCallback((pluginId: string, level: string, line: string) => {
    const list = logs.current.get(pluginId) ?? [];
    list.push({ at: Date.now(), level, text: line });
    if (list.length > 300) list.splice(0, list.length - 300);
    logs.current.set(pluginId, list);
    setLogsVersion((v) => v + 1);
  }, []);

  // ---------------------------------------------------------------- storage (debounced writes)

  const store = useCallback(async (pluginId: string) => {
    let s = stores.current.get(pluginId);
    if (!s) {
      const raw = await api.pluginStorageRead(pluginId).catch(() => "");
      try {
        s = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        s = {};
      }
      stores.current.set(pluginId, s);
    }
    return s;
  }, []);

  const saveStore = useCallback((pluginId: string) => {
    window.clearTimeout(storeTimers.current.get(pluginId));
    storeTimers.current.set(
      pluginId,
      window.setTimeout(() => {
        const s = stores.current.get(pluginId) ?? {};
        void api.pluginStorageWrite(pluginId, JSON.stringify(s)).catch((e) => log(pluginId, "error", `storage: ${errorText(e)}`));
      }, 300),
    );
  }, [log]);

  const getSettings = useCallback(
    async (pluginId: string) => {
      const m = entriesRef.current.find((e) => e.info.id === pluginId)?.manifest;
      const saved = ((await store(pluginId)).__settings ?? {}) as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const s of m?.contributes.settings ?? []) if (s.type !== "secret") out[s.key] = s.key in saved ? saved[s.key] : s.default ?? (s.type === "boolean" ? false : "");
      return out;
    },
    [store],
  );

  const setSetting = useCallback(
    async (pluginId: string, key: string, value: unknown) => {
      const m = entriesRef.current.find((e) => e.info.id === pluginId)?.manifest;
      const def = m?.contributes.settings.find((s) => s.key === key);
      if (!def) return;
      if (def.type === "secret") {
        await api.pluginSecretSet(pluginId, key, String(value ?? ""));
        return;
      }
      const s = await store(pluginId);
      s.__settings = { ...((s.__settings as Record<string, unknown>) ?? {}), [key]: value };
      saveStore(pluginId);
    },
    [store, saveStore],
  );

  // ---------------------------------------------------------------- the calls plugins make

  const post = (win: Window, msg: Record<string, unknown>) => {
    try {
      win.postMessage({ kero: 1, ...msg }, "*");
    } catch {
      /* the frame is gone */
    }
  };

  const framesOf = (pluginId: string) => [...frames.current.entries()].filter(([, f]) => f.pluginId === pluginId);

  const library = async () => {
    if (!libCache.current || Date.now() - libCache.current.at > 30_000) libCache.current = { at: Date.now(), list: await api.libraryList() };
    return libCache.current.list;
  };
  const paperOut = (p: Awaited<ReturnType<typeof api.libraryList>>[number]) => ({
    id: p.id,
    title: p.title,
    authors: p.authors,
    year: p.year,
    venue: p.venue,
    doi: p.doi,
    arxiv: p.arxiv,
    url: p.url,
    tags: p.tags,
    status: p.status,
    addedAt: p.addedAt,
  });

  const handleCall = async (pluginId: string, src: Window, method: string, args: unknown[]): Promise<unknown> => {
    const entry = entriesRef.current.find((e) => e.info.id === pluginId);
    const m = entry?.manifest;
    if (!entry || !m) throw new Error("plugin not loaded");
    if (!(method in METHOD_PERMISSION)) throw new Error(`unknown call: ${method}`);
    const need = METHOD_PERMISSION[method];
    if (need && !(m.permissions.includes(need) && entry.info.granted.includes(need))) throw new Error(`"${need}" permission needed for ${method}`);
    const a = (i: number) => args[i];
    const name = text(m.name, langRef.current);
    switch (method) {
      case "commands.register": {
        const cid = String(a(0));
        if (!m.contributes.commands.some((c) => c.id === cid)) throw new Error(`command "${cid}" is not in contributes.commands`);
        setRegistered((r) => new Set(r).add(`${pluginId}:${cid}`));
        return null;
      }
      case "events.subscribe": {
        const set = subs.current.get(pluginId) ?? new Set<string>();
        set.add(String(a(0)));
        subs.current.set(pluginId, set);
        return null;
      }
      case "ui.toast":
        notify(`${name}: ${String(a(0)).slice(0, 300)}`);
        return null;
      case "ui.confirm":
        return api.confirm(`${name}\n\n${String(a(0)).slice(0, 1000)}`);
      case "ui.openView": {
        const vid = String(a(0));
        if (!m.contributes.views.some((v) => v.id === vid)) throw new Error(`view "${vid}" is not in contributes.views`);
        nav.current(`plugin:${pluginId}/${vid}` as ViewId);
        return null;
      }
      case "ui.setHeight": {
        const f = frames.current.get(src);
        f?.onHeight?.(Math.max(40, Math.min(600, Number(a(0)) || 0)));
        return null;
      }
      case "storage.get":
        return (await store(pluginId))[String(a(0))] ?? null;
      case "storage.set": {
        const k = String(a(0));
        if (k.startsWith("__")) throw new Error("keys starting with __ are Kero's");
        (await store(pluginId))[k] = a(1);
        saveStore(pluginId);
        return null;
      }
      case "storage.delete":
        delete (await store(pluginId))[String(a(0))];
        saveStore(pluginId);
        return null;
      case "storage.keys":
        return Object.keys(await store(pluginId)).filter((k) => !k.startsWith("__"));
      case "settings.get":
        return (await getSettings(pluginId))[String(a(0))] ?? null;
      case "secrets.get": {
        const key = String(a(0));
        if (!m.contributes.settings.some((s) => s.key === key && s.type === "secret")) throw new Error(`"${key}" is not a secret setting`);
        return api.pluginSecretGet(pluginId, key);
      }
      case "bus.post":
        for (const [w] of framesOf(pluginId)) if (w !== src) post(w, { type: "bus", data: a(0) });
        return null;
      case "projects.list":
        return (await api.projectsList()).filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, color: p.color, description: p.description, question: p.question ?? "", keywords: p.keywords ?? [], repo: p.repo ?? "" }));
      case "tasks.list":
      case "experiments.list": {
        const f = (a(0) ?? {}) as { projectId?: string };
        const [ps, recs] = await Promise.all([api.projectsList(), api.overview()]);
        const byId = new Map(ps.filter((p) => !p.archived).map((p) => [p.id, p]));
        const out: unknown[] = [];
        for (const r of recs) {
          const p = byId.get(r.project);
          if (!p || (f.projectId && f.projectId !== p.id)) continue;
          if (method === "tasks.list" && r.dir === "cards") {
            const c = toCard({ id: r.id, meta: r.meta, body: "" });
            out.push({ projectId: p.id, id: c.id, title: c.title, column: c.column, state: cardState(c, p), start: c.start ?? "", due: c.due, doneAt: c.doneAt ?? "", labels: c.labels });
          } else if (method === "experiments.list" && r.dir === "pages") {
            const pg = toPage({ id: r.id, meta: r.meta, body: "" });
            if (pg.exp) out.push({ projectId: p.id, id: pg.id, title: pg.title, status: pg.exp.status, state: expState(pg.exp), start: pg.exp.date, end: pg.exp.end ?? "", goal: pg.exp.goal, result: pg.exp.result });
          }
        }
        return out;
      }
      case "tasks.create": {
        const x = (a(0) ?? {}) as { projectId?: string; title?: string; due?: string; start?: string; labels?: string[]; state?: "plan" | "doing" | "done" };
        const p = (await api.projectsList()).find((q) => q.id === x.projectId);
        if (!p) throw new Error("no such project");
        const col = columnFor(p, x.state ?? "plan") ?? p.columns[0];
        const now = new Date().toISOString();
        const day = /^\d{4}-\d{2}-\d{2}$/;
        const card = stampCard(
          { id: newId("c"), title: String(x.title ?? "").slice(0, 300) || "(untitled)", column: col?.id ?? "todo", order: Date.now(), due: day.test(x.due ?? "") ? x.due! : "", start: day.test(x.start ?? "") ? x.start : undefined, labels: (x.labels ?? []).map(String).slice(0, 10), papers: [], createdAt: now, updatedAt: now, body: "", source: undefined },
          undefined,
          p,
        );
        await api.recordSave(cardsDir(p.id), fromCard(card));
        return { projectId: p.id, id: card.id };
      }
      case "tasks.update": {
        const pid = String(a(0));
        const id = String(a(1));
        const x = (a(2) ?? {}) as { title?: string; due?: string; start?: string; labels?: string[]; state?: "plan" | "doing" | "done" };
        const p = (await api.projectsList()).find((q) => q.id === pid);
        if (!p) throw new Error("no such project");
        const patch: Record<string, unknown> = {};
        if (typeof x.title === "string") patch.title = x.title.slice(0, 300);
        if (typeof x.due === "string") patch.due = x.due;
        if (typeof x.start === "string") patch.start = x.start || null;
        if (Array.isArray(x.labels)) patch.labels = x.labels.map(String).slice(0, 10);
        if (x.state) {
          const col = columnFor(p, x.state);
          if (!col) throw new Error(`no column for "${x.state}"`);
          patch.column = col.id;
          if (x.state === "done") patch.doneAt = todayStr();
        }
        await api.recordPatch(cardsDir(pid), id, patch);
        return null;
      }
      case "library.search": {
        const q = String(a(0) ?? "").toLowerCase().trim();
        const list = await library();
        return list
          .filter((p) => !q || `${p.title} ${p.authors.join(" ")} ${p.venue} ${p.tags.join(" ")} ${p.doi}`.toLowerCase().includes(q))
          .slice(0, 50)
          .map(paperOut);
      }
      case "library.get": {
        const p = (await library()).find((x) => x.id === String(a(0)));
        return p ? { ...paperOut(p), abstract: p.abstract } : null;
      }
      case "library.add": {
        const x = (a(0) ?? {}) as { title?: string; authors?: string[]; year?: number; venue?: string; doi?: string; url?: string; abstract?: string; tags?: string[] };
        if (!x.title) throw new Error("title is required");
        const now = new Date().toISOString();
        const created = await api.libraryCreate({
          id: "",
          title: String(x.title).slice(0, 500),
          authors: (x.authors ?? []).map(String).slice(0, 100),
          year: typeof x.year === "number" ? x.year : null,
          venue: String(x.venue ?? ""),
          entryType: "article",
          volume: "",
          issue: "",
          pages: "",
          publisher: "",
          doi: String(x.doi ?? ""),
          arxiv: "",
          url: String(x.url ?? ""),
          abstract: String(x.abstract ?? "").slice(0, 10000),
          tags: (x.tags ?? []).map(String).slice(0, 20),
          collections: [] as string[],
          status: "unread",
          favorite: false,
          addedAt: now,
          updatedAt: now,
          pdf: null,
          sha256: "",
          originalName: "",
        });
        libCache.current = null;
        return { id: created.id };
      }
      case "calendar.events": {
        const evs = await api.calendarEvents(String(a(0)), String(a(1)));
        return evs.slice(0, 500).map((e) => ({ title: e.title, start: e.start, end: e.end, allDay: e.allDay, location: e.location ?? "" }));
      }
      case "journal.get":
        return (await api.journalRead(String(a(0)))) ?? "";
      case "ai.chat": {
        const x = (a(0) ?? {}) as { messages?: { role: string; content: string }[]; system?: string };
        const key = `kero.plugins.ai.${pluginId}.${todayStr()}`;
        const used = Number(lsGet(key) || 0);
        if (used >= AI_PER_DAY) throw new Error(`AI limit for today reached (${AI_PER_DAY})`);
        lsSet(key, String(used + 1));
        const messages = (x.messages ?? []).filter((mm) => mm && (mm.role === "user" || mm.role === "assistant")).map((mm) => ({ role: mm.role as "user" | "assistant", content: String(mm.content).slice(0, 50_000) }));
        if (!messages.length) throw new Error("messages are empty");
        return runAi({ messages, purpose: "assistant", system: x.system ? String(x.system).slice(0, 20_000) : undefined }).promise;
      }
      case "net.fetch": {
        const init = (a(1) ?? {}) as { method?: string; headers?: Record<string, string>; body?: string };
        return api.pluginFetch(pluginId, { url: String(a(0)), method: init.method, headers: init.headers, body: typeof init.body === "string" ? init.body : undefined });
      }
      case "pet.say": {
        const last = lastPetSay.current.get(pluginId) ?? 0;
        if (Date.now() - last < 5 * 60_000) return false;
        lastPetSay.current.set(pluginId, Date.now());
        await api.petSay(String(a(0)).slice(0, 140));
        return true;
      }
    }
    throw new Error(`unknown call: ${method}`);
  };
  const handleCallRef = useRef(handleCall);
  handleCallRef.current = handleCall;

  // ---------------------------------------------------------------- messages from frames

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const src = e.source as Window | null;
      if (!src) return;
      const d = e.data as { kero?: number; type?: string; id?: number | string; method?: string; args?: unknown[]; level?: string; text?: string; reach?: Record<string, boolean>; error?: string };
      if (!d || d.kero !== 1) return;
      // A shell saw its plugin frame load a second page (it tried to navigate away): that frame
      // is gone (the shell removed it) and the plugin is stopped.
      const shellFrame = shells.current.get(src);
      if (shellFrame) {
        if (d.type === "navigated") {
          for (const [w, x] of frames.current) if (x === shellFrame) frames.current.delete(w);
          shells.current.delete(src);
          if (shellFrame.kind === "main") setStopped((st) => new Set(st).add(shellFrame.pluginId));
          log(shellFrame.pluginId, "error", "The plugin tried to leave its page; it was stopped.");
        }
        return;
      }
      let f = frames.current.get(src);
      if (!f) {
        // The first message from a plugin frame: find the shell it lives in.
        for (const [shell, sf] of shells.current) {
          let child: Window | null = null;
          try {
            child = shell.frames[0] ?? null;
          } catch {
            child = null;
          }
          if (child && child === src) {
            frames.current.set(src, sf);
            f = sf;
            break;
          }
        }
      }
      if (!f) return;
      if (d.type === "ready") {
        // Checked from here, not taken from the frame's word (any plugin could claim it): a frame
        // whose document Kero can reach is not isolated.
        let reachable = false;
        try {
          reachable = !!src.document;
        } catch {
          reachable = false;
        }
        if (reachable) {
          setSandboxBroken(true);
          log(f.pluginId, "error", "The sandbox is not isolated here; code plugins are stopped.");
        }
        lastPong.current.set(f.pluginId, Date.now());
        if (f.kind === "main") log(f.pluginId, "info", "started");
      } else if (d.type === "log") {
        log(f.pluginId, String(d.level ?? "log"), String(d.text ?? ""));
      } else if (d.type === "pong") {
        lastPong.current.set(f.pluginId, Date.now());
      } else if (d.type === "commandResult") {
        const p = pending.current.get(String(d.id));
        if (p) {
          window.clearTimeout(p.timer);
          pending.current.delete(String(d.id));
          if (d.error) p.rej(new Error(d.error));
          else p.res();
        }
      } else if (d.type === "call" && typeof d.method === "string") {
        const id = d.id;
        handleCallRef
          .current(f.pluginId, src, d.method, Array.isArray(d.args) ? d.args : [])
          .then((value) => post(src, { type: "result", id, value: value === undefined ? null : value }))
          .catch((err) => {
            const msg = errorText(err);
            log(f.pluginId, "error", `${d.method}: ${msg}`);
            post(src, { type: "result", id, error: msg });
          });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [log]);

  // Events for plugins.
  useEffect(() => {
    emitter = (event, data) => {
      for (const [w, f] of frames.current) {
        if (w.closed || !subs.current.get(f.pluginId)?.has(event)) continue;
        // What an event says about your work only goes to plugins allowed to read that.
        const need = EVENT_PERMISSION[event];
        const e = entriesRef.current.find((x) => x.info.id === f.pluginId);
        const allowed = !need || (!!e?.manifest?.permissions.includes(need) && !!e.info.granted.includes(need));
        post(w, { type: "event", event, data: allowed ? data : EVENT_BARE[event]?.(data) ?? {} });
      }
    };
    const un = onSession((s) => emitter?.("focus.end", { minutes: s.minutes, label: s.label, projectId: s.projectId }));
    return () => {
      emitter = null;
      un();
    };
  }, []);

  // The theme follows Kero (light / dark / accent).
  useEffect(() => {
    const send = () => {
      const vars = themeSnapshot();
      for (const [w] of frames.current) post(w, { type: "theme", vars });
    };
    const obs = new MutationObserver(send);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    return () => obs.disconnect();
  }, []);

  // Watchdog: a main script that stops answering is stopped. Pings go to the plugin frame inside
  // each main shell (even one that never said anything yet).
  useEffect(() => {
    let lastTick = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      // The phone stops the app in the background: nobody could answer meanwhile, so count again.
      if (isPhone && now - lastTick > 20_000) for (const k of [...lastPong.current.keys()]) lastPong.current.set(k, now);
      lastTick = now;
      // Frames that were removed (plugin turned off, page closed) are forgotten.
      for (const [w] of frames.current) if (w.closed) frames.current.delete(w);
      for (const [shell, f] of shells.current) {
        if (shell.closed) {
          shells.current.delete(shell);
          continue;
        }
        if (f.kind !== "main") continue;
        const last = lastPong.current.get(f.pluginId) ?? now;
        if (now - last > 25_000) {
          setStopped((s) => new Set(s).add(f.pluginId));
          log(f.pluginId, "error", "Not responding; stopped.");
          notify(t("plg.unresponsive", { name: f.pluginId }));
          lastPong.current.delete(f.pluginId);
          continue;
        }
        let child: Window | null = null;
        try {
          child = shell.frames[0] ?? null;
        } catch {
          child = null;
        }
        if (child) post(child, { type: "ping", id: now });
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [log, t]);

  // The main window tells Kero it's alive while code plugins run: if a plugin freezes it, the
  // next start is in safe mode (see plugins.rs). And if that happened last time, say so now.
  const running = entries.some((e) => e.manifest?.kind === "code" && !e.blocked);
  useEffect(() => {
    // The phone has no second window to watch this one (its own check: the BOOT flag above).
    if (isPhone) return;
    const beat = () => void api.pluginHeartbeat(running).catch(() => {});
    beat();
    const id = window.setInterval(beat, 5000);
    return () => window.clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (isPhone) return;
    void api
      .pluginTakeSafeFlag()
      .then((hung) => {
        if (!hung) return;
        lsSet(SAFE, "1");
        setSafe(true);
        notify(t("plg.safeOn"));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- frames

  const env = useCallback(
    (pluginId: string, frame: string, viewId?: string): FrameEnv => ({
      pluginId,
      frame,
      viewId,
      lang: langRef.current,
      version,
      platform: hostPlatform(),
      theme: themeSnapshot(),
    }),
    [version],
  );

  const frameSource = useCallback(
    async (pluginId: string, kind: "view" | "card", entry: string, viewId?: string) => {
      const code = await api.pluginFile(pluginId, entry);
      return shellDoc(/\.html?$/i.test(entry) ? frameDoc(env(pluginId, kind, viewId), "", { html: code }) : frameDoc(env(pluginId, kind, viewId), code));
    },
    [env],
  );

  /** `win` is the shell's window; the plugin's own window inside it is matched on its first message. */
  const registerFrame = useCallback((win: Window, f: Frame) => {
    if (shells.current.has(win)) return;
    // A reloaded main script replaces the old one.
    if (f.kind === "main") {
      for (const [w, x] of shells.current) if (x.pluginId === f.pluginId && x.kind === "main") shells.current.delete(w);
      for (const [w, x] of frames.current) if (x.pluginId === f.pluginId && x.kind === "main") frames.current.delete(w);
    }
    shells.current.set(win, f);
    if (f.kind === "main") lastPong.current.set(f.pluginId, Date.now());
  }, []);
  const unregisterFrame = useCallback((win: Window) => {
    const f = shells.current.get(win);
    shells.current.delete(win);
    if (f) for (const [w, x] of frames.current) if (x === f) frames.current.delete(w);
  }, []);

  // The main scripts of the code plugins that may run.
  const runnable = entries.filter((e) => e.manifest?.kind === "code" && e.manifest.main && !e.blocked && runsHere(e.manifest));
  const [mainDocs, setMainDocs] = useState<Record<string, string>>({});
  const runKey = runnable.map((e) => `${e.info.id}@${e.manifest!.version}#${gens[e.info.id] ?? 0}`).join(",");
  useEffect(() => {
    let alive = true;
    void Promise.all(
      runnable.map(async (e) => {
        try {
          return [e.info.id, shellDoc(frameDoc(env(e.info.id, "main"), await api.pluginFile(e.info.id, e.manifest!.main!), { body: "" }))] as const;
        } catch (err) {
          log(e.info.id, "error", errorText(err));
          return null;
        }
      }),
    ).then((list) => alive && setMainDocs(Object.fromEntries(list.filter((x): x is readonly [string, string] => !!x))));
    return () => {
      alive = false;
    };
  }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new day, and the app is ready (once the main scripts had a moment).
  useEffect(() => {
    if (!Object.keys(mainDocs).length) return;
    const id = window.setTimeout(() => {
      emitPluginEvent("app.ready", {});
      const day = todayStr();
      if (lsGet("kero.plugins.day") !== day) {
        lsSet("kero.plugins.day", day);
        emitPluginEvent("day.start", { date: day });
      }
    }, 1500);
    return () => window.clearTimeout(id);
  }, [mainDocs]);

  // ---------------------------------------------------------------- themes (content packs)

  const themeCss = useRef<string[]>([]);
  useEffect(() => {
    const id = prefs.themePack;
    const e = entries.find((x) => x.info.id === id && x.manifest?.kind === "theme" && !x.blocked);
    const root = document.documentElement;
    const clear = () => {
      for (const v of themeCss.current) root.style.removeProperty(v);
      themeCss.current = [];
      document.getElementById("kero-theme-pack")?.remove();
    };
    if (!e) {
      clear();
      return;
    }
    let alive = true;
    const apply = async () => {
      const raw = await api.pluginFile(e.info.id, e.manifest!.theme ?? "theme.json").catch(() => "");
      const css = await api.pluginFile(e.info.id, "theme.css").catch(() => "");
      if (!alive) return;
      let parsed: { light?: Record<string, string>; dark?: Record<string, string> } = {};
      try {
        parsed = JSON.parse(raw);
      } catch {
        log(e.info.id, "error", "theme.json is not valid JSON");
      }
      const draw = () => {
        clear();
        const dark = root.dataset.theme === "dark" || root.dataset.theme === "midnight";
        const vars = (dark ? parsed.dark : parsed.light) ?? {};
        for (const [k, v] of Object.entries(vars)) {
          if (!THEME_KEYS.includes(k) || typeof v !== "string" || !SAFE_VALUE.test(v)) continue;
          root.style.setProperty(k, v);
          themeCss.current.push(k);
        }
        if (css.trim()) {
          const st = document.createElement("style");
          st.id = "kero-theme-pack";
          st.textContent = cleanCss(css);
          document.head.appendChild(st);
        }
      };
      draw();
      const obs = new MutationObserver(draw);
      obs.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
      cleanup = () => obs.disconnect();
    };
    let cleanup = () => {};
    void apply();
    return () => {
      alive = false;
      cleanup();
      clear();
    };
  }, [prefs.themePack, entries, log]);

  // ---------------------------------------------------------------- actions

  const setEnabled = useCallback(
    async (id: string, on: boolean) => {
      const e = entriesRef.current.find((x) => x.info.id === id);
      if (!e?.manifest) return;
      await api.pluginSetState(id, on, on ? grantsOf(e.manifest) : e.info.granted);
      if (on) setStopped((s) => new Set([...s].filter((x) => x !== id)));
      await reload();
    },
    [reload],
  );

  const uninstall = useCallback(
    async (id: string, deleteData: boolean) => {
      await api.pluginUninstall(id, deleteData);
      stores.current.delete(id);
      await reload();
    },
    [reload],
  );

  const runCommand = useCallback(
    async (pluginId: string, command: string) => {
      const main = [...frames.current.entries()].find(([, f]) => f.pluginId === pluginId && f.kind === "main");
      if (!main) throw new Error(t("plg.notRunning"));
      const id = `${Date.now()}${Math.random()}`;
      await new Promise<void>((res, rej) => {
        const timer = window.setTimeout(() => {
          pending.current.delete(id);
          rej(new Error(t("plg.timeout")));
        }, 60_000);
        pending.current.set(id, { res, rej, timer });
        post(main[0], { type: "command", id, command });
      });
    },
    [t],
  );

  // ---------------------------------------------------------------- the directory

  const loadIndex = useCallback(async (force: boolean) => {
    try {
      const c = JSON.parse(lsGet(INDEX_CACHE) || "null") as { at: number; index: PluginIndex } | null;
      if (!force && c && Date.now() - c.at < 20 * 3600_000) {
        setIndex(c.index);
        return;
      }
    } catch {
      /* fetch it */
    }
    try {
      const raw = JSON.parse(await api.pluginIndexFetch()) as Partial<PluginIndex>;
      const idx: PluginIndex = {
        updatedAt: String(raw.updatedAt ?? ""),
        plugins: Array.isArray(raw.plugins) ? raw.plugins.filter((p) => p && typeof p.id === "string" && typeof p.repo === "string" && typeof p.url === "string" && /^[0-9a-f]{64}$/.test(String(p.sha256))) : [],
        blocked: Array.isArray(raw.blocked) ? raw.blocked.map(String) : [],
        blockedVersions: Array.isArray(raw.blockedVersions) ? raw.blockedVersions.map(String) : [],
      };
      setIndex(idx);
      setIndexError(null);
      lsSet(INDEX_CACHE, JSON.stringify({ at: Date.now(), index: idx }));
    } catch (e) {
      setIndexError(errorText(e));
    }
  }, []);

  useEffect(() => {
    if (loaded && hasData) void loadIndex(false);
  }, [loaded, hasData, loadIndex]);

  const installFromIndex = useCallback(
    async (p: IndexPlugin) => {
      await api.pluginInstallGithub(p.repo, p.url, p.sha256, p.id);
      setGens((g) => ({ ...g, [p.id]: (g[p.id] ?? 0) + 1 }));
      await reload();
    },
    [reload],
  );

  const installFromGithub = useCallback(
    async (repo: string) => {
      const m = (await api.pluginInstallGithub(repo)) as { id?: string };
      await reload();
      return String(m?.id ?? "");
    },
    [reload],
  );

  const setAutoUpdate = (on: boolean) => {
    lsSet(AUTO_UPDATE, on ? null : "0");
    setAuto(on);
  };

  // Updates from the directory, once the index is in (new permissions are asked for before it runs).
  const updating = useRef(false);
  const tried = useRef(new Set<string>());
  useEffect(() => {
    // Not on the phone: the computer updates the synced folder; there, updating is a tap (the plugin's page).
    if (isPhone || !autoUpdate || updating.current) return;
    // Each version is tried once per session (no loop if a release doesn't match its listing).
    const due = entries.filter((e) => e.update && e.info.source === "installed" && !tried.current.has(`${e.info.id}@${e.update.version}`));
    if (!due.length) return;
    updating.current = true;
    for (const e of due) tried.current.add(`${e.info.id}@${e.update!.version}`);
    void (async () => {
      for (const e of due) {
        try {
          await installFromIndex(e.update!);
          log(e.info.id, "info", `updated to ${e.update!.version}`);
        } catch (err) {
          log(e.info.id, "error", `update failed: ${errorText(err)}`);
        }
      }
      updating.current = false;
    })();
  }, [entries, autoUpdate, installFromIndex, log]);

  const commands = useMemo<PluginCommand[]>(
    () =>
      entries.flatMap((e) =>
        e.manifest && !e.blocked && e.manifest.kind === "code"
          ? e.manifest.contributes.commands.filter((c) => registered.has(`${e.info.id}:${c.id}`)).map((c) => ({ id: `${e.info.id}:${c.id}`, pluginId: e.info.id, command: c.id, title: text(c.title, lang) }))
          : [],
      ),
    [entries, registered, lang],
  );

  const value: Ctx = {
    entries,
    loaded,
    safeMode,
    setSafeMode,
    sandboxBroken,
    reload,
    setEnabled,
    uninstall,
    commands,
    runCommand,
    logs: (id) => logs.current.get(id) ?? [],
    logsVersion,
    frameSource,
    registerFrame,
    unregisterFrame,
    getSettings,
    setSetting,
    setNavigator: (go) => void (nav.current = go),
    generation: (id) => gens[id] ?? 0,
    index,
    indexError,
    loadIndex,
    installFromIndex,
    installFromGithub,
    autoUpdate,
    setAutoUpdate,
  };

  return (
    <C.Provider value={value}>
      {children}
      <div className="plugin-mains" aria-hidden>
        {runnable.map((e) =>
          mainDocs[e.info.id] ? (
            <iframe
              key={`${e.info.id}#${gens[e.info.id] ?? 0}`}
              title={e.info.id}
              sandbox="allow-scripts"
              srcDoc={mainDocs[e.info.id]}
              ref={(el) => {
                const w = el?.contentWindow;
                if (w) registerFrame(w, { pluginId: e.info.id, kind: "main" });
              }}
            />
          ) : null,
        )}
      </div>
    </C.Provider>
  );
}

/** Theme packs may set these (colours, radius); nothing else. */
const THEME_KEYS = ["--bg", "--panel", "--side", "--border", "--border-strong", "--text", "--muted", "--hover", "--accent", "--warn-bg", "--warn-border", "--ok-bg", "--ok-border", "--error-bg", "--error-border", "--error", "--pdf-bg", "--radius"];
const SAFE_VALUE = /^(?!.*(url|image|expression|attr)\s*\()[#a-zA-Z0-9(),.%\s-]{1,60}$/i;

/** Properties a theme's extra CSS may set: colours, radius, shadows. */
const CSS_PROPS = new Set(["color", "background", "background-color", "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-radius", "box-shadow", "outline-color", "caret-color", "accent-color", "text-decoration-color", "fill", "stroke"]);
const CSS_VALUE = /^[#a-zA-Z0-9(),.%\s\/-]{1,160}$/;
const CSS_BAD_WORD = /url|image|src|expression|element|attr|paint|cross-fade|env/i;

/**
 * A theme's extra CSS, rebuilt from what is allowed: plain rules whose declarations are colours,
 * radius and shadows. No escapes, at-rules, attribute selectors, `content`, `display`, or anything
 * that can load a file — whatever doesn't fit is dropped, not "cleaned".
 */
export function cleanCss(css: string): string {
  const src = css.slice(0, 20_000).replace(/\/\*[\s\S]*?\*\//g, "");
  if (/[\\@<]/.test(src)) return "";
  const out: string[] = [];
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    if (!sel || sel.length > 200 || /[[\]"'`]/.test(sel)) continue;
    const decls: string[] = [];
    for (const raw of m[2].split(";")) {
      const at = raw.indexOf(":");
      if (at < 0) continue;
      const prop = raw.slice(0, at).trim().toLowerCase();
      const value = raw.slice(at + 1).trim().replace(/\s*!important$/i, "");
      if (!(CSS_PROPS.has(prop) || THEME_KEYS.includes(prop))) continue;
      if (!CSS_VALUE.test(value) || CSS_BAD_WORD.test(value)) continue;
      decls.push(`${prop}:${value}`);
    }
    if (decls.length) out.push(`${sel}{${decls.join(";")}}`);
  }
  return out.join("\n");
}

/** Permissions as the user reads them. */
export const PERMISSION_LABEL: Record<Permission, `plg.perm.${string}`> = {
  storage: "plg.perm.storage",
  "read:projects": "plg.perm.readProjects",
  "write:projects": "plg.perm.writeProjects",
  "read:library": "plg.perm.readLibrary",
  "write:library": "plg.perm.writeLibrary",
  "read:calendar": "plg.perm.readCalendar",
  "read:journal": "plg.perm.readJournal",
  ai: "plg.perm.ai",
  network: "plg.perm.network",
  pet: "plg.perm.pet",
};
