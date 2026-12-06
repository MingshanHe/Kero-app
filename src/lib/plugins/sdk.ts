// What runs inside a plugin's sandboxed frame before its own code: the `kero` object (every call
// is a message to Kero, which checks it), console forwarding, and Kero's look (colours + a few
// styles). The frame has no same-origin access, no network (CSP connect-src 'none'), no eval.
import { isPhone } from "../api";

/** Kero's colour variables, copied into the frame so plugins look at home in light and dark. */
export const THEME_VARS = ["--bg", "--panel", "--side", "--border", "--border-strong", "--text", "--muted", "--hover", "--accent", "--accent-soft", "--accent-strong", "--error", "--error-bg", "--ok-bg", "--warn-bg", "--radius", "--font", "--mono"];

/** The phone has its own palette (mobile/kero.css): the same names are filled from it. */
const PHONE_VARS: Record<string, string> = {
  "--bg": "--bg",
  "--panel": "--card",
  "--side": "--card2",
  "--border": "--sep",
  "--border-strong": "--label3",
  "--text": "--label",
  "--muted": "--label2",
  "--hover": "--fill2",
  "--accent": "--tint",
  "--accent-soft": "--tint-soft",
  "--accent-strong": "--tint",
  "--error": "--red",
  "--error-bg": "--red-soft",
  "--ok-bg": "--tint-soft",
  "--warn-bg": "--orange-soft",
  "--font": "--sans",
};
const PHONE_FIXED: Record<string, string> = { "--radius": "12px", "--mono": "ui-monospace, Menlo, monospace" };

export function themeSnapshot(): Record<string, string> {
  const cs = getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  if (isPhone) {
    for (const v of THEME_VARS) out[v] = PHONE_FIXED[v] ?? cs.getPropertyValue(PHONE_VARS[v] ?? v).trim();
    out["--color-scheme"] = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    return out;
  }
  for (const v of THEME_VARS) out[v] = cs.getPropertyValue(v).trim();
  out["--color-scheme"] = document.documentElement.dataset.theme === "dark" || document.documentElement.dataset.theme === "midnight" ? "dark" : "light";
  return out;
}

/** A small set of styles (kero-ui.css): buttons, inputs, cards, lists. */
export const KERO_UI_CSS = `
:root{color-scheme:var(--color-scheme,light)}
*{box-sizing:border-box}
html,body{margin:0;background:var(--panel);color:var(--text);font:14px/1.5 var(--font,system-ui,sans-serif)}
body:not(.card-frame){padding:20px 24px}
body.card-frame{background:transparent}
a{color:var(--accent-strong)}
h1{font-size:20px;margin:0 0 12px}h2{font-size:16px;margin:16px 0 8px}h3{font-size:14px;margin:12px 0 6px}
p{margin:0 0 8px}
.muted{color:var(--muted)}.small{font-size:12px}
button,.btn{font:inherit;font-size:13px;border:1px solid var(--border-strong);background:var(--panel);color:var(--text);border-radius:7px;padding:5px 11px;cursor:pointer}
button:hover,.btn:hover{background:var(--hover)}
button.primary,.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
button:disabled{opacity:.5;cursor:default}
input,select,textarea{font:inherit;font-size:13px;border:1px solid var(--border-strong);background:var(--bg);color:var(--text);border-radius:7px;padding:5px 8px}
input:focus,select:focus,textarea:focus{outline:2px solid var(--accent-soft);border-color:var(--accent)}
.card{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px 16px;margin-bottom:12px}
.row{display:flex;align-items:center;gap:8px}
.list{display:flex;flex-direction:column}
.list>*{padding:7px 2px;border-top:1px solid var(--border)}
.list>*:first-child{border-top:none}
.tag{font-size:11px;background:var(--hover);border-radius:5px;padding:1px 6px}
.error{color:var(--error)}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--border);padding:6px 8px;text-align:left;font-size:13px}
`;

/** On the phone, after KERO_UI_CSS: a page on the paper background, finger-sized controls, 16px inputs (no zoom on focus). */
const PHONE_UI_CSS = `
html,body{font-size:16px;-webkit-text-size-adjust:100%}
*{-webkit-tap-highlight-color:transparent}
html:has(body:not(.card-frame)){background:var(--bg)}
body:not(.card-frame){padding:16px;min-height:100vh;background:var(--bg)}
h1{font-size:22px}h2{font-size:18px}h3{font-size:16px}
.small{font-size:13px}
button,.btn{font-size:15px;min-height:40px;padding:8px 16px;border-radius:999px}
input,select,textarea{font-size:16px;min-height:40px;padding:8px 10px;border-radius:10px;max-width:100%}
input[type=checkbox],input[type=radio]{min-height:0;width:20px;height:20px}
.card{border:0;border-radius:16px}
.list>*{padding:11px 2px}
.tag{font-size:12px}
td,th{font-size:14px}
`;

/** The `kero` object inside the frame. `__KERO_ENV__` is replaced with the frame's details. */
const SDK = String.raw`(function(){
"use strict";
// WebRTC can reach the network past the CSP: not in plugins (no frame can bring it back either).
["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCSessionDescription", "RTCIceCandidate", "RTCRtpSender", "RTCRtpReceiver"].forEach(function(k){
  try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }); } catch (e) {}
});
var ENV = __KERO_ENV__;
var pending = new Map(), seq = 0, commands = new Map(), events = new Map(), bus = [], themeFns = [];
function post(m){ m.kero = 1; top.postMessage(m, "*"); }
function call(method){ var args = Array.prototype.slice.call(arguments, 1); return new Promise(function(res, rej){ var id = ++seq; pending.set(id, {res: res, rej: rej}); post({type: "call", id: id, method: method, args: args}); }); }
function applyTheme(vars){ var r = document.documentElement; for (var k in vars) r.style.setProperty(k, vars[k]); themeFns.forEach(function(f){ try { f(vars); } catch (e) { console.error(e); } }); }
function show(x){ if (typeof x === "string") return x; if (x instanceof Error) return x.stack || x.message; try { return JSON.stringify(x); } catch (e) { return String(x); } }
["log", "info", "warn", "error"].forEach(function(level){ var orig = console[level]; console[level] = function(){ var a = Array.prototype.slice.call(arguments); try { post({type: "log", level: level, text: a.map(show).join(" ").slice(0, 4000)}); } catch (e) {} if (orig) orig.apply(console, a); }; });
window.addEventListener("error", function(e){ post({type: "log", level: "error", text: (e.message || "error") + (e.filename ? " (" + e.lineno + ":" + e.colno + ")" : "")}); });
window.addEventListener("unhandledrejection", function(e){ post({type: "log", level: "error", text: "Unhandled: " + show(e.reason)}); });
window.addEventListener("message", function(e){
  if (e.source !== top) return;
  var m = e.data; if (!m || m.kero !== 1) return;
  if (m.type === "result") { var p = pending.get(m.id); if (!p) return; pending.delete(m.id); if (m.error) p.rej(new Error(m.error)); else p.res(m.value); }
  else if (m.type === "command") { var f = commands.get(m.command); Promise.resolve().then(function(){ if (!f) throw new Error("No handler for command " + m.command); return f(m.args); }).then(function(v){ post({type: "commandResult", id: m.id}); }, function(err){ console.error(err); post({type: "commandResult", id: m.id, error: String(err && err.message || err)}); }); }
  else if (m.type === "event") { (events.get(m.event) || []).forEach(function(f){ try { f(m.data); } catch (err) { console.error(err); } }); }
  else if (m.type === "bus") { bus.forEach(function(f){ try { f(m.data); } catch (err) { console.error(err); } }); }
  else if (m.type === "theme") { applyTheme(m.vars); }
  else if (m.type === "ping") { post({type: "pong", id: m.id}); }
});
var kero = {
  env: ENV,
  commands: { register: function(id, fn){ commands.set(id, fn); return call("commands.register", id); } },
  on: function(event, fn){ var l = events.get(event) || []; l.push(fn); events.set(event, l); call("events.subscribe", event); return function(){ events.set(event, (events.get(event) || []).filter(function(x){ return x !== fn; })); }; },
  onTheme: function(fn){ themeFns.push(fn); },
  ui: {
    toast: function(text){ return call("ui.toast", String(text)); },
    confirm: function(text){ return call("ui.confirm", String(text)); },
    openView: function(id){ return call("ui.openView", id); },
    setHeight: function(px){ return call("ui.setHeight", px); }
  },
  storage: {
    get: function(key){ return call("storage.get", key); },
    set: function(key, value){ return call("storage.set", key, value); },
    "delete": function(key){ return call("storage.delete", key); },
    keys: function(){ return call("storage.keys"); }
  },
  settings: { get: function(key){ return call("settings.get", key); } },
  secrets: { get: function(key){ return call("secrets.get", key); } },
  projects: { list: function(){ return call("projects.list"); } },
  tasks: {
    list: function(filter){ return call("tasks.list", filter || {}); },
    create: function(task){ return call("tasks.create", task); },
    update: function(projectId, id, patch){ return call("tasks.update", projectId, id, patch); }
  },
  experiments: { list: function(filter){ return call("experiments.list", filter || {}); } },
  library: {
    search: function(q){ return call("library.search", q); },
    get: function(id){ return call("library.get", id); },
    add: function(paper){ return call("library.add", paper); }
  },
  calendar: { events: function(from, to){ return call("calendar.events", from, to); } },
  journal: { get: function(date){ return call("journal.get", date); } },
  ai: { chat: function(input){ return call("ai.chat", input); } },
  net: { fetch: function(url, init){ return call("net.fetch", url, init || {}); } },
  pet: { say: function(text){ return call("pet.say", String(text)); } },
  bus: { post: function(data){ return call("bus.post", data); }, on: function(fn){ bus.push(fn); } }
};
Object.freeze(kero);
window.kero = kero;
applyTheme(ENV.theme);
// Tell Kero the frame is up, and what it can reach (Kero stops code plugins if the sandbox leaks).
var reach = { tauri: typeof window.__TAURI__ !== "undefined" || typeof window.__TAURI_INTERNALS__ !== "undefined" || typeof window.__TAURI_IPC__ !== "undefined", parent: false, storage: false };
try { reach.parent = !!top.document; } catch (e) {}
try { reach.storage = !!window.localStorage; } catch (e) {}
post({type: "ready", reach: reach});
})();`;

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

/**
 * The page around a plugin frame. A frame's own CSP doesn't cover where the frame itself navigates
 * (a plugin could otherwise send what it read to any site just by loading it), but the embedding
 * page's `frame-src` does: this shell lets its one frame show only the plugin's own page. If the
 * frame loads anything else anyway, the shell removes it and tells Kero.
 */
export function shellDoc(inner: string): string {
  const attr = inner.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="frame-src about:; child-src about:; form-action 'none'; base-uri 'none'">` +
    `<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;border:0;width:100%;height:100%}</style></head>` +
    `<body><iframe sandbox="allow-scripts" srcdoc="${attr}"></iframe>` +
    `<script>(function(){var f=document.querySelector("iframe"),n=0;f.addEventListener("load",function(){if(++n>1){f.remove();top.postMessage({kero:1,type:"navigated"},"*");}});})();</script>` +
    `</body></html>`
  );
}

/** Text placed inside <script> must not close it early. */
const inScript = (code: string) => code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const inStyle = (css: string) => css.replace(/<\/(style)/gi, "<\\/$1");

export interface FrameEnv {
  pluginId: string;
  /** "main", "view" or "card". */
  frame: string;
  viewId?: string;
  lang: string;
  version: string;
  platform: string;
  theme: Record<string, string>;
}

/** The whole document of a plugin frame: CSP, Kero's styles, the SDK, then the plugin's script. */
export function frameDoc(env: FrameEnv, script: string, opts: { body?: string; html?: string } = {}): string {
  const sdk = SDK.replace("__KERO_ENV__", JSON.stringify(env).replace(/</g, "\\u003c"));
  const css = env.platform === "ios" || env.platform === "android" ? KERO_UI_CSS + PHONE_UI_CSS : KERO_UI_CSS;
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${inStyle(css)}</style><script>${inScript(sdk)}</script>`;
  if (opts.html !== undefined) {
    // An .html entry: Kero's head (with the CSP) always comes first, before anything of the plugin
    // can run; its own scripts must be inline (no files can be loaded).
    const html = opts.html.replace(/<!doctype[^>]*>/gi, "").replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, "");
    return `<!doctype html><html><head>${head}</head><body class="${env.frame === "card" ? "card-frame" : ""}">${html}</body></html>`;
  }
  return `<!doctype html><html><head>${head}</head><body class="${env.frame === "card" ? "card-frame" : ""}">${opts.body ?? '<div id="app"></div>'}<script>${inScript(script)}</script></body></html>`;
}
