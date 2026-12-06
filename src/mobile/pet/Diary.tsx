// The pet's diary: one entry a day in its own voice (pet/diary/YYYY-MM.md), newest first.
import { useEffect, useRef, useState } from "react";
import { BookOpen } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n } from "../../i18n";
import { writeDiaryIfDue } from "../../lib/pet/diary";
import { diaryFile } from "../../lib/pet/memory";
import { useM } from "../context";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Markdown } from "../Markdown";
import { Btn, Card, Empty, Loading, Page, toast } from "../ui";
import { AiSettingsPage, useAiReady } from "../assistant/ai";
import { useThePet } from "./shared";

interface Day {
  /** "YYYY-MM-DD" (the entry's heading). */
  date: string;
  text: string;
}

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** The entries of the last `n` months, newest first. */
async function loadDiary(n: number): Promise<Day[]> {
  const now = new Date();
  const months = Array.from({ length: n }, (_, i) => ym(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  const texts = await Promise.all(months.map((mo) => api.dataRead(diaryFile(mo)).catch(() => "")));
  const days: Day[] = [];
  for (const text of texts) {
    const parts = text
      .split(/^## /m)
      .map((x) => x.trim())
      .filter(Boolean)
      .reverse();
    for (const part of parts) {
      const nl = part.indexOf("\n");
      const body = nl < 0 ? "" : part.slice(nl + 1).trim();
      if (body) days.push({ date: part.slice(0, nl).trim(), text: body });
    }
  }
  return days;
}

export function DiaryPage() {
  const { t, lang, fmt } = useI18n();
  const nav = useNav();
  const m = useM();
  const pet = useThePet(undefined, 60_000);
  // This month and the last to begin with (yesterday's entry may be in last month's file).
  const [months, setMonths] = useState(2);
  const { data, loading, reload } = useLoad(`pet.diary.${months}`, () => loadDiary(months));
  const hasAi = useAiReady();
  const aiOk = hasAi && m.info.license.pro;

  // Yesterday's entry, if nobody wrote it yet (one small request; the computer does the same).
  const tried = useRef(false);
  const { profile, state } = pet;
  useEffect(() => {
    if (!aiOk || tried.current || !profile || !state) return;
    tried.current = true;
    void writeDiaryIfDue(profile, state, lang)
      .then((day) => {
        if (!day) return;
        toast(t("pet.talk.diary"));
        reload();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOk, profile, state, lang]);

  // Months since the pet arrived: nothing older to look for.
  const since = profile ? new Date(profile.created) : new Date();
  const now = new Date();
  const total = Math.max(1, (now.getFullYear() - since.getFullYear()) * 12 + now.getMonth() - since.getMonth() + 1);
  const heading = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
    const d = new Date(`${date}T12:00:00`);
    return `${fmt.monthDay(d)} ${fmt.weekdayShort(d)}`;
  };

  return (
    <Page title={t("pet.diary")}>
      {!data && loading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty icon={<BookOpen size={36} />} title={t("k.pet.diaryEmpty")} body={t(hasAi ? "k.pet.diaryEmptyBody" : "k.pet.diaryNoAi")}>
          {!hasAi && <Btn onClick={() => nav.push(() => <AiSettingsPage />)}>{t("k.pet.aiSetup")}</Btn>}
        </Empty>
      ) : (
        data.map((d, i) => (
          <Card key={`${d.date}-${i}`}>
            <div className="k-pet-diary-date">{heading(d.date)}</div>
            <Markdown text={d.text} />
          </Card>
        ))
      )}
      {months < total && (
        <div className="k-pet-btns">
          <Btn kind="ghost" wide onClick={() => setMonths((n) => n + 3)}>
            {t("k.pet.diaryOlder")}
          </Btn>
        </div>
      )}
    </Page>
  );
}
