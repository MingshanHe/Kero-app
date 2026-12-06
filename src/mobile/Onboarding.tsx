// First run on the phone: sign in with Google (the calendar, and the license
// when it was issued to that address), sign in with GitHub or OneDrive (sync
// with the computer), allow notifications. Also what a build that needs a license shows
// until it has one.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, CalendarDays, Check as CheckIcon, Cloud, Loader2, RefreshCw } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { errorText, realApi } from "../lib/api";
import type { AppInfo } from "../lib/types";
import { useM } from "./context";
import type { MobilePrefs } from "./prefs";
import { GithubConnect, GithubMark } from "./Github";
import { OneDriveConnect } from "./OneDrive";
import { LicenseForm } from "./Settings";
import { toast } from "./ui";

type Step = "google" | "license" | "github" | "notify";

const synced = (info: AppInfo) => (info.github.connected && !!info.github.repo) || info.cloud.connected;
/** App Store build without Kero Pro: syncing is a Pro feature, so the first run doesn't offer it. */
const noSync = (info: AppInfo) => info.license.store && !info.license.pro;
/** The step after Google: setting up sync, unless there's nothing to set up. */
const afterGoogle = (info: AppInfo): Step => (synced(info) || noSync(info) ? "notify" : "github");

/** Whether the first-run steps come before the app: no license yet, or a phone nothing was set up on. */
export function needsOnboarding(info: AppInfo, prefs: MobilePrefs): boolean {
  if (info.license.locked) return true;
  if (prefs.onboarded) return false;
  return info.accounts.length === 0 && !synced(info);
}

const GoogleG = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.75 24c0-1.59.28-3.14.76-4.59l-7.98-6.19A23.94 23.94 0 0 0 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const info = m.info;
  const locked = info.license.locked;
  const [step, setStep] = useState<Step>(() => {
    if (locked) return info.hasGoogleClient ? "google" : "license";
    if (info.accounts.length === 0 && info.hasGoogleClient) return "google";
    return afterGoogle(info);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Why signing in with Google did not bring a license (shown above the key field). */
  const [why, setWhy] = useState<{ status: string; email: string } | null>(null);
  /** The sync step shows OneDrive instead of GitHub (the computer syncs through OneDrive). */
  const [oneDrive, setOneDrive] = useState(false);

  const finish = async () => {
    await m.savePrefs({ ...m.prefs, onboarded: true });
    onDone();
  };
  const afterGithub = () => {
    if (m.permission === "granted") void finish();
    else setStep("notify");
  };

  /** Activate with the license issued to `email`; false = the key has to be typed. */
  const activate = async (email: string): Promise<boolean> => {
    const r = await realApi.licenseActivateGoogle(email);
    m.setInfo(r.info);
    if (r.status === "ok") {
      toast(t("ob.activated", { email }));
      return true;
    }
    setWhy({ status: r.status, email });
    setStep("license");
    return false;
  };

  const googleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const before = new Set(m.info.accounts.map((a) => a.email));
      const next = await realApi.googleAddAccount();
      m.setInfo(next);
      const email = next.accounts.find((a) => !before.has(a.email))?.email ?? next.accounts[next.accounts.length - 1]?.email ?? "";
      if (next.license.locked && !(email && (await activate(email)))) return;
      void m.reload();
      setStep(afterGoogle(next));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // A phone that is signed in to Google but has no license (any more): try that account once.
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || !locked || step !== "google" || info.accounts.length === 0) return;
    tried.current = true;
    setBusy(true);
    activate(info.accounts[0].email)
      .then((ok) => ok && setStep(afterGoogle(info)))
      .catch(() => {})
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, step, info.accounts.length]);

  // The key was typed and accepted.
  useEffect(() => {
    if (step === "license" && !locked) setStep(afterGoogle(info));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, locked]);

  const allowNotifications = async () => {
    await m.requestPermission();
    await finish();
  };

  const steps: Step[] = noSync(info) ? ["google", "notify"] : ["google", "github", "notify"];
  const at = steps.indexOf(step === "license" ? "google" : step);
  const whyText = why
    ? t((why.status === "no_license" ? "ob.lic.noLicense" : why.status === "other_device" ? "ob.lic.otherDevice" : why.status === "revoked" ? "ob.lic.revoked" : "ob.lic.manual") as TKey, { email: why.email })
    : t("m.lic.gate");

  let icon: ReactNode;
  let title: string;
  let lede: string;
  let body: ReactNode;
  if (step === "google") {
    icon = <div className="ob-logo">K</div>;
    title = t("ob.welcome.title");
    lede = t("ob.welcome.lede");
    body = (
      <>
        <ul className="ob-points">
          <li>
            <CalendarDays size={18} />
            <span>{t("ob.point.calendar")}</span>
          </li>
          {!noSync(info) && (
            <li>
              <RefreshCw size={18} />
              <span>{t("ob.point.sync")}</span>
            </li>
          )}
          <li>
            <Bell size={18} />
            <span>{t("ob.point.remind")}</span>
          </li>
        </ul>
        <button className="ob-btn google" onClick={() => void googleSignIn()} disabled={busy}>
          {busy ? <Loader2 size={20} className="m-spin" /> : <GoogleG />}
          <span>{busy ? t("ob.google.busy") : t("ob.google.btn")}</span>
        </button>
        <p className="ob-hint">{locked ? t("ob.google.hint") : t("ob.google.hintFree")}</p>
        {!info.license.store && <p className="ob-hint dim">{t("ob.google.unverified")}</p>}
        {error && <div className="m-banner warn small pre">{error}</div>}
        <div className="ob-links">
          {locked ? (
            <button className="ob-link" onClick={() => setStep("license")}>
              {t("ob.useKey")}
            </button>
          ) : (
            <button className="ob-link" onClick={() => setStep(afterGoogle(info))}>
              {t("ob.skip")}
            </button>
          )}
          <button className="ob-link" onClick={() => m.setSample(true)}>
            {t("m.empty.sample")}
          </button>
        </div>
      </>
    );
  } else if (step === "license") {
    icon = <div className="ob-logo">K</div>;
    title = t("ob.lic.title");
    lede = info.license.notice === "other_device" ? t("m.lic.otherDevice") : info.license.notice === "revoked" ? t("m.lic.revoked") : whyText;
    body = (
      <>
        <LicenseForm />
        <div className="ob-links">
          {info.hasGoogleClient && (
            <button
              className="ob-link"
              onClick={() => {
                setWhy(null);
                setStep("google");
              }}
            >
              {why ? t("ob.lic.other") : t("ob.google.btn")}
            </button>
          )}
          <button className="ob-link" onClick={() => m.setSample(true)}>
            {t("m.empty.sample")}
          </button>
        </div>
      </>
    );
  } else if (step === "github" && oneDrive) {
    icon = (
      <div className="ob-badge dark">
        <Cloud size={34} />
      </div>
    );
    title = t("ob.gh.title");
    lede = t("gsync.od.lede");
    body = (
      <>
        <OneDriveConnect onDone={afterGithub} />
        <div className="ob-links">
          <button className="ob-link" onClick={() => setOneDrive(false)}>
            {t("gsync.ob.useGithub")}
          </button>
          <button className="ob-link" onClick={afterGithub}>
            {t("ob.later")}
          </button>
        </div>
      </>
    );
  } else if (step === "github") {
    icon = (
      <div className="ob-badge dark">
        <GithubMark size={34} />
      </div>
    );
    title = t("ob.gh.title");
    lede = t("ob.gh.lede");
    body = (
      <>
        <GithubConnect onDone={afterGithub} />
        <div className="ob-links">
          <button className="ob-link" onClick={() => setOneDrive(true)}>
            {t("gsync.ob.useOneDrive")}
          </button>
          <button className="ob-link" onClick={afterGithub}>
            {t("ob.later")}
          </button>
        </div>
      </>
    );
  } else {
    icon = (
      <div className="ob-badge">
        <Bell size={34} />
      </div>
    );
    title = t("ob.notify.title");
    lede = t("ob.notify.lede");
    body = (
      <>
        <button className="ob-btn" onClick={() => void allowNotifications()}>
          <CheckIcon size={20} />
          <span>{t("ob.notify.btn")}</span>
        </button>
        <div className="ob-links">
          <button className="ob-link" onClick={() => void finish()}>
            {t("ob.notify.later")}
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="m-app">
      <div className="m-screen ob">
        <div className="ob-dots" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s} className={i === at ? "on" : i < at ? "done" : ""} />
          ))}
        </div>
        <div className="ob-head">
          {icon}
          <h1>{title}</h1>
          <p>{lede}</p>
        </div>
        <div className="ob-body" key={step}>
          {body}
        </div>
      </div>
    </div>
  );
}
