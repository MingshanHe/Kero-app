// iPhone app settings: language, appearance and reminders. Kept in this
// device's own config (AppInfo.ui.mobile), never synced.
import { useEffect, useState } from "react";
import { realApi } from "../lib/api";
import type { AppInfo } from "../lib/types";
import { normLang, type Lang } from "../i18n";

export type MTheme = "system" | "light" | "dark";

export interface ReminderPrefs {
  /** Google Calendar events, at each event's own alert times. */
  events: boolean;
  /** Calendars ("account|calendarId") turned off / on by hand (holidays and birthdays start off). */
  offCalendars: string[];
  onCalendars: string[];
  classes: boolean;
  /** Minutes before a class starts. */
  classLead: number;
  submissions: boolean;
  /** Assignments, board cards and meeting action items. */
  tasks: boolean;
  morning: boolean;
  morningAt: string;
  evening: boolean;
  eveningAt: string;
  anniversaries: boolean;
}

export interface MobilePrefs {
  lang: Lang;
  theme: MTheme;
  reminders: ReminderPrefs;
  /** The first-run steps (Google, GitHub, notifications) were finished or skipped on this phone. */
  onboarded: boolean;
}

export const DEFAULT_REMINDERS: ReminderPrefs = {
  events: true,
  offCalendars: [],
  onCalendars: [],
  classes: true,
  classLead: 10,
  submissions: true,
  tasks: true,
  morning: true,
  morningAt: "08:00",
  evening: true,
  eveningAt: "21:30",
  anniversaries: true,
};

function guessLang(): Lang {
  const n = (typeof navigator !== "undefined" ? navigator.language : "zh").toLowerCase();
  if (n.startsWith("ja")) return "ja";
  if (n.startsWith("ko")) return "ko";
  if (n.startsWith("en")) return "en";
  return "zh";
}

const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

export function readMobilePrefs(info: AppInfo | null): MobilePrefs {
  const ui = (info?.ui ?? {}) as Record<string, unknown>;
  const m = (ui.mobile ?? {}) as Partial<MobilePrefs>;
  const r = (m.reminders ?? {}) as Partial<ReminderPrefs>;
  const d = DEFAULT_REMINDERS;
  return {
    lang: ui.lang ? normLang(ui.lang) : guessLang(),
    theme: m.theme === "light" || m.theme === "dark" ? m.theme : "system",
    onboarded: m.onboarded === true,
    reminders: {
      events: bool(r.events, d.events),
      offCalendars: Array.isArray(r.offCalendars) ? r.offCalendars.filter((x): x is string => typeof x === "string") : [],
      onCalendars: Array.isArray(r.onCalendars) ? r.onCalendars.filter((x): x is string => typeof x === "string") : [],
      classes: bool(r.classes, d.classes),
      classLead: typeof r.classLead === "number" && r.classLead >= 0 && r.classLead <= 120 ? r.classLead : d.classLead,
      submissions: bool(r.submissions, d.submissions),
      tasks: bool(r.tasks, d.tasks),
      morning: bool(r.morning, d.morning),
      morningAt: hhmm(r.morningAt, d.morningAt),
      evening: bool(r.evening, d.evening),
      eveningAt: hhmm(r.eveningAt, d.eveningAt),
      anniversaries: bool(r.anniversaries, d.anniversaries),
    },
  };
}

/** Save to the real backend even while the sample data is shown. */
export async function saveMobilePrefs(info: AppInfo, next: MobilePrefs): Promise<AppInfo> {
  const ui = (info.ui ?? {}) as Record<string, unknown>;
  return realApi.setUiPrefs({ ...ui, lang: next.lang, mobile: { theme: next.theme, reminders: next.reminders, onboarded: next.onboarded } });
}

// ---------------------------------------------------------------- sample data switch (this device only)

const SAMPLE_KEY = "kero.m.sample";

export function sampleWanted(): boolean {
  try {
    return localStorage.getItem(SAMPLE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSampleWanted(on: boolean) {
  try {
    if (on) localStorage.setItem(SAMPLE_KEY, "1");
    else localStorage.removeItem(SAMPLE_KEY);
  } catch {
    /* private mode */
  }
}

// ---------------------------------------------------------------- appearance

function systemDark() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/** Light / dark like the rest of iOS (or forced), on <html data-theme>. Returns whether dark is on. */
export function useAppearance(theme: MTheme): boolean {
  const [sys, setSys] = useState(systemDark);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const on = () => setSys(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const dark = theme === "dark" || (theme === "system" && sys);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    root.style.colorScheme = dark ? "dark" : "light";
  }, [dark]);
  return dark;
}

/** Holiday and birthday calendars stay quiet unless turned on. */
export function calendarQuiet(key: string, prefs: ReminderPrefs): boolean {
  if (prefs.offCalendars.includes(key)) return true;
  if (prefs.onCalendars.includes(key)) return false;
  return /#holiday@|holiday@group|#contacts@|addressbook#|holidays/i.test(key);
}
