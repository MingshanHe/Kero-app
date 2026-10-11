import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { runAi, type AiRun } from "../lib/ai";
import { errorText } from "../lib/api";
import { useI18n } from "../i18n";

interface Props {
  title: string;
  /** Builds (prompt, context) when the draft is (re)generated. */
  build: () => Promise<{ prompt: string; context?: string; tools?: boolean }>;
  /** Buttons for using the result. */
  actions: { label: string; primary?: boolean; onClick: (text: string) => void }[];
  onClose: () => void;
}

/** Streams an AI draft into an editable text box. */
export function AiDraftModal({ title, build, actions, onClose }: Props) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [tools, setTools] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<AiRun | null>(null);

  const generate = async () => {
    setBusy(true);
    setError(null);
    setText("");
    setTools([]);
    try {
      const { prompt, context, tools: useTools } = await build();
      const r = runAi({
        messages: [{ role: "user", content: prompt }],
        context,
        tools: useTools ?? false,
        onDelta: (full) => setText(full),
        onTool: (name) => setTools((ts) => [...ts, name]),
      });
      runRef.current = r;
      setText(await r.promise);
    } catch (e) {
      setError(errorText(e));
    } finally {
      runRef.current = null;
      setBusy(false);
    }
  };

  useEffect(() => {
    void generate();
    return () => runRef.current?.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="modal wide ai-draft" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <Sparkles size={17} className="accent" />
          <h2>{title}</h2>
          {busy && <Loader2 size={16} className="spin muted" />}
        </div>
        {busy && tools.length > 0 && <p className="muted small">{t("ai.usingTools", { n: tools.length })}</p>}
        {error && <div className="banner error pre">{error}</div>}
        <textarea className="ai-draft-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={busy ? t("ai.thinking") : ""} />
        <div className="modal-actions">
          <button className="btn ghost" onClick={generate} disabled={busy}>
            <RefreshCw size={14} /> {t("ai.regenerate")}
          </button>
          <span className="spacer" />
          <button className="btn ghost" onClick={() => (busy ? runRef.current?.cancel() : onClose())}>
            {busy ? t("ai.stop") : t("common.cancel")}
          </button>
          {actions.map((a) => (
            <button key={a.label} className={`btn ${a.primary ? "primary" : ""}`} disabled={busy || !text.trim()} onClick={() => a.onClick(text)}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
