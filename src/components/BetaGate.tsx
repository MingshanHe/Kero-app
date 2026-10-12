import { useEffect, useState, type ReactNode } from "react";
import { KeyRound, Loader2, LogOut, MessageSquarePlus } from "lucide-react";
import { api, errorText, isMac, isTauri } from "../lib/api";
import type { AccountView, AppInfo } from "../lib/types";
import { useI18n } from "../i18n";
import { FeedbackModal } from "./FeedbackModal";
import { DeviceList, GoogleButton, RedeemForm } from "./AccountCard";

/**
 * Beta builds: nothing works until this computer has beta access — a beta
 * license key, or a Kero account (Google sign-in) that was invited.
 */
export function BetaGate({ info, onInfo }: { info: AppInfo; onInfo: (i: AppInfo) => void }) {
  const { t } = useI18n();
  const lic = info.license;
  const acct = info.account;
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState(false);
  const [view, setView] = useState<AccountView | null>(null);

  // Signed in but locked: find out why (no access yet / device limit).
  useEffect(() => {
    if (!acct.signedIn) {
      setView(null);
      return;
    }
    api
      .accountStatus()
      .then(setView)
      .catch((e) => setError(errorText(e)))
      .finally(() => void api.getAppInfo().then(onInfo).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acct.signedIn]);

  const notice =
    lic.state === "offline"
      ? t("beta.offline")
      : acct.notice === "revoked"
        ? t("acct.revoked")
        : lic.notice === "revoked"
          ? t("beta.revoked")
          : lic.notice === "other_device"
            ? t("beta.otherDevice")
            : lic.notice
              ? t("beta.invalid")
              : null;

  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      onInfo(await api.licenseActivate(key));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      if (acct.signedIn) {
        setView(await api.accountStatus());
        onInfo(await api.getAppInfo());
      } else {
        onInfo(await api.licenseRefresh());
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const updated = (v: AccountView) => {
    setView(v);
    void api.getAppInfo().then(onInfo);
  };

  const keyForm = (
    <form
      className="beta-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (key.trim()) void activate();
      }}
    >
      <input
        className="beta-key"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="KERO-XXXX-XXXX-XXXX-XXXX"
        spellCheck={false}
        autoFocus={!acct.configured}
      />
      <button className="btn primary" disabled={!key.trim() || busy}>
        {busy ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />} {t("beta.activate")}
      </button>
    </form>
  );

  let body: ReactNode;
  if (lic.state === "offline") {
    body = (
      <button className="btn primary" onClick={retry} disabled={busy}>
        {busy && <Loader2 size={14} className="spin" />} {t("beta.retry")}
      </button>
    );
  } else if (acct.signedIn) {
    body = (
      <>
        <p className="beta-who">{t("acct.signedInAs", { email: acct.email })}</p>
        {view && !view.access && (
          <>
            <div className="banner warn">{t("acct.notInvited")}</div>
            <RedeemForm onDone={updated} />
          </>
        )}
        {view && view.access && !view.deviceOk && (
          <>
            <div className="banner warn">{t("acct.deviceFull")}</div>
            <DeviceList view={view} onChange={updated} />
          </>
        )}
        {!view && <Loader2 size={16} className="spin" />}
        <button className="link-btn small" onClick={async () => onInfo(await api.accountSignOut())}>
          <LogOut size={13} /> {t("acct.switch")}
        </button>
      </>
    );
  } else {
    body = (
      <>
        {acct.configured && (
          <>
            <GoogleButton onInfo={onInfo} className="block" />
            <div className="beta-or">
              <span>{t("acct.orKey")}</span>
            </div>
          </>
        )}
        {keyForm}
      </>
    );
  }

  return (
    <div className={`beta-gate ${isMac && isTauri ? "mac-overlay" : ""}`}>
      <div className="beta-drag" data-tauri-drag-region />
      <div className="beta-card">
        <img src="/kero.svg" width={56} height={56} alt="" />
        <h1>{t("beta.title")}</h1>
        <p className="muted">{acct.configured ? t("acct.gateLede") : t("beta.lede")}</p>
        {notice && <div className="banner warn">{notice}</div>}
        {body}
        {error && <div className="banner error pre">{error}</div>}
        <p className="muted small">{acct.configured ? t("acct.gateFoot") : t("beta.oneDevice")}</p>
        <button className="link-btn small" onClick={() => setFeedback(true)}>
          <MessageSquarePlus size={13} /> {t("beta.contact")}
        </button>
      </div>
      {feedback && <FeedbackModal info={info} initialKind="other" onClose={() => setFeedback(false)} />}
    </div>
  );
}
