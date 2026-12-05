// Settings screens of the iPhone app.
import { useState } from "react";
import { Check as CheckIcon, KeyRound, Loader2, LogIn, RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { LANGS, useI18n, type Lang, type TKey } from "../i18n";
import { api, errorText, realApi } from "../lib/api";
import type { SyncProvider } from "../lib/types";
import { useM } from "./context";
import { calendarQuiet, DEFAULT_REMINDERS, type MTheme, type ReminderPrefs } from "./prefs";
import { licenseLabel } from "./Me";
import { GithubConnect } from "./Github";
import { Dot, NavBar, Row, Section, Segmented, Toggle, toast } from "./ui";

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
  // GitHub is the phone's way to sync; a phone that was set up with OneDrive / Dropbox keeps it until it is turned off.
  const active: SyncProvider | "" = gh.connected && gh.repo && !cloud.provider ? "github" : cloud.connected ? (cloud.provider as SyncProvider) : "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = m.sync;

  const disconnect = async () => {
    setError(null);
    setBusy(true);
    try {
      if (!(await api.confirm(t("m.sync.disconnectConfirm")))) return;
      m.setInfo(active === "github" ? await api.githubDisconnect() : await api.cloudDisconnect());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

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
        <div className="ob-inline">
          <p className="m-note">{t("ob.gh.lede")}</p>
          <GithubConnect />
        </div>
      )}
      {error && <div className="m-banner warn small pre">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- license

export function LicenseForm() {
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
