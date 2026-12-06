// One mail thread: the messages one under the other as plain text (the newest
// open), attachments by name, and the few things you do to a mail on a phone:
// reply, archive, mark unread, trash.
import { useEffect, useMemo, useState } from "react";
import { Archive, ListChecks, Mail, Paperclip, Reply, Trash2 } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { cachedThread, storeThread } from "../../lib/mailCache";
import type { MailMessage, ThreadSummary } from "../../lib/types";
import { useAiReady } from "../assistant/ai";
import { useM } from "../context";
import { useNav } from "../nav";
import { Btn, IconBtn, Loading, Page, Sec, toast } from "../ui";
import { ComposePage, type ComposeInit } from "./Compose";
import { ExtractPage } from "./Extract";
import { refreshUnread } from "./unread";
import { bodyText, dateLabel, mailAccounts } from "./util";

export function ThreadPage({
  thread,
  cache,
  onPatch,
  onGone,
}: {
  thread: ThreadSummary;
  /** Keep the messages in the mail cache (not with the sample data). */
  cache: boolean;
  /** The thread changed (read / unread): update the list under this page. */
  onPatch: (patch: Partial<ThreadSummary>) => void;
  /** Archived or trashed: take it out of the list. */
  onGone: () => void;
}) {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const aiReady = useAiReady() && m.info.license.pro;
  const [messages, setMessages] = useState<MailMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const setRead = async (read: boolean) => {
    onPatch({ unread: !read });
    try {
      await api.gmailModify(thread.account, thread.id, read ? [] : ["UNREAD"], read ? ["UNREAD"] : []);
      refreshUnread();
    } catch (e) {
      toast(errorText(e));
    }
  };

  useEffect(() => {
    let alive = true;
    // Cached content first (instant); fetch again only if something new arrived since.
    const hit = cache ? cachedThread(thread) : null;
    if (hit) {
      setMessages(hit.messages);
      setExpanded(new Set(hit.messages.length ? [hit.messages[hit.messages.length - 1].id] : []));
    }
    if (!hit || !hit.fresh) {
      api
        .gmailThread(thread.account, thread.id)
        .then((ms) => {
          if (!alive) return;
          if (cache) storeThread(thread, ms);
          setMessages(ms);
          const newest = ms[ms.length - 1]?.id;
          setExpanded((s) => new Set([...s, ...(newest ? [newest] : [])]));
        })
        .catch((e) => {
          if (alive && !hit) setError(errorText(e));
        });
    }
    // Opening a mail reads it.
    if (thread.unread) void setRead(true);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.account, thread.id]);

  const texts = useMemo(() => new Map((messages ?? []).map((x): [string, string] => [x.id, bodyText(x)])), [messages]);
  const last = messages?.[messages.length - 1];

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /** A reply to one message, built as the computer builds it (threading headers included). */
  const reply = (msg: MailMessage) => {
    const me = thread.account.toLowerCase();
    const fromMe = msg.fromEmail.toLowerCase() === me;
    const quoted = (texts.get(msg.id) ?? bodyText(msg))
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    const when = new Date(msg.date);
    const init: ComposeInit = {
      account: thread.account,
      to: fromMe ? msg.to : msg.fromEmail,
      subject: /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`,
      body: "",
      quote: `${t("mail.quoteHeader", { date: `${fmt.date(when)} ${fmt.time(when)}`, from: msg.from })}\n${quoted}`,
      threadId: thread.id,
      inReplyTo: msg.messageId,
      references: msg.references,
    };
    const accounts = mailAccounts(m.info).map((a) => a.email);
    nav.push(() => <ComposePage accounts={accounts} init={init} />);
  };

  const markUnread = () => {
    void setRead(false);
    nav.pop();
  };

  const archive = async () => {
    onGone();
    nav.pop();
    try {
      await api.gmailModify(thread.account, thread.id, [], ["INBOX"]);
      toast(t("mail.archived"));
      refreshUnread();
    } catch (e) {
      toast(errorText(e));
    }
  };

  const trash = async () => {
    if (!(await api.confirm(t("k.mail.trashConfirm")))) return;
    onGone();
    nav.pop();
    try {
      await api.gmailTrash(thread.account, thread.id);
      toast(t("mail.trashed"));
      refreshUnread();
    } catch (e) {
      toast(errorText(e));
    }
  };

  return (
    <Page
      title={thread.from || thread.fromEmail}
      footer={
        <>
          <Btn kind="fill" icon={<Reply size={17} />} disabled={!last} onClick={() => last && reply(last)}>
            {t("mail.reply")}
          </Btn>
          <IconBtn icon={<Archive size={18} />} label={t("mail.archive")} onClick={() => void archive()} />
          <IconBtn icon={<Mail size={18} />} label={t("mail.markUnread")} onClick={markUnread} />
          <IconBtn icon={<Trash2 size={18} />} label={t("mail.trash")} onClick={() => void trash()} />
        </>
      }
    >
      <h2 className="k-mail-title">{thread.subject || t("mail.noSubject")}</h2>
      {error && <div className="k-banner warn pre">{error}</div>}
      {!messages && !error && <Loading />}
      {messages?.map((msg) => {
        const open = expanded.has(msg.id);
        const text = texts.get(msg.id) ?? "";
        return (
          <div key={msg.id} className="k-card k-mail-msg">
            <button className="k-mail-msg-head" onClick={() => toggle(msg.id)}>
              <span className="k-mail-msg-who">
                <b>{msg.from || msg.fromEmail}</b>
                <span className={`k-mail-msg-meta${open ? " open" : ""}`}>{open ? `${t("mail.to")}: ${msg.to}${msg.cc ? ` · Cc: ${msg.cc}` : ""}` : text.slice(0, 120)}</span>
              </span>
              <span className="k-mail-time">{dateLabel(msg.date, fmt)}</span>
            </button>
            {open && (
              <>
                <div className="k-mail-body">{text}</div>
                {msg.attachments.length > 0 && (
                  <div className="k-mail-files">
                    {msg.attachments.map((a) => (
                      <span key={a.id} className="k-mail-file">
                        <Paperclip size={13} />
                        <span>{a.filename}</span>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
      {aiReady && messages && messages.length > 0 && (
        <Sec>
          <Btn kind="ghost" wide icon={<ListChecks size={17} />} onClick={() => nav.push(() => <ExtractPage thread={thread} messages={messages} />)}>
            {t("k.mail.extract")}
          </Btn>
        </Sec>
      )}
    </Page>
  );
}
