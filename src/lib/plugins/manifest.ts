// kero-plugin.json: what a plugin is, what it adds and what it may use.
// The same rules are in plugin-api/kero-plugin.schema.json (used by the plugin directory's checks).
import type { Lang } from "../../i18n";

export const API_VERSION = 1;

export type PluginKind = "code" | "theme" | "pet-pack" | "template";
export const KINDS: PluginKind[] = ["code", "theme", "pet-pack", "template"];

export const PERMISSIONS = ["storage", "read:projects", "write:projects", "read:library", "write:library", "read:calendar", "read:journal", "ai", "network", "pet"] as const;
export type Permission = (typeof PERMISSIONS)[number];
/** Shown in red when asking. */
export const SENSITIVE: Permission[] = ["read:journal", "write:projects", "write:library", "ai", "network"];

/** "Some text" or { zh: "…", en: "…" }. */
export type Text = string | Partial<Record<Lang, string>>;

export interface SettingDef {
  key: string;
  type: "string" | "number" | "boolean" | "select" | "secret";
  label: Text;
  hint?: Text;
  default?: string | number | boolean;
  options?: { value: string; label: Text }[];
}

export interface Contributes {
  commands: { id: string; title: Text }[];
  views: { id: string; title: Text; icon?: string; entry: string }[];
  todayCards: { id: string; title?: Text; entry: string; height?: number }[];
  settings: SettingDef[];
  projectTemplates: { id: string; name: Text; file: string }[];
}

export interface Manifest {
  id: string;
  name: Text;
  version: string;
  minKero?: string;
  kind: PluginKind;
  author: string;
  description: Text;
  repo?: string;
  main?: string;
  permissions: Permission[];
  network: string[];
  contributes: Contributes;
  /** theme: the variables file (default theme.json); pet-pack: the pack file (default pack.json). */
  theme?: string;
  pack?: string;
  /**
   * Whether the plugin is made for the phone too. Not set: a code plugin's pages and Today cards
   * are offered there; false: it stays on the computer. The desktop app does not read it.
   */
  mobile?: boolean;
}

/** A code plugin whose pages, Today cards and scripts are used on the phone. */
export const onPhone = (m: Manifest): boolean => m.kind === "code" && m.mobile !== false;

const ID = /^[a-z][a-z0-9-]{1,49}$/;
const SUB_ID = /^[a-z0-9][a-z0-9._-]{0,49}$/;
const FILE = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._@/-]{1,200}$/;
const HOST = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const isText = (v: unknown): v is Text => typeof v === "string" || (!!v && typeof v === "object" && Object.values(v as object).every((x) => typeof x === "string"));

export function text(t: Text | undefined, lang: Lang): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  return t[lang] ?? t.en ?? t.zh ?? Object.values(t)[0] ?? "";
}

/** Compare "1.2.3" style versions (pre-releases count as lower). */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split("-")[0].split(".").map(Number);
  const pb = b.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return (a.includes("-") ? 0 : 1) - (b.includes("-") ? 0 : 1);
}

/** Read a manifest; anything wrong is listed (and the plugin isn't run). */
export function parseManifest(raw: unknown): { manifest: Manifest | null; errors: string[] } {
  const errors: string[] = [];
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
  if (!ID.test(str("id"))) errors.push("id: lowercase letters, digits and -, 2–50 long, starting with a letter");
  if (!isText(o.name) || !text(o.name as Text, "en")) errors.push("name is missing");
  if (!SEMVER.test(str("version"))) errors.push("version must look like 1.0.0");
  const kind = str("kind") as PluginKind;
  if (!KINDS.includes(kind)) errors.push(`kind must be one of ${KINDS.join(", ")}`);
  if (o.minKero !== undefined && !SEMVER.test(str("minKero"))) errors.push("minKero must look like 1.1.0");
  if (o.mobile !== undefined && typeof o.mobile !== "boolean") errors.push("mobile must be true or false");
  const permissions = Array.isArray(o.permissions) ? (o.permissions as unknown[]) : [];
  for (const p of permissions) if (!PERMISSIONS.includes(p as Permission)) errors.push(`unknown permission: ${String(p)}`);
  const network = Array.isArray(o.network) ? (o.network as unknown[]).map(String) : [];
  for (const h of network) if (!HOST.test(h)) errors.push(`network: "${h}" must be a plain host name like api.example.com`);
  if (network.length && !permissions.includes("network")) errors.push(`network hosts need the "network" permission`);
  if (kind === "code") {
    if (o.main !== undefined && !FILE.test(str("main"))) errors.push("main must be a file in the plugin");
  }
  const c = (o.contributes && typeof o.contributes === "object" ? o.contributes : {}) as Record<string, unknown>;
  const arr = (k: string) => (Array.isArray(c[k]) ? (c[k] as Record<string, unknown>[]) : []);
  const contributes: Contributes = {
    commands: arr("commands").filter((x) => SUB_ID.test(String(x.id)) && isText(x.title)) as Contributes["commands"],
    views: arr("views").filter((x) => SUB_ID.test(String(x.id)) && isText(x.title) && FILE.test(String(x.entry))) as Contributes["views"],
    todayCards: arr("todayCards").filter((x) => SUB_ID.test(String(x.id)) && FILE.test(String(x.entry))) as Contributes["todayCards"],
    settings: arr("settings").filter((x) => /^[A-Za-z0-9_-]{1,60}$/.test(String(x.key)) && ["string", "number", "boolean", "select", "secret"].includes(String(x.type))) as unknown as SettingDef[],
    projectTemplates: arr("projectTemplates").filter((x) => SUB_ID.test(String(x.id)) && isText(x.name) && FILE.test(String(x.file))) as Contributes["projectTemplates"],
  };
  for (const k of ["commands", "views", "todayCards", "settings", "projectTemplates"] as const) {
    if (arr(k).length !== contributes[k].length) errors.push(`contributes.${k}: some entries are malformed`);
  }
  if (kind !== "code" && (contributes.commands.length || contributes.views.length || contributes.todayCards.length)) errors.push("only code plugins can add commands, views and Today cards");
  if (kind === "code" && contributes.commands.length && !str("main")) errors.push("commands need a main script (they are registered there)");
  if (errors.length) return { manifest: null, errors };
  return {
    manifest: {
      id: str("id"),
      name: o.name as Text,
      version: str("version"),
      minKero: str("minKero") || undefined,
      kind,
      author: str("author"),
      description: isText(o.description) ? (o.description as Text) : "",
      repo: str("repo") || undefined,
      main: str("main") || undefined,
      permissions: [...new Set(["storage", ...permissions])] as Permission[],
      network: network.map((h) => h.toLowerCase()),
      contributes,
      theme: str("theme") || undefined,
      pack: str("pack") || undefined,
      mobile: typeof o.mobile === "boolean" ? o.mobile : undefined,
    },
    errors,
  };
}

/** Which permission each call of the plugin API needs (null: always allowed). */
export const METHOD_PERMISSION: Record<string, Permission | null> = {
  "commands.register": null,
  "events.subscribe": null,
  "ui.toast": null,
  "ui.confirm": null,
  "ui.openView": null,
  "ui.setHeight": null,
  "storage.get": null,
  "storage.set": null,
  "storage.delete": null,
  "storage.keys": null,
  "settings.get": null,
  "secrets.get": null,
  "bus.post": null,
  "projects.list": "read:projects",
  "tasks.list": "read:projects",
  "experiments.list": "read:projects",
  "tasks.create": "write:projects",
  "tasks.update": "write:projects",
  "library.search": "read:library",
  "library.get": "read:library",
  "library.add": "write:library",
  "calendar.events": "read:calendar",
  "journal.get": "read:journal",
  "ai.chat": "ai",
  "net.fetch": "network",
  "pet.say": "pet",
};

/** A project template of a template plugin (contributes.projectTemplates[].file). */
export interface ProjectTemplate {
  description: string;
  columns: { id: string; name: string; kind?: "plan" | "doing" | "done" }[];
  cards: { title: string; column: string; labels: string[]; body: string }[];
}

export function parseProjectTemplate(raw: string, lang: Lang): ProjectTemplate {
  const o = JSON.parse(raw) as { description?: Text; columns?: { id?: string; name?: Text; kind?: string }[]; cards?: { title?: Text; column?: string; labels?: string[]; body?: Text }[] };
  const columns = (o.columns ?? [])
    .filter((c) => c && /^[a-z0-9][a-z0-9_-]{0,40}$/.test(String(c.id)))
    .slice(0, 12)
    .map((c) => ({ id: String(c.id), name: text(c.name, lang).slice(0, 60) || String(c.id), ...(c.kind === "plan" || c.kind === "doing" || c.kind === "done" ? { kind: c.kind as "plan" | "doing" | "done" } : {}) }));
  const cards = (o.cards ?? [])
    .slice(0, 100)
    .map((c) => ({ title: text(c.title, lang).slice(0, 300), column: String(c.column ?? ""), labels: (c.labels ?? []).map(String).slice(0, 10), body: text(c.body, lang).slice(0, 20_000) }))
    .filter((c) => c.title);
  return { description: text(o.description, lang).slice(0, 2000), columns, cards };
}
