import { createContext, useContext } from "react";
import type { AppInfo, CalEvent, SyncStatus } from "../lib/types";
import type { MobileData, DueItem } from "./data";
import type { MobilePrefs } from "./prefs";

export type CaptureKind = "idea" | "note" | "todo" | "event";
export type TabId = "today" | "calendar" | "todo" | "me";
export type MeScreenId = "journal" | "ideas" | "submissions" | "reminders" | "appearance" | "language" | "google" | "sync" | "license" | "about";

export interface MobileCtx {
  info: AppInfo;
  setInfo: (i: AppInfo) => void;
  prefs: MobilePrefs;
  savePrefs: (p: MobilePrefs) => Promise<void>;
  data: MobileData;
  loading: boolean;
  reload: () => Promise<void>;
  /** Ticked off in this session (key → done), applied over the loaded data. */
  doneKeys: Record<string, boolean>;
  toggleDone: (item: DueItem) => Promise<void>;
  openEvent: (ev: CalEvent) => void;
  openCapture: (kind?: CaptureKind) => void;
  goTab: (tab: TabId, screen?: MeScreenId) => void;
  /** The settings / list screen open in the "Me" tab (null = the tab's root). */
  meScreen: MeScreenId | null;
  setMeScreen: (s: MeScreenId | null) => void;
  sample: boolean;
  setSample: (on: boolean) => void;
  /** Notification permission: "granted" | "denied" | "prompt". */
  permission: string;
  requestPermission: () => Promise<void>;
  scheduled: number;
  /** When this install stops opening (ms; 0 = no limit). */
  expiryMs: number;
  sync: SyncStatus | null;
  runSync: () => Promise<void>;
  dark: boolean;
}

export const Ctx = createContext<MobileCtx | null>(null);

export function useM(): MobileCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("mobile context missing");
  return c;
}
