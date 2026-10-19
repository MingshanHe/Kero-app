// The journals / conferences of the library with their metrics: your official IF, OpenAlex's ≈ value
// and h-index; fill the missing ones from OpenAlex, fix a match, merge two spellings.
import { useMemo, useRef, useState } from "react";
import { ExternalLink, Gauge, Loader2, Search, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { applySource, fillFromOpenAlex, fmtMetric, libraryVenues, searchSources, venueMetric, type OaSource, type VenueInfo, type VenueStore } from "../../lib/venues";

export function VenuesDialog({
  papers,
  venues,
  onClose,
}: {
  papers: PaperMeta[];
  venues: { store: VenueStore; save: (s: VenueStore) => Promise<void> };
  onClose: () => void;
}) {
  const { t } = useI18n();
  const rows = useMemo(() => libraryVenues(papers, venues.store), [papers, venues.store]);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const cancel = useRef({ cancelled: false });
  const missing = rows.filter((r) => !r.info.openalexId && !r.info.notFound).length;

  const upsert = async (v: VenueInfo) => {
    await venues.save({ version: 1, venues: [...venues.store.venues.filter((x) => x.key !== v.key), v] });
  };
  const fill = async () => {
    setError(null);
    cancel.current = { cancelled: false };
    setBusy({ done: 0, total: missing });
    try {
      const next = await fillFromOpenAlex(
        venues.store,
        rows.map((r) => r.info),
        (done, total) => setBusy({ done, total }),
        cancel.current,
      );
      await venues.save(next);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const merge = async (from: VenueInfo, intoKey: string) => {
    const into = venues.store.venues.find((v) => v.key === intoKey) ?? rows.find((r) => r.info.key === intoKey)?.info;
    if (!into) return;
    const merged: VenueInfo = { ...into, aliases: [...new Set([...into.aliases, from.key, ...from.aliases])] };
    await venues.save({ version: 1, venues: [...venues.store.venues.filter((v) => v.key !== from.key && v.key !== into.key), merged] });
    setOpen(null);
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal venues-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <Gauge size={18} />
          <h2>{t("venue.title")}</h2>
          <span className="spacer" />
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="muted small">{t("venue.about")}</p>
        <div className="inline-row">
          {busy ? (
            <>
              <Loader2 size={14} className="spin" /> {t("venue.filling", { done: busy.done, total: busy.total })}
              <button className="btn small ghost" onClick={() => (cancel.current.cancelled = true)}>
                {t("common.cancel")}
              </button>
            </>
          ) : (
            <button className="btn small primary" disabled={!missing} onClick={() => void fill()}>
              {t("venue.fill", { n: missing })}
            </button>
          )}
          <span className="muted small">{t("venue.count", { n: rows.length })}</span>
        </div>
        {error && <div className="banner error">{error}</div>}
        <div className="venues-table-wrap">
          <table className="venues-table">
            <thead>
              <tr>
                <th>{t("venue.col.name")}</th>
                <th className="num">{t("venue.col.papers")}</th>
                <th className="num" title={t("venue.approxHint")}>≈IF</th>
                <th className="num">h</th>
                <th className="num">{t("venue.col.yours")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ info, papers: n }) => {
                const m = venueMetric(info);
                return (
                  <VenueRow
                    key={info.key}
                    info={info}
                    papers={n}
                    metric={m ? fmtMetric(m) : ""}
                    open={open === info.key}
                    onToggle={() => setOpen(open === info.key ? null : info.key)}
                    onChange={(v) => void upsert(v)}
                    others={rows.filter((r) => r.info.key !== info.key).map((r) => r.info)}
                    onMerge={(k) => void merge(info, k)}
                  />
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted small pad">
                    {t("venue.none")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function VenueRow({
  info,
  papers,
  open,
  onToggle,
  onChange,
  others,
  onMerge,
}: {
  info: VenueInfo;
  papers: number;
  metric: string;
  open: boolean;
  onToggle: () => void;
  onChange: (v: VenueInfo) => void;
  others: VenueInfo[];
  onMerge: (key: string) => void;
}) {
  const { t } = useI18n();
  const [ifText, setIfText] = useState(info.impact ? String(info.impact) : "");
  const [q, setQ] = useState(info.name);
  const [hits, setHits] = useState<OaSource[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const commitIf = () => {
    const v = Number(ifText.replace(",", "."));
    const impact = ifText.trim() && v > 0 ? Math.round(v * 1000) / 1000 : undefined;
    if (impact !== info.impact) onChange({ ...info, impact, impactYear: impact ? info.impactYear ?? new Date().getFullYear() : undefined });
  };
  const search = async () => {
    setSearching(true);
    setErr(null);
    try {
      setHits(await searchSources(q, 8));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSearching(false);
    }
  };
  return (
    <>
      <tr className={open ? "open" : ""}>
        <td>
          <button className="link venue-name" onClick={onToggle}>
            {info.name}
          </button>
          {info.oaName && info.oaName.toLowerCase() !== info.name.toLowerCase() && <div className="muted small">→ {info.oaName}</div>}
          {info.notFound && !info.openalexId && <div className="muted small">{t("venue.notFound")}</div>}
        </td>
        <td className="num">{papers}</td>
        <td className="num">{typeof info.citedness === "number" ? info.citedness.toFixed(2) : ""}</td>
        <td className="num">{info.hIndex ?? ""}</td>
        <td className="num">
          <input
            className="venue-if-input"
            value={ifText}
            inputMode="decimal"
            placeholder="—"
            title={t("venue.ifHint")}
            onChange={(e) => setIfText(e.target.value)}
            onBlur={commitIf}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          />
        </td>
        <td>
          {info.homepage && (
            <button className="icon-btn tiny" title={info.homepage} onClick={() => void api.openUrl(info.homepage!)}>
              <ExternalLink size={13} />
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="venue-edit">
          <td colSpan={6}>
            <div className="inline-row">
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} placeholder={t("venue.searchPh")} />
              <button className="btn small" onClick={() => void search()} disabled={searching}>
                {searching ? <Loader2 size={13} className="spin" /> : <Search size={13} />} {t("venue.search")}
              </button>
              {info.openalexId && (
                <button className="btn small ghost" onClick={() => onChange({ ...info, openalexId: undefined, oaName: undefined, citedness: undefined, hIndex: undefined, notFound: true })}>
                  {t("venue.unmatch")}
                </button>
              )}
              <label className="muted small">
                {t("venue.ifYear")}
                <input
                  className="venue-year"
                  type="number"
                  value={info.impactYear ?? ""}
                  onChange={(e) => onChange({ ...info, impactYear: Number(e.target.value) || undefined })}
                />
              </label>
            </div>
            {err && <div className="banner error small">{err}</div>}
            {hits && (
              <div className="venue-hits">
                {hits.length === 0 && <div className="muted small">{t("venue.noHits")}</div>}
                {hits.map((h) => (
                  <button key={h.id} className="venue-hit" onClick={() => (onChange(applySource(info, h)), setHits(null))}>
                    <b>{h.name}</b>
                    <span className="muted small">
                      {[h.type, h.publisher, h.issn, typeof h.citedness === "number" ? `≈IF ${h.citedness.toFixed(2)}` : "", h.hIndex ? `h ${h.hIndex}` : ""].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {others.length > 0 && (
              <label className="muted small venue-merge">
                {t("venue.mergeInto")}
                <select value="" onChange={(e) => e.target.value && onMerge(e.target.value)}>
                  <option value="">—</option>
                  {others.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
