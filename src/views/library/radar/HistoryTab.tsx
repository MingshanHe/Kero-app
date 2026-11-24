// Paper radar › History: every paper that passed the first pass in the last 60 days (and what you
// kept for later), searchable by words and filtered by direction, score, tag and what you did.
import { useEffect, useMemo, useState } from "react";
import { BookOpen, Clock, ExternalLink, Plus, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import { api } from "../../../lib/api";
import { KEEP_DAYS, loadDay, recentDays, type RadarPaper } from "../../../lib/radar/model";
import { TAGS } from "../../../lib/radar/ai";
import { best } from "../../../lib/radar/run";
import { useI18n, type TKey } from "../../../i18n";
import type { RadarCtx } from "./RadarPane";
import { srcLabel } from "./TodayTab";

type Row = RadarPaper & { day: string };

export function HistoryTab({ ctx }: { ctx: RadarCtx }) {
  const { t } = useI18n();
  const dirs = ctx.profile.directions.filter((d) => !d.off);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [dir, setDir] = useState("");
  const [min, setMin] = useState(0);
  const [tag, setTag] = useState("");
  const [state, setState] = useState<"" | "later" | "added" | "up" | "down">("");

  useEffect(() => {
    let alive = true;
    void (async () => {
      const days = await recentDays(KEEP_DAYS);
      const out: Row[] = [];
      for (const d of days) {
        const f = await loadDay(d);
        if (f) out.push(...f.papers.map((p) => ({ ...p, day: d })));
        if (!alive) return;
      }
      setRows(out);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Kept for later but no longer in a day file (older than 60 days, or from the old list).
  const kept = useMemo(() => {
    const inRows = new Set((rows ?? []).map((r) => r.key));
    return Object.entries(ctx.marks)
      .filter(([k, m]) => m.paper && !inRows.has(k) && (m.state === "later" || m.state === "added" || m.vote))
      .map(([, m]) => ({ ...m.paper!, src: [], d: {}, found: m.at, day: m.at.slice(0, 10) }) as Row);
  }, [rows, ctx.marks]);

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return [...(rows ?? []), ...kept]
      .filter((p) => {
        const m = ctx.marks[p.key];
        if (state === "later" && m?.state !== "later") return false;
        if (state === "added" && m?.state !== "added") return false;
        if ((state === "up" || state === "down") && m?.vote !== state) return false;
        if (dir && !p.d[dir]) return false;
        const sc = dir ? (p.d[dir]?.f ?? 0) : best(p);
        if (min && sc < min) return false;
        if (tag && !p.tags?.includes(tag)) return false;
        if (words.length) {
          const text = `${p.title} ${p.authors.join(" ")} ${p.abstract} ${p.sum ?? ""} ${p.venue}`.toLowerCase();
          if (!words.every((w) => text.includes(w))) return false;
        }
        return true;
      })
      .sort((a, b) => b.day.localeCompare(a.day) || (dir ? (b.d[dir]?.f ?? 0) - (a.d[dir]?.f ?? 0) : best(b) - best(a)));
  }, [rows, kept, q, dir, min, tag, state, ctx.marks]);

  return (
    <div className="radar-body">
      <div className="radar-filters">
        <label className="search-box grow">
          <Search size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("radar.h.search")} />
        </label>
        <select value={dir} onChange={(e) => setDir(e.target.value)}>
          <option value="">{t("radar.allDirs")}</option>
          {dirs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select value={min} onChange={(e) => setMin(Number(e.target.value))}>
          <option value={0}>{t("radar.h.anyScore")}</option>
          <option value={5}>≥ 5</option>
          <option value={6}>≥ 6</option>
          <option value={8}>≥ 8</option>
        </select>
        <select value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="">{t("radar.h.anyTag")}</option>
          {TAGS.map((x) => (
            <option key={x} value={x}>
              {t(`radar.tag.${x}` as TKey)}
            </option>
          ))}
        </select>
        <select value={state} onChange={(e) => setState(e.target.value as typeof state)}>
          <option value="">{t("radar.h.anyState")}</option>
          <option value="later">{t("feeds.later")}</option>
          <option value="added">{t("radar.h.added")}</option>
          <option value="up">👍</option>
          <option value="down">👎</option>
        </select>
      </div>
      {rows === null ? (
        <p className="muted small pad">{t("common.loading")}</p>
      ) : list.length === 0 ? (
        <p className="muted small pad">{t("radar.h.none")}</p>
      ) : (
        <>
          <p className="muted tiny">{t("radar.h.count", { n: list.length })}</p>
          <div className="radar-hist">
            {list.slice(0, 400).map((p) => {
              const m = ctx.marks[p.key];
              const sc = dir ? (p.d[dir]?.f ?? 0) : best(p);
              return (
                <div key={`${p.day}-${p.key}`} className="radar-hrow">
                  <span className="muted tiny">{p.day.slice(5)}</span>
                  <b className="rh-score">{Object.keys(p.d).length ? sc.toFixed(1) : "—"}</b>
                  <div className="grow">
                    <div className="rh-title">{p.title}</div>
                    <div className="muted tiny">
                      {p.authors.slice(0, 3).join(", ")}
                      {p.authors.length > 3 ? " et al." : ""}
                      {p.src[0] ? ` · ${srcLabel(p.src[0])}` : p.venue ? ` · ${p.venue}` : ""}
                      {p.sum ? ` · ${p.sum}` : ""}
                    </div>
                  </div>
                  {m?.vote === "up" && <ThumbsUp size={13} className="muted" />}
                  {m?.vote === "down" && <ThumbsDown size={13} className="muted" />}
                  {m?.paperId ? (
                    <button className="icon-btn" title={t("feeds.open")} onClick={() => ctx.openPaper(m.paperId!)}>
                      <BookOpen size={14} />
                    </button>
                  ) : (
                    <button className="icon-btn" title={t("radar.add")} disabled={ctx.adding === p.key} onClick={() => void ctx.add(p, dir || undefined)}>
                      <Plus size={14} />
                    </button>
                  )}
                  <button className={`icon-btn ${m?.state === "later" ? "on" : ""}`} title={t("feeds.later")} onClick={() => void ctx.mark(p, { state: m?.state === "later" ? undefined : "later" })}>
                    <Clock size={14} />
                  </button>
                  {p.url && (
                    <button className="icon-btn" title={t("radar.openSource")} onClick={() => void api.openUrl(p.url)}>
                      <ExternalLink size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
