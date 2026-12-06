// The plugin pages: what is installed (on / off, what each may use, its pages,
// commands and settings), the plugin directory, and the plugins' cards on Today.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Download, Github, Play, Puzzle, RefreshCw, Search, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useI18n, type Lang, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { PERMISSION_LABEL, type IndexPlugin, type PluginEntry } from "../../lib/plugins/host";
import { cmpVersion, onPhone, SENSITIVE, text, type Manifest, type Permission, type SettingDef, type Text } from "../../lib/plugins/manifest";
import { parseRepo } from "../../lib/repo";
import { useM } from "../context";
import { useNav } from "../nav";
import { Btn, Card, Empty, Field, IconBtn, Item, List, Loading, Note, Page, Sec, Sheet, Tag, Toggle, toast } from "../ui";
import { MY_PREFIX, type Base } from "./generate";
import { PluginFrame, setViewOpener, usePhonePlugins, type Host } from "./host";
import { MakePage } from "./make";

const kindKey = (kind: string) => `plg.kind.${kind}` as TKey;
const blockedKey = (b: NonNullable<PluginEntry["blocked"]>) => `plg.blocked.${b}` as TKey;
const permKey = (p: Permission) => PERMISSION_LABEL[p] as TKey;

/** The plugin's name, also when its manifest is broken. */
function nameOf(e: PluginEntry, lang: Lang): string {
  if (e.manifest) return text(e.manifest.name, lang);
  const raw = (e.info.manifest ?? {}) as { name?: Text };
  return text(raw.name ?? e.info.id, lang) || e.info.id;
}

/** kero.ui.openView and the Today cards open a plugin's page through the phone's navigation. */
function useViewOpener() {
  const { push } = useNav();
  useEffect(() => {
    setViewOpener((pluginId, viewId) => push(() => <ViewPage pluginId={pluginId} viewId={viewId} />));
  }, [push]);
}

// ---------------------------------------------------------------- turning on (asking first)

/** What a plugin may use, in plain words. `granted`: mark the ones not allowed yet. */
function PermList({ manifest, granted, skipStorage }: { manifest: Manifest; granted?: string[]; skipStorage?: boolean }) {
  const { t } = useI18n();
  const perms = manifest.permissions.filter((p) => !(skipStorage && p === "storage"));
  return (
    <List>
      {perms.map((p) => (
        <Item
          key={p}
          title={t(permKey(p))}
          sub={p === "network" ? manifest.network.join(", ") : undefined}
          lead={SENSITIVE.includes(p) ? <TriangleAlert size={18} className="k-plugins-warn" /> : undefined}
          trail={granted && !granted.includes(p) ? <Tag tone="warn">{t("k.plugins.notAllowed")}</Tag> : undefined}
        />
      ))}
    </List>
  );
}

/** Asked before a plugin is turned on, as on the computer: what it may do. */
function AskSheet({ manifest, onAllow, onCancel }: { manifest: Manifest; onAllow: () => void; onCancel: () => void }) {
  const { t, lang } = useI18n();
  return (
    <Sheet title={t("plg.askTitle", { name: text(manifest.name, lang) })} onClose={onCancel} onDone={onAllow} doneLabel={t("k.plugins.allow")}>
      <div className="k-sheet-pad">
        <p className="k-plugins-ask">{t("plg.askHint")}</p>
        <PermList manifest={manifest} skipStorage />
        <Note>{t("plg.askNever")}</Note>
      </div>
    </Sheet>
  );
}

/**
 * On and off, with the computer's rule: a plugin that wants more than its own storage
 * is turned on only after the owner saw the list and allowed it.
 */
function useEnable(host: Host | null) {
  const [asking, setAsking] = useState<PluginEntry | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const set = async (e: PluginEntry, on: boolean) => {
    if (!host) return;
    setBusy(e.info.id);
    try {
      await host.setEnabled(e.info.id, on);
    } catch (err) {
      toast(errorText(err));
    } finally {
      setBusy(null);
    }
  };
  const toggle = (e: PluginEntry, on: boolean) => {
    if (on && e.manifest && e.manifest.permissions.some((p) => p !== "storage")) setAsking(e);
    else void set(e, on);
  };
  const sheet: ReactNode = asking?.manifest ? (
    <AskSheet
      manifest={asking.manifest}
      onCancel={() => setAsking(null)}
      onAllow={() => {
        const e = asking;
        setAsking(null);
        void set(e, true);
      }}
    />
  ) : null;
  return { toggle, busy, sheet };
}

/** Code plugins stopped for everyone: the sandbox is not one here, or the last start hung. */
function HostBanners({ host }: { host: Host }) {
  const { t } = useI18n();
  return (
    <>
      {host.sandboxBroken && (
        <div className="k-banner warn">
          <TriangleAlert size={18} />
          <span>{t("k.plugins.sandboxBroken")}</span>
        </div>
      )}
      {host.safeMode && (
        <div className="k-banner warn">
          <TriangleAlert size={18} />
          <span>{t("k.plugins.paused")}</span>
          <Btn small kind="ghost" onClick={() => host.setSafeMode(false)}>
            {t("plg.safeOff")}
          </Btn>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- installed

/** The module's first page: the installed plugins, then the two ways to get more. */
export function PluginsPage() {
  const { t, lang } = useI18n();
  const nav = useNav();
  const host = usePhonePlugins();
  useViewOpener();
  const en = useEnable(host);
  if (!host || !host.loaded)
    return (
      <Page title={t("k.mod.plugins")}>
        <Loading />
      </Page>
    );
  return (
    <Page title={t("k.mod.plugins")}>
      <HostBanners host={host} />
      {host.entries.length === 0 ? (
        <Empty icon={<Puzzle size={30} />} title={t("k.plugins.empty")} body={t("k.plugins.emptyBody")} />
      ) : (
        <div className="k-card flush k-list">
          {host.entries.map((e) => {
            const m = e.manifest;
            const here = !!m && onPhone(m);
            const sub = !m ? t("plg.blocked.invalid") : e.info.enabled && e.blocked && e.blocked !== "off" ? t(blockedKey(e.blocked)) : text(m.description, lang) || t(kindKey(m.kind));
            return (
              <div key={e.info.id} className="k-item k-plugins-row">
                <button className="k-plugins-row-main" onClick={() => nav.push(() => <PluginPage id={e.info.id} />)}>
                  <span className="k-item-lead">
                    <Puzzle size={20} />
                  </span>
                  <span className="k-item-main">
                    <span className="k-item-title">{nameOf(e, lang)}</span>
                    <span className="k-item-sub">{sub}</span>
                  </span>
                </button>
                {here ? <Toggle checked={e.info.enabled} onChange={(on) => en.busy !== e.info.id && en.toggle(e, on)} label={nameOf(e, lang)} /> : m ? <Tag tone="mute">{t("k.plugins.onComputer")}</Tag> : null}
              </div>
            );
          })}
        </div>
      )}

      <Sec title={t("k.plugins.add")}>
        <List>
          <Item lead={<Sparkles size={20} />} title={t("k.plugins.make")} sub={t("k.plugins.makeSub")} chevron onClick={() => nav.push(() => <MakePage home={nav.depth} />)} />
          <Item lead={<Download size={20} />} title={t("plg.browse")} sub={t("k.plugins.browseSub")} chevron onClick={() => nav.push(() => <BrowsePage />)} />
        </List>
      </Sec>
      {en.sheet}
    </Page>
  );
}

/** One plugin. `askOn`: it was just installed — offer to turn it on, as the computer does. */
function PluginPage({ id, askOn }: { id: string; askOn?: boolean }) {
  const { t, lang } = useI18n();
  const nav = useNav();
  const host = usePhonePlugins();
  useViewOpener();
  const en = useEnable(host);
  const [busy, setBusy] = useState("");
  const offered = useRef(false);
  const e = host?.entries.find((x) => x.info.id === id);
  useEffect(() => {
    if (!askOn || offered.current || !e) return;
    offered.current = true;
    if (!e.info.enabled && e.manifest) en.toggle(e, true);
  }, [askOn, e]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!host || !host.loaded)
    return (
      <Page title={t("k.mod.plugins")}>
        <Loading />
      </Page>
    );
  if (!e)
    return (
      <Page title={t("k.mod.plugins")}>
        <Empty icon={<Puzzle size={30} />} title={t("k.plugins.gone")} />
      </Page>
    );

  const m = e.manifest;
  const name = nameOf(e, lang);
  const here = !!m && onPhone(m);
  const running = here && !e.blocked;
  const commands = host.commands.filter((c) => c.pluginId === id);
  // Made on a phone (my-…, no repository, pages and cards only): it can be changed here with the AI.
  const mine = !!m && e.info.source === "installed" && id.startsWith(MY_PREFIX) && !e.info.repo && !m.main;

  const act = async (key: string, f: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    try {
      await f();
    } catch (err) {
      toast(errorText(err));
    } finally {
      setBusy("");
    }
  };
  const runCommand = (command: string) =>
    void act(command, async () => {
      await host.runCommand(id, command);
      toast(t("k.plugins.ran"));
    });
  const change = () => {
    if (!m) return;
    const home = nav.depth;
    void act("change", async () => {
      const paths = [...new Set([...m.contributes.views, ...m.contributes.todayCards].map((x) => x.entry))];
      const files = await Promise.all(paths.map(async (path) => ({ path, content: await api.pluginFile(id, path) })));
      const base: Base = { raw: (e.info.manifest ?? {}) as Record<string, unknown>, files };
      nav.push(() => <MakePage home={home} base={base} name={name} />);
    });
  };
  const update = () => {
    const u = e.update;
    if (u) void act("update", () => host.installFromIndex(u));
  };
  const uninstall = () =>
    void act("remove", async () => {
      if (!(await api.confirm(t("plg.removeConfirm", { name })))) return;
      const withData = await api.confirm(t("plg.removeData", { name }));
      await host.uninstall(id, withData);
      nav.pop();
    });

  return (
    <Page title={name}>
      {e.errors.length > 0 && <div className="k-banner warn k-plugins-pre">{e.errors.join("\n")}</div>}
      {m && e.info.enabled && e.blocked && e.blocked !== "off" && (
        <div className="k-banner warn">
          <TriangleAlert size={18} />
          <span>{t(blockedKey(e.blocked))}</span>
          {e.blocked === "safeMode" && (
            <Btn small kind="ghost" onClick={() => host.setSafeMode(false)}>
              {t("plg.safeOff")}
            </Btn>
          )}
        </div>
      )}

      <Card>
        {m && text(m.description, lang) && <div className="k-plugins-desc">{text(m.description, lang)}</div>}
        <div className="k-mute k-small">{[m?.version, t(kindKey(m?.kind ?? "code")), m?.author || e.info.repo].filter(Boolean).join(" · ")}</div>
      </Card>

      {m && (
        <Sec>
          <List>
            <Item title={t("k.plugins.enabled")} trail={<Toggle checked={e.info.enabled} onChange={(on) => en.busy !== id && en.toggle(e, on)} label={t("k.plugins.enabled")} />} />
          </List>
          {!here && <Note>{t("k.plugins.onComputerNote")}</Note>}
        </Sec>
      )}

      {m && running && m.contributes.views.length > 0 && (
        <Sec title={t("k.plugins.views")}>
          <List>
            {m.contributes.views.map((v) => (
              <Item key={v.id} title={text(v.title, lang)} chevron onClick={() => nav.push(() => <ViewPage pluginId={id} viewId={v.id} />)} />
            ))}
          </List>
        </Sec>
      )}

      {commands.length > 0 && (
        <Sec title={t("k.plugins.commands")}>
          <List>
            {commands.map((c) => (
              <Item key={c.id} lead={<Play size={18} />} title={c.title} onClick={() => runCommand(c.command)} />
            ))}
          </List>
        </Sec>
      )}

      {m && m.kind === "code" && (
        <Sec title={t("k.plugins.access")}>
          <PermList manifest={m} granted={e.info.enabled ? e.info.granted : undefined} />
        </Sec>
      )}

      {m && here && m.contributes.settings.length > 0 && <SettingsCard host={host} id={id} defs={m.contributes.settings} />}

      <Sec>
        <div className="k-plugins-actions">
          {e.update && (
            <Btn wide kind="soft" icon={<Download size={17} />} busy={busy === "update"} onClick={update}>
              {t("plg.updateTo", { v: e.update.version })}
            </Btn>
          )}
          {mine && (
            <Btn wide kind="soft" icon={<Sparkles size={17} />} busy={busy === "change"} onClick={change}>
              {t("k.plugins.change")}
            </Btn>
          )}
          {e.info.source === "installed" && (
            <Btn wide kind="danger" icon={<Trash2 size={17} />} busy={busy === "remove"} onClick={uninstall}>
              {t("plg.remove")}
            </Btn>
          )}
        </div>
      </Sec>
      {en.sheet}
    </Page>
  );
}

/** A plugin's settings (contributes.settings), as in Settings → Plugins on the computer. */
function SettingsCard({ host, id, defs }: { host: Host; id: string; defs: SettingDef[] }) {
  const { t, lang } = useI18n();
  const [values, setValues] = useState<Record<string, unknown> | null>(null);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const { getSettings, setSetting } = host;
  useEffect(() => {
    let alive = true;
    void getSettings(id).then((v) => alive && setValues(v));
    return () => {
      alive = false;
    };
  }, [getSettings, id]);
  if (!values) return null;
  const set = (k: string, v: unknown) => {
    setValues({ ...values, [k]: v });
    void setSetting(id, k, v).catch((e) => toast(errorText(e)));
  };
  return (
    <Sec title={t("plg.settingsTitle")}>
      <div className="k-card flush">
        {defs.map((d) => (
          <Field key={d.key} label={text(d.label, lang)}>
            {d.type === "boolean" ? (
              <Toggle checked={!!values[d.key]} onChange={(v) => set(d.key, v)} label={text(d.label, lang)} />
            ) : d.type === "select" ? (
              <select value={String(values[d.key] ?? "")} onChange={(ev) => set(d.key, ev.target.value)}>
                {(d.options ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {text(o.label, lang)}
                  </option>
                ))}
              </select>
            ) : d.type === "secret" ? (
              <input
                type="password"
                autoComplete="off"
                placeholder={t("k.plugins.secretPh")}
                value={secrets[d.key] ?? ""}
                onChange={(ev) => setSecrets({ ...secrets, [d.key]: ev.target.value })}
                onBlur={() => {
                  if (secrets[d.key] !== undefined) void setSetting(id, d.key, secrets[d.key]).catch((e) => toast(errorText(e)));
                }}
              />
            ) : (
              <input inputMode={d.type === "number" ? "decimal" : "text"} value={String(values[d.key] ?? "")} onChange={(ev) => set(d.key, d.type === "number" ? Number(ev.target.value) || 0 : ev.target.value)} />
            )}
          </Field>
        ))}
      </div>
    </Sec>
  );
}

/** A plugin's page, edge to edge under the bar. */
function ViewPage({ pluginId, viewId }: { pluginId: string; viewId: string }) {
  const { t, lang } = useI18n();
  const host = usePhonePlugins();
  useViewOpener();
  const e = host?.entries.find((x) => x.info.id === pluginId);
  const m = e?.manifest;
  const def = m?.contributes.views.find((v) => v.id === viewId);
  return (
    <Page title={def ? text(def.title, lang) : t("k.mod.plugins")} flush>
      {!host || !host.loaded ? (
        <Loading />
      ) : !e || !m || !def || !onPhone(m) ? (
        <Empty icon={<Puzzle size={30} />} title={t("k.plugins.gone")} />
      ) : e.blocked ? (
        <Empty icon={<Puzzle size={30} />} title={t(blockedKey(e.blocked))} />
      ) : (
        <div className="k-plugins-view">
          <PluginFrame host={host} pluginId={pluginId} kind="view" entry={def.entry} viewId={viewId} version={m.version} />
        </div>
      )}
    </Page>
  );
}

// ---------------------------------------------------------------- the directory

/** The plugin directory, and installing from any GitHub repository (with the computer's warnings). */
function BrowsePage() {
  const { t, lang } = useI18n();
  const nav = useNav();
  // App Store builds: only plugins from the reviewed directory (guideline 4.7), no installing from any repository.
  const store = useM().info.license.store;
  const host = usePhonePlugins();
  const [q, setQ] = useState("");
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  if (!host)
    return (
      <Page title={t("plg.browse")}>
        <Loading />
      </Page>
    );

  const refresh = async () => {
    setLoading(true);
    await host.loadIndex(true);
    setLoading(false);
  };
  const install = async (p: IndexPlugin) => {
    if (busy) return;
    setBusy(p.id);
    try {
      const had = host.entries.some((e) => e.info.id === p.id);
      await host.installFromIndex(p);
      toast(t("k.plugins.installedToast"));
      if (!had) nav.push(() => <PluginPage id={p.id} askOn />);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const installRepo = async () => {
    if (busy) return;
    const r = parseRepo(repo);
    if (!r) {
      toast(t("plg.badRepo"));
      return;
    }
    setBusy("github");
    try {
      // Not in the directory: nobody checked it.
      if (!(await api.confirm(t("plg.unlistedConfirm", { repo: r })))) return;
      const id = await host.installFromGithub(r);
      setRepo("");
      toast(t("k.plugins.installedToast"));
      if (id) nav.push(() => <PluginPage id={id} askOn />);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const query = q.trim().toLowerCase();
  const list = (host.index?.plugins ?? [])
    .filter((p) => !host.index?.blocked.includes(p.id))
    .filter((p) => !query || `${p.id} ${text(p.name, lang)} ${text(p.description, lang)} ${p.author} ${(p.tags ?? []).join(" ")}`.toLowerCase().includes(query))
    .sort((a, b) => (b.downloads || 0) - (a.downloads || 0));

  return (
    <Page title={t("plg.browse")} right={<IconBtn icon={<RefreshCw size={18} className={loading ? "m-spin" : undefined} />} label={t("m.refresh")} onClick={() => void refresh()} />}>
      <label className="k-search k-plugins-gap">
        <Search size={17} />
        <input value={q} placeholder={t("plg.searchPh")} onChange={(e) => setQ(e.target.value)} />
      </label>
      {host.indexError && <div className="k-banner warn">{t("plg.indexError", { error: host.indexError })}</div>}
      {!host.index && !host.indexError && <Loading />}
      {host.index && list.length === 0 && (
        <Card tone="plain">
          <span className="k-mute">{t("plg.noResults")}</span>
        </Card>
      )}
      {list.map((p) => {
        const have = host.entries.find((e) => e.info.id === p.id);
        const newer = !!have?.manifest && cmpVersion(p.version, have.manifest.version) > 0;
        const perms = (p.permissions ?? []).filter((x) => x !== "storage");
        return (
          <div key={p.id} className="k-card">
            <div className="k-rowflex">
              <div className="k-grow">
                <div className="k-plugins-name">{text(p.name, lang)}</div>
                <div className="k-mute k-small">{[p.version, t(kindKey(p.kind)), p.author].filter(Boolean).join(" · ")}</div>
              </div>
              {have && !newer ? (
                <Tag tone="mute">{t("plg.haveIt")}</Tag>
              ) : (
                <Btn small kind="soft" busy={busy === p.id} disabled={!!busy} onClick={() => void install(p)}>
                  {newer ? t("plg.updateTo", { v: p.version }) : t("plg.install")}
                </Btn>
              )}
            </div>
            <div className="k-plugins-desc">{text(p.description, lang)}</div>
            {(perms.length > 0 || p.kind !== "code") && (
              <div className="k-plugins-tags">
                {p.kind !== "code" && <Tag tone="mute">{t("k.plugins.onComputer")}</Tag>}
                {perms.map((x) => (
                  <Tag key={x} tone={SENSITIVE.includes(x as Permission) ? "warn" : undefined}>
                    {PERMISSION_LABEL[x as Permission] ? t(permKey(x as Permission)) : x}
                  </Tag>
                ))}
                {(p.network ?? []).length > 0 && <span className="k-mute k-small">{p.network.join(", ")}</span>}
              </div>
            )}
          </div>
        );
      })}

      {!store && (
        <Sec title={t("plg.installGithub")}>
          <label className="k-search">
            <Github size={17} />
            <input value={repo} placeholder={t("plg.githubPh")} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setRepo(e.target.value)} />
          </label>
          <div className="k-plugins-gap-top">
            <Btn wide kind="soft" busy={busy === "github"} disabled={!repo.trim() || !!busy} onClick={() => void installRepo()}>
              {t("plg.install")}
            </Btn>
          </div>
          <Note>{t("plg.githubHint")}</Note>
        </Sec>
      )}
    </Page>
  );
}

// ---------------------------------------------------------------- Today, hub

/** On Today: the Today cards of the plugins that are on, each in its own frame. */
export function TodayPlugins() {
  const { t, lang } = useI18n();
  const nav = useNav();
  const host = usePhonePlugins();
  useViewOpener();
  if (!host) return null;
  const on = host.entries.filter((e) => e.manifest && onPhone(e.manifest) && e.info.enabled);
  const cards = on.flatMap((e) => (e.manifest && !e.blocked ? e.manifest.contributes.todayCards.map((c) => ({ e, m: e.manifest as Manifest, c })) : []));
  // The last start may have hung: the cards are missing, so say why (one tap brings them back).
  const paused = host.safeMode && on.some((e) => e.blocked === "safeMode" && (e.manifest?.contributes.todayCards.length ?? 0) > 0);
  if (!cards.length && !paused) return null;
  return (
    <Sec title={t("k.mod.plugins")} action={<button onClick={() => nav.push(() => <PluginsPage />)}>{t("m.seeAll")}</button>}>
      {paused && (
        <div className="k-banner warn">
          <TriangleAlert size={18} />
          <span>{t("k.plugins.paused")}</span>
          <Btn small kind="ghost" onClick={() => host.setSafeMode(false)}>
            {t("plg.safeOff")}
          </Btn>
        </div>
      )}
      {cards.map(({ e, m, c }) => {
        const title = text(c.title, lang) || text(m.name, lang);
        const view = m.contributes.views[0];
        return (
          <div key={`${e.info.id}/${c.id}`} className="k-card k-plugins-card">
            {view ? (
              <button className="k-plugins-card-head" onClick={() => nav.push(() => <ViewPage pluginId={e.info.id} viewId={view.id} />)}>
                {title}
                <ChevronRight size={15} />
              </button>
            ) : (
              <div className="k-plugins-card-head">{title}</div>
            )}
            <PluginFrame host={host} pluginId={e.info.id} kind="card" entry={c.entry} viewId={c.id} height={c.height ?? 120} version={m.version} />
          </div>
        );
      })}
    </Sec>
  );
}

/** Under the hub tile's name. */
export function PluginsInfo() {
  const { t } = useI18n();
  const host = usePhonePlugins();
  const n = (host?.entries ?? []).filter((e) => e.info.enabled && e.manifest).length;
  return n ? <>{t("k.plugins.count", { n })}</> : null;
}
