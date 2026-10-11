import { AlertTriangle, FolderOpen, X } from "lucide-react";
import { api } from "../lib/api";
import type { CrashReport } from "../lib/types";
import { useI18n } from "../i18n";

/** Shown once after Kero ended unexpectedly; leads to a pre-filled bug report. */
export function CrashNotice({ crash, onReport, onClose }: { crash: CrashReport; onReport: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const close = () => {
    void api.diagAckCrash();
    onClose();
  };
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal crash-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <AlertTriangle size={18} className="warn-icon" />
          <h2>{t("crash.title")}</h2>
          <button className="icon-btn" onClick={close} aria-label={t("common.close")}>
            <X size={16} />
          </button>
        </div>
        <p className="muted">{crash.kind === "panic" ? t("crash.panic") : t("crash.exit")}</p>
        {crash.summary && <pre className="crash-summary">{crash.summary}</pre>}
        <p className="small">
          {t("crash.id")} <code className="crash-id">{crash.id}</code>
        </p>
        <p className="muted small">{t("crash.hint")}</p>
        <div className="modal-actions">
          <button
            className="btn ghost"
            onClick={async () => {
              const dir = await api.diagLogDir();
              if (dir) void api.revealInFolder(dir);
            }}
          >
            <FolderOpen size={14} /> {t("crash.openLogs")}
          </button>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            {t("common.close")}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              void api.diagAckCrash();
              onReport();
            }}
          >
            {t("crash.report")}
          </button>
        </div>
      </div>
    </div>
  );
}
