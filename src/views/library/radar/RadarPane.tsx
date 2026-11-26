// Library › Paper radar: today's papers by research direction (with the AI's scores, summaries
// and each direction's report), history, the directions themselves, and the radar's settings.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Radar, RefreshCw, Settings2, Target, X } from "lucide-react";
import { api, errorText } from "../../../lib/api";
import { parseCollections } from "../../../lib/collections";
import { localDate } from "../../../lib/pet/engine";
import { addToLibrary } from "../../../lib/research";
import { lite, loadDay, loadMarks, loadOrMigrate, saveMarks, recentDays, type DayFile, type Mark, type Marks, type Profile, type RadarPaper, type Sources } from "../../../lib/radar/model";
import { best, currentProgress, deviceOf, isRunning, MUST, onProgress, onRadarDone, radarAiReady, rescoreToday, runRadar, summarizeDay, type Progress } from "../../../lib/radar/run";
import type { AppInfo, Collection, PaperMeta } from "../../../lib/types";
import { useI18n, type TKey } from "../../../i18n";
import { TodayTab } from "./TodayTab";
import { HistoryTab } from "./HistoryTab";
import { ProfileTab } from "./ProfileTab";
import { SettingsTab } from "./SettingsTab";

export type Tab = "today" | "history" | "profile" | "settings";

/** What the tabs share: data, and actions on a paper. */
export interface RadarCtx {
  info: AppInfo | null;
  profile: Profile;
  sources: Sources;
  marks: Marks;
  papers: PaperMeta[];
  collections: Collection[];
  setProfile: (p: Profile) => void;
  setSources: (s: Sources) => void;
  mark: (p: RadarPaper | Mark["paper"], patch: Partial<Mark>) => Promise<void>;
  add: (p: RadarPaper, dir?: string) => Promise<void>;
  adding: string | null;
  openPaper: (id: string) => void;
  toast: (text: string, error?: boolean) => void;
  run: (force?: boolean) => void;
  rescore: () => void;
  /** Summaries for a day's papers that have none in the summary language (`all`: every paper). */
  summarize: (date?: string, all?: boolean) => void;
  goTab: (t: Tab) => void;
}

const STEP: Record<Progress["step"], TKey> = { fetch: "radar.step.fetch", rank: "radar.step.rank", score: "radar.step.score", sum: "radar.step.sum", report: "radar.step.report" };

export function RadarPane({ papers, onAdded, onOpenPaper, onCount }: { papers: PaperMeta[]; onAdded: (p: PaperMeta) => void; onOpenPaper: (id: string) => void; onCount?: (n: number) => void }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<Tab>("today");
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sources, setSources] = useState<Sources | null>(null);
  const [marks, setMarks] = useState<Marks>({});
  const [collections, setCollections] = useState<Collection[]>([]);
  const [date, setDate] = useState(() => localDate(new Date()));
  const [day, setDay] = useState<DayFile | null>(null);
  const [days, setDays] = useState<string[]>([]);
  const [progress, setProg] = useState<Progress | null>(currentProgress());
  const [busy, setBusy] = useState(isRunning());
  const [adding, setAdding] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const noteTimer = useRef<number | undefined>(undefined);
  const dateRef = useRef(date);
  dateRef.current = date;

  const toast = useCallback((text: string, error = false) => {
    setNote({ text, error });
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), error ? 9000 : 4000);
  }, []);

  const loadAll = useCallback(async () => {
    const [i, m, cols, pd, list] = await Promise.all([api.getAppInfo().catch(() => null), loadMarks(), api.collectionsRead().catch(() => "[]"), loadOrMigrate(t("radar.defaultDir")), recentDays(14)]);
    setInfo(i);
    setMarks(m);
    setCollections(parseCollections(cols || "[]"));
    setProfile(pd.profile);
    setSources(pd.sources);
    setDays(list);
    if (pd.profile.directions.length === 0) setTab((x) => (x === "today" ? "profile" : x));
  }, [t]);

  const loadDate = useCallback(async (d: string) => setDay(await loadDay(d)), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);
  useEffect(() => {
    void loadDate(date);
  }, [date, loadDate]);

  // Updates (here or from the scheduler), and day files arriving from the other computer.
  useEffect(() => {
    const un1 = onProgress((p) => {
      setProg(p);
      setBusy(isRunning());
    });
    const un2 = onRadarDone((d) => {
      setBusy(isRunning());
      void loadMarks().then(setMarks);
      void recentDays(14).then(setDays);
      if (d === dateRef.current) void loadDate(d);
    });
    let un3: (() => void) | undefined;
    let alive = true;
    void api
      .onVaultChanged((paths) => {
        if (paths.some((p) => p === `feeds/days/${dateRef.current}.json`)) void loadDate(dateRef.current);
        if (paths.includes("feeds/marks.json")) void loadMarks().then(setMarks);
        if (paths.includes("feeds/profile.json") || paths.includes("feeds/sources.json")) void loadOrMigrate("").then((r) => (setProfile(r.profile), setSources(r.sources)));
      })
      .then((u) => (alive ? (un3 = u) : u()));
    return () => {
      un1();
      un2();
      alive = false;
      un3?.();
    };
  }, [loadDate]);

  // The library's badge: today's must-reads you haven't looked at.
  useEffect(() => {
    if (!day || day.date !== localDate(new Date())) return;
    onCount?.(day.papers.filter((p) => best(p) >= MUST && !marks[p.key]).length);
  }, [day, marks, onCount]);

  const mark = useCallback(async (p: RadarPaper | Mark["paper"], patch: Partial<Mark>) => {
    if (!p) return;
    // Read, change, write: the other computer may have marked something too.
    const m = await loadMarks();
    const prev = m[p.key] ?? { at: new Date().toISOString() };
    const next: Mark = { ...prev, ...patch, at: new Date().toISOString() };
    if (patch.vote === undefined && "vote" in patch) delete next.vote;
    if (patch.state === undefined && "state" in patch) delete next.state;
    if (next.vote || next.state === "later" || next.state === "added") next.paper = lite(p as RadarPaper);
    if (!next.vote && !next.state) delete m[p.key];
    else m[p.key] = next;
    setMarks({ ...m });
    await saveMarks(m);
  }, []);

  const add = useCallback(
    async (p: RadarPaper, dir?: string) => {
      setAdding(p.key);
      try {
        const tag = dir ? profile?.directions.find((d) => d.id === dir)?.name : undefined;
        let meta = await addToLibrary(p, tag ? [tag] : []);
        if (p.arxiv) {
          meta = await api.paperFetchArxivPdf(meta.id, p.arxiv).catch((e) => {
            toast(t("radar.pdfFailed", { error: errorText(e) }), true);
            return meta;
          });
        }
        onAdded(meta);
        await mark(p, { state: "added", paperId: meta.id, ...(dir ? { dir } : {}) });
        if (!p.arxiv) toast(t("radar.addedNoPdf"));
      } catch (e) {
        toast(errorText(e), true);
      } finally {
        setAdding(null);
      }
    },
    [mark, onAdded, profile, t, toast],
  );

  const run = useCallback(
    (force = true) => {
      if (!info) return;
      setBusy(true);
      void runRadar({ manual: true, force, lang, device: deviceOf(info), aiReady: radarAiReady(info) })
        .then((r) => {
          if (r.skipped === "no_directions") toast(t("radar.needDirs"), true);
          else if (r.errors.length) toast(r.errors.slice(0, 3).join("\n"), true);
          else toast(t("radar.runDone", { n: r.added }));
          setDate(r.date);
          void loadDate(r.date);
        })
        .catch((e) => toast(errorText(e), true))
        .finally(() => setBusy(isRunning()));
    },
    [info, lang, loadDate, t, toast],
  );

  const rescore = useCallback(() => {
    if (!info) return;
    setBusy(true);
    void rescoreToday({ manual: true, lang, device: deviceOf(info), aiReady: radarAiReady(info) })
      .then((r) => (r.errors.length ? toast(r.errors.join("\n"), true) : toast(t("radar.rescored"))))
      .catch((e) => toast(errorText(e), true))
      .finally(() => setBusy(isRunning()));
  }, [info, lang, t, toast]);

  const summarize = useCallback(
    (date?: string, all?: boolean) => {
      if (!info) return;
      setBusy(true);
      void summarizeDay({ manual: true, lang, device: deviceOf(info), aiReady: radarAiReady(info), date, all })
        .then((r) => (r.errors.length ? toast(r.errors.join("\n"), true) : toast(t("radar.summed"))))
        .catch((e) => toast(errorText(e), true))
        .finally(() => setBusy(isRunning()));
    },
    [info, lang, t, toast],
  );

  const ctx: RadarCtx | null = useMemo(
    () =>
      profile && sources
        ? {
            info,
            profile,
            sources,
            marks,
            papers,
            collections,
            setProfile,
            setSources,
            mark,
            add,
            adding,
            openPaper: onOpenPaper,
            toast,
            run,
            rescore,
            summarize,
            goTab: setTab,
          }
        : null,
    [info, profile, sources, marks, papers, collections, mark, add, adding, onOpenPaper, toast, run, rescore, summarize],
  );

  const TABS: { id: Tab; icon: typeof Radar; label: TKey }[] = [
    { id: "today", icon: Radar, label: "radar.tab.today" },
    { id: "history", icon: History, label: "radar.tab.history" },
    { id: "profile", icon: Target, label: "radar.tab.profile" },
    { id: "settings", icon: Settings2, label: "radar.tab.settings" },
  ];

  return (
    <div className="radar">
      <header className="radar-head" data-tauri-drag-region>
        <h2>
          <Radar size={17} /> {t("radar.title")}
        </h2>
        <div className="segmented">
          {TABS.map((x) => (
            <button key={x.id} className={tab === x.id ? "on" : ""} onClick={() => setTab(x.id)}>
              <x.icon size={13} /> {t(x.label)}
            </button>
          ))}
        </div>
        <span className="spacer" />
        {busy && progress && (
          <span className="radar-progress muted small">
            {t(STEP[progress.step])}
            {progress.detail ? ` · ${progress.detail}` : ""}
            {progress.total ? ` ${progress.done ?? 0}/${progress.total}` : ""}
          </span>
        )}
        <button className="btn primary" disabled={busy || !ctx} onClick={() => run(true)} title={t("radar.updateHint")}>
          <RefreshCw size={14} className={busy ? "spin" : ""} /> {busy ? t("radar.updating") : t("radar.update")}
        </button>
      </header>
      {note && (
        <div className={`banner pre ${note.error ? "error" : "info"}`}>
          {note.text}
          <button className="icon-btn" onClick={() => setNote(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      {ctx && tab === "today" && <TodayTab ctx={ctx} day={day} date={date} days={days} onDate={setDate} busy={busy} />}
      {ctx && tab === "history" && <HistoryTab ctx={ctx} />}
      {ctx && tab === "profile" && <ProfileTab ctx={ctx} />}
      {ctx && tab === "settings" && <SettingsTab ctx={ctx} onInfo={setInfo} />}
      <footer className="radar-foot muted small">{t("radar.thanksArxiv")}</footer>
    </div>
  );
}
