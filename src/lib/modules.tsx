// The built-in modules and the sidebar layout: their order, groups, separators, pinned projects
// and links, which ones are hidden, and which are turned off.
//
// - Hidden: not in the sidebar (still opens from Ctrl / ⌘ + K), keeps running.
// - Off: not in the sidebar or search, its background work stops (mail checks, the desktop
//   pet, paper tracking), its data stays. Rust reads the off list from `ui.modulesOff`.
//
// The layout lives in the data folder (`ui/sidebar.json`, the same on all your computers), or
// only on this computer when "this computer has its own sidebar" is on.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Briefcase,
  CalendarDays,
  GraduationCap,
  KanbanSquare,
  LayoutDashboard,
  Lightbulb,
  Mail,
  NotebookPen,
  PawPrint,
  Receipt,
  Send,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { api } from "./api";
import { usePrefs } from "./prefs";
import type { ViewId } from "./types";
import type { TKey } from "../i18n";

export type ModuleId = "today" | "journal" | "calendar" | "library" | "mail" | "projects" | "board" | "courses" | "ideas" | "submissions" | "jobs" | "expenses" | "pet";

export interface ModuleDef {
  id: ModuleId;
  label: TKey;
  icon: LucideIcon;
  /** Can be turned off (today can only be hidden). */
  closable: boolean;
  /** What stops while it's off (shown in the settings). */
  stops?: TKey;
  /** Asked before turning it off: what else it affects. */
  affects?: TKey;
  /** Keeps no data of its own (nothing to delete). */
  noData?: boolean;
}

/** In the default order. */
export const MODULES: ModuleDef[] = [
  { id: "today", label: "nav.today", icon: Sun, closable: false, noData: true },
  { id: "journal", label: "nav.journal", icon: NotebookPen, closable: true },
  { id: "calendar", label: "nav.calendar", icon: CalendarDays, closable: true },
  { id: "library", label: "nav.library", icon: BookOpen, closable: true, stops: "mod.stops.library", affects: "mod.affects.library" },
  { id: "mail", label: "nav.mail", icon: Mail, closable: true, stops: "mod.stops.mail" },
  { id: "projects", label: "nav.projects", icon: KanbanSquare, closable: true, affects: "mod.affects.projects" },
  { id: "board", label: "nav.board", icon: LayoutDashboard, closable: true, noData: true },
  { id: "courses", label: "nav.courses", icon: GraduationCap, closable: true },
  { id: "ideas", label: "nav.ideas", icon: Lightbulb, closable: true },
  { id: "submissions", label: "nav.submissions", icon: Send, closable: true },
  { id: "jobs", label: "nav.jobs", icon: Briefcase, closable: true },
  { id: "expenses", label: "nav.expenses", icon: Receipt, closable: true },
  { id: "pet", label: "nav.pet", icon: PawPrint, closable: true, stops: "mod.stops.pet" },
];

const MODULE_IDS = new Set<string>(MODULES.map((m) => m.id));
export const isModuleId = (v: unknown): v is ModuleId => typeof v === "string" && MODULE_IDS.has(v);
export const moduleDef = (id: ModuleId) => MODULES.find((m) => m.id === id)!;

export type NavItem =
  | { kind: "module"; id: ModuleId; hidden?: boolean }
  | { kind: "group"; key: string; title: string; collapsed?: boolean }
  | { kind: "sep"; key: string }
  | { kind: "project"; key: string; projectId: string; title: string; color?: string }
  | { kind: "link"; key: string; title: string; url: string }
  /** A plugin's page. */
  | { kind: "plugin"; key: string; plugin: string; view: string; title: string };

export interface SidebarLayout {
  v: 1;
  items: NavItem[];
  off: ModuleId[];
}

export const LAYOUT_FILE = "ui/sidebar.json";
const CACHE = "kero.sidebarCache";

export function defaultLayout(): SidebarLayout {
  return { v: 1, items: MODULES.map((m) => ({ kind: "module", id: m.id })), off: [] };
}

export const itemKey = (it: NavItem) => (it.kind === "module" ? `m:${it.id}` : it.key);
export const newKey = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** A safe layout from whatever was stored: unknown entries dropped, missing modules put back. */
export function normalize(raw: unknown): SidebarLayout {
  const r = (raw && typeof raw === "object" ? raw : {}) as { items?: unknown; off?: unknown };
  const items: NavItem[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(r.items) ? r.items : []) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    let it: NavItem | null = null;
    if (o.kind === "module" && isModuleId(o.id)) it = { kind: "module", id: o.id, ...(o.hidden === true ? { hidden: true } : {}) };
    else if (o.kind === "group" && str(o.key, 40)) it = { kind: "group", key: str(o.key, 40), title: str(o.title, 40), ...(o.collapsed === true ? { collapsed: true } : {}) };
    else if (o.kind === "sep" && str(o.key, 40)) it = { kind: "sep", key: str(o.key, 40) };
    else if (o.kind === "project" && str(o.key, 40) && str(o.projectId, 80))
      it = { kind: "project", key: str(o.key, 40), projectId: str(o.projectId, 80), title: str(o.title, 80), ...(str(o.color, 20) ? { color: str(o.color, 20) } : {}) };
    else if (o.kind === "plugin" && str(o.key, 40) && /^[a-z][a-z0-9-]{1,49}$/.test(str(o.plugin, 50)) && str(o.view, 50))
      it = { kind: "plugin", key: str(o.key, 40), plugin: str(o.plugin, 50), view: str(o.view, 50), title: str(o.title, 80) };
    else if (o.kind === "link" && str(o.key, 40) && /^(https?:|kero:)/i.test(str(o.url, 2000)))
      it = { kind: "link", key: str(o.key, 40), title: str(o.title, 60), url: str(o.url, 2000) };
    if (!it || seen.has(itemKey(it))) continue;
    seen.add(itemKey(it));
    items.push(it);
  }
  // Modules missing from the stored layout (new in this version): after their default neighbour.
  MODULES.forEach((m, i) => {
    if (seen.has(`m:${m.id}`)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = items.findIndex((it) => it.kind === "module" && it.id === MODULES[j].id);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    items.splice(at, 0, { kind: "module", id: m.id });
    seen.add(`m:${m.id}`);
  });
  const off = (Array.isArray(r.off) ? r.off : []).filter((x): x is ModuleId => isModuleId(x) && moduleDef(x).closable);
  return { v: 1, items, off: [...new Set(off)] };
}

/** Items under a collapsed group are not shown (up to the next group). */
export function visibleItems(layout: SidebarLayout): NavItem[] {
  const out: NavItem[] = [];
  let collapsed = false;
  for (const it of layout.items) {
    if (it.kind === "group") {
      collapsed = !!it.collapsed;
      out.push(it);
      continue;
    }
    if (collapsed) continue;
    if (it.kind === "module" && (it.hidden || layout.off.includes(it.id))) continue;
    out.push(it);
  }
  // No empty-looking separators at the ends or twice in a row.
  return out.filter((it, i) => it.kind !== "sep" || (i > 0 && i < out.length - 1 && out[i - 1].kind !== "sep"));
}

/** Move the item `from` before (or after) `to`. */
export function moveItem(layout: SidebarLayout, from: string, to: string, after: boolean): SidebarLayout {
  if (from === to) return layout;
  const items = [...layout.items];
  const i = items.findIndex((it) => itemKey(it) === from);
  if (i < 0) return layout;
  const [it] = items.splice(i, 1);
  let j = items.findIndex((x) => itemKey(x) === to);
  if (j < 0) return layout;
  if (after) j += 1;
  items.splice(j, 0, it);
  return { ...layout, items };
}

/** The search hit kind → the module it opens in. */
export function moduleOfHit(kind: string): ModuleId {
  if (kind.startsWith("paper")) return "library";
  if (kind === "card" || kind === "project" || kind === "page" || kind === "manuscript") return "projects";
  if (kind === "submission") return "submissions";
  if (kind === "idea") return "ideas";
  return "journal";
}

function readCache(): SidebarLayout | null {
  try {
    const s = localStorage.getItem(CACHE);
    return s ? normalize(JSON.parse(s)) : null;
  } catch {
    return null;
  }
}

function writeCache(l: SidebarLayout) {
  try {
    localStorage.setItem(CACHE, JSON.stringify(l));
  } catch {
    /* ignore */
  }
}

interface LayoutCtx {
  layout: SidebarLayout;
  setLayout: (next: SidebarLayout) => void;
  reset: () => void;
  /** Turned off (not just hidden). */
  isOff: (id: ModuleId | ViewId) => boolean;
  /** In the sidebar right now. */
  isShown: (id: ModuleId) => boolean;
  setOff: (id: ModuleId, off: boolean) => void;
  setHidden: (id: ModuleId, hidden: boolean) => void;
  /** This computer has its own sidebar. */
  local: boolean;
  setLocal: (on: boolean) => void;
  /** The sidebar is in edit mode. */
  editing: boolean;
  setEditing: (on: boolean) => void;
}

const Ctx = createContext<LayoutCtx | null>(null);

export function LayoutProvider({ children, hasData }: { children: ReactNode; hasData: boolean }) {
  const { prefs, setPrefs } = usePrefs();
  const local = prefs.sidebarLocal;
  const [synced, setSynced] = useState<SidebarLayout>(() => readCache() ?? defaultLayout());
  const [editing, setEditing] = useState(false);
  const localLayout = useMemo(() => normalize(prefs.sidebarLayout), [prefs.sidebarLayout]);
  const layout = local ? localLayout : synced;
  const last = useRef("");

  // The synced layout: read now and whenever another computer changed it.
  useEffect(() => {
    if (!hasData) return;
    let alive = true;
    const load = () =>
      api
        .dataRead(LAYOUT_FILE)
        .then((raw) => {
          if (!alive || raw === last.current) return;
          last.current = raw;
          let parsed: unknown = null;
          try {
            parsed = raw.trim() ? JSON.parse(raw) : null;
          } catch {
            return;
          }
          const l = parsed ? normalize(parsed) : defaultLayout();
          setSynced(l);
          writeCache(l);
        })
        .catch(() => {});
    void load();
    let un: (() => void) | undefined;
    void api.onVaultChanged((paths) => paths.some((p) => p === LAYOUT_FILE || p === "ui/") && void load()).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [hasData]);

  // Rust (mail checks, the pet window) reads the off list from the UI prefs.
  const offKey = [...layout.off].sort().join(",");
  useEffect(() => {
    if ([...prefs.modulesOff].sort().join(",") !== offKey) setPrefs({ modulesOff: offKey ? offKey.split(",") : [] });
  }, [offKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const setLayout = useCallback(
    (next: SidebarLayout) => {
      const l = normalize(next);
      if (local) {
        setPrefs({ sidebarLayout: l });
        return;
      }
      setSynced(l);
      writeCache(l);
      const text = `${JSON.stringify(l, null, 2)}\n`;
      last.current = text;
      void api.dataWrite(LAYOUT_FILE, text).catch(() => {});
    },
    [local, setPrefs],
  );

  const value = useMemo<LayoutCtx>(() => {
    const isOff = (id: ModuleId | ViewId) => isModuleId(id) && layout.off.includes(id);
    return {
      layout,
      setLayout,
      reset: () => setLayout({ ...defaultLayout(), off: layout.off }),
      isOff,
      isShown: (id) => !isOff(id) && !layout.items.some((it) => it.kind === "module" && it.id === id && it.hidden),
      setOff: (id, off) => setLayout({ ...layout, off: off ? [...layout.off.filter((x) => x !== id), id] : layout.off.filter((x) => x !== id) }),
      setHidden: (id, hidden) =>
        setLayout({ ...layout, items: layout.items.map((it) => (it.kind === "module" && it.id === id ? { kind: "module", id, ...(hidden ? { hidden: true } : {}) } : it)) }),
      local,
      setLocal: (on) => setPrefs(on ? { sidebarLocal: true, sidebarLayout: synced } : { sidebarLocal: false }),
      editing,
      setEditing,
    };
  }, [layout, setLayout, local, setPrefs, synced, editing]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const fallback: LayoutCtx = {
  layout: defaultLayout(),
  setLayout: () => {},
  reset: () => {},
  isOff: () => false,
  isShown: () => true,
  setOff: () => {},
  setHidden: () => {},
  local: false,
  setLocal: () => {},
  editing: false,
  setEditing: () => {},
};

export const useLayout = () => useContext(Ctx) ?? fallback;

/** The first module in the sidebar that can be opened (when the start page is hidden or off). */
export function firstShown(layout: SidebarLayout): ModuleId {
  for (const it of layout.items) if (it.kind === "module" && !it.hidden && !layout.off.includes(it.id)) return it.id;
  return "today";
}

/** The synced layout without the provider (the iPhone app): which modules to show. */
export function useStoredLayout(): SidebarLayout {
  const [l, setL] = useState<SidebarLayout>(() => readCache() ?? defaultLayout());
  useEffect(() => {
    let alive = true;
    api
      .dataRead(LAYOUT_FILE)
      .then((raw) => {
        if (!alive) return;
        try {
          const next = raw.trim() ? normalize(JSON.parse(raw)) : defaultLayout();
          setL(next);
          writeCache(next);
        } catch {
          /* keep the cached one */
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return l;
}

/** Shown in the layout: not hidden and not turned off. */
export const shownIn = (l: SidebarLayout, id: ModuleId) => !l.off.includes(id) && !l.items.some((it) => it.kind === "module" && it.id === id && it.hidden);
