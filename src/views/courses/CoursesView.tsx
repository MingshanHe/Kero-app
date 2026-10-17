import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  BookOpen,
  CalendarPlus,
  CalendarRange,
  ClipboardList,
  ExternalLink,
  FileUp,
  GraduationCap,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  classEvents,
  COURSE_COLORS,
  COURSES_DIR,
  courseFilesDir,
  coursePagesDir,
  courseTasksDir,
  emptyCourse,
  fileSize,
  fromCourse,
  fromCoursePage,
  fromTask,
  nextSession,
  sessions,
  TASK_KINDS,
  TASK_STATUSES,
  toCourse,
  toCoursePage,
  toTask,
  type Course,
  type CoursePage,
  type CourseSlot,
  type CourseTask,
  type Textbook,
} from "../../lib/courses";
import { daysUntil, newId, today } from "../../lib/records";
import { fromYmd } from "../../lib/dates";
import { openKeroHref, parseKeroLink } from "../../lib/notebook";
import type { AppInfo, JumpTarget, PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { PaneResizer } from "../../components/PaneResizer";
import { PaperPicker } from "../../components/PaperPicker";
import { AddToCalendar } from "../../components/AddToCalendar";
import { AiDraftModal } from "../../components/AiDraftModal";
import { CourseNotes } from "./CourseNotes";
import { BookViewer } from "./BookViewer";
import { DateField } from "../../components/DateField";

type Tab = "overview" | "notes" | "books" | "tasks" | "papers";
const TIMETABLE = "__timetable";

export function CoursesView({ info, jump }: { info: AppInfo; jump: JumpTarget | null }) {
  const { t } = useI18n();
  const [courses, setCourses] = useState<Course[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [archived, setArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [pages, setPages] = useState<CoursePage[]>([]);
  const [tasks, setTasks] = useState<CourseTask[]>([]);
  const [allTasks, setAllTasks] = useState<Record<string, CourseTask[]>>({});
  const [pageId, setPageId] = useState<string | null>(null);
  const [book, setBook] = useState<{ file: string; page?: number; nonce: number } | null>(null);
  const [menu, setMenu] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      const list = (await api.recordsList(COURSES_DIR)).map(toCourse);
      setCourses(list);
      const entries = await Promise.all(list.map(async (c) => [c.id, (await api.recordsList(courseTasksDir(c.id)).catch(() => [])).map(toTask)] as const));
      setAllTasks(Object.fromEntries(entries));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    api.libraryList().then(setPapers).catch(() => {});
  }, [load]);

  const course = courses.find((c) => c.id === selectedId) ?? null;

  // Pages and tasks of the open course.
  useEffect(() => {
    if (!course) return;
    let alive = true;
    setPages([]);
    setTasks([]);
    api.recordsList(coursePagesDir(course.id)).then((r) => alive && setPages(r.map(toCoursePage))).catch(() => {});
    api.recordsList(courseTasksDir(course.id)).then((r) => alive && setTasks(r.map(toTask))).catch(() => {});
    return () => {
      alive = false;
    };
  }, [course?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!course) return;
    setAllTasks((m) => ({ ...m, [course.id]: tasks }));
  }, [tasks]); // eslint-disable-line react-hooks/exhaustive-deps

  // Links: kero://course/<id>[/book/<file>#page=N | /page/<pageId>]
  const openCourseKey = useCallback((key: string, page?: number) => {
    const [id, kind, rest] = key.split("/");
    setSelectedId(id);
    setBook(null);
    if (kind === "book" && rest) {
      setTab("books");
      setBook({ file: rest, page, nonce: Date.now() });
    } else if (kind === "page" && rest) {
      setTab("notes");
      setPageId(rest);
    } else setTab("overview");
  }, []);

  useEffect(() => {
    if (jump?.kind !== "course") return;
    const [key, frag] = jump.key.split("#");
    const page = Number(new URLSearchParams(frag ?? "").get("page")) || undefined;
    openCourseKey(key, page);
  }, [jump, openCourseKey]);

  const onLink = (href: string) => {
    const l = parseKeroLink(href);
    if (l?.kind === "course" && l.key.split("/")[0] === course?.id) openCourseKey(l.key, l.page);
    else openKeroHref(href);
  };

  const save = useCallback(async (c: Course, debounce = false) => {
    setCourses((list) => list.map((x) => (x.id === c.id ? c : x)));
    const write = async () => {
      try {
        await api.recordSave(COURSES_DIR, fromCourse(c));
      } catch (e) {
        setError(errorText(e));
      }
    };
    window.clearTimeout(saveTimer.current);
    if (debounce) saveTimer.current = window.setTimeout(() => void write(), 600);
    else await write();
  }, []);

  const create = async () => {
    const c = { ...emptyCourse(newId("co"), COURSE_COLORS[courses.length % COURSE_COLORS.length]), name: t("course.newName") };
    await api.recordSave(COURSES_DIR, fromCourse(c)).catch((e) => setError(errorText(e)));
    setCourses((l) => [...l, c]);
    setSelectedId(c.id);
    setTab("overview");
  };

  const remove = async (c: Course) => {
    setMenu(false);
    if (!(await api.confirm(t("course.deleteConfirm", { name: c.name || t("course.untitled") })))) return;
    try {
      await api.recordDelete(COURSES_DIR, c.id);
      setCourses((l) => l.filter((x) => x.id !== c.id));
      setSelectedId(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const shown = courses.filter((c) => c.archived === archived).sort((a, b) => a.name.localeCompare(b.name));
  const archivedCount = courses.filter((c) => c.archived).length;

  return (
    <div className="courses">
      <aside className="courses-side">
        <div className="side-top" data-tauri-drag-region />
        <div className="courses-side-head">
          <h3>
            <GraduationCap size={16} /> {t("nav.courses")}
          </h3>
          <span className="spacer" />
          <button className="icon-btn" title={t("course.new")} onClick={() => void create()}>
            <Plus size={16} />
          </button>
        </div>
        <button className={`course-item tt-link ${selectedId === TIMETABLE ? "on" : ""}`} onClick={() => setSelectedId(TIMETABLE)}>
          <LayoutGrid size={14} /> {t("course.timetable")}
        </button>
        <div className="courses-list">
          {shown.map((c) => {
            const next = nextSession(c);
            const due = (allTasks[c.id] ?? []).filter((x) => x.status !== "graded" && x.status !== "submitted" && x.due && (daysUntil(x.due) ?? 99) <= 7).length;
            return (
              <button key={c.id} className={`course-item ${c.id === selectedId ? "on" : ""}`} onClick={() => (setSelectedId(c.id), setBook(null))}>
                <i style={{ background: c.color }} />
                <span className="grow">
                  <span className="course-item-name">{c.name || t("course.untitled")}</span>
                  <em>{next ? `${t("course.nextShort")} ${next.date.slice(5).replace("-", "/")} ${next.slot.start}` : c.term || c.code}</em>
                </span>
                {due > 0 && <span className="badge">{due}</span>}
              </button>
            );
          })}
          {loaded && shown.length === 0 && <p className="muted small pad">{archived ? t("course.noArchived") : t("course.none")}</p>}
        </div>
        {(archivedCount > 0 || archived) && (
          <button className="btn subtle small courses-archived" onClick={() => setArchived((a) => !a)}>
            <Archive size={13} /> {archived ? t("course.showActive") : t("course.showArchived", { n: archivedCount })}
          </button>
        )}
      </aside>
      <PaneResizer id="courses-side" />
      <section className="courses-main">
        {error && (
          <div className="banner error board-banner">
            <span className="grow">{error}</span>
            <button className="icon-btn" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        {selectedId === TIMETABLE ? (
          <Timetable courses={courses.filter((c) => !c.archived)} onOpen={(id) => (setSelectedId(id), setTab("overview"))} />
        ) : course && book && course.books.some((b) => b.file === book.file) ? (
          <BookViewer
            key={book.file}
            course={course}
            book={course.books.find((b) => b.file === book.file)!}
            initialPage={book.page ? { page: book.page, nonce: book.nonce } : null}
            onBack={() => setBook(null)}
            onPage={(page) => {
              const cur = courses.find((c) => c.id === course.id);
              if (cur) void save({ ...cur, books: cur.books.map((b) => (b.file === book.file ? { ...b, page } : b)) }, true);
            }}
          />
        ) : course ? (
          <>
            <header className="course-head" data-tauri-drag-region>
              <i className="course-dot" style={{ background: course.color }} />
              <div className="course-title">
                <h1>{course.name || t("course.untitled")}</h1>
                <span className="muted small">{[course.code, course.teacher, course.term].filter(Boolean).join(" · ")}</span>
              </div>
              <span className="spacer" />
              <div className="menu-wrap">
                <button className="icon-btn" onClick={() => setMenu((m) => !m)}>
                  <MoreHorizontal size={18} />
                </button>
                {menu && (
                  <div className="menu" onMouseLeave={() => setMenu(false)}>
                    <button onClick={() => (setMenu(false), void save({ ...course, archived: !course.archived }))}>{course.archived ? t("course.unarchive") : t("course.archive")}</button>
                    <button className="danger" onClick={() => void remove(course)}>
                      {t("course.delete")}
                    </button>
                  </div>
                )}
              </div>
            </header>
            <nav className="proj-tabs">
              {(
                [
                  ["overview", "course.tab.overview", CalendarRange],
                  ["notes", "course.tab.notes", NotebookPen],
                  ["books", "course.tab.books", BookOpen],
                  ["tasks", "course.tab.tasks", ClipboardList],
                  ["papers", "course.tab.papers", GraduationCap],
                ] as [Tab, TKey, typeof BookOpen][]
              ).map(([id, label, Icon]) => (
                <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
                  <Icon size={14} /> {t(label)}
                  {id === "notes" && pages.length > 0 && <em>{pages.length}</em>}
                  {id === "books" && course.books.length > 0 && <em>{course.books.length}</em>}
                  {id === "tasks" && tasks.length > 0 && <em>{tasks.length}</em>}
                  {id === "papers" && course.papers.length > 0 && <em>{course.papers.length}</em>}
                </button>
              ))}
            </nav>
            {tab === "overview" && (
              <CourseOverview key={course.id} course={course} pages={pages} tasks={tasks} info={info} onSave={(c) => void save(c, true)} onTab={setTab} onPages={setPages} onOpenPage={(id) => (setTab("notes"), setPageId(id))} />
            )}
            {tab === "notes" && (
              <CourseNotes course={course} pages={pages} dataDir={info.dataDir ?? ""} selected={pageId} onSelect={setPageId} onPages={setPages} onLink={onLink} />
            )}
            {tab === "books" && <CourseBooks course={course} onSave={(c) => void save(c)} onOpen={(file) => setBook({ file, nonce: Date.now() })} onError={setError} />}
            {tab === "tasks" && <CourseTasks course={course} tasks={tasks} info={info} onTasks={setTasks} onError={setError} />}
            {tab === "papers" && <CoursePapers course={course} papers={papers} onSave={(c) => void save(c)} />}
          </>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">🎓</div>
            <h2>{t("course.emptyTitle")}</h2>
            <p className="muted">{t("course.emptyDesc")}</p>
            <button className="btn primary" onClick={() => void create()}>
              <Plus size={15} /> {t("course.new")}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- overview

const WEEKDAYS: TKey[] = ["course.wd.1", "course.wd.2", "course.wd.3", "course.wd.4", "course.wd.5", "course.wd.6", "course.wd.7"];

function CourseOverview({
  course,
  pages,
  tasks,
  info,
  onSave,
  onTab,
  onPages,
  onOpenPage,
}: {
  course: Course;
  pages: CoursePage[];
  tasks: CourseTask[];
  info: AppInfo;
  onSave: (c: Course) => void;
  onTab: (t: Tab) => void;
  onPages: (p: CoursePage[]) => void;
  onOpenPage: (id: string) => void;
}) {
  const { t, fmt } = useI18n();
  const [c, setC] = useState(course);
  const [calBusy, setCalBusy] = useState(false);
  const [calMsg, setCalMsg] = useState<string | null>(null);
  const [calMenu, setCalMenu] = useState(false);
  const [ai, setAi] = useState<"outline" | "quiz" | null>(null);
  const set = (patch: Partial<Course>) => {
    const next = { ...c, ...patch };
    setC(next);
    onSave(next);
  };
  const setSlot = (i: number, patch: Partial<CourseSlot>) => set({ slots: c.slots.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  const list = sessions(c);
  const next = nextSession(c);
  const noted = list.filter((s) => pages.some((p) => p.date === s.date && p.body.trim())).length;
  const past = list.filter((s) => s.date <= today()).length;
  const upcoming = tasks
    .filter((x) => x.status !== "graded" && x.status !== "submitted")
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))
    .slice(0, 4);

  const addToCalendar = async (account: string) => {
    setCalMenu(false);
    setCalBusy(true);
    setCalMsg(null);
    try {
      const evs = classEvents(c, account);
      for (const e of evs) await api.calendarCreateEvent(e);
      setCalMsg(t("course.calDone", { n: evs.length }));
    } catch (e) {
      setCalMsg(errorText(e));
    } finally {
      setCalBusy(false);
    }
  };

  const notesContext = () =>
    [`Course: ${c.name} ${c.code}`, c.body ? `About the course:\n${c.body}` : "", ...[...pages].sort((a, b) => (a.date || "9").localeCompare(b.date || "9")).map((p) => `## ${p.title} ${p.date}\n${p.body}`)]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 60000);

  return (
    <div className="proj-pane course-overview">
      <div className="course-cards">
        <section className="card">
          <h3>{t("course.next")}</h3>
          {next ? (
            <div className="course-next">
              <div className="course-next-date">
                {fmt.monthDay(fromYmd(next.date))} {fmt.weekdayShort(fromYmd(next.date))}
              </div>
              <div>
                {next.slot.start}–{next.slot.end} {next.slot.room && <span className="muted">· {next.slot.room}</span>}
              </div>
              <div className="muted small">{t("course.lecture", { n: next.n })}</div>
            </div>
          ) : (
            <p className="muted small">{list.length ? t("course.ended") : t("course.noSessions")}</p>
          )}
          {list.length > 0 && (
            <div className="course-progress">
              <div className="bar">
                <span style={{ width: `${Math.round((past / list.length) * 100)}%` }} />
              </div>
              <span className="muted small">{t("course.progress", { past, total: list.length, noted })}</span>
            </div>
          )}
          <div className="inline-row">
            <button className="btn small" onClick={() => onTab("notes")}>
              <NotebookPen size={13} /> {t("course.tab.notes")}
            </button>
            {info.accounts.length > 0 && c.slots.length > 0 && c.startDate && c.endDate && (
              <div className="menu-wrap">
                <button className="btn small ghost" disabled={calBusy} onClick={() => (info.accounts.length === 1 ? void addToCalendar(info.accounts[0].email) : setCalMenu((m) => !m))}>
                  {calBusy ? <Loader2 size={13} className="spin" /> : <CalendarPlus size={13} />} {t("course.addCal")}
                </button>
                {calMenu && (
                  <div className="menu" onMouseLeave={() => setCalMenu(false)}>
                    {info.accounts.map((a) => (
                      <button key={a.email} onClick={() => void addToCalendar(a.email)}>
                        {a.email}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {calMsg && <p className="muted small">{calMsg}</p>}
        </section>
        <section className="card">
          <div className="subsection-head">
            <h3>{t("course.tab.tasks")}</h3>
            <span className="spacer" />
            <button className="link small" onClick={() => onTab("tasks")}>
              {t("common.open")}
            </button>
          </div>
          {upcoming.length === 0 ? (
            <p className="muted small">{t("course.noTasks")}</p>
          ) : (
            <ul className="course-upcoming">
              {upcoming.map((x) => {
                const n = daysUntil(x.due);
                return (
                  <li key={x.id}>
                    <span className={`task-kind ${x.kind}`}>{t(`course.kind.${x.kind}` as TKey)}</span>
                    <span className="grow">{x.title || t("nb.untitled")}</span>
                    {x.due && <span className={`due ${n !== null && n < 0 ? "overdue" : n !== null && n <= 3 ? "soon" : ""}`}>{fmt.monthDay(fromYmd(x.due))}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="card">
          <h3>
            <Sparkles size={14} /> {t("course.ai")}
          </h3>
          <p className="muted small">{t("course.aiDesc")}</p>
          <div className="inline-row">
            <button className="btn small" disabled={!info.ai.hasKey || !pages.length} onClick={() => setAi("outline")} title={info.ai.hasKey ? "" : t("ai.needKey")}>
              {t("course.aiOutline")}
            </button>
            <button className="btn small" disabled={!info.ai.hasKey || !pages.length} onClick={() => setAi("quiz")} title={info.ai.hasKey ? "" : t("ai.needKey")}>
              {t("course.aiQuiz")}
            </button>
          </div>
        </section>
      </div>

      <section className="card">
        <h3>{t("course.info")}</h3>
        <div className="course-form">
          <label className="field">
            <span>{t("course.name")}</span>
            <input value={c.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("course.code")}</span>
            <input value={c.code} onChange={(e) => set({ code: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("course.teacher")}</span>
            <input value={c.teacher} onChange={(e) => set({ teacher: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("course.term")}</span>
            <input value={c.term} placeholder={t("course.termPh")} onChange={(e) => set({ term: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("course.start")}</span>
            <DateField value={c.startDate} onChange={(v) => set({ startDate: v })} />
          </label>
          <label className="field">
            <span>{t("course.end")}</span>
            <DateField value={c.endDate} onChange={(v) => set({ endDate: v })} />
          </label>
          <label className="field">
            <span>{t("course.credits")}</span>
            <input value={c.credits} onChange={(e) => set({ credits: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("course.url")}</span>
            <div className="meet-place-row">
              <input value={c.url} placeholder="https://" onChange={(e) => set({ url: e.target.value })} />
              {/^https?:\/\//.test(c.url) && (
                <button className="icon-btn" onClick={() => void api.openUrl(c.url)}>
                  <ExternalLink size={14} />
                </button>
              )}
            </div>
          </label>
        </div>
        <div className="course-colors">
          {COURSE_COLORS.map((col) => (
            <button key={col} className={c.color === col ? "on" : ""} style={{ background: col }} onClick={() => set({ color: col })} />
          ))}
        </div>

        <h4 className="course-sub">{t("course.schedule")}</h4>
        {c.slots.map((s, i) => (
          <div key={i} className="course-slot">
            <select value={s.day} onChange={(e) => setSlot(i, { day: Number(e.target.value) })}>
              {WEEKDAYS.map((k, d) => (
                <option key={k} value={d + 1}>
                  {t(k)}
                </option>
              ))}
            </select>
            <input type="time" value={s.start} onChange={(e) => setSlot(i, { start: e.target.value })} />
            <span>–</span>
            <input type="time" value={s.end} onChange={(e) => setSlot(i, { end: e.target.value })} />
            <input className="grow" value={s.room} placeholder={t("course.room")} onChange={(e) => setSlot(i, { room: e.target.value })} />
            <button className="icon-btn" onClick={() => set({ slots: c.slots.filter((_, k) => k !== i) })}>
              <X size={13} />
            </button>
          </div>
        ))}
        <button className="btn tiny ghost" onClick={() => set({ slots: [...c.slots, { day: 1, start: "09:00", end: "10:30", room: "" }] })}>
          <Plus size={12} /> {t("course.addSlot")}
        </button>
        {c.slots.length > 0 && (!c.startDate || !c.endDate) && <p className="muted small">{t("course.datesHint")}</p>}

        <h4 className="course-sub">{t("course.about")}</h4>
        <textarea className="course-about" rows={4} value={c.body} placeholder={t("course.aboutPh")} onChange={(e) => set({ body: e.target.value })} />
      </section>

      {ai && (
        <AiDraftModal
          title={ai === "outline" ? t("course.aiOutline") : t("course.aiQuiz")}
          build={async () => ({ prompt: t(ai === "outline" ? "course.aiOutlinePrompt" : "course.aiQuizPrompt"), context: notesContext() })}
          actions={[
            {
              label: t("course.aiSave"),
              primary: true,
              onClick: (text) => {
                const now = new Date().toISOString();
                const p: CoursePage = { id: newId("cp"), title: `${ai === "outline" ? t("course.aiOutline") : t("course.aiQuiz")} · ${today()}`, date: "", order: 9999, createdAt: now, updatedAt: now, body: text.trim() };
                void api.recordSave(coursePagesDir(course.id), fromCoursePage(p)).then(() => {
                  onPages([...pages, p]);
                  onOpenPage(p.id);
                });
                setAi(null);
              },
            },
            { label: t("common.copy"), onClick: (text) => void navigator.clipboard?.writeText(text) },
          ]}
          onClose={() => setAi(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- textbooks

function CourseBooks({ course, onSave, onOpen, onError }: { course: Course; onSave: (c: Course) => void; onOpen: (file: string) => void; onError: (e: string) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const files = await api.pickPdfs(t("book.pick"), true);
    if (!files.length) return;
    setBusy(true);
    const added: Textbook[] = [];
    try {
      for (const path of files) {
        const [file, size] = await api.fileImport(courseFilesDir(course.id), path);
        const base = path.split(/[\\/]/).pop() ?? file;
        added.push({ file, title: base.replace(/\.pdf$/i, ""), size, page: 1, addedAt: new Date().toISOString() });
      }
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
      if (added.length) onSave({ ...course, books: [...course.books, ...added] });
    }
  };

  const remove = async (b: Textbook) => {
    if (!(await api.confirm(t("book.deleteConfirm", { title: b.title })))) return;
    try {
      await api.assetTrash(courseFilesDir(course.id), b.file);
    } catch (e) {
      onError(errorText(e));
    }
    onSave({ ...course, books: course.books.filter((x) => x.file !== b.file) });
  };

  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <BookOpen size={15} /> {t("course.tab.books")}
          </h3>
          <span className="spacer" />
          <button className="btn small primary" disabled={busy} onClick={() => void add()}>
            {busy ? <Loader2 size={13} className="spin" /> : <FileUp size={13} />} {t("book.add")}
          </button>
        </div>
        <p className="muted small">{t("book.hint")}</p>
        {course.books.length === 0 ? (
          <p className="muted small">{t("book.none")}</p>
        ) : (
          <div className="book-list">
            {course.books.map((b) => (
              <div key={b.file} className="book-row">
                <button className="book-cover" onClick={() => onOpen(b.file)} style={{ borderColor: course.color }}>
                  📘
                </button>
                <div className="grow">
                  <input className="book-title" value={b.title} onChange={(e) => onSave({ ...course, books: course.books.map((x) => (x.file === b.file ? { ...x, title: e.target.value } : x)) })} />
                  <div className="muted small">
                    {fileSize(b.size)} · {t("book.lastPage", { n: b.page || 1 })}
                    {b.size > 95 * 1024 * 1024 && <span className="warn-text"> · {t("book.tooBigToSync")}</span>}
                  </div>
                </div>
                <button className="btn small" onClick={() => onOpen(b.file)}>
                  {t("book.read")}
                </button>
                <button className="icon-btn" title={t("common.delete")} onClick={() => void remove(b)}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- assignments & exams

function CourseTasks({ course, tasks, info, onTasks, onError }: { course: Course; tasks: CourseTask[]; info: AppInfo; onTasks: (t: CourseTask[]) => void; onError: (e: string) => void }) {
  const { t } = useI18n();
  const timers = useRef(new Map<string, number>());
  const ref = useRef(tasks);
  ref.current = tasks;

  const write = (x: CourseTask) => api.recordSave(courseTasksDir(course.id), fromTask(x)).catch((e) => onError(errorText(e)));
  const set = (id: string, patch: Partial<CourseTask>, now = false) => {
    const next = ref.current.map((x) => (x.id === id ? { ...x, ...patch } : x));
    onTasks(next);
    const item = next.find((x) => x.id === id)!;
    window.clearTimeout(timers.current.get(id));
    if (now) void write(item);
    else timers.current.set(id, window.setTimeout(() => void write(item), 600));
  };
  const add = (kind: CourseTask["kind"]) => {
    const now = new Date().toISOString();
    const x: CourseTask = { id: newId("ct"), title: "", kind, due: "", time: "", status: "todo", score: "", weight: "", createdAt: now, updatedAt: now, body: "" };
    onTasks([...ref.current, x]);
    void write(x);
  };
  const remove = async (x: CourseTask) => {
    if (x.title && !(await api.confirm(t("course.deleteTask", { title: x.title })))) return;
    onTasks(ref.current.filter((y) => y.id !== x.id));
    await api.recordDelete(courseTasksDir(course.id), x.id).catch((e) => onError(errorText(e)));
  };

  const sorted = [...tasks].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.createdAt.localeCompare(b.createdAt));
  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <ClipboardList size={15} /> {t("course.tab.tasks")}
          </h3>
          <span className="spacer" />
          <button className="btn small" onClick={() => add("exam")}>
            <Plus size={13} /> {t("course.addExam")}
          </button>
          <button className="btn small primary" onClick={() => add("assignment")}>
            <Plus size={13} /> {t("course.addAssignment")}
          </button>
        </div>
        {sorted.length === 0 ? (
          <p className="muted small">{t("course.noTasks")}</p>
        ) : (
          <div className="exp-table-wrap">
            <table className="exp-table course-tasks">
              <thead>
                <tr>
                  <th>{t("course.kind")}</th>
                  <th>{t("course.taskTitle")}</th>
                  <th>{t("course.due")}</th>
                  <th>{t("course.status")}</th>
                  <th>{t("course.score")}</th>
                  <th>{t("course.weight")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((x) => {
                  const n = daysUntil(x.due);
                  const open = x.status === "todo" || x.status === "doing";
                  return (
                    <tr key={x.id} className={open && n !== null && n < 0 ? "overdue" : ""}>
                      <td>
                        <select value={x.kind} onChange={(e) => set(x.id, { kind: e.target.value as CourseTask["kind"] }, true)}>
                          {TASK_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {t(`course.kind.${k}` as TKey)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input className="grow" value={x.title} placeholder={t("course.taskPh")} onChange={(e) => set(x.id, { title: e.target.value })} />
                      </td>
                      <td className="nowrap">
                        <DateField value={x.due} live={false} onChange={(v) => set(x.id, { due: v }, true)} />
                        <input type="time" value={x.time} onChange={(e) => set(x.id, { time: e.target.value }, true)} />
                      </td>
                      <td>
                        <select value={x.status} onChange={(e) => set(x.id, { status: e.target.value as CourseTask["status"] }, true)}>
                          {TASK_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {t(`course.st.${s}` as TKey)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input className="short" value={x.score} onChange={(e) => set(x.id, { score: e.target.value })} />
                      </td>
                      <td>
                        <input className="short" value={x.weight} placeholder="%" onChange={(e) => set(x.id, { weight: e.target.value })} />
                      </td>
                      <td className="nowrap">
                        {x.due && <AddToCalendar accounts={info.accounts} title={`${course.name}: ${x.title || t(`course.kind.${x.kind}` as TKey)}`} date={x.due} />}
                        <button className="icon-btn" title={t("common.delete")} onClick={() => void remove(x)}>
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- papers

function CoursePapers({ course, papers, onSave }: { course: Course; papers: PaperMeta[]; onSave: (c: Course) => void }) {
  const { t } = useI18n();
  const linked = course.papers.map((id) => papers.find((p) => p.id === id)).filter((p): p is PaperMeta => !!p);
  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <GraduationCap size={15} /> {t("course.tab.papers")}
          </h3>
          <span className="spacer" />
          <PaperPicker papers={papers} exclude={course.papers} onPick={(id) => onSave({ ...course, papers: [...course.papers, id] })} />
        </div>
        {linked.length === 0 ? (
          <p className="muted small">{t("course.noPapers")}</p>
        ) : (
          <ul className="course-papers">
            {linked.map((p) => (
              <li key={p.id}>
                <button className="link" onClick={() => openKeroHref(`kero://paper/${p.id}`)}>
                  {p.title}
                </button>
                <span className="muted small"> {[p.authors.slice(0, 3).join(", "), p.year].filter(Boolean).join(" · ")}</span>
                <button className="icon-btn" title={t("common.remove")} onClick={() => onSave({ ...course, papers: course.papers.filter((x) => x !== p.id) })}>
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- timetable

function Timetable({ courses, onOpen }: { courses: Course[]; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const toMin = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const blocks = useMemo(() => courses.flatMap((c) => c.slots.filter((s) => s.start && s.end).map((s) => ({ c, s, a: toMin(s.start), b: toMin(s.end) }))), [courses]);
  const first = Math.min(8 * 60, ...blocks.map((x) => Math.floor(x.a / 60) * 60));
  const last = Math.max(19 * 60, ...blocks.map((x) => Math.ceil(x.b / 60) * 60));
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first / 60 + i);
  const weekend = blocks.some((x) => x.s.day >= 6);
  const days = weekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
  const hourPx = 52;
  const now = new Date();
  const todayWd = ((now.getDay() + 6) % 7) + 1;

  return (
    <div className="timetable">
      <header className="course-head" data-tauri-drag-region>
        <LayoutGrid size={18} />
        <h1>{t("course.timetable")}</h1>
      </header>
      {blocks.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">🗓</div>
          <p className="muted">{t("course.timetableEmpty")}</p>
        </div>
      ) : (
        <div className="tt-grid" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)` }}>
          <div />
          {days.map((d) => (
            <div key={d} className={`tt-day ${d === todayWd ? "today" : ""}`}>
              {t(WEEKDAYS[d - 1])}
            </div>
          ))}
          <div className="tt-hours" style={{ height: hours.length * hourPx }}>
            {hours.map((h) => (
              <span key={h} style={{ top: (h * 60 - first) * (hourPx / 60) }}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div key={d} className={`tt-col ${d === todayWd ? "today" : ""}`} style={{ height: hours.length * hourPx }}>
              {hours.map((h) => (
                <i key={h} style={{ top: (h * 60 - first) * (hourPx / 60) }} />
              ))}
              {blocks
                .filter((x) => x.s.day === d)
                .map((x, i) => (
                  <button
                    key={`${x.c.id}-${i}`}
                    className="tt-block"
                    style={{ top: (x.a - first) * (hourPx / 60), height: Math.max(22, (x.b - x.a) * (hourPx / 60) - 2), background: x.c.color }}
                    onClick={() => onOpen(x.c.id)}
                    title={`${x.c.name} ${x.s.start}–${x.s.end} ${x.s.room}`}
                  >
                    <b>{x.c.name || x.c.code}</b>
                    <span>
                      {x.s.start}–{x.s.end}
                    </span>
                    {x.s.room && <span>{x.s.room}</span>}
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
