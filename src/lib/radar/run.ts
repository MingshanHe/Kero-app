// One radar update: fetch → first pass on this computer → AI scoring → a short summary for every
// other paper → daily reports.
// Runs by itself while Kero is open (after arXiv's daily announcement, other sources every 6 h)
// and from the "Update now" button; days Kero wasn't open are caught up. With two computers, the
// first to claim the run does it and the other waits for the synced result.
import { api, errorText } from "../api";
import { descendantIds, parseCollections } from "../collections";
import { localDate } from "../pet/engine";
import { libraryKeys, normTitle } from "../research";
import type { AppInfo, Collection, PaperMeta } from "../types";
import { aiReport, aiScore, aiSummarize, noUsage, type Usage } from "./ai";
import {
  arxivRange, arxivToday, arxivAuthor, authorWorks, citing, feedWorks, s2Recommend, s2Ref, topicWorks, venueWorks, type Raw,
} from "./fetch";
import {
  CLAIM, KEEP_DAYS, REQUEST, emptyDay, loadDay, loadMarks, loadRadarState, loadSeen, loadSources, saveDay, saveRadarState, saveSeen, saveSources, loadOrMigrate,
  type DayFile, type Direction, type Marks, type Profile, type RadarPaper, type RunLog, type Sources,
} from "./model";
import { loadMine, type MinePaper } from "./mine";
import { localScores, mentionsCode, shortlist, type DirInput, type Seed } from "./rank";

// ---------------------------------------------------------------- progress

export type Step = "fetch" | "rank" | "score" | "sum" | "report";
export interface Progress {
  step: Step;
  /** What is being fetched / how far the scoring is. */
  detail?: string;
  done?: number;
  total?: number;
}

let progress: Progress | null = null;
const progressCbs = new Set<(p: Progress | null) => void>();
const doneCbs = new Set<(date: string) => void>();
const setProgress = (p: Progress | null) => {
  progress = p;
  progressCbs.forEach((cb) => cb(p));
};
export const currentProgress = () => progress;
export function onProgress(cb: (p: Progress | null) => void): () => void {
  progressCbs.add(cb);
  return () => void progressCbs.delete(cb);
}
/** Called after every finished update (and when a synced day file was noticed). */
export function onRadarDone(cb: (date: string) => void): () => void {
  doneCbs.add(cb);
  return () => void doneCbs.delete(cb);
}
export const radarChanged = (date = localDate(new Date())) => doneCbs.forEach((cb) => cb(date));

// ---------------------------------------------------------------- when

/** arXiv announces new papers Sunday–Thursday at 20:00 New York time. The latest one before `now`. */
export function lastAnnouncement(now = new Date()): Date {
  const tz = "America/New_York";
  const parts = (d: Date) => {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", timeZoneName: "shortOffset" });
    const o = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
    const off = /GMT([+-]\d+)(?::(\d+))?/.exec(o.timeZoneName ?? "") ?? ["", "-5", "0"];
    return { y: Number(o.year), m: Number(o.month), d: Number(o.day), wd: o.weekday as string, off: Number(off[1]) + (Number(off[2] ?? 0) / 60) * Math.sign(Number(off[1]) || -1) };
  };
  for (let k = 0; k < 8; k++) {
    const p = parts(new Date(now.getTime() - k * 86400e3));
    if (!["Sun", "Mon", "Tue", "Wed", "Thu"].includes(p.wd)) continue;
    const at = new Date(Date.UTC(p.y, p.m - 1, p.d, 20, 0) - p.off * 3600e3);
    if (at.getTime() <= now.getTime()) return at;
  }
  return new Date(now.getTime() - 7 * 86400e3);
}

const OTHER_EVERY_MS = 6 * 3600e3;
/** Wait this long after the announcement before reading the listing. */
const AFTER_ANNOUNCE_MS = 15 * 60e3;

/** What an automatic run would fetch now. */
export function dueParts(state: { arxiv?: string; other?: string }, now = new Date()): { arxiv: boolean; other: boolean } {
  const ann = lastAnnouncement(now).getTime() + AFTER_ANNOUNCE_MS;
  const arxiv = now.getTime() >= ann && (!state.arxiv || new Date(state.arxiv).getTime() < ann);
  const other = !state.other || now.getTime() - new Date(state.other).getTime() > OTHER_EVERY_MS;
  return { arxiv, other };
}

// ---------------------------------------------------------------- seeds

/** Seed papers of a direction: library papers in its collections / tags (recent ones weigh more) and your own papers. */
export function seedsOf(dir: Direction, papers: PaperMeta[], cols: Collection[], mine: MinePaper[]): Seed[] {
  const colIds = new Set(dir.seeds.collections.flatMap((c) => descendantIds(cols, c)));
  const tags = new Set(dir.seeds.tags.map((t) => t.toLowerCase()));
  const now = Date.now();
  const out: Seed[] = papers
    .filter((p) => p.title && (p.collections.some((c) => colIds.has(c)) || p.tags.some((t) => tags.has(t.toLowerCase()))))
    .sort((a, b) => (b.addedAt || "").localeCompare(a.addedAt || ""))
    .slice(0, 400)
    .map((p) => {
      const age = Math.max(0, (now - new Date(p.addedAt || 0).getTime()) / 86400e3);
      return { title: p.title, abstract: p.abstract || "", weight: 0.5 + 1 / (1 + age / 180) };
    });
  if (dir.seeds.mine) out.push(...mine.slice(0, 150).map((m) => ({ title: m.title, abstract: m.abstract ?? "", weight: 1.2 })));
  return out;
}

// ---------------------------------------------------------------- the run

export interface RunOptions {
  manual: boolean;
  lang: string;
  device: string;
  /** The radar's AI is set up (key and model). */
  aiReady: boolean;
  /** Fetch everything even if not due (the "Update now" button). */
  force?: boolean;
}

export interface RunResult {
  date: string;
  day: DayFile | null;
  /** Papers new in this run. */
  added: number;
  mustRead: number;
  skipped?: "claimed" | "nothing" | "no_directions" | "busy";
  errors: string[];
}

let running: Promise<RunResult> | null = null;
export const isRunning = () => !!running;

/** One update (only one at a time). */
export function runRadar(o: RunOptions): Promise<RunResult> {
  if (running) return running;
  running = doRun(o).finally(() => {
    running = null;
    setProgress(null);
  });
  return running;
}

/** A paper's best final score over the directions. */
export const best = (p: RadarPaper) => Math.max(0, ...Object.values(p.d).map((s) => s.f));
/** Must-read in a direction: AI 8+ (×weight), or a followed person's with AI 5+. Without AI: the local top. */
export const MUST = 8;
export const WORTH = 6;

/** Relevance × the direction's weight + a followed author's bonus, on the same 0–10 scale. */
function finalScore(s: { l: number; ai?: number }, weight: number, followed: boolean): number {
  const base = s.ai ?? Math.round(s.l * 100) / 10;
  return Math.min(10, Math.round((base * weight + (followed && (s.ai === undefined || s.ai >= 5) ? 1.5 : 0)) * 10) / 10);
}

const sinceDate = (iso: string | undefined, backDays: number, firstDays: number) => {
  const t = iso ? new Date(iso).getTime() - backDays * 86400e3 : Date.now() - firstDays * 86400e3;
  return localDate(new Date(t));
};

async function doRun(o: RunOptions): Promise<RunResult> {
  const today = localDate(new Date());
  const errors: string[] = [];
  const { profile, sources } = await loadOrMigrate("");
  const dirs = profile.directions.filter((d) => !d.off && d.name.trim());
  if (!dirs.length) return { date: today, day: await loadDay(today), added: 0, mustRead: 0, skipped: "no_directions", errors };

  // Two computers: the first to claim the run does it.
  const claim = await api.dataRead(CLAIM).then((r) => (r.trim() ? (JSON.parse(r) as { by?: string; at?: string; done?: boolean }) : null)).catch(() => null);
  if (!o.manual && claim && !claim.done && claim.by !== o.device && claim.at && Date.now() - new Date(claim.at).getTime() < 20 * 60e3) {
    return { date: today, day: await loadDay(today), added: 0, mustRead: 0, skipped: "claimed", errors };
  }
  const state = await loadRadarState();
  const due = o.force || o.manual ? { arxiv: true, other: true } : dueParts(state);
  if (!due.arxiv && !due.other) return { date: today, day: await loadDay(today), added: 0, mustRead: 0, skipped: "nothing", errors };
  await api.dataWrite(CLAIM, JSON.stringify({ by: o.device, at: new Date().toISOString() }));

  try {
    return await work(o, today, profile, sources, dirs, state, due, errors);
  } finally {
    await api.dataWrite(CLAIM, JSON.stringify({ by: o.device, at: new Date().toISOString(), done: true })).catch(() => {});
  }
}

async function work(
  o: RunOptions,
  today: string,
  profile: Profile,
  sources: Sources,
  dirs: Direction[],
  state: Awaited<ReturnType<typeof loadRadarState>>,
  due: { arxiv: boolean; other: boolean },
  errors: string[],
): Promise<RunResult> {
  const started = new Date().toISOString();
  const [library, colsRaw, marks, seen, mine, dayPrev] = await Promise.all([
    api.libraryList().catch(() => [] as PaperMeta[]),
    api.collectionsRead().catch(() => "[]"),
    loadMarks(),
    loadSeen(),
    loadMine(),
    loadDay(today),
  ]);
  const cols = parseCollections(colsRaw || "[]");
  const day = dayPrev ?? emptyDay(today);
  const counts: Record<string, number> = {};
  const fetched: Raw[] = [];
  const take = (name: string, list: Raw[]) => {
    counts[name] = (counts[name] ?? 0) + list.length;
    fetched.push(...list);
  };
  const attempt = async (name: string, f: () => Promise<Raw[]>) => {
    setProgress({ step: "fetch", detail: name });
    try {
      take(name, await f());
      return true;
    } catch (e) {
      errors.push(`${name}: ${explain(errorText(e))}`);
      return false;
    }
  };

  // ---- fetch
  const cats = [...new Set(dirs.flatMap((d) => d.cats))];
  let arxivOk = false;
  if (due.arxiv && sources.arxiv && cats.length) {
    arxivOk = await attempt("arXiv", () => arxivToday(cats, sources.cross));
    // Days missed since the last listing read (by submission date; duplicates are dropped below).
    // Only when a listing was missed (not just over a weekend: arXiv announces Sunday–Thursday).
    const latest = lastAnnouncement();
    const before = lastAnnouncement(new Date(latest.getTime() - 60e3));
    if (state.arxiv && new Date(state.arxiv).getTime() < before.getTime() + AFTER_ANNOUNCE_MS) {
      const from = [localDate(new Date(new Date(state.arxiv).getTime() - 86400e3)), localDate(new Date(Date.now() - sources.catchupDays * 86400e3))].sort()[1];
      await attempt("arXiv (补抓)", () => arxivRange(cats, from, today));
    }
  }
  let otherOk = false;
  if (due.other) {
    const since = sinceDate(state.other, 3, 21);
    const results: boolean[] = [];
    if (sources.venues.length) {
      results.push(
        await attempt("期刊 / 会议", async () => {
          const r = await venueWorks(sources.venues, since);
          if (JSON.stringify(r.venues) !== JSON.stringify(sources.venues)) await saveSources({ ...sources, venues: r.venues });
          return r.papers;
        }),
      );
    }
    if (sources.topics) for (const d of dirs) if (d.must.length || d.plus.length) results.push(await attempt(`OpenAlex · ${d.name}`, () => topicWorks(d, since)));
    const people = dirs.flatMap((d) => d.authors);
    const withId = [...new Map(people.filter((a) => a.openalex).map((a) => [a.openalex!, { name: a.name, openalex: a.openalex! }])).values()];
    if (withId.length) results.push(await attempt("关注的作者", () => authorWorks(withId, since)));
    const noId = [...new Set(people.filter((a) => !a.openalex).map((a) => a.name))].slice(0, 10);
    for (const name of noId) results.push(await attempt(`arXiv · ${name}`, () => arxivAuthor(name, 8)));
    if (sources.rss.length) {
      setProgress({ step: "fetch", detail: "RSS" });
      const r = await feedWorks(sources.rss);
      take("RSS", r.papers);
      errors.push(...r.errors);
      results.push(r.papers.length > 0 || !r.errors.length);
    }
    if (sources.s2rec) {
      const pos = recommendSeeds(dirs, library, cols, mine, marks);
      const neg = Object.values(marks).filter((m) => m.vote === "down" && m.paper).map((m) => s2Ref(m.paper!)).filter((x): x is string => !!x).slice(-50);
      if (pos.length) results.push(await attempt("Semantic Scholar 推荐", () => s2Recommend(pos, neg, 100)));
    }
    for (const id of sources.cites.slice(0, 10)) {
      const p = library.find((x) => x.id === id);
      const ref = p ? s2Ref({ arxiv: libraryKeys(p).find((k) => k.startsWith("arxiv:"))?.slice(6), doi: p.doi }) : null;
      if (p && ref) results.push(await attempt(`引用 · ${p.title.slice(0, 30)}`, () => citing(ref, p.title)));
    }
    if (sources.scholarMail) {
      const { scholarAlerts } = await import("./scholar");
      results.push(await attempt("Google Scholar 快讯", () => scholarAlerts(state.other)));
    }
    otherOk = results.length === 0 || results.some(Boolean);
  }

  // ---- remove duplicates, papers you have and papers seen before
  const libKeys = new Set(library.flatMap(libraryKeys));
  const libTitles = new Set(library.map((p) => normTitle(p.title)).filter((t) => t.length > 12));
  const seenKeys = new Set(Object.values(seen).flat());
  const inDay = new Map(day.papers.map((p) => [p.key, p]));
  const byKey = new Map<string, Raw>();
  const byTitle = new Map<string, Raw>();
  for (const r of fetched) {
    if (!r.title) continue;
    const t = normTitle(r.title);
    const alt = [r.key, r.arxiv ? `arxiv:${r.arxiv}` : "", r.doi ? `doi:${r.doi}` : ""].filter(Boolean);
    if (alt.some((k) => libKeys.has(k)) || (t.length > 12 && libTitles.has(t))) continue;
    const dup = alt.map((k) => byKey.get(k)).find(Boolean) ?? (t.length > 12 ? byTitle.get(t) : undefined);
    if (dup) {
      // The same paper from two sources (an arXiv preprint and its journal version): keep one, both sources.
      dup.src = [...new Set([...dup.src, ...r.src])];
      if (!dup.abstract && r.abstract) (dup.abstract = r.abstract), delete dup.noAbstract;
      if (!dup.doi && r.doi) dup.doi = r.doi;
      if (!dup.arxiv && r.arxiv) dup.arxiv = r.arxiv;
      if (!dup.comment && r.comment) dup.comment = r.comment;
      continue;
    }
    const known = alt.map((k) => inDay.get(k)).find(Boolean);
    if (known) {
      known.src = [...new Set([...known.src, ...r.src])];
      continue;
    }
    if (alt.some((k) => seenKeys.has(k) || marks[k])) continue;
    alt.forEach((k) => byKey.set(k, r));
    if (t.length > 12) byTitle.set(t, r);
  }
  const fresh = [...new Set(byKey.values())];

  // ---- first pass
  setProgress({ step: "rank", detail: String(fresh.length) });
  const inputs: DirInput[] = dirs.map((d) => ({ dir: d, seeds: seedsOf(d, library, cols, mine) }));
  let ranked = { scores: fresh.map(() => ({})), followed: fresh.map(() => [] as string[]) } as Awaited<ReturnType<typeof localScores>>;
  if (fresh.length) {
    const info = await api.getAppInfo().catch(() => null);
    // Vectors in parts (a big day plus the seeds can be thousands of texts); cached ones are free.
    const embed = info?.radar.embedModel
      ? async (texts: string[]) => {
          const out: number[][] = [];
          for (let i = 0; i < texts.length; i += 500) out.push(...(await api.radarEmbed(texts.slice(i, i + 500))));
          return out;
        }
      : undefined;
    try {
      ranked = await localScores(fresh, inputs, marks, { embed });
    } catch (e) {
      if (!embed) throw e;
      errors.push(`向量：${errorText(e)}（这次用本机词向量）`);
      ranked = await localScores(fresh, inputs, marks);
    }
  }
  const keep = shortlist(ranked.scores, ranked.followed, dirs.map((d) => d.id), sources.perDir);
  const now = new Date().toISOString();
  const candidates: RadarPaper[] = keep.map((i) => {
    const r = fresh[i];
    const { cats: _c, ...rest } = r;
    void _c;
    return {
      ...rest,
      abstract: r.abstract.slice(0, 2500),
      d: ranked.scores[i],
      ...(ranked.followed[i].length ? { followed: ranked.followed[i] } : {}),
      ...(mentionsCode(r) ? { tags: ["code"] } : {}),
      found: now,
    };
  });

  // ---- AI
  const usage: Usage = noUsage();
  const aiUsedToday = day.runs.reduce((n, r) => n + (r.ai?.papers ?? 0), 0);
  if (sources.ai && o.aiReady && candidates.length) {
    const room = Math.max(0, sources.aiDaily - aiUsedToday);
    const order = [...candidates].sort((a, b) => Math.max(...Object.values(b.d).map((s) => s.l)) - Math.max(...Object.values(a.d).map((s) => s.l)));
    const ask = order.slice(0, room);
    if (ask.length) {
      setProgress({ step: "score", done: 0, total: ask.length });
      const r = await aiScore(ask, dirs, sources.sumLang, (done, total) => setProgress({ step: "score", done, total }), 12, sources.sumLen);
      Object.assign(usage, r.usage);
      if (r.errors.length) errors.push(`AI：${explain(r.errors[0])}${r.errors.length > 1 ? `（${r.errors.length} 次）` : ""}`);
      for (const p of ask) {
        const s = r.results.get(p.key);
        if (!s) continue;
        for (const d of dirs) if (s.rel[d.id] !== undefined && p.d[d.id]) p.d[d.id].ai = s.rel[d.id];
        p.sum = s.sum;
        p.why = s.why;
        p.sl = sources.sumLang;
        p.tags = [...new Set([...(p.tags ?? []), ...s.tags])];
      }
    }
    // Every other paper (beyond the day's AI scoring, or a batch that failed): a summary only.
    if (sources.sumAll) await summarize(candidates.filter((p) => !p.sum), sources, usage, errors);
  }
  for (const p of candidates) for (const d of dirs) if (p.d[d.id]) p.d[d.id].f = finalScore(p.d[d.id], d.weight, !!p.followed?.length);

  day.papers = [...day.papers, ...candidates].sort((a, b) => best(b) - best(a));
  day.fetched += fresh.length;

  // ---- reports
  if (sources.reports && o.aiReady && sources.ai && (candidates.length || !Object.keys(day.reports).length)) {
    // Rewritten only when this run brought something worth a look (the 6-hourly runs add few).
    const todo = dirs.filter((d) => day.papers.some((p) => (p.d[d.id]?.f ?? 0) >= 5) && (candidates.some((p) => (p.d[d.id]?.f ?? 0) >= WORTH) || !day.reports[d.id]));
    for (let i = 0; i < todo.length; i++) {
      const d = todo[i];
      setProgress({ step: "report", detail: d.name, done: i, total: todo.length });
      const top = day.papers.filter((p) => (p.d[d.id]?.f ?? 0) >= 4).sort((a, b) => (b.d[d.id]?.f ?? 0) - (a.d[d.id]?.f ?? 0)).slice(0, 20);
      try {
        const r = await aiReport(d, top, sources.sumLang);
        day.reports[d.id] = { md: r.md, at: new Date().toISOString(), model: r.model, papers: top.map((p) => p.key) };
        usage.requests += 1;
        usage.input += r.usage.input;
        usage.output += r.usage.output;
      } catch (e) {
        errors.push(`日报 · ${d.name}：${explain(errorText(e))}`);
        break;
      }
    }
    // Mondays: the week's report too.
    if (new Date().getDay() === 1 && !day.weekly) {
      const weekly = await weeklyReports(dirs, today, sources.sumLang, usage, errors);
      if (weekly) day.weekly = weekly;
    }
  }

  const run: RunLog = { at: started, by: o.device, manual: o.manual, counts, errors: errors.slice(0, 20), ai: usage };
  day.runs.push(run);
  await saveDay(day);
  seen[today] = [...new Set([...(seen[today] ?? []), ...candidates.map((p) => p.key), ...fresh.filter((r) => !r.key.startsWith("arxiv:")).map((r) => r.key)])];
  await saveSeen(seen, today);
  await saveRadarState({
    ...state,
    ...(arxivOk ? { arxiv: new Date().toISOString() } : {}),
    ...(due.other && otherOk ? { other: new Date().toISOString() } : {}),
    last: new Date().toISOString(),
  });
  if (!state.last || localDate(new Date(state.last)) !== today) void api.radarPrune(KEEP_DAYS).catch(() => 0);

  const mustRead = candidates.filter((p) => best(p) >= MUST).length;
  if (sources.notify && !o.manual && mustRead > 0) {
    const top = candidates.filter((p) => best(p) >= MUST).sort((a, b) => best(b) - best(a))[0];
    void api.notify(notifyTitle(o.lang, mustRead), top?.title ?? "");
  }
  radarChanged(today);
  void profile;
  return { date: today, day, added: candidates.length, mustRead, errors };
}

/** Seeds for Semantic Scholar's recommendations: liked papers and each direction's newest seeds with an id. */
function recommendSeeds(dirs: Direction[], library: PaperMeta[], cols: Collection[], mine: MinePaper[], marks: Marks): string[] {
  const ids: string[] = [];
  for (const m of Object.values(marks).sort((a, b) => b.at.localeCompare(a.at))) {
    if ((m.vote === "up" || m.state === "added") && m.paper) {
      const r = s2Ref(m.paper);
      if (r) ids.push(r);
    }
  }
  for (const d of dirs) {
    const colIds = new Set(d.seeds.collections.flatMap((c) => descendantIds(cols, c)));
    const tags = new Set(d.seeds.tags.map((t) => t.toLowerCase()));
    library
      .filter((p) => p.collections.some((c) => colIds.has(c)) || p.tags.some((t) => tags.has(t.toLowerCase())))
      .sort((a, b) => (b.addedAt || "").localeCompare(a.addedAt || ""))
      .slice(0, 30)
      .forEach((p) => {
        const r = s2Ref({ arxiv: libraryKeys(p).find((k) => k.startsWith("arxiv:"))?.slice(6), doi: p.doi });
        if (r) ids.push(r);
      });
    if (d.seeds.mine) mine.slice(0, 20).forEach((m) => {
      const r = s2Ref(m);
      if (r) ids.push(r);
    });
  }
  return [...new Set(ids)].slice(0, 100);
}

async function weeklyReports(dirs: Direction[], today: string, lang: string, usage: Usage, errors: string[]): Promise<DayFile["weekly"] | null> {
  const days: DayFile[] = [];
  for (let k = 1; k <= 7; k++) {
    const d = await loadDay(localDate(new Date(new Date(today + "T12:00").getTime() - k * 86400e3)));
    if (d) days.push(d);
  }
  const papers = days.flatMap((d) => d.papers);
  if (!papers.length) return null;
  const out: NonNullable<DayFile["weekly"]> = {};
  for (const d of dirs) {
    const top = papers.filter((p) => (p.d[d.id]?.f ?? 0) >= 6).sort((a, b) => (b.d[d.id]?.f ?? 0) - (a.d[d.id]?.f ?? 0)).slice(0, 25);
    if (top.length < 3) continue;
    setProgress({ step: "report", detail: `${d.name}（周报）` });
    try {
      const r = await aiReport(d, top, lang, true);
      out[d.id] = { md: r.md, at: new Date().toISOString(), model: r.model, papers: top.map((p) => p.key) };
      usage.requests += 1;
      usage.input += r.usage.input;
      usage.output += r.usage.output;
    } catch (e) {
      errors.push(`周报 · ${d.name}：${explain(errorText(e))}`);
      break;
    }
  }
  return Object.keys(out).length ? out : null;
}

function notifyTitle(lang: string, n: number): string {
  if (lang === "en") return `Paper radar: ${n} must-read paper${n > 1 ? "s" : ""} today`;
  if (lang === "ja") return `論文レーダー：今日の必読 ${n} 本`;
  if (lang === "ko") return `논문 레이더: 오늘의 필독 ${n}편`;
  return `论文雷达：今天有 ${n} 篇必读`;
}

/** Service messages people can act on. */
export function explain(m: string): string {
  if (m.includes("rate_limited")) return "请求太频繁，服务暂时限流，稍后会自动再试";
  if (m.includes("too_large")) return "返回的内容太大";
  if (m.includes("not_found")) return "地址不存在";
  if (m.includes("no_json")) return "AI 的回答格式不对";
  return m;
}

// ---------------------------------------------------------------- again, with the new directions

/**
 * Score today's papers again (first pass and AI) and rewrite the reports — after directions were
 * changed. Nothing is fetched.
 */
export function rescoreToday(o: RunOptions): Promise<RunResult> {
  if (running) return running;
  running = (async (): Promise<RunResult> => {
    const today = localDate(new Date());
    const errors: string[] = [];
    const { profile, sources } = await loadOrMigrate("");
    const dirs = profile.directions.filter((d) => !d.off && d.name.trim());
    const day = await loadDay(today);
    if (!day || !dirs.length) return { date: today, day, added: 0, mustRead: 0, skipped: dirs.length ? "nothing" : "no_directions", errors };
    const [library, colsRaw, marks, mine] = await Promise.all([api.libraryList().catch(() => [] as PaperMeta[]), api.collectionsRead().catch(() => "[]"), loadMarks(), loadMine()]);
    const cols = parseCollections(colsRaw || "[]");
    setProgress({ step: "rank", detail: String(day.papers.length) });
    const ranked = await localScores(day.papers, dirs.map((d) => ({ dir: d, seeds: seedsOf(d, library, cols, mine) })), marks);
    day.papers.forEach((p, i) => {
      p.d = ranked.scores[i];
      if (ranked.followed[i].length) p.followed = ranked.followed[i];
      else delete p.followed;
    });
    const usage = noUsage();
    if (sources.ai && o.aiReady) {
      const ask = [...day.papers].sort((a, b) => Math.max(...Object.values(b.d).map((s) => s.l)) - Math.max(...Object.values(a.d).map((s) => s.l))).slice(0, sources.aiDaily);
      setProgress({ step: "score", done: 0, total: ask.length });
      const r = await aiScore(ask, dirs, sources.sumLang, (done, total) => setProgress({ step: "score", done, total }), 12, sources.sumLen);
      Object.assign(usage, r.usage);
      if (r.errors.length) errors.push(`AI：${explain(r.errors[0])}`);
      for (const p of ask) {
        const s = r.results.get(p.key);
        if (!s) continue;
        for (const d of dirs) if (s.rel[d.id] !== undefined && p.d[d.id]) p.d[d.id].ai = s.rel[d.id];
        p.sum = s.sum;
        p.why = s.why;
        p.sl = sources.sumLang;
        p.tags = [...new Set([...(p.tags ?? []).filter((t) => t === "code"), ...s.tags])];
      }
      if (sources.sumAll) await summarize(day.papers.filter((p) => !p.sum || p.sl !== sources.sumLang), sources, usage, errors);
    }
    for (const p of day.papers) for (const d of dirs) if (p.d[d.id]) p.d[d.id].f = finalScore(p.d[d.id], d.weight, !!p.followed?.length);
    day.papers.sort((a, b) => best(b) - best(a));
    day.reports = {};
    if (sources.reports && sources.ai && o.aiReady) {
      for (let i = 0; i < dirs.length; i++) {
        const d = dirs[i];
        const top = day.papers.filter((p) => (p.d[d.id]?.f ?? 0) >= 4).sort((a, b) => (b.d[d.id]?.f ?? 0) - (a.d[d.id]?.f ?? 0)).slice(0, 20);
        if (!top.some((p) => (p.d[d.id]?.f ?? 0) >= 5)) continue;
        setProgress({ step: "report", detail: d.name, done: i, total: dirs.length });
        try {
          const r = await aiReport(d, top, sources.sumLang);
          day.reports[d.id] = { md: r.md, at: new Date().toISOString(), model: r.model, papers: top.map((p) => p.key) };
          usage.requests += 1;
          usage.input += r.usage.input;
          usage.output += r.usage.output;
        } catch (e) {
          errors.push(`日报 · ${d.name}：${explain(errorText(e))}`);
          break;
        }
      }
    }
    day.runs.push({ at: new Date().toISOString(), by: o.device, manual: true, counts: { rescore: day.papers.length }, errors, ai: usage });
    await saveDay(day);
    radarChanged(today);
    return { date: today, day, added: 0, mustRead: day.papers.filter((p) => best(p) >= MUST).length, errors };
  })().finally(() => {
    running = null;
    setProgress(null);
  });
  return running;
}

/** Summaries for `papers` (in place), in the radar's summary language and length. */
async function summarize(papers: RadarPaper[], sources: Sources, usage: Usage, errors: string[]): Promise<number> {
  if (!papers.length) return 0;
  setProgress({ step: "sum", done: 0, total: papers.length });
  const r = await aiSummarize(papers, sources.sumLang, sources.sumLen, (done, total) => setProgress({ step: "sum", done, total }));
  usage.requests += r.usage.requests;
  usage.input += r.usage.input;
  usage.output += r.usage.output;
  if (r.errors.length) errors.push(`AI 总结：${explain(r.errors[0])}${r.errors.length > 1 ? `（${r.errors.length} 次）` : ""}`);
  for (const p of papers) {
    const x = r.results.get(p.key);
    if (!x) continue;
    p.sum = x.sum;
    if (x.why) p.why = x.why;
    else if (p.sl !== sources.sumLang) delete p.why;
    p.sl = sources.sumLang;
  }
  return r.results.size;
}

/** Papers of a day without a summary in the summary language (what "Summarize" would do). */
export const needSummary = (day: DayFile | null, lang: string) => (day ? day.papers.filter((p) => !p.sum || (p.sl ?? "") !== lang).length : 0);

/**
 * Summaries for a day's papers that have none in the summary language (`all`: every paper again,
 * e.g. after changing the length). Nothing is fetched or scored.
 */
export function summarizeDay(o: RunOptions & { date?: string; all?: boolean }): Promise<RunResult> {
  if (running) return running;
  running = (async (): Promise<RunResult> => {
    const date = o.date ?? localDate(new Date());
    const errors: string[] = [];
    const [day, sources] = await Promise.all([loadDay(date), loadSources()]);
    if (!day || !o.aiReady) return { date, day, added: 0, mustRead: 0, skipped: "nothing", errors };
    const todo = day.papers.filter((p) => o.all || !p.sum || (p.sl ?? "") !== sources.sumLang);
    const usage = noUsage();
    const n = await summarize(todo, sources, usage, errors);
    if (n) {
      day.runs.push({ at: new Date().toISOString(), by: o.device, manual: true, counts: { summary: n }, errors, ai: usage });
      await saveDay(day);
      radarChanged(date);
    }
    return { date, day, added: 0, mustRead: 0, errors };
  })().finally(() => {
    running = null;
    setProgress(null);
  });
  return running;
}

/** Today's must-reads you haven't looked at (the library's badge). */
export async function mustReadLeft(): Promise<number> {
  const [day, marks] = await Promise.all([loadDay(localDate(new Date())), loadMarks()]);
  return day ? day.papers.filter((p) => best(p) >= MUST && !marks[p.key]).length : 0;
}

/** The radar can use AI: a key and a model for its service. */
export function radarAiReady(info: AppInfo): boolean {
  const r = info.radar;
  if (r.own) return r.hasKey && !!(r.scoreModel || r.reportModel);
  return info.ai.hasKey && !!(r.scoreModel || r.reportModel || info.ai.model);
}

/** This computer's name in the claim (the sync's device name). */
export const deviceOf = (info: AppInfo) => info.github.deviceName || info.license.deviceName || info.platform;

// ---------------------------------------------------------------- scheduler

let timer: number | undefined;

/**
 * Check every 10 minutes (and a minute after start) whether an update is due, and run it.
 * `ctx` is read each time (language, device name, whether AI is set up, whether the radar is on).
 */
export function startScheduler(ctx: () => Promise<{ on: boolean; lang: string; device: string; aiReady: boolean }>): () => void {
  /** An update asked for in feeds/request.json (by the assistant, or an agent with the data folder) since the last run. */
  const requested = async () => {
    const raw = await api.dataRead(REQUEST).catch(() => "");
    const at = (() => {
      try {
        return String((JSON.parse(raw) as { at?: string }).at ?? "");
      } catch {
        return "";
      }
    })();
    if (!at || Number.isNaN(Date.parse(at)) || Date.now() - Date.parse(at) > 24 * 3600e3) return false;
    const st = await loadRadarState();
    return !st.last || Date.parse(at) > Date.parse(st.last);
  };
  const tick = async (byRequest = false) => {
    try {
      const c = await ctx();
      if (!c.on || running) return;
      if (byRequest || (await requested())) {
        if (await requested()) await runRadar({ manual: true, force: true, lang: c.lang, device: c.device, aiReady: c.aiReady });
        return;
      }
      const s = await loadSources();
      if (!s.auto) return;
      const st = await loadRadarState();
      const due = dueParts(st);
      if (!due.arxiv && !due.other) return;
      await runRadar({ manual: false, lang: c.lang, device: c.device, aiReady: c.aiReady });
    } catch {
      /* try again next time */
    }
  };
  const first = window.setTimeout(() => void tick(), 60_000);
  timer = window.setInterval(() => void tick(), 10 * 60_000);
  let unWatch: (() => void) | undefined;
  let alive = true;
  void api
    .onVaultChanged((paths) => {
      if (paths.includes(REQUEST)) void tick(true);
      // A day file from the other computer: show it.
      const day = `feeds/days/${localDate(new Date())}.json`;
      if (paths.includes(day) && !running) radarChanged();
    })
    .then((u) => (alive ? (unWatch = u) : u()));
  return () => {
    alive = false;
    unWatch?.();
    window.clearTimeout(first);
    window.clearInterval(timer);
  };
}
