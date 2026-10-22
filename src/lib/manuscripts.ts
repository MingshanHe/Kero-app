// "My papers" (v0.17): a project's own manuscripts, each with numbered versions (PDF + sources +
// supplements), highlights and anchored questions per version, comparisons between versions.
//
// projects/<pid>/manuscripts/<mid>.md            info + versions (front matter), notes (body)
// projects/<pid>/manuscripts/<mid>/v<N>/…        the version's files
// projects/<pid>/manuscripts/<mid>/v<N>/review.json   { highlights, questions }
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { newId } from "./records";
import type { Highlight, HighlightRect, RecordFile } from "./types";

export type MsStatus = "drafting" | "submitted" | "revising" | "accepted" | "published";
export const MS_STATUSES: MsStatus[] = ["drafting", "submitted", "revising", "accepted", "published"];

/** How a version lists a file. */
export type MsFileKind = "pdf" | "source" | "word" | "supp" | "other";
export const MS_FILE_KINDS: MsFileKind[] = ["pdf", "source", "word", "supp", "other"];

export interface MsFile {
  name: string;
  size: number;
  sha256: string;
  kind: MsFileKind;
}

/** Marks on a version: the one submitted, a preprint, the accepted one, the published one. */
export type MsMark = "submitted" | "preprint" | "accepted" | "final";
export const MS_MARKS: MsMark[] = ["submitted", "preprint", "accepted", "final"];

export interface MsVersion {
  /** 1, 2, 3… (folder v<n>). */
  n: number;
  /** "初稿", "投稿版", "R1 修改稿", "camera-ready"… */
  label: string;
  /** YYYY-MM-DD */
  date: string;
  /** What changed in this version. */
  notes: string;
  files: MsFile[];
  marks?: MsMark[];
  arxiv?: string;
  doi?: string;
  /** Submission record this version went to. */
  submission?: string;
  /** Git commit of the source (project repository / Overleaf GitHub sync). */
  commit?: string;
  pages?: number;
  createdAt: string;
}

export interface Manuscript {
  id: string;
  title: string;
  /** Target journal / conference. */
  venue: string;
  status: MsStatus;
  authors: string[];
  /** Overleaf project address. */
  overleaf?: string;
  /** GitHub repository holding the LaTeX source ("owner/name"; empty = the project's). */
  repo?: string;
  /** Version links open by default (absent = the newest). */
  current?: number;
  versions: MsVersion[];
  order: number;
  createdAt: string;
  updatedAt: string;
  body: string;
}

export type QStatus = "open" | "done" | "wontfix";
export const Q_STATUSES: QStatus[] = ["open", "done", "wontfix"];

export interface QAnchor {
  page: number;
  rects: HighlightRect[];
  /** The selected text (empty for an area). */
  quote: string;
  area?: boolean;
}

export interface MsQuestion {
  id: string;
  text: string;
  /** Who raised it (advisor, R1, co-author…). */
  who: string;
  status: QStatus;
  reply: string;
  anchor?: QAnchor;
  /** Carried over from an earlier version and its text wasn't found again. */
  lost?: boolean;
  /** The question it continues (carried over from version `v`). */
  from?: { v: number; id: string };
  createdAt: string;
  updatedAt: string;
}

export interface MsReview {
  highlights: Highlight[];
  questions: MsQuestion[];
}

// ---------------------------------------------------------------- paths

export const msDir = (pid: string) => `projects/${pid}/manuscripts`;
export const versionDir = (pid: string, mid: string, n: number) => `projects/${pid}/manuscripts/${mid}/v${n}`;
export const reviewRel = (pid: string, mid: string, n: number) => `${versionDir(pid, mid, n)}/review.json`;

// ---------------------------------------------------------------- records

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) ? v : d);
const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function toFile(v: unknown): MsFile | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!str(o.name)) return null;
  const kind = MS_FILE_KINDS.includes(o.kind as MsFileKind) ? (o.kind as MsFileKind) : "other";
  return { name: str(o.name), size: num(o.size, 0), sha256: str(o.sha256), kind };
}

function toVersion(v: unknown): MsVersion | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = num(o.n, 0);
  if (!(n >= 1 && n <= 999)) return null;
  const marks = strArr(o.marks).filter((m): m is MsMark => MS_MARKS.includes(m as MsMark));
  return {
    n: Math.round(n),
    label: str(o.label),
    date: str(o.date),
    notes: str(o.notes),
    files: (Array.isArray(o.files) ? o.files : []).map(toFile).filter((f): f is MsFile => !!f),
    marks: marks.length ? marks : undefined,
    arxiv: str(o.arxiv) || undefined,
    doi: str(o.doi) || undefined,
    submission: str(o.submission) || undefined,
    commit: str(o.commit) || undefined,
    pages: num(o.pages, 0) || undefined,
    createdAt: str(o.createdAt),
  };
}

export function toManuscript(r: RecordFile): Manuscript {
  const m = r.meta;
  const versions = (Array.isArray(m.versions) ? m.versions : []).map(toVersion).filter((v): v is MsVersion => !!v);
  const seen = new Set<number>();
  return {
    id: r.id,
    title: str(m.title),
    venue: str(m.venue),
    status: MS_STATUSES.includes(m.status as MsStatus) ? (m.status as MsStatus) : "drafting",
    authors: strArr(m.authors),
    overleaf: str(m.overleaf) || undefined,
    repo: str(m.repo) || undefined,
    current: num(m.current, 0) || undefined,
    versions: versions.filter((v) => !seen.has(v.n) && (seen.add(v.n), true)).sort((a, b) => a.n - b.n),
    order: num(m.order, 0),
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromManuscript(ms: Manuscript): RecordFile {
  const { id, body, ...rest } = ms;
  const meta: Record<string, unknown> = { ...rest, updatedAt: new Date().toISOString() };
  for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k];
  meta.versions = ms.versions.map((v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)));
  return { id, body, meta };
}

export function newManuscript(title: string, order: number, authors: string[] = []): Manuscript {
  const now = new Date().toISOString();
  return { id: newId("ms"), title, venue: "", status: "drafting", authors, versions: [], order, createdAt: now, updatedAt: now, body: "" };
}

export const latest = (ms: Manuscript): MsVersion | undefined => ms.versions[ms.versions.length - 1];
/** The version links open by default. */
export const currentVersion = (ms: Manuscript): MsVersion | undefined => ms.versions.find((v) => v.n === ms.current) ?? latest(ms);
export const nextNumber = (ms: Manuscript) => (ms.versions.reduce((m, v) => Math.max(m, v.n), 0) || 0) + 1;
export const mainPdf = (v: MsVersion | undefined) => v?.files.find((f) => f.kind === "pdf");
export const sourceFile = (v: MsVersion | undefined) =>
  v?.files.find((f) => f.kind === "source" && /\.(zip|tex)$/i.test(f.name)) ?? v?.files.find((f) => f.kind === "word" && /\.docx$/i.test(f.name));
export const versionByN = (ms: Manuscript, n: number) => ms.versions.find((v) => v.n === n);
export const totalSize = (ms: Manuscript) => ms.versions.reduce((s, v) => s + v.files.reduce((t, f) => t + f.size, 0), 0);
/** Sync with GitHub skips files over 95 MB. */
export const SYNC_LIMIT = 95 * 1024 * 1024;

export function fmtSize(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Version a file kind is guessed from its name. */
export function kindFromName(name: string): MsFileKind {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (/\.(zip|tex)$/.test(lower)) return "source";
  if (/\.(docx?|odt|rtf)$/.test(lower)) return "word";
  return "other";
}

// ---------------------------------------------------------------- links

/** kero://manuscript/<pid>/<mid>#v=3&page=5&q=<id> */
export function manuscriptLink(pid: string, mid: string, opts: { v?: number; page?: number; q?: string } = {}): string {
  const frag = [opts.v ? `v=${opts.v}` : "", opts.page ? `page=${opts.page}` : "", opts.q ? `q=${opts.q}` : ""].filter(Boolean).join("&");
  return `kero://manuscript/${pid}/${mid}${frag ? `#${frag}` : ""}`;
}

export interface MsTarget {
  mid: string;
  v?: number;
  page?: number;
  q?: string;
  /** Open the comparison of two versions. */
  compare?: [number, number];
  nonce: number;
}

/** "mid#v=3&page=5" (the jump key after the project id) → target. */
export function parseMsKey(key: string): Omit<MsTarget, "nonce"> {
  const [mid, frag = ""] = key.split("#");
  const q = new URLSearchParams(frag);
  const v = Number(q.get("v"));
  const page = Number(q.get("page"));
  return { mid, v: v > 0 ? v : undefined, page: page > 0 ? page : undefined, q: q.get("q") || undefined };
}

// ---------------------------------------------------------------- review files

export function emptyReview(): MsReview {
  return { highlights: [], questions: [] };
}

export function parseReview(raw: string): MsReview {
  if (!raw.trim()) return emptyReview();
  try {
    const v = JSON.parse(raw) as Partial<MsReview>;
    return {
      highlights: Array.isArray(v.highlights) ? v.highlights.filter((h) => h && typeof h.id === "string") : [],
      questions: Array.isArray(v.questions)
        ? v.questions
            .filter((q) => q && typeof q.id === "string")
            .map((q) => ({ ...q, status: Q_STATUSES.includes(q.status) ? q.status : "open", text: str(q.text), who: str(q.who), reply: str(q.reply) }))
        : [],
    };
  } catch {
    return emptyReview();
  }
}

export async function readReview(pid: string, mid: string, n: number): Promise<MsReview> {
  try {
    return parseReview(await api.dataRead(reviewRel(pid, mid, n)));
  } catch {
    return emptyReview();
  }
}

export async function writeReview(pid: string, mid: string, n: number, review: MsReview) {
  await api.dataWrite(reviewRel(pid, mid, n), JSON.stringify(review, null, 1));
}

export const newQuestionId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newQuestion(init: Partial<MsQuestion> = {}): MsQuestion {
  const now = new Date().toISOString();
  return { id: newQuestionId(), text: "", who: "", status: "open", reply: "", createdAt: now, updatedAt: now, ...init };
}

// ---------------------------------------------------------------- response letter

/** The questions as a response-letter draft: comment → response → where it changed, by reviewer. */
export function responseLetter(
  title: string,
  versionLabel: string,
  questions: MsQuestion[],
  t: (k: string, v?: Record<string, string | number>) => string,
): string {
  const groups = new Map<string, MsQuestion[]>();
  for (const q of questions) {
    const k = q.who.trim() || t("ms.q.general");
    groups.set(k, [...(groups.get(k) ?? []), q]);
  }
  const out: string[] = [`# ${t("ms.letter.title", { title })}`, "", `*${versionLabel}*`, ""];
  for (const [who, list] of groups) {
    out.push(`## ${who}`, "");
    list.forEach((q, i) => {
      out.push(`**${t("ms.letter.comment", { n: i + 1 })}** ${q.text.trim() || "—"}`);
      if (q.anchor?.quote) out.push(`> ${t("ms.letter.where", { page: q.anchor.page })} “${q.anchor.quote.slice(0, 300)}”`);
      out.push("");
      out.push(`**${t("ms.letter.response")}** ${q.reply.trim() || (q.status === "wontfix" ? t("ms.letter.notChanged") : "…")}`);
      if (q.status === "done" && q.anchor) out.push(`*${t("ms.letter.changedAt", { page: q.anchor.page })}*`);
      out.push("");
    });
  }
  return out.join("\n").trimEnd() + "\n";
}

// ---------------------------------------------------------------- hook

/** The project's papers, reloaded when another computer changes them. */
export function useManuscripts(pid: string | null) {
  const [list, setList] = useState<Manuscript[]>([]);
  const [loaded, setLoaded] = useState(false);
  const pidRef = useRef(pid);
  pidRef.current = pid;
  // Saves in flight: a reload triggered by our own write must not bring back the older file.
  const pending = useRef(0);

  const reload = useCallback(async () => {
    const p = pidRef.current;
    if (!p) {
      setList([]);
      setLoaded(true);
      return;
    }
    try {
      const recs = await api.recordsList(msDir(p));
      if (pidRef.current !== p || pending.current > 0) return;
      setList(recs.map(toManuscript).sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)));
    } catch {
      if (pidRef.current === p) setList([]);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    setLoaded(false);
    setList([]);
    void reload();
  }, [pid, reload]);

  useEffect(() => {
    if (!pid) return;
    let un: (() => void) | undefined;
    let alive = true;
    let timer: number | undefined;
    const prefix = `${msDir(pid)}/`;
    void api
      .onVaultChanged((paths) => {
        if (!paths.some((x) => x.startsWith(prefix) && x.endsWith(".md") && x.split("/").length === 4)) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void reload(), 400);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      window.clearTimeout(timer);
      un?.();
    };
  }, [pid, reload]);

  const save = useCallback(async (ms: Manuscript) => {
    const p = pidRef.current;
    if (!p) return;
    const next = { ...ms, updatedAt: new Date().toISOString() };
    setList((l) => (l.some((x) => x.id === ms.id) ? l.map((x) => (x.id === ms.id ? next : x)) : [...l, next]));
    pending.current++;
    try {
      await api.recordSave(msDir(p), fromManuscript(next));
    } finally {
      pending.current--;
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    const p = pidRef.current;
    if (!p) return;
    setList((l) => l.filter((x) => x.id !== id));
    await api.recordDelete(msDir(p), id);
  }, []);

  return { list, loaded, reload, save, remove };
}

// ---------------------------------------------------------------- local link (per computer)

/** A LaTeX folder / compiled PDF / Word file on this computer the manuscript takes versions from. */
export interface LocalLink {
  pdf?: string;
  folder?: string;
  word?: string;
  /** Modification times when the last version was saved from them. */
  savedPdf?: number;
  savedSrc?: number;
}

const localKey = (pid: string, mid: string) => `kero.ms.local.${pid}.${mid}`;

export function readLocal(pid: string, mid: string): LocalLink {
  try {
    const raw = localStorage.getItem(localKey(pid, mid));
    return raw ? (JSON.parse(raw) as LocalLink) : {};
  } catch {
    return {};
  }
}

export function writeLocal(pid: string, mid: string, link: LocalLink) {
  try {
    if (!link.pdf && !link.folder && !link.word) localStorage.removeItem(localKey(pid, mid));
    else localStorage.setItem(localKey(pid, mid), JSON.stringify(link));
  } catch {
    /* storage unavailable */
  }
}
