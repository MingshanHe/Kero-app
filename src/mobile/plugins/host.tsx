// Plugins on the phone run in the same host as on the computer (lib/plugins/host:
// the sandboxed frames, the message bridge, every permission check). The host is a
// React provider; the phone's screens live in separate trees (tabs, pushed pages),
// so it is mounted once in a small hidden tree of its own and its value is handed
// to the screens through usePhonePlugins().
//
// Also here: the frame of a plugin's page or Today card, and a preview frame for a
// plugin that is not installed yet (it gets a storage that lives in memory and
// nothing else).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Loader2 } from "lucide-react";
import { I18nProvider, useI18n, type Lang } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { hostPlatform, PluginProvider, usePlugins } from "../../lib/plugins/host";
import { frameDoc, shellDoc, themeSnapshot } from "../../lib/plugins/sdk";
import { useM } from "../context";
import { toast } from "../ui";

/** What the host offers (entries, turning on and off, frames, the directory…). */
export type Host = NonNullable<ReturnType<typeof usePlugins>>;

let root: Root | null = null;
let current: Host | null = null;
let lastSample: boolean | null = null;
/** Opens a plugin's page (set by the screens, which have the navigation). */
let openView: (pluginId: string, viewId: string) => void = () => {};
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const getHost = () => current;

/** Inside the provider: passes its value on, and sends kero.ui.openView to the phone's navigation. */
function Bridge() {
  const host = usePlugins();
  useEffect(() => {
    current = host;
    host?.setNavigator((v) => {
      const [pluginId, viewId] = String(v).slice("plugin:".length).split("/");
      if (pluginId && viewId) openView(pluginId, viewId);
    });
    subs.forEach((f) => f());
  }, [host]);
  return null;
}

function mount(lang: Lang, version: string, hasData: boolean) {
  if (!root) {
    // The main scripts' frames are in here: on the page, never seen.
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none";
    document.body.appendChild(el);
    root = createRoot(el);
  }
  root.render(
    <I18nProvider lang={lang}>
      <PluginProvider version={version} hasData={hasData}>
        <Bridge />
      </PluginProvider>
    </I18nProvider>,
  );
}

export function setViewOpener(f: (pluginId: string, viewId: string) => void) {
  openView = f;
}

/** The plugin host (null for a moment at the very start). Using it starts the plugins. */
export function usePhonePlugins(): Host | null {
  const { lang } = useI18n();
  const m = useM();
  const host = useSyncExternalStore(subscribe, getHost);
  const version = m.info.version;
  const hasData = !!m.info.dataDir;
  useEffect(() => {
    mount(lang, version, hasData);
  }, [lang, version, hasData]);
  // The sample data has its own plugins.
  useEffect(() => {
    if (lastSample !== null && lastSample !== m.sample) void current?.reload();
    lastSample = m.sample;
  }, [m.sample]);
  return host;
}

/** A Today card is never taller than this on the phone. */
const MAX_CARD = 420;

/**
 * A page or Today card of an installed plugin, in its sandboxed frame. The frame is
 * registered with the host, which answers its calls. `version` reloads it after the
 * plugin was changed on this phone.
 */
export function PluginFrame({ host, pluginId, kind, entry, viewId, height, version }: { host: Host; pluginId: string; kind: "view" | "card"; entry: string; viewId?: string; height?: number; version: string }) {
  const [doc, setDoc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [h, setH] = useState(height ?? 120);
  const win = useRef<Window | null>(null);
  // The host's value is new at every render of the provider; its functions stay the same.
  const { frameSource, registerFrame, unregisterFrame } = host;
  const gen = host.generation(pluginId);

  useEffect(() => {
    let alive = true;
    setDoc(null);
    setError(null);
    frameSource(pluginId, kind, entry, viewId).then(
      (d) => alive && setDoc(d),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [frameSource, pluginId, kind, entry, viewId, gen, version]);

  useEffect(
    () => () => {
      if (win.current) unregisterFrame(win.current);
    },
    [unregisterFrame],
  );

  if (error) return <div className="k-plugins-frame-note">{error}</div>;
  if (!doc)
    return (
      <div className="k-plugins-frame-note">
        <Loader2 size={18} className="m-spin" />
      </div>
    );
  return (
    <iframe
      key={`${gen}/${version}`}
      className={`k-plugins-frame ${kind}`}
      title={`${pluginId}/${viewId ?? kind}`}
      sandbox="allow-scripts"
      srcDoc={doc}
      style={kind === "card" ? { height: Math.min(h, MAX_CARD) } : undefined}
      ref={(el) => {
        const w = el?.contentWindow ?? null;
        if (w && w !== win.current) {
          if (win.current) unregisterFrame(win.current);
          win.current = w;
          registerFrame(w, { pluginId, kind, viewId, onHeight: setH });
        }
      }}
    />
  );
}

/**
 * A plugin that is not installed yet, run from memory to look at it. Same sandbox,
 * but its calls are answered here, not by the host: storage is kept in memory for
 * as long as the preview is open, messages are shown, and everything that would
 * read or change the owner's data is refused.
 */
export function PreviewFrame({ pluginId, kind, entry, code, viewId, height, refused }: { pluginId: string; kind: "view" | "card"; entry: string; code: string; viewId?: string; height?: number; refused: string }) {
  const { lang } = useI18n();
  const m = useM();
  const [h, setH] = useState(height ?? 120);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const version = m.info.version;
  const [doc] = useState(() => {
    const env = { pluginId, frame: kind, viewId, lang, version, platform: hostPlatform(), theme: themeSnapshot() };
    return shellDoc(/\.html?$/i.test(entry) ? frameDoc(env, "", { html: code }) : frameDoc(env, code));
  });
  const refusedRef = useRef(refused);
  refusedRef.current = refused;

  useEffect(() => {
    const mem: Record<string, unknown> = {};
    const onMessage = (e: MessageEvent) => {
      // Only the plugin's own frame inside this preview's shell.
      const shell = frame.current?.contentWindow;
      if (!shell || !e.source) return;
      let child: Window | null = null;
      try {
        child = shell.frames[0] ?? null;
      } catch {
        child = null;
      }
      if (!child || e.source !== child) return;
      const d = e.data as { kero?: number; type?: string; id?: number; method?: string; args?: unknown[] } | null;
      if (!d || d.kero !== 1 || d.type !== "call" || typeof d.method !== "string") return;
      const target = child;
      const reply = (value: unknown, error?: string) => {
        try {
          target.postMessage(error ? { kero: 1, type: "result", id: d.id, error } : { kero: 1, type: "result", id: d.id, value }, "*");
        } catch {
          /* the frame is gone */
        }
      };
      const a = Array.isArray(d.args) ? d.args : [];
      switch (d.method) {
        case "storage.get":
          return reply(mem[String(a[0])] ?? null);
        case "storage.set":
          mem[String(a[0])] = a[1];
          return reply(null);
        case "storage.delete":
          delete mem[String(a[0])];
          return reply(null);
        case "storage.keys":
          return reply(Object.keys(mem));
        case "ui.toast":
          toast(String(a[0]).slice(0, 300));
          return reply(null);
        case "ui.confirm":
          void api.confirm(String(a[0]).slice(0, 1000)).then(
            (ok) => reply(ok),
            () => reply(false),
          );
          return;
        case "ui.setHeight":
          setH(Math.max(40, Math.min(600, Number(a[0]) || 0)));
          return reply(null);
        case "settings.get":
        case "secrets.get":
        case "commands.register":
        case "events.subscribe":
        case "ui.openView":
        case "bus.post":
          return reply(null);
        default:
          return reply(null, refusedRef.current);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return <iframe ref={frame} className={`k-plugins-frame ${kind}`} title={`${pluginId}/${viewId ?? kind}`} sandbox="allow-scripts" srcDoc={doc} style={kind === "card" ? { height: Math.min(h, MAX_CARD) } : undefined} />;
}
