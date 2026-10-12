import { useCallback, useEffect, useState } from "react";
import { KeyRound, Laptop, Loader2, LogOut, RefreshCw, Smartphone, Trash2, UserRound } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { AccountView, AppInfo } from "../lib/types";
import { useI18n } from "../i18n";

/** The Google "G", drawn simply (brand guidelines ask for the coloured mark on sign-in buttons). */
export function GoogleMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** "Sign in with Google" button. */
export function GoogleButton({ onInfo, label, className }: { onInfo: (i: AppInfo) => void; label?: string; className?: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        className={`btn google-btn ${className ?? ""}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            onInfo(await api.accountSignIn());
          } catch (e) {
            setError(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 size={15} className="spin" /> : <GoogleMark />} {busy ? t("acct.signingIn") : label ?? t("acct.signIn")}
      </button>
      {busy && <p className="muted small">{t("acct.browserHint")}</p>}
      {error && <div className="banner error pre">{error}</div>}
    </>
  );
}

/** Redeem a license key into the signed-in account. */
export function RedeemForm({ onDone }: { onDone: (v: AccountView) => void }) {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="beta-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!key.trim()) return;
        setBusy(true);
        setError(null);
        try {
          onDone(await api.accountRedeem(key));
          setKey("");
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <input className="beta-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder="KERO-XXXX-XXXX-XXXX-XXXX" spellCheck={false} />
      <button className="btn primary" disabled={!key.trim() || busy}>
        {busy ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />} {t("acct.redeem")}
      </button>
      {error && <div className="banner error pre full">{error}</div>}
    </form>
  );
}

/** Devices on the account, with "remove" for the others. */
export function DeviceList({ view, onChange }: { view: AccountView; onChange: (v: AccountView) => void }) {
  const { t, fmt } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const desktops = view.devices.filter((d) => d.kind !== "mobile").length;
  const mobiles = view.devices.filter((d) => d.kind === "mobile").length;
  return (
    <div className="acct-devices">
      <div className="muted small">{t("acct.deviceCount", { d: desktops, dl: view.limits.desktop, m: mobiles, ml: view.limits.mobile })}</div>
      {view.devices.map((d) => (
        <div key={d.id} className={`acct-device ${d.current ? "current" : ""}`}>
          {d.kind === "mobile" ? <Smartphone size={15} /> : <Laptop size={15} />}
          <div className="grow">
            <div>
              {d.name || d.id} {d.current && <em className="badge">{t("acct.thisDevice")}</em>}
            </div>
            <div className="muted small">
              {d.os} · {t("acct.lastSeen", { time: d.lastSeen ? fmt.date(new Date(d.lastSeen)) : "—" })}
            </div>
          </div>
          {!d.current && (
            <button
              className="btn small ghost"
              disabled={busy === d.id}
              onClick={async () => {
                if (!(await api.confirm(t("acct.removeConfirm", { name: d.name || d.id })))) return;
                setBusy(d.id);
                setError(null);
                try {
                  onChange(await api.accountRemoveDevice(d.id));
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(null);
                }
              }}
            >
              {t("acct.remove")}
            </button>
          )}
        </div>
      ))}
      {error && <div className="banner error pre">{error}</div>}
    </div>
  );
}

/** Settings → License: the Kero account (Google sign-in). */
export function AccountCard({ info, onInfo }: { info: AppInfo; onInfo: (i: AppInfo) => void }) {
  const { t } = useI18n();
  const acct = info.account;
  const [view, setView] = useState<AccountView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!acct.signedIn) return;
    setLoading(true);
    setError(null);
    try {
      setView(await api.accountStatus());
      onInfo(await api.getAppInfo());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [acct.signedIn, onInfo]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acct.signedIn]);

  if (!acct.configured && !acct.signedIn) return null;

  return (
    <section className="card account-card">
      <div className="license-head">
        <UserRound size={20} />
        <div className="grow">
          <h3>{t("acct.title")}</h3>
          <p className="muted small">{acct.signedIn ? t("acct.signedInAs", { email: acct.email }) : t("acct.lede")}</p>
        </div>
        {acct.signedIn && (
          <button className="icon-btn" title={t("common.refresh")} onClick={() => void refresh()}>
            {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
          </button>
        )}
      </div>
      {!acct.signedIn ? (
        <GoogleButton onInfo={onInfo} />
      ) : (
        <>
          <div className={`acct-access ${acct.access ? "ok" : "no"}`}>
            {acct.access ? (acct.accessVia === "license" ? t("acct.accessLicense") : t("acct.accessInvite")) : t("acct.noAccess")}
          </div>
          {!acct.access && <RedeemForm onDone={(v) => (setView(v), void api.getAppInfo().then(onInfo))} />}
          {view && <DeviceList view={view} onChange={(v) => (setView(v), void api.getAppInfo().then(onInfo))} />}
          {error && <div className="banner error pre">{error}</div>}
          <div className="row gap">
            <button className="btn small ghost" onClick={async () => onInfo(await api.accountSignOut())}>
              <LogOut size={13} /> {t("acct.signOut")}
            </button>
            <button
              className="btn small danger-ghost"
              onClick={async () => {
                if (!(await api.confirm(t("acct.deleteConfirm")))) return;
                try {
                  onInfo(await api.accountDelete());
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              <Trash2 size={13} /> {t("acct.delete")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
