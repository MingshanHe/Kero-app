// Journal: the day as it reads, one button to write it, a line (or a photo)
// added from the bottom of the screen, and the recent days to go back to.
import "./journal.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { addDays, startOfMonth, subMonths } from "date-fns";
import { CalendarDays, Camera, ChevronLeft, ChevronRight, NotebookPen, PenLine, Send } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { fromYmd, hm, ymd } from "../../lib/dates";
import type { DayDoc } from "../../lib/types";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { savePhoto } from "../photos";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Empty, IconBtn, Item, List, Loading, Note, Page, Sec, toast } from "../ui";
import { preview, Prose } from "./prose";

/** The folder a day's file is in; its pictures are in "assets" next to it. */
const folderOf = (day: string) => `journal/${day.slice(0, 4)}/${day.slice(5, 7)}`;
const dayKey = (day: string) => `journal.day.${day}`;

function JournalPage() {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const today = ymd(new Date());
  const [day, setDay] = useState(today);
  const date = fromYmd(day);
  const go = (by: number) => setDay(ymd(addDays(date, by)));
  return (
    <Page
      title={`${fmt.monthDay(date)} ${fmt.weekdayShort(date)}`}
      right={<IconBtn icon={<CalendarDays size={18} />} label={t("k.journal.recent")} onClick={() => nav.push(() => <RecentDays onPick={setDay} />)} />}
      footer={day === today ? <Composer day={day} /> : undefined}
    >
      <div className="k-journal-nav">
        <IconBtn icon={<ChevronLeft size={20} />} label={t("k.journal.prev")} onClick={() => go(-1)} />
        <input className="k-time" type="date" value={day} aria-label={t("k.journal.pickDay")} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <IconBtn icon={<ChevronRight size={20} />} label={t("k.journal.next")} onClick={() => go(1)} />
      </div>
      {/* A new Day per date: it never shows the day before while the next one loads. */}
      <Day key={day} day={day} />
      {day !== today && (
        <button className="k-linkbtn k-journal-back" onClick={() => setDay(today)}>
          {t("k.journal.toToday")}
        </button>
      )}
    </Page>
  );
}

function Day({ day }: { day: string }) {
  const { t } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(dayKey(day), () => api.journalRead(day));
  const text = data ?? "";
  const written = text.trim().length > 0;
  return (
    <>
      <Btn kind="fill" wide icon={<PenLine size={17} />} onClick={() => nav.push(() => <Editor day={day} />)}>
        {written ? t("k.journal.edit") : t("k.journal.write")}
      </Btn>
      <div className="k-journal-day">
        {data === undefined && loading ? (
          <Loading />
        ) : data === undefined && error ? (
          <div className="k-banner warn">{error}</div>
        ) : written ? (
          <Card>
            <Prose text={text} dir={folderOf(day)} />
          </Card>
        ) : (
          <Card tone="plain">
            <span className="k-mute">{t("k.journal.empty")}</span>
          </Card>
        )}
      </div>
    </>
  );
}

/** Pinned to the bottom of today: "- 14:05 what you typed", the way quick capture writes it. */
function Composer({ day }: { day: string }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const busy = useRef(false);
  const add = async (photo?: File) => {
    const body = text.trim().replace(/\n+/g, " ");
    if ((!body && !photo) || busy.current) return;
    busy.current = true;
    try {
      const lines = [`- ${hm(new Date())} ${body}`.trimEnd()];
      if (photo) lines.push(`  ![](${await savePhoto(`${folderOf(day)}/assets`, photo, photo.name)})`);
      await api.journalAppend(day, lines.join("\n"));
      setText("");
      invalidate("journal.");
      toast(t("k.journal.added"));
    } catch (e) {
      toast(errorText(e));
    } finally {
      busy.current = false;
    }
  };
  return (
    <>
      <label className="k-iconbtn k-journal-cam" aria-label={t("k.journal.photo")}>
        <Camera size={19} />
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void add(file);
          }}
        />
      </label>
      <div className="k-search k-grow">
        <input
          value={text}
          placeholder={t("k.journal.linePh")}
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter also picks a word while typing Chinese or Japanese: not a send.
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void add();
          }}
        />
      </div>
      <IconBtn tone="tint" icon={<Send size={18} />} label={t("k.journal.add")} onClick={() => void add()} />
    </>
  );
}

/** The whole day as plain Markdown. A day not written yet starts from the template, as on the computer. */
function Editor({ day }: { day: string }) {
  const { t, fmt, lang } = useI18n();
  const nav = useNav();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** What is in the file (or the template of a new day): nothing to save while the text equals it. */
  const onDisk = useRef("");
  const latest = useRef<string | null>(null);
  latest.current = text;
  const savedWord = useRef("");
  savedWord.current = t("m.cap.saved");
  const area = useRef<HTMLTextAreaElement>(null);
  /** False once the page is gone, while a save may still be on its way. */
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .journalRead(day)
      .then(async (s) => s ?? (await api.journalTemplate(day, lang).catch(() => "")))
      .then((s) => {
        if (!alive) return;
        onDisk.current = s;
        setText(s);
      })
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [day, lang]);

  // Grow with the text (never shrink: that makes the page jump while typing).
  useLayoutEffect(() => {
    const el = area.current;
    if (el && el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  // Leaving the page keeps what was written.
  useEffect(
    () => () => {
      const now = latest.current;
      if (now === null || now === onDisk.current) return;
      api
        .journalWrite(day, now)
        .then(() => {
          invalidate("journal.");
          toast(savedWord.current);
        })
        .catch((e) => toast(errorText(e)));
    },
    [day],
  );

  const save = async () => {
    if (text === null || busy) return;
    setBusy(true);
    try {
      await api.journalWrite(day, text);
      onDisk.current = text;
      invalidate("journal.");
      toast(t("m.cap.saved"));
      if (here.current) nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page
      title={fmt.monthDay(fromYmd(day))}
      footer={
        <Btn kind="fill" busy={busy} disabled={text === null} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      {error ? (
        <div className="k-banner warn">{error}</div>
      ) : text === null ? (
        <Loading />
      ) : (
        <>
          <Card>
            <textarea ref={area} className="k-editor" value={text} placeholder={t("k.journal.editorPh")} onChange={(e) => setText(e.target.value)} />
          </Card>
          <Note>{t("k.journal.editorHint")}</Note>
        </>
      )}
    </Page>
  );
}

/** The days that have something written, newest first, by month. */
function RecentDays({ onPick }: { onPick: (day: string) => void }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const [months, setMonths] = useState(2);
  const today = ymd(new Date());
  const from = ymd(startOfMonth(subMonths(new Date(), months - 1)));
  const { data, loading, error } = useLoad(`journal.range.${from}.${today}`, () => api.journalRange(from, today));

  const groups: { month: string; days: DayDoc[] }[] = [];
  for (const d of (data ?? []).filter((x) => x.content.trim()).sort((a, b) => b.date.localeCompare(a.date))) {
    const month = d.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.days.push(d);
    else groups.push({ month, days: [d] });
  }

  return (
    <Page title={t("k.journal.recent")}>
      {data === undefined && loading ? (
        <Loading />
      ) : (
        <>
          {groups.length === 0 && <Empty icon={<NotebookPen size={30} />} title={t("k.journal.noDays")} body={error ?? undefined} />}
          {groups.map((g) => (
            <Sec key={g.month} title={fmt.month(fromYmd(`${g.month}-01`))}>
              <List>
                {g.days.map((d) => {
                  const date = fromYmd(d.date);
                  return (
                    <Item
                      key={d.date}
                      title={`${fmt.monthDay(date)} ${fmt.weekdayShort(date)}`}
                      sub={preview(d.content) || undefined}
                      value={d.date === today ? t("k.journal.today") : undefined}
                      chevron
                      onClick={() => {
                        onPick(d.date);
                        nav.pop();
                      }}
                    />
                  );
                })}
              </List>
            </Sec>
          ))}
          <div className="k-journal-more">
            <Btn kind="ghost" wide busy={loading} onClick={() => setMonths((n) => n + 2)}>
              {t("k.journal.earlier")}
            </Btn>
          </div>
        </>
      )}
    </Page>
  );
}

function JournalInfo() {
  const { t } = useI18n();
  const today = ymd(new Date());
  const { data } = useLoad(dayKey(today), () => api.journalRead(today));
  if (data === undefined) return null;
  return <>{data && data.trim() ? t("k.journal.written") : t("k.journal.notYet")}</>;
}

export const journalModule: HubModule = {
  id: "journal",
  icon: NotebookPen,
  title: "k.mod.journal",
  desktop: "journal",
  open: (nav) => nav.push(() => <JournalPage />),
  Info: JournalInfo,
};
