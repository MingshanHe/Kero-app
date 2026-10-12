// Emoji marks for special days in the journal calendar (journal/marks.json, synced with the data folder).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

export interface DayMark {
  emoji: string;
  /** What the day is about ("论文被接收", "生日"…). */
  label: string;
  /** Remind on the same date every year (default true). */
  yearly?: boolean;
}

export type Marks = Record<string, DayMark>;

const FILE = "journal/marks.json";

export const MARK_EMOJI = [
  "🎉", "🎂", "❤️", "🎓", "📄", "✅", "🏆", "🌟", "💡", "🔬", "🧪", "📝",
  "✈️", "🏔️", "🎁", "💍", "👶", "🥂", "📌", "🔥", "😊", "😢", "🙏", "🎵",
  "📚", "💻", "🌸", "🍀", "☀️", "🌙", "🏠", "🐱",
];

export async function loadMarks(): Promise<Marks> {
  try {
    const v = JSON.parse((await api.dataRead(FILE)) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Marks) : {};
  } catch {
    return {};
  }
}

export async function saveMarks(m: Marks): Promise<void> {
  const sorted = Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)));
  await api.dataWrite(FILE, JSON.stringify(sorted, null, 2));
}

/** Marks with live updates (edits here and synced changes from another computer). */
export function useMarks() {
  const [marks, setMarks] = useState<Marks>({});
  const reload = useCallback(() => {
    void loadMarks().then(setMarks);
  }, []);
  useEffect(() => {
    reload();
    let un: (() => void) | undefined;
    let alive = true;
    api
      .onVaultChanged((paths) => {
        if (paths.includes(FILE)) reload();
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [reload]);
  const setMark = useCallback(
    async (date: string, mark: DayMark | null) => {
      const next = { ...(await loadMarks()) };
      if (mark && mark.emoji) next[date] = mark;
      else delete next[date];
      setMarks(next);
      await saveMarks(next);
    },
    [],
  );
  return { marks, setMark, reload };
}

export interface Anniversary {
  /** The original date (YYYY-MM-DD). */
  date: string;
  /** Years since then (on this year's date). */
  years: number;
  /** Days until this year's date (0 = today). */
  inDays: number;
  mark: DayMark;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Marked days from earlier years whose anniversary is today or within `ahead` days. */
export function anniversaries(marks: Marks, today = new Date(), ahead = 7): Anniversary[] {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const out: Anniversary[] = [];
  for (const [date, mark] of Object.entries(marks)) {
    if (mark.yearly === false) continue;
    const [y, m, d] = date.split("-").map(Number);
    if (!y || !m || !d) continue;
    for (const year of [t0.getFullYear(), t0.getFullYear() + 1]) {
      if (year <= y) continue;
      const when = new Date(year, m - 1, d);
      const inDays = Math.round((when.getTime() - t0.getTime()) / 86400_000);
      if (inDays >= 0 && inDays <= ahead) out.push({ date, years: year - y, inDays, mark });
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays || a.date.localeCompare(b.date));
}

export const ymdLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
