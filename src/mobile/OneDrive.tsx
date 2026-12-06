// Connecting OneDrive on the phone: one tap with the app built into Kero, else the ID of the
// user's own app registration (the same one as on the computer: OneDrive gives each
// registration its own folder). Used by the first-run steps and by Me → Accounts → Sync.
import { useEffect, useRef, useState } from "react";
import { Cloud, Loader2 } from "lucide-react";
import { useI18n } from "../i18n";
import { api, errorText } from "../lib/api";
import { useM } from "./context";
import { Row, Section } from "./ui";

export function OneDriveConnect({ onDone, confirmText }: { onDone?: () => void; confirmText?: string }) {
  const { t } = useI18n();
  const m = useM();
  const builtin = m.info.cloudBuiltin.onedrive;
  const saved = m.info.cloud.onedriveClientId;
  const [own, setOwn] = useState(!builtin || !!saved);
  const [clientId, setClientId] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const connect = async () => {
    if (confirmText && !(await api.confirm(confirmText))) return;
    setError(null);
    setBusy(true);
    try {
      const info = m.info;
      // The phone leaves PDFs out of sync, and that has to be set before the first run. The way
      // it syncs now stays as it is until the sign-in worked (cloudConnect switches it).
      m.setInfo(
        await api.syncSettings({
          provider: info.cloud.provider || "github",
          folder: info.cloud.folder,
          autoSync: true,
          intervalMin: 10,
          syncPdfs: false,
          deviceName: info.github.deviceName || "iPhone",
        }),
      );
      m.setInfo(await api.cloudConnect("onedrive", own ? clientId.trim() : ""));
      if (!alive.current) return;
      setBusy(false);
      onDone?.();
    } catch (e) {
      if (!alive.current) return;
      setError(errorText(e));
      setBusy(false);
    }
  };

  if (busy)
    return (
      <div className="ob-wait big">
        <Loader2 size={22} className="m-spin" />
        <span>{t("gsync.od.signing")}</span>
      </div>
    );

  return (
    <div className="ob-gh">
      {builtin && !own && (
        <button className="ob-btn dark" onClick={() => void connect()}>
          <Cloud size={20} />
          <span>{t("gsync.use", { name: "OneDrive" })}</span>
        </button>
      )}
      {!builtin && <p className="ob-note">{t("gsync.od.noBuiltin")}</p>}
      {own && (
        <Section footer={t("gsync.od.ownHint")}>
          <label className="m-field">
            <span>{t("gsync.od.ownLabel")}</span>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" autoCapitalize="off" autoCorrect="off" />
          </label>
          <Row tint title={t("gsync.use", { name: "OneDrive" })} onClick={clientId.trim() ? () => void connect() : undefined} />
        </Section>
      )}
      {builtin && (
        <button className="ob-link" onClick={() => setOwn((o) => !o)}>
          {own ? t("gsync.od.useBuiltin") : t("gsync.od.useOwn")}
        </button>
      )}
      {error && <div className="m-banner warn small pre">{error}</div>}
    </div>
  );
}
