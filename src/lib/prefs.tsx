import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import type { AppInfo, ViewId } from "./types";
import { normLang, type Lang } from "../i18n";
import { setMathMacros } from "../components/editor/math";

export type ThemeId = "system" | "light" | "bright" | "dark" | "midnight";

export interface UiPrefs {
  lang: Lang;
  theme: ThemeId;
  accent: string;
  editorFontSize: number;
  startView: ViewId;
  /** KaTeX macros, one "\\R = \\mathbb{R}" per line. */
  mathMacros: string;
  /** Main navigation shown as icons only. */
  navCollapsed: boolean;
  /** Name / affiliation printed on exported reports. */
  reportName: string;
  reportAffiliation: string;
  /** The browser extension may not connect (Kero Connector off). */
  connectorOff: boolean;
  /** This computer has its own sidebar (otherwise ui/sidebar.json in the data folder). */
  sidebarLocal: boolean;
  /** The sidebar layout when it's this computer's own (see lib/modules). */
  sidebarLayout: unknown;
  /** Modules turned off, copied from the sidebar layout for the backend (mail checks, the pet). */
  modulesOff: string[];
  /** A theme plugin's colours on top of the theme ("" = none). */
  themePack: string;
}

const START_VIEWS: ViewId[] = ["today", "journal", "calendar", "library", "mail", "projects", "board", "courses", "ideas", "submissions", "jobs", "expenses", "pet"];

export const ACCENTS: { id: string; color: string }[] = [
  { id: "green", color: "#2a9d6a" },
  { id: "blue", color: "#3b6fe0" },
  { id: "purple", color: "#7c5ce0" },
  { id: "teal", color: "#1597a5" },
  { id: "orange", color: "#e07a2e" },
  { id: "pink", color: "#d6458f" },
  { id: "graphite", color: "#5f6b7a" },
];

export const THEMES: ThemeId[] = ["system", "light", "bright", "dark", "midnight"];
export const FONT_SIZES = [13, 14, 15, 16, 18];

function guessLang(): Lang {
  const n = (typeof navigator !== "undefined" ? navigator.language : "zh").toLowerCase();
  if (n.startsWith("ja")) return "ja";
  if (n.startsWith("ko")) return "ko";
  if (n.startsWith("en")) return "en";
  return "zh";
}

export function readPrefs(info: AppInfo | null): UiPrefs {
  const u = (info?.ui ?? {}) as Partial<UiPrefs>;
  return {
    lang: u.lang ? normLang(u.lang) : guessLang(),
    theme: THEMES.includes(u.theme as ThemeId) ? (u.theme as ThemeId) : "system",
    accent: typeof u.accent === "string" && /^#[0-9a-f]{6}$/i.test(u.accent) ? u.accent : ACCENTS[0].color,
    editorFontSize: FONT_SIZES.includes(Number(u.editorFontSize)) ? Number(u.editorFontSize) : 15,
    startView: START_VIEWS.includes(u.startView as ViewId) ? (u.startView as ViewId) : "today",
    mathMacros: typeof u.mathMacros === "string" ? u.mathMacros : "",
    navCollapsed: u.navCollapsed === true,
    reportName: typeof u.reportName === "string" ? u.reportName : "",
    reportAffiliation: typeof u.reportAffiliation === "string" ? u.reportAffiliation : "",
    connectorOff: u.connectorOff === true,
    sidebarLocal: u.sidebarLocal === true,
    sidebarLayout: u.sidebarLayout ?? null,
    modulesOff: Array.isArray(u.modulesOff) ? u.modulesOff.filter((x): x is string => typeof x === "string") : [],
    themePack: typeof u.themePack === "string" ? u.themePack : "",
  };
}

function systemDark() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/** Apply theme / accent / font size to <html>. */
export function useApplyAppearance(prefs: UiPrefs) {
  const [sysDark, setSysDark] = useState(systemDark());
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const on = () => setSysDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const theme = prefs.theme === "system" ? (sysDark ? "dark" : "light") : prefs.theme;
    root.dataset.theme = theme;
    root.style.setProperty("--accent", prefs.accent);
    root.style.setProperty("--editor-font-size", `${prefs.editorFontSize}px`);
    root.lang = prefs.lang === "zh" ? "zh-CN" : prefs.lang;
    setMathMacros(prefs.mathMacros);
  }, [prefs, sysDark]);
}

interface PrefsCtx {
  prefs: UiPrefs;
  setPrefs: (patch: Partial<UiPrefs>) => void;
}

const Ctx = createContext<PrefsCtx>({ prefs: readPrefs(null), setPrefs: () => {} });

export function PrefsProvider({
  info,
  onInfo,
  children,
}: {
  info: AppInfo | null;
  onInfo: (i: AppInfo) => void;
  children: (prefs: UiPrefs) => ReactNode;
}) {
  const [prefs, setLocal] = useState<UiPrefs>(() => readPrefs(info));
  useEffect(() => {
    if (info) setLocal(readPrefs(info));
  }, [info?.ui]); // eslint-disable-line react-hooks/exhaustive-deps

  useApplyAppearance(prefs);

  const current = useRef(prefs);
  current.current = prefs;

  const setPrefs = useCallback(
    (patch: Partial<UiPrefs>) => {
      const next = { ...current.current, ...patch };
      current.current = next;
      setLocal(next);
      api
        .setUiPrefs(next as unknown as Record<string, unknown>)
        .then(onInfo)
        .catch(() => {});
    },
    [onInfo],
  );

  return <Ctx.Provider value={{ prefs, setPrefs }}>{children(prefs)}</Ctx.Provider>;
}

export const usePrefs = () => useContext(Ctx);
