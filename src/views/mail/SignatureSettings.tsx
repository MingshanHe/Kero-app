// Settings → Accounts: a signature for each mail account, typed here or imported from Gmail.
import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { htmlToText } from "../../lib/mailText";
import { loadSignatures, saveSignatures, type Signatures } from "../../lib/signatures";
import { useI18n } from "../../i18n";

export function SignatureSettings({ accounts }: { accounts: string[] }) {
  const { t } = useI18n();
  const [sigs, setSigs] = useState<Signatures>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(sigs);
  useEffect(() => {
    void loadSignatures().then((s) => {
      latest.current = s;
      setSigs(s);
    });
    return () => window.clearTimeout(timer.current);
  }, []);
  const set = (account: string, patch: Partial<{ text: string; onReply: boolean }>, now = false) => {
    const key = account.toLowerCase();
    const cur = latest.current[key] ?? { text: "", onReply: true };
    const next = { ...latest.current, [key]: { ...cur, ...patch } };
    latest.current = next;
    setSigs(next);
    window.clearTimeout(timer.current);
    const save = () => void saveSignatures(latest.current).catch((e) => setError(errorText(e)));
    if (now) save();
    else timer.current = window.setTimeout(save, 600);
  };
  const importGmail = async (account: string) => {
    setBusy(account);
    setError(null);
    try {
      const html = await api.gmailSignature(account);
      const text = htmlToText(html).trim();
      if (!text) setError(t("sig.noneInGmail"));
      else set(account, { text }, true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="sig-settings">
      <p className="muted small">{t("sig.hint")}</p>
      {error && <div className="banner error small">{error}</div>}
      {accounts.map((a) => {
        const s = sigs[a.toLowerCase()] ?? { text: "", onReply: true };
        return (
          <div key={a} className="sig-account">
            <div className="inline-row">
              <b className="small">{a}</b>
              <span className="spacer" />
              <button className="btn tiny ghost" disabled={busy === a} onClick={() => void importGmail(a)}>
                {busy === a ? <Loader2 size={12} className="spin" /> : <Download size={12} />} {t("sig.import")}
              </button>
            </div>
            <textarea rows={4} value={s.text} placeholder={t("sig.placeholder")} onChange={(e) => set(a, { text: e.target.value })} />
            <label className="check small">
              <input type="checkbox" checked={s.onReply} onChange={(e) => set(a, { onReply: e.target.checked }, true)} /> {t("sig.onReply")}
            </label>
          </div>
        );
      })}
    </div>
  );
}
