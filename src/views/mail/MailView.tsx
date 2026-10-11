import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ImageOff,
  Inbox,
  KanbanSquare,
  Loader2,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  Search,
  ListChecks,
  Send,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { AiDraftModal } from "../../components/AiDraftModal";
import { ExtractTasksModal } from "./ExtractTasksModal";
import { htmlToText, threadText } from "../../lib/mailText";
import { isSameDay, isSameYear } from "date-fns";
import { api, errorText } from "../../lib/api";
import { GMAIL_SCOPE, type AppInfo, type MailMessage, type SendInput, type ThreadSummary } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { countRemoteImages, MailHtml } from "./MailHtml";
import { ComposeModal } from "./ComposeModal";
import { ToTaskModal } from "./ToTaskModal";

type Folder = "INBOX" | "UNREAD" | "STARRED" | "SENT" | "ALL";
const FOLDERS: { id: Folder; label: TKey; icon: typeof Inbox }[] = [
  { id: "INBOX", label: "mail.inbox", icon: Inbox },
  { id: "UNREAD", label: "mail.unread", icon: Mail },
  { id: "STARRED", label: "mail.starred", icon: Star },
  { id: "SENT", label: "mail.sent", icon: Send },
  { id: "ALL", label: "mail.all", icon: Archive },
];

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  onOpenSettings: () => void;
}

export function MailView({ info, onInfo, onOpenSettings }: Props) {
  const { t, fmt } = useI18n();
  const ready = info.accounts.filter((a) => a.scopes?.includes(GMAIL_SCOPE));
  const needAuth = info.accounts.filter((a) => !a.scopes?.includes(GMAIL_SCOPE));
  const [account, setAccount] = useState<string | null>(null);
  const [folder, setFolder] = useState<Folder>("INBOX");
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [pageTokens, setPageTokens] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [selected, setSelected] = useState<ThreadSummary | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [compose, setCompose] = useState<Partial<SendInput> | null>(null);
  const [toTask, setToTask] = useState<ThreadSummary | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const reqId = useRef(0);
  const [aiReply, setAiReply] = useState<{ thread: ThreadSummary; messages: MailMessage[] } | null>(null);
  const [extract, setExtract] = useState<{ thread: ThreadSummary; messages: MailMessage[] } | null>(null);

  const makeReply = (th: ThreadSummary, msg: MailMessage, all: boolean, body: string): Partial<SendInput> => {
    const me = th.account.toLowerCase();
    const fromMe = msg.fromEmail.toLowerCase() === me;
    const to = fromMe ? msg.to : msg.fromEmail;
    const cc = all
      ? [msg.to, msg.cc]
          .join(",")
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s && !s.toLowerCase().includes(me) && !s.includes(msg.fromEmail))
          .join(", ")
      : "";
    const quoted = (msg.text ?? htmlToText(msg.html ?? "")).split("\n").map((l) => `> ${l}`).join("\n");
    return {
      account: th.account,
      to,
      cc,
      subject: /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`,
      body: `${body}\n\n${t("mail.quoteHeader", { date: `${fmt.date(new Date(msg.date))} ${fmt.time(new Date(msg.date))}`, from: msg.from })}\n${quoted}`,
      threadId: th.id,
      inReplyTo: msg.messageId,
      references: msg.references,
    };
  };
  const colorOf = useMemo(() => Object.fromEntries(info.accounts.map((a) => [a.email, a.color])), [info.accounts]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const load = useCallback(
    async (more = false) => {
      if (!ready.length) return;
      const id = ++reqId.current;
      setLoading(true);
      try {
        const out = await api.gmailList({
          accounts: account ? [account] : [],
          label: folder === "ALL" ? null : folder,
          query: submitted,
          pageTokens: more ? pageTokens : {},
        });
        if (id !== reqId.current) return;
        setThreads((cur) => (more ? [...cur, ...out.threads] : out.threads));
        setPageTokens(out.nextPageTokens);
        setErrors(out.errors);
      } catch (e) {
        if (id === reqId.current) setErrors([errorText(e)]);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, folder, submitted, ready.length, pageTokens],
  );

  const loadCounts = useCallback(() => {
    if (ready.length) api.gmailUnreadCounts().then(setCounts).catch(() => {});
  }, [ready.length]);

  useEffect(() => {
    setSelected(null);
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, folder, submitted, ready.length]);

  useEffect(() => {
    loadCounts();
    const timer = window.setInterval(() => {
      loadCounts();
      void load(false);
    }, 120_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadCounts, account, folder, submitted]);

  const reauth = async () => {
    setAuthBusy(true);
    try {
      onInfo(await api.googleAddAccount());
    } catch (e) {
      setErrors([errorText(e)]);
    } finally {
      setAuthBusy(false);
    }
  };

  const patchThread = (th: ThreadSummary, patch: Partial<ThreadSummary>) => {
    setThreads((ts) => ts.map((x) => (x.id === th.id && x.account === th.account ? { ...x, ...patch } : x)));
    setSelected((s) => (s && s.id === th.id && s.account === th.account ? { ...s, ...patch } : s));
  };

  const modify = async (th: ThreadSummary, add: string[], remove: string[], patch: Partial<ThreadSummary>) => {
    patchThread(th, patch);
    try {
      await api.gmailModify(th.account, th.id, add, remove);
      loadCounts();
    } catch (e) {
      setErrors([errorText(e)]);
    }
  };

  const removeFromList = (th: ThreadSummary) => {
    setThreads((ts) => ts.filter((x) => !(x.id === th.id && x.account === th.account)));
    setSelected(null);
  };

  const archive = async (th: ThreadSummary) => {
    removeFromList(th);
    try {
      await api.gmailModify(th.account, th.id, [], ["INBOX"]);
      flash(t("mail.archived"));
      loadCounts();
    } catch (e) {
      setErrors([errorText(e)]);
    }
  };

  const trash = async (th: ThreadSummary) => {
    removeFromList(th);
    try {
      await api.gmailTrash(th.account, th.id);
      flash(t("mail.trashed"));
      loadCounts();
    } catch (e) {
      setErrors([errorText(e)]);
    }
  };

  const open = (th: ThreadSummary) => {
    setSelected(th);
    if (th.unread) void modify(th, [], ["UNREAD"], { unread: false });
  };

  const dateLabel = (ms: number) => {
    const d = new Date(ms);
    const now = new Date();
    if (isSameDay(d, now)) return fmt.time(d);
    if (isSameYear(d, now)) return fmt.monthDay(d);
    return fmt.date(d);
  };

  if (!info.accounts.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon">✉️</div>
        <h2>{t("mail.noAccountsTitle")}</h2>
        <p className="muted">{t("mail.noAccountsDesc")}</p>
        <button className="btn primary" onClick={onOpenSettings}>
          {t("cal.goSettings")}
        </button>
      </div>
    );
  }

  return (
    <div className="mail">
      <aside className="mail-side">
        <div className="side-top" data-tauri-drag-region />
        <button className="btn primary block" onClick={() => setCompose({ account: account ?? ready[0]?.email })} disabled={!ready.length}>
          <PenSquare size={15} /> {t("mail.compose")}
        </button>
        <div className="lib-side-section">
          {FOLDERS.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`lib-group ${folder === id ? "active" : ""}`} onClick={() => setFolder(id)}>
              <Icon size={15} />
              <span>{t(label)}</span>
              {id === "INBOX" && (
                <em>{Object.entries(counts).filter(([a]) => !account || a === account).reduce((n, [, c]) => n + c, 0) || ""}</em>
              )}
            </button>
          ))}
        </div>
        <div className="lib-side-head">
          <span>{t("mail.accounts")}</span>
        </div>
        <div className="lib-side-section">
          <button className={`lib-group ${account === null ? "active" : ""}`} onClick={() => setAccount(null)}>
            <Inbox size={15} />
            <span>{t("mail.allAccounts")}</span>
          </button>
          {ready.map((a) => (
            <button key={a.email} className={`lib-group ${account === a.email ? "active" : ""}`} onClick={() => setAccount(a.email)} title={a.email}>
              <i className="acct-dot" style={{ background: a.color }} />
              <span>{a.email}</span>
              <em>{counts[a.email] || ""}</em>
            </button>
          ))}
        </div>
      </aside>

      <section className="mail-list">
        <header className="mail-list-head" data-tauri-drag-region>
          <form
            className="mail-search"
            onSubmit={(e) => {
              e.preventDefault();
              setSubmitted(query);
            }}
          >
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("mail.searchPlaceholder")} />
          </form>
          <button className="icon-btn" title={t("common.refresh")} onClick={() => (loadCounts(), void load(false))}>
            {loading ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
          </button>
        </header>
        {needAuth.length > 0 && (
          <div className="banner warn mail-banner">
            <span>{t("mail.needAuth", { emails: needAuth.map((a) => a.email).join(", ") })}</span>
            <button className="btn small" onClick={reauth} disabled={authBusy}>
              {authBusy ? t("google.signingIn") : t("mail.reauth")}
            </button>
          </div>
        )}
        {errors.map((e, i) => (
          <div key={i} className="banner error pre mail-banner">
            {e}
          </div>
        ))}
        <div className="thread-list">
          {threads.length === 0 && !loading && <div className="empty-state small-pad muted">{t("mail.empty")}</div>}
          {threads.map((th) => (
            <button
              key={`${th.account}:${th.id}`}
              className={`thread ${th.unread ? "unread" : ""} ${selected?.id === th.id && selected.account === th.account ? "selected" : ""}`}
              onClick={() => open(th)}
            >
              <i className="acct-bar" style={{ background: colorOf[th.account] }} />
              <div className="thread-top">
                <span className="thread-from">{th.from || th.fromEmail}</span>
                {th.count > 1 && <span className="thread-count">{th.count}</span>}
                <span className="spacer" />
                {th.hasAttachment && <Paperclip size={12} className="muted" />}
                {th.starred && <Star size={12} className="starred" fill="currentColor" />}
                <span className="thread-date">{dateLabel(th.date)}</span>
              </div>
              <div className="thread-subject">{th.subject || t("mail.noSubject")}</div>
              <div className="thread-snippet">{th.snippet}</div>
            </button>
          ))}
          {Object.keys(pageTokens).length > 0 && threads.length > 0 && (
            <button className="btn ghost block load-more" onClick={() => void load(true)} disabled={loading}>
              {t("mail.loadMore")}
            </button>
          )}
        </div>
      </section>

      <section className="mail-reader">
        {selected ? (
          <ThreadReader
            key={`${selected.account}:${selected.id}`}
            thread={selected}
            onReply={(msg, all) => setCompose(makeReply(selected, msg, all, ""))}
            aiReady={info.ai.hasKey}
            onAiReply={(msgs) => setAiReply({ thread: selected, messages: msgs })}
            onExtract={(msgs) => setExtract({ thread: selected, messages: msgs })}
            onArchive={() => archive(selected)}
            onTrash={() => trash(selected)}
            onToggleStar={() =>
              modify(selected, selected.starred ? [] : ["STARRED"], selected.starred ? ["STARRED"] : [], { starred: !selected.starred })
            }
            onMarkUnread={() => {
              void modify(selected, ["UNREAD"], [], { unread: true });
              setSelected(null);
            }}
            onToTask={() => setToTask(selected)}
          />
        ) : (
          <div className="empty-state muted">
            <MailOpen size={40} strokeWidth={1.2} />
            <p>{t("mail.pickThread")}</p>
          </div>
        )}
      </section>

      {compose && (
        <ComposeModal
          accounts={ready.map((a) => a.email)}
          initial={compose}
          onClose={() => setCompose(null)}
          onSent={() => {
            setCompose(null);
            flash(t("mail.sentOk"));
            void load(false);
          }}
        />
      )}
      {toTask && (
        <ToTaskModal
          thread={toTask}
          onClose={() => setToTask(null)}
          onDone={() => {
            setToTask(null);
            flash(t("mail.taskCreated"));
          }}
        />
      )}
      {aiReply && (
        <AiDraftModal
          title={t("ai.draftReply")}
          build={async () => ({ prompt: t("ai.prompt.reply", { me: aiReply.thread.account }), context: threadText(aiReply.messages) })}
          actions={[
            {
              label: t("ai.useReply"),
              primary: true,
              onClick: (text) => {
                const last = aiReply.messages[aiReply.messages.length - 1];
                setCompose(makeReply(aiReply.thread, last, false, text.trim()));
                setAiReply(null);
              },
            },
          ]}
          onClose={() => setAiReply(null)}
        />
      )}
      {extract && (
        <ExtractTasksModal
          thread={extract.thread}
          messages={extract.messages}
          onClose={() => setExtract(null)}
          onDone={(n) => {
            setExtract(null);
            flash(t("ai.tasksCreated", { n }));
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}



function ThreadReader({
  thread,
  onReply,
  onArchive,
  onTrash,
  onToggleStar,
  onMarkUnread,
  onToTask,
  aiReady,
  onAiReply,
  onExtract,
}: {
  thread: ThreadSummary;
  aiReady: boolean;
  onAiReply: (msgs: MailMessage[]) => void;
  onExtract: (msgs: MailMessage[]) => void;
  onReply: (m: MailMessage, all: boolean) => void;
  onArchive: () => void;
  onTrash: () => void;
  onToggleStar: () => void;
  onMarkUnread: () => void;
  onToTask: () => void;
}) {
  const { t, fmt } = useI18n();
  const [messages, setMessages] = useState<MailMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showImages, setShowImages] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .gmailThread(thread.account, thread.id)
      .then((ms) => {
        if (!alive) return;
        setMessages(ms);
        setExpanded(new Set(ms.length ? [ms[ms.length - 1].id] : []));
      })
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [thread.account, thread.id]);

  const blocked = useMemo(
    () => (messages ?? []).filter((m) => expanded.has(m.id) && m.html).reduce((n, m) => n + countRemoteImages(m.html!), 0),
    [messages, expanded],
  );

  const saveAttachment = async (m: MailMessage, a: MailMessage["attachments"][number]) => {
    const path = await api.saveAsDialog(t("mail.saveAttachment"), a.filename);
    if (!path) return;
    try {
      await api.gmailSaveAttachment(thread.account, m.id, a.id, path);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const last = messages?.[messages.length - 1];

  return (
    <div className="reader-thread">
      <header className="mail-reader-head" data-tauri-drag-region>
        <h1>{thread.subject || t("mail.noSubject")}</h1>
        <div className="mail-actions">
          {aiReady && (
            <>
              <button className="icon-btn" title={t("ai.draftReply")} onClick={() => messages && onAiReply(messages)} disabled={!messages}>
                <Sparkles size={16} />
              </button>
              <button className="icon-btn" title={t("ai.extractTasks")} onClick={() => messages && onExtract(messages)} disabled={!messages}>
                <ListChecks size={16} />
              </button>
              <span className="tb-sep" />
            </>
          )}
          <button className="icon-btn" title={t("mail.reply")} onClick={() => last && onReply(last, false)} disabled={!last}>
            <Reply size={16} />
          </button>
          <button className="icon-btn" title={t("mail.archive")} onClick={onArchive}>
            <Archive size={16} />
          </button>
          <button className={`icon-btn star ${thread.starred ? "on" : ""}`} title={t("mail.star")} onClick={onToggleStar}>
            <Star size={16} fill={thread.starred ? "currentColor" : "none"} />
          </button>
          <button className="icon-btn" title={t("mail.markUnread")} onClick={onMarkUnread}>
            <Mail size={16} />
          </button>
          <button className="icon-btn" title={t("mail.toTask")} onClick={onToTask}>
            <KanbanSquare size={16} />
          </button>
          <button className="icon-btn danger" title={t("mail.trash")} onClick={onTrash}>
            <Trash2 size={16} />
          </button>
        </div>
      </header>
      <div className="mail-messages">
        {error && <div className="banner error pre">{error}</div>}
        {!messages && !error && <div className="muted pad">{t("common.loading")}</div>}
        {blocked > 0 && !showImages && (
          <div className="banner warn">
            <ImageOff size={15} />
            <span>{t("mail.imagesBlocked", { n: blocked })}</span>
            <button className="btn small" onClick={() => setShowImages(true)}>
              {t("mail.showImages")}
            </button>
          </div>
        )}
        {messages?.map((m) => {
          const isOpen = expanded.has(m.id);
          return (
            <div key={m.id} className={`mail-msg ${isOpen ? "open" : ""}`}>
              <button
                className="mail-msg-head"
                onClick={() =>
                  setExpanded((s) => {
                    const n = new Set(s);
                    if (n.has(m.id)) n.delete(m.id);
                    else n.add(m.id);
                    return n;
                  })
                }
              >
                <span className="avatar">{(m.from || m.fromEmail || "?").slice(0, 1).toUpperCase()}</span>
                <span className="mail-msg-who">
                  <b>{m.from}</b> <span className="muted small">&lt;{m.fromEmail}&gt;</span>
                  {isOpen ? (
                    <span className="muted small d-block">
                      {t("mail.to")}: {m.to}
                      {m.cc ? ` · Cc: ${m.cc}` : ""}
                    </span>
                  ) : (
                    <span className="muted small d-block ellipsis">{(m.text ?? htmlToText(m.html ?? "")).slice(0, 120)}</span>
                  )}
                </span>
                <span className="muted small nowrap">
                  {fmt.date(new Date(m.date))} {fmt.time(new Date(m.date))}
                </span>
              </button>
              {isOpen && (
                <div className="mail-msg-body">
                  {m.html ? <MailHtml html={m.html} allowImages={showImages} /> : <pre className="mail-text">{m.text}</pre>}
                  {m.attachments.length > 0 && (
                    <div className="mail-attachments">
                      {m.attachments.map((a) => (
                        <button key={a.id} className="chip" onClick={() => saveAttachment(m, a)} title={t("mail.saveAttachment")}>
                          <Paperclip size={12} /> {a.filename} <em>{Math.max(1, Math.round(a.size / 1024))} KB</em>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mail-msg-foot">
                    <button className="btn small" onClick={() => onReply(m, false)}>
                      <Reply size={13} /> {t("mail.reply")}
                    </button>
                    <button className="btn small ghost" onClick={() => onReply(m, true)}>
                      {t("mail.replyAll")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
