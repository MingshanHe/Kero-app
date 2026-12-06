// Settings of the iPhone app, four pages pushed from "Me": reminders, accounts
// (Google, sync, license), look (theme and language) and about.
import { useState } from "react";
import { Check as CheckIcon, KeyRound, LogIn, RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { LANGS, useI18n, type Lang, type TFn, type TKey } from "../i18n";
import { api, errorText, realApi } from "../lib/api";
import type { SyncProvider, SyncWaiting } from "../lib/types";
import { PROVIDER_NAME, waitingText } from "../components/CloudSync";
import { useM } from "./context";
import { calendarQuiet, DEFAULT_REMINDERS, type MTheme, type ReminderPrefs } from "./prefs";
import { GithubConnect } from "./Github";
import { OneDriveConnect } from "./OneDrive";
import { Btn, Card, Dot, Field, Item, List, Note, Page, Sec, Segmented, Toggle, toast } from "./ui";

export function licenseLabel(lic: { state: string; pro: boolean; trialDaysLeft: number; beta: boolean; store?: boolean }, t: TFn): string {
  if (lic.store) return lic.pro ? t("k.pro.title") : t("m.lic.free");
  if (lic.state === "unchecked" || lic.state === "free") return t("m.lic.free");
  if (lic.state === "trial") return t("m.lic.trial", { n: lic.trialDaysLeft });
  if (lic.pro || lic.state === "active" || lic.state === "beta") return t("m.lic.active");
  return t("m.lic.inactive");
}

// ---------------------------------------------------------------- reminders

export function RemindersPage() {
  const { t } = useI18n();
  const m = useM();
  const r = m.prefs.reminders;
  const [showCals, setShowCals] = useState(false);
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
  const cals = m.data.calendars.filter((c) => !c.hidden);
  return (
    <Page title={t("m.me.reminders")}>
      {m.permission !== "granted" && (
        <Card tone="warn">
          <div className="k-rowflex">
            <span className="k-grow">{m.permission === "denied" ? t("m.rem.denied") : t("m.rem.ask")}</span>
            {m.permission !== "denied" && (
              <Btn small kind="ink" onClick={() => void m.requestPermission()}>
                {t("m.rem.allow")}
              </Btn>
            )}
          </div>
        </Card>
      )}
      <Sec title={t("k.rem.what")}>
        <List>
          <Item title={t("m.rem.events")} sub={t("k.rem.eventsSub")} trail={<Toggle checked={r.events} onChange={(v) => set({ events: v })} label={t("m.rem.events")} />} />
          <Item title={t("m.rem.classes")} sub={r.classes ? t("m.rem.classLead", { n: r.classLead }) : undefined} trail={<Toggle checked={r.classes} onChange={(v) => set({ classes: v })} label={t("m.rem.classes")} />} />
          <Item title={t("m.rem.submissions")} sub={t("m.rem.submissionsHint")} trail={<Toggle checked={r.submissions} onChange={(v) => set({ submissions: v })} label={t("m.rem.submissions")} />} />
          <Item title={t("m.rem.tasks")} sub={t("m.rem.tasksHint")} trail={<Toggle checked={r.tasks} onChange={(v) => set({ tasks: v })} label={t("m.rem.tasks")} />} />
          <Item title={t("m.rem.anniv")} trail={<Toggle checked={r.anniversaries} onChange={(v) => set({ anniversaries: v })} label={t("m.rem.anniv")} />} />
        </List>
      </Sec>
      {r.classes && (
        <Sec title={t("k.rem.classLead")}>
          <Segmented<string> value={String(r.classLead)} onChange={(v) => set({ classLead: Number(v) })} options={[5, 10, 15, 30].map((n) => ({ id: String(n), label: t("m.minShort", { n }) }))} />
        </Sec>
      )}
      <Sec title={t("m.rem.daily")}>
        <List>
          <Item
            title={t("m.rem.morning")}
            trail={
              <span className="k-rowflex">
                {r.morning && <input className="k-time" type="time" value={r.morningAt} onChange={(e) => set({ morningAt: e.target.value || DEFAULT_REMINDERS.morningAt })} />}
                <Toggle checked={r.morning} onChange={(v) => set({ morning: v })} label={t("m.rem.morning")} />
              </span>
            }
          />
          <Item
            title={t("m.rem.evening")}
            trail={
              <span className="k-rowflex">
                {r.evening && <input className="k-time" type="time" value={r.eveningAt} onChange={(e) => set({ eveningAt: e.target.value || DEFAULT_REMINDERS.eveningAt })} />}
                <Toggle checked={r.evening} onChange={(v) => set({ evening: v })} label={t("m.rem.evening")} />
              </span>
            }
          />
        </List>
      </Sec>
      {r.events && cals.length > 0 && (
        <Sec title={t("k.rem.calendars")} action={<button onClick={() => setShowCals((s) => !s)}>{showCals ? t("m.hide") : t("m.show")}</button>}>
          {showCals && (
            <List>
              {cals.map((c) => {
                const key = `${c.account}|${c.id}`;
                return (
                  <Item
                    key={key}
                    lead={<Dot color={c.color} size={10} />}
                    title={c.summary}
                    sub={c.defaultReminders?.length ? t("m.rem.calDefault", { list: c.defaultReminders.map((n) => `${n}′`).join(" ") }) : c.account}
                    trail={<Toggle checked={!calendarQuiet(key, r)} onChange={(v) => toggleCal(key, v)} label={c.summary} />}
                  />
                );
              })}
            </List>
          )}
        </Sec>
      )}
      <Note>{`${t("m.rem.limit", { n: m.scheduled })} ${t("m.rem.dupHint")}`}</Note>
    </Page>
  );
}

// ---------------------------------------------------------------- accounts: Google, sync, license

export function AccountsPage() {
  const { t } = useI18n();
  const m = useM();
  return (
    <Page title={t("k.me.accounts")}>
      <GoogleBlock />
      <SyncBlock />
      {/* App Store builds: the license is on the Kero Pro page, next to the purchase. */}
      {!m.info.license.store && <LicenseBlock />}
    </Page>
  );
}

function GoogleBlock() {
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
      m.setInfo(await api.googleAddAccount());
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
    <Sec title={t("m.me.google")}>
      <List>
        {info.accounts.map((a) => (
          <Item
            key={a.email}
            lead={<Dot color={a.color} size={10} />}
            title={a.name || a.email}
            sub={a.name ? a.email : undefined}
            trail={
              <Btn small kind="ghost" onClick={() => void remove(a.email)} disabled={!!busy}>
                {t("m.remove")}
              </Btn>
            }
          />
        ))}
        {info.hasGoogleClient ? (
          <Item tone="tint" lead={<LogIn size={18} />} title={busy === "add" ? t("ob.google.busy") : info.accounts.length ? t("m.google.addAnother") : t("m.empty.google")} onClick={busy ? undefined : () => void add()} />
        ) : (
          <>
            <Field label="Client ID" stack>
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" autoCapitalize="off" autoCorrect="off" />
            </Field>
            <Field label="Client secret" stack>
              <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="GOCSPX-…" autoCapitalize="off" autoCorrect="off" />
            </Field>
            <Item tone="tint" title={t("m.save")} onClick={!clientId.trim() || !secret.trim() || busy ? undefined : () => void saveClient()} />
          </>
        )}
      </List>
      {!info.hasGoogleClient && <Note>{t("m.google.clientHint")}</Note>}
      {error && <div className="k-banner warn pre">{error}</div>}
    </Sec>
  );
}

/** The ways a phone can sync (Dropbox is not offered on the phone; an old Dropbox phone keeps it). */
type Way = "github" | "onedrive";

function SyncBlock() {
  const { t, locale } = useI18n();
  const m = useM();
  const gh = m.info.github;
  const cloud = m.info.cloud;
  // The way this phone syncs now: OneDrive / Dropbox when chosen and signed in, else GitHub with a repository.
  const p = cloud.provider;
  const active: SyncProvider | "" = p === "onedrive" || p === "dropbox" ? (cloud.connected && cloud.accountProvider === p ? p : "") : gh.connected && gh.repo ? "github" : "";
  const [choosing, setChoosing] = useState(false);
  const [way, setWay] = useState<Way>(active === "onedrive" ? "onedrive" : "github");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = m.sync;
  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = () =>
    run(async () => {
      if (!(await api.confirm(t("m.sync.disconnectConfirm")))) return;
      m.setInfo(active === "github" ? await api.githubDisconnect() : await api.cloudDisconnect());
    });
  const switched = (to: Way) => {
    setChoosing(false);
    toast(t("gsync.switch.done", { name: PROVIDER_NAME[to] }));
  };
  const confirmText = (to: Way) => (active && active !== to ? t("gsync.switch.confirm", { to: PROVIDER_NAME[to], from: PROVIDER_NAME[active] }) : undefined);
  // GitHub is still set up from before (the phone synced with OneDrive meanwhile): switch back in one tap.
  const backToGithub = () =>
    run(async () => {
      const ask = confirmText("github");
      if (ask && !(await api.confirm(ask))) return;
      m.setInfo(await api.syncSettings({ provider: "github", folder: cloud.folder, autoSync: true, intervalMin: 10, syncPdfs: false, deviceName: gh.deviceName || "iPhone" }));
      switched("github");
    });
  const last = s?.lastSync ? formatDistanceToNow(new Date(s.lastSync), { addSuffix: true, locale }) : null;
  const syncing = s?.state === "syncing";
  const waiting = active ? s?.waiting : null;
  const status = waiting
    ? waiting.reason === "empty"
      ? t("gsync.empty.title")
      : t("gsync.paused.short")
    : s?.state === "error"
      ? (s.error ?? "")
      : last
        ? t("m.sync.last", { t: last })
        : t("m.sync.never");

  const chooser = (
    <Card>
      <Segmented<Way>
        value={way}
        onChange={setWay}
        options={[
          { id: "github", label: "GitHub" },
          { id: "onedrive", label: "OneDrive" },
        ]}
      />
      <div style={{ marginTop: 12 }}>
        {way === active ? (
          <p className="k-note" style={{ margin: 0 }}>
            {t("gsync.current", { name: PROVIDER_NAME[way] })}
          </p>
        ) : (
          <>
            {active && (
              <p className="k-note" style={{ margin: "0 0 12px" }}>
                {t("gsync.switch.note", { to: PROVIDER_NAME[way], from: PROVIDER_NAME[active] })}
              </p>
            )}
            {way === "github" ? (
              gh.connected && gh.repo ? (
                <Btn kind="fill" wide busy={busy} onClick={() => void backToGithub()}>
                  {t("gsync.switch.use", { name: `GitHub · ${gh.repo}` })}
                </Btn>
              ) : (
                <>
                  <p className="k-note" style={{ margin: "0 0 12px" }}>
                    {t("ob.gh.lede")}
                  </p>
                  <GithubConnect onDone={() => switched("github")} />
                </>
              )
            ) : (
              <>
                <p className="k-note" style={{ margin: "0 0 12px" }}>
                  {t("gsync.od.lede")}
                </p>
                <OneDriveConnect confirmText={confirmText("onedrive")} onDone={() => switched("onedrive")} />
              </>
            )}
          </>
        )}
      </div>
      {active && (
        <div style={{ marginTop: 12 }}>
          <Btn kind="ghost" small onClick={() => setChoosing(false)}>
            {t("common.cancel")}
          </Btn>
        </div>
      )}
    </Card>
  );

  return (
    <Sec title={t("m.me.sync")}>
      {active ? (
        <>
          <List>
            <Item
              title={active === "github" ? `GitHub · ${gh.repo}` : `${PROVIDER_NAME[active]} · ${cloud.account}`}
              sub={status}
              trail={
                <Btn small kind="soft" busy={syncing} icon={<RefreshCw size={14} />} onClick={() => void m.runSync()}>
                  {syncing ? t("m.sync.syncing") : t("m.sync.now")}
                </Btn>
              }
            />
            {!choosing && <Item tone="tint" title={t("gsync.change")} chevron onClick={() => setChoosing(true)} />}
            <Item tone="danger" title={t("m.sync.disconnect")} onClick={busy ? undefined : () => void disconnect()} />
          </List>
          {waiting && <SyncWaitingCard waiting={waiting} name={PROVIDER_NAME[active]} syncing={syncing} />}
          {choosing ? <div style={{ marginTop: 10 }}>{chooser}</div> : <Note>{t("m.sync.hint")}</Note>}
        </>
      ) : (
        chooser
      )}
      {error && <div className="k-banner warn pre">{error}</div>}
    </Sec>
  );
}

/**
 * A sync that stopped to ask: many deletions at once (delete them, or keep everything), or a
 * cloud folder without any of the synced files (upload this phone's data again).
 */
function SyncWaitingCard({ waiting, name, syncing }: { waiting: SyncWaiting; name: string; syncing: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<"keep" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const empty = waiting.reason === "empty";
  const here = t("gsync.here.phone");
  const resolve = async (choice: "keep" | "delete") => {
    if (choice === "delete" && !(await api.confirm(t("gsync.paused.deleteConfirm", { n: waiting.deleteLocal + waiting.deleteRemote })))) return;
    setError(null);
    setBusy(choice);
    try {
      await api.syncResolve({ choice, deleteLocal: waiting.deleteLocal, deleteRemote: waiting.deleteRemote });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card tone="warn" style={{ marginTop: 10 }}>
      <div className="k-strong">{empty ? t("gsync.empty.title") : t("gsync.paused.title")}</div>
      <p className="k-small" style={{ margin: "6px 0 0" }}>
        {empty ? t("gsync.empty.text", { name }) : `${waitingText(waiting, t, here, name)} ${t("gsync.paused.tail")}`}
      </p>
      <p className="k-small k-mute" style={{ margin: "6px 0 12px" }}>
        {empty ? t("gsync.empty.hint.phone") : t("gsync.paused.keepHint")}
      </p>
      {/* An empty cloud folder is put right from the computer: the phone has no PDFs, so it does not re-upload. */}
      {!empty && (
        <div className="k-rowflex" style={{ flexWrap: "wrap", gap: 8 }}>
          <Btn small kind="ink" busy={busy === "keep"} disabled={!!busy || syncing} onClick={() => void resolve("keep")}>
            {t("gsync.paused.keep")}
          </Btn>
          <Btn small kind="danger" busy={busy === "delete"} disabled={!!busy || syncing} onClick={() => void resolve("delete")}>
            {t("gsync.paused.delete")}
          </Btn>
        </div>
      )}
      {error && <div className="k-banner warn pre" style={{ marginTop: 10 }}>{error}</div>}
    </Card>
  );
}

/** The field for a license key and its button (also a step of the first run). */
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
      <div className="k-card flush">
        <label className="k-field">
          <KeyRound size={16} className="k-mute" />
          <span className="k-field-ctl">
            <input style={{ textAlign: "left" }} value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("m.lic.keyPh")} autoCapitalize="characters" autoCorrect="off" />
          </span>
        </label>
      </div>
      <div style={{ marginTop: 10 }}>
        <Btn kind="fill" wide busy={busy} disabled={!key.trim()} onClick={() => void activate()}>
          {t("m.lic.activate")}
        </Btn>
      </div>
      {/* App Store builds check website keys with Lemon Squeezy, where the phone takes one of the key's seats. */}
      <Note>{m.info.license.store ? t("k.pro.keySeat") : t("m.lic.keyHint")}</Note>
      {error && <div className="k-banner warn pre">{error}</div>}
    </>
  );
}

function LicenseBlock() {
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
    <Sec title={t("m.me.license")}>
      <List>
        <Item title={t("m.lic.status")} value={licenseLabel(lic, t)} />
        {lic.keyHint && <Item title={t("m.lic.key")} value={lic.keyHint} />}
        {lic.email && <Item title={t("m.lic.owner")} value={lic.name || lic.email} />}
        {lic.deviceName && <Item title={t("m.lic.device")} value={lic.deviceName} />}
        {activated && <Item tone="tint" lead={<RefreshCw size={17} className={busy ? "m-spin" : undefined} />} title={t("m.lic.refresh")} onClick={busy ? undefined : () => void refresh()} />}
        {activated && <Item tone="danger" title={t("m.lic.deactivate")} onClick={() => void deactivate()} />}
      </List>
      {lic.beta && <Note>{t("m.lic.betaHint")}</Note>}
      {!activated && (
        <div style={{ marginTop: 10 }}>
          <LicenseForm />
        </div>
      )}
    </Sec>
  );
}

// ---------------------------------------------------------------- look: theme and language

export function LookPage() {
  const { t } = useI18n();
  const m = useM();
  const themes: MTheme[] = ["system", "light", "dark"];
  return (
    <Page title={t("k.me.look")}>
      <Sec title={t("m.me.appearance")}>
        <Segmented<MTheme> value={m.prefs.theme} onChange={(v) => void m.savePrefs({ ...m.prefs, theme: v })} options={themes.map((o) => ({ id: o, label: t(`m.theme.${o}` as TKey) }))} />
        <Note>{t("m.theme.hint")}</Note>
      </Sec>
      <Sec title={t("m.me.language")}>
        <List>
          {LANGS.map((l) => (
            <Item key={l.id} title={l.label} onClick={() => void m.savePrefs({ ...m.prefs, lang: l.id as Lang })} trail={m.prefs.lang === l.id ? <CheckIcon size={19} className="m-tint" /> : undefined} />
          ))}
        </List>
      </Sec>
    </Page>
  );
}

// ---------------------------------------------------------------- about

export function AboutPage() {
  const { t, fmt } = useI18n();
  const m = useM();
  const exp = m.expiryMs ? new Date(m.expiryMs) : null;
  return (
    <Page title={t("m.me.about")}>
      <List>
        <Item title={t("m.me.version")} value={m.info.version} />
        {exp && <Item title={t("m.about.expires")} value={`${fmt.monthDay(exp)} ${String(exp.getHours()).padStart(2, "0")}:${String(exp.getMinutes()).padStart(2, "0")}`} />}
        <Item title={t("m.about.data")} sub={m.info.dataDir ?? ""} />
        {/* App Store builds: no link to the website (it sells Kero), only the privacy policy. */}
        {!m.info.license.store && <Item tone="tint" title={t("m.about.website")} onClick={() => void api.openUrl("https://mingshanhe.github.io/Kero-app/")} />}
        <Item tone="tint" title={t("k.pro.privacy")} onClick={() => void api.openUrl("https://mingshanhe.github.io/Kero-app/privacy.html")} />
      </List>
      {exp && <Note>{t("m.about.expiresHint")}</Note>}
    </Page>
  );
}
