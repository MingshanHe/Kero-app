// Today's brief on the Today page: the same text the computer shows
// (.kero/briefs/<date>.md, synced), read, written and generated the same way.
import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { runAi } from "../../lib/ai";
import { hm, parseEventTime, ymd } from "../../lib/dates";
import { classify, loadGroups } from "../../lib/mailGroups";
import type { BriefData } from "../../lib/types";
import { useM } from "../context";
import { Markdown } from "../Markdown";
import { useLoad } from "../store";
import { Card, Sec, toast } from "../ui";
import { useAiReady } from "./ai";

/** The material of the brief, as text for the model — the same as `briefContext` in
 *  src/views/TodayView.tsx (kept in step by hand: that file is a desktop screen). */
function briefContext(b: BriefData): string {
  const lines: string[] = [`Date: ${b.date}`];
  lines.push("\nCalendar events today:");
  b.events.forEach((e) => lines.push(`- ${e.allDay ? "all day" : `${hm(parseEventTime(e.start))}-${hm(parseEventTime(e.end))}`} ${e.title}${e.location ? ` @ ${e.location}` : ""}`));
  if (!b.events.length) lines.push("- (none)");
  lines.push("\nUnread mail:");
  b.unread.forEach((m) => lines.push(`- ${m.from}: ${m.subject} — ${m.snippet}`));
  if (!b.unread.length) lines.push("- (none)");
  lines.push("\nOverdue tasks:");
  b.tasksOverdue.forEach((t) => lines.push(`- [${t.project}] ${t.title} (due ${t.due})`));
  lines.push("\nTasks due in the next 3 days:");
  b.tasksDue.forEach((t) => lines.push(`- [${t.project}] ${t.title} (due ${t.due})`));
  lines.push("\nIn progress:");
  b.tasksDoing.forEach((t) => lines.push(`- [${t.project}] ${t.title}`));
  lines.push("\nSubmissions:");
  b.submissions.forEach((s) =>
    lines.push(`- ${s.title} (${s.venue}) status=${s.status}${s.deadline ? ` deadline=${s.deadline}` : ""}${s.totalReviews ? ` reviewer comments open ${s.openReviews}/${s.totalReviews}` : ""}`),
  );
  lines.push("\nPapers being read:");
  b.reading.forEach((p) => lines.push(`- ${p.title}`));
  if (b.yesterdayPlan) lines.push(`\nYesterday's plan for today:\n${b.yesterdayPlan}`);
  return lines.join("\n");
}

// One brief is written at a time, and outside the component: Today is taken down
// when you switch tabs, and the text should still be there when you come back.
let job: { date: string; text: string } | null = null;
/** The last brief written here (shown until the saved one has been read again). */
let made: { date: string; text: string } | null = null;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((f) => f());

async function writeBrief(date: string, prompt: string): Promise<void> {
  if (job) return;
  job = { date, text: "" };
  tell();
  try {
    const [d0, groups] = await Promise.all([api.briefData(date), loadGroups()]);
    // Only mail from groups that are shown in full (no promotions, social… unless you show them).
    const d: BriefData = { ...d0, unread: d0.unread.filter((x) => (groups.groups.find((g) => g.id === classify(groups, x))?.mode ?? "show") === "show") };
    const text = await runAi({
      messages: [{ role: "user", content: prompt }],
      context: briefContext(d),
      onDelta: (full) => {
        job = { date, text: full };
        tell();
      },
    }).promise;
    if (text.trim()) {
      await api.briefWrite(date, text);
      made = { date, text };
    }
  } finally {
    job = null;
    tell();
  }
}

/** Today's brief: a few lines, more on a tap; when there is none yet, one quiet line that writes it. */
export function BriefSection() {
  const { t } = useI18n();
  const m = useM();
  const ready = useAiReady() && m.info.license.pro;
  const today = ymd(new Date());
  const brief = useLoad<string | null>(`assistant:brief:${today}`, () => api.briefRead(today));
  const [open, setOpen] = useState(false);
  const [, redraw] = useState(0);
  const reload = useRef(brief.reload);
  reload.current = brief.reload;

  useEffect(() => {
    const on = () => {
      redraw((n) => n + 1);
      // Written: read the saved one again.
      if (!job) reload.current();
    };
    watchers.add(on);
    return () => {
      watchers.delete(on);
    };
  }, []);

  const make = () => {
    writeBrief(today, t("ai.prompt.brief")).catch((e) => toast(errorText(e)));
  };

  const live = job && job.date === today ? job : null;
  const stored = brief.data ?? "";
  const saved = stored.trim() ? stored : made && made.date === today ? made.text : "";
  const text = live ? live.text : saved;

  if (!live && !text) {
    // Nothing to show: stay out of the way unless the brief can be written here.
    if (!ready || brief.loading) return null;
    return (
      <Sec>
        <Card onClick={make}>
          <span className="k-assistant-make">
            <Sparkles size={16} />
            <span>{t("k.assistant.briefMake")}</span>
          </span>
        </Card>
      </Sec>
    );
  }

  const long = text.split("\n").filter((l) => l.trim()).length > 4 || text.length > 220;
  return (
    <Sec title={t("k.assistant.brief")} action={long && !live ? <button onClick={() => setOpen((o) => !o)}>{open ? t("k.assistant.less") : t("k.assistant.more")}</button> : undefined}>
      <Card>
        {text.trim() ? (
          <div className={`k-assistant-brief${open || live ? " open" : ""}`}>
            <Markdown text={text} />
          </div>
        ) : (
          <span className="k-assistant-make">
            <Sparkles size={16} />
            <span>{t("k.assistant.briefMaking")}</span>
          </span>
        )}
        {open && !live && ready && (
          <div className="k-assistant-foot">
            <button className="k-linkbtn" onClick={make}>
              {t("ai.regenerate")}
            </button>
          </div>
        )}
      </Card>
    </Sec>
  );
}
