import { useState } from "react";
import { FolderPlus } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { AppInfo } from "../lib/types";
import { LANGS, useI18n } from "../i18n";
import { usePrefs } from "../lib/prefs";

export function WelcomeView({ onDone }: { onDone: (i: AppInfo) => void }) {
  const { t, lang } = useI18n();
  const { setPrefs } = usePrefs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    setError(null);
    const path = await api.pickFolder(t("settings.data.pickTitle"));
    if (!path) return;
    setBusy(true);
    try {
      onDone(await api.setDataDir(path));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="welcome" data-tauri-drag-region>
      <div className="welcome-card">
        <div className="welcome-lang">
          {LANGS.map((l) => (
            <button key={l.id} className={`link ${l.id === lang ? "on" : ""}`} onClick={() => setPrefs({ lang: l.id })}>
              {l.label}
            </button>
          ))}
        </div>
        <img src="/kero.svg" width={72} height={72} alt="" />
        <h1>{t("welcome.title")}</h1>
        <p>{t("welcome.intro")}</p>
        <ul>
          <li>{t("welcome.tipSync")}</li>
          <li>{t("welcome.tipExisting")}</li>
          <li>{t("welcome.tipICloud")}</li>
        </ul>
        <button className="btn primary large" onClick={pick} disabled={busy}>
          <FolderPlus size={18} /> {busy ? t("settings.data.indexing") : t("welcome.pick")}
        </button>
        {error && <div className="banner error">{error}</div>}
      </div>
    </div>
  );
}
