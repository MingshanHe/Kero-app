import { useEffect, useState } from "react";
import { Bug, CheckCircle2, ExternalLink, Lightbulb, Loader2, MessageCircleQuestion, MessageSquarePlus, X } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { AppInfo, FeedbackInput } from "../lib/types";
import { useI18n } from "../i18n";

type Kind = FeedbackInput["kind"];

const KINDS: { id: Kind; icon: typeof Bug; label: "fb.kind.feature" | "fb.kind.bug" | "fb.kind.other" }[] = [
  { id: "feature", icon: Lightbulb, label: "fb.kind.feature" },
  { id: "bug", icon: Bug, label: "fb.kind.bug" },
  { id: "other", icon: MessageCircleQuestion, label: "fb.kind.other" },
];

export function FeedbackModal({
  info,
  initialKind = "feature",
  initialTitle = "",
  initialBody = "",
  onClose,
}: {
  info: AppInfo;
  initialKind?: Kind;
  initialTitle?: string;
  /** Pre-filled details (e.g. a crash report) — loaded lazily. */
  initialBody?: string | (() => Promise<string>);
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(typeof initialBody === "string" ? initialBody : "");
  const [email, setEmail] = useState("");
  const [diag, setDiag] = useState(true);
  const [diagText, setDiagText] = useState("");
  const [showDiag, setShowDiag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    api.feedbackDiagnostics().then(setDiagText).catch(() => {});
    if (typeof initialBody === "function") {
      initialBody()
        .then((text) => setBody((b) => (b ? b : `${t("crash.describe")}\n\n\n${text}`)))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const input = (): FeedbackInput => ({ kind, title, body, email, includeDiagnostics: diag });
  const empty = !title.trim() && !body.trim();

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.feedbackSend(input());
      setSent(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const github = async () => {
    try {
      await api.openUrl(await api.feedbackIssueUrl(input()));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const direct = info.feedback.direct;

  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="modal feedback-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <MessageSquarePlus size={18} className="accent" />
          <h2>{t("fb.title")}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t("common.close")}>
            <X size={16} />
          </button>
        </div>
        {sent ? (
          <div className="feedback-sent">
            <CheckCircle2 size={36} className="accent" />
            <p>{t("fb.sent")}</p>
            <div className="modal-actions">
              <button className="btn primary" onClick={onClose}>
                {t("common.close")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="segmented feedback-kinds">
              {KINDS.map(({ id, icon: Icon, label }) => (
                <button key={id} className={kind === id ? "on" : ""} onClick={() => setKind(id)}>
                  <Icon size={14} /> {t(label)}
                </button>
              ))}
            </div>
            <label className="field">
              <span>{t("fb.titleLabel")}</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={kind === "bug" ? t("fb.titlePh.bug") : kind === "feature" ? t("fb.titlePh.feature") : ""}
                autoFocus
              />
            </label>
            <label className="field">
              <span>{t("fb.bodyLabel")}</span>
              <textarea
                className="feedback-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={kind === "bug" ? t("fb.bodyPh.bug") : t("fb.bodyPh.feature")}
              />
            </label>
            {direct && (
              <label className="field">
                <span>{t("fb.email")}</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
              </label>
            )}
            <div className="feedback-diag">
              <label className="check">
                <input type="checkbox" checked={diag} onChange={(e) => setDiag(e.target.checked)} /> {t("fb.diag")}
              </label>
              <button className="link-btn small" onClick={() => setShowDiag((s) => !s)}>
                {showDiag ? t("fb.diagHide") : t("fb.diagShow")}
              </button>
            </div>
            {showDiag && <pre className="feedback-diag-text">{diagText}</pre>}
            <p className="muted small">{direct ? t("fb.directHint") : t("fb.githubHint")}</p>
            {error && <div className="banner error pre">{error}</div>}
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => void api.openUrl(info.feedback.issuesUrl)}>
                <ExternalLink size={14} /> {t("fb.browse")}
              </button>
              <span className="spacer" />
              {direct ? (
                <>
                  <button className="btn ghost" onClick={github} disabled={empty}>
                    {t("fb.github")}
                  </button>
                  <button className="btn primary" onClick={send} disabled={busy || empty}>
                    {busy && <Loader2 size={14} className="spin" />} {t("fb.send")}
                  </button>
                </>
              ) : (
                <button className="btn primary" onClick={github} disabled={empty}>
                  <ExternalLink size={14} /> {t("fb.github")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
