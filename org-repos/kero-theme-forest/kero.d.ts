// The Kero plugin API, version 1 (Kero 1.1.0 and later).
//
// A code plugin runs in a sandboxed frame. It can't use fetch, XMLHttpRequest, localStorage,
// cookies, window.open, alert / confirm, eval or new Function, and it can't load files or
// scripts from anywhere. Everything goes through the global `kero` object below; Kero checks
// every call against kero-plugin.json ("permissions", "network") and what the user allowed.
// Every call returns a Promise; a call that isn't allowed rejects with an Error.

export {};

declare global {
  const kero: Kero;
  interface Window {
    kero: Kero;
  }
}

/** "plan" = planned, "doing" = in progress, "done" = done (failed experiments count as done). */
export type PlanState = "plan" | "doing" | "done";

export interface Kero {
  /** Where and how this frame runs. */
  env: {
    pluginId: string;
    /** "main" (the background script), "view" (a page) or "card" (a Today card). */
    frame: "main" | "view" | "card";
    viewId?: string;
    lang: "zh" | "en" | "ja" | "ko";
    /** Kero's version, e.g. "1.1.0". */
    version: string;
    platform: "macos" | "windows" | "other" | "ios" | "android";
    /** Kero's colours (CSS variables, already applied to :root). */
    theme: Record<string, string>;
  };

  /** Commands appear in Ctrl / ⌘ + K. Register each id listed in contributes.commands (main script only). */
  commands: {
    register(id: string, run: () => void | Promise<void>): Promise<void>;
  };

  /**
   * Things that happen in Kero. Returns a function that stops listening.
   * - "task.created" / "task.done": { projectId, id, title }
   * - "paper.added": { id, title } (from the browser extension)
   * - "focus.end": { minutes, label, projectId }
   * - "day.start": { date: "YYYY-MM-DD" } (first start of a day)
   * - "app.ready": {}
   */
  on(event: "task.created" | "task.done" | "paper.added" | "focus.end" | "day.start" | "app.ready", handler: (data: any) => void): () => void;

  /** The theme changed (light / dark / accent); the variables are already applied. */
  onTheme(handler: (vars: Record<string, string>) => void): void;

  ui: {
    /** A short message at the bottom of the window (prefixed with the plugin's name). */
    toast(text: string): Promise<void>;
    /** Yes / no, asked by Kero. */
    confirm(text: string): Promise<boolean>;
    /** Open one of this plugin's pages (contributes.views). */
    openView(viewId: string): Promise<void>;
    /** A Today card's height in pixels (40–600). */
    setHeight(px: number): Promise<void>;
  };

  /** This plugin's own data (JSON values, 1 MB in all), synced with the data folder. */
  storage: {
    get<T = unknown>(key: string): Promise<T | null>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    keys(): Promise<string[]>;
  };

  /** Values of contributes.settings (edited in Settings → Plugins). */
  settings: {
    get<T = unknown>(key: string): Promise<T | null>;
  };

  /** Settings of type "secret" (kept in the system keychain, never synced). */
  secrets: {
    get(key: string): Promise<string | null>;
  };

  /** Needs "read:projects". */
  projects: {
    list(): Promise<{ id: string; name: string; color: string; description: string; question: string; keywords: string[]; repo: string }[]>;
  };

  tasks: {
    /** Needs "read:projects". */
    list(filter?: { projectId?: string }): Promise<{ projectId: string; id: string; title: string; column: string; state: PlanState; start: string; due: string; doneAt: string; labels: string[] }[]>;
    /** Needs "write:projects". Dates are "YYYY-MM-DD". */
    create(task: { projectId: string; title: string; start?: string; due?: string; labels?: string[]; state?: PlanState }): Promise<{ projectId: string; id: string }>;
    /** Needs "write:projects". */
    update(projectId: string, id: string, patch: { title?: string; start?: string; due?: string; labels?: string[]; state?: PlanState }): Promise<void>;
  };

  /** Needs "read:projects". */
  experiments: {
    list(filter?: { projectId?: string }): Promise<{ projectId: string; id: string; title: string; status: "planned" | "running" | "done" | "failed"; state: PlanState; start: string; end: string; goal: string; result: string }[]>;
  };

  library: {
    /** Needs "read:library". Up to 50 papers matching the words (title, authors, venue, tags, DOI). */
    search(query: string): Promise<Paper[]>;
    /** Needs "read:library". */
    get(id: string): Promise<(Paper & { abstract: string }) | null>;
    /** Needs "write:library". */
    add(paper: { title: string; authors?: string[]; year?: number; venue?: string; doi?: string; url?: string; abstract?: string; tags?: string[] }): Promise<{ id: string }>;
  };

  /** Needs "read:calendar". Times are RFC 3339 (all-day events: "YYYY-MM-DD"). */
  calendar: {
    events(from: string, to: string): Promise<{ title: string; start: string; end: string; allDay: boolean; location: string }[]>;
  };

  /** Needs "read:journal" (shown to the user as sensitive). The day's journal as Markdown. */
  journal: {
    get(date: string): Promise<string>;
  };

  /** Needs "ai". Uses the model the user set for the assistant; at most 50 calls a day. Returns the answer text. */
  ai: {
    chat(input: { messages: { role: "user" | "assistant"; content: string }[]; system?: string }): Promise<string>;
  };

  /**
   * Needs "network", and the host must be listed in "network" in kero-plugin.json.
   * https only, 30 s, 5 MB; redirects only to listed hosts. The body comes back as text.
   */
  net: {
    fetch(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; headers: Record<string, string>; body: string }>;
  };

  /** Needs "pet". The desktop pet says it in a bubble (at most once every 5 minutes; false when skipped). */
  pet: {
    say(text: string): Promise<boolean>;
  };

  /** Messages between this plugin's own frames (main script, pages, cards). */
  bus: {
    post(data: unknown): Promise<void>;
    on(handler: (data: any) => void): void;
  };
}

export interface Paper {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  arxiv: string;
  url: string;
  tags: string[];
  status: string;
  addedAt: string;
}
