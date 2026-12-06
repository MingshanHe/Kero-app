// The deadlines of the journals and conferences I follow (submissions/watch.json,
// the same list as the computer's): what comes next, a venue's dates, following
// a new one. Conference dates come from the public ccf-deadlines list, fetched
// only when asked for.
import { useState } from "react";
import { differenceInCalendarDays } from "date-fns";
import { ExternalLink, Plus, Search, Send, X } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { ymd } from "../../lib/dates";
import {
  applyCcf,
  DEADLINE_KINDS,
  dropFromGoogle,
  loadCcf,
  loadWatch,
  newWatchId,
  nextDeadline,
  saveWatch,
  searchCcf,
  toInstant,
  WATCH_FILE,
  type CcfConf,
  type DeadlineKind,
  type WatchDeadline,
  type WatchItem,
  type WatchStore,
} from "../../lib/watch";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Empty, Field, Item, List, Loading, Note, Page, Sec, Sheet, Tag, toast } from "../ui";
import { dueText } from "./model";
import { NewSubmission } from "./Detail";

const WATCH_KEY = "watchlist";

const venueName = (it: WatchItem) => `${it.short || it.name}${it.year ? ` ${it.year}` : ""}`;
const daysTo = (at: string) => differenceInCalendarDays(new Date(at), new Date());

/** Read the list again, change it, write it back: the computer may have changed it since. */
async function changeWatch(change: (store: WatchStore) => WatchStore): Promise<void> {
  // A file that cannot be read is left alone (loadWatch would hand back an empty list).
  const raw = await api.dataRead(WATCH_FILE);
  if (raw.trim()) JSON.parse(raw);
  await saveWatch(change(await loadWatch()));
  invalidate(WATCH_KEY);
}

const changeItem = (id: string, change: (it: WatchItem) => WatchItem) =>
  changeWatch((s) => ({ ...s, items: s.items.map((it) => (it.id === id ? { ...change(it), updatedAt: new Date().toISOString() } : it)) }));

/** Every deadline still to come, soonest first; then the venues with none. */
export function WatchList() {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const { data, loading } = useLoad(WATCH_KEY, loadWatch);
  const [busy, setBusy] = useState(false);
  if (!data) return loading ? <Loading /> : <Empty title={t("watch.emptyTitle")} />;
  const label = (k: DeadlineKind) => t(`watch.kind.${k}` as TKey);
  const open = (it: WatchItem) => nav.push(() => <VenuePage id={it.id} />);

  // Conference dates of the venues I follow, from the public list.
  const refresh = async () => {
    setBusy(true);
    try {
      const r = await loadCcf(true);
      const at = r.fetchedAt;
      if (r.error || !r.list.length || !at) {
        toast(t("k.submissions.ccfFailed"));
        return;
      }
      await changeWatch((s) => ({
        ...s,
        refreshedAt: at,
        items: s.items.map((it) => {
          const c = it.kind === "conference" && it.ccfKey ? r.list.find((x) => x.key === it.ccfKey) : undefined;
          return c ? applyCcf(it, c).item : it;
        }),
      }));
      toast(t("k.submissions.refreshed"));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (data.items.length === 0) {
    return (
      <Empty icon={<Send size={28} />} title={t("watch.emptyTitle")} body={t("k.submissions.watchEmptyBody")}>
        <Btn kind="fill" icon={<Plus size={17} />} onClick={() => nav.push(() => <FollowPage />)}>
          {t("watch.follow")}
        </Btn>
      </Empty>
    );
  }
  const now = Date.now();
  const coming = data.items
    .flatMap((it) => it.deadlines.filter((d) => new Date(d.at).getTime() >= now).map((d) => ({ it, d })))
    .sort((a, b) => a.d.at.localeCompare(b.d.at));
  const quiet = data.items.filter((it) => !nextDeadline(it, now)).sort((a, b) => venueName(a).localeCompare(venueName(b)));
  const canRefresh = data.items.some((it) => it.kind === "conference" && it.ccfKey);
  return (
    <>
      <Sec
        title={t("k.submissions.coming")}
        action={
          canRefresh ? (
            <button disabled={busy} onClick={() => void refresh()}>
              {busy ? t("common.loading") : t("k.submissions.refresh")}
            </button>
          ) : undefined
        }
      >
        {coming.length > 0 ? (
          <List>
            {coming.map(({ it, d }) => {
              const n = daysTo(d.at);
              const local = new Date(d.at);
              return (
                <Item
                  key={`${it.id}-${d.id}`}
                  title={venueName(it)}
                  sub={`${d.label || label(d.kind)} · ${fmt.monthDay(local)} ${fmt.time(local)}`}
                  trail={<span className={`k-item-value${n <= 7 ? " soon" : ""}`}>{dueText(t, n)}</span>}
                  onClick={() => open(it)}
                />
              );
            })}
          </List>
        ) : (
          <Card tone="plain">
            <span className="k-mute">{t("watch.noUpcoming")}</span>
          </Card>
        )}
      </Sec>
      {quiet.length > 0 && (
        <Sec title={t("k.submissions.quiet")}>
          <List>
            {quiet.map((it) => (
              <Item key={it.id} title={venueName(it)} sub={it.kind === "journal" ? t("watch.rolling") : t("watch.noUpcoming")} chevron onClick={() => open(it)} />
            ))}
          </List>
        </Sec>
      )}
    </>
  );
}

/** One venue: all its dates, a date added by hand, start a submission, stop following. */
function VenuePage({ id }: { id: string }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const { data, loading } = useLoad(WATCH_KEY, loadWatch);
  const [adding, setAdding] = useState(false);
  const it = data?.items.find((x) => x.id === id);
  if (!it) return <Page title={t("k.submissions.deadlines")}>{!data && loading ? <Loading /> : <Empty title={t("k.submissions.gone")} />}</Page>;
  const label = (k: DeadlineKind) => t(`watch.kind.${k}` as TKey);
  const deadlines = [...it.deadlines].sort((a, b) => a.at.localeCompare(b.at));
  const facts = [it.confDates, it.place, it.rank?.ccf && it.rank.ccf !== "N" ? `CCF ${it.rank.ccf}` : "", it.rank?.core && it.rank.core !== "N" ? `CORE ${it.rank.core}` : ""].filter(Boolean).join(" · ");

  const run = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      toast(errorText(e));
    }
  };
  const removeDeadline = (d: WatchDeadline) => run(() => changeItem(it.id, (x) => ({ ...x, deadlines: x.deadlines.filter((y) => y.id !== d.id) })));
  const unfollow = () =>
    run(async () => {
      if (!(await api.confirm(t("watch.unfollowConfirm", { name: it.short || it.name })))) return;
      await dropFromGoogle(it);
      await changeWatch((s) => ({ ...s, items: s.items.filter((x) => x.id !== it.id) }));
      nav.pop();
    });
  const start = () => {
    const nd = nextDeadline(it);
    nav.push(() => <NewSubmission venue={venueName(it)} deadline={nd ? ymd(new Date(nd.at)) : ""} />);
  };

  return (
    <Page
      title={venueName(it)}
      right={
        it.homepage ? (
          <button className="k-iconbtn" aria-label={t("watch.homepage")} onClick={() => void api.openUrl(it.homepage).catch((e) => toast(errorText(e)))}>
            <ExternalLink size={18} />
          </button>
        ) : undefined
      }
    >
      <Card>
        <div className="k-submissions-title">{it.name}</div>
        <div className="k-submissions-now">
          <Tag>{t(`watch.type.${it.kind}` as TKey)}</Tag>
          {facts && <span className="k-small k-mute k-grow">{facts}</span>}
        </div>
      </Card>

      <Sec title={t("watch.deadlines")} action={<button onClick={() => setAdding(true)}>{t("watch.addDeadline")}</button>}>
        {deadlines.length === 0 ? (
          <Card tone="plain">
            <span className="k-mute">{it.kind === "journal" ? t("watch.rolling") : t("watch.noDeadlines")}</span>
          </Card>
        ) : (
          <List>
            {deadlines.map((d) => {
              const local = new Date(d.at);
              const past = local.getTime() < Date.now();
              const n = daysTo(d.at);
              return (
                <Item
                  key={d.id}
                  done={past}
                  title={d.label || label(d.kind)}
                  sub={`${fmt.date(local)} ${fmt.weekdayShort(local)} ${fmt.time(local)}`}
                  trail={
                    <>
                      <span className={`k-item-value${!past && n <= 7 ? " soon" : ""}`}>{past ? t("watch.passed") : dueText(t, n)}</span>
                      {d.source === "manual" && (
                        <button className="k-submissions-x" aria-label={t("common.delete")} onClick={() => void removeDeadline(d)}>
                          <X size={16} />
                        </button>
                      )}
                    </>
                  }
                />
              );
            })}
          </List>
        )}
        {it.ccfKey && <Note>{t("k.submissions.ccfNote")}</Note>}
      </Sec>

      {it.notes.trim() && (
        <Sec title={t("watch.notes")}>
          <Card>
            <div className="k-submissions-plain">{it.notes}</div>
          </Card>
        </Sec>
      )}

      <Sec>
        <div className="k-submissions-actions">
          <Btn kind="soft" wide icon={<Send size={16} />} onClick={start}>
            {t("watch.start")}
          </Btn>
          <Btn kind="danger" wide onClick={() => void unfollow()}>
            {t("watch.unfollow")}
          </Btn>
        </div>
      </Sec>

      {adding && (
        <DeadlineSheet
          first={it.kind === "journal" ? "special" : "paper"}
          onClose={() => setAdding(false)}
          onAdd={(d) => {
            setAdding(false);
            void run(() => changeItem(it.id, (x) => ({ ...x, deadlines: [...x.deadlines, d] })));
          }}
        />
      )}
    </Page>
  );
}

/** A date added by hand (a special issue, a camera-ready date), in this phone's time. */
function DeadlineSheet({ first, onClose, onAdd }: { first: DeadlineKind; onClose: () => void; onAdd: (d: WatchDeadline) => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<DeadlineKind>(first);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("23:59");
  const original = `${date} ${time || "23:59"}`;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(date) ? toInstant(original, "") : null;
  return (
    <Sheet title={t("watch.addDeadline")} onClose={onClose} onDone={() => at && onAdd({ id: newWatchId("d"), kind, label: text.trim(), at, tz: "", original, source: "manual" })} doneDisabled={!at}>
      <div className="k-card flush">
        <Field label={t("watch.kindLabel")}>
          <select value={kind} onChange={(e) => setKind(e.target.value as DeadlineKind)}>
            {DEADLINE_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`watch.kind.${k}` as TKey)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("watch.date")}>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t("watch.time")}>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label={t("watch.dlLabel")}>
          <input value={text} placeholder={kind === "special" ? t("watch.specialPh") : ""} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

/** Follow a venue: pick a conference from the public list (its dates come filled in), or type one in. */
export function FollowPage() {
  const { t } = useI18n();
  const nav = useNav();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<WatchItem["kind"]>("conference");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [ccf, setCcf] = useState<CcfConf[] | null>(null);
  const [fetching, setFetching] = useState(false);
  const [q, setQ] = useState("");

  const done = () => {
    toast(t("k.submissions.followed"));
    nav.pop();
  };
  const fetchList = async () => {
    setFetching(true);
    try {
      const r = await loadCcf(false);
      if (r.list.length) setCcf(r.list);
      else toast(t("k.submissions.ccfFailed"));
    } catch {
      toast(t("k.submissions.ccfFailed"));
    } finally {
      setFetching(false);
    }
  };
  const followConf = async (c: CcfConf) => {
    if (busy) return;
    setBusy(true);
    try {
      await changeWatch((s) => (s.items.some((i) => i.ccfKey === c.key) ? s : { ...s, items: [...s.items, applyCcf(null, c).item] }));
      done();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };
  const followOwn = async () => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const deadlines: WatchDeadline[] = [];
      const original = `${date} 23:59`;
      const at = date ? toInstant(original, "") : null;
      if (at) deadlines.push({ id: newWatchId("d"), kind: kind === "journal" ? "special" : "paper", label: "", at, tz: "", original, source: "manual" });
      const item: WatchItem = { id: newWatchId(), kind, name: name.trim(), short: "", homepage: "", deadlines, notes: "", addedAt: now, updatedAt: now };
      await changeWatch((s) => ({ ...s, items: [...s.items, item] }));
      done();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  const hits = ccf ? searchCcf(ccf, q, 8) : [];
  return (
    <Page
      title={t("watch.follow")}
      footer={
        <Btn kind="fill" wide busy={busy} disabled={!name.trim()} onClick={() => void followOwn()}>
          {t("watch.follow")}
        </Btn>
      }
    >
      <Sec title={t("k.submissions.findConf")}>
        {ccf ? (
          <>
            <label className="k-search">
              <Search size={17} />
              <input value={q} placeholder={t("k.submissions.findPh")} onChange={(e) => setQ(e.target.value)} />
            </label>
            {hits.length > 0 && (
              <div className="k-submissions-hits">
                <List>
                  {hits.map((c) => {
                    const nd = c.timeline.filter((x) => new Date(x.at).getTime() > Date.now()).sort((a, b) => a.at.localeCompare(b.at))[0];
                    return <Item key={c.key} title={`${c.title} ${c.year}`} sub={[c.description, nd ? `${nd.original.slice(0, 10)} ${c.tz}` : ""].filter(Boolean).join(" · ")} onClick={() => void followConf(c)} />;
                  })}
                </List>
              </div>
            )}
            {q.trim().length > 1 && hits.length === 0 && <Note>{t("k.submissions.findNone")}</Note>}
          </>
        ) : (
          <Card>
            <div className="k-mute k-small">{t("k.submissions.findHint")}</div>
            <div className="k-submissions-fetch">
              <Btn small busy={fetching} onClick={() => void fetchList()}>
                {t("k.submissions.findLoad")}
              </Btn>
            </div>
          </Card>
        )}
      </Sec>

      <Sec title={t("k.submissions.ownVenue")}>
        <div className="k-card flush">
          <Field label={t("k.submissions.venueName")}>
            <input value={name} placeholder="IEEE T-RO" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("watch.typeLabel")}>
            <select value={kind} onChange={(e) => setKind(e.target.value as WatchItem["kind"])}>
              <option value="conference">{t("watch.type.conference")}</option>
              <option value="journal">{t("watch.type.journal")}</option>
            </select>
          </Field>
          <Field label={t("sub.field.deadline")}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Note>{t("k.submissions.ownNote")}</Note>
      </Sec>
    </Page>
  );
}
