// What the phone's search shows: the hits of the full-text index, plus things
// the index does not cover but the phone already has in memory (to-dos,
// expenses, and ideas / submissions / projects by title in case the index has
// not caught up yet).
import type { Lang, TFn, TKey } from "../../i18n";
import { money, type Expense } from "../../lib/expenses";
import type { SearchHit } from "../../lib/types";
import type { DueItem, MobileData } from "../data";

export type Group = "journal" | "ideas" | "papers" | "projects" | "submissions" | "todo" | "expenses";
export const GROUPS: Group[] = ["journal", "ideas", "papers", "projects", "submissions", "todo", "expenses"];

/** What a result opens. */
export type Target =
  | { type: "doc"; kind: SearchHit["kind"]; key: string }
  | { type: "due"; item: DueItem }
  | { type: "expense"; expense: Expense };

export interface Result {
  id: string;
  group: Group;
  /** The name of its kind ("Journal", "Task"…). */
  kind: TKey;
  title: string;
  /** Text around the match, the match between \u0001 and \u0002 (as the index returns it). */
  snippet: string;
  target: Target;
}

const OPEN = "\u0001";
const CLOSE = "\u0002";

export const KIND_LABEL: Record<SearchHit["kind"], TKey> = {
  journal: "kind.journal",
  weekly: "kind.weekly",
  paper: "kind.paper",
  "paper-notes": "kind.paperNotes",
  "paper-annotations": "kind.paperHighlights",
  project: "kind.project",
  card: "kind.card",
  submission: "kind.submission",
  page: "kind.page",
  idea: "kind.idea",
  review: "kind.review",
  manuscript: "kind.manuscript",
};

const KIND_GROUP: Record<SearchHit["kind"], Group> = {
  journal: "journal",
  weekly: "journal",
  review: "journal",
  paper: "papers",
  "paper-notes": "papers",
  "paper-annotations": "papers",
  project: "projects",
  card: "projects",
  page: "projects",
  manuscript: "projects",
  idea: "ideas",
  submission: "submissions",
};

/** The whole text with the first match of `q` marked (for titles). */
export function markIn(text: string, q: string): string {
  const term = q.trim().toLowerCase().split(/\s+/)[0] ?? "";
  const i = term ? text.toLowerCase().indexOf(term) : -1;
  if (i < 0) return text;
  return `${text.slice(0, i)}${OPEN}${text.slice(i, i + term.length)}${CLOSE}${text.slice(i + term.length)}`;
}

/** A piece of `text` around the first match of `term` (lower case), the match marked; null when it is not in it. */
function around(text: string, term: string): string | null {
  const i = text.toLowerCase().indexOf(term);
  if (i < 0) return null;
  const from = Math.max(0, i - 24);
  const to = Math.min(text.length, i + term.length + 60);
  const s = `${from > 0 ? "…" : ""}${text.slice(from, i)}${OPEN}${text.slice(i, i + term.length)}${CLOSE}${text.slice(i + term.length, to)}${to < text.length ? "…" : ""}`;
  return s.replace(/\s+/g, " ");
}

/**
 * Does every word of the query appear in the title or the other texts? Returns the
 * line to show under the title: around the match, or `fallback` when only the title matched.
 */
function matchText(terms: string[], title: string, rest: string[], fallback: string): string | null {
  const hay = [title, ...rest].join("\n").toLowerCase();
  if (!terms.every((x) => hay.includes(x))) return null;
  for (const term of terms) {
    for (const r of rest) {
      const s = around(r, term);
      if (s) return s;
    }
  }
  return fallback;
}

const firstLine = (s: string) =>
  s
    .replace(/^---\n[\s\S]*?\n---\n?/, "")
    .split("\n")
    .map((l) => l.replace(/^[#>\-*\s]+/, "").trim())
    .find((l) => l)
    ?.slice(0, 90) ?? "";

/** Index hits first, then what was found in memory (without what the index already found). */
export function buildResults(query: string, hits: SearchHit[], data: MobileData, expenses: Expense[], ctx: { t: TFn; lang: Lang }): Result[] {
  const { t, lang } = ctx;
  const out: Result[] = [];
  const have = new Set<string>();
  for (const h of hits) {
    const group = KIND_GROUP[h.kind];
    if (!group) continue;
    have.add(`${h.kind}:${h.key}`);
    out.push({ id: `${h.kind}:${h.path}`, group, kind: KIND_LABEL[h.kind], title: h.title || h.key, snippet: h.snippet, target: { type: "doc", kind: h.kind, key: h.key } });
  }

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return out;
  const doc = (kind: SearchHit["kind"], key: string, title: string, snippet: string) => {
    if (have.has(`${kind}:${key}`)) return;
    have.add(`${kind}:${key}`);
    out.push({ id: `local:${kind}:${key}`, group: KIND_GROUP[kind], kind: KIND_LABEL[kind], title, snippet, target: { type: "doc", kind, key } });
  };

  for (const i of data.ideas) {
    const s = matchText(terms, i.title, [i.body, i.tags.join(" ")], firstLine(i.body));
    if (s !== null) doc("idea", i.id, i.title || firstLine(i.body) || t("nb.untitled"), s);
  }
  for (const s of data.submissions) {
    const line = matchText(terms, s.title, [s.venue, s.coauthors.join(", "), s.body], s.venue);
    if (line !== null) doc("submission", s.id, s.title || s.venue || t("nb.untitled"), line);
  }
  for (const p of data.projects) {
    const line = matchText(terms, p.name, [p.description, p.question ?? "", (p.keywords ?? []).join(" ")], p.description.slice(0, 90));
    if (line !== null) doc("project", p.id, p.name, line);
  }
  for (const d of data.due) {
    // Submissions are searched above; a task opens as the task itself.
    if (d.kind === "submission") continue;
    const line = matchText(terms, d.title, [d.sub], [d.sub, d.due].filter(Boolean).join(" · "));
    if (line === null) continue;
    if (d.kind === "card" && d.ref.projectId && d.ref.cardId) doc("card", `${d.ref.projectId}/${d.ref.cardId}`, d.title, line);
    else out.push({ id: `due:${d.key}`, group: "todo", kind: `m.kind.${d.kind}` as TKey, title: d.title, snippet: line, target: { type: "due", item: d } });
  }
  for (const e of expenses) {
    const title = e.title || e.vendor || t("nb.untitled");
    const fallback = [e.title ? e.vendor : "", e.date, money(e.amount, e.currency, lang)].filter(Boolean).join(" · ");
    const line = matchText(terms, title, [e.vendor, e.items.map((x) => x.name).join(", "), e.fund, e.claim, e.notes], fallback);
    if (line !== null) out.push({ id: `expense:${e.id}`, group: "expenses", kind: "k.mod.expenses", title, snippet: line, target: { type: "expense", expense: e } });
  }
  return out;
}
