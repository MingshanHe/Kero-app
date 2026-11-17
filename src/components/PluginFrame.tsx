// A plugin's page or Today card: a sandboxed frame (scripts only, no same-origin, CSP inside),
// talking to Kero through lib/plugins/host.
import { useEffect, useRef, useState } from "react";
import { Loader2, Puzzle, Settings as SettingsIcon } from "lucide-react";
import { errorText } from "../lib/api";
import { useI18n, type TKey } from "../i18n";
import { usePlugins } from "../lib/plugins/host";
import { text } from "../lib/plugins/manifest";

export function PluginFrame({ pluginId, kind, entry, viewId, height }: { pluginId: string; kind: "view" | "card"; entry: string; viewId?: string; height?: number }) {
  const host = usePlugins();
  const [doc, setDoc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [h, setH] = useState(height ?? 120);
  const win = useRef<Window | null>(null);
  const gen = host?.generation(pluginId) ?? 0;

  useEffect(() => {
    if (!host) return;
    let alive = true;
    setDoc(null);
    host.frameSource(pluginId, kind, entry, viewId).then(
      (d) => alive && setDoc(d),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [pluginId, kind, entry, viewId, gen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      if (win.current) host?.unregisterFrame(win.current);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (error) return <div className="banner error pre">{error}</div>;
  if (!doc) return <Loader2 size={16} className="spin" />;
  return (
    <iframe
      key={gen}
      className={`plugin-frame ${kind}`}
      title={`${pluginId}/${viewId ?? kind}`}
      sandbox="allow-scripts"
      srcDoc={doc}
      style={kind === "card" ? { height: h } : undefined}
      ref={(el) => {
        const w = el?.contentWindow ?? null;
        if (w && w !== win.current) {
          if (win.current) host?.unregisterFrame(win.current);
          win.current = w;
          host?.registerFrame(w, { pluginId, kind, viewId, onHeight: setH });
        }
      }}
    />
  );
}

/** The main-area page of a plugin view ("plugin:<id>/<view>"). */
export function PluginView({ view, onSettings }: { view: string; onSettings: () => void }) {
  const { t, lang } = useI18n();
  const host = usePlugins();
  const [pid, vid] = view.slice("plugin:".length).split("/");
  const e = host?.entries.find((x) => x.info.id === pid);
  const def = e?.manifest?.contributes.views.find((v) => v.id === vid);
  const title = def ? text(def.title, lang) : vid;
  return (
    <div className="plugin-view">
      <header className="page-head" data-tauri-drag-region>
        <h1>
          <Puzzle size={16} /> {title}
        </h1>
        <span className="spacer" />
        {e?.manifest && <span className="muted small">{text(e.manifest.name, lang)}</span>}
        <button className="icon-btn" onClick={onSettings} title={t("plg.settings")}>
          <SettingsIcon size={15} />
        </button>
      </header>
      {!host?.loaded ? (
        <Loader2 size={16} className="spin" />
      ) : !e || !def ? (
        <p className="muted plugin-view-note">{t("plg.viewGone")}</p>
      ) : e.blocked ? (
        <div className="plugin-view-note">
          <p className="muted">{t(`plg.blocked.${e.blocked}` as TKey)}</p>
          <button className="btn" onClick={onSettings}>
            {t("plg.settings")}
          </button>
        </div>
      ) : (
        <PluginFrame pluginId={pid} kind="view" entry={def.entry} viewId={vid} />
      )}
    </div>
  );
}

/** Today cards of the plugins that are on. */
export function PluginCards() {
  const { lang } = useI18n();
  const host = usePlugins();
  const cards = (host?.entries ?? []).flatMap((e) => (e.manifest && !e.blocked && e.manifest.kind === "code" ? e.manifest.contributes.todayCards.map((c) => ({ e, c })) : []));
  if (!cards.length) return null;
  return (
    <div className="today-grid plugin-cards">
      {cards.map(({ e, c }) => (
        <section key={`${e.info.id}/${c.id}`} className="card plugin-card">
          <div className="card-head">
            <h3>
              <Puzzle size={14} /> {text(c.title, lang) || text(e.manifest!.name, lang)}
            </h3>
          </div>
          <PluginFrame pluginId={e.info.id} kind="card" entry={c.entry} viewId={c.id} height={c.height ?? 120} />
        </section>
      ))}
    </div>
  );
}
