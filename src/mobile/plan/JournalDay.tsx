// One day of the journal opened from the Plan tab, and the plain-text editor
// for a day or a weekly report. The journal module keeps its own pages to
// itself, so these read and write the same files through the same commands.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PenLine } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { fromYmd } from "../../lib/dates";
import { Prose } from "../journal/prose";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Card, IconBtn, Loading, Note, Page, toast } from "../ui";
import { WEEKLY_PREFIX } from "./data";

/** The folder a day's file is in; its pictures are in "assets" next to it. */
const folderOf = (day: string) => `journal/${day.slice(0, 4)}/${day.slice(5, 7)}`;

/** A day as it reads. The key is the journal module's, so both show the same text. */
export function JournalDayPage({ day }: { day: string }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(`journal.day.${day}`, () => api.journalRead(day));
  const date = fromYmd(day);
  const text = data ?? "";
  const written = text.trim().length > 0;
  const edit = () => nav.push(() => <JournalEditor day={day} />);
  return (
    <Page title={`${fmt.monthDay(date)} ${fmt.weekdayShort(date)}`} right={written ? <IconBtn tone="tint" icon={<PenLine size={18} />} label={t("k.journal.edit")} onClick={edit} /> : undefined}>
      {data === undefined && loading ? (
        <Loading />
      ) : data === undefined && error ? (
        <div className="k-banner warn">{error}</div>
      ) : written ? (
        <Card>
          <Prose text={text} dir={folderOf(day)} />
        </Card>
      ) : (
        <>
          <Card tone="plain">
            <span className="k-mute">{t("k.journal.empty")}</span>
          </Card>
          <div className="k-plan-actions">
            <Btn kind="fill" wide icon={<PenLine size={17} />} onClick={edit}>
              {t("k.journal.write")}
            </Btn>
          </div>
        </>
      )}
    </Page>
  );
}

/** A day as plain Markdown. A day not written yet starts from the template, as on the computer. */
export function JournalEditor({ day }: { day: string }) {
  const { t, fmt, lang } = useI18n();
  return (
    <TextEditorPage
      title={fmt.monthDay(fromYmd(day))}
      placeholder={t("k.journal.editorPh")}
      load={async () => (await api.journalRead(day)) ?? (await api.journalTemplate(day, lang).catch(() => ""))}
      save={async (text) => {
        await api.journalWrite(day, text);
        invalidate("journal.");
      }}
    />
  );
}

/** The weekly report of an ISO week ("2026-W49"), the same file the computer edits. */
export function WeeklyEditor({ week }: { week: string }) {
  const { t, lang } = useI18n();
  return (
    <TextEditorPage
      title={t("weekly.title", { week })}
      placeholder={t("k.plan2.editor.ph")}
      load={async () => (await api.weeklyRead(week)) ?? (await api.weeklyTemplate(week, lang).catch(() => ""))}
      save={async (text) => {
        await api.weeklyWrite(week, text);
        invalidate(WEEKLY_PREFIX);
      }}
    />
  );
}

function TextEditorPage({ title, placeholder, load, save }: { title: string; placeholder: string; load: () => Promise<string>; save: (text: string) => Promise<void> }) {
  const { t } = useI18n();
  const nav = useNav();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** What is in the file (or the template of a new one): nothing to save while the text equals it. */
  const onDisk = useRef("");
  const latest = useRef<string | null>(null);
  latest.current = text;
  // The page that pushed this one makes new functions on every render: keep the newest.
  const fns = useRef({ load, save });
  fns.current = { load, save };
  const savedWord = useRef("");
  savedWord.current = t("m.cap.saved");
  const area = useRef<HTMLTextAreaElement>(null);
  /** False once the page is gone, while a save may still be on its way. */
  const here = useRef(true);

  useEffect(() => {
    here.current = true;
    fns.current
      .load()
      .then((s) => {
        if (!here.current) return;
        onDisk.current = s;
        setText(s);
      })
      .catch((e) => here.current && setError(errorText(e)));
    // Leaving the page keeps what was written.
    return () => {
      here.current = false;
      const now = latest.current;
      if (now === null || now === onDisk.current) return;
      fns.current
        .save(now)
        .then(() => toast(savedWord.current))
        .catch((e) => toast(errorText(e)));
    };
  }, []);

  // Grow with the text (never shrink: that makes the page jump while typing).
  useLayoutEffect(() => {
    const el = area.current;
    if (el && el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const onSave = async () => {
    if (text === null || busy) return;
    setBusy(true);
    try {
      await fns.current.save(text);
      onDisk.current = text;
      toast(t("m.cap.saved"));
      if (here.current) nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page
      title={title}
      footer={
        <Btn kind="fill" busy={busy} disabled={text === null} onClick={() => void onSave()}>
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
            <textarea ref={area} className="k-editor" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
          </Card>
          <Note>{t("k.journal.editorHint")}</Note>
        </>
      )}
    </Page>
  );
}
