// Paper radar › Settings: sources (arXiv, journals and conferences, RSS, Scholar alerts,
// recommendations, citations), how much goes to the AI, automatic updates, the optional OpenAlex /
// Semantic Scholar keys, and the radar's AI models (also in Settings → AI).
import { useEffect, useState } from "react";
import { Bot, KeyRound, Languages, Loader2, Mail, Plus, RotateCcw, Rss, Search, Trash2 } from "lucide-react";
import { api, errorText } from "../../../lib/api";
import { AI_PRESETS } from "../../../lib/aiPresets";
import { newId } from "../../../lib/records";
import { s2Id } from "../../../lib/research";
import { loadWatch } from "../../../lib/watch";
import { saveSources, SUM_LANGS, type SumLang, type Sources, type Venue } from "../../../lib/radar/model";
import { searchVenues, type OaSource } from "../../../lib/radar/fetch";
import type { AppInfo } from "../../../lib/types";
import { LANGS, useI18n } from "../../../i18n";
import type { RadarCtx } from "./RadarPane";

export function SettingsTab({ ctx, onInfo }: { ctx: RadarCtx; onInfo: (i: AppInfo) => void }) {
  const { t } = useI18n();
  const s = ctx.sources;
  const set = (patch: Partial<Sources>) => {
    const next = { ...s, ...patch };
    ctx.setSources(next);
    void saveSources(next).catch((e) => ctx.toast(errorText(e), true));
  };

  return (
    <div className="radar-body radar-settings">
      <section className="card">
        <h3>{t("radar.s.sources")}</h3>
        <label className="check">
          <input type="checkbox" checked={s.arxiv} onChange={(e) => set({ arxiv: e.target.checked })} /> {t("radar.s.arxiv")}
        </label>
        <p className="muted small">{t("radar.s.arxivHint")}</p>
        <div className="row">
          <label className="check small">
            <input type="checkbox" checked={s.cross} onChange={(e) => set({ cross: e.target.checked })} /> {t("radar.s.cross")}
          </label>
          <label className="small">
            {t("radar.s.catchup")}{" "}
            <select value={s.catchupDays} onChange={(e) => set({ catchupDays: Number(e.target.value) })}>
              {[1, 3, 7, 14].map((n) => (
                <option key={n} value={n}>
                  {t("radar.s.days", { n })}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.topics} onChange={(e) => set({ topics: e.target.checked })} /> {t("radar.s.topics")}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.s2rec} onChange={(e) => set({ s2rec: e.target.checked })} /> {t("radar.s.s2rec")}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.scholarMail} onChange={(e) => set({ scholarMail: e.target.checked })} /> <Mail size={13} /> {t("radar.s.scholar")}
        </label>
        <p className="muted small">{t("radar.s.scholarHint")}</p>
      </section>

      <VenuesCard ctx={ctx} venues={s.venues} onChange={(venues) => set({ venues })} />
      <FeedsCard ctx={ctx} feeds={s.rss} onChange={(rss) => set({ rss })} />
      <CitesCard ctx={ctx} cites={s.cites} onChange={(cites) => set({ cites })} />

      <section className="card">
        <h3>{t("radar.s.ranking")}</h3>
        <label className="small">
          {t("radar.s.perDir")}{" "}
          <select value={s.perDir} onChange={(e) => set({ perDir: Number(e.target.value) })}>
            {[20, 30, 50, 80, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">{t("radar.s.perDirHint")}</p>
        <label className="check">
          <input type="checkbox" checked={s.ai} onChange={(e) => set({ ai: e.target.checked })} /> {t("radar.s.ai")}
        </label>
        <label className="small">
          {t("radar.s.aiDaily")}{" "}
          <select value={s.aiDaily} disabled={!s.ai} onChange={(e) => set({ aiDaily: Number(e.target.value) })}>
            {[40, 100, 200, 400, 800].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={s.reports} disabled={!s.ai} onChange={(e) => set({ reports: e.target.checked })} /> {t("radar.s.reports")}
        </label>
        <div className="row">
          <button className="btn small" onClick={() => ctx.rescore()} title={t("radar.s.rescoreHint")}>
            <RotateCcw size={13} /> {t("radar.s.rescore")}
          </button>
        </div>
      </section>

      <section className="card">
        <h3>
          <Languages size={15} /> {t("radar.s.summaries")}
        </h3>
        <label className="check">
          <input type="checkbox" checked={s.sumAll} disabled={!s.ai} onChange={(e) => set({ sumAll: e.target.checked })} /> {t("radar.s.sumAll")}
        </label>
        <p className="muted small">{t("radar.s.sumAllHint")}</p>
        <div className="row">
          <label className="small">
            {t("radar.s.sumLang")}{" "}
            <select value={s.sumLang} disabled={!s.ai} onChange={(e) => set({ sumLang: e.target.value as SumLang })}>
              {SUM_LANGS.map((l) => (
                <option key={l} value={l}>
                  {LANGS.find((x) => x.id === l)?.label ?? l}
                </option>
              ))}
            </select>
          </label>
          <label className="small">
            {t("radar.s.sumLen")}{" "}
            <select value={s.sumLen} disabled={!s.ai} onChange={(e) => set({ sumLen: e.target.value === "para" ? "para" : "line" })}>
              <option value="line">{t("radar.s.sumLine")}</option>
              <option value="para">{t("radar.s.sumPara")}</option>
            </select>
          </label>
        </div>
        <p className="muted small">{t("radar.s.sumLangHint")}</p>
        <div className="row">
          <button className="btn small" disabled={!s.ai} onClick={() => ctx.summarize(undefined, true)} title={t("radar.s.resumHint")}>
            <Languages size={13} /> {t("radar.s.resum")}
          </button>
        </div>
      </section>

      <section className="card">
        <h3>{t("radar.s.when")}</h3>
        <label className="check">
          <input type="checkbox" checked={s.auto} onChange={(e) => set({ auto: e.target.checked })} /> {t("radar.s.auto")}
        </label>
        <p className="muted small">{t("radar.s.autoHint")}</p>
        <label className="check">
          <input type="checkbox" checked={s.notify} onChange={(e) => set({ notify: e.target.checked })} /> {t("radar.s.notify")}
        </label>
      </section>

      {ctx.info && <RadarAiSettings info={ctx.info} onInfo={onInfo} />}
      <KeysCard ctx={ctx} />
    </div>
  );
}

function VenuesCard({ ctx, venues, onChange }: { ctx: RadarCtx; venues: Venue[]; onChange: (v: Venue[]) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<OaSource[] | null>(null);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    setBusy(true);
    try {
      setHits(await searchVenues(q));
    } catch (e) {
      ctx.toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  const addHit = (h: OaSource) => {
    const conf = h.type === "conference";
    // A conference is followed by name (each year's proceedings is its own source; looked up monthly).
    const name = conf ? h.name.replace(/^\s*(19|20)\d{2}\s+/, "").replace(/\b(19|20)\d{2}\b/g, "").replace(/\s+/g, " ").trim() : h.name;
    if (venues.some((v) => v.name === name)) return;
    onChange([...venues, { ids: [h.id], name, kind: conf ? "conference" : "journal" }]);
    setHits(null);
    setQ("");
  };
  const fromWatch = async () => {
    const w = await loadWatch();
    const more = w.items
      .filter((i) => !venues.some((v) => v.name === i.name))
      .map((i): Venue => ({ ids: i.openalexId && /^S\d+$/.test(i.openalexId) ? [i.openalexId] : [], name: i.name, kind: i.kind }));
    if (!more.length) return ctx.toast(t("radar.s.watchNone"));
    onChange([...venues, ...more]);
    ctx.toast(t("radar.s.watchAdded", { n: more.length }));
  };
  return (
    <section className="card">
      <h3>{t("radar.s.venues")}</h3>
      <p className="muted small">{t("radar.s.venuesHint")}</p>
      {venues.map((v) => (
        <div key={v.name} className="sub-row">
          <span className="chip tiny">{v.kind === "conference" ? t("radar.s.conf") : t("radar.s.journal")}</span>
          <span className="sub-label">{v.name}</span>
          {!v.ids.length && v.kind === "journal" && <span className="muted tiny">{t("radar.s.noId")}</span>}
          <span className="spacer" />
          <button className="icon-btn" title={t("common.delete")} onClick={() => onChange(venues.filter((x) => x !== v))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="sub-add">
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && void search()} placeholder={t("radar.s.venuePh")} />
        <button className="btn" disabled={!q.trim() || busy} onClick={() => void search()}>
          {busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />} {t("common.search")}
        </button>
        <button className="btn ghost" onClick={() => void fromWatch()} title={t("radar.s.fromWatchHint")}>
          {t("radar.s.fromWatch")}
        </button>
      </div>
      {hits && (
        <div className="radar-found">
          {hits.length === 0 && <span className="muted small">{t("radar.s.noHits")}</span>}
          {hits.map((h) => (
            <button key={h.id} className="radar-found-row" onClick={() => addHit(h)}>
              <strong>{h.name}</strong> <span className="muted small">{h.type} {h.issn ? `· ${h.issn}` : ""}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function FeedsCard({ ctx, feeds, onChange }: { ctx: RadarCtx; feeds: Sources["rss"]; onChange: (v: Sources["rss"]) => void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const u = url.trim();
    if (!/^https:\/\//i.test(u)) return ctx.toast(t("radar.s.rssHttps"), true);
    setBusy(true);
    try {
      // Try it once, and take the feed's own title when no name was given.
      const xml = await api.researchFeed(u);
      const title = new DOMParser().parseFromString(xml, "application/xml").querySelector("channel > title, feed > title")?.textContent?.trim() ?? "";
      onChange([...feeds, { id: newId("rss"), url: u, name: name.trim() || title.replace(/\s*-\s*new TOC$/i, "") || new URL(u).hostname }]);
      setUrl("");
      setName("");
    } catch (e) {
      ctx.toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h3>
        <Rss size={15} /> {t("radar.s.rss")}
      </h3>
      <p className="muted small">{t("radar.s.rssHint")}</p>
      {feeds.map((f) => (
        <div key={f.id} className="sub-row">
          <span className="sub-label">{f.name}</span>
          <span className="muted tiny ellipsis grow">{f.url}</span>
          <button className="icon-btn" title={t("common.delete")} onClick={() => onChange(feeds.filter((x) => x.id !== f.id))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="sub-add">
        <input className="grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://ieeexplore.ieee.org/rss/TOC….XML" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("radar.s.rssName")} />
        <button className="btn" disabled={!url.trim() || busy} onClick={() => void add()}>
          {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} {t("radar.s.add")}
        </button>
      </div>
    </section>
  );
}

function CitesCard({ ctx, cites, onChange }: { ctx: RadarCtx; cites: string[]; onChange: (v: string[]) => void }) {
  const { t } = useI18n();
  const citable = ctx.papers.filter((p) => s2Id(p)).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  return (
    <section className="card">
      <h3>{t("radar.s.cites")}</h3>
      <p className="muted small">{t("radar.s.citesHint")}</p>
      {cites.map((id) => (
        <div key={id} className="sub-row">
          <span className="sub-label">{ctx.papers.find((p) => p.id === id)?.title ?? id}</span>
          <span className="spacer" />
          <button className="icon-btn" title={t("common.delete")} onClick={() => onChange(cites.filter((x) => x !== id))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <select value="" onChange={(e) => e.target.value && onChange([...new Set([...cites, e.target.value])])}>
        <option value="">{citable.length ? t("feeds.pickPaper") : t("feeds.noCitable")}</option>
        {citable
          .filter((p) => !cites.includes(p.id))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.title.slice(0, 90)}
            </option>
          ))}
      </select>
    </section>
  );
}

function KeysCard({ ctx }: { ctx: RadarCtx }) {
  const { t } = useI18n();
  const [has, setHas] = useState<{ openalex: boolean; s2: boolean } | null>(null);
  const [oa, setOa] = useState("");
  const [s2, setS2] = useState("");
  useEffect(() => {
    void api.radarKeys().then(setHas).catch(() => {});
  }, []);
  const save = async (name: "openalex" | "s2", key: string) => {
    try {
      setHas(await api.radarKeySet(name, key));
      if (name === "openalex") setOa("");
      else setS2("");
      ctx.toast(key ? t("save.saved") : t("radar.s.keyRemoved"));
    } catch (e) {
      ctx.toast(errorText(e), true);
    }
  };
  return (
    <section className="card">
      <h3>
        <KeyRound size={15} /> {t("radar.s.keys")}
      </h3>
      <p className="muted small">{t("radar.s.keysHint")}</p>
      {(
        [
          ["openalex", "OpenAlex", oa, setOa],
          ["s2", "Semantic Scholar", s2, setS2],
        ] as const
      ).map(([id, label, v, setV]) => (
        <div key={id} className="field-row">
          <label className="field grow">
            <span>{label}</span>
            <input type="password" value={v} onChange={(e) => setV(e.target.value)} placeholder={has?.[id] ? t("ai.keySaved") : t("radar.s.keyOptional")} />
          </label>
          <button className="btn" disabled={!v.trim()} onClick={() => void save(id, v.trim())}>
            {t("common.save")}
          </button>
          {has?.[id] && (
            <button className="btn danger-ghost" onClick={() => void save(id, "")}>
              {t("ai.removeKey")}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

/** The radar's models, and optionally its own AI service (also shown in Settings → AI). */
export function RadarAiSettings({ info, onInfo }: { info: AppInfo; onInfo: (i: AppInfo) => void }) {
  const { t } = useI18n();
  const r = info.radar;
  const [own, setOwn] = useState(r.own);
  const [preset, setPreset] = useState(() => AI_PRESETS.find((p) => p.baseUrl === r.baseUrl.replace(/\/+$/, ""))?.id ?? "custom");
  const [provider, setProvider] = useState(r.provider || "openai");
  const [baseUrl, setBaseUrl] = useState(r.baseUrl || "https://api.openai.com/v1");
  const [scoreModel, setScoreModel] = useState(r.scoreModel);
  const [reportModel, setReportModel] = useState(r.reportModel);
  const [embedModel, setEmbedModel] = useState(r.embedModel);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const claude = (own ? provider : info.ai.provider || (/anthropic\.com/.test(info.ai.baseUrl) ? "anthropic" : "openai")) === "anthropic";

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      onInfo(await api.radarSetConfig({ own, provider, baseUrl, scoreModel, reportModel, embedModel, apiKey: apiKey.trim() ? apiKey.trim() : null }));
      setApiKey("");
      setMsg({ text: t("save.saved") });
    } catch (e) {
      setMsg({ text: errorText(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h3>
        <Bot size={15} /> {t("radar.ai.title")}
      </h3>
      <p className="muted small">{t("radar.ai.hint")}</p>
      <label className="check">
        <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> {t("radar.ai.own")}
      </label>
      {own && (
        <>
          <div className="field-row">
            <label className="field grow">
              <span>{t("ai.provider")}</span>
              <select
                value={preset}
                onChange={(e) => {
                  setPreset(e.target.value);
                  const p = AI_PRESETS.find((x) => x.id === e.target.value);
                  if (p) {
                    setProvider(p.provider);
                    setBaseUrl(p.baseUrl);
                  }
                }}
              >
                {AI_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">{t("radar.ai.custom")}</option>
              </select>
            </label>
            <label className="field grow">
              <span>Base URL</span>
              <input value={baseUrl} onChange={(e) => (setBaseUrl(e.target.value), setPreset("custom"))} />
            </label>
          </div>
          {preset === "custom" && (
            <label className="check small">
              <input type="checkbox" checked={provider === "anthropic"} onChange={(e) => setProvider(e.target.checked ? "anthropic" : "openai")} /> {t("radar.ai.claudeApi")}
            </label>
          )}
          <label className="field">
            <span>API Key</span>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={r.hasKey ? t("ai.keySaved") : "sk-…"} />
          </label>
        </>
      )}
      <div className="field-row">
        <label className="field grow">
          <span>{t("radar.ai.score")}</span>
          <input value={scoreModel} onChange={(e) => setScoreModel(e.target.value)} placeholder={own ? "gemini-2.5-flash" : t("radar.ai.sameAsAssistant", { model: info.ai.model })} />
        </label>
        <label className="field grow">
          <span>{t("radar.ai.report")}</span>
          <input value={reportModel} onChange={(e) => setReportModel(e.target.value)} placeholder={t("radar.ai.sameAsScore")} />
        </label>
      </div>
      <label className="field">
        <span>{t("radar.ai.embed")}</span>
        <input value={embedModel} onChange={(e) => setEmbedModel(e.target.value)} placeholder={t("radar.ai.embedPh")} />
      </label>
      <p className="muted small">{claude ? t("radar.ai.noEmbedClaude") : t("radar.ai.embedHint")}</p>
      <div className="inline-row">
        <button className="btn primary" disabled={busy} onClick={() => void save()}>
          {busy ? <Loader2 size={14} className="spin" /> : null} {t("common.save")}
        </button>
      </div>
      {msg && <div className={`banner ${msg.error ? "error" : "ok"} pre`}>{msg.text}</div>}
    </section>
  );
}
