// The paper radar on the phone. It reads what the computer's radar wrote under feeds/ (the days,
// your marks, the directions) and writes marks the same way. The update itself — fetching,
// ranking, AI — runs on the computer; the phone can only ask for one (feeds/request.json).
import { useCallback, useEffect } from "react";
import { api, errorText } from "../../lib/api";
import { localDate } from "../../lib/pet/engine";
import {
  CLAIM, REQUEST, lite, loadDay, loadMarks, loadProfile, loadRadarState, recentDayFiles, saveMarks,
  type DayFile, type Direction, type Mark, type Marks, type RadarPaper,
} from "../../lib/radar/model";
import { best, MUST, WORTH } from "../../lib/radar/run";
import { useLoad } from "../store";
import { toast } from "../ui";

// ---------------------------------------------------------------- loading

export const RADAR_KEY = "radar.days";
export const TODAY_KEY = "radar.today";
export const DIRS_KEY = "radar.dirs";
const MARKS_KEY = "radar.marks";
/** Days looked back for day files (as the computer's radar page does). */
const DAYS = 14;

/** "running": a computer is updating now; "asked": an update was asked for and none has run since. */
export type UpdateState = "idle" | "asked" | "running";

export interface RadarData {
  /** The days that have a file, newest first. */
  days: DayFile[];
  update: UpdateState;
}

async function readJson<T>(rel: string): Promise<T | null> {
  try {
    const raw = await api.dataRead(rel);
    return raw.trim() ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

const age = (iso?: string) => (iso && !Number.isNaN(Date.parse(iso)) ? Date.now() - Date.parse(iso) : Infinity);

async function updateState(): Promise<UpdateState> {
  const [claim, req, st] = await Promise.all([readJson<{ at?: string; done?: boolean }>(CLAIM), readJson<{ at?: string }>(REQUEST), loadRadarState()]);
  // A claim is held for 20 minutes (see doRun in lib/radar/run.ts).
  if (claim && !claim.done && age(claim.at) < 20 * 60e3) return "running";
  // A request counts for a day, until an update newer than it has finished (see startScheduler).
  if (req?.at && age(req.at) < 24 * 3600e3 && (!st.last || Date.parse(req.at) > Date.parse(st.last))) return "asked";
  return "idle";
}

export async function loadRadar(): Promise<RadarData> {
  const [days, update] = await Promise.all([recentDayFiles(DAYS), updateState()]);
  return { days, update };
}

export const todayDate = () => localDate(new Date());
export const loadToday = (): Promise<DayFile | null> => loadDay(todayDate());

export interface Dirs {
  /** The directions in use. */
  dirs: Direction[];
  about: string;
}
export async function loadDirs(): Promise<Dirs> {
  const p = await loadProfile();
  return { dirs: (p?.directions ?? []).filter((d) => !d.off && d.name.trim()), about: p?.about ?? "" };
}
const NO_DIRS: Direction[] = [];
export function useDirs(): Direction[] {
  return useLoad(DIRS_KEY, loadDirs).data?.dirs ?? NO_DIRS;
}

/** Ask a computer for an update: Kero there sees feeds/request.json change and runs one. */
export const requestUpdate = () => api.dataWrite(REQUEST, JSON.stringify({ at: new Date().toISOString(), by: "phone" }));

// ---------------------------------------------------------------- marks

const MARKS_EVT = "kero:m-radar-marks";
const NO_MARKS: Marks = {};
const announce = (m: Marks) => window.dispatchEvent(new CustomEvent<Marks>(MARKS_EVT, { detail: { ...m } }));

// One change at a time: two taps in a row must not read the same file and lose one of the marks.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(f: () => Promise<T>): Promise<T> {
  const run = queue.then(f, f);
  queue = run.catch(() => {});
  return run;
}

/** Change a paper's mark, exactly as the computer does (RadarPane's `mark`). */
export const markPaper = (p: RadarPaper, patch: Partial<Mark>): Promise<void> => inTurn(() => changeMark(p, patch));

async function changeMark(p: RadarPaper, patch: Partial<Mark>): Promise<void> {
  // Read, change, write: a computer may have marked something too.
  const m = await loadMarks();
  const prev = m[p.key] ?? { at: new Date().toISOString() };
  const next: Mark = { ...prev, ...patch, at: new Date().toISOString() };
  if (patch.vote === undefined && "vote" in patch) delete next.vote;
  if (patch.state === undefined && "state" in patch) delete next.state;
  if (next.vote || next.state === "later" || next.state === "added") next.paper = lite(p);
  if (!next.vote && !next.state) delete m[p.key];
  else m[p.key] = next;
  announce(m);
  await saveMarks(m);
}

/** "Read" for every paper of the list that has no mark yet. */
export const markAllRead = (list: RadarPaper[]): Promise<void> =>
  inTurn(async () => {
    const m = await loadMarks();
    const at = new Date().toISOString();
    for (const p of list) if (!m[p.key]) m[p.key] = { at, state: "read" };
    announce(m);
    await saveMarks(m);
  });

/** Your marks, the same on every page that shows them, and the way to change one. */
export function useMarks(): { marks: Marks; ready: boolean; mark: (p: RadarPaper, patch: Partial<Mark>) => Promise<void> } {
  const { data, set, reload } = useLoad(MARKS_KEY, loadMarks);
  useEffect(() => {
    const on = (e: Event) => set((e as CustomEvent<Marks>).detail);
    window.addEventListener(MARKS_EVT, on);
    return () => window.removeEventListener(MARKS_EVT, on);
  }, [set]);
  const mark = useCallback(
    async (p: RadarPaper, patch: Partial<Mark>) => {
      try {
        await markPaper(p, patch);
      } catch (e) {
        toast(errorText(e));
        reload();
      }
    },
    [reload],
  );
  return { marks: data ?? NO_MARKS, ready: data !== undefined, mark };
}

// ---------------------------------------------------------------- reading a day

export const scoreOf = (p: RadarPaper, dir = "") => (dir ? (p.d[dir]?.f ?? 0) : best(p));

/** The direction a paper scores best in. */
export function bestDir(p: RadarPaper, dirs: Direction[]): Direction | undefined {
  return dirs.slice().sort((a, b) => (p.d[b.id]?.f ?? 0) - (p.d[a.id]?.f ?? 0))[0];
}

export interface Groups {
  /** Scored by AI (else the groups are by rank). */
  hasAi: boolean;
  must: RadarPaper[];
  worth: RadarPaper[];
  other: RadarPaper[];
}

/** A day's papers, best first, in the computer's three groups (all directions, or one). */
export function groupDay(papers: RadarPaper[], dir = ""): Groups {
  const hasAi = papers.some((p) => Object.values(p.d).some((s) => s.ai !== undefined));
  const list = papers.filter((p) => (dir ? !!p.d[dir] && (p.d[dir].l > 0 || (p.d[dir].ai ?? 0) > 0) : true)).sort((a, b) => scoreOf(b, dir) - scoreOf(a, dir));
  // Without AI the first-pass scores aren't on one scale: group by rank.
  if (!hasAi) return { hasAi, must: list.slice(0, 5), worth: list.slice(5, 20), other: list.slice(20) };
  return {
    hasAi,
    must: list.filter((p) => scoreOf(p, dir) >= MUST),
    worth: list.filter((p) => scoreOf(p, dir) >= WORTH && scoreOf(p, dir) < MUST),
    other: list.filter((p) => scoreOf(p, dir) < WORTH),
  };
}

/** The papers of a day worth showing first that you haven't done anything with. */
export function fresh(day: DayFile, marks: Marks): RadarPaper[] {
  const g = groupDay(day.papers);
  return [...g.must, ...g.worth].filter((p) => !marks[p.key]);
}

/** Where a paper came from, short ("arXiv cs.RO", a journal's name). */
export function srcLabel(s: string): string {
  const [k, ...rest] = s.split(":");
  const v = rest.join(":");
  if (k === "arxiv" || k === "cross") return `arXiv ${v}`.trim();
  if (k === "topic") return "OpenAlex";
  if (k === "s2rec") return "Semantic Scholar";
  if (k === "scholar") return "Google Scholar";
  return v || s;
}

/** The first line of a report, without the "### ". */
export const headline = (md: string) => (md.split("\n").find((l) => l.trim()) ?? "").replace(/^#+\s*/, "").replace(/\*\*/g, "").trim();

export function authorsShort(p: RadarPaper, max = 3): string {
  return p.authors.slice(0, max).join(", ") + (p.authors.length > max ? " et al." : "");
}
