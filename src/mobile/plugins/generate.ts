// "Make a plugin" on the phone: the owner says what they want, the AI writes a small
// code plugin (kero-plugin.json and its scripts), and this file checks the answer
// before anything is shown or installed.
//
// What the AI is told about the plugin API is derived from lib/plugins/sdk.ts (the
// `kero` object inside a frame) and the template's kero.d.ts / AGENTS.md. Whatever the
// AI writes still runs in the same sandbox as any plugin, with only the permissions
// the owner turned on.
import { runAi, type AiRun } from "../../lib/ai";
import type { ChatMessage } from "../../lib/types";
import { parseManifest, PERMISSIONS, SENSITIVE, type Manifest, type Permission } from "../../lib/plugins/manifest";

export interface GenFile {
  path: string;
  content: string;
}

/** A generated plugin, checked, not installed yet. */
export interface Draft {
  /** With every permission the plugin asks for (the owner chooses among them before installing). */
  manifest: Manifest;
  /** kero-plugin.json as it will be written (before the owner's choice of permissions). */
  raw: Record<string, unknown>;
  files: GenFile[];
}

/** A plugin made here before, to be changed. */
export interface Base {
  raw: Record<string, unknown>;
  files: GenFile[];
  /** Not installed yet (a draft being changed again): its version stays. */
  fresh?: boolean;
}

const MAX_FILES = 6;
const MAX_FILE = 60_000;
const MAX_TOTAL = 150_000;
const MAX_REQUEST = 2000;
/** Plugins made on the phone are named my-…: they never collide with one from the directory. */
export const MY_PREFIX = "my-";
/** As the backend takes them (plugin_save_files): plain relative names, nothing hidden, not in data/ (the plugin's own data). */
const PATH = /^(?!data\/)(?!.*\.\.)([A-Za-z0-9_-][A-Za-z0-9._-]*\/){0,4}[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export const SYSTEM = `You write small plugins for Kero (a research workbench app) that run in its iPhone app.
Answer with ONE JSON object and nothing else - no Markdown fences, no explanations:

{"manifest": { ...kero-plugin.json... }, "files": [{"path": "views/card.js", "content": "..."}]}

THE MANIFEST
{
  "id": "short-name",                        lowercase letters, digits and "-", starts with a letter
  "name": {"zh": "...", "en": "..."},
  "version": "0.1.0",
  "kind": "code",
  "mobile": true,
  "description": {"zh": "...", "en": "..."}, one sentence
  "permissions": [],                         only what the code really calls (see the API); do not list "storage", it is always given
  "network": [],                             exact https host names, only together with the "network" permission
  "contributes": {
    "todayCards": [{"id": "card", "title": {"zh": "...", "en": "..."}, "entry": "views/card.js", "height": 120}],
    "views": [{"id": "page", "title": {"zh": "...", "en": "..."}, "entry": "views/page.js"}]
  }
}
A todayCard is a small card on the Today page (height 40-600 px). A view is a full page. Give one todayCard, or one view, or one of each - whatever fits the request. No "main" script, no commands, no settings.

THE FILES
Every entry is one plain JavaScript file (ES2020; no import/export, no modules, no JSX, no TypeScript, no libraries). It runs in a sandboxed frame whose page already holds <div id="app"></div>, Kero's styles and the global object "kero". Render into document.getElementById("app"). Wrap the code in an async function that is called at once.
In the sandbox these do NOT work: fetch, XMLHttpRequest, WebSocket, localStorage, sessionStorage, indexedDB, cookies, window.open, alert, confirm, prompt, eval, new Function, scripts / images / fonts from URLs, links and forms that navigate, changing location. Images: inline SVG or data: URLs only.

THE kero API - nothing else exists. Every call returns a Promise; a call that is not allowed rejects with an Error: catch it and show a readable message, never leave the frame blank.
Always available:
  kero.env                    {pluginId, frame: "view" | "card", viewId, lang: "zh" | "en" | "ja" | "ko", version, platform: "ios", theme}
  kero.storage.get(key)       this plugin's own JSON data, synced between the phone and the computer; null when not set
  kero.storage.set(key, value) / kero.storage.delete(key) / kero.storage.keys()      keys must not start with "__"
  kero.ui.toast(text)         a short message
  kero.ui.confirm(text)       a yes / no question, resolves true or false
  kero.ui.setHeight(px)       a Today card sets its own height (40-600)
  kero.ui.openView(viewId)    open this plugin's page (from its card)
  kero.bus.post(data) / kero.bus.on(fn)      messages between this plugin's own frames (the page tells the card it changed)
  kero.onTheme(fn)            the colours changed (they are already applied)
With a permission:
  "read:projects"   kero.projects.list() -> [{id, name, color, description, question, keywords, repo}]
                    kero.tasks.list({projectId?}) -> [{projectId, id, title, column, state: "plan" | "doing" | "done", start, due, doneAt, labels}]
                    kero.experiments.list({projectId?}) -> [{projectId, id, title, status, state, start, end, goal, result}]
  "write:projects"  kero.tasks.create({projectId, title, start?, due?, labels?, state?}) -> {projectId, id}      dates are "YYYY-MM-DD"
                    kero.tasks.update(projectId, id, {title?, start?, due?, labels?, state?})
  "read:library"    kero.library.search(words) -> up to 50 of [{id, title, authors, year, venue, doi, arxiv, url, tags, status, addedAt}]
                    kero.library.get(id) -> the same with "abstract", or null
  "write:library"   kero.library.add({title, authors?, year?, venue?, doi?, url?, abstract?, tags?}) -> {id}
  "read:calendar"   kero.calendar.events(from, to) -> [{title, start, end, allDay, location}]      RFC 3339 times; all-day events "YYYY-MM-DD"
  "read:journal"    kero.journal.get("YYYY-MM-DD") -> that day's journal as Markdown (private)
  "ai"              kero.ai.chat({messages: [{role: "user" | "assistant", content}], system?}) -> the answer text (the owner's own AI, 50 calls a day)
  "network"         kero.net.fetch(url, {method?, headers?, body?}) -> {status, headers, body}      https only, only hosts listed in "network"; body is text
  "pet"             kero.pet.say(text) -> true or false

LOOK - it runs on a phone, about 340 px wide; a Today card sits inside a small white card.
- Colours only through the CSS variables set on :root: --bg --panel --border --text --muted --hover --accent --accent-soft --error. Never fixed colours, so light and dark mode both work.
- Styles already loaded: button (and button.primary), input, select, textarea, .card, .row (a flex line with a gap), .list, .muted, .small, .tag, .error, table.
- Touch targets at least 40 px high, text at least 13 px, nothing that needs hover, nothing wider than the frame. A card: one or two lines and one or two buttons.
- Texts in the language of kero.env.lang: write zh and en, fall back to en.
- Escape everything that comes from data or from the user before it goes into innerHTML.
- Keep state in kero.storage: read it at the start, write it after each change. For things counted per day, keep the local date ("YYYY-MM-DD") with the value.

RULES
- Use only kero.storage unless the request cannot be done without more. Ask for the fewest permissions; never "network", "write:projects", "write:library", "ai" or "read:journal" unless the request clearly needs it.
- If the request needs something this API cannot do, build the closest thing that works and say so in "description".
- Small: at most 3 files, each under 30 kB.
- The JSON must be valid: escape quotes, backslashes and line breaks inside "content".`;

/** The answer could not be used (the AI is told why and asked again once). */
export class GenError extends Error {}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);

/** my-<name>, not taken by an installed plugin. */
function freshId(wanted: string, taken: string[]): string {
  let core = slug(wanted);
  if (core.startsWith(MY_PREFIX)) core = core.slice(MY_PREFIX.length);
  core = core.replace(/^-+/, "") || "plugin";
  let id = `${MY_PREFIX}${core}`;
  for (let n = 2; taken.includes(id); n++) id = `${MY_PREFIX}${core}-${n}`;
  return id;
}

/** "0.1.0" → "0.1.1" */
function nextVersion(v: unknown): string {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(typeof v === "string" ? v : "");
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : "0.1.0";
}

function parseAnswer(answer: string): unknown {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new GenError("there is no JSON object in the answer");
  try {
    return JSON.parse(answer.slice(start, end + 1));
  } catch (e) {
    throw new GenError(`the JSON does not parse (${e instanceof Error ? e.message : String(e)})`);
  }
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * The AI's answer as a plugin that may be shown: a code plugin for the phone with pages and Today
 * cards only, its id ours (my-…, or the one being changed), every named file there, nothing
 * oversized. Throws GenError with what is wrong.
 */
export function checkAnswer(answer: string, opts: { taken: string[]; base?: Base }): Draft {
  const o = obj(parseAnswer(answer));
  const m = obj(o.manifest);
  if (!Object.keys(m).length) throw new GenError('"manifest" is missing');

  const files: GenFile[] = [];
  let total = 0;
  for (const raw of list(o.files)) {
    const f = obj(raw);
    const path = String(f.path ?? "").replace(/^\.?\//, "");
    // The manifest is written here, from what was checked.
    if (path.toLowerCase() === "kero-plugin.json") continue;
    if (path.length > 120 || !PATH.test(path) || !/\.(js|html?)$/i.test(path)) throw new GenError(`file "${path}": only .js or .html files with a plain relative path`);
    if (typeof f.content !== "string" || !f.content.trim()) throw new GenError(`file "${path}" has no content`);
    if (f.content.length > MAX_FILE) throw new GenError(`file "${path}" is too big (keep each file under 30 kB)`);
    if (files.some((x) => x.path.toLowerCase() === path.toLowerCase())) continue;
    total += f.content.length;
    files.push({ path, content: f.content });
  }
  if (!files.length) throw new GenError('"files" is missing or empty');
  if (files.length > MAX_FILES || total > MAX_TOTAL) throw new GenError("the plugin is too big: at most 3 small files");

  const c = obj(m.contributes);
  const views = list(c.views).slice(0, 2);
  const todayCards = list(c.todayCards)
    .slice(0, 2)
    .map((x) => {
      const card = obj(x);
      const h = Number(card.height);
      return { ...card, height: Number.isFinite(h) ? Math.max(40, Math.min(600, Math.round(h))) : 120 };
    });
  if (!views.length && !todayCards.length) throw new GenError('"contributes" needs one todayCard or one view');

  const permissions = [...new Set(list(m.permissions).filter((p): p is Permission => PERMISSIONS.includes(p as Permission) && p !== "storage"))];
  const network = permissions.includes("network") ? list(m.network).map((h) => String(h).toLowerCase()) : [];
  if (permissions.includes("network") && !network.length) throw new GenError('the "network" permission needs the host names in "network"');

  const base = opts.base;
  const raw: Record<string, unknown> = {
    id: base ? String(base.raw.id) : freshId(String(m.id ?? ""), opts.taken),
    name: m.name,
    version: !base ? "0.1.0" : base.fresh && typeof base.raw.version === "string" ? base.raw.version : nextVersion(base.raw.version),
    kind: "code",
    mobile: true,
    author: base && typeof base.raw.author === "string" ? base.raw.author : "",
    description: m.description ?? "",
    permissions,
    network,
    contributes: { views, todayCards },
  };
  const { manifest, errors } = parseManifest(raw);
  if (!manifest) throw new GenError(`kero-plugin.json: ${errors.join("; ")}`);
  for (const e of [...manifest.contributes.views, ...manifest.contributes.todayCards]) {
    if (!files.some((f) => f.path === e.entry)) throw new GenError(`"${e.entry}" is named in the manifest but is not in "files"`);
  }
  return { manifest, raw, files };
}

/** The permissions a draft asks for beyond its own storage. */
export const askedBy = (d: Draft): Permission[] => d.manifest.permissions.filter((p) => p !== "storage");

/** Allowed without a second look: reading that is not private. The rest is off until the owner turns it on. */
export const onByDefault = (p: Permission) => !SENSITIVE.includes(p);

/** kero-plugin.json with only the permissions the owner allowed. */
export function manifestFor(d: Draft, allowed: Permission[]): Record<string, unknown> {
  const permissions = askedBy(d).filter((p) => allowed.includes(p));
  return { ...d.raw, permissions, network: permissions.includes("network") ? d.manifest.network : [] };
}

export interface GenRun {
  promise: Promise<Draft>;
  cancel: () => void;
}

/**
 * Ask the AI for the plugin. An answer that cannot be used (bad JSON, cut off, a missing file,
 * too big) is sent back once with the reason. `onProgress`: how many characters were written.
 */
export function generate(opts: { request: string; taken: string[]; base?: Base; onProgress?: (chars: number) => void }): GenRun {
  const request = opts.request.trim().slice(0, MAX_REQUEST);
  const first = opts.base
    ? `This is the plugin as it is now:\n\n${JSON.stringify({ manifest: opts.base.raw, files: opts.base.files })}\n\nChange it like this:\n${request}\n\nAnswer with the whole plugin again in the same JSON format (every file, changed or not). Keep its id.`
    : `Make this plugin:\n${request}`;
  const messages: ChatMessage[] = [{ role: "user", content: first }];
  let run: AiRun | null = null;
  let cancelled = false;

  const promise = (async () => {
    for (let attempt = 0; ; attempt++) {
      const r = runAi({ messages, system: SYSTEM, purpose: "assistant", onDelta: (full) => opts.onProgress?.(full.length) });
      run = r;
      const answer = await r.promise;
      if (cancelled) throw new GenError("cancelled");
      try {
        if (r.stopped() === "length") throw new GenError("the answer was cut off before the end: make the plugin smaller");
        return checkAnswer(answer, { taken: opts.taken, base: opts.base });
      } catch (e) {
        if (!(e instanceof GenError) || attempt > 0) throw e;
        // Once more, with what was wrong (the cut or broken answer is only quoted in part).
        messages.push({ role: "assistant", content: answer.slice(0, 6000) }, { role: "user", content: `That answer could not be used: ${e.message}. Answer again with the complete JSON object only.` });
        opts.onProgress?.(0);
      }
    }
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      run?.cancel();
    },
  };
}
