import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, CalendarClock, ExternalLink, History, Lightbulb, Link2, Loader2, Sparkles, Target, Trash2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { daysUntil } from "../../lib/records";
import { ymd } from "../../lib/dates";
import type { Card, PaperMeta, Project, SearchHit } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { TagInput } from "../../components/TagInput";
import { PaperPicker } from "../../components/PaperPicker";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { AiDraftModal } from "../../components/AiDraftModal";

export type ProjectTab = "overview" | "board" | "papers" | "ideas";

const TABS: { id: ProjectTab; label: TKey; icon: typeof Target }[] = [
  { id: "overview", label: "proj.tab.overview", icon: Target },
  { id: "board", label: "proj.tab.board", icon: CalendarClock },
  { id: "papers", label: "proj.tab.papers", icon: BookOpen },
  { id: "ideas", label: "proj.tab.ideas", icon: Lightbulb },
];

/** All papers the project uses: linked to the project, or to one of its cards. */
export function projectPaperIds(project: Project, cards: Card[]): string[] {
  const ids = new Set(project.papers ?? []);
  for (const c of cards) for (const p of c.papers) ids.add(p);
  return [...ids];
}

export function ProjectTabsBar({ tab, onTab, counts }: { tab: ProjectTab; onTab: (t: ProjectTab) => void; counts: Partial<Record<ProjectTab, number>> }) {
  const { t } = useI18n();
  return (
    <nav className="proj-tabs">
      {TABS.map(({ id, label, icon: Icon }) => (
        <button key={id} className={tab === id ? "on" : ""} onClick={() => onTab(id)}>
          <Icon size={14} /> {t(label)}
          {counts[id] ? <em>{counts[id]}</em> : null}
        </button>
      ))}
    </nav>
  );
}

const strip = (s: string) => s.replace(/[\u0001\u0002]/g, "");

function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/g);
  return (
    <span className="muted small">
      {parts.map((p, i) => (p.startsWith("\u0001") ? <mark key={i}>{strip(p)}</mark> : <span key={i}>{p}</span>))}
    </span>
  );
}

/** Past work related to the project: journal, papers, other projects. */
async function relatedHits(project: Project, limit = 12): Promise<SearchHit[]> {
  const terms = (project.keywords?.length ? project.keywords : [project.name]).filter((k) => k.trim()).slice(0, 5);
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const term of terms) {
    let hits: SearchHit[] = [];
    try {
      hits = await api.search(term);
    } catch {
      continue;
    }
    for (const h of hits) {
      const own = (h.kind === "project" && h.key === project.id) || (h.kind === "card" && h.key.startsWith(`${project.id}/`));
      if (own || seen.has(h.path)) continue;
      seen.add(h.path);
      out.push(h);
    }
  }
  return out.slice(0, limit);
}

const KIND_LABEL: Record<SearchHit["kind"], TKey> = {
  journal: "kind.journal",
  weekly: "kind.weekly",
  paper: "kind.paper",
  "paper-notes": "kind.paperNotes",
  "paper-annotations": "kind.paperHighlights",
  project: "kind.project",
  card: "kind.card",
  submission: "kind.submission",
};

// ---------------------------------------------------------------- overview

export function ProjectOverview({
  project,
  cards,
  papers,
  onSave,
  onOpenHit,
  onTab,
}: {
  project: Project;
  cards: Card[];
  papers: PaperMeta[];
  onSave: (p: Project) => void;
  onOpenHit: (h: SearchHit) => void;
  onTab: (t: ProjectTab) => void;
}) {
  const { t, fmt } = useI18n();
  const [related, setRelated] = useState<SearchHit[] | null>(null);
  const doneCol = project.columns[project.columns.length - 1]?.id;
  const firstCol = project.columns[0]?.id;
  const done = cards.filter((c) => c.column === doneCol).length;
  const doing = cards.filter((c) => c.column !== doneCol && c.column !== firstCol).length;
  const pct = cards.length ? Math.round((done / cards.length) * 100) : 0;
  const open = cards.filter((c) => c.column !== doneCol);
  const overdue = open.filter((c) => c.due && (daysUntil(c.due) ?? 0) < 0).length;
  const upcoming = open
    .filter((c) => c.due)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 5);
  const ids = projectPaperIds(project, cards);
  const linked = papers.filter((p) => ids.includes(p.id));
  const byStatus = (s: string) => linked.filter((p) => p.status === s).length;
  const kwKey = (project.keywords ?? []).join("|") + project.name;

  useEffect(() => {
    let alive = true;
    setRelated(null);
    relatedHits(project).then((h) => alive && setRelated(h));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, kwKey]);

  return (
    <div className="proj-pane">
      <section className="card proj-question">
        <h3>
          <Target size={15} /> {t("proj.question")}
        </h3>
        <textarea
          key={`q-${project.id}`}
          defaultValue={project.question ?? ""}
          placeholder={t("proj.questionPh")}
          onBlur={(e) => e.target.value !== (project.question ?? "") && onSave({ ...project, question: e.target.value })}
        />
        <div className="proj-keywords">
          <span className="muted small">{t("proj.keywords")}</span>
          <TagInput values={project.keywords ?? []} onChange={(keywords) => onSave({ ...project, keywords })} placeholder={t("proj.keywordsPh")} />
        </div>
      </section>

      <div className="proj-stats">
        <section className="card">
          <h3>{t("proj.progress")}</h3>
          <div className="proj-big">
            {pct}
            <small>%</small>
          </div>
          <div className="proj-bar">
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="muted small">{t("proj.progressDetail", { done, doing, total: cards.length })}</p>
          {overdue > 0 && <p className="small overdue-text">{t("proj.overdue", { n: overdue })}</p>}
          <button className="link small" onClick={() => onTab("board")}>
            {t("proj.openBoard")}
          </button>
        </section>
        <section className="card">
          <h3>{t("proj.tab.papers")}</h3>
          <div className="proj-big">{linked.length}</div>
          <p className="muted small">{t("proj.paperDetail", { read: byStatus("read"), reading: byStatus("reading"), unread: byStatus("unread") })}</p>
          <button className="link small" onClick={() => onTab("papers")}>
            {t("proj.managePapers")}
          </button>
        </section>
        <section className="card">
          <h3>{t("proj.upcoming")}</h3>
          {upcoming.length === 0 ? (
            <p className="muted small">{t("proj.noUpcoming")}</p>
          ) : (
            <ul className="proj-upcoming">
              {upcoming.map((c) => {
                const d = daysUntil(c.due) ?? 0;
                return (
                  <li key={c.id}>
                    <span className={`due ${d < 0 ? "overdue" : d <= 2 ? "soon" : ""}`}>{fmt.monthDay(new Date(`${c.due}T00:00`))}</span>
                    <span>{c.title}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <h3>
          <History size={15} /> {t("proj.related")}
        </h3>
        <p className="muted small">{t("proj.relatedHint")}</p>
        {related === null ? (
          <p className="muted small">
            <Loader2 size={13} className="spin" /> {t("common.loading")}
          </p>
        ) : related.length === 0 ? (
          <p className="muted small">{t("proj.relatedNone")}</p>
        ) : (
          <ul className="proj-related">
            {related.map((h) => (
              <li key={h.path}>
                <button onClick={() => onOpenHit(h)}>
                  <span className="chip">{t(KIND_LABEL[h.kind])}</span>
                  <b>{h.title}</b>
                  <Snippet text={h.snippet} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- papers

export function ProjectPapers({
  project,
  cards,
  papers,
  onSave,
  onOpenPaper,
}: {
  project: Project;
  cards: Card[];
  papers: PaperMeta[];
  onSave: (p: Project) => void;
  onOpenPaper: (id: string) => void;
}) {
  const { t } = useI18n();
  const ids = projectPaperIds(project, cards);
  const own = new Set(project.papers ?? []);
  const rows = ids
    .map((id) => papers.find((p) => p.id === id))
    .filter((p): p is PaperMeta => !!p)
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  const statusKey = (s: string): TKey => (s === "read" ? "lib.status.read" : s === "reading" ? "lib.status.reading" : "lib.status.unread");

  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <BookOpen size={15} /> {t("proj.papersTitle")}
          </h3>
          <PaperPicker papers={papers} exclude={ids} onPick={(id) => onSave({ ...project, papers: [...(project.papers ?? []), id] })} />
        </div>
        <p className="muted small">{t("proj.papersHint")}</p>
        {rows.length === 0 ? (
          <p className="muted small">{t("proj.papersNone")}</p>
        ) : (
          <ul className="proj-papers">
            {rows.map((p) => {
              const fromCards = cards.filter((c) => c.papers.includes(p.id));
              return (
                <li key={p.id}>
                  <div className="proj-paper-main">
                    <b>{p.title}</b>
                    <span className="muted small">
                      {[p.authors.slice(0, 3).join(", ") + (p.authors.length > 3 ? " et al." : ""), p.year, p.venue].filter(Boolean).join(" · ")}
                    </span>
                    <span className="proj-paper-tags">
                      <span className={`status-pill ${p.status}`}>{t(statusKey(p.status))}</span>
                      {fromCards.map((c) => (
                        <span key={c.id} className="chip">
                          <Link2 size={10} /> {c.title}
                        </span>
                      ))}
                    </span>
                  </div>
                  <button className="icon-btn" title={t("common.open")} onClick={() => onOpenPaper(p.id)}>
                    <ExternalLink size={15} />
                  </button>
                  {own.has(p.id) && (
                    <button
                      className="icon-btn"
                      title={t("common.remove")}
                      onClick={() => onSave({ ...project, papers: (project.papers ?? []).filter((x) => x !== p.id) })}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- ideas / brainstorming

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

async function buildContext(project: Project, cards: Card[], papers: PaperMeta[], notes: string, others: Project[]): Promise<string> {
  const lines: string[] = [];
  lines.push(`# Project: ${project.name}`);
  if (project.question) lines.push(`Research question / direction: ${project.question}`);
  if (project.description) lines.push(`Description: ${project.description}`);
  if (project.keywords?.length) lines.push(`Keywords: ${project.keywords.join(", ")}`);

  lines.push("", "## Board (progress)");
  for (const col of project.columns) {
    const list = cards.filter((c) => c.column === col.id);
    if (!list.length) continue;
    lines.push(`### ${col.name}`);
    for (const c of list.slice(0, 25)) {
      lines.push(`- ${c.title}${c.due ? ` (due ${c.due})` : ""}${c.body.trim() ? ` — ${cut(c.body.trim().replace(/\s+/g, " "), 200)}` : ""}`);
    }
  }

  const ids = projectPaperIds(project, cards).slice(0, 15);
  const linked = papers.filter((p) => ids.includes(p.id));
  if (linked.length) {
    lines.push("", "## Linked papers");
    const notesList = await Promise.all(linked.map((p) => api.paperNotesRead(p.id).catch(() => null)));
    linked.forEach((p, i) => {
      lines.push(`### ${p.title} (${[p.authors.slice(0, 3).join(", "), p.year, p.venue].filter(Boolean).join(", ")}) [${p.status}] id=${p.id}`);
      if (p.abstract) lines.push(`Abstract: ${cut(p.abstract.replace(/\s+/g, " "), 500)}`);
      const n = notesList[i];
      if (n && n.trim()) lines.push(`My notes: ${cut(n.trim().replace(/\s+/g, " "), 700)}`);
    });
  }

  if (notes.trim()) lines.push("", "## My research notes so far", cut(notes.trim(), 3500));

  const related = await relatedHits(project, 12);
  if (related.length) {
    lines.push("", "## Related past work found in Kero (journal, papers, other projects)");
    for (const h of related) lines.push(`- [${h.kind}] ${h.title}: ${cut(strip(h.snippet).replace(/\s+/g, " "), 220)}`);
  }

  const rest = others.filter((o) => o.id !== project.id).slice(0, 10);
  if (rest.length) {
    lines.push("", "## My other projects");
    for (const o of rest) lines.push(`- ${o.name}${o.archived ? " (archived)" : ""}${o.question || o.description ? `: ${cut(o.question || o.description, 160)}` : ""}`);
  }
  return cut(lines.join("\n"), 22000);
}

export function ProjectIdeas({
  project,
  cards,
  papers,
  projects,
  aiReady,
  onOpenSettings,
}: {
  project: Project;
  cards: Card[];
  papers: PaperMeta[];
  projects: Project[];
  aiReady: boolean;
  onOpenSettings: () => void;
}) {
  const { t } = useI18n();
  const [notes, setNotes] = useState<string | null>(null);
  const [docKey, setDocKey] = useState(0);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [ai, setAi] = useState<"brainstorm" | "connect" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef("");

  useEffect(() => {
    let alive = true;
    setNotes(null);
    api
      .projectNotesRead(project.id)
      .then((n) => {
        if (!alive) return;
        latest.current = n;
        setNotes(n);
        setDocKey((k) => k + 1);
      })
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [project.id]);

  const save = useCallback(
    (text: string) => {
      latest.current = text;
      setSaving("saving");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        api
          .projectNotesWrite(project.id, latest.current)
          .then(() => setSaving("saved"))
          .catch((e) => setError(errorText(e)));
      }, 700);
    },
    [project.id],
  );

  // Flush pending edits when leaving the tab or project.
  useEffect(
    () => () => {
      if (timer.current) {
        window.clearTimeout(timer.current);
        void api.projectNotesWrite(project.id, latest.current).catch(() => {});
      }
    },
    [project.id],
  );

  const append = (title: string, text: string) => {
    const next = `${latest.current.trimEnd()}${latest.current.trim() ? "\n\n" : ""}## ${ymd(new Date())} · ${title}\n\n${text.trim()}\n`;
    setNotes(next);
    setDocKey((k) => k + 1);
    save(next);
    setAi(null);
  };

  const prompts = useMemo(
    () => ({
      brainstorm: { title: t("proj.ai.brainstorm"), prompt: t("proj.ai.brainstormPrompt") },
      connect: { title: t("proj.ai.connect"), prompt: t("proj.ai.connectPrompt") },
    }),
    [t],
  );

  return (
    <div className="proj-pane proj-ideas">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <Lightbulb size={15} /> {t("proj.ideasTitle")}
          </h3>
          <span className="muted small">{saving === "saving" ? t("save.saving") : saving === "saved" ? t("save.saved") : ""}</span>
        </div>
        <p className="muted small">{t("proj.ideasHint")}</p>
        <div className="inline-row">
          <button className="btn" onClick={() => setAi("brainstorm")} disabled={!aiReady}>
            <Sparkles size={14} /> {t("proj.ai.brainstorm")}
          </button>
          <button className="btn" onClick={() => setAi("connect")} disabled={!aiReady}>
            <History size={14} /> {t("proj.ai.connect")}
          </button>
          {!aiReady && (
            <button className="link small" onClick={onOpenSettings}>
              {t("ai.needKey")}
            </button>
          )}
        </div>
        {error && <div className="banner error pre">{error}</div>}
        {notes === null ? (
          <p className="muted small">
            <Loader2 size={13} className="spin" /> {t("common.loading")}
          </p>
        ) : (
          <div className="proj-notes">
            <MarkdownEditor docKey={`${project.id}-${docKey}`} value={notes} onChange={save} placeholder={t("proj.ideasPh")} />
          </div>
        )}
      </section>
      {ai && (
        <AiDraftModal
          title={prompts[ai].title}
          build={async () => ({
            prompt: prompts[ai].prompt,
            context: await buildContext(project, cards, papers, latest.current, projects),
            tools: true,
          })}
          actions={[
            { label: t("proj.ai.append"), primary: true, onClick: (text) => append(prompts[ai].title, text) },
            { label: t("common.copy"), onClick: (text) => void navigator.clipboard?.writeText(text) },
          ]}
          onClose={() => setAi(null)}
        />
      )}
    </div>
  );
}
