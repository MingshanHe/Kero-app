import { createContext, useContext } from "react";
import type { AppInfo, CalEvent, SyncStatus } from "../lib/types";
import type { MobileData, DueItem } from "./data";
import type { MobilePrefs } from "./prefs";

/** What quick capture opens with: "idea", "note", "todo", "event", or the id of a module with its own form ("expenses"). */
export type CaptureKind = string;
export type TabId = "today" | "plan" | "hub" | "me";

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
  goTab: (tab: TabId) => void;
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
