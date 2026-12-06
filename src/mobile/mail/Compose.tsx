// Writing mail on the phone: a new one or a reply. Plain text, with your signature
// (the one set on the computer, mail/signatures.json) placed as the computer does:
// at the end of a new mail, above the quoted text of a reply.
import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { loadSignatures, sigBlock, sigFor, type Signatures } from "../../lib/signatures";
import { useNav } from "../nav";
import { Btn, Field, Page, toast } from "../ui";

/** What a compose page opens with; a reply also carries the thread and its headers. */
export interface ComposeInit {
  account: string;
  to?: string;
  subject?: string;
  body?: string;
  /** The quoted text of a reply (the signature goes above it). */
  quote?: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
}

// One unsent mail is kept on this phone, in case the page was left by accident.
const DRAFT_KEY = "kero.m.mail.draft";
interface Draft {
  /** The thread it replies to ("" = a new mail). */
  thread: string;
  account: string;
  to: string;
  subject: string;
  body: string;
}

function readDraft(thread: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null") as Draft | null;
    return d && d.thread === thread && typeof d.body === "string" && typeof d.to === "string" && typeof d.subject === "string" && typeof d.account === "string" ? d : null;
  } catch {
    return null;
  }
}

function clearDraft(thread: string) {
  try {
    if (readDraft(thread)) localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function ComposePage({ accounts, init, onSent }: { accounts: string[]; init: ComposeInit; onSent?: () => void }) {
  const { t } = useI18n();
  const nav = useNav();
  const thread = init.threadId ?? "";
  const isReply = !!init.threadId;
  const [restored] = useState(() => {
    const d = readDraft(thread);
    return d && accounts.includes(d.account) ? d : null;
  });
  const [account, setAccount] = useState(restored?.account ?? init.account);
  const [to, setTo] = useState(restored?.to ?? init.to ?? "");
  const [subject, setSubject] = useState(restored?.subject ?? init.subject ?? "");
  const [body, setBody] = useState(restored?.body ?? init.body ?? "");
  const [fromDraft, setFromDraft] = useState(!!restored);
  const [busy, setBusy] = useState(false);
  const sigs = useRef<Signatures>({});
  /** The signature block that is in the body now ("" = none). */
  const sigUsed = useRef("");
  /** The text the page opened with (null until the signature is in): typing changes it. */
  const start = useRef<string | null>(restored ? restored.body : null);
  /** The address and subject it opened with. */
  const first = useRef({ to, subject });
  const sent = useRef(false);
  const live = useRef({ account, to, subject, body });
  live.current = { account, to, subject, body };

  const blockFor = (all: Signatures, a: string) => {
    const s = sigFor(all, a);
    return s && (s.onReply || !isReply) ? sigBlock(s) : "";
  };
  const quote = init.quote ? `\n\n${init.quote}` : "";

  useEffect(() => {
    let alive = true;
    void loadSignatures().then((all) => {
      if (!alive) return;
      sigs.current = all;
      if (restored) return; // a draft already has everything
      const block = blockFor(all, init.account);
      sigUsed.current = block;
      start.current = `${init.body ?? ""}${block}${quote}`;
      setBody((b) => `${b}${block}${quote}`);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Left without sending: keep what was written.
  useEffect(
    () => () => {
      const v = live.current;
      if (sent.current || start.current === null) return;
      if (v.body === start.current && v.to === first.current.to && v.subject === first.current.subject) return;
      try {
        const d: Draft = { thread, ...v };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
        toast(t("k.mail.draftSaved"));
      } catch {
        /* storage unavailable */
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Another account: its signature replaces the old one.
  const changeAccount = (a: string) => {
    setAccount(a);
    const block = blockFor(sigs.current, a);
    const old = sigUsed.current;
    setBody((b) => {
      if (old && b.includes(old)) return b.replace(old, block);
      if (!old && block && !init.quote) return `${b}${block}`;
      return b;
    });
    sigUsed.current = block;
  };

  /** Drop the restored draft and start over. */
  const discard = () => {
    clearDraft(thread);
    const block = blockFor(sigs.current, init.account);
    sigUsed.current = block;
    const text = `${init.body ?? ""}${block}${quote}`;
    start.current = text;
    first.current = { to: init.to ?? "", subject: init.subject ?? "" };
    setAccount(init.account);
    setTo(init.to ?? "");
    setSubject(init.subject ?? "");
    setBody(text);
    setFromDraft(false);
  };

  const send = async () => {
    if (!to.trim()) {
      toast(t("mail.needTo"));
      return;
    }
    setBusy(true);
    try {
      await api.gmailSend({ account, to, cc: "", subject, body, threadId: init.threadId, inReplyTo: init.inReplyTo, references: init.references });
      sent.current = true;
      clearDraft(thread);
      toast(t("mail.sentOk"));
      onSent?.();
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page
      title={isReply ? t("mail.reply") : t("mail.compose")}
      footer={
        <Btn kind="fill" icon={<Send size={17} />} busy={busy} onClick={() => void send()}>
          {t("mail.send")}
        </Btn>
      }
    >
      {fromDraft && (
        <div className="k-banner">
          <span>{t("k.mail.draftRestored")}</span>
          <button className="k-linkbtn" onClick={discard}>
            {t("k.mail.draftDiscard")}
          </button>
        </div>
      )}
      <div className="k-card flush">
        {accounts.length > 1 && !isReply && (
          <Field label={t("mail.from")}>
            <select value={account} onChange={(e) => changeAccount(e.target.value)}>
              {accounts.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t("mail.to")}>
          <input style={{ textAlign: "left" }} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </Field>
        <Field label={t("mail.subject")}>
          <input style={{ textAlign: "left" }} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
      </div>
      <div className="k-card">
        <textarea
          className="k-textarea k-mail-compose"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t("k.mail.bodyPh")}
          onFocus={(e) => {
            // A reply starts above the quoted text.
            if (isReply && body === start.current) e.target.setSelectionRange(0, 0);
          }}
        />
      </div>
    </Page>
  );
}
