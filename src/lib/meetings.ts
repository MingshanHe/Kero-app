// Meeting types and their note templates (templates/meetings.json, synced with the data folder).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { emptyMeeting } from "./notebook";
import { useI18n, type Lang } from "../i18n";
import type { NotePage } from "./types";

export interface MeetingKind {
  id: string;
  /** Shown name ("" = the built-in name for group / advisor / collab / other). */
  name: string;
  /** Markdown the discussion notes start with. */
  template: string;
}

export const MEETING_FILE = "templates/meetings.json";
export const BUILTIN_KINDS = ["group", "advisor", "collab", "other"];

const DEFAULTS: Record<string, Record<string, string>> = {
  zh: {
    group: "## 上周进展\n\n- \n\n## 本周计划\n\n- \n\n## 问题与讨论\n\n- \n",
    advisor: "## 进展汇报\n\n- \n\n## 想讨论的问题\n\n- \n\n## 导师的建议\n\n- \n",
    collab: "## 背景\n\n- \n\n## 讨论\n\n- \n\n## 分工\n\n- \n",
    other: "",
  },
  en: {
    group: "## Progress since last week\n\n- \n\n## Plan for this week\n\n- \n\n## Questions and discussion\n\n- \n",
    advisor: "## Progress\n\n- \n\n## Questions to discuss\n\n- \n\n## Advice\n\n- \n",
    collab: "## Background\n\n- \n\n## Discussion\n\n- \n\n## Who does what\n\n- \n",
    other: "",
  },
  ja: {
    group: "## 先週の進捗\n\n- \n\n## 今週の予定\n\n- \n\n## 課題・議論\n\n- \n",
    advisor: "## 進捗報告\n\n- \n\n## 相談したいこと\n\n- \n\n## 先生からのアドバイス\n\n- \n",
    collab: "## 背景\n\n- \n\n## 議論\n\n- \n\n## 役割分担\n\n- \n",
    other: "",
  },
  ko: {
    group: "## 지난주 진행 상황\n\n- \n\n## 이번 주 계획\n\n- \n\n## 문제와 논의\n\n- \n",
    advisor: "## 진행 보고\n\n- \n\n## 논의하고 싶은 문제\n\n- \n\n## 지도교수님 조언\n\n- \n",
    collab: "## 배경\n\n- \n\n## 논의\n\n- \n\n## 역할 분담\n\n- \n",
    other: "",
  },
};

export function defaultKinds(lang: Lang): MeetingKind[] {
  const d = DEFAULTS[lang] ?? DEFAULTS.en;
  return BUILTIN_KINDS.map((id) => ({ id, name: "", template: d[id] ?? "" }));
}

export async function loadKinds(lang: Lang): Promise<MeetingKind[]> {
  try {
    const text = await api.dataRead(MEETING_FILE);
    const v = text.trim() ? (JSON.parse(text) as { kinds?: unknown }) : {};
    const list = Array.isArray(v.kinds) ? v.kinds : [];
    const kinds = list
      .filter((k): k is Record<string, unknown> => !!k && typeof k === "object" && typeof (k as Record<string, unknown>).id === "string")
      .map((k) => ({ id: String(k.id), name: typeof k.name === "string" ? k.name : "", template: typeof k.template === "string" ? k.template : "" }));
    return kinds.length ? kinds : defaultKinds(lang);
  } catch {
    return defaultKinds(lang);
  }
}

export async function saveKinds(kinds: MeetingKind[]): Promise<void> {
  await api.dataWrite(MEETING_FILE, JSON.stringify({ kinds }, null, 2));
}

/** Meetings of a project, newest first. */
export function meetingsOf(pages: NotePage[]): NotePage[] {
  return pages
    .filter((p) => p.type === "meeting" && p.meet)
    .sort((a, b) => `${b.meet!.date} ${b.meet!.start}`.localeCompare(`${a.meet!.date} ${a.meet!.start}`) || b.createdAt.localeCompare(a.createdAt));
}

export const pageIcon = (p: Pick<NotePage, "icon" | "type">) => p.icon || (p.type === "experiment" ? "🧪" : p.type === "meeting" ? "📅" : p.type === "folder" ? "📁" : "📄");

// One shared copy so every open view sees edits made in the kinds editor.
let cache: MeetingKind[] | null = null;
const subscribers = new Set<(k: MeetingKind[]) => void>();
const publish = (k: MeetingKind[]) => {
  cache = k;
  subscribers.forEach((f) => f(k));
};

export function useMeetingKinds(): [MeetingKind[], (kinds: MeetingKind[]) => Promise<void>] {
  const { lang } = useI18n();
  const [kinds, setKinds] = useState<MeetingKind[]>(cache ?? defaultKinds(lang));
  useEffect(() => {
    subscribers.add(setKinds);
    void loadKinds(lang).then(publish);
    return () => {
      subscribers.delete(setKinds);
    };
  }, [lang]);
  const save = useCallback(async (next: MeetingKind[]) => {
    await saveKinds(next);
    publish(next);
  }, []);
  return [kinds, save];
}

/** A new meeting page: today's date, the kind's note template as the body. */
export function newMeeting(kinds: MeetingKind[], kind: string, date: string, title: string, parent = ""): Partial<NotePage> {
  return { type: "meeting", parent, title, meet: emptyMeeting(date, kind), body: kinds.find((k) => k.id === kind)?.template ?? "" };
}

/** Open action items across meetings, oldest due date first (no date last). */
export function openActions(pages: NotePage[]) {
  return meetingsOf(pages)
    .flatMap((p) => p.meet!.actions.filter((a) => !a.done && a.text.trim()).map((a) => ({ page: p, action: a })))
    .sort((x, y) => (x.action.due || "9999").localeCompare(y.action.due || "9999"));
}
