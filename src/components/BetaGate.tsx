import { useState } from "react";
import { KeyRound, Loader2, MessageSquarePlus } from "lucide-react";
import { api, errorText, isMac, isTauri } from "../lib/api";
import type { AppInfo } from "../lib/types";
import { useI18n } from "../i18n";
import { FeedbackModal } from "./FeedbackModal";

/** Beta builds: nothing works until a beta license is activated on this computer. */
export function BetaGate({ info, onInfo }: { info: AppInfo; onInfo: (i: AppInfo) => void }) {
  const { t } = useI18n();
  const lic = info.license;
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState(false);

  const notice =
    lic.state === "offline"
      ? t("beta.offline")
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
      onInfo(await api.licenseRefresh());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`beta-gate ${isMac && isTauri ? "mac-overlay" : ""}`}>
      <div className="beta-drag" data-tauri-drag-region />
      <div className="beta-card">
        <img src="/kero.svg" width={56} height={56} alt="" />
        <h1>{t("beta.title")}</h1>
        <p className="muted">{t("beta.lede")}</p>
        {notice && <div className="banner warn">{notice}</div>}
        {lic.state === "offline" ? (
          <button className="btn primary" onClick={retry} disabled={busy}>
            {busy && <Loader2 size={14} className="spin" />} {t("beta.retry")}
          </button>
        ) : (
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
              autoFocus
            />
            <button className="btn primary" disabled={!key.trim() || busy}>
              {busy ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />} {t("beta.activate")}
            </button>
          </form>
        )}
        {error && <div className="banner error pre">{error}</div>}
        <p className="muted small">{t("beta.oneDevice")}</p>
        <button className="link-btn small" onClick={() => setFeedback(true)}>
          <MessageSquarePlus size={13} /> {t("beta.contact")}
        </button>
      </div>
      {feedback && <FeedbackModal info={info} initialKind="other" onClose={() => setFeedback(false)} />}
    </div>
  );
}
