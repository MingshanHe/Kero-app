// Paper radar › Directions: what you work on. Each direction has a description (for the AI), a
// weight, arXiv categories, keywords (must / plus / exclude), followed people and seed papers.
// Made by hand, from one paragraph (the AI splits it), and corrected by 👍 / 👎.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileUp, GraduationCap, Link2, Loader2, Plus, Sparkles, Trash2, UserSearch, Wand2 } from "lucide-react";
import { api, errorText } from "../../../lib/api";
import { collectionPath } from "../../../lib/collections";
import { aiPlan } from "../../../lib/radar/ai";
import { CATEGORIES, newDirection, saveProfile, type Direction, type Profile } from "../../../lib/radar/model";
import { linkedAuthor, loadMineFile, mergeMine, openAlexWorks, orcidWorks, parseBibtex, s2Works, saveMine, scholarMine, type Mine } from "../../../lib/radar/mine";
import { localScores } from "../../../lib/radar/rank";
import { radarAiReady, seedsOf } from "../../../lib/radar/run";
import { searchAuthors, type OaAuthor } from "../../../lib/scholar";
import { TagInput } from "../../../components/TagInput";
import { useI18n } from "../../../i18n";
import type { RadarCtx } from "./RadarPane";

export function ProfileTab({ ctx }: { ctx: RadarCtx }) {
  const { t, lang } = useI18n();
  const [about, setAbout] = useState(ctx.profile.about);
  const [planning, setPlanning] = useState(false);
  const [proposal, setProposal] = useState<Direction[] | null>(null);
  const [mine, setMine] = useState<Mine>({ papers: [], from: [], at: "" });
  const saveTimer = useRef<number | undefined>(undefined);
  const aiReady = ctx.info ? radarAiReady(ctx.info) : false;

  useEffect(() => {
    void loadMineFile().then(setMine);
  }, []);

  /** Change the profile; saved a moment later. */
  const update = (p: Profile) => {
    ctx.setProfile(p);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveProfile(p).catch((e) => ctx.toast(errorText(e), true)), 500);
  };
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  const setDir = (id: string, patch: Partial<Direction>) => update({ ...ctx.profile, directions: ctx.profile.directions.map((d) => (d.id === id ? { ...d, ...patch } : d)) });

  const plan = async () => {
    setPlanning(true);
    try {
      const r = await aiPlan(about, lang, mine.papers.map((p) => p.title));
      if (!r.directions.length) ctx.toast(t("radar.p.planEmpty"), true);
      setProposal(r.directions);
    } catch (e) {
      ctx.toast(errorText(e), true);
    } finally {
      setPlanning(false);
    }
  };

  const takePlan = (mode: "replace" | "add") => {
    if (!proposal) return;
    const mineOn = mine.papers.length > 0;
    const next = proposal.map((d) => ({ ...d, seeds: { ...d.seeds, mine: mineOn } }));
    update({ ...ctx.profile, about, directions: mode === "replace" ? next : [...ctx.profile.directions, ...next] });
    setProposal(null);
    ctx.toast(t("radar.p.planSaved"));
  };

  const importMine = async (from: string, get: () => Promise<{ title: string }[]>) => {
    try {
      const more = (await get()) as Mine["papers"];
      if (!more.length) {
        ctx.toast(t("radar.p.mineNone"), true);
        return;
      }
      const next: Mine = { papers: mergeMine(mine.papers, more), from: [...new Set([...mine.from, from])], at: "" };
      await saveMine(next);
      setMine(next);
      ctx.toast(t("radar.p.mineAdded", { n: more.length }));
    } catch (e) {
      ctx.toast(errorText(e), true);
    }
  };

  return (
    <div className="radar-body radar-profile">
      <section className="card">
        <h3>
          <Wand2 size={15} /> {t("radar.p.aboutTitle")}
        </h3>
        <p className="muted small">{t("radar.p.aboutHint")}</p>
        <textarea rows={4} value={about} onChange={(e) => setAbout(e.target.value)} placeholder={t("radar.p.aboutPh")} />
        <div className="row">
          <button className="btn primary" disabled={!about.trim() || planning || !aiReady} onClick={() => void plan()}>
            {planning ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {t("radar.p.plan")}
          </button>
          {!aiReady && <span className="muted small">{t("radar.p.needAi")}</span>}
        </div>
        {proposal && proposal.length > 0 && (
          <div className="radar-proposal">
            {proposal.map((d) => (
              <div key={d.id} className="radar-prop">
                <strong>{d.name}</strong>
                <p className="small">{d.desc}</p>
                <p className="muted tiny">
                  {d.cats.join(", ")} · {[...d.must, ...d.plus].slice(0, 10).join(", ")}
                </p>
              </div>
            ))}
            <div className="row">
              <button className="btn primary" onClick={() => takePlan("replace")}>
                {t("radar.p.replace")}
              </button>
              <button className="btn" onClick={() => takePlan("add")}>
                {t("radar.p.append")}
              </button>
              <button className="btn ghost" onClick={() => setProposal(null)}>
                {t("common.cancel")}
              </button>
            </div>
          </div>
        )}
      </section>

      {ctx.profile.directions.map((d) => (
        <DirectionCard key={d.id} d={d} ctx={ctx} mineCount={mine.papers.length} onChange={(patch) => setDir(d.id, patch)} onDelete={() => update({ ...ctx.profile, directions: ctx.profile.directions.filter((x) => x.id !== d.id) })} />
      ))}
      <button className="btn" onClick={() => update({ ...ctx.profile, directions: [...ctx.profile.directions, newDirection(t("radar.p.newName"))] })}>
        <Plus size={14} /> {t("radar.p.addDir")}
      </button>

      <section className="card">
        <h3>
          <GraduationCap size={15} /> {t("radar.p.mineTitle", { n: mine.papers.length })}
        </h3>
        <p className="muted small">{t("radar.p.mineHint")}</p>
        <MineImport onImport={importMine} />
        {mine.papers.length > 0 && (
          <details className="radar-mine">
            <summary className="small">{t("radar.p.mineList")}</summary>
            <ul className="small">
              {mine.papers.slice(0, 60).map((p) => (
                <li key={p.title}>
                  {p.title} {p.year ? <span className="muted">({p.year})</span> : null}
                </li>
              ))}
            </ul>
            <button
              className="btn small ghost"
              onClick={async () => {
                const next: Mine = { papers: [], from: [], at: "" };
                await saveMine(next);
                setMine(next);
              }}
            >
              <Trash2 size={13} /> {t("radar.p.mineClear")}
            </button>
          </details>
        )}
      </section>
    </div>
  );
}

function MineImport({ onImport }: { onImport: (from: string, get: () => Promise<{ title: string }[]>) => Promise<void> }) {
  const { t } = useI18n();
  const [id, setId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const run = async (from: string, get: () => Promise<{ title: string }[]>) => {
    setBusy(from);
    await onImport(from, get);
    setBusy(null);
  };
  return (
    <div className="radar-mine-import">
      <button className="btn small" disabled={!!busy} onClick={() => void run("scholar", scholarMine)} title={t("radar.p.fromScholarHint")}>
        <GraduationCap size={13} /> {t("radar.p.fromScholar")}
      </button>
      <button
        className="btn small"
        disabled={!!busy}
        onClick={() =>
          void run("openalex", async () => {
            const a = await linkedAuthor();
            if (!a) throw new Error(t("radar.p.noLinked"));
            return openAlexWorks(a);
          })
        }
      >
        <Link2 size={13} /> {t("radar.p.fromHomepage")}
      </button>
      <button className="btn small" disabled={!!busy} onClick={() => file.current?.click()}>
        <FileUp size={13} /> BibTeX
      </button>
      <input
        ref={file}
        type="file"
        accept=".bib,.bibtex,.txt"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run("bibtex", async () => parseBibtex(await f.text()));
        }}
      />
      <input className="grow" value={id} onChange={(e) => setId(e.target.value)} placeholder={t("radar.p.idPh")} />
      <button
        className="btn small"
        disabled={!!busy || !id.trim()}
        onClick={() => {
          const v = id.trim();
          if (/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i.test(v)) void run("orcid", () => orcidWorks(v));
          else if (/^A\d+$/i.test(v)) void run("openalex", () => openAlexWorks(v.toUpperCase()));
          else void run("s2", () => s2Works(v));
        }}
      >
        {busy && busy !== "scholar" && busy !== "bibtex" ? <Loader2 size={13} className="spin" /> : null} {t("radar.p.fromId")}
      </button>
    </div>
  );
}

const WEIGHTS = [0.5, 1, 1.5, 2];

function DirectionCard({ d, ctx, mineCount, onChange, onDelete }: { d: Direction; ctx: RadarCtx; mineCount: number; onChange: (p: Partial<Direction>) => void; onDelete: () => void }) {
  const { t } = useI18n();
  const [openSeeds, setOpenSeeds] = useState(false);
  const [finding, setFinding] = useState<string | null>(null);
  const [found, setFound] = useState<OaAuthor[]>([]);
  const [learned, setLearned] = useState<{ up: string[]; down: string[] } | null>(null);
  const tags = useMemo(() => [...new Set(ctx.papers.flatMap((p) => p.tags))].sort(), [ctx.papers]);
  const seedCount = useMemo(() => seedsOf(d, ctx.papers, ctx.collections, []).length, [d, ctx.papers, ctx.collections]);
  const suggest = CATEGORIES.filter((c) => !d.cats.includes(c)).slice(0, 10);

  const find = async (name: string) => {
    setFinding(name);
    try {
      setFound(await searchAuthors(name));
    } catch (e) {
      ctx.toast(errorText(e), true);
    } finally {
      setFinding(null);
    }
  };

  const showLearned = async () => {
    const r = await localScores([], [{ dir: d, seeds: [] }], ctx.marks);
    setLearned(r.learned[d.id] ?? { up: [], down: [] });
  };

  return (
    <section className={`card radar-dir ${d.off ? "off" : ""}`}>
      <div className="row">
        <input className="radar-dir-name" value={d.name} onChange={(e) => onChange({ name: e.target.value })} placeholder={t("radar.p.namePh")} />
        <select value={d.weight} onChange={(e) => onChange({ weight: Number(e.target.value) })} title={t("radar.p.weightHint")}>
          {WEIGHTS.map((w) => (
            <option key={w} value={w}>
              {t("radar.p.weight", { w })}
            </option>
          ))}
        </select>
        <label className="check small">
          <input type="checkbox" checked={!d.off} onChange={(e) => onChange({ off: !e.target.checked })} /> {t("radar.p.on")}
        </label>
        <button
          className="icon-btn"
          title={t("common.delete")}
          onClick={async () => {
            if (await api.confirm(t("radar.p.deleteAsk", { name: d.name }))) onDelete();
          }}
        >
          <Trash2 size={14} />
        </button>
      </div>
      <label className="field">
        <span>{t("radar.p.desc")}</span>
        <textarea rows={3} value={d.desc} onChange={(e) => onChange({ desc: e.target.value })} placeholder={t("radar.p.descPh")} />
      </label>
      <div className="field">
        <span>{t("radar.p.cats")}</span>
        <TagInput values={d.cats} onChange={(cats) => onChange({ cats })} placeholder="cs.RO" />
        <div className="radar-suggest">
          {suggest.map((c) => (
            <button key={c} className="chip tiny" onClick={() => onChange({ cats: [...d.cats, c] })}>
              + {c}
            </button>
          ))}
        </div>
      </div>
      <div className="radar-kw">
        <div className="field">
          <span>{t("radar.p.plus")}</span>
          <TagInput values={d.plus} onChange={(plus) => onChange({ plus })} placeholder={t("radar.p.plusPh")} />
        </div>
        <div className="field">
          <span title={t("radar.p.mustHint")}>{t("radar.p.must")}</span>
          <TagInput values={d.must} onChange={(must) => onChange({ must })} placeholder={t("radar.p.mustPh")} />
        </div>
        <div className="field">
          <span>{t("radar.p.exclude")}</span>
          <TagInput values={d.exclude} onChange={(exclude) => onChange({ exclude })} placeholder={t("radar.p.excludePh")} />
        </div>
      </div>
      <div className="field">
        <span>{t("radar.p.authors")}</span>
        <TagInput values={d.authors.map((a) => (a.openalex ? `${a.name} ✓` : a.name))} onChange={(names) => onChange({ authors: names.map((n) => n.replace(/ ✓$/, "")).map((name) => d.authors.find((a) => a.name === name) ?? { name }) })} placeholder={t("radar.p.authorsPh")} />
        <div className="radar-suggest">
          {d.authors
            .filter((a) => !a.openalex)
            .map((a) => (
              <button key={a.name} className="chip tiny" disabled={!!finding} onClick={() => void find(a.name)} title={t("radar.p.linkHint")}>
                <UserSearch size={11} /> {a.name}
              </button>
            ))}
        </div>
        {found.length > 0 && (
          <div className="radar-found">
            {found.map((a) => (
              <button
                key={a.id}
                className="radar-found-row"
                onClick={() => {
                  const name = d.authors.some((x) => x.name === finding) ? finding! : a.name;
                  onChange({ authors: [...d.authors.filter((x) => x.name !== name && x.openalex !== a.id), { name: a.name, openalex: a.id }] });
                  setFound([]);
                }}
              >
                <strong>{a.name}</strong> <span className="muted small">{a.institution} · {t("radar.p.works", { n: a.works })}</span>
              </button>
            ))}
            <button className="link small" onClick={() => setFound([])}>
              {t("common.cancel")}
            </button>
          </div>
        )}
      </div>
      <button className="link small" onClick={() => setOpenSeeds((s) => !s)}>
        {openSeeds ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {t("radar.p.seeds", { n: seedCount + (d.seeds.mine ? mineCount : 0) })}
      </button>
      {openSeeds && (
        <div className="radar-seeds">
          <p className="muted small">{t("radar.p.seedsHint")}</p>
          <div className="radar-seed-cols">
            {ctx.collections.map((c) => (
              <label key={c.id} className="check small">
                <input
                  type="checkbox"
                  checked={d.seeds.collections.includes(c.id)}
                  onChange={(e) => onChange({ seeds: { ...d.seeds, collections: e.target.checked ? [...d.seeds.collections, c.id] : d.seeds.collections.filter((x) => x !== c.id) } })}
                />
                {collectionPath(ctx.collections, c.id)}
              </label>
            ))}
            {!ctx.collections.length && <span className="muted small">{t("radar.p.noCollections")}</span>}
          </div>
          <div className="field">
            <span>{t("radar.p.seedTags")}</span>
            <TagInput values={d.seeds.tags} onChange={(v) => onChange({ seeds: { ...d.seeds, tags: v } })} placeholder={tags.slice(0, 3).join(", ")} />
          </div>
          <label className="check small">
            <input type="checkbox" checked={d.seeds.mine} onChange={(e) => onChange({ seeds: { ...d.seeds, mine: e.target.checked } })} /> {t("radar.p.seedMine", { n: mineCount })}
          </label>
          <button className="link small" onClick={() => void showLearned()}>
            {t("radar.p.learned")}
          </button>
          {learned && (
            <p className="small">
              {learned.up.length || learned.down.length ? (
                <>
                  <span className="radar-up">+ {learned.up.join(", ") || "—"}</span>
                  <br />
                  <span className="radar-down">− {learned.down.join(", ") || "—"}</span>
                </>
              ) : (
                <span className="muted">{t("radar.p.learnedNone")}</span>
              )}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
