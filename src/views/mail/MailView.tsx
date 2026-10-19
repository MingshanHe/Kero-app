import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Check,
  ChevronRight,
  EyeOff,
  ImageOff,
  Inbox,
  KanbanSquare,
  Layers,
  Loader2,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  Receipt,
  RefreshCw,
  Forward, Reply,
  Search,
  ListChecks,
  Send,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { AiDraftModal } from "../../components/AiDraftModal";
import { ExtractTasksModal } from "./ExtractTasksModal";
import { htmlToText, threadText } from "../../lib/mailText";
import { isSameDay, isSameYear } from "date-fns";
import { api, errorText } from "../../lib/api";
import { GMAIL_SCOPE, type AppInfo, type MailMessage, type ThreadSummary } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { countRemoteImages, MailHtml } from "./MailHtml";
import { clearDraft, ComposeModal, readDraft, type ComposeInit } from "./ComposeModal";
import { ToTaskModal } from "./ToTaskModal";
import { ToExpenseModal } from "./ToExpenseModal";
import { cachedList, cachedThread, dropCached, initMailCache, keepAccounts, listKey, patchCached, prefetchThreads, storeList, storeThread } from "../../lib/mailCache";
import { assignedKey, classify, domainOf, isPublicDomain, senderKey, useMailGroups, type GroupMode, type MailGroup, type MailGroupsConfig } from "../../lib/mailGroups";
import { groupLabel, MailGroupsModal } from "./MailGroupsModal";
import { PaneResizer } from "../../components/PaneResizer";

type Folder = "INBOX" | "UNREAD" | "STARRED" | "SENT" | "ALL";
const FOLDERS: { id: Folder; label: TKey; icon: typeof Inbox }[] = [
  { id: "INBOX", label: "mail.inbox", icon: Inbox },
  { id: "UNREAD", label: "mail.unread", icon: Mail },
  { id: "STARRED", label: "mail.starred", icon: Star },
  { id: "SENT", label: "mail.sent", icon: Send },
  { id: "ALL", label: "mail.all", icon: Archive },
];
/** Folders where groups are shown and hidden groups are left out. */
const TRIAGE: Folder[] = ["INBOX", "UNREAD"];

const tkey = (th: { account: string; id: string }) => `${th.account}:${th.id}`;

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
  const [fromCache, setFromCache] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [selected, setSelected] = useState<ThreadSummary | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [toTask, setToTask] = useState<ThreadSummary | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const reqId = useRef(0);
  const [aiReply, setAiReply] = useState<{ thread: ThreadSummary; messages: MailMessage[] } | null>(null);
  const [extract, setExtract] = useState<{ thread: ThreadSummary; messages: MailMessage[] } | null>(null);
  const [toExpense, setToExpense] = useState<{ thread: ThreadSummary; messages: MailMessage[] } | null>(null);
  const { cfg: groups, save: saveGroups } = useMailGroups();
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  /** Sections opened / closed by hand (against their mode) in this session. */
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [groupsOpen, setGroupsOpen] = useState(false);
  const threadsRef = useRef<ThreadSummary[]>([]);
  threadsRef.current = threads;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const makeReply = (th: ThreadSummary, msg: MailMessage, all: boolean, body: string): ComposeInit => {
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
      body,
      quote: `${t("mail.quoteHeader", { date: `${fmt.date(new Date(msg.date))} ${fmt.time(new Date(msg.date))}`, from: msg.from })}\n${quoted}`,
      threadId: th.id,
      inReplyTo: msg.messageId,
      references: msg.references,
    };
  };
  /** Forward a message: its text below a header, its attachments along. */
  const makeForward = (th: ThreadSummary, msg: MailMessage): ComposeInit => {
    const text = msg.text ?? htmlToText(msg.html ?? "");
    const head = [
      t("mail.fwdHeader"),
      `${t("mail.fwdFrom")}: ${msg.from}`,
      `${t("mail.fwdDate")}: ${fmt.date(new Date(msg.date))} ${fmt.time(new Date(msg.date))}`,
      `${t("mail.subject")}: ${msg.subject}`,
      msg.to ? `${t("mail.to")}: ${msg.to}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    return {
      account: th.account,
      to: "",
      subject: /^(fwd?|转发):/i.test(msg.subject) ? msg.subject : `Fwd: ${msg.subject}`,
      body: "",
      quote: `${head}\n\n${text}`,
      forwardFiles: { messageId: msg.id, files: (msg.attachments ?? []).map((a) => ({ id: a.id, filename: a.filename, mimeType: a.mimeType, size: a.size })) },
    };
  };
  /** A new mail; offers the draft left unsent last time. */
  const newMail = async () => {
    const d = readDraft();
    if (d && (await api.confirm(t("mail.restoreDraft", { subject: d.subject || t("mail.noSubject") })))) return setCompose(d);
    if (d) clearDraft();
    setCompose({ account: account ?? ready[0]?.email });
  };
  const colorOf = useMemo(() => Object.fromEntries(info.accounts.map((a) => [a.email, a.color])), [info.accounts]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const triage = TRIAGE.includes(folder) && !submitted;

  const load = useCallback(
    async (more = false) => {
      if (!ready.length) return;
      const id = ++reqId.current;
      const key = listKey(account, folder, submitted);
      setLoading(true);
      try {
        const out = await api.gmailList({
          accounts: account ? [account] : [],
          label: folder === "ALL" ? null : folder,
          query: submitted,
          pageTokens: more ? pageTokens : {},
        });
        if (id !== reqId.current) return;
        const prev = threadsRef.current;
        let next: ThreadSummary[];
        if (more) {
          const have = new Set(prev.map(tkey));
          next = [...prev, ...out.threads.filter((x) => !have.has(tkey(x)))];
        } else {
          // An account that failed this time (network hiccup) keeps what it showed before.
          const failed = new Set(out.errors.map((e) => e.split(": ")[0]));
          next = [...out.threads, ...prev.filter((x) => failed.has(x.account))].sort((a, b) => b.date - a.date);
        }
        setThreads(next);
        setPageTokens(out.nextPageTokens);
        setErrors(out.errors);
        setFromCache(false);
        storeList(key, next, out.nextPageTokens);
        // Fetch the first few threads of the shown groups ahead of time so they open instantly.
        if (!more && !submitted && folder !== "SENT") {
          const cfg = groupsRef.current;
          const modeOf = (x: ThreadSummary) => cfg.groups.find((g) => g.id === classify(cfg, x))?.mode ?? "show";
          const shown = next.filter((x) => modeOf(x) === "show");
          const pick = shown.filter((x) => x.unread).concat(shown.filter((x) => !x.unread)).slice(0, 12);
          void prefetchThreads(pick, () => mounted.current, 6);
        }
      } catch (e) {
        if (id === reqId.current) setErrors([errorText(e)]);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, folder, submitted, ready.length, pageTokens],
  );
  const loadRef = useRef(load);
  loadRef.current = load;

  const loadCounts = useCallback(() => {
    if (ready.length) api.gmailUnreadCounts().then(setCounts).catch(() => {});
  }, [ready.length]);

  // Show what was cached right away, then refresh in the background.
  useEffect(() => {
    let cancelled = false;
    setSelected(null);
    void initMailCache().then(() => {
      if (cancelled) return;
      keepAccounts(ready.map((a) => a.email));
      const hit = cachedList(listKey(account, folder, submitted));
      reqId.current++;
      if (hit) {
        setThreads(hit.threads);
        setPageTokens(hit.pageTokens);
        setFromCache(true);
      } else {
        setThreads([]);
        setPageTokens({});
        setFromCache(false);
      }
      void loadRef.current(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, folder, submitted, ready.length]);

  useEffect(() => {
    loadCounts();
    const timer = window.setInterval(() => {
      loadCounts();
      void loadRef.current(false);
    }, 120_000);
    return () => window.clearInterval(timer);
  }, [loadCounts]);

  // New mail found by the background check: refresh now.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api
      .onMailNew(() => {
        loadCounts();
        void loadRef.current(false);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [loadCounts]);

  // No desktop notifications while the mail view is open (and focused).
  useEffect(() => {
    void api.mailViewActive(true).catch(() => {});
    return () => void api.mailViewActive(false).catch(() => {});
  }, []);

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
    patchCached(th, patch);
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
    dropCached(th);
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

  // ------------------------------------------------------------ groups

  const groupOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const th of threads) m.set(tkey(th), classify(groups, th));
    return m;
  }, [threads, groups]);
  const gid = (th: ThreadSummary) => groupOf.get(tkey(th)) ?? "primary";
  const byId = useMemo(() => new Map(groups.groups.map((g) => [g.id, g])), [groups]);
  const filterGroup = groupFilter ? byId.get(groupFilter) ?? null : null;

  const visible = threads.filter((th) => {
    const g = gid(th);
    if (filterGroup) return g === filterGroup.id;
    return !(triage && byId.get(g)?.mode === "hide");
  });
  const sections = triage && groups.grouped && !filterGroup ? groups.groups.filter((g) => g.mode !== "hide").map((g) => ({ g, items: visible.filter((th) => gid(th) === g.id) })).filter((s) => s.items.length) : null;
  const hidden = triage && !filterGroup ? groups.groups.filter((g) => g.mode === "hide").map((g) => ({ g, n: threads.filter((th) => gid(th) === g.id).length })).filter((x) => x.n) : [];
  const perGroup = useMemo(() => {
    const m = new Map<string, { n: number; unread: number }>();
    for (const th of threads) {
      const g = groupOf.get(tkey(th)) ?? "primary";
      const c = m.get(g) ?? { n: 0, unread: 0 };
      c.n++;
      if (th.unread) c.unread++;
      m.set(g, c);
    }
    return m;
  }, [threads, groupOf]);

  const isOpen = (g: MailGroup) => (g.mode === "show") !== toggled.has(g.id);
  const toggle = (id: string) =>
    setToggled((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const setMode = async (g: MailGroup, mode: GroupMode) => {
    try {
      await saveGroups({ ...groups, groups: groups.groups.map((x) => (x.id === g.id ? { ...x, mode } : x)) });
      setToggled((s) => {
        const n = new Set(s);
        n.delete(g.id);
        return n;
      });
      if (mode === "hide") flash(t("mailgrp.hiddenToast", { group: groupLabel(g, t) }));
    } catch (e) {
      setErrors([errorText(e)]);
    }
  };

  const moveSender = async (th: ThreadSummary, groupId: string | null, wholeDomain: boolean) => {
    const senders = { ...groups.senders };
    if (groupId === null) {
      const k = assignedKey(groups, th.fromEmail);
      if (k) delete senders[k];
    } else {
      // An address of its own beats its domain, so moving the whole domain drops it.
      if (wholeDomain) delete senders[th.fromEmail.trim().toLowerCase()];
      senders[senderKey(th.fromEmail, wholeDomain)] = groupId;
    }
    try {
      await saveGroups({ ...groups, senders });
      const g = groupId ? byId.get(groupId) : null;
      const who = wholeDomain ? `@${domainOf(th.fromEmail)}` : th.fromEmail;
      flash(g ? t("mailgrp.moved", { who, group: `${g.emoji} ${groupLabel(g, t)}` }) : t("mailgrp.unassigned", { who }));
    } catch (e) {
      setErrors([errorText(e)]);
    }
  };

  const renderThread = (th: ThreadSummary, showGroup: boolean) => {
    const g = showGroup ? byId.get(gid(th)) : undefined;
    return (
      <button
        key={tkey(th)}
        className={`thread ${th.unread ? "unread" : ""} ${selected?.id === th.id && selected.account === th.account ? "selected" : ""}`}
        onClick={() => open(th)}
      >
        <i className="acct-bar" style={{ background: colorOf[th.account] }} />
        <div className="thread-top">
          {g && (
            <i className="thread-grp" title={groupLabel(g, t)}>
              {g.emoji}
            </i>
          )}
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
    );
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

  const inboxUnread = Object.entries(counts)
    .filter(([a]) => !account || a === account)
    .reduce((n, [, c]) => n + Number(c), 0);

  return (
    <div className="mail">
      <aside className="mail-side">
        <div className="side-top" data-tauri-drag-region />
        <button className="btn primary block" onClick={() => void newMail()} disabled={!ready.length}>
          <PenSquare size={15} /> {t("mail.compose")}
        </button>
        <div className="lib-side-section">
          {FOLDERS.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`lib-group ${folder === id ? "active" : ""}`} onClick={() => setFolder(id)}>
              <Icon size={15} />
              <span>{t(label)}</span>
              {id === "INBOX" && <em>{inboxUnread || ""}</em>}
            </button>
          ))}
        </div>
        <div className="lib-side-head">
          <span>{t("mailgrp.title")}</span>
          <button className="icon-btn tiny" title={t("mailgrp.manage")} onClick={() => setGroupsOpen(true)}>
            <Settings2 size={13} />
          </button>
        </div>
        <div className="lib-side-section">
          {groups.groups.map((g) => {
            const c = perGroup.get(g.id);
            return (
              <button
                key={g.id}
                className={`lib-group mail-grp-item ${groupFilter === g.id ? "active" : ""} mode-${g.mode}`}
                title={t("mailgrp.filter")}
                onClick={() => setGroupFilter((f) => (f === g.id ? null : g.id))}
              >
                <i className="grp-emoji">{g.emoji}</i>
                <span>{groupLabel(g, t)}</span>
                {g.mode === "hide" && <EyeOff size={12} />}
                <em>{c?.unread || ""}</em>
              </button>
            );
          })}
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
      <PaneResizer id="mail-side" />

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
          {triage && (
            <button
              className={`icon-btn ${groups.grouped ? "on" : ""}`}
              title={groups.grouped ? t("mailgrp.groupedOn") : t("mailgrp.groupedOff")}
              onClick={() => void saveGroups({ ...groups, grouped: !groups.grouped }).catch((e) => setErrors([errorText(e)]))}
            >
              <Layers size={16} />
            </button>
          )}
          <button className="icon-btn" title={t("common.refresh")} onClick={() => (loadCounts(), void load(false))}>
            {loading ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
          </button>
        </header>
        {fromCache && loading && (
          <div className="mail-status muted small">
            <Loader2 size={11} className="spin" /> {t("mail.updating")}
          </div>
        )}
        {filterGroup && (
          <div className="mail-filter">
            <span className="grow">
              {t("mailgrp.filtered", { group: `${filterGroup.emoji} ${groupLabel(filterGroup, t)}` })}
            </span>
            <button className="icon-btn tiny" title={t("mailgrp.clearFilter")} onClick={() => setGroupFilter(null)}>
              <X size={13} />
            </button>
          </div>
        )}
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
          {threads.length === 0 && loading && (
            <div className="empty-state small-pad muted">
              <Loader2 size={18} className="spin" />
            </div>
          )}
          {visible.length === 0 && !loading && <div className="empty-state small-pad muted">{filterGroup ? t("mailgrp.empty") : t("mail.empty")}</div>}
          {sections
            ? sections.map(({ g, items }) => {
                const opened = isOpen(g);
                const unread = items.filter((x) => x.unread).length;
                const peek = [...new Set(items.map((x) => x.from || x.fromEmail))].slice(0, 3).join(", ");
                return (
                  <div key={g.id} className={`mail-grp ${opened ? "open" : ""}`}>
                    <div className="mail-grp-head" onClick={() => toggle(g.id)}>
                      <ChevronRight size={13} className="caret" />
                      <i className="grp-emoji">{g.emoji}</i>
                      <b>{groupLabel(g, t)}</b>
                      <em>{items.length}</em>
                      {unread > 0 && <span className="grp-unread">{t("mailgrp.unreadN", { n: unread })}</span>}
                      {!opened && <span className="mail-grp-peek">{peek}</span>}
                      <span className="spacer" />
                      <button
                        className="icon-btn tiny grp-hide"
                        title={t("mailgrp.hideGroup")}
                        onClick={(e) => {
                          e.stopPropagation();
                          void setMode(g, "hide");
                        }}
                      >
                        <EyeOff size={12} />
                      </button>
                    </div>
                    {opened && items.map((th) => renderThread(th, false))}
                  </div>
                );
              })
            : visible.map((th) => renderThread(th, !filterGroup))}
          {hidden.length > 0 && (
            <div className="mail-hidden">
              <span className="muted small">{t("mailgrp.hiddenN", { n: hidden.length })}</span>
              {hidden.map(({ g, n }) => (
                <button key={g.id} className="chip" onClick={() => setGroupFilter(g.id)} title={t("mailgrp.filter")}>
                  {g.emoji} {groupLabel(g, t)} <em>{n}</em>
                </button>
              ))}
            </div>
          )}
          {Object.keys(pageTokens).length > 0 && threads.length > 0 && (
            <button className="btn ghost block load-more" onClick={() => void load(true)} disabled={loading}>
              {t("mail.loadMore")}
            </button>
          )}
        </div>
      </section>

      <PaneResizer id="mail-list" min={260} max={720} collapsible={false} />
      <section className="mail-reader">
        {selected ? (
          <ThreadReader
            key={`${selected.account}:${selected.id}`}
            thread={selected}
            groups={groups}
            groupId={gid(selected)}
            onMoveSender={(groupId, whole) => void moveSender(selected, groupId, whole)}
            onReply={(msg, all) => setCompose(makeReply(selected, msg, all, ""))}
            onForward={(msg) => setCompose(makeForward(selected, msg))}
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
            onToExpense={(msgs) => setToExpense({ thread: selected, messages: msgs })}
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
      {toExpense && <ToExpenseModal thread={toExpense.thread} messages={toExpense.messages} onClose={() => setToExpense(null)} />}
      {groupsOpen && <MailGroupsModal cfg={groups} info={info} onInfo={onInfo} onSave={saveGroups} onClose={() => setGroupsOpen(false)} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/** "🎓 Academic ▾": which group this sender's mail goes to, and a menu to change it. */
function MoveToGroup({
  thread,
  groups,
  current,
  onMove,
}: {
  thread: ThreadSummary;
  groups: MailGroupsConfig;
  current: string;
  onMove: (groupId: string | null, wholeDomain: boolean) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [whole, setWhole] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);
  const g = groups.groups.find((x) => x.id === current);
  const assigned = assignedKey(groups, thread.fromEmail);
  const domain = domainOf(thread.fromEmail);
  return (
    <div className="move-grp" ref={ref}>
      <button className="btn tiny ghost move-grp-btn" title={t("mailgrp.moveTo")} onClick={() => setOpen((o) => !o)}>
        {g ? `${g.emoji} ${groupLabel(g, t)}` : t("mailgrp.moveTo")} ▾
      </button>
      {open && (
        <div className="move-grp-pop">
          <div className="muted small move-grp-title">{t("mailgrp.moveSender", { email: thread.fromEmail })}</div>
          {groups.groups.map((x) => (
            <button
              key={x.id}
              className={`move-grp-item ${x.id === current ? "on" : ""}`}
              onClick={() => {
                onMove(x.id, whole);
                setOpen(false);
              }}
            >
              <i>{x.emoji}</i>
              <span>{groupLabel(x, t)}</span>
              {x.id === current && <Check size={13} />}
            </button>
          ))}
          {domain && !isPublicDomain(domain) && (
            <label className="check small move-grp-domain">
              <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> {t("mailgrp.wholeDomain", { domain: `@${domain}` })}
            </label>
          )}
          {assigned && (
            <button
              className="link small"
              onClick={() => {
                onMove(null, false);
                setOpen(false);
              }}
            >
              {t("mailgrp.unassign", { key: assigned })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ThreadReader({
  thread,
  groups,
  groupId,
  onMoveSender,
  onReply,
  onForward,
  onArchive,
  onTrash,
  onToggleStar,
  onMarkUnread,
  onToTask,
  onToExpense,
  aiReady,
  onAiReply,
  onExtract,
}: {
  thread: ThreadSummary;
  groups: MailGroupsConfig;
  groupId: string;
  onMoveSender: (groupId: string | null, wholeDomain: boolean) => void;
  aiReady: boolean;
  onAiReply: (msgs: MailMessage[]) => void;
  onExtract: (msgs: MailMessage[]) => void;
  onReply: (m: MailMessage, all: boolean) => void;
  onForward: (m: MailMessage) => void;
  onArchive: () => void;
  onTrash: () => void;
  onToggleStar: () => void;
  onMarkUnread: () => void;
  onToTask: () => void;
  onToExpense: (msgs: MailMessage[]) => void;
}) {
  const { t, fmt } = useI18n();
  const [messages, setMessages] = useState<MailMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showImages, setShowImages] = useState(false);

  useEffect(() => {
    let alive = true;
    // Cached content first (instant); fetch again only if something new arrived since.
    const hit = cachedThread(thread);
    if (hit) {
      setMessages(hit.messages);
      setExpanded(new Set(hit.messages.length ? [hit.messages[hit.messages.length - 1].id] : []));
    }
    if (!hit || !hit.fresh) {
      api
        .gmailThread(thread.account, thread.id)
        .then((ms) => {
          if (!alive) return;
          storeThread(thread, ms);
          setMessages(ms);
          const newest = ms[ms.length - 1]?.id;
          setExpanded((s) => (hit ? new Set([...s, ...(newest ? [newest] : [])]) : new Set(newest ? [newest] : [])));
        })
        .catch((e) => alive && !hit && setError(errorText(e)));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          <MoveToGroup thread={thread} groups={groups} current={groupId} onMove={onMoveSender} />
          <span className="tb-sep" />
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
          <button className="icon-btn" title={t("exp.fromMailTitle")} onClick={() => messages && onToExpense(messages)} disabled={!messages}>
            <Receipt size={16} />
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
                    <button className="btn small ghost" onClick={() => onForward(m)}>
                      <Forward size={13} /> {t("mail.forward")}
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
