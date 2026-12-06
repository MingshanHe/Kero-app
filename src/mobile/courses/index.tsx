// Courses on the phone: this week's classes, the courses of the term, and for
// each one its times, assignments and notes. Textbooks and slides stay on the
// computer (they are not synced).
import "./courses.css";
import { useState } from "react";
import { GraduationCap } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { nextSession, type Course } from "../../lib/courses";
import { ymd } from "../../lib/dates";
import { useM } from "../context";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Card, Dot, Empty, Item, List, Loading, Page, Sec } from "../ui";
import { COURSES_KEY, isCurrent, loadCourses, nextClass, sessionLabel, weekTimetable } from "./model";
import { CoursePage } from "./Course";

function CoursesPage() {
  const { t } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(COURSES_KEY, loadCourses);
  const [showEnded, setShowEnded] = useState(false);
  const open = (c: Course) => nav.push(() => <CoursePage id={c.id} />);
  if (!data) return <Page title={t("k.mod.courses")}>{loading ? <Loading /> : <Empty title={error ?? t("course.none")} />}</Page>;
  const current = data.filter(isCurrent);
  const ended = data.filter((c) => !isCurrent(c));
  return (
    <Page title={t("k.mod.courses")}>
      {data.length === 0 ? (
        <Empty icon={<GraduationCap size={28} />} title={t("course.none")} body={t("k.courses.emptyBody")} />
      ) : (
        <>
          <Sec title={t("k.courses.week")}>
            <Week courses={current} onOpen={open} />
          </Sec>
          <Sec title={t("k.courses.term")}>
            {current.length > 0 ? (
              <List>
                {current.map((c) => (
                  <CourseRow key={c.id} c={c} onOpen={() => open(c)} />
                ))}
              </List>
            ) : (
              <Card tone="plain">
                <span className="k-mute">{t("k.courses.noneNow")}</span>
              </Card>
            )}
          </Sec>
          {ended.length > 0 && (
            <Sec title={t("k.courses.ended", { n: ended.length })} action={<button onClick={() => setShowEnded((v) => !v)}>{showEnded ? t("k.courses.hide") : t("k.courses.show")}</button>}>
              {showEnded && (
                <List>
                  {ended.map((c) => (
                    <CourseRow key={c.id} c={c} onOpen={() => open(c)} />
                  ))}
                </List>
              )}
            </Sec>
          )}
        </>
      )}
    </Page>
  );
}

function CourseRow({ c, onOpen }: { c: Course; onOpen: () => void }) {
  const { t, fmt } = useI18n();
  const next = nextSession(c);
  return (
    <Item
      lead={<Dot color={c.color} size={10} />}
      title={c.name || c.code || t("course.untitled")}
      sub={[c.teacher, next?.slot.room || c.slots[0]?.room, next ? "" : c.term].filter(Boolean).join(" · ") || undefined}
      value={next ? sessionLabel(next, t, fmt) : undefined}
      chevron
      onClick={onOpen}
    />
  );
}

/** This week, day by day: only the days that have a class. */
function Week({ courses, onOpen }: { courses: Course[]; onOpen: (c: Course) => void }) {
  const { t } = useI18n();
  const today = ymd(new Date());
  const days = weekTimetable(courses).filter((d) => d.classes.length > 0);
  if (days.length === 0) {
    return (
      <Card tone="plain">
        <span className="k-mute">{t("k.courses.weekEmpty")}</span>
      </Card>
    );
  }
  return (
    <div className="k-card k-courses-week">
      {days.map((d) => {
        const key = ymd(d.date);
        return (
          <div key={key} className={`k-courses-day${key === today ? " today" : key < today ? " past" : ""}`}>
            <div className="k-courses-wd">
              <b>{t(`course.wd.${((d.date.getDay() + 6) % 7) + 1}` as TKey)}</b>
              <small>{d.date.getDate()}</small>
            </div>
            <div className="k-courses-classes">
              {d.classes.map(({ course, slot }, i) => (
                <button key={`${course.id}-${i}`} className="k-courses-class" onClick={() => onOpen(course)}>
                  <i style={{ background: course.color }} />
                  <span className="k-courses-time">
                    {slot.start}
                    {slot.end ? `–${slot.end}` : ""}
                  </span>
                  <span className="k-courses-name">
                    {course.name || course.code}
                    {slot.room ? <small> · {slot.room}</small> : null}
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** On the hub tile: the next class, else how many assignments are open. */
function Info() {
  const { t, fmt } = useI18n();
  const data = useM().data;
  const next = nextClass(data.courses);
  if (next) return <>{sessionLabel(next.session, t, fmt)}</>;
  const n = data.due.filter((d) => d.kind === "assignment").length;
  return n > 0 ? <>{t("k.courses.infoTasks", { n })}</> : null;
}

export const coursesModule: HubModule = {
  id: "courses",
  icon: GraduationCap,
  title: "k.mod.courses",
  desktop: "courses",
  open: (nav) => nav.push(() => <CoursesPage />),
  Info,
};
