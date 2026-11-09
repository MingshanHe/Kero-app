// Lecture notes: one page per class meeting (made when first opened) plus free pages.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, FilePlus2, Trash2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { bookLink, courseAssetsDir, coursePagesDir, fromCoursePage, sessions, type Course, type CoursePage } from "../../lib/courses";
import { newId } from "../../lib/records";
import { dataPath } from "../../lib/attachments";
import { fromYmd } from "../../lib/dates";
import { useI18n } from "../../i18n";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { PaneResizer } from "../../components/PaneResizer";
import { FocusButton } from "../../components/FocusMode";
import type { Editor } from "@tiptap/react";
import { DateField } from "../../components/DateField";

export function CourseNotes({
  course,
  pages,
  dataDir,
  selected,
  onSelect,
  onPages,
  onLink,
}: {
  course: Course;
  pages: CoursePage[];
  dataDir: string;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onPages: (pages: CoursePage[]) => void;
  onLink: (href: string) => void;
}) {
  const { t, fmt } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [bookMenu, setBookMenu] = useState(false);
  const editor = useRef<Editor | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pendingSave = useRef<CoursePage | null>(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const list = useMemo(() => sessions(course), [course]);
  const byDate = useMemo(() => new Map(pages.filter((p) => p.date).map((p) => [p.date, p])), [pages]);
  const free = pages.filter((p) => !p.date || !list.some((s) => s.date === p.date)).sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
  const page = pages.find((p) => p.id === selected) ?? null;

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const p = pendingSave.current;
    if (!p) return;
    pendingSave.current = null;
    try {
      await api.recordSave(coursePagesDir(course.id), fromCoursePage(p));
    } catch (e) {
      setError(errorText(e));
    }
  }, [course.id]);
  useEffect(() => () => void flush(), [flush]);

  const save = (p: CoursePage, now = false) => {
    onPages(pagesRef.current.map((x) => (x.id === p.id ? p : x)));
    pendingSave.current = p;
    window.clearTimeout(timer.current);
    if (now) void flush();
    else timer.current = window.setTimeout(() => void flush(), 700);
  };

  const create = async (init: Partial<CoursePage>) => {
    await flush();
    const now = new Date().toISOString();
    const p: CoursePage = { id: newId("cp"), title: "", date: "", order: pages.length * 10, createdAt: now, updatedAt: now, body: "", ...init };
    try {
      await api.recordSave(coursePagesDir(course.id), fromCoursePage(p));
      onPages([...pagesRef.current, p]);
      onSelect(p.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openSession = (n: number, date: string) => {
    const existing = byDate.get(date);
    if (existing) {
      void flush();
      onSelect(existing.id);
    } else void create({ title: t("course.lecture", { n }), date });
  };

  const remove = async (p: CoursePage) => {
    if (!(await api.confirm(t("course.deletePage", { title: p.title || t("nb.untitled") })))) return;
    pendingSave.current = null;
    try {
      await api.recordDelete(coursePagesDir(course.id), p.id);
      onPages(pagesRef.current.filter((x) => x.id !== p.id));
      onSelect(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const dayLabel = (d: string) => `${fmt.monthDay(fromYmd(d))} ${fmt.weekdayShort(fromYmd(d))}`;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="course-notes">
      <aside className="course-pages">
        <div className="course-pages-head">
          <span>{t("course.lectures")}</span>
          <span className="spacer" />
          <button className="icon-btn" title={t("course.newPage")} onClick={() => void create({ title: "" })}>
            <FilePlus2 size={15} />
          </button>
        </div>
        <div className="course-pages-list">
          {list.length === 0 && <p className="muted small pad">{t("course.noSessions")}</p>}
          {list.map((s) => {
            const p = byDate.get(s.date);
            const done = !!p?.body.trim();
            return (
              <button key={`${s.date}-${s.slot.start}`} className={`course-page ${p && p.id === selected ? "on" : ""} ${s.date > today ? "future" : ""}`} onClick={() => openSession(s.n, s.date)}>
                <span className="course-page-n">{s.n}</span>
                <span className="grow">
                  {p?.title && p.title !== t("course.lecture", { n: s.n }) ? p.title : t("course.lecture", { n: s.n })}
                  <em>{dayLabel(s.date)}</em>
                </span>
                {done && <Check size={13} className="accent" />}
              </button>
            );
          })}
          {free.length > 0 && <div className="course-pages-sep">{t("course.otherPages")}</div>}
          {free.map((p) => (
            <button key={p.id} className={`course-page ${p.id === selected ? "on" : ""}`} onClick={() => (void flush(), onSelect(p.id))}>
              <span className="course-page-n">📄</span>
              <span className="grow">
                {p.title || t("nb.untitled")}
                {p.date && <em>{dayLabel(p.date)}</em>}
              </span>
            </button>
          ))}
        </div>
      </aside>
      <PaneResizer id="course-pages" />
      <section className="course-page-main">
        {error && <div className="banner error">{error}</div>}
        {page ? (
          <div className="page-editor" key={page.id}>
            <header className="page-head">
              <input className="page-title" value={page.title} placeholder={t("nb.untitled")} onChange={(e) => save({ ...page, title: e.target.value })} />
              <DateField className="course-page-date" value={page.date} onChange={(v) => save({ ...page, date: v }, true)} title={t("course.pageDate")} />
              {course.books.length > 0 && (
                <div className="menu-wrap">
                  <button className="btn small ghost" onClick={() => setBookMenu((m) => !m)} title={t("course.citeBookHint")}>
                    <BookOpen size={13} /> {t("course.citeBook")}
                  </button>
                  {bookMenu && (
                    <div className="menu" onMouseLeave={() => setBookMenu(false)}>
                      {course.books.map((b) => (
                        <button
                          key={b.file}
                          onClick={() => {
                            setBookMenu(false);
                            editor.current?.chain().focus().insertContent(`[${b.title} p.${b.page || 1}](${bookLink(course.id, b.file, b.page || 1)}) `).run();
                          }}
                        >
                          {b.title} <em className="muted">p.{b.page || 1}</em>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <FocusButton />
              <button className="icon-btn" title={t("common.delete")} onClick={() => void remove(page)}>
                <Trash2 size={15} />
              </button>
            </header>
            <div className="page-body">
              <MarkdownEditor
                docKey={page.id}
                value={page.body}
                onChange={(md) => {
                  const cur = pagesRef.current.find((x) => x.id === page.id) ?? page;
                  save({ ...cur, body: md });
                }}
                placeholder={t("course.notesPh")}
                className="nb-editor"
                zoomKey="course"
                assetBase={dataDir ? dataPath(dataDir, `courses/${course.id}`) : undefined}
                attachDir={courseAssetsDir(course.id)}
                mediaButtons="attach"
                onLink={onLink}
                onReady={(ed) => (editor.current = ed)}
              />
            </div>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">📝</div>
            <h2>{t("course.notesEmpty")}</h2>
            <p className="muted">{list.length ? t("course.notesEmptyDesc") : t("course.noSessions")}</p>
            <button className="btn primary" onClick={() => void create({ title: "" })}>
              <FilePlus2 size={15} /> {t("course.newPage")}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
