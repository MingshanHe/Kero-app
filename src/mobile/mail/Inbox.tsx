// The inbox: every Gmail account's mail in one list, newest first, unread in bold.
// What was seen last time shows at once (the computer's mail cache), then it refreshes.
import { useEffect, useRef, useState } from "react";
import { Mail, Paperclip, PenLine, RefreshCw } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { cachedList, dropCached, initMailCache, listKey, patchCached, storeList } from "../../lib/mailCache";
import type { ThreadSummary } from "../../lib/types";
import { useM } from "../context";
import { useNav } from "../nav";
import { AccountsPage } from "../Settings";
import { useLoad } from "../store";
import { Btn, Chips, Empty, IconBtn, Loading, Page, toast } from "../ui";
import { ComposePage } from "./Compose";
import { ThreadPage } from "./Thread";
import { useUnread } from "./unread";
import { dateLabel, mailAccounts, sameThread } from "./util";

interface InboxData {
  threads: ThreadSummary[];
  /** Where "load more" continues, per account. */
  tokens: Record<string, string>;
  errors: string[];
  /** The mail could not be reached: this is what was seen last time. */
  stale: boolean;
}

const NOTHING: InboxData = { threads: [], tokens: {}, errors: [], stale: false };
const ALL = "*";
const tkey = (x: ThreadSummary) => `${x.account}:${x.id}`;

/** The inbox of one account (null = all of them). `cache`: keep it in the mail cache too. */
async function loadInbox(account: string | null, cache: boolean): Promise<InboxData> {
  const key = listKey(account, "INBOX", "");
  if (cache) await initMailCache();
  try {
    const out = await api.gmailList({ accounts: account ? [account] : [], label: "INBOX", query: "", pageTokens: {} });
    const threads = [...out.threads].sort((a, b) => b.date - a.date);
    if (cache) storeList(key, threads, out.nextPageTokens);
    return { threads, tokens: out.nextPageTokens, errors: out.errors, stale: false };
  } catch (e) {
    const hit = cache ? cachedList(key) : undefined;
    if (!hit) throw e;
    return { threads: hit.threads, tokens: {}, errors: [errorText(e)], stale: true };
  }
}

export function InboxPage() {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const accounts = mailAccounts(m.info);
  const emails = accounts.map((a) => a.email);
  const cache = !m.sample;
  const [picked, setPicked] = useState<string>(ALL);
  const only = picked !== ALL && emails.includes(picked) ? picked : null;
  const inbox = useLoad<InboxData>(`mail:inbox:${m.sample ? "sample:" : ""}${only ?? ALL}`, () => (emails.length ? loadInbox(only, cache) : Promise.resolve(NOTHING)));
  const counts = useUnread(emails.length ? `${m.sample ? "sample:" : ""}${emails.join(",")}` : "");
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // What the mail cache has for this list, shown until the first answer arrives.
  const [seen, setSeen] = useState<ThreadSummary[] | null>(null);
  const latest = useRef(inbox);
  latest.current = inbox;

  useEffect(() => {
    let alive = true;
    setSeen(null);
    if (cache)
      void initMailCache().then(() => {
        if (alive) setSeen(cachedList(listKey(only, "INBOX", ""))?.threads ?? null);
      });
    return () => {
      alive = false;
    };
  }, [only, cache]);

  // A refresh is over when its answer (or its error) is in.
  useEffect(() => setRefreshing(false), [inbox.data, inbox.error]);

  if (!accounts.length) {
    const signedIn = m.info.accounts.length > 0;
    return (
      <Page title={t("k.mod.mail")}>
        <Empty icon={<Mail size={36} />} title={signedIn ? t("k.mail.needAuthTitle") : t("mail.noAccountsTitle")} body={signedIn ? t("k.mail.needAuthBody") : t("k.mail.noAccountBody")}>
          <Btn kind="fill" onClick={() => nav.push(() => <AccountsPage />)}>
            {t("k.me.accounts")}
          </Btn>
        </Empty>
      </Page>
    );
  }

  const data = inbox.data;
  // While another account's list is on its way, only that account's mail of the list at hand.
  const listed = data?.threads ?? seen;
  const threads = only && listed ? listed.filter((x) => x.account === only) : listed;

  const refresh = () => {
    setRefreshing(true);
    inbox.reload();
  };

  // Changes made on a thread's page, applied to the list under it.
  const patchThread = (th: ThreadSummary, patch: Partial<ThreadSummary>) => {
    const cur = latest.current.data;
    if (cur) latest.current.set({ ...cur, threads: cur.threads.map((x) => (sameThread(x, th) ? { ...x, ...patch } : x)) });
    setSeen((s) => s && s.map((x) => (sameThread(x, th) ? { ...x, ...patch } : x)));
    if (cache) patchCached(th, patch);
  };
  const dropThread = (th: ThreadSummary) => {
    const cur = latest.current.data;
    if (cur) latest.current.set({ ...cur, threads: cur.threads.filter((x) => !sameThread(x, th)) });
    setSeen((s) => s && s.filter((x) => !sameThread(x, th)));
    if (cache) dropCached(th);
  };

  const open = (th: ThreadSummary) => nav.push(() => <ThreadPage thread={th} cache={cache} onPatch={(p) => patchThread(th, p)} onGone={() => dropThread(th)} />);
  const compose = () => nav.push(() => <ComposePage accounts={emails} init={{ account: only ?? emails[0] }} onSent={() => latest.current.reload()} />);

  const loadMore = async () => {
    if (!data || more) return;
    setMore(true);
    try {
      const out = await api.gmailList({ accounts: only ? [only] : [], label: "INBOX", query: "", pageTokens: data.tokens });
      const cur = latest.current.data ?? data;
      const have = new Set(cur.threads.map(tkey));
      latest.current.set({ ...cur, threads: [...cur.threads, ...out.threads.filter((x) => !have.has(tkey(x)))], tokens: out.nextPageTokens, errors: out.errors });
    } catch (e) {
      toast(errorText(e));
    } finally {
      setMore(false);
    }
  };

  return (
    <Page
      title={t("mail.inbox")}
      right={
        <>
          <IconBtn icon={<RefreshCw size={18} className={refreshing ? "m-spin" : undefined} />} label={t("k.mail.refresh")} onClick={refresh} />
          <IconBtn icon={<PenLine size={18} />} label={t("mail.compose")} tone="tint" onClick={compose} />
        </>
      }
    >
      {emails.length > 1 && (
        <Chips
          value={only ?? ALL}
          options={[{ id: ALL, label: t("mail.allAccounts") }, ...accounts.map((a) => ({ id: a.email, label: a.email, n: counts[a.email] || undefined }))]}
          onChange={(id) => setPicked(id)}
        />
      )}
      {data?.stale && <div className="k-banner">{t("k.mail.stale")}</div>}
      {data && !data.stale && data.errors.map((e) => (
        <div key={e} className="k-banner warn pre">
          {e}
        </div>
      ))}
      {!threads && inbox.error && <div className="k-banner warn pre">{inbox.error}</div>}
      {!threads && !inbox.error && <Loading />}
      {threads && threads.length === 0 && <Empty icon={<Mail size={36} />} title={t("mail.empty")} />}
      {threads && threads.length > 0 && (
        <div className="k-card flush">
          {threads.map((th) => (
            <button key={tkey(th)} className={`k-mail-row${th.unread ? " unread" : ""}`} onClick={() => open(th)}>
              <span className="k-mail-dot" />
              <span className="k-mail-main">
                <span className="k-mail-top">
                  <span className="k-mail-from">
                    {th.from || th.fromEmail}
                    {th.count > 1 && <small>{th.count}</small>}
                  </span>
                  {th.hasAttachment && <Paperclip size={13} className="k-mail-clip" />}
                  <span className="k-mail-time">{dateLabel(th.date, fmt)}</span>
                </span>
                <span className="k-mail-subject">{th.subject || t("mail.noSubject")}</span>
                <span className="k-mail-snippet">{th.snippet}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {data && !data.stale && Object.keys(data.tokens).length > 0 && (
        <div className="k-mail-more">
          <Btn kind="ghost" busy={more} onClick={() => void loadMore()}>
            {t("mail.loadMore")}
          </Btn>
        </div>
      )}
    </Page>
  );
}
