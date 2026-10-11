import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ClipboardCopy, FileText, FolderOpen, FolderSync, Globe, Info, Loader2, LogIn, Palette, Plug, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { api, errorText, isMac, type TemplateKind } from "../lib/api";
import type { AppInfo, ViewId } from "../lib/types";
import { LANGS, useI18n, type TKey } from "../i18n";
import { ACCENTS, FONT_SIZES, THEMES, usePrefs, type ThemeId } from "../lib/prefs";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { ymd } from "../lib/dates";

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
}

type Section = "general" | "appearance" | "templates" | "data" | "accounts" | "ai" | "mcp" | "about";

const SECTIONS: { id: Section; label: TKey; icon: typeof Globe }[] = [
  { id: "general", label: "settings.nav.general", icon: Globe },
  { id: "appearance", label: "settings.nav.appearance", icon: Palette },
  { id: "templates", label: "settings.nav.templates", icon: FileText },
  { id: "data", label: "settings.nav.data", icon: FolderSync },
  { id: "accounts", label: "settings.nav.accounts", icon: LogIn },
  { id: "ai", label: "settings.nav.ai", icon: Sparkles },
  { id: "mcp", label: "settings.nav.mcp", icon: Plug },
  { id: "about", label: "settings.nav.about", icon: Info },
];

export function SettingsView({ info, onInfo }: Props) {
  const { t } = useI18n();
  const [section, setSection] = useState<Section>("general");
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
        {section === "templates" && <TemplatesSection />}
        {section === "data" && <DataFolderSection info={info} onInfo={onInfo} />}
        {section === "accounts" && <GoogleSection info={info} onInfo={onInfo} />}
        {section === "ai" && <AiSection info={info} onInfo={onInfo} />}
        {section === "mcp" && <McpSection />}
        {section === "about" && <AboutSection info={info} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- general

function GeneralSection() {
  const { t } = useI18n();
  const { prefs, setPrefs } = usePrefs();
  const views: { id: ViewId; label: TKey }[] = [
    { id: "today", label: "nav.today" },
    { id: "journal", label: "nav.journal" },
    { id: "calendar", label: "nav.calendar" },
    { id: "library", label: "nav.library" },
    { id: "mail", label: "nav.mail" },
  ];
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
  const { t } = useI18n();
  const { prefs, setPrefs } = usePrefs();
  return (
    <>
      <h2 className="section-title">{t("settings.nav.appearance")}</h2>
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

function GoogleSection({ info, onInfo }: Props) {
  const { t } = useI18n();
  const [clientId, setClientId] = useState(info.googleClientId);
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(!info.hasGoogleClient);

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

  const add = async () => {
    setAdding(true);
    setError(null);
    try {
      onInfo(await api.googleAddAccount());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAdding(false);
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
          {info.accounts.map((a) => (
            <div className="account-row" key={a.email}>
              <i style={{ background: a.color }} />
              <div className="account-main">
                <b>{a.name || a.email}</b>
                <span className="muted small">{a.email}</span>
              </div>
              <button className="icon-btn" title={t("common.remove")} onClick={() => remove(a.email)}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button className="btn primary" onClick={add} disabled={!info.hasGoogleClient || adding}>
            {adding ? t("google.signingIn") : t("google.add")}
          </button>
          {!info.hasGoogleClient && <span className="muted small">{t("google.needClient")}</span>}
        </div>
      </section>

      <section className="card">
        <div className="subsection-head">
          <h3>{t("google.client")}</h3>
          <button className="link" onClick={() => setShowHelp((s) => !s)}>
            {showHelp ? t("google.hideHelp") : t("google.howTo")}
          </button>
        </div>
        {showHelp && (
          <ol className="help">
            <li>
              <a onClick={() => api.openUrl("https://console.cloud.google.com/")}>Google Cloud Console</a> — {t("google.step1")}
            </li>
            <li>{t("google.step2")}</li>
            <li>{t("google.step3")}</li>
            <li>{t("google.step4")}</li>
            <li>{t("google.step5")}</li>
            <li>{t("google.step6")}</li>
          </ol>
        )}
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
              placeholder={info.hasGoogleClient ? t("google.secretSaved") : "GOCSPX-…"}
            />
          </label>
        </div>
        <button className="btn" onClick={saveClient} disabled={saving || !clientId.trim() || !secret.trim()}>
          {saving ? t("save.saving") : t("google.saveClient")}
        </button>
        {error && <div className="banner error pre">{error}</div>}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- AI

function AiSection({ info, onInfo }: Props) {
  const { t } = useI18n();
  const [baseUrl, setBaseUrl] = useState(info.ai.baseUrl);
  const [model, setModel] = useState(info.ai.model);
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
      onInfo(await api.aiSetConfig({ baseUrl, model, allowGoogle, autoBrief, apiKey: apiKey.trim() ? apiKey.trim() : null }));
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
      onInfo(await api.aiSetConfig({ baseUrl, model, allowGoogle, autoBrief, apiKey: "" }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.ai")}</h2>
      <section className="card">
        <h3>{t("ai.provider")}</h3>
        <p className="muted">{t("ai.providerHint")}</p>
        <label className="field">
          <span>{t("ai.baseUrl")}</span>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
        </label>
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
            <input value={model} onChange={(e) => setModel(e.target.value)} list="ai-models" placeholder="gpt-5-mini" />
            <datalist id="ai-models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>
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
      <section className="card">
        <h3>{t("ai.privacy")}</h3>
        <p className="muted">{t("ai.privacyHint")}</p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- MCP

function McpSection() {
  const { t } = useI18n();
  const [cmd, setCmd] = useState<{ command: string; args: string[] } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    api.mcpInfo().then(setCmd).catch(() => {});
  }, []);
  const claude = cmd ? JSON.stringify({ mcpServers: { kero: { command: cmd.command, args: cmd.args } } }, null, 2) : "";
  const codex = cmd ? `[mcp_servers.kero]\ncommand = ${JSON.stringify(cmd.command)}\nargs = ${JSON.stringify(cmd.args)}` : "";
  const copy = (key: string, text: string) =>
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    });
  const block = (key: string, title: string, hint: string, text: string) => (
    <section className="card">
      <div className="subsection-head">
        <h3>{title}</h3>
        <button className="btn small ghost" onClick={() => copy(key, text)}>
          {copied === key ? <Check size={13} /> : <ClipboardCopy size={13} />} {copied === key ? t("ai.copied") : t("common.copy")}
        </button>
      </div>
      <p className="muted">{hint}</p>
      <pre className="layout-tree">{text}</pre>
    </section>
  );
  return (
    <>
      <h2 className="section-title">{t("settings.nav.mcp")}</h2>
      <section className="card">
        <p className="muted">{t("mcp.intro")}</p>
        <ul className="mcp-tools">
          <li>search_kero · get_journal · get_weekly_report</li>
          <li>list_papers · get_paper</li>
          <li>list_tasks · list_submissions</li>
          <li>create_task · append_to_journal</li>
        </ul>
        <p className="muted small">{t("mcp.remoteNote")}</p>
      </section>
      {cmd && block("claude", "Claude Desktop", t("mcp.claudeHint"), claude)}
      {cmd && block("codex", "Codex CLI", t("mcp.codexHint"), codex)}
    </>
  );
}

// ---------------------------------------------------------------- about

function AboutSection({ info }: { info: AppInfo }) {
  const { t } = useI18n();
  return (
    <>
      <h2 className="section-title">{t("settings.nav.about")}</h2>
      <section className="card about">
        <img src="/kero.png" width={56} height={56} alt="" />
        <div>
          <h3>Kero v{info.version}</h3>
          <p className="muted">{t("about.tagline")}</p>
        </div>
      </section>
    </>
  );
}
