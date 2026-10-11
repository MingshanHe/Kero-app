import { useEffect, useRef, useState } from "react";
import { Lightbulb } from "lucide-react";
import { errorText, isMac } from "../lib/api";
import { captureIdea } from "../views/ideas/IdeasView";
import type { Idea } from "../lib/types";
import { useI18n } from "../i18n";

/** Global idea capture (⌘⇧I / Ctrl+Shift+I or the tray menu). */
export function QuickCapture({ onClose, onSaved }: { onClose: () => void; onSaved: (idea: Idea) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => ref.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, []);

  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      onSaved(await captureIdea(text));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay capture-overlay" onMouseDown={onClose}>
      <div className="modal capture" onMouseDown={(e) => e.stopPropagation()}>
        <div className="capture-head">
          <Lightbulb size={17} className="accent" />
          <b>{t("idea.captureTitle")}</b>
          <span className="spacer" />
          <kbd>{isMac ? "⌘⇧I" : "Ctrl+Shift+I"}</kbd>
        </div>
        <textarea
          ref={ref}
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("idea.capturePh")}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey || !e.shiftKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void save();
            }
          }}
        />
        {error && <div className="banner error">{error}</div>}
        <div className="capture-foot">
          <span className="muted small">{t("idea.captureHint")}</span>
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={() => void save()} disabled={!text.trim() || busy}>
            {t("idea.captureSave")}
          </button>
        </div>
      </div>
    </div>
  );
}
