// Read-only lists on the phone: journal days, ideas and submissions.
import { useEffect, useState } from "react";
import { addMonths, differenceInCalendarDays } from "date-fns";
import { Send } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { api, errorText } from "../lib/api";
import { fromYmd, ym, ymd } from "../lib/dates";
import { useM } from "./context";
import { Markdown } from "./Markdown";
import { Empty, NavBar, Row, Section, toast } from "./ui";
import { dueLabel } from "./widget";

export function JournalScreen({ onBack }: { onBack: () => void }) {
  const { t, fmt } = useI18n();
  const [days, setDays] = useState<string[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const now = new Date();
    Promise.all([api.journalMonth(ym(now)), api.journalMonth(ym(addMonths(now, -1)))])
      .then(([a, b]) => setDays([...a, ...b].sort().reverse()))
      .catch(() => setDays([]));
  }, []);
  if (open) return <JournalDay date={open} onBack={() => setOpen(null)} />;
  const today = ymd(new Date());
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.journal")} onBack={onBack} backLabel={t("m.tab.me")} />
      <Section>
        <Row title={t("m.j.today")} sub={fmt.longDate(new Date())} chevron onClick={() => setOpen(today)} />
      </Section>
      {days && days.filter((d) => d !== today).length > 0 && (
        <Section title={t("m.j.recent")}>
          {days
            .filter((d) => d !== today)
            .map((d) => (
              <Row key={d} title={fmt.monthDay(fromYmd(d))} value={fmt.weekdayShort(fromYmd(d))} chevron onClick={() => setOpen(d)} />
            ))}
        </Section>
      )}
    </div>
  );
}

function JournalDay({ date, onBack }: { date: string; onBack: () => void }) {
  const { t, fmt } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () =>
    api
      .journalRead(date)
      .then((s) => setText(s ?? ""))
      .catch(() => setText(""));
  useEffect(() => {
    void load();
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      const d = new Date();
      const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      await api.journalAppend(date, `- ${hhmm} ${note.trim().replace(/\n+/g, " ")}`);
      setNote("");
      await load();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="m-screen with-composer">
      <NavBar title={fmt.monthDay(fromYmd(date))} onBack={onBack} backLabel={t("m.me.journal")} />
      <div className="m-reader">
        {text === null ? null : text.trim() ? <Markdown text={text} /> : <div className="m-card-empty">{t("m.j.empty")}</div>}
      </div>
      <div className="m-composer">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("m.j.addNote")} onKeyDown={(e) => e.key === "Enter" && void add()} />
        <button onClick={() => void add()} disabled={!note.trim() || busy} aria-label={t("m.j.addNote")}>
          <Send size={18} />
        </button>
      </div>
    </div>
  );
}

export function IdeasScreen({ onBack }: { onBack: () => void }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const [open, setOpen] = useState<string | null>(null);
  const idea = open ? m.data.ideas.find((i) => i.id === open) : null;
  if (idea) {
    return (
      <div className="m-screen">
        <NavBar title={t("m.me.ideas")} onBack={() => setOpen(null)} backLabel={t("m.me.ideas")} />
        <div className="m-reader">
          <h2 className="m-reader-title">{idea.title}</h2>
          <div className="m-reader-meta">
            <span className={`m-pill s-${idea.status}`}>{t(`idea.status.${idea.status}` as TKey)}</span>
            {idea.createdAt && fmt.monthDay(new Date(idea.createdAt))}
          </div>
          {idea.body.trim() && <Markdown text={idea.body} />}
        </div>
      </div>
    );
  }
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.ideas")} onBack={onBack} backLabel={t("m.tab.me")} right={<button className="m-link" onClick={() => m.openCapture("idea")}>{t("m.new")}</button>} />
      {m.data.ideas.length === 0 ? (
        <Empty title={t("m.ideas.empty")} body={t("m.ideas.hint")} />
      ) : (
        <Section>
          {m.data.ideas.map((i) => (
            <Row
              key={i.id}
              title={i.title || t("m.untitled")}
              sub={i.body.trim() ? i.body.trim().slice(0, 80) : undefined}
              value={<span className={`m-pill s-${i.status}`}>{t(`idea.status.${i.status}` as TKey)}</span>}
              onClick={() => setOpen(i.id)}
            />
          ))}
        </Section>
      )}
    </div>
  );
}

export function SubmissionsScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const final = new Set(["accepted", "rejected", "withdrawn"]);
  const active = m.data.submissions.filter((s) => !final.has(s.status));
  const closed = m.data.submissions.filter((s) => final.has(s.status));
  const stageDay = (s: (typeof active)[number]) => {
    const h = [...s.history].sort((a, b) => a.date.localeCompare(b.date)).filter((x) => x.status === s.status).pop();
    return h?.date ? differenceInCalendarDays(new Date(), fromYmd(h.date)) + 1 : null;
  };
  return (
    <div className="m-screen">
      <NavBar title={t("m.me.submissions")} onBack={onBack} backLabel={t("m.tab.me")} />
      {m.data.submissions.length === 0 && <Empty title={t("m.sub.empty")} />}
      {active.length > 0 && (
        <Section title={t("m.sub.active")}>
          {active.map((s) => {
            const n = stageDay(s);
            const dl = s.deadline ? differenceInCalendarDays(fromYmd(s.deadline), new Date()) : null;
            return (
              <Row
                key={s.id}
                title={s.title || s.venue}
                sub={[s.venue, n ? t("m.sub.dayN", { n }) : "", dl !== null ? `${t("m.sub.deadline")} ${dueLabel(t, dl)}` : ""].filter(Boolean).join(" · ")}
                value={<span className={`m-pill st-${s.status}`}>{t(`sub.status.${s.status}` as TKey)}</span>}
              />
            );
          })}
        </Section>
      )}
      {closed.length > 0 && (
        <Section title={t("m.sub.closed")}>
          {closed.map((s) => (
            <Row key={s.id} title={s.title || s.venue} sub={s.venue} value={<span className={`m-pill st-${s.status}`}>{t(`sub.status.${s.status}` as TKey)}</span>} />
          ))}
        </Section>
      )}
    </div>
  );
}
