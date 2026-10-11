import { useState } from "react";
import { Send } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { SendInput } from "../../lib/types";
import { useI18n } from "../../i18n";

interface Props {
  accounts: string[];
  initial: Partial<SendInput>;
  onClose: () => void;
  onSent: () => void;
}

export function ComposeModal({ accounts, initial, onClose, onSent }: Props) {
  const { t } = useI18n();
  const [account, setAccount] = useState(initial.account ?? accounts[0] ?? "");
  const [to, setTo] = useState(initial.to ?? "");
  const [cc, setCc] = useState(initial.cc ?? "");
  const [subject, setSubject] = useState(initial.subject ?? "");
  const [body, setBody] = useState(initial.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isReply = !!initial.threadId;

  const send = async () => {
    if (!to.trim()) return setError(t("mail.needTo"));
    setBusy(true);
    setError(null);
    try {
      await api.gmailSend({
        account,
        to,
        cc,
        subject,
        body,
        threadId: initial.threadId,
        inReplyTo: initial.inReplyTo,
        references: initial.references,
      });
      onSent();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="modal wide compose" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{isReply ? t("mail.reply") : t("mail.compose")}</h2>
        {error && <div className="banner error pre">{error}</div>}
        <div className="compose-row">
          <span>{t("mail.from")}</span>
          <select value={account} onChange={(e) => setAccount(e.target.value)} disabled={isReply}>
            {accounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div className="compose-row">
          <span>{t("mail.to")}</span>
          <input autoFocus={!isReply} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com, …" />
        </div>
        <div className="compose-row">
          <span>Cc</span>
          <input value={cc} onChange={(e) => setCc(e.target.value)} />
        </div>
        <div className="compose-row">
          <span>{t("mail.subject")}</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <textarea
          className="compose-body"
          autoFocus={isReply}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onFocus={(e) => isReply && e.target.setSelectionRange(0, 0)}
        />
        <div className="modal-actions">
          <span className="muted small spacer">{t("mail.plainTextNote")}</span>
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={send} disabled={busy}>
            <Send size={14} /> {busy ? t("mail.sending") : t("mail.send")}
          </button>
        </div>
      </div>
    </div>
  );
}
