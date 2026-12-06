import { useEffect, useState } from "react";
import { BookOpen, CalendarClock, CalendarDays, CalendarRange, Code2, ExternalLink, FileText, FlaskConical, Github, History, Lightbulb, Link2, Loader2, NotebookText, Receipt, ScrollText, Target, Trash2, Users } from "lucide-react";
import { commits as repoCommits, repoMeta, type Commit, type RepoMeta } from "../../lib/repo";
import { api } from "../../lib/api";
import { daysUntil } from "../../lib/records";
import { openKeroHref } from "../../lib/notebook";
import { EXPENSES_DIR, isPending, moneyList, toExpense, totals as expenseTotals, type Expense } from "../../lib/expenses";
import type { Card, NotePage, PaperMeta, Project, SearchHit } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { TagInput } from "../../components/TagInput";
import { PaperPicker } from "../../components/PaperPicker";
import { StoryBoard } from "./StoryBoard";
import { DefenseQA } from "./DefenseQA";
import { EXP_LABEL } from "./ProjectNotebook";
import { kindLabel } from "./MeetingForm";
import { meetingsOf, openActions, useMeetingKinds } from "../../lib/meetings";

export type ProjectTab = "overview" | "notebook" | "board" | "timeline" | "experiments" | "meetings" | "manuscripts" | "papers" | "code" | "share" | "report";

const TABS: { id: ProjectTab; label: TKey; icon: typeof Target }[] = [
  { id: "overview", label: "proj.tab.overview", icon: Target },
  { id: "notebook", label: "proj.tab.notebook", icon: NotebookText },
  { id: "board", label: "proj.tab.board", icon: CalendarClock },
  { id: "timeline", label: "proj.tab.timeline", icon: CalendarRange },
  { id: "experiments", label: "proj.tab.experiments", icon: FlaskConical },
  { id: "meetings", label: "proj.tab.meetings", icon: CalendarDays },
  { id: "manuscripts", label: "proj.tab.manuscripts", icon: FileText },
  { id: "papers", label: "proj.tab.papers", icon: BookOpen },
  { id: "code", label: "proj.tab.code", icon: Code2 },
  { id: "share", label: "collab.tab", icon: Users },
  { id: "report", label: "report.tab", icon: ScrollText },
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
  page: "kind.page",
  idea: "kind.idea",
  review: "kind.review",
  manuscript: "kind.manuscript",
};

// ---------------------------------------------------------------- overview

export function ProjectOverview({
  project,
  cards,
  papers,
  pages,
  aiReady,
  onSave,
  onPatch,
  onOpenHit,
  onTab,
  onOpenPage,
  onCreatePage,
  storyFocus,
}: {
  project: Project;
  cards: Card[];
  papers: PaperMeta[];
  pages: NotePage[];
  aiReady: boolean;
  onSave: (p: Project) => void;
  /** Change some fields of the latest saved project (safe for quick successive edits). */
  onPatch: (patch: Partial<Project>) => void;
  onOpenHit: (h: SearchHit) => void;
  onTab: (t: ProjectTab) => void;
  onOpenPage: (id: string) => void;
  /** A new notebook page (from the story's "link a new note"). */
  onCreatePage: (title: string) => Promise<NotePage>;
  /** Select this story box. */
  storyFocus?: { id: string; n: number } | null;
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

      <StoryBoard
        project={project}
        pages={pages}
        papers={papers}
        aiReady={aiReady}
        onSave={(story) => onPatch({ story })}
        onOpenPage={onOpenPage}
        onOpenPaper={(id) => onOpenHit({ kind: "paper", key: id, title: "", path: "", snippet: "" })}
        onCreatePage={onCreatePage}
        focusNode={storyFocus}
      />

      <div className="ov-pair">
        <ExperimentsCard pages={pages} onTab={onTab} onOpenPage={onOpenPage} />
        <MeetingsCard pages={pages} onTab={onTab} onOpenPage={onOpenPage} />
      </div>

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
        <RepoCard project={project} onTab={onTab} />
        <ExpenseCard project={project} />
      </div>

      <DefenseQA project={project} pages={pages} aiReady={aiReady} onSave={(defense) => onPatch({ defense })} />

      <section className="card">
        <div className="subsection-head">
          <h3>
            <Lightbulb size={15} /> {t("proj.ideaPages")}
          </h3>
          <button className="link small" onClick={() => onTab("notebook")}>
            {t("proj.openNotebook")}
          </button>
        </div>
        {(() => {
          const ideaPages = pages.filter((p) => p.type === "page" && p.status);
          if (!ideaPages.length) return <p className="muted small">{t("proj.ideaPagesNone")}</p>;
          return (
            <div className="proj-ideas-grid">
              {(["idea", "active", "verified", "dropped"] as const).map((st) => {
                const list = ideaPages.filter((p) => p.status === st);
                if (!list.length) return null;
                return (
                  <div key={st} className="proj-idea-col">
                    <span className={`page-dot ${st}`} /> <b className="small">{t(`nb.status.${st}` as TKey)}</b>
                    {list.map((p) => (
                      <button key={p.id} className="proj-idea-item" onClick={() => onOpenPage(p.id)}>
                        {p.icon || "💡"} {p.title || t("nb.untitled")}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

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

// ---------------------------------------------------------------- experiments & meetings cards

function ExperimentsCard({ pages, onTab, onOpenPage }: { pages: NotePage[]; onTab: (t: ProjectTab) => void; onOpenPage: (id: string) => void }) {
  const { t } = useI18n();
  const exps = pages.filter((p) => p.type === "experiment" && p.exp);
  const count = (st: string) => exps.filter((p) => p.exp!.status === st).length;
  const recent = [...exps].sort((a, b) => (b.exp!.date || b.createdAt).localeCompare(a.exp!.date || a.createdAt)).slice(0, 5);
  return (
    <section className="card ov-card">
      <div className="subsection-head">
        <h3>
          <FlaskConical size={15} /> {t("proj.tab.experiments")}
        </h3>
        <span className="spacer" />
        <button className="link small" onClick={() => onTab("experiments")}>
          {t("ov.all")}
        </button>
      </div>
      <div className="ov-counts">
        {(["planned", "running", "done", "failed"] as const).map((st) => (
          <span key={st} className={`exp-pill ${st}`}>
            {t(EXP_LABEL[st])} <b>{count(st)}</b>
          </span>
        ))}
      </div>
      {recent.length === 0 ? (
        <p className="muted small">{t("ov.noExperiments")}</p>
      ) : (
        <ul className="ov-list">
          {recent.map((p) => (
            <li key={p.id}>
              <button onClick={() => onOpenPage(p.id)}>
                <i className={`exp-dot ${p.exp!.status}`} />
                <span className="grow">
                  <b>{p.title || t("nb.untitled")}</b>
                  {(p.exp!.conclusion || p.exp!.result) && <em>{(p.exp!.conclusion || p.exp!.result).slice(0, 80)}</em>}
                </span>
                <span className="muted small">{p.exp!.date.slice(5)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MeetingsCard({ pages, onTab, onOpenPage }: { pages: NotePage[]; onTab: (t: ProjectTab) => void; onOpenPage: (id: string) => void }) {
  const { t, fmt } = useI18n();
  const [kinds] = useMeetingKinds();
  const meetings = meetingsOf(pages);
  const actions = openActions(pages);
  const today = new Date().toISOString().slice(0, 10);
  const next = meetings
    .map((p) => p.meet!.next)
    .filter((d) => d && d >= today)
    .sort()[0];
  return (
    <section className="card ov-card">
      <div className="subsection-head">
        <h3>
          <CalendarDays size={15} /> {t("proj.tab.meetings")}
        </h3>
        <span className="spacer" />
        <button className="link small" onClick={() => onTab("meetings")}>
          {t("ov.all")}
        </button>
      </div>
      <div className="ov-counts">
        {next && <span className="meet-next-chip">{t("meet.nextOn", { date: fmt.monthDay(new Date(`${next}T00:00`)) })}</span>}
        <span className={`chip ${actions.length ? "warn" : ""}`}>{t("ov.openActions", { n: actions.length })}</span>
      </div>
      {meetings.length === 0 ? (
        <p className="muted small">{t("ov.noMeetings")}</p>
      ) : (
        <ul className="ov-list">
          {meetings.slice(0, 4).map((p) => (
            <li key={p.id}>
              <button onClick={() => onOpenPage(p.id)}>
                <span className="ov-date">{p.meet!.date.slice(5)}</span>
                <span className="grow">
                  <b>{p.title || t("nb.untitled")}</b>
                  <em>{[kindLabel(p.meet!.kind, kinds, t), p.meet!.decisions.replace(/\s+/g, " ").slice(0, 60)].filter(Boolean).join(" · ")}</em>
                </span>
                {p.meet!.actions.some((a) => !a.done) && <span className="badge">{p.meet!.actions.filter((a) => !a.done).length}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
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

/** Overview card: the project's code repository (or a button to connect one). */
function RepoCard({ project, onTab }: { project: Project; onTab: (t: ProjectTab) => void }) {
  const { t } = useI18n();
  const [meta, setMeta] = useState<RepoMeta | null>(null);
  const [last, setLast] = useState<Commit | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!project.repo) return;
    let alive = true;
    setError(false);
    Promise.all([repoMeta(project.repo), repoCommits(project.repo, false, 5)])
      .then(([m, c]) => {
        if (!alive) return;
        setMeta(m);
        setLast(c[0] ?? null);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [project.repo]);
  return (
    <section className="card">
      <h3>
        <Github size={15} /> {t("code.cardTitle")}
      </h3>
      {!project.repo ? (
        <>
          <p className="muted small">{t("code.cardEmpty")}</p>
          <button className="btn small" onClick={() => onTab("code")}>
            <Link2 size={13} /> {t("code.connectTitle")}
          </button>
        </>
      ) : (
        <>
          <div className="proj-repo-name mono">{project.repo}</div>
          {error && <p className="muted small">{t("code.loadFailed")}</p>}
          {last && (
            <p className="small">
              <span className="mono muted">{last.short}</span> {last.message.split("\n")[0]}
            </p>
          )}
          {meta && <p className="muted small">{t("code.cardFacts", { issues: meta.openIssues, branch: meta.defaultBranch })}</p>}
          <button className="link small" onClick={() => onTab("code")}>
            {t("code.openCode")}
          </button>
        </>
      )}
    </section>
  );
}

/** What the project has spent and what is still to be reimbursed (Reimbursements). */
function ExpenseCard({ project }: { project: Project }) {
  const { t, lang } = useI18n();
  const [list, setList] = useState<Expense[] | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .recordsList(EXPENSES_DIR)
      .then((rs) => alive && setList(rs.map(toExpense).filter((e) => e.project === project.id)))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [project.id]);
  if (!list || !list.length) return null;
  const all = expenseTotals(list);
  const owed = expenseTotals(list.filter(isPending));
  const first = list[0].currency;
  return (
    <section className="card">
      <h3>
        <Receipt size={15} /> {t("exp.projCard")}
      </h3>
      <div className="big-num small-big">{moneyList(all, "total", lang, first)}</div>
      <p className="muted small">{t("exp.projCardFacts", { n: list.length, owed: moneyList(owed, "pending", lang, first) })}</p>
      <button className="link small" onClick={() => openKeroHref(`kero://expense/project:${project.id}`)}>
        {t("exp.projCardOpen")}
      </button>
    </section>
  );
}
