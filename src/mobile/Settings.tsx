// Settings screens of the iPhone app.
import { useEffect, useRef, useState } from "react";
import { Check as CheckIcon, Copy, KeyRound, Loader2, LogIn, RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { LANGS, useI18n, type Lang, type TKey } from "../i18n";
import { api, errorText, realApi } from "../lib/api";
import type { DeviceCode, RepoInfo, SyncProvider } from "../lib/types";
import { useM } from "./context";
import { calendarQuiet, DEFAULT_REMINDERS, type MTheme, type ReminderPrefs } from "./prefs";
import { licenseLabel } from "./Me";
import { Dot, NavBar, Row, Section, Segmented, Toggle, toast } from "./ui";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- reminders

export function RemindersScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const r = m.prefs.reminders;
  const set = (patch: Partial<ReminderPrefs>) => void m.savePrefs({ ...m.prefs, reminders: { ...r, ...patch } });
  const toggleCal = (key: string, on: boolean) => {
    const off = new Set(r.offCalendars);
    const onSet = new Set(r.onCalendars);
    if (on) {
      off.delete(key);
      onSet.add(key);
    } else {
      onSet.delete(key);
      off.add(key);
    }
    set({ offCalendars: [...off], onCalendars: [...onSet] });
  };
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.reminders")} onBack={onBack} backLabel={t("m.tab.me")} />
      {m.permission !== "granted" && (
        <Section footer={m.permission === "denied" ? t("m.rem.denied") : undefined}>
          <Row title={t("m.rem.permission")} value={m.permission === "denied" ? t("m.rem.offShort") : undefined} right={m.permission !== "denied" ? <button className="m-pill-btn" onClick={() => void m.requestPermission()}>{t("m.rem.allow")}</button> : undefined} />
        </Section>
      )}
      <Section title={t("m.rem.events")} footer={`${t("m.rem.eventsHint")} ${t("m.rem.dupHint")}`}>
        <Row title={t("m.rem.events")} right={<Toggle checked={r.events} onChange={(v) => set({ events: v })} />} />
        {r.events &&
          m.data.calendars
            .filter((c) => !c.hidden)
            .map((c) => {
              const key = `${c.account}|${c.id}`;
              return (
                <Row
                  key={key}
                  icon={<Dot color={c.color} size={10} />}
                  title={c.summary}
                  sub={c.defaultReminders?.length ? t("m.rem.calDefault", { list: c.defaultReminders.map((n) => `${n}′`).join(" ") }) : c.account}
                  right={<Toggle checked={!calendarQuiet(key, r)} onChange={(v) => toggleCal(key, v)} />}
                />
              );
            })}
      </Section>
      <Section title={t("m.rem.data")} footer={t("m.rem.limit", { n: m.scheduled })}>
        <Row
          title={t("m.rem.classes")}
          sub={r.classes ? t("m.rem.classLead", { n: r.classLead }) : undefined}
          right={<Toggle checked={r.classes} onChange={(v) => set({ classes: v })} />}
        />
        {r.classes && (
          <div className="m-pad">
            <Segmented<string>
              value={String(r.classLead)}
              onChange={(v) => set({ classLead: Number(v) })}
              options={[5, 10, 15, 30].map((n) => ({ id: String(n), label: t("m.minShort", { n }) }))}
            />
          </div>
        )}
        <Row title={t("m.rem.submissions")} sub={t("m.rem.submissionsHint")} right={<Toggle checked={r.submissions} onChange={(v) => set({ submissions: v })} />} />
        <Row title={t("m.rem.tasks")} sub={t("m.rem.tasksHint")} right={<Toggle checked={r.tasks} onChange={(v) => set({ tasks: v })} />} />
        <Row title={t("m.rem.anniv")} right={<Toggle checked={r.anniversaries} onChange={(v) => set({ anniversaries: v })} />} />
      </Section>
      <Section title={t("m.rem.daily")}>
        <Row
          title={t("m.rem.morning")}
          right={
            <span className="m-row-ctl">
              {r.morning && <input type="time" value={r.morningAt} onChange={(e) => set({ morningAt: e.target.value || DEFAULT_REMINDERS.morningAt })} />}
              <Toggle checked={r.morning} onChange={(v) => set({ morning: v })} />
            </span>
          }
        />
        <Row
          title={t("m.rem.evening")}
          right={
            <span className="m-row-ctl">
              {r.evening && <input type="time" value={r.eveningAt} onChange={(e) => set({ eveningAt: e.target.value || DEFAULT_REMINDERS.eveningAt })} />}
              <Toggle checked={r.evening} onChange={(v) => set({ evening: v })} />
            </span>
          }
        />
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------- appearance / language

export function AppearanceScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const options: MTheme[] = ["system", "light", "dark"];
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.appearance")} onBack={onBack} backLabel={t("m.tab.me")} />
      <Section footer={t("m.theme.hint")}>
        {options.map((o) => (
          <Row key={o} title={t(`m.theme.${o}` as TKey)} onClick={() => void m.savePrefs({ ...m.prefs, theme: o })} right={m.prefs.theme === o ? <CheckIcon size={20} className="m-tint" /> : undefined} />
        ))}
      </Section>
    </div>
  );
}

export function LanguageScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const m = useM();
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.language")} onBack={onBack} backLabel={t("m.tab.me")} />
      <Section>
        {LANGS.map((l) => (
          <Row key={l.id} title={l.label} onClick={() => void m.savePrefs({ ...m.prefs, lang: l.id as Lang })} right={m.prefs.lang === l.id ? <CheckIcon size={20} className="m-tint" /> : undefined} />
        ))}
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------- Google

export function GoogleScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const info = m.info;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clientId, setClientId] = useState(info.googleClientId);
  const [secret, setSecret] = useState("");
  const run = async (key: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const add = () =>
    run("add", async () => {
      const next = await api.googleAddAccount();
      m.setInfo(next);
      await m.reload();
    });
  const saveClient = () =>
    run("client", async () => {
      m.setInfo(await api.setGoogleClient(clientId.trim(), secret.trim()));
      setSecret("");
    });
  const remove = (email: string) =>
    run(email, async () => {
      if (!(await api.confirm(t("m.google.removeConfirm", { email })))) return;
      m.setInfo(await api.googleRemoveAccount(email));
      await m.reload();
    });
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.google")} onBack={onBack} backLabel={t("m.tab.me")} />
      {info.accounts.length > 0 && (
        <Section title={t("m.google.accounts")}>
          {info.accounts.map((a) => (
            <Row
              key={a.email}
              icon={<Dot color={a.color} size={10} />}
              title={a.name || a.email}
              sub={a.name ? a.email : undefined}
              right={
                <button className="m-link danger small" onClick={() => void remove(a.email)} disabled={!!busy}>
                  {t("m.remove")}
                </button>
              }
            />
          ))}
        </Section>
      )}
      {info.hasGoogleClient ? (
        <Section footer={t("m.google.addHint")}>
          <Row
            tint
            icon={busy === "add" ? <Loader2 size={18} className="m-spin" /> : <LogIn size={18} />}
            title={info.accounts.length ? t("m.google.addAnother") : t("m.empty.google")}
            onClick={busy ? undefined : () => void add()}
          />
        </Section>
      ) : (
        <Section title={t("m.google.client")} footer={t("m.google.clientHint")}>
          <label className="m-field">
            <span>Client ID</span>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" autoCapitalize="off" autoCorrect="off" />
          </label>
          <label className="m-field">
            <span>Client secret</span>
            <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="GOCSPX-…" autoCapitalize="off" autoCorrect="off" />
          </label>
          <Row tint title={t("m.save")} onClick={!clientId.trim() || !secret.trim() || busy ? undefined : () => void saveClient()} />
        </Section>
      )}
      {error && <div className="m-banner warn small pre">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- sync

export function SyncScreen({ onBack }: { onBack: () => void }) {
  const { t, locale } = useI18n();
  const m = useM();
  const info = m.info;
  const gh = info.github;
  const cloud = info.cloud;
  const active: SyncProvider | "" = gh.connected && gh.repo && !cloud.provider ? "github" : cloud.connected ? (cloud.provider as SyncProvider) : "";
  const [provider, setProvider] = useState<SyncProvider>(active || "github");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const [clientId, setClientId] = useState(gh.clientId);
  const [token, setToken] = useState("");
  const [repos, setRepos] = useState<RepoInfo[] | null>(null);
  const pollGen = useRef(0);
  const s = m.sync;

  const run = async (key: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (provider === "github" && gh.connected && !gh.repo) api.githubRepos().then(setRepos).catch((e) => setError(errorText(e)));
  }, [provider, gh.connected, gh.repo]);

  const githubLogin = () =>
    run("login", async () => {
      const code = await api.githubDeviceStart(clientId.trim());
      setDevice(code);
      try {
        await navigator.clipboard?.writeText(code.userCode);
      } catch {
        /* ignore */
      }
      void api.openUrl(code.verificationUri);
      const gen = ++pollGen.current;
      let interval = Math.max(1, code.interval);
      const deadline = Date.now() + code.expiresIn * 1000;
      while (gen === pollGen.current && Date.now() < deadline) {
        await sleep(interval * 1000);
        const r = await api.githubDevicePoll(code.deviceCode);
        if (r.status === "ok" && r.info) {
          m.setInfo(r.info);
          break;
        }
        if (r.status === "slow_down") interval += 5;
      }
      setDevice(null);
    });
  const githubToken = () =>
    run("token", async () => {
      m.setInfo(await api.githubSetToken(token.trim()));
      setToken("");
    });
  const pickRepo = (repo: string) =>
    run("repo", async () => {
      m.setInfo(await api.githubConfigure({ repo, autoSync: true, intervalMin: 10, syncPdfs: false, deviceName: gh.deviceName || "iPhone" }));
      await m.runSync();
    });
  const cloudLogin = (p: "onedrive" | "dropbox") =>
    run("cloud", async () => {
      let next = await api.cloudConnect(p, "");
      next = await api.syncSettings({ provider: p, folder: next.cloud.folder || "Kero Data", autoSync: true, intervalMin: 10, syncPdfs: false, deviceName: next.github.deviceName || "iPhone" });
      m.setInfo(next);
      await m.runSync();
    });
  const disconnect = () =>
    run("disconnect", async () => {
      if (!(await api.confirm(t("m.sync.disconnectConfirm")))) return;
      m.setInfo(active === "github" ? await api.githubDisconnect() : await api.cloudDisconnect());
    });

  const last = s?.lastSync ? formatDistanceToNow(new Date(s.lastSync), { addSuffix: true, locale }) : null;

  return (
    <div className="m-screen">
      <NavBar title={t("m.me.sync")} onBack={onBack} backLabel={t("m.tab.me")} />
      {active ? (
        <>
          <Section footer={t("m.sync.hint")}>
            <Row title={active === "github" ? `GitHub · ${gh.repo}` : `${active === "dropbox" ? "Dropbox" : "OneDrive"} · ${cloud.account}`} sub={s?.state === "error" ? s.error ?? "" : last ? t("m.sync.last", { t: last }) : t("m.sync.never")} />
            <Row
              tint
              icon={s?.state === "syncing" ? <Loader2 size={18} className="m-spin" /> : <RefreshCw size={18} />}
              title={s?.state === "syncing" ? t("m.sync.syncing") : t("m.sync.now")}
              onClick={s?.state === "syncing" ? undefined : () => void m.runSync()}
            />
          </Section>
          <Section>
            <Row danger title={t("m.sync.disconnect")} onClick={busy ? undefined : () => void disconnect()} />
          </Section>
        </>
      ) : (
        <>
          <div className="m-pad-x">
            <Segmented<SyncProvider>
              value={provider}
              onChange={setProvider}
              options={[
                { id: "github", label: "GitHub" },
                { id: "onedrive", label: "OneDrive" },
                { id: "dropbox", label: "Dropbox" },
              ]}
            />
          </div>
          <p className="m-note">{t("m.sync.same")}</p>
          {provider === "github" ? (
            gh.connected ? (
              <Section title={t("m.sync.pickRepo")}>
                {repos === null && <div className="m-card-empty">…</div>}
                {repos?.map((r) => (
                  <Row key={r.fullName} title={r.fullName} sub={r.private ? t("m.sync.private") : undefined} chevron onClick={busy ? undefined : () => void pickRepo(r.fullName)} />
                ))}
              </Section>
            ) : device ? (
              <Section footer={t("m.sync.codeHint")}>
                <div className="m-code">
                  <b>{device.userCode}</b>
                  <button className="m-link" onClick={() => void navigator.clipboard?.writeText(device.userCode).then(() => toast(t("m.copied")))}>
                    <Copy size={16} />
                  </button>
                </div>
                <Row tint title={t("m.sync.openGithub")} onClick={() => void api.openUrl(device.verificationUri)} />
              </Section>
            ) : (
              <>
                <Section title={t("m.sync.ghLogin")} footer={t("m.sync.ghClientHint")}>
                  <label className="m-field">
                    <span>Client ID</span>
                    <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Ov23li…" autoCapitalize="off" autoCorrect="off" />
                  </label>
                  <Row tint icon={busy === "login" ? <Loader2 size={18} className="m-spin" /> : <LogIn size={18} />} title={t("m.sync.ghSignIn")} onClick={!clientId.trim() || busy ? undefined : () => void githubLogin()} />
                </Section>
                <Section title={t("m.sync.orToken")}>
                  <label className="m-field">
                    <KeyRound size={16} />
                    <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoCapitalize="off" autoCorrect="off" />
                  </label>
                  <Row tint title={t("m.sync.useToken")} onClick={!token.trim() || busy ? undefined : () => void githubToken()} />
                </Section>
              </>
            )
          ) : (
            <Section footer={t("m.sync.cloudHint", { name: provider === "dropbox" ? "Dropbox" : "OneDrive" })}>
              <Row
                tint
                icon={busy === "cloud" ? <Loader2 size={18} className="m-spin" /> : <LogIn size={18} />}
                title={t("m.sync.cloudSignIn", { name: provider === "dropbox" ? "Dropbox" : "OneDrive" })}
                onClick={busy || !info.cloudBuiltin[provider] ? undefined : () => void cloudLogin(provider)}
              />
              {!info.cloudBuiltin[provider] && <div className="m-card-empty small">{t("m.sync.noBuiltin")}</div>}
            </Section>
          )}
        </>
      )}
      {error && <div className="m-banner warn small pre">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- license

function LicenseForm() {
  const { t } = useI18n();
  const m = useM();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      m.setInfo(await realApi.licenseActivate(key.trim()));
      setKey("");
      toast(t("m.lic.activated"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Section footer={t("m.lic.keyHint")}>
        <label className="m-field">
          <KeyRound size={16} />
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("m.lic.keyPh")} autoCapitalize="characters" autoCorrect="off" />
        </label>
        <Row tint icon={busy ? <Loader2 size={18} className="m-spin" /> : undefined} title={t("m.lic.activate")} onClick={!key.trim() || busy ? undefined : () => void activate()} />
      </Section>
      {error && <div className="m-banner warn small pre">{error}</div>}
    </>
  );
}

export function LicenseScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const lic = m.info.license;
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      m.setInfo(await realApi.licenseRefresh());
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const deactivate = async () => {
    if (!(await realApi.confirm(t("m.lic.deactivateConfirm")))) return;
    try {
      m.setInfo(await realApi.licenseDeactivate());
    } catch (e) {
      toast(errorText(e));
    }
  };
  const activated = lic.state === "active" || lic.state === "beta" || (lic.pro && lic.state !== "trial");
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.license")} onBack={onBack} backLabel={t("m.tab.me")} />
      <Section footer={lic.beta ? t("m.lic.betaHint") : undefined}>
        <Row title={t("m.lic.status")} value={licenseLabel(lic, t)} />
        {lic.keyHint && <Row title={t("m.lic.key")} value={lic.keyHint} />}
        {lic.email && <Row title={t("m.lic.owner")} value={lic.name || lic.email} />}
        {lic.deviceName && <Row title={t("m.lic.device")} value={lic.deviceName} />}
      </Section>
      {activated ? (
        <Section>
          <Row tint icon={busy ? <Loader2 size={18} className="m-spin" /> : <RefreshCw size={18} />} title={t("m.lic.refresh")} onClick={busy ? undefined : () => void refresh()} />
          <Row danger title={t("m.lic.deactivate")} onClick={() => void deactivate()} />
        </Section>
      ) : (
        <LicenseForm />
      )}
    </div>
  );
}

/** Beta builds need a license before anything else. */
export function LicenseGate() {
  const { t } = useI18n();
  const m = useM();
  const notice = m.info.license.notice;
  return (
    <div className="m-app">
      <div className="m-screen m-gate">
        <div className="m-gate-logo">K</div>
        <h1>Kero</h1>
        <p>{notice === "other_device" ? t("m.lic.otherDevice") : notice === "revoked" ? t("m.lic.revoked") : t("m.lic.gate")}</p>
        <LicenseForm />
        <button className="m-link" onClick={() => m.setSample(true)}>
          {t("m.empty.sample")}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- about

export function AboutScreen({ onBack }: { onBack: () => void }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const exp = m.expiryMs ? new Date(m.expiryMs) : null;
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.about")} onBack={onBack} backLabel={t("m.tab.me")} />
      <Section>
        <Row title={t("m.me.version")} value={m.info.version} />
        {exp && <Row title={t("m.about.expires")} value={`${fmt.monthDay(exp)} ${String(exp.getHours()).padStart(2, "0")}:${String(exp.getMinutes()).padStart(2, "0")}`} />}
        <Row title={t("m.about.data")} sub={m.info.dataDir ?? ""} />
      </Section>
      {exp && <p className="m-note">{t("m.about.expiresHint")}</p>}
      <Section>
        <Row tint title={t("m.about.website")} onClick={() => void api.openUrl("https://mingshanhe.github.io/Kero-app/")} />
      </Section>
    </div>
  );
}
