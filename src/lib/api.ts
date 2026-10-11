import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AppInfo,
  CalEvent,
  CalendarInfo,
  ConflictFile,
  DayDoc,
  NewEvent,
  SearchHit,
} from "./types";
import { mockApi } from "./mock";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);

export type Unlisten = () => void;

export interface Api {
  getAppInfo(): Promise<AppInfo>;
  setDataDir(path: string): Promise<AppInfo>;
  setGoogleClient(clientId: string, clientSecret: string): Promise<AppInfo>;
  setCalendarHidden(key: string, hidden: boolean): Promise<AppInfo>;

  journalRead(date: string): Promise<string | null>;
  journalWrite(date: string, content: string): Promise<void>;
  journalMonth(month: string): Promise<string[]>;
  journalTemplate(date: string): Promise<string>;
  journalRange(start: string, end: string): Promise<DayDoc[]>;
  weeklyRead(key: string): Promise<string | null>;
  weeklyWrite(key: string, content: string): Promise<void>;
  weeklyTemplate(key: string): Promise<string>;

  search(query: string): Promise<SearchHit[]>;
  listConflicts(): Promise<ConflictFile[]>;
  readConflict(rel: string): Promise<string>;
  resolveConflict(rel: string, action: "append" | "discard"): Promise<void>;

  googleAddAccount(): Promise<AppInfo>;
  googleRemoveAccount(email: string): Promise<AppInfo>;
  calendarList(): Promise<CalendarInfo[]>;
  calendarEvents(timeMin: string, timeMax: string): Promise<CalEvent[]>;
  calendarCreateEvent(input: NewEvent): Promise<CalEvent>;

  pickFolder(): Promise<string | null>;
  confirm(message: string): Promise<boolean>;
  revealInFolder(path: string): Promise<void>;
  openUrl(url: string): Promise<void>;
  onVaultChanged(cb: (paths: string[]) => void): Promise<Unlisten>;
  onVaultReady(cb: () => void): Promise<Unlisten>;
}

const tauriApi: Api = {
  getAppInfo: () => invoke("get_app_info"),
  setDataDir: (path) => invoke("set_data_dir", { path }),
  setGoogleClient: (clientId, clientSecret) => invoke("set_google_client", { clientId, clientSecret }),
  setCalendarHidden: (key, hidden) => invoke("set_calendar_hidden", { key, hidden }),

  journalRead: (date) => invoke("journal_read", { date }),
  journalWrite: (date, content) => invoke("journal_write", { date, content }),
  journalMonth: (month) => invoke("journal_month", { month }),
  journalTemplate: (date) => invoke("journal_template", { date }),
  journalRange: (start, end) => invoke("journal_range", { start, end }),
  weeklyRead: (key) => invoke("weekly_read", { key }),
  weeklyWrite: (key, content) => invoke("weekly_write", { key, content }),
  weeklyTemplate: (key) => invoke("weekly_template", { key }),

  search: (query) => invoke("search", { query }),
  listConflicts: () => invoke("list_conflicts"),
  readConflict: (rel) => invoke("read_conflict", { rel }),
  resolveConflict: (rel, action) => invoke("resolve_conflict", { rel, action }),

  googleAddAccount: () => invoke("google_add_account"),
  googleRemoveAccount: (email) => invoke("google_remove_account", { email }),
  calendarList: () => invoke("calendar_list"),
  calendarEvents: (timeMin, timeMax) => invoke("calendar_events", { timeMin, timeMax }),
  calendarCreateEvent: (input) => invoke("calendar_create_event", { input }),

  pickFolder: async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ directory: true, multiple: false, title: "选择 Kero 数据文件夹" });
    return typeof res === "string" ? res : null;
  },
  confirm: async (message) => {
    const { ask } = await import("@tauri-apps/plugin-dialog");
    return ask(message, { title: "Kero", kind: "warning" });
  },
  revealInFolder: async (path) => {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  },
  openUrl: async (url) => {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },
  onVaultChanged: (cb) => listen<string[]>("vault-changed", (e) => cb(e.payload)),
  onVaultReady: (cb) => listen("vault-ready", () => cb()),
};

/** Real backend inside the app; an in-memory mock when opened in a plain browser. */
export const api: Api = isTauri ? tauriApi : mockApi;

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
