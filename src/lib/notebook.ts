import type { ActionItem, Experiment, ExperimentStatus, Idea, IdeaStatus, Meeting, NotePage, PageStatus, RecordFile } from "./types";

export const pagesDir = (pid: string) => `projects/${pid}/pages`;
export const assetsDir = (pid: string) => `projects/${pid}/assets`;
export const IDEAS_DIR = "ideas";
export const IDEA_ASSETS = "ideas/assets";
export const REVIEWS_DIR = "reviews";

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) ? v : d);
const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const PAGE_STATUSES: PageStatus[] = ["", "idea", "active", "verified", "dropped"];
export const EXP_STATUSES: ExperimentStatus[] = ["planned", "running", "done", "failed"];
export const IDEA_STATUSES: IdeaStatus[] = ["spark", "think", "testing", "promoted", "shelved"];

export function emptyExperiment(date: string): Experiment {
  return { goal: "", status: "planned", date, params: {}, data: "", commit: "", result: "", conclusion: "" };
}

function toExperiment(v: unknown): Experiment | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const params: Record<string, string> = {};
  if (o.params && typeof o.params === "object") {
    for (const [k, val] of Object.entries(o.params as Record<string, unknown>)) params[k] = str(val);
  }
  const status = EXP_STATUSES.includes(o.status as ExperimentStatus) ? (o.status as ExperimentStatus) : "planned";
  return {
    goal: str(o.goal),
    status,
    date: str(o.date),
    ...(str(o.end) ? { end: str(o.end) } : {}),
    params,
    data: str(o.data),
    commit: str(o.commit),
    result: str(o.result),
    conclusion: str(o.conclusion),
  };
}

export function emptyMeeting(date: string, kind = "group"): Meeting {
  return { date, start: "", end: "", kind, attendees: [], place: "", agenda: "", decisions: "", actions: [], next: "", event: "" };
}

export const MEETING_KINDS = ["group", "advisor", "collab", "other"] as const;

export const newActionId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function toMeeting(v: unknown): Meeting | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const actions: ActionItem[] = (Array.isArray(o.actions) ? o.actions : [])
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({ id: str(x.id) || newActionId(), text: str(x.text), owner: str(x.owner), due: str(x.due), done: !!x.done, card: str(x.card) }));
  return {
    date: str(o.date),
    start: str(o.start),
    end: str(o.end),
    kind: str(o.kind) || "group",
    attendees: strArr(o.attendees),
    place: str(o.place),
    agenda: str(o.agenda),
    decisions: str(o.decisions),
    actions,
    next: str(o.next),
    event: str(o.event),
  };
}

const FOLDER_SORTS = ["manual", "name", "updated", "date"] as const;

export function toPage(r: RecordFile): NotePage {
  const m = r.meta;
  const type = m.type === "experiment" ? "experiment" : m.type === "meeting" ? "meeting" : m.type === "folder" ? "folder" : "page";
  return {
    id: r.id,
    title: str(m.title),
    parent: str(m.parent),
    order: num(m.order, 0),
    icon: str(m.icon),
    status: PAGE_STATUSES.includes(m.status as PageStatus) ? (m.status as PageStatus) : "",
    type,
    section: str(m.section) || undefined,
    sort: FOLDER_SORTS.includes(m.sort as (typeof FOLDER_SORTS)[number]) ? (m.sort as NotePage["sort"]) : undefined,
    exp: type === "experiment" ? toExperiment(m.exp) ?? emptyExperiment("") : undefined,
    meet: type === "meeting" ? toMeeting(m.meet) ?? emptyMeeting("") : undefined,
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromPage(p: NotePage): RecordFile {
  const { id, body, exp, meet, ...rest } = p;
  const meta: Record<string, unknown> = { ...rest, updatedAt: new Date().toISOString() };
  if (p.type === "experiment" && exp) meta.exp = exp;
  if (p.type === "meeting" && meet) meta.meet = meet;
  for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k];
  return { id, body, meta };
}

export function toIdea(r: RecordFile): Idea {
  const m = r.meta;
  return {
    id: r.id,
    title: str(m.title),
    status: IDEA_STATUSES.includes(m.status as IdeaStatus) ? (m.status as IdeaStatus) : "spark",
    tags: strArr(m.tags),
    papers: strArr(m.papers),
    promotedTo: str(m.promotedTo),
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromIdea(i: Idea): RecordFile {
  const { id, body, ...meta } = i;
  return { id, body, meta: { ...meta, updatedAt: new Date().toISOString() } };
}

// ---------------------------------------------------------------- tree

export interface TreeNode {
  page: NotePage;
  depth: number;
  children: TreeNode[];
}

export function buildTree(pages: NotePage[]): TreeNode[] {
  const ids = new Set(pages.map((p) => p.id));
  const byParent = new Map<string, NotePage[]>();
  for (const p of pages) {
    const parent = p.parent && ids.has(p.parent) && p.parent !== p.id ? p.parent : "";
    const list = byParent.get(parent) ?? [];
    list.push(p);
    byParent.set(parent, list);
  }
  const seen = new Set<string>();
  const make = (parent: string, depth: number): TreeNode[] =>
    (byParent.get(parent) ?? [])
      .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
      .filter((p) => !seen.has(p.id) && (seen.add(p.id), true))
      .map((p) => ({ page: p, depth, children: make(p.id, depth + 1) }));
  return make("", 0);
}

export function flatten(nodes: TreeNode[], collapsed: Set<string>): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (ns: TreeNode[]) => {
    for (const n of ns) {
      out.push(n);
      if (!collapsed.has(n.page.id)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** The page and all its descendants. */
export function descendants(pages: NotePage[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const p of pages) if (p.parent === out[i] && !out.includes(p.id)) out.push(p.id);
  return out;
}

// ---------------------------------------------------------------- links

export const paperLink = (id: string, page?: number, highlight?: string) =>
  `kero://paper/${id}${page || highlight ? `#${[page ? `page=${page}` : "", highlight ? `h=${highlight}` : ""].filter(Boolean).join("&")}` : ""}`;
export const pageLink = (pid: string, pageId: string) => `kero://page/${pid}/${pageId}`;
export const journalLink = (date: string) => `kero://journal/${date}`;
export const cardLink = (pid: string, cid: string) => `kero://card/${pid}/${cid}`;
export const ideaLink = (id: string) => `kero://idea/${id}`;

export interface KeroLink {
  kind: "paper" | "page" | "journal" | "weekly" | "card" | "idea" | "project" | "review" | "submission" | "graph" | "expense" | "course" | "manuscript";
  key: string;
  page?: number;
  highlight?: string;
  /** A version of a project paper (kero://manuscript/<pid>/<mid>#v=3). */
  version?: number;
  /** A question on that version. */
  question?: string;
}

export function parseKeroLink(href: string): KeroLink | null {
  const m = href.match(/^kero:\/\/(paper|page|journal|weekly|card|idea|project|review|submission|graph|expense|course|manuscript)\/([^#?]+)(?:#(.*))?$/);
  if (!m) return null;
  const link: KeroLink = { kind: m[1] as KeroLink["kind"], key: decodeURIComponent(m[2]) };
  if (m[3]) {
    const q = new URLSearchParams(m[3]);
    const p = Number(q.get("page"));
    if (p > 0) link.page = p;
    if (q.get("h")) link.highlight = q.get("h") ?? undefined;
    const v = Number(q.get("v"));
    if (v > 0) link.version = v;
    if (q.get("q")) link.question = q.get("q") ?? undefined;
  }
  return link;
}

/** Ids of pages this markdown links to. */
export function linkedPageIds(md: string, pid: string): string[] {
  const re = new RegExp(`kero://page/${pid}/([A-Za-z0-9-]+)`, "g");
  return [...md.matchAll(re)].map((m) => m[1]);
}

export function linkedPaperIds(md: string): string[] {
  return [...new Set([...md.matchAll(/kero:\/\/paper\/([A-Za-z0-9-]+)/g)].map((m) => m[1]))];
}

/** Escape text for use inside a markdown link label. */
export const mdLabel = (s: string) => s.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim() || "link";

/** Ask the app shell to open a kero:// link (from places that don't get an onOpenLink prop). */
export function openKeroHref(href: string) {
  window.dispatchEvent(new CustomEvent("kero-open", { detail: href }));
}
