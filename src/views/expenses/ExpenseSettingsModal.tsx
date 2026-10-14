import { useState } from "react";
import { X } from "lucide-react";
import { errorText } from "../../lib/api";
import { CURRENCIES, type ExpenseSettings } from "../../lib/expenses";
import { useI18n } from "../../i18n";

const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

/** Default currency, fiscal year, the documents a purchase needs, budgets. */
export function ExpenseSettingsModal({ settings, onSave, onClose }: { settings: ExpenseSettings; onSave: (s: ExpenseSettings) => Promise<void>; onClose: () => void }) {
  const { t, lang } = useI18n();
  const monthName = (i: number) => new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : lang === "ja" ? "ja-JP" : lang === "ko" ? "ko-KR" : "en-US", { month: "long" }).format(new Date(2026, i, 1));
  const [currency, setCurrency] = useState(settings.currency);
  const [fyStart, setFyStart] = useState(settings.fyStart);
  const [docsMe, setDocsMe] = useState(settings.docsMe.join("\n"));
  const [docsLab, setDocsLab] = useState(settings.docsLab.join("\n"));
  const [funds, setFunds] = useState(settings.funds.join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    try {
      await onSave({ currency, fyStart, docsMe: lines(docsMe), docsLab: lines(docsLab), funds: lines(funds) });
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal exp-settings" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h2>{t("exp.settings")}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="field-row">
          <label className="field grow">
            <span>{t("exp.set.currency")}</span>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {[...new Set([currency, ...CURRENCIES])].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field grow">
            <span>{t("exp.set.fyStart")}</span>
            <select value={fyStart} onChange={(e) => setFyStart(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {monthName(i)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field-row">
          <label className="field grow">
            <span>{t("exp.set.docsMe")}</span>
            <textarea rows={4} value={docsMe} onChange={(e) => setDocsMe(e.target.value)} />
          </label>
          <label className="field grow">
            <span>{t("exp.set.docsLab")}</span>
            <textarea rows={4} value={docsLab} onChange={(e) => setDocsLab(e.target.value)} />
          </label>
        </div>
        <p className="muted small">{t("exp.set.docsHint")}</p>
        <label className="field">
          <span>{t("exp.set.funds")}</span>
          <textarea rows={3} value={funds} placeholder={t("exp.set.fundsPh")} onChange={(e) => setFunds(e.target.value)} />
        </label>
        <p className="muted small">{t("exp.set.syncedHint")}</p>
        {error && <div className="banner error pre">{error}</div>}
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={() => void save()} disabled={busy}>
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
