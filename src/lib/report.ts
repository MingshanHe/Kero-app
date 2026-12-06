// A project's report (v1.5): exported as report.html, and each new report continues the last one.
//
// projects/<pid>/reports/report.json            { v, reader, editions } (oldest first)
// projects/<pid>/reports/report.html            the newest report, complete
// projects/<pid>/reports/report-<date>.html     the report as it was when an edition was made
//
// An edition covers what is new in the project since the edition before it. Its full text
// (`detail`) is shown as "This period"; once a later edition exists, the report shows only its
// short `digest`. With more than MAX_EARLIER digests the oldest are merged into one, so the
// report never grows without bound.
//
// Kero keeps no history of a task or a note, only how it is now. So each edition also keeps a
// small mark per item (`seen`: its state, a hash of its results). The next edition compares: an
// item without a mark is new, one whose mark differs has moved on (both are news), and one that
// was only saved again goes into a short "Also updated" line.
//
// With AI the sections are written for a reader (advisor, yourself, a funder) in a chosen
// language and shown as a draft before they are saved; without it the edition is the gathered
// material as lists, and the digest a cut made by rule.
import { format, type Locale } from "date-fns";
import { enUS, ja as jaLocale, ko as koLocale, zhCN } from "date-fns/locale";
import { api } from "./api";
import { runAi, type AiRun } from "./ai";
import { addDays, cardState, dayStr } from "./plan";
import { meetingsOf, openActions } from "./meetings";
import { msDir, toManuscript, type Manuscript } from "./manuscripts";
import { newId, today } from "./records";
import { translate, type Lang, type TFn, type TKey } from "../i18n";
import type { ActionItem, Card, ExperimentStatus, NotePage, PaperMeta, Project } from "./types";

export const SECTIONS = ["summary", "tasks", "experiments", "meetings", "reading", "writing", "risks", "next", "updated"] as const;
export type SectionId = (typeof SECTIONS)[number];
/** Markdown per section; a section without content is absent. */
export type Detail = Partial<Record<SectionId, string>>;

export const sectionKey = (id: SectionId) => `report.sec.${id}` as TKey;

/** Who the report is written for: it decides the tone, the sections and their order. */
export type Reader = "advisor" | "self" | "funder";
export const READERS: Reader[] = ["advisor", "self", "funder"];
export const readerKey = (r: Reader) => `report.reader.${r}` as TKey;

const READER_SECTIONS: Record<Reader, SectionId[]> = {
  // Results first, then what was decided and what comes next.
  advisor: ["summary", "experiments", "tasks", "meetings", "reading", "writing", "risks", "next", "updated"],
  // Everything, problems first.
  self: ["summary", "risks", "tasks", "experiments", "meetings", "reading", "writing", "next", "updated"],
  // Milestones, results and outputs; nothing internal.
  funder: ["summary", "tasks", "experiments", "writing", "next"],
};

const LANGS: Lang[] = ["zh", "en", "ja", "ko"];
const LOCALES: Record<Lang, Locale> = { zh: zhCN, en: enUS, ja: jaLocale, ko: koLocale };

/** The words and dates of one language: a report can be in another language than the app. */
export function langTools(lang: Lang): { t: TFn; fmtDate: (d: Date) => string } {
  const t: TFn = (key, vars) => translate(lang, key, vars);
  return { t, fmtDate: (d) => (isNaN(d.getTime()) ? "" : format(d, t("fmt.date"), { locale: LOCALES[lang] })) };
}

/** What an edition reports on: things that were new or had moved on in its period. */
export interface Counts {
  tasks: number;
  /** Of the tasks, the ones finished in the period. */
  done: number;
  experiments: number;
  meetings: number;
  papers: number;
  /** Notes, ideas and the project's own papers. */
  notes: number;
  /** Things that were only edited again ("Also updated"). */
  updated: number;
}

const NO_COUNTS: Counts = { tasks: 0, done: 0, experiments: 0, meetings: 0, papers: 0, notes: 0, updated: 0 };

export interface Edition {
  id: string;
  createdAt: string;
  /** The period (RFC 3339): `from` is the edition before's `to`, "" = from the beginning. */
  from: string;
  to: string;
  /** "" for a merged edition (shown as "n earlier editions"). */
  title: string;
  detail: Detail;
  /** The short version, written when a later edition is made ("" until then). */
  digest: string;
  counts: Counts;
  /** AI wrote it. */
  ai: boolean;
  reader: Reader;
  /** The language it is written in (the report's fixed words follow the newest edition's). */
  lang: Lang;
  /** Its dated copy in the reports folder ("" = none). */
  file: string;
  /** A mark per task, note, paper and manuscript of the project when it was made (see the top of this file). */
  seen: Record<string, string>;
  /** The project's goal when it was made (the next edition says when it changed). */
  goal: string;
  /** Stands for this many older editions, merged into one digest. */
  merged?: number;
}

export interface ReportDoc {
  v: 1;
  /** The reader chosen for the last report (the next one starts with it). */
  reader?: Reader;
  editions: Edition[];
}

export const REPORT_JSON = "report.json";
export const REPORT_HTML = "report.html";
/** Earlier editions in the report: 5 on their own and one that older ones are merged into. */
export const MAX_EARLIER = 6;
/** Longest material handed to the model (characters). */
const MAX_MATERIAL = 32_000;

// ---------------------------------------------------------------- report.json

const str = (v: unknown) => (typeof v === "string" ? v : "");
const count = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? Math.round(v) : 0);
const toReader = (v: unknown): Reader | undefined => (READERS.includes(v as Reader) ? (v as Reader) : undefined);

/** The dated copies' names (the same rule as report.rs). */
export const isReportFile = (name: string) => /^report-\d[\d-]{8,12}\d\.html$/.test(name);

function toEdition(v: unknown): Edition | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!str(o.id) || isNaN(Date.parse(str(o.to)))) return null;
  const detail: Detail = {};
  if (o.detail && typeof o.detail === "object") {
    for (const id of SECTIONS) {
      const md = str((o.detail as Record<string, unknown>)[id]);
      if (md.trim()) detail[id] = md;
    }
  }
  const c = (o.counts && typeof o.counts === "object" ? o.counts : {}) as Record<string, unknown>;
  const seen: Record<string, string> = {};
  if (o.seen && typeof o.seen === "object") {
    for (const [k, s] of Object.entries(o.seen as Record<string, unknown>)) if (typeof s === "string") seen[k] = s;
  }
  const merged = count(o.merged);
  return {
    id: str(o.id),
    createdAt: isNaN(Date.parse(str(o.createdAt))) ? str(o.to) : str(o.createdAt),
    from: isNaN(Date.parse(str(o.from))) ? "" : str(o.from),
    to: str(o.to),
    title: str(o.title),
    detail,
    digest: str(o.digest),
    counts: {
      tasks: count(c.tasks),
      done: count(c.done),
      experiments: count(c.experiments),
      meetings: count(c.meetings),
      papers: count(c.papers),
      notes: count(c.notes),
      updated: count(c.updated),
    },
    ai: o.ai === true,
    reader: toReader(o.reader) ?? "advisor",
    lang: LANGS.includes(o.lang as Lang) ? (o.lang as Lang) : "zh",
    file: isReportFile(str(o.file)) ? str(o.file) : "",
    seen,
    goal: str(o.goal),
    ...(merged > 1 ? { merged } : {}),
  };
}

/** The project's editions. Throws when report.json is there but cannot be read (it is never overwritten then). */
export async function loadReport(pid: string): Promise<ReportDoc> {
  const text = await api.reportRead(pid, REPORT_JSON);
  if (!text.trim()) return { v: 1, editions: [] };
  const v = JSON.parse(text) as { editions?: unknown; reader?: unknown } | null;
  if (!v || typeof v !== "object" || !Array.isArray(v.editions)) throw new Error("report.json: no editions");
  const reader = toReader(v.reader);
  return { v: 1, ...(reader ? { reader } : {}), editions: v.editions.map(toEdition).filter((e): e is Edition => !!e) };
}

// ---------------------------------------------------------------- small text helpers

/** Shorten, never in the middle of an emoji (half of one cannot be saved). */
export function cut(s: string, n: number): string {
  if (s.length <= n) return s;
  let out = s.slice(0, n);
  if (/[\uD800-\uDBFF]$/.test(out)) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

/** A title or a name inside Markdown: one line, its Markdown signs kept as plain characters. */
const plain = (s: string, n = 120) => cut(s.replace(/\s+/g, " ").trim(), n).replace(/([\\*`[\]])/g, "\\$1");

/** A note's Markdown as one short line: no images, no heading or list signs. */
function flat(md: string, n: number): string {
  const lines = md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:#{1,6}\s+|[-*+•](?:\s+|$)(?:\[[ xX]\]\s*)?|\d+[.)]\s+|>\s?)/, "").trim())
    .filter((l) => l && !/^[-*_=]{3,}$/.test(l));
  return cut(lines.join("; "), n);
}

/** A short mark of a text: differs when the text does. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The local day of a time stamp. */
function dayOf(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso.slice(0, 10) : dayStr(d);
}

interface Item {
  head: string;
  lines: string[];
}

/** Items as a Markdown list, up to `budget` characters; says how many were left out. */
function listMd(items: Item[], budget: number, t: TFn): string {
  const out: string[] = [];
  let used = 0;
  let shown = 0;
  for (const it of items) {
    const block = [`- ${it.head}`, ...it.lines.map((l) => `  - ${l}`)].join("\n");
    if (shown > 0 && used + block.length > budget) break;
    out.push(block);
    used += block.length + 1;
    shown++;
  }
  if (shown < items.length) out.push(`- ${t("report.m.leftOut", { n: items.length - shown })}`);
  return out.join("\n");
}

export const countsText = (c: Counts, t: TFn) => t("report.counts", { tasks: c.tasks, experiments: c.experiments, meetings: c.meetings, papers: c.papers, notes: c.notes });

/** How much news there is (things only edited again do not count). */
export const countsTotal = (c: Counts) => c.tasks + c.experiments + c.meetings + c.papers + c.notes;

/** "Until Dec 6, 2026" for the first edition, "Nov 20 – Dec 6, 2026" after it. */
export function periodText(e: Pick<Edition, "from" | "to">, t: TFn, fmtDate: (d: Date) => string): string {
  const to = fmtDate(new Date(e.to));
  if (!e.from) return t("report.period.first", { date: to });
  const from = fmtDate(new Date(e.from));
  return from === to ? to : `${from} – ${to}`;
}

export const editionTitle = (e: Edition, t: TFn) => e.title || (e.merged ? t("report.earlierMerged", { n: e.merged }) : t("report.untitled"));

/** An edition's sections that have content, in its reader's order. */
export function sectionsOf(detail: Detail, reader: Reader): SectionId[] {
  const order = READER_SECTIONS[reader];
  return [...order, ...SECTIONS.filter((id) => !order.includes(id))].filter((id) => !!detail[id]?.trim());
}

/** Sections as Markdown under their headings (the draft's text, the Markdown copy, what a digest is made from). */
export function sectionsMarkdown(detail: Detail, reader: Reader, t: TFn, level = "##"): string {
  return sectionsOf(detail, reader)
    .map((id) => `${level} ${t(sectionKey(id))}\n\n${detail[id]!.trim()}`)
    .join("\n\n");
}

// ---------------------------------------------------------------- gathering

export interface GatherInput {
  project: Project;
  cards: Card[];
  pages: NotePage[];
  papers: PaperMeta[];
  manuscripts: Manuscript[];
  /** The newest edition so far (null: this will be the first report). */
  prev: Edition | null;
  reader: Reader;
  /** The report's language. */
  t: TFn;
  /** A meeting type's shown name. */
  kindName: (kind: string) => string;
}

export interface Material {
  counts: Counts;
  /** How much news there is; 0 = nothing to report. */
  total: number;
  /** The material as lists: what an edition is made of without AI. */
  sections: Detail;
  /** The same as compact text for the model. */
  text: string;
  /** The marks of everything in the project now (kept in the edition). */
  seen: Record<string, string>;
}

const EXP_KEY: Record<ExperimentStatus, TKey> = {
  planned: "exp.status.planned",
  running: "exp.status.running",
  done: "exp.status.done",
  failed: "exp.status.failed",
};

/** What is new in the project since the last edition, for one kind of reader, with hard size limits. */
export function gather({ project, cards, pages, papers, manuscripts, prev, reader, t, kindName }: GatherInput): Material {
  // Compared as times: some stamps carry a local offset, others are UTC.
  const since = prev ? Date.parse(prev.to) : NaN;
  const day = today();
  const allowed = new Set(READER_SECTIONS[reader]);
  const seen: Record<string, string> = {};
  const pageTitle = (p: NotePage) => plain(p.title) || t("nb.untitled");
  const facts = (list: (string | false | undefined)[]) => {
    const shown = list.filter((x): x is string => !!x);
    return shown.length ? ` (${shown.join(" · ")})` : "";
  };

  /** Mark each thing and sort it: new or moved on (news), only saved again (edited), or untouched. */
  const sift = <T extends { id: string; updatedAt: string }>(prefix: string, list: T[], mark: (x: T) => string) => {
    const news: T[] = [];
    const edited: T[] = [];
    const fresh = new Set<string>();
    for (const x of list) {
      const key = `${prefix}:${x.id}`;
      const now = mark(x);
      seen[key] = now;
      const before = prev ? prev.seen[key] : undefined;
      if (before === undefined) {
        news.push(x);
        if (prev) fresh.add(x.id);
      } else if (before !== now) news.push(x);
      else if (Date.parse(x.updatedAt) > since) edited.push(x);
    }
    return { news, edited, fresh };
  };

  // Tasks: news when new or moved between planned, in progress and done.
  const isDone = (c: Card) => cardState(c, project) === "done";
  const rank = (c: Card) => {
    const s = cardState(c, project);
    return s === "done" ? 0 : s === "doing" ? 1 : 2;
  };
  const tasks = sift("c", cards, (c) => cardState(c, project));
  tasks.news.sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  const taskItem = (c: Card): Item => {
    const done = isDone(c);
    return {
      head: `${done ? "✓ " : ""}**${plain(c.title) || t("nb.untitled")}**${facts([
        plain(project.columns.find((x) => x.id === c.column)?.name ?? ""),
        tasks.fresh.has(c.id) && t("report.m.new"),
        done && !!c.doneAt && t("report.m.doneOn", { date: c.doneAt }),
        !done && !!c.due && `${t("report.m.due", { date: c.due })}${c.due < day ? ` · ${t("report.m.overdue")}` : ""}`,
        plain(c.labels.join(", ")),
      ])}`,
      lines: c.body.trim() ? [flat(c.body, 160)] : [],
    };
  };

  // Experiments: news when new, when the status changed or when the result or conclusion did.
  const allExps = pages.filter((p) => p.type === "experiment" && p.exp);
  const exps = sift("p", allExps, (p) => `${p.exp!.status}:${hash(`${p.exp!.result.trim()}\n${p.exp!.conclusion.trim()}`)}`);
  exps.news.sort((a, b) => (b.exp!.date || b.createdAt).localeCompare(a.exp!.date || a.createdAt));
  const expItem = (p: NotePage): Item => {
    const e = p.exp!;
    const was = prev?.seen[`p:${p.id}`]?.split(":")[0] as ExperimentStatus | undefined;
    const params = Object.entries(e.params)
      .filter(([k, v]) => k.trim() && v.trim())
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    return {
      head: `**${pageTitle(p)}**${facts([
        was && was !== e.status && EXP_KEY[was] ? `${t(EXP_KEY[was])} → ${t(EXP_KEY[e.status])}` : t(EXP_KEY[e.status]),
        [e.date, e.end && e.end !== e.date ? e.end : ""].filter(Boolean).join(" → "),
        exps.fresh.has(p.id) && t("report.m.new"),
      ])}`,
      lines: [
        e.goal.trim() ? `${t("exp.goal")}: ${flat(e.goal, 200)}` : "",
        params ? `${t("exp.params")}: ${plain(params, 240)}` : "",
        e.result.trim() ? `${t("exp.result")}: ${flat(e.result, 500)}` : "",
        e.conclusion.trim() ? `${t("exp.conclusion")}: ${flat(e.conclusion, 500)}` : "",
        !e.result.trim() && !e.conclusion.trim() && p.body.trim() ? flat(p.body, 300) : "",
      ].filter(Boolean),
    };
  };

  // Meetings: news when new, when the decisions changed, or an action item was added or done.
  const actionText = (a: ActionItem) => `${a.done ? "☑" : "☐"} ${flat(a.text, 160)}${facts([plain(a.owner), !!a.due && t("report.m.due", { date: a.due })])}`;
  const allMeets = meetingsOf(pages);
  const meets = sift("p", allMeets, (p) => {
    const m = p.meet!;
    return `${hash(m.decisions.trim())}:${m.actions.length}:${m.actions.filter((a) => a.done).length}:${p.body.trim() ? 1 : 0}`;
  });
  const meetItem = (p: NotePage): Item => {
    const m = p.meet!;
    const acts = m.actions.filter((a) => a.text.trim());
    return {
      head: `**${pageTitle(p)}**${facts([m.date, plain(kindName(m.kind))])}`,
      lines: [
        m.attendees.length ? `${t("meet.attendees")}: ${plain(m.attendees.join(", "), 160)}` : "",
        m.agenda.trim() ? `${t("meet.agenda")}: ${flat(m.agenda, 240)}` : "",
        m.decisions.trim() ? `${t("meet.decisions")}: ${flat(m.decisions, 700)}` : "",
        ...acts.slice(0, 8).map(actionText),
        acts.length > 8 ? t("report.m.leftOut", { n: acts.length - 8 }) : "",
        p.body.trim() ? `${t("report.m.notes")}: ${flat(p.body, 400)}` : "",
        m.next ? t("meet.nextOn", { date: m.next }) : "",
      ].filter(Boolean),
    };
  };

  // Reading: papers linked since the last edition, or whose reading status changed.
  const linkedIds = new Set(project.papers ?? []);
  for (const c of cards) for (const id of c.papers) linkedIds.add(id);
  const reading = sift(
    "l",
    papers.filter((p) => linkedIds.has(p.id)),
    (p) => String(p.status),
  );
  reading.news.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const paperItem = (p: PaperMeta): Item => ({
    head: `**${plain(p.title, 160) || t("nb.untitled")}**${facts([
      plain(p.authors.slice(0, 2).join(", ") + (p.authors.length > 2 ? " et al." : ""), 80),
      p.year ? String(p.year) : "",
      plain(p.venue, 60),
      p.status === "read" ? t("lib.status.read") : p.status === "reading" ? t("lib.status.reading") : t("lib.status.unread"),
      reading.fresh.has(p.id) && t("report.m.new"),
    ])}`,
    lines: [],
  });

  // Writing and notes: the project's own papers (a new version, a new status), ideas and notes
  // (new, first text, a new status).
  const mss = sift("m", manuscripts, (m) => `${m.status}:${m.versions.length}`);
  const msItem = (m: Manuscript): Item => {
    const had = Number(prev?.seen[`m:${m.id}`]?.split(":")[1] ?? 0) || 0;
    return {
      head: `**${plain(m.title) || t("nb.untitled")}**${facts([plain(m.venue, 60), t(`ms.status.${m.status}` as TKey), mss.fresh.has(m.id) && t("report.m.new")])}`,
      lines: m.versions
        .slice(had)
        .slice(-4)
        .map((v) => `v${v.n}${v.label ? ` ${plain(v.label, 60)}` : ""}${v.date ? ` (${v.date})` : ""}${v.notes.trim() ? `: ${flat(v.notes, 200)}` : ""}`),
    };
  };
  const notes = sift(
    "p",
    pages.filter((p) => p.type === "page"),
    (p) => `${p.status || "-"}:${p.body.trim() ? 1 : 0}`,
  );
  notes.news = notes.news.filter((p) => p.title.trim() || p.body.trim()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const noteItem = (p: NotePage): Item => ({
    head: `**${pageTitle(p)}**${facts([!!p.status && t(`nb.status.${p.status}` as TKey), notes.fresh.has(p.id) && t("report.m.new")])}`,
    lines: p.body.trim() ? [flat(p.body, p.status ? 260 : 200)] : [],
  });

  // What this reader's report leaves out is not counted either.
  const on = (id: SectionId) => allowed.has(id);
  const taskNews = on("tasks") ? tasks.news : [];
  const expNews = on("experiments") ? exps.news : [];
  const meetNews = on("meetings") ? meets.news : [];
  const paperNews = on("reading") ? reading.news : [];
  const msNews = on("writing") ? mss.news : [];
  // A funder's report has no raw notes.
  const noteNews = on("writing") && reader !== "funder" ? notes.news : [];

  // How the project stands now: what is late or failed, what is under way and coming up.
  const byDue = (a: Card, b: Card) => a.due.localeCompare(b.due);
  const open = cards.filter((c) => !isDone(c));
  const overdue = open.filter((c) => c.due && c.due < day).sort(byDue);
  const doing = open.filter((c) => cardState(c, project) === "doing" && !overdue.includes(c));
  const soon = open.filter((c) => c.due && c.due >= day && c.due <= addDays(day, 14) && !doing.includes(c)).sort(byDue);
  const actions = openActions(pages);
  const actionItem = (x: { page: NotePage; action: ActionItem }): Item => ({ head: `${actionText(x.action)} — ${pageTitle(x.page)}`, lines: [] });
  const lateActions = actions.filter((x) => x.action.due && x.action.due < day);
  const nextMeeting = allMeets
    .map((p) => p.meet!.next)
    .filter((d) => d && d >= day)
    .sort()[0];
  const risks: Item[] = [...overdue.map(taskItem), ...exps.news.filter((p) => p.exp!.status === "failed").map(expItem), ...lateActions.map(actionItem)];
  const next: Item[] = [
    ...doing.map(taskItem),
    ...soon.map(taskItem),
    ...allExps.filter((p) => p.exp!.status === "running" || p.exp!.status === "planned").map((p) => ({ head: expItem(p).head, lines: [] })),
    ...(reader === "funder" ? [] : actions.filter((x) => !lateActions.includes(x)).slice(0, 12).map(actionItem)),
    ...(nextMeeting && reader !== "funder" ? [{ head: t("meet.nextOn", { date: nextMeeting }), lines: [] }] : []),
  ];

  // Only saved again since the last report: named in one short line each, not reported as news.
  const names = (label: string, titles: string[]) =>
    titles.length
      ? `- ${label}: ${titles
          .slice(0, 6)
          .map((s) => plain(s, 40) || t("nb.untitled"))
          .join(t("report.m.sep"))}${titles.length > 6 ? ` ${t("report.m.more", { n: titles.length - 6 })}` : ""}`
      : "";
  const editedNotes = notes.edited.filter((p) => p.title.trim() || p.body.trim());
  const updated = [
    names(t("report.k.tasks"), tasks.edited.map((c) => c.title)),
    names(t("proj.tab.experiments"), exps.edited.map((p) => p.title)),
    names(t("proj.tab.meetings"), meets.edited.map((p) => p.title)),
    names(t("report.k.notes"), editedNotes.map((p) => p.title)),
    names(t("proj.tab.manuscripts"), mss.edited.map((m) => m.title)),
  ].filter(Boolean);

  const counts: Counts = {
    tasks: taskNews.length,
    done: taskNews.filter(isDone).length,
    experiments: expNews.length,
    meetings: meetNews.length,
    papers: paperNews.length,
    notes: msNews.length + noteNews.length,
    updated: on("updated") ? tasks.edited.length + exps.edited.length + meets.edited.length + editedNotes.length + mss.edited.length : 0,
  };
  const goal = (project.question ?? "").trim();
  const goalChanged = !!prev && !!prev.goal.trim() && prev.goal.trim() !== goal && !!goal;

  const sections: Detail = {};
  const put = (id: SectionId, md: string) => {
    if (on(id) && md.trim()) sections[id] = md;
  };
  put(
    "summary",
    [
      t(prev ? "report.auto.since" : "report.auto.first", { counts: countsText(counts, t) }),
      counts.done ? t("report.auto.done", { n: counts.done }) : "",
      goalChanged ? t("report.auto.goalChanged", { goal: flat(prev!.goal, 300) }) : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  );
  put("tasks", listMd(taskNews.map(taskItem), 5000, t));
  put("experiments", listMd(expNews.map(expItem), 6000, t));
  put("meetings", listMd(meetNews.map(meetItem), 6000, t));
  put("reading", listMd(paperNews.map(paperItem), 3000, t));
  put("writing", listMd([...msNews.map(msItem), ...noteNews.map(noteItem)], 3000, t));
  put("risks", listMd(risks, 2000, t));
  put("next", listMd(next, 2500, t));
  put("updated", updated.join("\n"));

  // For the model: the news, then how the project stands. "Also updated" is not sent: it is not news.
  const block = (title: string, body: string | undefined) => (body?.trim() ? `## ${title}\n${body}` : "");
  const text = [
    [
      "# Project",
      `Name: ${cut(project.name, 200)}`,
      goal ? `Goal: ${flat(goal, 600)}` : "",
      project.description.trim() ? `Description: ${flat(project.description, 400)}` : "",
      project.keywords?.length ? `Keywords: ${cut(project.keywords.join(", "), 300)}` : "",
      prev ? `Period: what is new since ${dayOf(prev.to)} (the last report) until ${day}` : `Period: everything so far, until ${day} (this is the first report)`,
      goalChanged ? `The goal changed since the last report. It was: ${flat(prev!.goal, 400)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    block(`Tasks, new or moved on: ${counts.tasks}, finished: ${counts.done}`, sections.tasks),
    block(`Experiments, new or moved on: ${counts.experiments}`, sections.experiments),
    block(`Meetings, new or with new decisions: ${counts.meetings}`, sections.meetings),
    block(`Reading, papers added or read: ${counts.papers}`, sections.reading),
    block(`Writing and notes, new or moved on: ${counts.notes}`, sections.writing),
    block("The project now: late, failed", sections.risks),
    block("The project now: under way, coming up", sections.next),
    prev ? block("The last report, for continuity (do not repeat it)", cut(prev.digest || prev.detail.summary || "", 1500)) : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return { counts, total: countsTotal(counts), sections, text: cut(text, MAX_MATERIAL), seen };
}

// ---------------------------------------------------------------- AI: prompts and replies

const LANG_NAME: Record<Lang, string> = { zh: "Simplified Chinese (简体中文)", en: "English", ja: "Japanese (日本語)", ko: "Korean (한국어)" };

// The first words of the three requests (the browser preview's pretend AI answers by them).
const WRITE_HEAD = "Project report material. Write the edition for this period.";
const DIGEST_HEAD = "Project report edition to compress into a digest.";
const MERGE_HEAD = "Project report digests to merge into one, oldest first.";

const READER_BRIEF: Record<Reader, string> = {
  advisor:
    "The reader is the researcher's advisor. Lead with the results and what they mean, say plainly what needs the advisor's decision or input, then the next steps. State problems as facts, with what is being done about them.",
  self: "The reader is the researcher who did the work. Be frank and complete: problems, delays and failed attempts first, then what worked. Small things may stay in.",
  funder:
    "The reader is a funder or a committee outside the lab. Report against the project's goal: milestones reached, results, and outputs such as papers. Formal and plain. Leave out internal problems, meeting-by-meeting detail, raw notes and the names of lab members.",
};

const SECTION_BRIEF: Record<Exclude<SectionId, "updated">, string> = {
  summary: "3 to 6 sentences on the period as a whole: what moved, and the most important result or decision.",
  tasks: "progress on tasks: finished, started, late.",
  experiments: "what was run and what came out, with the numbers the material gives.",
  meetings: "the meetings, what was decided, the action items that are still open.",
  reading: "papers added or read.",
  writing: "the project's own papers, ideas and notes.",
  risks: "problems and risks the material shows: late work, failed experiments, things that block progress.",
  next: "the next steps that follow from the material: open tasks and their dates, action items, planned experiments.",
};

function writeSystem(lang: Lang, reader: Reader): string {
  const ids = READER_SECTIONS[reader].filter((id): id is Exclude<SectionId, "updated"> => id !== "updated");
  return [
    "You write progress reports for a research project kept in Kero, a research notebook app. You get structured material about what is new in the project during one period, and you write the report edition for that period.",
    "",
    READER_BRIEF[reader],
    "",
    "Rules:",
    `- Write in ${LANG_NAME[lang]}, whatever language the material is in.`,
    "- Use only what the material says. Never invent results, numbers, dates, names, papers or decisions. When the material has nothing for a section, leave that section out.",
    "- Keep numbers, metrics, names and titles exactly as they appear in the material.",
    "- Be concrete and brief: short paragraphs and \"-\" bullets. No filler, no praise, no advice that the material does not support.",
    `- Output format, exactly: the first line is "TITLE: " and a short title for this period (at most 60 characters). Then the sections, each starting with a line "## [id]", where id is one of: ${ids.join(", ")}. Keep that order and write no other section. Under each of these lines write Markdown: paragraphs, "-" bullets, **bold**. No other headings, no tables, no code fences, no HTML.`,
    ...ids.map((id) => `- [${id}]: ${SECTION_BRIEF[id]}`),
  ].join("\n");
}

const digestSystem = (lang: Lang) =>
  [
    "You compress one edition of a research project's progress report into a short digest. Later reports keep only this digest as the history of that period.",
    "",
    "Rules:",
    `- Write in ${LANG_NAME[lang]}.`,
    "- 3 to 6 \"-\" bullets, about 120 words in all. Nothing but the bullets: no heading, no introduction.",
    "- Keep decisions, results with their numbers, finished milestones, papers that mattered, and problems that were still open. Drop the day-to-day detail and the plans.",
    "- Use only what the edition says. Never add or change a fact or a number.",
  ].join("\n");

const mergeSystem = (lang: Lang) =>
  [
    "You merge several short digests of a research project's earlier progress reports (oldest first) into one digest of that whole earlier time.",
    "",
    "Rules:",
    `- Write in ${LANG_NAME[lang]}.`,
    "- At most 8 \"-\" bullets, about 160 words in all, in the order things happened. Nothing but the bullets.",
    "- Keep the decisions, the results with their numbers and the milestones that still matter. Drop what later digests made obsolete.",
    "- Use only what the digests say. Never add or change a fact or a number.",
  ].join("\n");

/**
 * A title and sections out of text: a model's reply ("TITLE: …", "## [tasks]") or the draft the
 * user edited ("## Progress on tasks": the headings of language `t`). Text without any section
 * heading is all summary.
 */
export function parseSections(text: string, t?: TFn): { title: string; detail: Detail } {
  const titles = new Map<string, SectionId>();
  if (t) for (const id of SECTIONS) titles.set(t(sectionKey(id)).toLowerCase(), id);
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((l) => !/^\s*```/.test(l));
  let title = "";
  const parts = new Map<SectionId, string[]>();
  const loose: string[] = [];
  let cur = loose;
  for (const line of lines) {
    const tm = /^\s*(?:#{1,4}\s*)?\**TITLE\**\s*[:：]\s*(.+)$/i.exec(line);
    if (tm && !title && !parts.size) {
      title = cut(tm[1].replace(/[*`#]/g, "").replace(/^["“「]+|["”」]+$/g, "").trim(), 80);
      continue;
    }
    // "## [tasks]", also "## Tasks:", "## [tasks] 任务进展" and the language's own "## 任务进展".
    const head = /^\s*#{1,4}\s*(.+?)\s*$/.exec(line);
    if (head) {
      const name = (/^\[\s*([a-z]+)\s*\]/i.exec(head[1])?.[1] ?? head[1].replace(/[*:：]/g, "").trim()).toLowerCase();
      const id = (SECTIONS as readonly string[]).includes(name) ? (name as SectionId) : titles.get(name);
      if (id) {
        cur = parts.get(id) ?? [];
        parts.set(id, cur);
        continue;
      }
    }
    cur.push(line);
  }
  const detail: Detail = {};
  for (const id of SECTIONS) {
    const md = (parts.get(id) ?? []).join("\n").trim();
    if (md) detail[id] = md;
  }
  if (!parts.size && loose.join("\n").trim()) detail.summary = loose.join("\n").trim();
  return { title, detail };
}

/** A digest reply: the text without code fences, not longer than a digest should be. */
const cleanDigest = (reply: string, max: number) =>
  cut(
    reply
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .filter((l) => !/^\s*```/.test(l))
      .join("\n")
      .trim(),
    max,
  );

// ---------------------------------------------------------------- digests without AI

/** The top-level points of a section: its bullets, or its paragraphs' first lines. */
function points(md: string): string[] {
  const bullets = md
    .split("\n")
    .filter((l) => /^[-*+]\s+\S/.test(l))
    .map((l) => l.replace(/^[-*+]\s+/, "").trim());
  if (bullets.length) return bullets;
  return md
    .split(/\n\s*\n/)
    .map((p) => p.trim().split("\n")[0].trim())
    .filter(Boolean);
}

/** An edition shortened by rule: its counts, then each section's first points. */
export function ruleDigest(e: Edition, t: TFn): string {
  const out: string[] = [`- ${countsText(e.counts, t)}`];
  for (const id of sectionsOf(e.detail, e.reader)) {
    // Old plans are out of date, small edits are no history, and a summary made without AI is the counts again.
    if (id === "next" || id === "updated" || (id === "summary" && !e.ai)) continue;
    const list = points(e.detail[id] ?? "");
    if (!list.length) continue;
    const shown = list
      .slice(0, 2)
      .map((l) => cut(l, 120))
      .join("; ");
    out.push(`- **${t(sectionKey(id))}**: ${shown}${list.length > 2 ? ` ${t("report.m.more", { n: list.length - 2 })}` : ""}`);
  }
  return out.join("\n");
}

/** Several digests as one, by rule: each period's first points; the newest are kept when it gets long. */
function ruleMerge(old: Edition[], t: TFn, fmtDate: (d: Date) => string): string {
  const lines: string[] = [];
  for (const e of old) {
    const list = points(e.digest);
    if (e.merged) lines.push(...list.map((l) => `- ${l}`));
    else if (list.length)
      lines.push(
        `- **${periodText(e, t, fmtDate)}**: ${list
          .slice(0, 2)
          .map((l) => cut(l, 110))
          .join("; ")}`,
      );
  }
  return lines.slice(-8).join("\n");
}

// ---------------------------------------------------------------- the report as Markdown

/** The whole report as Markdown (for "Copy as Markdown"): `editions` oldest first, the last one in full. */
export function reportMarkdown(project: Project, editions: Edition[]): string {
  const newest = editions[editions.length - 1];
  if (!newest) return "";
  const { t, fmtDate } = langTools(newest.lang);
  const earlier = editions.slice(0, -1).reverse();
  const goal = (project.question ?? "").trim();
  return [
    `# ${t("report.docTitle", { name: project.name })}`,
    goal ? `> ${goal.replace(/\n+/g, "\n> ")}` : "",
    `## ${t("report.thisPeriod")}: ${editionTitle(newest, t)}`,
    `*${periodText(newest, t, fmtDate)} · ${countsText(newest.counts, t)}*`,
    sectionsMarkdown(newest.detail, newest.reader, t, "###") || newest.digest.trim(),
    earlier.length ? `## ${t("report.earlier")}` : "",
    ...earlier.map((e) => `### ${periodText(e, t, fmtDate)} · ${editionTitle(e, t)}\n\n${e.digest.trim() || ruleDigest(e, t)}`),
    "---",
    `${fmtDate(new Date(newest.createdAt))} · ${t("report.madeWith")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// ---------------------------------------------------------------- making and deleting an edition

export type Step = "gather" | "write" | "digest" | "save";

/** One run of "make a report": lets the caller stop it before anything is saved. */
export interface Job {
  cancelled: boolean;
  run: AiRun | null;
}

export const newJob = (): Job => ({ cancelled: false, run: null });

export function cancelJob(job: Job) {
  job.cancelled = true;
  job.run?.cancel();
}

/** What a run throws when it was cancelled, when there is nothing new, when AI wrote nothing,
 *  and when the report changed (on another computer) while the draft was open. */
export const CANCELLED = new Error("cancelled");
export const NOTHING_NEW = new Error("nothing new");
export const EMPTY_REPLY = new Error("empty reply");
export const STALE = new Error("the report changed meanwhile");

async function ask(job: Job, system: string, content: string, onText?: (full: string) => void): Promise<string> {
  if (job.cancelled) throw CANCELLED;
  const run = runAi({ messages: [{ role: "user", content }], system, onDelta: onText ? (full) => onText(full) : undefined });
  job.run = run;
  try {
    const text = await run.promise;
    if (job.cancelled) throw CANCELLED;
    return text;
  } catch (e) {
    throw job.cancelled ? CANCELLED : e;
  } finally {
    job.run = null;
  }
}

export async function loadManuscripts(pid: string): Promise<Manuscript[]> {
  try {
    return (await api.recordsList(msDir(pid))).map(toManuscript);
  } catch {
    return [];
  }
}

/** An edition that is not saved yet: with AI the user reads and edits it first. */
export interface Draft {
  /** The newest edition when it was made ("" = none): saving refuses when that changed. */
  prevId: string;
  /** The moment the material was gathered: later changes belong to the next report. */
  to: string;
  reader: Reader;
  lang: Lang;
  ai: boolean;
  title: string;
  detail: Detail;
  counts: Counts;
  seen: Record<string, string>;
  goal: string;
}

export interface DraftInput {
  project: Project;
  cards: Card[];
  pages: NotePage[];
  papers: PaperMeta[];
  doc: ReportDoc;
  reader: Reader;
  lang: Lang;
  /** Let AI write the sections. */
  useAi: boolean;
  /** A meeting type's shown name in the report's language. */
  kindName: (kind: string, t: TFn) => string;
  onStep: (s: Step) => void;
  /** AI's text so far, while it writes. */
  onText?: (title: string, detail: Detail) => void;
  job: Job;
}

/** Gather what is new and write this period's edition. Nothing is saved. */
export async function draftEdition(input: DraftInput): Promise<Draft> {
  const { project, doc, reader, lang, useAi, job } = input;
  const { t, fmtDate } = langTools(lang);
  input.onStep("gather");
  const stamp = new Date();
  const prev = doc.editions.length ? doc.editions[doc.editions.length - 1] : null;
  const manuscripts = await loadManuscripts(project.id);
  const material = gather({ project, cards: input.cards, pages: input.pages, papers: input.papers, manuscripts, prev, reader, t, kindName: (kind) => input.kindName(kind, t) });
  if (!material.total) throw NOTHING_NEW;
  if (job.cancelled) throw CANCELLED;

  input.onStep("write");
  let title = prev ? t("report.auto.title", { from: fmtDate(new Date(prev.to)), to: fmtDate(stamp) }) : t("report.auto.titleFirst", { date: fmtDate(stamp) });
  let detail = material.sections;
  if (useAi) {
    // The short "Also updated" lines are made by rule and added to what AI writes.
    // A section this reader's report has no place for (a funder's has no problems) is dropped.
    const allowed = READER_SECTIONS[reader];
    const withUpdated = (d: Detail): Detail => {
      const out: Detail = {};
      for (const id of allowed) if (id !== "updated" && d[id]) out[id] = d[id];
      if (material.sections.updated) out.updated = material.sections.updated;
      return out;
    };
    const reply = parseSections(
      await ask(job, writeSystem(lang, reader), `${WRITE_HEAD}\n\n${material.text}`, (full) => {
        const part = parseSections(full);
        input.onText?.(part.title, withUpdated(part.detail));
      }),
    );
    detail = withUpdated(reply.detail);
    if (!Object.keys(detail).some((id) => id !== "updated")) throw EMPTY_REPLY;
    if (reply.title) title = reply.title;
  }
  return {
    prevId: prev?.id ?? "",
    to: stamp.toISOString(),
    reader,
    lang,
    ai: useAi,
    title,
    detail,
    counts: material.counts,
    seen: material.seen,
    goal: (project.question ?? "").trim(),
  };
}

export interface SaveInput {
  project: Project;
  doc: ReportDoc;
  /** The draft, with the title and sections as the user left them. */
  draft: Draft;
  /** The HTML document for these editions (oldest first, the last one in full). */
  render: (editions: Edition[]) => string;
  onStep: (s: Step) => void;
  job: Job;
}

/**
 * Make the draft the newest edition: shorten the edition before it, merge the oldest when there
 * are too many, save. Nothing is written before the last step, so a cancelled or failed run
 * leaves the stored report as it was.
 */
export async function saveEdition({ project, doc, draft, render, onStep, job }: SaveInput): Promise<ReportDoc> {
  const { t, fmtDate } = langTools(draft.lang);
  let editions = doc.editions.map((e) => ({ ...e }));
  const last = editions.length ? editions[editions.length - 1] : null;
  if ((last?.id ?? "") !== draft.prevId) throw STALE;

  onStep("digest");
  if (last && !last.digest.trim()) {
    // Small edits are no history: the digest is made from the other sections.
    const rest: Detail = { ...last.detail };
    delete rest.updated;
    const full = sectionsMarkdown(rest, last.reader, t);
    const written = draft.ai && full ? cleanDigest(await ask(job, digestSystem(draft.lang), `${DIGEST_HEAD}\n\n${cut(full, 14_000)}`), 1600) : "";
    last.digest = written || ruleDigest(last, t);
  }
  const day = dayOf(draft.to);
  const taken = new Set(editions.map((e) => e.file));
  let file = `report-${day}.html`;
  for (let n = 2; taken.has(file) && n < 100; n++) file = `report-${day}-${n}.html`;
  editions.push({
    id: newId("re"),
    createdAt: draft.to,
    from: last?.to ?? "",
    to: draft.to,
    title: draft.title.trim(),
    detail: draft.detail,
    digest: "",
    counts: draft.counts,
    ai: draft.ai,
    reader: draft.reader,
    lang: draft.lang,
    file,
    seen: draft.seen,
    goal: draft.goal,
  });

  // Too many earlier editions: the oldest become one.
  const earlier = editions.slice(0, -1);
  if (earlier.length > MAX_EARLIER) {
    const n = earlier.length - MAX_EARLIER + 1;
    const old = earlier.slice(0, n);
    const newestOld = old[old.length - 1];
    const source = old.map((e) => `### ${periodText(e, t, fmtDate)}\n${e.digest.trim() || ruleDigest(e, t)}`).join("\n\n");
    const written = draft.ai ? cleanDigest(await ask(job, mergeSystem(draft.lang), `${MERGE_HEAD}\n\n${cut(source, 14_000)}`), 2200) : "";
    const merged: Edition = {
      id: newId("re"),
      createdAt: newestOld.createdAt,
      from: old[0].from,
      to: newestOld.to,
      title: "",
      detail: {},
      digest: written || ruleMerge(old, t, fmtDate),
      counts: old.reduce<Counts>(
        (s, e) => ({
          tasks: s.tasks + e.counts.tasks,
          done: s.done + e.counts.done,
          experiments: s.experiments + e.counts.experiments,
          meetings: s.meetings + e.counts.meetings,
          papers: s.papers + e.counts.papers,
          notes: s.notes + e.counts.notes,
          updated: s.updated + e.counts.updated,
        }),
        NO_COUNTS,
      ),
      ai: old.some((e) => e.ai) || !!written,
      reader: newestOld.reader,
      lang: draft.lang,
      file: "",
      seen: newestOld.seen,
      goal: newestOld.goal,
      merged: old.reduce((s, e) => s + (e.merged ?? 1), 0),
    };
    editions = [merged, ...editions.slice(n)];
  }
  if (job.cancelled) throw CANCELLED;

  onStep("save");
  const next: ReportDoc = { v: 1, reader: draft.reader, editions };
  const html = render(editions);
  await api.reportWrite(project.id, REPORT_JSON, JSON.stringify(next, null, 2));
  await api.reportWrite(project.id, REPORT_HTML, html);
  await api.reportWrite(project.id, file, html);
  return next;
}

/** Delete the newest edition: the one before it is "This period" again, in full. */
export async function deleteNewest(pid: string, doc: ReportDoc, render: (editions: Edition[]) => string): Promise<ReportDoc> {
  const gone = doc.editions[doc.editions.length - 1];
  if (!gone) return doc;
  const next: ReportDoc = { ...doc, editions: doc.editions.slice(0, -1) };
  await api.reportWrite(pid, REPORT_JSON, JSON.stringify(next, null, 2));
  if (next.editions.length) await api.reportWrite(pid, REPORT_HTML, render(next.editions));
  else await api.reportDelete(pid, REPORT_HTML);
  if (gone.file) await api.reportDelete(pid, gone.file).catch(() => {});
  return next;
}

/** Make sure a report file in the data folder holds this HTML (before it is opened outside Kero). */
export async function ensureFile(pid: string, name: string, html: string): Promise<void> {
  if ((await api.reportRead(pid, name)) !== html) await api.reportWrite(pid, name, html);
}
