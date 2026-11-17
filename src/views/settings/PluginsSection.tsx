// Settings → Plugins: what's installed (on / off, permissions, settings, log, remove), installing a
// .zip, development folders (loaded as they are, reloaded on change), safe mode.
import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, FolderOpen, Loader2, Pin, Puzzle, RefreshCw, Trash2, Upload } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { usePlugins, PERMISSION_LABEL, type PluginEntry } from "../../lib/plugins/host";
import { SENSITIVE, text, type Manifest, type SettingDef } from "../../lib/plugins/manifest";
import { newKey, useLayout, type NavItem } from "../../lib/modules";
import { usePrefs } from "../../lib/prefs";

export function PluginsSection() {
  const { t } = useI18n();
  const host = usePlugins();
  const nav = useLayout();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<PluginEntry | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!host) return null;

  const pinViews = (e: PluginEntry) => {
    const views = e.manifest?.contributes.views ?? [];
    const have = new Set(nav.layout.items.flatMap((it) => (it.kind === "plugin" ? [`${it.plugin}/${it.view}`] : [])));
    const add: NavItem[] = views.filter((v) => !have.has(`${e.info.id}/${v.id}`)).map((v) => ({ kind: "plugin", key: newKey("x"), plugin: e.info.id, view: v.id, title: text(v.title, "en") }));
    if (add.length) nav.setLayout({ ...nav.layout, items: [...nav.layout.items, ...add] });
  };
  const unpinViews = (id: string) => nav.setLayout({ ...nav.layout, items: nav.layout.items.filter((it) => !(it.kind === "plugin" && it.plugin === id)) });

  const act = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (e: PluginEntry, on: boolean) => {
    if (on && e.manifest && e.manifest.permissions.some((p) => p !== "storage")) setAsking(e);
    else
      void act(e.info.id, async () => {
        await host.setEnabled(e.info.id, on);
        if (on) pinViews(e);
      });
  };

  const installZip = () =>
    void act("zip", async () => {
      const path = await api.pickZip(t("plg.installZip"));
      if (!path) return;
      await api.pluginInstallFile(path);
      await host.reload();
    });

  const addDev = () =>
    void act("dev", async () => {
      const path = await api.pickFolder(t("plg.devAdd"));
      if (!path) return;
      await api.pluginDevAdd(path);
      await host.reload();
    });

  const installed = host.entries.filter((e) => e.info.source === "installed");
  const dev = host.entries.filter((e) => e.info.source === "dev");

  return (
    <>
      <h2 className="section-title">{t("settings.nav.plugins")}</h2>
      {host.sandboxBroken && (
        <div className="banner error">
          <AlertTriangle size={15} /> {t("plg.sandboxBroken")}
        </div>
      )}
      {host.safeMode && (
        <div className="banner warn plg-safe">
          <AlertTriangle size={15} /> <span className="grow">{t("plg.safeOn")}</span>
          <button className="btn small" onClick={() => host.setSafeMode(false)}>
            {t("plg.safeOff")}
          </button>
        </div>
      )}
      <section className="card">
        <div className="subsection-head">
          <h3>{t("plg.installed")}</h3>
          <div className="inline-row">
            <button className="btn small" disabled={!!busy} onClick={installZip}>
              {busy === "zip" ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} {t("plg.installZip")}
            </button>
            <button className="icon-btn" onClick={() => void host.reload()} title={t("common.refresh")}>
              <RefreshCw size={14} />
            </button>
          </div>
        </div>
        <p className="muted small">{t("plg.hint")}</p>
        {installed.length === 0 && <p className="muted small">{t("plg.none")}</p>}
        {installed.map((e) => (
          <PluginRow key={e.info.id} e={e} open={open === e.info.id} onOpen={() => setOpen(open === e.info.id ? null : e.info.id)} busy={busy === e.info.id} onToggle={(on) => toggle(e, on)} onPin={() => pinViews(e)} onRemove={(withData) => void act(e.info.id, async () => {
            await host.uninstall(e.info.id, withData);
            unpinViews(e.info.id);
          })} />
        ))}
      </section>

      <section className="card">
        <div className="subsection-head">
          <h3>{t("plg.dev")}</h3>
          <button className="btn small" disabled={!!busy} onClick={addDev}>
            {busy === "dev" ? <Loader2 size={13} className="spin" /> : <FolderOpen size={13} />} {t("plg.devAdd")}
          </button>
        </div>
        <p className="muted small">{t("plg.devHint")}</p>
        {dev.map((e) => (
          <PluginRow key={e.info.id} e={e} open={open === e.info.id} onOpen={() => setOpen(open === e.info.id ? null : e.info.id)} busy={busy === e.info.id} onToggle={(on) => toggle(e, on)} onPin={() => pinViews(e)} onRemove={() => void act(e.info.id, async () => {
            await api.pluginDevRemove(e.info.path);
            await host.reload();
            unpinViews(e.info.id);
          })} />
        ))}
        <label className="check" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={host.safeMode} onChange={(ev) => host.setSafeMode(ev.target.checked)} /> {t("plg.safeMode")}
        </label>
        <p className="muted small">{t("plg.safeHint")}</p>
      </section>
      {error && <div className="banner error pre">{error}</div>}
      {asking?.manifest && (
        <PermissionDialog
          manifest={asking.manifest}
          onCancel={() => setAsking(null)}
          onAllow={() => {
            const e = asking;
            setAsking(null);
            void act(e.info.id, async () => {
              await host.setEnabled(e.info.id, true);
              pinViews(e);
            });
          }}
        />
      )}
    </>
  );
}

function PluginRow({ e, open, onOpen, busy, onToggle, onPin, onRemove }: { e: PluginEntry; open: boolean; onOpen: () => void; busy: boolean; onToggle: (on: boolean) => void; onPin: () => void; onRemove: (withData: boolean) => void }) {
  const { t, lang } = useI18n();
  const host = usePlugins()!;
  const { prefs, setPrefs } = usePrefs();
  const m = e.manifest;
  const raw = (e.info.manifest ?? {}) as { name?: Manifest["name"]; version?: string };
  const name = m ? text(m.name, lang) : text(raw.name ?? e.info.id, lang) || e.info.id;
  const logs = open ? host.logs(e.info.id) : [];
  const remove = async () => {
    if (e.info.source === "dev") return onRemove(false);
    if (!(await api.confirm(t("plg.removeConfirm", { name })))) return;
    onRemove(await api.confirm(t("plg.removeData", { name })));
  };
  return (
    <div className={`plg-row ${e.info.enabled ? "on" : ""}`}>
      <div className="plg-row-head">
        <button className="icon-btn tiny" onClick={onOpen}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <Puzzle size={16} />
        <div className="plg-name" onClick={onOpen}>
          <b>{name}</b>
          <span className="muted small">
            {" "}
            {m?.version ?? raw.version ?? ""} · {t(`plg.kind.${m?.kind ?? "code"}` as TKey)}
            {e.info.source === "dev" && <em className="plg-tag dev">{t("plg.devTag")}</em>}
            {e.info.repo && <em className="plg-tag">{e.info.repo}</em>}
          </span>
          {m && <div className="muted small">{text(m.description, lang)}</div>}
        </div>
        {busy ? <Loader2 size={14} className="spin" /> : null}
        <label className="switch">
          <input type="checkbox" checked={e.info.enabled} disabled={!m || busy} onChange={(ev) => onToggle(ev.target.checked)} />
          <span>{e.info.enabled ? t("mcpr.on") : t("mcpr.off")}</span>
        </label>
      </div>
      {e.errors.length > 0 && <div className="banner error pre small">{e.errors.join("\n")}</div>}
      {e.info.enabled && e.blocked && e.blocked !== "off" && <div className="banner warn small">{t(`plg.blocked.${e.blocked}` as TKey)}</div>}
      {open && m && (
        <div className="plg-details">
          <div className="plg-perms">
            <span className="field-label">{t("plg.permissions")}</span>
            {m.permissions.map((p) => (
              <span key={p} className={`plg-perm ${SENSITIVE.includes(p) ? "sensitive" : ""} ${e.info.granted.includes(p) ? "" : "missing"}`}>
                {t(PERMISSION_LABEL[p] as TKey)}
              </span>
            ))}
            {m.network.length > 0 && <span className="muted small">{t("plg.hosts", { list: m.network.join(", ") })}</span>}
          </div>
          {m.kind === "theme" && e.info.enabled && (
            <div className="inline-row">
              <button className={`btn small ${prefs.themePack === e.info.id ? "primary" : ""}`} onClick={() => setPrefs({ themePack: prefs.themePack === e.info.id ? "" : e.info.id })}>
                {prefs.themePack === e.info.id ? t("plg.themeUsed") : t("plg.useTheme")}
              </button>
            </div>
          )}
          {m.contributes.views.length > 0 && e.info.enabled && (
            <button className="btn small ghost" onClick={onPin}>
              <Pin size={13} /> {t("plg.pinViews")}
            </button>
          )}
          {m.contributes.settings.length > 0 && <PluginSettings id={e.info.id} defs={m.contributes.settings} />}
          {m.kind === "code" && (
            <div className="plg-log">
              <span className="field-label">{t("plg.log")}</span>
              <pre>{logs.length ? logs.slice(-80).map((l) => `${new Date(l.at).toLocaleTimeString()} ${l.level === "log" || l.level === "info" ? "" : `[${l.level}] `}${l.text}`).join("\n") : t("plg.logEmpty")}</pre>
            </div>
          )}
          <div className="inline-row">
            <span className="muted small grow">{e.info.source === "dev" ? e.info.path : e.info.installedAt ? t("plg.installedAt", { date: e.info.installedAt.slice(0, 10) }) : ""}</span>
            <button className="btn small ghost danger" onClick={() => void remove()}>
              <Trash2 size={13} /> {e.info.source === "dev" ? t("plg.devRemove") : t("plg.remove")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PluginSettings({ id, defs }: { id: string; defs: SettingDef[] }) {
  const { t, lang } = useI18n();
  const host = usePlugins()!;
  const [values, setValues] = useState<Record<string, unknown> | null>(null);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  useEffect(() => {
    void host.getSettings(id).then(setValues);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!values) return null;
  const set = (k: string, v: unknown) => {
    setValues({ ...values, [k]: v });
    void host.setSetting(id, k, v);
  };
  return (
    <div className="plg-settings">
      <span className="field-label">{t("plg.settingsTitle")}</span>
      {defs.map((d) => (
        <label key={d.key} className={d.type === "boolean" ? "check" : "field"}>
          {d.type === "boolean" ? (
            <>
              <input type="checkbox" checked={!!values[d.key]} onChange={(e) => set(d.key, e.target.checked)} /> {text(d.label, lang)}
            </>
          ) : (
            <>
              <span>{text(d.label, lang)}</span>
              {d.type === "select" ? (
                <select value={String(values[d.key] ?? "")} onChange={(e) => set(d.key, e.target.value)}>
                  {(d.options ?? []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {text(o.label, lang)}
                    </option>
                  ))}
                </select>
              ) : d.type === "secret" ? (
                <input type="password" placeholder={t("plg.secretPh")} value={secrets[d.key] ?? ""} onChange={(e) => setSecrets({ ...secrets, [d.key]: e.target.value })} onBlur={() => secrets[d.key] !== undefined && void host.setSetting(id, d.key, secrets[d.key])} />
              ) : (
                <input type={d.type === "number" ? "number" : "text"} value={String(values[d.key] ?? "")} onChange={(e) => set(d.key, d.type === "number" ? Number(e.target.value) : e.target.value)} />
              )}
            </>
          )}
          {d.hint && <small className="muted">{text(d.hint, lang)}</small>}
        </label>
      ))}
    </div>
  );
}

/** Asked before a plugin is turned on: what it may do, in plain words. */
function PermissionDialog({ manifest, onAllow, onCancel }: { manifest: Manifest; onAllow: () => void; onCancel: () => void }) {
  const { t, lang } = useI18n();
  return (
    <div className="overlay" onMouseDown={onCancel}>
      <div className="modal plg-ask" onMouseDown={(e) => e.stopPropagation()}>
        <h3>{t("plg.askTitle", { name: text(manifest.name, lang) })}</h3>
        <p className="muted small">{t("plg.askHint")}</p>
        <ul>
          {manifest.permissions
            .filter((p) => p !== "storage")
            .map((p) => (
              <li key={p} className={SENSITIVE.includes(p) ? "sensitive" : ""}>
                {t(PERMISSION_LABEL[p] as TKey)}
                {p === "network" && <span className="muted small"> — {manifest.network.join(", ")}</span>}
              </li>
            ))}
        </ul>
        <p className="muted small">{t("plg.askNever")}</p>
        <div className="inline-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" onClick={onCancel}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={onAllow}>
            {t("plg.allow")}
          </button>
        </div>
      </div>
    </div>
  );
}
