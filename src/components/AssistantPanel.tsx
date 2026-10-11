import { Sparkles, X } from "lucide-react";
import type { AppInfo } from "../lib/types";
import { useI18n } from "../i18n";
import { ChatBox } from "./ChatBox";

export function AssistantPanel({ info, onClose, onOpenSettings }: { info: AppInfo; onClose: () => void; onOpenSettings: () => void }) {
  const { t } = useI18n();
  return (
    <aside className="assistant">
      <header className="assistant-head" data-tauri-drag-region>
        <Sparkles size={16} className="accent" />
        <b>{t("ai.assistant")}</b>
        <span className="muted small">{info.ai.model}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={onClose} title={t("common.close")}>
          <X size={16} />
        </button>
      </header>
      <ChatBox
        tools
        disabledReason={info.ai.hasKey ? null : t("ai.needKey")}
        onOpenSettings={onOpenSettings}
        suggestions={[t("ai.suggest.week"), t("ai.suggest.deadlines"), t("ai.suggest.papers"), t("ai.suggest.mail")]}
      />
    </aside>
  );
}
