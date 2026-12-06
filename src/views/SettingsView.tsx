import { AI_PRESETS } from "../lib/aiPresets";
import { RadarAiSettings } from "./library/radar/SettingsTab";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  AlertTriangle,
  Package,
  Check,
  ClipboardCopy,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderSync,
  GitBranch,
  Globe,
  Info,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogIn,
  Palette,
  PanelLeft,
  Pencil,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, errorText, isMac, type TemplateKind } from "../lib/api";
import { GMAIL_SCOPE, type AccountStatus, type AppInfo, type DeviceCode, type LatestRelease, type RepoInfo, type SyncProvider, type SyncStatus, type UpdateStatus, type ViewId } from "../lib/types";
import { MailNotifyPrefs } from "./mail/MailGroupsModal";
import { SignatureSettings } from "./mail/SignatureSettings";
import { LANGS, useI18n, type TKey } from "../i18n";
import { ACCENTS, FONT_SIZES, THEMES, usePrefs, type ThemeId } from "../lib/prefs";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { CloudSyncCard, PROVIDER_NAME, SyncWaitingBanner } from "../components/CloudSync";
import { ConnectorState, ConnectorSteps, ConnectorUpdateNotice, useConnector } from "../components/ConnectorGuide";
import { ymd } from "../lib/dates";
import { ModulesSection } from "./settings/ModulesSection";
import { PluginsSection } from "./settings/PluginsSection";
import { usePlugins } from "../lib/plugins/host";
import { text as ptext } from "../lib/plugins/manifest";
import { MODULES, useLayout } from "../lib/modules";

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
}

export type Section = "general" | "appearance" | "sidebar" | "plugins" | "templates" | "data" | "sync" | "desktop" | "accounts" | "browser" | "ai" | "license" | "about";

const SECTIONS: { id: Section; label: TKey; icon: typeof Globe }[] = [
  { id: "general", label: "settings.nav.general", icon: Globe },
  { id: "appearance", label: "settings.nav.appearance", icon: Palette },
  { id: "sidebar", label: "settings.nav.sidebar", icon: PanelLeft },
  { id: "plugins", label: "settings.nav.plugins", icon: Package },
  { id: "templates", label: "settings.nav.templates", icon: FileText },
  { id: "data", label: "settings.nav.data", icon: FolderSync },
  { id: "sync", label: "settings.nav.sync", icon: GitBranch },
  { id: "desktop", label: "settings.nav.desktop", icon: LayoutDashboard },
  { id: "accounts", label: "settings.nav.accounts", icon: LogIn },
  { id: "browser", label: "settings.nav.browser", icon: Puzzle },
  { id: "ai", label: "settings.nav.ai", icon: Sparkles },
  { id: "license", label: "settings.nav.license", icon: KeyRound },
  { id: "about", label: "settings.nav.about", icon: Info },
];

export function SettingsView({
  info,
  onInfo,
  sync,
  jump,
  onUpdate,
  onFeedback,
}: Props & {
  sync: SyncStatus | null;
  jump?: { section: Section; n: number } | null;
  onUpdate: (l: LatestRelease) => void;
  onFeedback: () => void;
}) {
  const { t } = useI18n();
  const [section, setSection] = useState<Section>(jump?.section ?? "general");
  useEffect(() => {
    if (jump) setSection(jump.section);
  }, [jump]);
  return (
    <div className="settings">
      <aside className="settings-nav">
        <div className="side-top" data-tauri-drag-region />
        <h1 className="settings-title">{t("nav.settings")}</h1>
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`nav-item ${section === id ? "active" : ""}`} onClick={() => setSection(id)}>
            <Icon size={16} />
            <span>{t(label)}</span>
          </button>
        ))}
      </aside>
      <div className="settings-body">
        <div className="settings-drag" data-tauri-drag-region />
        {section === "general" && <GeneralSection />}
        {section === "appearance" && <AppearanceSection />}
        {section === "sidebar" && <ModulesSection />}
        {section === "plugins" && <PluginsSection />}
        {section === "templates" && <TemplatesSection />}
        {section === "data" && <DataFolderSection info={info} onInfo={onInfo} />}
        {section === "sync" && <SyncSection info={info} onInfo={onInfo} sync={sync} />}
        {section === "desktop" && <DesktopSection info={info} onInfo={onInfo} />}
        {section === "accounts" && <GoogleSection info={info} onInfo={onInfo} />}
        {section === "browser" && <ConnectorSection />}
        {section === "ai" && <AiSection info={info} onInfo={onInfo} />}
        {section === "license" && <LicenseSection info={info} onInfo={onInfo} />}
        {section === "about" && <AboutSection info={info} onInfo={onInfo} onUpdate={onUpdate} onFeedback={onFeedback} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- general

function GeneralSection() {
  const { t } = useI18n();
  const { prefs, setPrefs } = usePrefs();
  const nav = useLayout();
  const views: { id: ViewId; label: TKey }[] = MODULES.filter((m) => !nav.isOff(m.id)).map((m) => ({ id: m.id, label: m.label }));
  return (
    <>
      <h2 className="section-title">{t("settings.nav.general")}</h2>
      <section className="card">
        <h3>{t("settings.general.language")}</h3>
        <p className="muted">{t("settings.general.languageHint")}</p>
        <div className="choice-row">
          {LANGS.map((l) => (
            <button key={l.id} className={`choice ${prefs.lang === l.id ? "on" : ""}`} onClick={() => setPrefs({ lang: l.id })}>
              {prefs.lang === l.id && <Check size={14} />} {l.label}
            </button>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>{t("settings.general.startView")}</h3>
        <div className="choice-row">
          {views.map((v) => (
            <button key={v.id} className={`choice ${prefs.startView === v.id ? "on" : ""}`} onClick={() => setPrefs({ startView: v.id })}>
              {prefs.startView === v.id && <Check size={14} />} {t(v.label)}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- appearance

const THEME_LABEL: Record<ThemeId, TKey> = {
  system: "theme.system",
  light: "theme.light",
  bright: "theme.bright",
  dark: "theme.dark",
  midnight: "theme.midnight",
};

function AppearanceSection() {
  const { t, lang } = useI18n();
  const { prefs, setPrefs } = usePrefs();
  const packs = (usePlugins()?.entries ?? []).filter((e) => e.manifest?.kind === "theme" && !e.blocked);
  return (
    <>
      <h2 className="section-title">{t("settings.nav.appearance")}</h2>
      {packs.length > 0 && (
        <section className="card">
          <h3>{t("plg.themePacks")}</h3>
          <p className="muted small">{t("plg.themePacksHint")}</p>
          <div className="choice-row">
            <button className={`choice ${!prefs.themePack ? "on" : ""}`} onClick={() => setPrefs({ themePack: "" })}>
              {!prefs.themePack && <Check size={14} />} {t("plg.noThemePack")}
            </button>
            {packs.map((e) => (
              <button key={e.info.id} className={`choice ${prefs.themePack === e.info.id ? "on" : ""}`} onClick={() => setPrefs({ themePack: e.info.id })}>
                {prefs.themePack === e.info.id && <Check size={14} />} {ptext(e.manifest!.name, lang)}
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="card">
        <h3>{t("settings.appearance.theme")}</h3>
        <div className="theme-grid">
          {THEMES.map((id) => (
            <button key={id} className={`theme-card ${prefs.theme === id ? "on" : ""}`} onClick={() => setPrefs({ theme: id })}>
              <span className={`theme-preview tp-${id}`}>
                <i className="tp-side" />
                <i className="tp-main">
                  <b />
                  <b />
                  <b style={{ background: prefs.accent }} />
                </i>
              </span>
              <span className="theme-name">
                {prefs.theme === id && <Check size={13} />} {t(THEME_LABEL[id])}
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>{t("settings.appearance.accent")}</h3>
        <div className="swatches">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              className={`swatch ${prefs.accent.toLowerCase() === a.color ? "on" : ""}`}
              style={{ background: a.color }}
              title={a.id}
              onClick={() => setPrefs({ accent: a.color })}
            >
              {prefs.accent.toLowerCase() === a.color && <Check size={14} color="#fff" />}
            </button>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>{t("settings.appearance.editorFont")}</h3>
        <div className="seg small fit">
          {FONT_SIZES.map((n) => (
            <button key={n} className={prefs.editorFontSize === n ? "on" : ""} onClick={() => setPrefs({ editorFontSize: n })}>
              {n}px
            </button>
          ))}
        </div>
        <p className="font-sample" style={{ fontSize: prefs.editorFontSize }}>
          {t("settings.appearance.fontSample")}
        </p>
      </section>
      <section className="card">
        <h3>{t("math.macros")}</h3>
        <p className="muted small">{t("math.help")}</p>
        <textarea
          className="macro-input"
          rows={4}
          defaultValue={prefs.mathMacros}
          placeholder={"\\R = \\mathbb{R}\n\\E = \\mathbb{E}"}
          spellCheck={false}
          onBlur={(e) => e.target.value !== prefs.mathMacros && setPrefs({ mathMacros: e.target.value })}
        />
        <p className="muted small">{t("math.macrosHint")}</p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- templates

const PLACEHOLDERS: Record<TemplateKind, { token: string; label: TKey }[]> = {
  daily: [
    { token: "{{date}}", label: "tpl.ph.date" },
    { token: "{{weekday}}", label: "tpl.ph.weekday" },
  ],
  weekly: [
    { token: "{{week}}", label: "tpl.ph.week" },
    { token: "{{start}}", label: "tpl.ph.start" },
    { token: "{{end}}", label: "tpl.ph.end" },
  ],
};

function TemplatesSection() {
  const { t, lang, fmt } = useI18n();
  const [kind, setKind] = useState<TemplateKind>("daily");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setError(null);
    setStatus(null);
    api
      .templateRead(kind)
      .then((s) => {
        setText(s);
        setSaved(s);
      })
      .catch((e) => setError(errorText(e)));
  }, [kind]);

  const dirty = text !== saved;

  const insert = (token: string) => {
    const el = area.current;
    if (!el) return setText((s) => s + token);
    const { selectionStart: a, selectionEnd: b } = el;
    const next = text.slice(0, a) + token + text.slice(b);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = a + token.length;
    });
  };

  const save = async () => {
    try {
      await api.templateWrite(kind, text);
      setSaved(text);
      setStatus(t("save.saved"));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const restore = async () => {
    try {
      setText(await api.templateDefault(kind, lang));
      setStatus(t("tpl.restored"));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const preview = useMemo(() => {
    const today = new Date();
    return text
      .split("{{date}}")
      .join(ymd(today))
      .split("{{weekday}}")
      .join(fmt.weekdayLong(today))
      .split("{{week}}")
      .join("2026-W41")
      .split("{{start}}")
      .join("2026-10-05")
      .split("{{end}}")
      .join("2026-10-11");
  }, [text, fmt]);

  return (
    <>
      <h2 className="section-title">{t("settings.nav.templates")}</h2>
      <section className="card">
        <div className="tpl-head">
          <div className="seg small fit">
            <button className={kind === "daily" ? "on" : ""} onClick={() => setKind("daily")}>
              {t("tpl.daily")}
            </button>
            <button className={kind === "weekly" ? "on" : ""} onClick={() => setKind("weekly")}>
              {t("tpl.weekly")}
            </button>
          </div>
          <span className="spacer" />
          {status && !dirty && <span className="muted small">{status}</span>}
          {dirty && <span className="muted small">{t("tpl.unsaved")}</span>}
          <button className="btn ghost" onClick={restore}>
            <RotateCcw size={14} /> {t("tpl.restore")}
          </button>
          <button className="btn primary" onClick={save} disabled={!dirty}>
            {t("common.save")}
          </button>
        </div>
        <p className="muted">{t("tpl.hint")}</p>
        <div className="tpl-tokens">
          {PLACEHOLDERS[kind].map((p) => (
            <button key={p.token} className="token" onClick={() => insert(p.token)} title={t(p.label)}>
              <code>{p.token}</code> <span>{t(p.label)}</span>
            </button>
          ))}
        </div>
        {error && <div className="banner error">{error}</div>}
        <div className="tpl-edit">
          <textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          <div className="tpl-preview">
            <div className="tpl-preview-label">{t("tpl.preview")}</div>
            <MarkdownEditor docKey={`preview:${preview}`} value={preview} readOnly toolbar={false} className="compact" />
          </div>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- data

function DataFolderSection({ info, onInfo }: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async () => {
    const path = await api.pickFolder(t("settings.data.pickTitle"));
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      onInfo(await api.setDataDir(path));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.data")}</h2>
      <section className="card">
        <h3>{t("settings.data.folder")}</h3>
        <p className="muted">{t("settings.data.desc")}</p>
        <div className="path-row">
          <code className="path">{info.dataDir ?? "—"}</code>
          <button className="btn" onClick={change} disabled={busy}>
            {busy ? t("settings.data.indexing") : t("settings.data.change")}
          </button>
          {info.dataDir && (
            <button className="btn ghost" onClick={() => api.revealInFolder(info.dataDir!)}>
              <FolderOpen size={15} /> {isMac ? t("common.revealMac") : t("common.revealWin")}
            </button>
          )}
        </div>
        {error && <div className="banner error">{error}</div>}
      </section>
      <section className="card">
        <h3>{t("settings.data.layout")}</h3>
        <pre className="layout-tree">{`Kero-Data/
├── journal/2026/10/2026-10-11.md
├── weekly/2026/2026-W41.md
├── templates/daily.md, weekly.md
├── library/<id>/paper.pdf, meta.json, notes.md, annotations.json
└── .kero/`}</pre>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- accounts

const GCP = {
  project: "https://console.cloud.google.com/projectcreate",
  calendarApi: "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com",
  gmailApi: "https://console.cloud.google.com/apis/library/gmail.googleapis.com",
  branding: "https://console.cloud.google.com/auth/branding",
  audience: "https://console.cloud.google.com/auth/audience",
  clients: "https://console.cloud.google.com/auth/clients",
};

/** How to make a Google OAuth client, with links straight to each Google Cloud page. */
function GoogleSetupSteps() {
  const { t } = useI18n();
  const open = (url: string) => void api.openUrl(url);
  const link = (url: string, label = t("gset.open")) => (
    <button className="btn tiny ghost gset-open" onClick={() => open(url)}>
      {label} <ExternalLink size={11} />
    </button>
  );
  return (
    <>
    <ol className="help gset">
      <li>
        <span>{t("gset.s1")}</span>
        {link(GCP.project)}
      </li>
      <li>
        <span>{t("gset.s2")}</span>
        {link(GCP.calendarApi, "Calendar API")}
        {link(GCP.gmailApi, t("gset.s2b"))}
      </li>
      <li>
        <span>{t("gset.s3")}</span>
        {link(GCP.branding)}
      </li>
      <li className="gset-important">
        <span>
          <b>{t("gset.s4")}</b>
          <span className="gset-warn">{t("gset.s4warn")}</span>
        </span>
        {link(GCP.audience)}
      </li>
      <li>
        <span>{t("gset.s5")}</span>
        {link(GCP.clients)}
      </li>
      <li>
        <span>{t("gset.s6")}</span>
      </li>
    </ol>
    <p className="muted small gset-modes">{t("gset.modes")}</p>
    </>
  );
}

function GoogleSection({ info, onInfo }: Props) {
  const { t } = useI18n();
  const [clientId, setClientId] = useState(info.googleClientId);
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(!info.hasGoogleClient);
  // With Kero's own Google sign-in, the OAuth client is only for people who want their own.
  const [advOpen, setAdvOpen] = useState(!info.googleBuiltin || info.googleOwnClient);
  const oneClick = info.googleBuiltin && !info.googleOwnClient;
  const [status, setStatus] = useState<Record<string, AccountStatus>>({});
  const [checking, setChecking] = useState(false);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const [ownId, setOwnId] = useState("");
  const [ownSecret, setOwnSecret] = useState("");

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const list = await api.googleAccountStatus();
      setStatus(Object.fromEntries(list.map((s) => [s.email, s])));
    } catch {
      /* keep the last result */
    } finally {
      setChecking(false);
    }
  }, []);

  const accountKey = info.accounts.map((a) => a.email).join(",");
  useEffect(() => {
    if (accountKey) void check();
  }, [accountKey, check]);

  const reauth = async (email: string) => {
    setBusyEmail(email);
    setError(null);
    try {
      onInfo(await api.googleReauthAccount(email));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyEmail(null);
      void check();
    }
  };

  const addOwn = async () => {
    setAdding(true);
    setError(null);
    try {
      onInfo(await api.googleAddAccount({ clientId: ownId.trim(), clientSecret: ownSecret.trim() }));
      setOwnOpen(false);
      setOwnId("");
      setOwnSecret("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAdding(false);
      void check();
    }
  };

  const saveClient = async () => {
    setSaving(true);
    setError(null);
    try {
      onInfo(await api.setGoogleClient(clientId, secret));
      setSecret("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  /** Back to the sign-in built into Kero (accounts keep the client they signed in with). */
  const backToBuiltin = async () => {
    setSaving(true);
    setError(null);
    try {
      onInfo(await api.setGoogleClient("", ""));
      setClientId("");
      setSecret("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    setAdding(true);
    setError(null);
    try {
      onInfo(await api.googleAddAccount());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAdding(false);
      void check();
    }
  };

  const remove = async (email: string) => {
    if (!(await api.confirm(t("google.removeConfirm", { email })))) return;
    try {
      onInfo(await api.googleRemoveAccount(email));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.accounts")}</h2>
      <section className="card">
        <h3>{t("google.accounts")}</h3>
        <p className="muted">{t("google.desc")}</p>
        <div className="accounts">
          {info.accounts.length === 0 && <div className="muted small">{t("google.none")}</div>}
          {info.accounts.map((a) => {
            const st = status[a.email];
            return (
              <div className={`account-row ${st && !st.ok ? "bad" : ""}`} key={a.email}>
                <i style={{ background: a.color }} />
                <div className="account-main">
                  <div className="account-title">
                    <b>{a.name || a.email}</b>
                    {st && (
                      <span className={`acct-pill ${st.ok ? "ok" : "bad"}`}>
                        {st.ok ? t("google.st.ok") : st.kind === "scopes" ? t("google.st.scopes") : st.kind === "network" ? t("google.st.network") : st.kind === "admin" ? t("google.st.admin") : t("google.st.relogin")}
                      </span>
                    )}
                    {st?.ownClient && <span className="acct-pill">{t("google.ownClientTag")}</span>}
                  </div>
                  <span className="muted small">{a.email}</span>
                  {st && !st.ok && st.message && <span className="acct-msg small">{st.message}</span>}
                </div>
                {st && !st.ok && st.kind !== "network" && (
                  <button className="btn small primary" onClick={() => reauth(a.email)} disabled={!!busyEmail || adding}>
                    {busyEmail === a.email ? <Loader2 size={13} className="spin" /> : <LogIn size={13} />} {t("google.relogin")}
                  </button>
                )}
                <button className="icon-btn" title={t("common.remove")} onClick={() => remove(a.email)}>
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
          <div className="inline-row">
            <button className="btn primary" onClick={add} disabled={!info.hasGoogleClient || adding}>
              {adding ? t("google.signingIn") : info.accounts.length === 0 ? t("google.signIn") : t("google.add")}
            </button>
            {info.accounts.length > 0 && (
              <button className="btn ghost" onClick={check} disabled={checking}>
                {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} {t("google.check")}
              </button>
            )}
            <button className="link" onClick={() => setOwnOpen((o) => !o)}>
              {t("google.addOwn")}
            </button>
          </div>
          {!info.hasGoogleClient && <span className="muted small">{t("google.needClient")}</span>}
          {oneClick && <span className="muted small">{t("google.builtinHint")}</span>}
          {ownOpen && (
            <div className="own-client">
              <p className="muted small">{t("google.ownHint")}</p>
              <div className="field-row">
                <label className="field grow">
                  <span>{t("google.clientId")}</span>
                  <input value={ownId} onChange={(e) => setOwnId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" />
                </label>
                <label className="field grow">
                  <span>{t("google.clientSecret")}</span>
                  <input type="password" value={ownSecret} onChange={(e) => setOwnSecret(e.target.value)} placeholder="GOCSPX-…" />
                </label>
              </div>
              <button className="btn" onClick={addOwn} disabled={adding || !ownId.trim() || !ownSecret.trim()}>
                {adding ? t("google.signingIn") : t("google.addWithOwn")}
              </button>
            </div>
          )}
        </div>
        {error && (
          <div className="banner error pre">
            <span className="grow">{error}</span>
            {error.includes("access_denied") && (
              <button className="btn small" onClick={() => void api.openUrl(GCP.audience)}>
                {t("gset.openTestUsers")}
              </button>
            )}
          </div>
        )}
        {!oneClick && <p className="muted small">{t("google.multiNote")}</p>}
      </section>

      {info.accounts.some((a) => a.scopes?.includes(GMAIL_SCOPE)) && (
        <section className="card">
          <h3>{t("mailnotif.title")}</h3>
          <MailNotifyPrefs info={info} onInfo={onInfo} />
        </section>
      )}

      {info.accounts.some((a) => a.scopes?.includes(GMAIL_SCOPE)) && (
        <section className="card">
          <h3>{t("sig.title")}</h3>
          <SignatureSettings accounts={info.accounts.filter((a) => a.scopes?.includes(GMAIL_SCOPE)).map((a) => a.email)} />
        </section>
      )}

      <section className="card">
        <div className="subsection-head">
          <h3>{info.googleBuiltin ? t("google.advanced") : t("google.client")}</h3>
          {info.googleBuiltin ? (
            <button className="link" onClick={() => setAdvOpen((o) => !o)}>
              {advOpen ? t("google.advHide") : t("google.advShow")}
            </button>
          ) : (
            <button className="link" onClick={() => setShowHelp((s) => !s)}>
              {showHelp ? t("google.hideHelp") : t("google.howTo")}
            </button>
          )}
        </div>
        {advOpen && (
          <>
            {info.googleBuiltin && (
              <p className="muted small">
                {t("google.advancedHint")}{" "}
                <button className="link" onClick={() => setShowHelp((s) => !s)}>
                  {showHelp ? t("google.hideHelp") : t("google.howTo")}
                </button>
              </p>
            )}
            {showHelp && <GoogleSetupSteps />}
            <div className="field-row">
              <label className="field grow">
                <span>{t("google.clientId")}</span>
                <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" />
              </label>
              <label className="field grow">
                <span>{t("google.clientSecret")}</span>
                <input
                  type="password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={info.googleOwnClient ? t("google.secretSaved") : "GOCSPX-…"}
                />
              </label>
            </div>
            <div className="inline-row">
              <button className="btn" onClick={saveClient} disabled={saving || !clientId.trim() || !secret.trim()}>
                {saving ? t("save.saving") : t("google.saveClient")}
              </button>
              {info.googleBuiltin && info.googleOwnClient && (
                <button className="btn ghost" onClick={backToBuiltin} disabled={saving}>
                  {t("google.useBuiltin")}
                </button>
              )}
            </div>
            <p className="muted small">{t("google.clientChangeNote")}</p>
          </>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- AI

/** Common services: address and kind of interface filled in for the user. */


function presetOf(provider: string, baseUrl: string): string {
  const url = baseUrl.trim().replace(/\/+$/, "");
  const p = AI_PRESETS.find((x) => x.baseUrl === url || (x.id === "anthropic" && /anthropic\.com/.test(url)));
  if (!p) return "custom";
  if (p.id === "anthropic" && provider === "openai") return "custom"; // Claude through the OpenAI-compatible layer
  return p.id;
}

function AiSection({ info, onInfo }: Props) {
  const { t } = useI18n();
  const [provider, setProvider] = useState<string>(info.ai.provider || (/anthropic\.com/.test(info.ai.baseUrl) ? "anthropic" : "openai"));
  const [baseUrl, setBaseUrl] = useState(info.ai.baseUrl);
  const [preset, setPreset] = useState(() => presetOf(info.ai.provider, info.ai.baseUrl));
  const [model, setModel] = useState(info.ai.model);
  const [petModel, setPetModel] = useState(info.ai.petModel ?? "");
  const [avatarModel, setAvatarModel] = useState(info.ai.avatarModel ?? "");
  const [apiKey, setApiKey] = useState("");
  const [allowGoogle, setAllowGoogle] = useState(info.ai.allowGoogle);
  const [autoBrief, setAutoBrief] = useState(info.ai.autoBrief);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (silent = false) => {
    setBusy("save");
    setError(null);
    try {
      onInfo(await api.aiSetConfig({ provider, baseUrl, model, petModel, avatarModel, allowGoogle, autoBrief, apiKey: apiKey.trim() ? apiKey.trim() : null }));
      setApiKey("");
      if (!silent) setMsg(t("save.saved"));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (!(await save(true))) return;
    setBusy("test");
    setMsg(null);
    setError(null);
    try {
      const list = await api.aiModels();
      setModels(list);
      setMsg(t("ai.testOk", { n: list.length }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const removeKey = async () => {
    try {
      onInfo(await api.aiSetConfig({ provider, baseUrl, model, petModel, avatarModel, allowGoogle, autoBrief, apiKey: "" }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.ai")}</h2>
      <ProNote info={info} />
      <section className="card">
        <h3>{t("ai.provider")}</h3>
        <p className="muted">{t("ai.providerHintV1")}</p>
        <div className="field-row">
          <label className="field grow">
            <span>{t("ai.service")}</span>
            <select
              value={preset}
              onChange={(e) => {
                const id = e.target.value;
                setPreset(id);
                setModels([]);
                const p = AI_PRESETS.find((x) => x.id === id);
                if (p) {
                  setProvider(p.provider);
                  setBaseUrl(p.baseUrl);
                  if (p.model && (!model.trim() || AI_PRESETS.some((x) => x.model === model))) setModel(p.model);
                }
              }}
            >
              {AI_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">{t("ai.custom")}</option>
            </select>
          </label>
          {preset === "custom" && (
            <label className="field grow">
              <span>{t("ai.kind")}</span>
              <select value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="openai">{t("ai.kind.openai")}</option>
                <option value="anthropic">{t("ai.kind.anthropic")}</option>
              </select>
            </label>
          )}
        </div>
        <label className="field">
          <span>{t("ai.baseUrl")}</span>
          <input
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              setPreset(presetOf(provider, e.target.value));
            }}
            placeholder={provider === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com/v1"}
          />
        </label>
        {provider === "anthropic" && <p className="muted small">{t("ai.claudeNative")}</p>}
        <div className="field-row">
          <label className="field grow">
            <span>API Key</span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={info.ai.hasKey ? t("ai.keySaved") : "sk-…"}
            />
          </label>
          <label className="field grow">
            <span>{t("ai.model")}</span>
            <input value={model} onChange={(e) => setModel(e.target.value)} list="ai-models" placeholder={AI_PRESETS.find((p) => p.id === preset)?.model || ""} />
            <datalist id="ai-models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>
        <div className="field-row">
          <label className="field grow">
            <span>{t("ai.petModel")}</span>
            <input value={petModel} onChange={(e) => setPetModel(e.target.value)} list="ai-models" placeholder={t("ai.sameModel")} />
          </label>
          <label className="field grow">
            <span>{t("ai.avatarModel")}</span>
            <input value={avatarModel} onChange={(e) => setAvatarModel(e.target.value)} list="ai-models" placeholder={t("ai.sameModel")} />
          </label>
        </div>
        <p className="muted small">{t("ai.modelsHint")}</p>
        <label className="check">
          <input type="checkbox" checked={allowGoogle} onChange={(e) => setAllowGoogle(e.target.checked)} /> {t("ai.allowGoogle")}
        </label>
        <label className="check">
          <input type="checkbox" checked={autoBrief} onChange={(e) => setAutoBrief(e.target.checked)} /> {t("ai.autoBrief")}
        </label>
        <div className="inline-row">
          <button className="btn primary" onClick={() => save()} disabled={!!busy}>
            {busy === "save" ? <Loader2 size={14} className="spin" /> : null} {t("common.save")}
          </button>
          <button className="btn" onClick={test} disabled={!!busy || (!info.ai.hasKey && !apiKey.trim())}>
            {busy === "test" ? <Loader2 size={14} className="spin" /> : null} {t("ai.test")}
          </button>
          {info.ai.hasKey && (
            <button className="btn danger-ghost" onClick={removeKey}>
              {t("ai.removeKey")}
            </button>
          )}
        </div>
        {msg && <div className="banner ok">{msg}</div>}
        {error && <div className="banner error pre">{error}</div>}
      </section>
      <RadarAiSettings info={info} onInfo={onInfo} />
      <section className="card">
        <h3>{t("ai.privacy")}</h3>
        <p className="muted">{t("ai.privacyHint")}</p>
      </section>
    </>
  );
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) =>
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    });
  return { copied, copy };
}

// ---------------------------------------------------------------- desktop overview

function DesktopSection({ info, onInfo }: Props) {
  const { t } = useI18n();
  const w = info.widget;
  const [opacity, setOpacity] = useState(Math.round((w.opacity ?? 0.72) * 100));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const configure = async (patch: Partial<{ level: string; effect: string; opacity: number; allSpaces: boolean }>) => {
    setError(null);
    try {
      onInfo(
        await api.widgetConfigure({
          level: w.level,
          effect: w.effect,
          opacity: w.opacity,
          allSpaces: w.allSpaces,
          ...patch,
        }),
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      onInfo(await api.widgetSetEnabled(enabled));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const onOpacity = (v: number) => {
    setOpacity(v);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void configure({ opacity: v / 100 }), 250);
  };

  const levels: { id: string; label: TKey; hint: TKey }[] = [
    { id: "bottom", label: "desk.level.bottom", hint: "desk.level.bottomHint" },
    { id: "normal", label: "desk.level.normal", hint: "desk.level.normalHint" },
    { id: "top", label: "desk.level.top", hint: "desk.level.topHint" },
  ];
  const effects: { id: string; label: TKey }[] = [
    { id: "blur", label: "desk.effect.blur" },
    { id: "none", label: "desk.effect.none" },
    ...(info.platform === "windows" ? [{ id: "mica", label: "desk.effect.mica" as TKey }] : []),
  ];

  return (
    <>
      <h2 className="section-title">{t("settings.nav.desktop")}</h2>
      <ProNote info={info} />
      <section className="card">
        <div className="subsection-head">
          <h3>{t("desk.title")}</h3>
          <label className="switch">
            <input type="checkbox" checked={w.enabled} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
            <span>{w.enabled ? t("mcpr.on") : t("mcpr.off")}</span>
          </label>
        </div>
        <p className="muted">{t("desk.desc")}</p>
        {w.enabled && (
          <div className="inline-row">
            <button
              className="btn"
              onClick={async () => {
                try {
                  await api.widgetEdit(true);
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              <Pencil size={14} /> {t("w.editLayout")}
            </button>
            <button
              className="btn ghost"
              onClick={async () => {
                await api.widgetSaveLayout(null);
                setMsg(t("desk.resetDone"));
              }}
            >
              <RotateCcw size={14} /> {t("w.resetLayout")}
            </button>
          </div>
        )}
        {msg && <div className="banner ok">{msg}</div>}
        {error && <div className="banner error pre">{error}</div>}
      </section>

      <section className="card">
        <h3>{t("desk.appearance")}</h3>
        <div className="field">
          <span>{t("desk.level")}</span>
          <div className="choice-cards">
            {levels.map((l) => (
              <button key={l.id} className={`choice-card ${w.level === l.id ? "on" : ""}`} onClick={() => void configure({ level: l.id })}>
                <b>{t(l.label)}</b>
                <span>{t(l.hint)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>{t("desk.effect")}</span>
          <div className="segmented">
            {effects.map((e) => (
              <button key={e.id} className={w.effect === e.id ? "on" : ""} onClick={() => void configure({ effect: e.id })}>
                {t(e.label)}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>
            {t("desk.opacity")} · {opacity}%
          </span>
          <input type="range" min={20} max={100} step={2} value={opacity} onChange={(e) => onOpacity(Number(e.target.value))} />
        </label>
        {info.platform === "macos" && (
          <label className="check">
            <input type="checkbox" checked={w.allSpaces} onChange={(e) => void configure({ allSpaces: e.target.checked })} /> {t("desk.allSpaces")}
          </label>
        )}
      </section>

      <section className="card">
        <h3>{t("desk.howTitle")}</h3>
        <ul className="help plain">
          <li>{t("desk.how1")}</li>
          <li>{t("desk.how2")}</li>
          <li>{t("desk.how3")}</li>
          {info.platform === "windows" && <li>{t("desk.howWin")}</li>}
        </ul>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- GitHub sync

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
const CLOUD_RE = /dropbox|onedrive|google ?drive|googledrive|icloud|mobile documents|box sync|坚果云|百度网盘/i;

function SyncLine({ sync }: { sync: SyncStatus | null }) {
  const { t, locale } = useI18n();
  if (!sync || sync.state === "off") return <div className="status-line">{t("sync.state.off")}</div>;
  if (sync.state === "syncing")
    return (
      <div className="status-line busy">
        <Loader2 size={14} className="spin" /> {t("sync.state.syncing")}
        {sync.phase && <span className="muted"> · {t(`sync.phase.${sync.phase}` as TKey)}</span>}
      </div>
    );
  if (sync.state === "error")
    return (
      <div className="status-line err">
        <AlertTriangle size={14} /> {t("sync.state.error")}
      </div>
    );
  return (
    <div className="status-line ok">
      <i />
      {sync.lastSync
        ? t("sync.state.idle", { time: formatDistanceToNow(new Date(sync.lastSync), { addSuffix: true, locale }) })
        : t("sync.state.never")}
    </div>
  );
}

function SyncSection({ info, onInfo, sync }: Props & { sync: SyncStatus | null }) {
  const { t } = useI18n();
  const gh = info.github;
  const [clientId, setClientId] = useState(gh.clientId);
  const [token, setToken] = useState("");
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(!gh.clientId);
  const pollGen = useRef(0);
  const [repos, setRepos] = useState<RepoInfo[] | null>(null);
  const [repo, setRepo] = useState(gh.repo);
  const [newName, setNewName] = useState("kero-data");
  const [autoSync, setAutoSync] = useState(gh.autoSync);
  const [intervalMin, setIntervalMin] = useState(gh.intervalMin);
  const [syncPdfs, setSyncPdfs] = useState(gh.syncPdfs);
  const [deviceName, setDeviceName] = useState(gh.deviceName);
  const { copied, copy } = useCopy();

  useEffect(
    () => () => {
      pollGen.current++;
    },
    [],
  );
  useEffect(() => {
    setRepo(gh.repo);
    setDeviceName(gh.deviceName);
  }, [gh.repo, gh.deviceName]);

  const loadRepos = useCallback(async () => {
    try {
      setRepos(await api.githubRepos());
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    if (gh.connected) loadRepos();
  }, [gh.connected, loadRepos]);

  const login = async () => {
    setError(null);
    setBusy("login");
    try {
      const code = await api.githubDeviceStart(clientId.trim());
      setDevice(code);
      const gen = ++pollGen.current;
      let interval = Math.max(1, code.interval);
      const deadline = Date.now() + code.expiresIn * 1000;
      let done = false;
      while (gen === pollGen.current && Date.now() < deadline) {
        await sleep(interval * 1000);
        if (gen !== pollGen.current) break;
        const r = await api.githubDevicePoll(code.deviceCode);
        if (r.status === "ok" && r.info) {
          onInfo(r.info);
          done = true;
          break;
        }
        if (r.status === "slow_down") interval += 5;
      }
      if (!done && gen === pollGen.current) setError(t("sync.codeExpired"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setDevice(null);
      setBusy(null);
    }
  };

  const applyToken = async () => {
    setError(null);
    setBusy("token");
    try {
      onInfo(await api.githubSetToken(token.trim()));
      setToken("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    if (!(await api.confirm(t("sync.disconnectConfirm")))) return;
    try {
      onInfo(await api.githubDisconnect());
      setRepos(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const create = async () => {
    setError(null);
    setBusy("create");
    try {
      const r = await api.githubCreateRepo(newName.trim());
      setRepos((rs) => [r, ...(rs ?? []).filter((x) => x.fullName !== r.fullName)]);
      setRepo(r.fullName);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const save = async (repoName = repo) => {
    setError(null);
    setBusy("save");
    try {
      onInfo(await api.githubConfigure({ repo: repoName, autoSync, intervalMin, syncPdfs, deviceName }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setError(null);
    try {
      await api.syncNow();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const fullPath = (rel: string) => {
    const root = info.dataDir ?? "";
    const sep = root.includes("\\") ? "\\" : "/";
    return root.replace(/[\\/]+$/, "") + sep + rel.split("/").join(sep);
  };

  const selected = repos?.find((r) => r.fullName === repo);
  const report = sync?.report;
  const onCloud = CLOUD_RE.test(info.dataDir ?? "");
  const provider: SyncProvider = (info.cloud.provider || "github") as SyncProvider;
  const cloudActive = provider !== "github" && info.cloud.connected && info.cloud.accountProvider === provider;
  const active = provider === "github" ? gh.connected && !!gh.repo : cloudActive;

  const switchProvider = async (p: SyncProvider) => {
    if (p === provider) return;
    if (active && !(await api.confirm(t("cloud.switchConfirm", { from: PROVIDER_NAME[provider], to: PROVIDER_NAME[p] })))) return;
    setError(null);
    try {
      onInfo(await api.syncSettings({ provider: p, folder: info.cloud.folder, autoSync, intervalMin, syncPdfs, deviceName }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openRemote = async () => {
    if (provider === "github") return void api.openUrl(`https://github.com/${gh.repo}`);
    try {
      void api.openUrl(await api.cloudWebUrl());
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.sync")}</h2>
      <ProNote info={info} />
      <section className="card">
        <h3>{t("cloud.method")}</h3>
        <p className="muted small">{t("cloud.methodHint")}</p>
        <div className="segmented sync-provider">
          {(["github", "onedrive", "dropbox"] as const).map((p) => (
            <button key={p} className={provider === p ? "on" : ""} onClick={() => void switchProvider(p)}>
              {PROVIDER_NAME[p]}
            </button>
          ))}
        </div>
      </section>
      {provider !== "github" && <CloudSyncCard info={info} onInfo={onInfo} provider={provider} dataInCloudFolder={onCloud} />}
      {provider === "github" && (
      <section className="card">
        <h3>{t("sync.account")}</h3>
        <p className="muted">{t("sync.desc")}</p>
        {gh.connected ? (
          <div className="account-row">
            {gh.avatar ? <img className="gh-avatar" src={gh.avatar} alt="" /> : <i style={{ background: "var(--accent)" }} />}
            <div className="account-main">
              <b>@{gh.login}</b>
              <span className="muted small">{t("sync.connected")}</span>
            </div>
            <button className="btn small danger-ghost" onClick={disconnect}>
              {t("sync.disconnect")}
            </button>
          </div>
        ) : device ? (
          <div className="device-code">
            <span className="muted small">{t("sync.enterCode")}</span>
            <div className="device-code-row">
              <code>{device.userCode}</code>
              <button className="btn small ghost" onClick={() => copy("code", device.userCode)}>
                {copied === "code" ? <Check size={13} /> : <ClipboardCopy size={13} />} {copied === "code" ? t("ai.copied") : t("common.copy")}
              </button>
            </div>
            <div className="inline-row">
              <button className="btn" onClick={() => api.openUrl(device.verificationUri)}>
                <ExternalLink size={14} /> {device.verificationUri.replace(/^https:\/\//, "")}
              </button>
              <span className="muted small">
                <Loader2 size={13} className="spin" /> {t("sync.waiting")}
              </span>
              <button
                className="link"
                onClick={() => {
                  pollGen.current++;
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="subsection-head">
              <b className="small">{t("sync.oauthTitle")}</b>
              <button className="link" onClick={() => setShowHelp((s) => !s)}>
                {showHelp ? t("google.hideHelp") : t("google.howTo")}
              </button>
            </div>
            {showHelp && (
              <ol className="help">
                <li>
                  <a onClick={() => api.openUrl("https://github.com/settings/applications/new")}>GitHub → New OAuth App</a> — {t("sync.help1")}
                </li>
                <li>{t("sync.help2")}</li>
                <li>{t("sync.help3")}</li>
              </ol>
            )}
            <div className="field-row">
              <label className="field grow">
                <span>Client ID</span>
                <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Ov23li…" />
              </label>
            </div>
            <div className="inline-row">
              <button className="btn primary" onClick={login} disabled={!clientId.trim() || !!busy}>
                {busy === "login" ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />} {t("sync.login")}
              </button>
            </div>
            <div className="or-divider">
              <span>{t("sync.or")}</span>
            </div>
            <p className="muted small">
              {t("sync.tokenHint")}{" "}
              <a onClick={() => api.openUrl("https://github.com/settings/personal-access-tokens/new")}>{t("sync.createToken")}</a>
            </p>
            <div className="field-row align-end">
              <label className="field grow">
                <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" />
              </label>
              <button className="btn" onClick={applyToken} disabled={!token.trim() || !!busy}>
                {busy === "token" ? <Loader2 size={14} className="spin" /> : null} {t("sync.useToken")}
              </button>
            </div>
          </>
        )}
        {error && <div className="banner error pre">{error}</div>}
      </section>
      )}

      {provider === "github" && gh.connected && (
        <section className="card">
          <h3>{t("sync.repoTitle")}</h3>
          {onCloud && (
            <div className="banner warn">
              <AlertTriangle size={14} /> {t("sync.cloudWarn")}
            </div>
          )}
          <div className="field-row align-end">
            <label className="field grow">
              <span>{t("sync.repo")}</span>
              <select value={repo} onChange={(e) => setRepo(e.target.value)}>
                <option value="">{repos ? t("sync.chooseRepo") : t("common.loading")}</option>
                {repos?.map((r) => (
                  <option key={r.fullName} value={r.fullName} disabled={!r.canPush}>
                    {r.fullName}
                    {r.private ? "" : ` · ${t("sync.public")}`}
                  </option>
                ))}
                {repo && repos && !repos.some((r) => r.fullName === repo) && <option value={repo}>{repo}</option>}
              </select>
            </label>
            <button className="icon-btn" title={t("sync.refresh")} onClick={loadRepos}>
              <RefreshCw size={15} />
            </button>
          </div>
          <div className="field-row align-end">
            <label className="field grow">
              <span>{t("sync.newRepo")}</span>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} />
            </label>
            <button className="btn" onClick={create} disabled={!newName.trim() || !!busy}>
              {busy === "create" ? <Loader2 size={14} className="spin" /> : null} {t("sync.create")}
            </button>
          </div>
          {selected && !selected.private && (
            <div className="banner warn">
              <AlertTriangle size={14} /> {t("sync.publicWarn")}
            </div>
          )}
          <label className="check">
            <input type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} /> {t("sync.auto")}
          </label>
          <div className="field-row">
            <label className="field">
              <span>{t("sync.interval")}</span>
              <select value={intervalMin} onChange={(e) => setIntervalMin(Number(e.target.value))} disabled={!autoSync}>
                {[5, 10, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    {t("sync.minutes", { n })}
                  </option>
                ))}
              </select>
            </label>
            <label className="field grow">
              <span>{t("sync.deviceName")}</span>
              <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={syncPdfs} onChange={(e) => setSyncPdfs(e.target.checked)} /> {t("sync.pdfs")}
          </label>
          <p className="muted small">{t("sync.pdfsHint")}</p>
          <div className="inline-row">
            <button className="btn primary" onClick={() => save()} disabled={!!busy || !repo}>
              {busy === "save" ? <Loader2 size={14} className="spin" /> : null} {t("sync.save")}
            </button>
            {gh.repo && (
              <button
                className="btn ghost"
                onClick={() => {
                  setRepo("");
                  save("");
                }}
                disabled={!!busy}
              >
                {t("sync.stop")}
              </button>
            )}
          </div>
        </section>
      )}

      {provider !== "github" && error && <div className="banner error pre">{error}</div>}
      {active && (
        <section className="card">
          <div className="subsection-head">
            <h3>{t("sync.statusTitle")}</h3>
            <div className="inline-row">
              <button className="btn small ghost" onClick={() => void openRemote()}>
                <ExternalLink size={13} /> {provider === "github" ? gh.repo : `${PROVIDER_NAME[provider]} · ${info.cloud.folder}`}
              </button>
              <button className="btn small" onClick={syncNow} disabled={sync?.state === "syncing"}>
                <RefreshCw size={13} className={sync?.state === "syncing" ? "spin" : ""} /> {t("sync.now")}
              </button>
            </div>
          </div>
          <SyncLine sync={sync} />
          {sync?.waiting ? (
            <SyncWaitingBanner waiting={sync.waiting} name={PROVIDER_NAME[provider]} syncing={sync.state === "syncing"} />
          ) : (
            sync?.state === "error" && sync.error && <div className="banner error pre">{sync.error}</div>
          )}
          {report && (
            <div className="sync-report">
              <span>↓ {t("sync.downloaded", { n: report.downloaded })}</span>
              <span>↑ {t("sync.uploaded", { n: report.uploaded })}</span>
              {report.deletedLocal + report.deletedRemote > 0 && <span>✕ {t("sync.deleted", { n: report.deletedLocal + report.deletedRemote })}</span>}
              {report.pending > 0 && <span className="warn-text">{t("sync.pending", { n: report.pending })}</span>}
            </div>
          )}
          {report && report.conflicts.length > 0 && (
            <div className="banner warn">
              <div>
                <b>{t("sync.conflicts", { n: report.conflicts.length })}</b>
                <p className="small">{t("sync.conflictsHint")}</p>
                <ul className="file-list">
                  {report.conflicts.map((c) => (
                    <li key={c}>
                      <code>{c}</code>
                      <button className="link" onClick={() => api.revealInFolder(fullPath(c))}>
                        {isMac ? t("common.revealMac") : t("common.revealWin")}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {report && report.skipped.length > 0 && (
            <div className="banner warn">
              <div>
                <b>{t("sync.skipped", { n: report.skipped.length })}</b>
                <ul className="file-list">
                  {report.skipped.map((c) => (
                    <li key={c}>
                      <code>{c}</code>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {report?.warning && <div className="banner warn pre">{report.warning}</div>}
          <p className="muted small">{provider === "github" ? t("sync.howItWorks") : t("cloud.howItWorks", { name: PROVIDER_NAME[provider] })}</p>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- license

export function ProNote({ info, onUnlock }: { info: AppInfo; onUnlock?: () => void }) {
  const { t } = useI18n();
  if (info.license.pro) return null;
  return (
    <div className="banner warn">
      <KeyRound size={14} />
      <span>{t("lic.proLocked")}</span>
      {onUnlock && (
        <button className="link" onClick={onUnlock}>
          {t("lic.enterKey")}
        </button>
      )}
    </div>
  );
}

function LicenseSection({ info, onInfo }: Props) {
  const { t, fmt } = useI18n();
  const lic = info.license;
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (name: string, fn: () => Promise<AppInfo>, ok: string) => {
    setBusy(name);
    setError(null);
    setMsg(null);
    try {
      onInfo(await fn());
      setMsg(ok);
      setKey("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const deactivate = async () => {
    if (!(await api.confirm(lic.beta ? t("beta.deactivateConfirm") : t("lic.deactivateConfirm")))) return;
    await run("deactivate", api.licenseDeactivate, t("lic.deactivated"));
  };

  const headline =
    lic.state === "active"
      ? lic.beta
        ? t("beta.active")
        : t("lic.state.active")
      : lic.state === "trial"
        ? t("lic.state.trial", { n: lic.trialDaysLeft })
        : lic.state === "expired"
          ? t("lic.state.expired")
          : lic.state === "offline"
            ? t("lic.state.offline")
            : t("lic.state.unchecked");

  return (
    <>
      <h2 className="section-title">{t("settings.nav.license")}</h2>
      <section className={`card license-card ${lic.state}`}>
        <div className="license-head">
          <KeyRound size={20} />
          <div>
            <h3>{headline}</h3>
            {lic.state === "active" && (
              <p className="muted small">
                {[lic.name || lic.email, lic.product].filter(Boolean).join(" · ")}
                {lic.keyHint ? ` · ${lic.keyHint}` : ""}
              </p>
            )}
            {lic.state === "trial" && <p className="muted small">{t("lic.trialHint")}</p>}
            {lic.state === "expired" && <p className="muted small">{t("lic.expiredHint")}</p>}
            {lic.state === "unchecked" && <p className="muted small">{t("lic.uncheckedHint")}</p>}
          </div>
        </div>
        {lic.state === "active" && (
          <div className="license-facts">
            <span>
              {t("lic.devices")}{" "}
              <b>
                {lic.activationUsage ?? "?"} / {lic.activationLimit ?? 3}
              </b>
            </span>
            <span>
              {t("lic.thisDevice")} <b>{lic.deviceName}</b>
            </span>
            {lic.lastValidated && (
              <span>
                {t("lic.lastChecked")} <b>{fmt.date(new Date(lic.lastValidated))}</b>
              </span>
            )}
          </div>
        )}
        {lic.state !== "active" && lic.state !== "unchecked" && (
          <>
            <div className="field-row align-end">
              <label className="field grow">
                <span>{t("lic.key")}</span>
                <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" spellCheck={false} />
              </label>
              <button className="btn primary" disabled={!key.trim() || !!busy} onClick={() => run("activate", () => api.licenseActivate(key), t("lic.activated"))}>
                {busy === "activate" ? <Loader2 size={14} className="spin" /> : null} {t("lic.activate")}
              </button>
            </div>
            <div className="inline-row">
              <button className="btn" onClick={() => api.openUrl(lic.buyUrl)}>
                <ExternalLink size={14} /> {t("lic.buy")}
              </button>
              <span className="muted small">{t("lic.buyHint")}</span>
            </div>
          </>
        )}
        {lic.state === "active" && (
          <div className="inline-row">
            <button className="btn" disabled={!!busy} onClick={() => run("refresh", api.licenseRefresh, t("lic.checked"))}>
              {busy === "refresh" ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} {t("lic.check")}
            </button>
            <button className="btn danger-ghost" disabled={!!busy} onClick={deactivate}>
              {t("lic.deactivate")}
            </button>
          </div>
        )}
        {msg && <div className="banner ok">{msg}</div>}
        {error && <div className="banner error pre">{error}</div>}
      </section>
      <section className="card">
        <h3>{t("lic.howTitle")}</h3>
        <ul className="help plain">
          {lic.beta ? (
            <>
              <li>{t("beta.how1")}</li>
              <li>{t("beta.how2")}</li>
              <li>{t("beta.how3")}</li>
            </>
          ) : (
            <>
              <li>{t("lic.how1")}</li>
              <li>{t("lic.how2")}</li>
              <li>{t("lic.how3")}</li>
              <li>{t("lic.how4")}</li>
            </>
          )}
        </ul>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- about

export const SITE_URL = "https://mingshanhe.github.io/Kero-app/";

function DiagnosticsCard() {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copyReport = async () => {
    const text = await api.diagReport(null);
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className="card">
      <h2>{t("diag.title")}</h2>
      <p className="muted">{t("diag.desc")}</p>
      <div className="about-links">
        <button
          className="btn ghost"
          onClick={async () => {
            const dir = await api.diagLogDir();
            if (dir) void api.revealInFolder(dir);
          }}
        >
          <FolderOpen size={14} /> {t("diag.openLogs")}
        </button>
        <button className="btn ghost" onClick={copyReport}>
          {copied ? <Check size={14} /> : <ClipboardCopy size={14} />} {copied ? t("ai.copied") : t("diag.copy")}
        </button>
      </div>
    </section>
  );
}

function ConnectorSection() {
  const { t } = useI18n();
  const { prefs, setPrefs } = usePrefs();
  const c = useConnector();
  const st = c.st;
  const on = !prefs.connectorOff;
  return (
    <>
      <h2 className="section-title">{t("settings.nav.browser")}</h2>
      <section className="card">
        <div className="subsection-head">
          <h3>{t("conn.title")}</h3>
          <label className="switch">
            <input type="checkbox" checked={on} onChange={(e) => setPrefs({ connectorOff: !e.target.checked })} />
            <span>{on ? t("mcpr.on") : t("mcpr.off")}</span>
          </label>
        </div>
        <p className="muted">{t("conn.desc")}</p>
        <p>
          <span className={`connector-status ${on && st?.port ? "on" : ""}`}>
            {!on ? t("conn.off") : st?.port ? t("conn.listening", { port: st.port }) : t("conn.noPort")}
          </span>
        </p>
        <p className="small">
          <ConnectorState c={c} />
        </p>
        <p className="muted small">{t("conn.safety")}</p>
      </section>
      <ConnectorUpdateNotice c={c} />
      <section className="card">
        <h3>{t("conn.install")}</h3>
        <p className="muted small">{t("conn.folderInstall")}</p>
        <ConnectorSteps c={c} />
        <p className="muted small">{t("conn.update", { v: c.bundled })}</p>
      </section>
      <section className="card">
        <h3>{t("conn.useTitle")}</h3>
        <p className="muted">{t("conn.use")}</p>
      </section>
    </>
  );
}

function AboutSection({
  info,
  onInfo,
  onUpdate,
  onFeedback,
}: {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  onUpdate: (l: LatestRelease) => void;
  onFeedback: () => void;
}) {
  const { t, lang, locale } = useI18n();
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    api.updateStatus().then(setStatus).catch(() => {});
  }, []);

  const check = async () => {
    setChecking(true);
    try {
      const s = await api.updateCheck();
      setStatus(s);
      if (s.available && s.latest) onUpdate(s.latest);
    } catch (e) {
      setStatus((p) => ({ current: info.version, available: false, latest: null, checkedAt: null, skipped: false, ...p, error: errorText(e) }));
    } finally {
      setChecking(false);
    }
  };

  const setAuto = (autoCheck: boolean) => {
    api.updatePrefs({ autoCheck }).then(onInfo).catch(() => {});
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.about")}</h2>
      <section className="card about">
        <img src="/kero.svg" width={56} height={56} alt="" />
        <div>
          <h3>Kero v{info.version}</h3>
          <p className="muted">{t("about.tagline")}</p>
        </div>
      </section>
      <section className="card about-updates">
        <h2>{t("upd.title")}</h2>
        <p className="muted">{t("upd.free")}</p>
        <div className="inline-row">
          <button className="btn" onClick={check} disabled={checking}>
            {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} {checking ? t("upd.checking") : t("upd.check")}
          </button>
          {status?.available && status.latest && !checking && (
            <button className="btn primary" onClick={() => status.latest && onUpdate(status.latest)}>
              {t("upd.available", { v: status.latest.version })}
            </button>
          )}
        </div>
        {status && !checking && (
          <p className="muted small">
            {status.error
              ? t("upd.failed", { e: status.error })
              : status.checkedAt && !status.available
                ? t("upd.upToDate", { v: info.version })
                : ""}
            {status.checkedAt && ` · ${t("upd.lastChecked", { time: formatDistanceToNow(new Date(status.checkedAt), { addSuffix: true, locale }) })}`}
          </p>
        )}
        <label className="check">
          <input type="checkbox" checked={info.update.autoCheck} onChange={(e) => setAuto(e.target.checked)} /> {t("upd.auto")}
        </label>
      </section>
      <section className="card">
        <h2>{t("about.support")}</h2>
        <p className="muted">{t("about.supportDesc")}</p>
        <div className="about-links">
          <button className="btn primary" onClick={onFeedback}>
            {t("about.feedback")}
          </button>
          <button className="btn ghost" onClick={() => void api.openUrl(info.feedback.issuesUrl)}>
            {t("fb.browse")}
          </button>
          <button className="btn ghost" onClick={() => void api.openUrl(SITE_URL)}>
            {t("about.website")}
          </button>
          <button className="btn ghost" onClick={() => void api.openUrl(`${SITE_URL}privacy.html?lang=${lang}`)}>
            {t("about.privacy")}
          </button>
        </div>
      </section>
      <DiagnosticsCard />
    </>
  );
}
