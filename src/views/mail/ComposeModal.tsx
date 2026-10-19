// Writing mail: To / Cc / Bcc, plain-text body with your signature, attachments (pick or drop files;
// a forward carries the original's attachments), and a draft kept on this computer when the window
// is closed without sending.
import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, Send, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { SendInput } from "../../lib/types";
import { useI18n } from "../../i18n";
import { registerDropTarget } from "../../lib/fileDrop";
import { loadSignatures, sigBlock, sigFor, type Signatures } from "../../lib/signatures";
import { showToast } from "../../components/Toast";

/** What a compose window opens with: the fields, the quoted text of a reply / forward (the
 *  signature goes between the text and the quote), and a forward's attachments. */
export type ComposeInit = Partial<SendInput> & {
  quote?: string;
  forwardFiles?: { messageId: string; files: { id: string; filename: string; mimeType: string; size: number }[] };
  /** Restored from a saved draft: the body already has everything. */
  restored?: boolean;
};

interface Props {
  accounts: string[];
  initial: ComposeInit;
  onClose: () => void;
  onSent: () => void;
}

const DRAFT_KEY = "kero.mail.draft";
type Draft = ComposeInit & { savedAt: string };

export function readDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null") as Draft | null;
    return d && (d.body || d.subject || d.to) ? d : null;
  } catch {
    return null;
  }
}
export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage unavailable */
  }
}

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;
const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ComposeModal({ accounts, initial, onClose, onSent }: Props) {
  const { t } = useI18n();
  const [account, setAccount] = useState(initial.account ?? accounts[0] ?? "");
  const [to, setTo] = useState(initial.to ?? "");
  const [cc, setCc] = useState(initial.cc ?? "");
  const [bcc, setBcc] = useState(initial.bcc ?? "");
  const [showCc, setShowCc] = useState(!!(initial.cc || initial.bcc));
  const [subject, setSubject] = useState(initial.subject ?? "");
  const [body, setBody] = useState(() => (initial.restored ? initial.body ?? "" : `${initial.body ?? ""}${initial.quote ? `\n\n${initial.quote}` : ""}`));
  const [files, setFiles] = useState<string[]>(initial.attachments ?? []);
  const [fwd, setFwd] = useState(initial.forwardFiles?.files ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sigs, setSigs] = useState<Signatures>({});
  const sigUsed = useRef<string>("");
  const sent = useRef(false);
  const start = useRef("");
  const boxRef = useRef<HTMLDivElement>(null);
  const isReply = !!initial.threadId;
  const isForward = !!initial.forwardFiles;

  // The signature: at the end of a new mail, above the quote of a reply / forward.
  useEffect(() => {
    void loadSignatures().then((all) => {
      setSigs(all);
      if (initial.restored) {
        start.current = initial.body ?? "";
        return;
      }
      const s = sigFor(all, account);
      const block = s && (s.onReply || (!isReply && !isForward)) ? sigBlock(s) : "";
      sigUsed.current = block;
      const text = `${initial.body ?? ""}${block}${initial.quote ? `\n\n${initial.quote}` : ""}`;
      start.current = text;
      setBody(text);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Another account: its signature replaces the old one.
  const changeAccount = (a: string) => {
    setAccount(a);
    const s = sigFor(sigs, a);
    const block = s && (s.onReply || (!isReply && !isForward)) ? sigBlock(s) : "";
    setBody((b) => {
      if (sigUsed.current && b.includes(sigUsed.current)) return b.replace(sigUsed.current, block);
      if (!sigUsed.current && block && !initial.quote) return `${b}${block}`;
      return b;
    });
    sigUsed.current = block;
  };

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    return registerDropTarget(el, (paths) => setFiles((f) => [...f, ...paths.filter((p) => !f.includes(p))]));
  }, []);

  const pick = async () => {
    const paths = await api.pickFiles(t("mail.attachPick"));
    setFiles((f) => [...f, ...paths.filter((p) => !f.includes(p))]);
  };

  const dirty = () => !sent.current && (body !== start.current || to !== (initial.to ?? "") || subject !== (initial.subject ?? "") || files.length > 0);
  const close = () => {
    if (dirty()) {
      try {
        const d: Draft = { ...initial, account, to, cc, bcc, subject, body, attachments: files, forwardFiles: initial.forwardFiles && { ...initial.forwardFiles, files: fwd }, quote: undefined, restored: true, savedAt: new Date().toISOString() };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
        showToast({ text: t("mail.draftSaved") });
      } catch {
        /* storage unavailable */
      }
    }
    onClose();
  };

  const send = async () => {
    if (!to.trim()) return setError(t("mail.needTo"));
    setBusy(true);
    setError(null);
    try {
      await api.gmailSend({
        account,
        to,
        cc,
        bcc,
        subject,
        body,
        threadId: initial.threadId,
        inReplyTo: initial.inReplyTo,
        references: initial.references,
        attachments: files,
        forward: initial.forwardFiles && fwd.length ? { messageId: initial.forwardFiles.messageId, attachments: fwd.map((f) => ({ id: f.id, filename: f.filename, mimeType: f.mimeType })) } : undefined,
      });
      sent.current = true;
      clearDraft();
      onSent();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={() => !busy && close()}>
      <div ref={boxRef} className="modal wide compose" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{isReply ? t("mail.reply") : isForward ? t("mail.forward") : t("mail.compose")}</h2>
        {error && <div className="banner error pre">{error}</div>}
        <div className="compose-row">
          <span>{t("mail.from")}</span>
          <select value={account} onChange={(e) => changeAccount(e.target.value)} disabled={isReply}>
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
          {!showCc && (
            <button className="link small" onClick={() => setShowCc(true)}>
              {t("mail.ccBcc")}
            </button>
          )}
        </div>
        {showCc && (
          <>
            <div className="compose-row">
              <span>Cc</span>
              <input value={cc} onChange={(e) => setCc(e.target.value)} />
            </div>
            <div className="compose-row">
              <span>Bcc</span>
              <input value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder={t("mail.bccHint")} />
            </div>
          </>
        )}
        <div className="compose-row">
          <span>{t("mail.subject")}</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <textarea
          className="compose-body"
          autoFocus={isReply || isForward}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onFocus={(e) => (isReply || isForward) && body === start.current && e.target.setSelectionRange(0, 0)}
        />
        {(files.length > 0 || fwd.length > 0) && (
          <div className="compose-files">
            {fwd.map((f) => (
              <span key={f.id} className="compose-file" title={f.filename}>
                <FileText size={13} /> {f.filename} <em>{fmtSize(f.size)}</em>
                <button className="icon-btn tiny" onClick={() => setFwd((x) => x.filter((y) => y.id !== f.id))}>
                  <X size={11} />
                </button>
              </span>
            ))}
            {files.map((p) => (
              <span key={p} className="compose-file" title={p}>
                <FileText size={13} /> {fileName(p)}
                <button className="icon-btn tiny" onClick={() => setFiles((x) => x.filter((y) => y !== p))}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => void pick()} disabled={busy} title={t("mail.attachHint")}>
            <Paperclip size={14} /> {t("mail.attach")}
          </button>
          <span className="muted small spacer">{t("mail.plainTextNote")}</span>
          <button className="btn ghost" onClick={close} disabled={busy}>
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
