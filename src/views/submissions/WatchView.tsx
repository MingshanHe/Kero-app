// "关注": the journals and conferences you're aiming at — search and follow (conferences from
// ccf-deadlines, journals from OpenAlex, or a homepage link), their deadlines in local time with
// a countdown, special issues added by hand, the calendar layer, optional Google Calendar copy,
// and "start a submission" from any of them.
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ExternalLink, Link2, Loader2, Plus, RefreshCw, Search, Send, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { ymd } from "../../lib/dates";
import type { AppInfo, CalendarInfo } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { DateField } from "../../components/DateField";
import { PaneResizer } from "../../components/PaneResizer";
import { searchSources, type OaSource } from "../../lib/venues";
import {
  applyCcf,
  DEADLINE_KINDS,
  dropFromGoogle,
  gsyncTarget,
  loadCcf,
  loadWatch,
  newWatchId,
  nextDeadline,
  searchCcf,
  setGsyncTarget,
  syncToGoogle,
  toInstant,
  useWatch,
  type CcfConf,
  type DeadlineKind,
  type WatchDeadline,
  type WatchItem,
  type WatchStore,
} from "../../lib/watch";

const TZS = ["", "AoE", "UTC", "UTC-8", "UTC-7", "UTC-5", "UTC+1", "UTC+2", "UTC+8", "UTC+9"];

export function WatchView({ info, onStart }: { info: AppInfo; onStart: (venue: string, deadline: string) => void }) {
  const { t, fmt } = useI18n();
  const watch = useWatch();
  const [ccf, setCcf] = useState<CcfConf[]>([]);
  const [ccfAt, setCcfAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gs, setGs] = useState(gsyncTarget());
  const label = (k: DeadlineKind) => t(`watch.kind.${k}` as TKey);
  const store = watch.store;

  const commit = async (next: WatchStore) => {
    let s = next;
    if (gsyncTarget()) s = await syncToGoogle(s, label).catch(() => s);
    await watch.save(s);
  };

  // The conference list; followed conferences get their dates refreshed when it's newer.
  const refresh = async (force: boolean) => {
    setRefreshing(true);
    const r = await loadCcf(force);
    setCcf(r.list);
    setCcfAt(r.fetchedAt);
    if (r.error && !r.list.length) setError(t("watch.ccfError", { error: r.error }));
    if (r.fetchedAt && r.list.length && (force || !store.refreshedAt || store.refreshedAt < r.fetchedAt)) {
      const cur = await loadWatch();
      let changed = false;
      const items = cur.items.map((it) => {
        if (it.kind !== "conference" || !it.ccfKey) return it;
        const c = r.list.find((x) => x.key === it.ccfKey);
        if (!c) return it;
        const res = applyCcf(it, c);
        changed = changed || res.changed;
        return res.item;
      });
      await commit({ ...cur, items, refreshedAt: r.fetchedAt });
      if (changed) setError(null);
    }
    setRefreshing(false);
  };
  useEffect(() => {
    if (watch.loaded) void refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watch.loaded]);

  const items = useMemo(
    () =>
      [...store.items].sort((a, b) => {
        const x = nextDeadline(a)?.at ?? "9999";
        const y = nextDeadline(b)?.at ?? "9999";
        return x.localeCompare(y) || a.name.localeCompare(b.name);
      }),
    [store.items],
  );
  const selected = store.items.find((i) => i.id === selectedId) ?? null;

  const upsert = async (it: WatchItem) => {
    const next = { ...store, items: [...store.items.filter((x) => x.id !== it.id), { ...it, updatedAt: new Date().toISOString() }] };
    await commit(next);
  };
  const followCcf = async (c: CcfConf) => {
    const existing = store.items.find((i) => i.ccfKey === c.key);
    if (existing) return setSelectedId(existing.id);
    const { item } = applyCcf(null, c);
    await upsert(item);
    setSelectedId(item.id);
  };
  const followJournal = async (s: OaSource) => {
    const existing = store.items.find((i) => i.openalexId === s.id);
    if (existing) return setSelectedId(existing.id);
    const now = new Date().toISOString();
    const item: WatchItem = {
      id: newWatchId(),
      kind: s.type === "conference" ? "conference" : "journal",
      name: s.name,
      short: "",
      homepage: s.homepage ?? "",
      issn: s.issn,
      openalexId: s.id,
      citedness: s.citedness,
      hIndex: s.hIndex,
      deadlines: [],
      notes: "",
      addedAt: now,
      updatedAt: now,
    };
    await upsert(item);
    setSelectedId(item.id);
  };
  const followLink = async (url: string, name: string) => {
    const now = new Date().toISOString();
    let host = url;
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      /* not a URL: keep the text */
    }
    const item: WatchItem = { id: newWatchId(), kind: "journal", name: name.trim() || host, short: "", homepage: url, deadlines: [], notes: "", addedAt: now, updatedAt: now };
    await upsert(item);
    setSelectedId(item.id);
  };
  const unfollow = async (it: WatchItem) => {
    if (!(await api.confirm(t("watch.unfollowConfirm", { name: it.short || it.name })))) return;
    await dropFromGoogle(it);
    setSelectedId(null);
    await watch.save({ ...store, items: store.items.filter((x) => x.id !== it.id) });
  };

  const due = (at: string) => {
    const days = Math.ceil((new Date(at).getTime() - Date.now()) / 86400e3);
    return days < 0 ? t("watch.passed") : days === 0 ? t("sub.dueToday") : t("sub.dueIn", { n: days });
  };

  return (
    <div className="lib-content watch">
      <div className="watch-main">
        <FollowBar ccf={ccf} onCcf={(c) => void followCcf(c)} onJournal={(s) => void followJournal(s)} onLink={(u, n) => void followLink(u, n)} />
        <div className="watch-meta muted small">
          <span>{ccfAt ? t("watch.ccfAt", { when: fmt.monthDay(new Date(ccfAt)) }) : t("watch.ccfNever")}</span>
          <button className="link small" disabled={refreshing} onClick={() => void refresh(true)}>
            {refreshing ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />} {t("watch.refresh")}
          </button>
          <span className="spacer" />
          <GoogleSync
            accounts={info.accounts.map((a) => a.email)}
            target={gs}
            onChange={async (v) => {
              setGsyncTarget(v);
              setGs(v);
              if (v) await commit(store);
            }}
          />
        </div>
        {error && (
          <div className="banner error">
            <span>{error}</span>
            <button className="icon-btn" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        {watch.loaded && items.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">🎯</div>
            <h2>{t("watch.emptyTitle")}</h2>
            <p className="muted">{t("watch.emptyDesc")}</p>
          </div>
        ) : (
          <div className="watch-list">
            {items.map((it) => {
              const nd = nextDeadline(it);
              const days = nd ? Math.ceil((new Date(nd.at).getTime() - Date.now()) / 86400e3) : null;
              return (
                <button key={it.id} className={`watch-card ${it.id === selectedId ? "on" : ""}`} onClick={() => setSelectedId(it.id)}>
                  <div className="watch-card-top">
                    <span className={`watch-kind ${it.kind}`}>{t(`watch.type.${it.kind}` as TKey)}</span>
                    <b>{it.short || it.name}</b>
                    {it.year ? <span className="muted small">{it.year}</span> : null}
                    {it.changedAt && <em className="watch-changed">{t("watch.changed")}</em>}
                    <span className="spacer" />
                    {it.rank?.ccf && it.rank.ccf !== "N" && <em className="watch-rank">CCF {it.rank.ccf}</em>}
                    {it.rank?.core && it.rank.core !== "N" && <em className="watch-rank">CORE {it.rank.core}</em>}
                    {typeof it.citedness === "number" && <em className="watch-rank" title={t("venue.approxHint")}>≈IF {it.citedness.toFixed(1)}</em>}
                  </div>
                  {it.short && it.name !== it.short && <div className="muted small ellipsis">{it.name}</div>}
                  <div className="watch-card-next">
                    {nd ? (
                      <>
                        <CalendarClock size={13} /> {nd.label || label(nd.kind)} · {fmt.monthDay(new Date(nd.at))} {fmtTime(new Date(nd.at))}
                        <span className={`due ${days !== null && days <= 7 ? "soon" : ""}`}>{due(nd.at)}</span>
                      </>
                    ) : (
                      <span className="muted small">{it.kind === "journal" ? t("watch.rolling") : t("watch.noUpcoming")}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {selected && <PaneResizer id="watch-detail" target="next" min={340} max={800} />}
      {selected && (
        <WatchDetail
          key={selected.id}
          item={selected}
          label={label}
          onChange={(it) => void upsert(it)}
          onUnfollow={() => void unfollow(selected)}
          onClose={() => setSelectedId(null)}
          onStart={() => {
            const nd = nextDeadline(selected);
            onStart(`${selected.short || selected.name}${selected.year ? ` ${selected.year}` : ""}`, nd ? ymd(new Date(nd.at)) : "");
          }}
        />
      )}
    </div>
  );
}

const fmtTime = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** Search box: conferences (ccf-deadlines) and journals (OpenAlex) as you type; or a link. */
function FollowBar({ ccf, onCcf, onJournal, onLink }: { ccf: CcfConf[]; onCcf: (c: CcfConf) => void; onJournal: (s: OaSource) => void; onLink: (url: string, name: string) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [journals, setJournals] = useState<OaSource[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [linkName, setLinkName] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const isUrl = /^https?:\/\//i.test(q.trim());
  const confs = isUrl ? [] : searchCcf(ccf, q, 6);
  useEffect(() => {
    window.clearTimeout(timer.current);
    setJournals(null);
    setErr(null);
    if (q.trim().length < 2 || isUrl) return;
    timer.current = window.setTimeout(async () => {
      setBusy(true);
      try {
        setJournals(await searchSources(q, 6));
      } catch (e) {
        setErr(errorText(e));
      } finally {
        setBusy(false);
      }
    }, 450);
    return () => window.clearTimeout(timer.current);
  }, [q, isUrl]);
  const reset = () => {
    setQ("");
    setJournals(null);
    setLinkName("");
  };
  const open = q.trim().length >= 2;
  return (
    <div className="watch-follow">
      <label className="jobs-search watch-search">
        <Search size={14} />
        <input value={q} placeholder={t("watch.searchPh")} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && reset()} />
        {busy && <Loader2 size={13} className="spin" />}
      </label>
      {open && (
        <div className="watch-results">
          {isUrl ? (
            <div className="watch-link-row">
              <Link2 size={14} />
              <input value={linkName} placeholder={t("watch.linkNamePh")} onChange={(e) => setLinkName(e.target.value)} />
              <button className="btn small primary" onClick={() => (onLink(q.trim(), linkName), reset())}>
                <Plus size={13} /> {t("watch.follow")}
              </button>
            </div>
          ) : (
            <>
              <div className="watch-results-head">{t("watch.confs")}</div>
              {confs.length === 0 && <div className="muted small pad">{ccf.length ? t("watch.noConf") : t("watch.ccfLoading")}</div>}
              {confs.map((c) => {
                const nd = c.timeline.filter((x) => new Date(x.at).getTime() > Date.now()).sort((a, b) => a.at.localeCompare(b.at))[0];
                return (
                  <button key={c.key} className="watch-hit" onClick={() => (onCcf(c), reset())}>
                    <b>
                      {c.title} {c.year}
                    </b>
                    <span className="muted small">
                      {[c.description, c.rank.ccf && c.rank.ccf !== "N" ? `CCF ${c.rank.ccf}` : "", c.rank.core && c.rank.core !== "N" ? `CORE ${c.rank.core}` : "", nd ? `${t("watch.kind.paper")} ${nd.original} ${c.tz}` : ""].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                );
              })}
              <div className="watch-results-head">{t("watch.journals")}</div>
              {err && <div className="banner error small">{err}</div>}
              {journals?.length === 0 && <div className="muted small pad">{t("venue.noHits")}</div>}
              {journals?.map((s) => (
                <button key={s.id} className="watch-hit" onClick={() => (onJournal(s), reset())}>
                  <b>{s.name}</b>
                  <span className="muted small">{[s.type, s.publisher, s.issn, typeof s.citedness === "number" ? `≈IF ${s.citedness.toFixed(2)}` : "", s.hIndex ? `h ${s.hIndex}` : ""].filter(Boolean).join(" · ")}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function GoogleSync({ accounts, target, onChange }: { accounts: string[]; target: { account: string; calendarId: string } | null; onChange: (v: { account: string; calendarId: string } | null) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!accounts.length) return <span className="muted small">{t("watch.gsyncNoAccount")}</span>;
  const enable = async (account: string) => {
    setBusy(true);
    setErr(null);
    try {
      const cals: CalendarInfo[] = await api.calendarList();
      const name = t("watch.gcalName");
      const found = cals.find((c) => c.account === account && c.summary === name);
      const id = found ? found.id : await api.calendarCreateCalendar(account, name, Intl.DateTimeFormat().resolvedOptions().timeZone);
      onChange({ account, calendarId: id });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="watch-gsync">
      <label className="check small">
        <input type="checkbox" checked={!!target} disabled={busy} onChange={(e) => (e.target.checked ? void enable(accounts[0]) : onChange(null))} /> {t("watch.gsync")}
      </label>
      {target && accounts.length > 1 && (
        <select value={target.account} onChange={(e) => void enable(e.target.value)}>
          {accounts.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      )}
      {busy && <Loader2 size={12} className="spin" />}
      {err && <span className="error small">{err}</span>}
    </span>
  );
}

function WatchDetail({
  item,
  label,
  onChange,
  onUnfollow,
  onClose,
  onStart,
}: {
  item: WatchItem;
  label: (k: DeadlineKind) => string;
  onChange: (it: WatchItem) => void;
  onUnfollow: () => void;
  onClose: () => void;
  onStart: () => void;
}) {
  const { t, fmt } = useI18n();
  const [draft, setDraft] = useState(item);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(item);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (JSON.stringify(latest.current) !== JSON.stringify(item)) onChange(latest.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    // Seen: clear the "dates changed" mark.
    if (item.changedAt) update({ changedAt: undefined }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const update = (patch: Partial<WatchItem>, now = false) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    window.clearTimeout(timer.current);
    if (now) onChange(next);
    else timer.current = window.setTimeout(() => onChange(latest.current), 600);
  };
  const [adding, setAdding] = useState(false);
  const deadlines = [...draft.deadlines].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <aside className="sub-detail watch-detail">
      <div className="pd-actions">
        <span className={`watch-kind ${draft.kind}`}>{t(`watch.type.${draft.kind}` as TKey)}</span>
        <span className="spacer" />
        {draft.homepage && (
          <button className="icon-btn" title={draft.homepage} onClick={() => void api.openUrl(draft.homepage)}>
            <ExternalLink size={16} />
          </button>
        )}
        <button className="icon-btn danger" title={t("watch.unfollow")} onClick={onUnfollow}>
          <Trash2 size={16} />
        </button>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <textarea className="pd-title" rows={2} value={draft.name} onChange={(e) => update({ name: e.target.value })} />
      <div className="field-row">
        <label className="field grow">
          <span>{t("watch.short")}</span>
          <input value={draft.short} placeholder="ICRA / T-RO" onChange={(e) => update({ short: e.target.value })} />
        </label>
        <label className="field">
          <span>{t("watch.typeLabel")}</span>
          <select value={draft.kind} onChange={(e) => update({ kind: e.target.value as WatchItem["kind"] }, true)}>
            <option value="journal">{t("watch.type.journal")}</option>
            <option value="conference">{t("watch.type.conference")}</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>{t("watch.homepage")}</span>
        <input value={draft.homepage} placeholder="https://" onChange={(e) => update({ homepage: e.target.value })} />
      </label>
      <div className="watch-facts muted small">
        {draft.year ? <span>{draft.year}</span> : null}
        {draft.confDates && <span>📅 {draft.confDates}</span>}
        {draft.place && <span>📍 {draft.place}</span>}
        {draft.rank?.ccf && draft.rank.ccf !== "N" && <span>CCF {draft.rank.ccf}</span>}
        {draft.rank?.core && draft.rank.core !== "N" && <span>CORE {draft.rank.core}</span>}
        {draft.issn && <span>ISSN {draft.issn}</span>}
        {typeof draft.citedness === "number" && <span title={t("venue.approxHint")}>≈IF {draft.citedness.toFixed(2)}</span>}
        {draft.hIndex ? <span>h {draft.hIndex}</span> : null}
      </div>
      {draft.ccfKey && <p className="muted small">{t("watch.fromCcf")}</p>}
      <h3 className="sub-section">
        {t("watch.deadlines")}
        <span className="spacer" />
        <button className="btn tiny ghost" onClick={() => setAdding(true)}>
          <Plus size={12} /> {draft.kind === "journal" ? t("watch.addSpecial") : t("watch.addDeadline")}
        </button>
      </h3>
      {adding && (
        <DeadlineForm
          kind={draft.kind === "journal" ? "special" : "paper"}
          label={label}
          onCancel={() => setAdding(false)}
          onAdd={(d) => {
            setAdding(false);
            update({ deadlines: [...draft.deadlines, d] }, true);
          }}
        />
      )}
      {deadlines.length === 0 && !adding && <p className="muted small">{draft.kind === "journal" ? t("watch.rollingHint") : t("watch.noDeadlines")}</p>}
      <ul className="watch-deadlines">
        {deadlines.map((d) => {
          const local = new Date(d.at);
          const past = local.getTime() < Date.now();
          const days = Math.ceil((local.getTime() - Date.now()) / 86400e3);
          return (
            <li key={d.id} className={past ? "past" : ""}>
              <div className="watch-dl-main">
                <b>{d.label || label(d.kind)}</b>
                <span>
                  {fmt.date(local)} {fmt.weekdayShort(local)} {fmtTime(local)}
                </span>
                {!past && <span className={`due ${days <= 7 ? "soon" : ""}`}>{days === 0 ? t("sub.dueToday") : t("sub.dueIn", { n: days })}</span>}
                {d.link && (
                  <button className="icon-btn tiny" title={d.link} onClick={() => void api.openUrl(d.link!)}>
                    <ExternalLink size={12} />
                  </button>
                )}
                {d.source === "manual" && (
                  <button className="icon-btn tiny" title={t("common.delete")} onClick={() => update({ deadlines: draft.deadlines.filter((x) => x.id !== d.id) }, true)}>
                    <X size={12} />
                  </button>
                )}
              </div>
              {d.tz && (
                <div className="muted small">
                  {t("watch.original", { time: d.original.slice(0, 16), tz: d.tz })}
                  {d.label && d.source === "ccf" ? ` · ${label(d.kind)}` : ""}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <label className="field">
        <span>{t("watch.notes")}</span>
        <textarea rows={4} value={draft.notes} placeholder={t("watch.notesPh")} onChange={(e) => update({ notes: e.target.value })} />
      </label>
      <div className="inline-row">
        <button className="btn primary" onClick={onStart}>
          <Send size={14} /> {t("watch.start")}
        </button>
      </div>
    </aside>
  );
}

function DeadlineForm({ kind: k0, label, onAdd, onCancel }: { kind: DeadlineKind; label: (k: DeadlineKind) => string; onAdd: (d: WatchDeadline) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<DeadlineKind>(k0);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("23:59");
  const [tz, setTz] = useState("");
  const [link, setLink] = useState("");
  const add = () => {
    const original = `${date} ${time || "23:59"}`;
    const at = toInstant(original, tz);
    if (!at) return;
    onAdd({ id: newWatchId("d"), kind, label: text.trim(), at, tz, original, source: "manual", link: link.trim() || undefined });
  };
  return (
    <div className="watch-dl-form">
      <div className="field-row">
        <label className="field">
          <span>{t("watch.kindLabel")}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as DeadlineKind)}>
            {DEADLINE_KINDS.map((x) => (
              <option key={x} value={x}>
                {label(x)}
              </option>
            ))}
          </select>
        </label>
        <label className="field grow">
          <span>{t("watch.dlLabel")}</span>
          <input value={text} placeholder={kind === "special" ? t("watch.specialPh") : ""} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>{t("watch.date")}</span>
          <DateField value={date} clearable={false} onChange={setDate} />
        </label>
        <label className="field">
          <span>{t("watch.time")}</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="field">
          <span>{t("watch.tz")}</span>
          <select value={tz} onChange={(e) => setTz(e.target.value)}>
            {TZS.map((z) => (
              <option key={z || "local"} value={z}>
                {z || t("watch.tzLocal")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>{t("watch.link")}</span>
        <input value={link} placeholder="https://" onChange={(e) => setLink(e.target.value)} />
      </label>
      <div className="inline-row">
        <button className="btn small ghost" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button className="btn small primary" disabled={!/^\d{4}-\d{2}-\d{2}$/.test(date)} onClick={add}>
          {t("common.add")}
        </button>
      </div>
    </div>
  );
}
