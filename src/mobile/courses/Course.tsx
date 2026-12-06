// One course: when it meets, its assignments (tick them off, add one) and its
// notes to read.
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { nextSession, TASK_KINDS, type Course, type CoursePage as NotePage, type CourseTask, type TaskKind } from "../../lib/courses";
import { fromYmd } from "../../lib/dates";
import { daysUntil, today } from "../../lib/records";
import { useM } from "../context";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Card, Empty, Field, Item, List, Loading, Note, Page, Sec, Sheet, Tick, toast } from "../ui";
import { dueLabel } from "../widget";
import { addTask, COURSES_KEY, isDone, loadCourses, loadPages, loadTasks, pagesKey, sessionLabel, setTaskDone, tasksKey } from "./model";

const isYmd = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

export function CoursePage({ id }: { id: string }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const { data, loading } = useLoad(COURSES_KEY, loadCourses);
  const pages = useLoad(pagesKey(id), () => loadPages(id));
  const c = data?.find((x) => x.id === id);
  if (!c) return <Page title={t("k.mod.courses")}>{!data && loading ? <Loading /> : <Empty title={t("k.courses.gone")} />}</Page>;
  const next = nextSession(c);
  const meta = [c.code, c.teacher, c.term].filter(Boolean).join(" · ");
  const slots = [...c.slots].sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  const noteTitle = (p: NotePage) => p.title || (isYmd(p.date) ? fmt.monthDay(fromYmd(p.date)) : t("m.untitled"));
  return (
    <Page
      title={c.name || c.code || t("course.untitled")}
      right={
        c.url ? (
          <button className="k-iconbtn" aria-label={t("course.url")} onClick={() => void api.openUrl(c.url).catch((e) => toast(errorText(e)))}>
            <ExternalLink size={18} />
          </button>
        ) : undefined
      }
    >
      <Card>
        <div className="k-courses-title">
          <i style={{ background: c.color }} />
          <span>{c.name || c.code || t("course.untitled")}</span>
        </div>
        {meta && <div className="k-mute k-small">{meta}</div>}
        <div className="k-courses-next">
          {next ? (
            <>
              <span className="k-mute">{t("course.next")}</span>
              <b>{sessionLabel(next, t, fmt)}</b>
              {next.slot.room && <span className="k-mute">{next.slot.room}</span>}
            </>
          ) : (
            <span className="k-mute">{c.endDate && c.endDate < today() ? t("course.ended") : t("k.courses.noNext")}</span>
          )}
        </div>
      </Card>

      {slots.length > 0 && (
        <Sec title={t("course.schedule")}>
          <List>
            {slots.map((s, i) => (
              <Item key={i} title={`${t(`course.wd.${s.day}` as TKey)}  ${s.start}${s.end ? `–${s.end}` : ""}`} value={s.room} />
            ))}
          </List>
        </Sec>
      )}

      <Tasks course={c} />

      <Sec title={t("course.tab.notes")}>
        {!pages.data ? (
          pages.loading ? (
            <Loading />
          ) : (
            <Card tone="plain">
              <span className="k-mute">{t("k.courses.noNotes")}</span>
            </Card>
          )
        ) : pages.data.length === 0 ? (
          <Card tone="plain">
            <span className="k-mute">{t("k.courses.noNotes")}</span>
          </Card>
        ) : (
          <List>
            {pages.data.map((p) => (
              <Item
                key={p.id}
                title={noteTitle(p)}
                sub={p.title && isYmd(p.date) ? `${fmt.monthDay(fromYmd(p.date))} ${fmt.weekdayShort(fromYmd(p.date))}` : undefined}
                chevron
                onClick={() => nav.push(() => <NoteReader title={noteTitle(p)} body={p.body} />)}
              />
            ))}
          </List>
        )}
      </Sec>

      {c.body.trim() && (
        <Sec title={t("course.about")}>
          <Card>
            <Markdown text={c.body} />
          </Card>
        </Sec>
      )}
      <Note>{t("k.courses.filesNote")}</Note>
    </Page>
  );
}

/** Assignments and exams: the open ones by date, the finished ones folded away. */
function Tasks({ course }: { course: Course }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const key = tasksKey(course.id);
  const { data, loading, set } = useLoad(key, () => loadTasks(course.id));
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const tasks = data ?? [];
  const byDue = (a: CourseTask, b: CourseTask) => (a.due || "9999").localeCompare(b.due || "9999") || a.createdAt.localeCompare(b.createdAt);
  const open = tasks.filter((x) => !isDone(x)).sort(byDue);
  const done = tasks.filter(isDone).sort((a, b) => byDue(b, a));

  const toggle = async (x: CourseTask) => {
    // A graded one stays as it is: its score was entered on the computer.
    if (x.status === "graded") return;
    const next = !isDone(x);
    const status: CourseTask["status"] = next ? "submitted" : "todo";
    set(tasks.map((y) => (y.id === x.id ? { ...y, status } : y)));
    try {
      await setTaskDone(course, x, next);
      void m.reload();
    } catch (e) {
      toast(errorText(e));
    }
    invalidate(key);
  };
  const add = async (title: string, kind: TaskKind, due: string, time: string) => {
    setAdding(false);
    try {
      await addTask(course.id, title, kind, due, time);
      void m.reload();
    } catch (e) {
      toast(errorText(e));
    }
    invalidate(key);
  };

  const row = (x: CourseTask) => {
    const n = daysUntil(x.due);
    const finished = isDone(x);
    const kind = t(`course.kind.${x.kind}` as TKey);
    return (
      <Item
        key={x.id}
        done={finished}
        lead={<Tick done={finished} onClick={() => void toggle(x)} label={t("m.todo.markDone")} />}
        title={x.title || kind}
        sub={[x.title ? kind : "", n !== null ? `${fmt.monthDay(fromYmd(x.due))}${x.time ? ` ${x.time}` : ""}` : "", x.status === "graded" ? [t("course.st.graded"), x.score].filter(Boolean).join(" ") : ""].filter(Boolean).join(" · ")}
        trail={!finished && n !== null ? <span className={`k-item-value${n < 0 ? " late" : n <= 1 ? " soon" : ""}`}>{dueLabel(t, n)}</span> : undefined}
      />
    );
  };

  return (
    <>
      <Sec title={t("course.tab.tasks")} action={<button onClick={() => setAdding(true)}>{t("common.add")}</button>}>
        {!data && loading ? (
          <Loading />
        ) : open.length > 0 ? (
          <List>{open.map(row)}</List>
        ) : (
          <Card tone="plain">
            <span className="k-mute">{t("course.noTasks")}</span>
          </Card>
        )}
      </Sec>
      {done.length > 0 && (
        <Sec title={t("k.courses.done", { n: done.length })} action={<button onClick={() => setShowDone((v) => !v)}>{showDone ? t("k.courses.hide") : t("k.courses.show")}</button>}>
          {showDone && <List>{done.map(row)}</List>}
        </Sec>
      )}
      {adding && <TaskSheet onClose={() => setAdding(false)} onAdd={(title, kind, due, time) => void add(title, kind, due, time)} />}
    </>
  );
}

function TaskSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (title: string, kind: TaskKind, due: string, time: string) => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<TaskKind>("assignment");
  const [due, setDue] = useState("");
  const [time, setTime] = useState("");
  return (
    <Sheet title={t("k.courses.addTask")} onClose={onClose} onDone={() => onAdd(title.trim(), kind, due, due ? time : "")} doneDisabled={!title.trim()}>
      <div className="k-card flush">
        <Field label={t("course.taskTitle")}>
          <input value={title} placeholder={t("course.taskPh")} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("course.kind")}>
          <select value={kind} onChange={(e) => setKind(e.target.value as TaskKind)}>
            {TASK_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`course.kind.${k}` as TKey)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("course.due")}>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        {due && (
          <Field label={t("k.courses.time")}>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        )}
      </div>
    </Sheet>
  );
}

function NoteReader({ title, body }: { title: string; body: string }) {
  const { t } = useI18n();
  return (
    <Page title={title}>
      {body.trim() ? (
        <Card>
          <Markdown text={body} />
        </Card>
      ) : (
        <Empty title={t("k.courses.noteEmpty")} />
      )}
    </Page>
  );
}
