// Expenses on the phone: loading the records, the "owed to you" numbers, and
// saving and reading the photos of a record (expenses/<id>/assets/).
import { useCallback, useMemo, useRef } from "react";
import { api } from "../../lib/api";
import {
  CATEGORIES,
  EXPENSES_DIR,
  defaultSettings,
  isPending,
  loadSettings,
  moneyList,
  round2,
  toExpense,
  totals,
  type Expense,
  type ExpenseDoc,
  type ExpenseFile,
  type ExpenseSettings,
  type ExpenseStatus,
} from "../../lib/expenses";
import { useI18n, type Fmt, type Lang, type TFn, type TKey } from "../../i18n";
import { savePhoto } from "../photos";
import { useLoad } from "../store";

/** The store key: `invalidate(KEY)` after every save. */
export const KEY = "expenses";
export const IMAGE = /\.(png|jpe?g|gif|webp|bmp|heic)$/i;
export const assetsDir = (id: string) => `${EXPENSES_DIR}/${id}/assets`;

interface Loaded {
  list: Expense[];
  settings: ExpenseSettings;
}

async function load(lang: Lang): Promise<Loaded> {
  const [records, settings] = await Promise.all([api.recordsList(EXPENSES_DIR), loadSettings(lang)]);
  return { list: records.map(toExpense), settings };
}

/** Every expense and the settings made on the computer (the lib's defaults until there are any). */
export function useExpenses() {
  const { lang } = useI18n();
  const { data, error, set } = useLoad(KEY, () => load(lang));
  const fallback = useMemo(() => defaultSettings(lang), [lang]);
  const latest = useRef(data);
  latest.current = data;
  /** Show a changed record at once, before it is read back from the file. */
  const put = useCallback(
    (e: Expense) => {
      const d = latest.current;
      if (d) set({ ...d, list: d.list.some((x) => x.id === e.id) ? d.list.map((x) => (x.id === e.id ? e : x)) : [e, ...d.list] });
    },
    [set],
  );
  /** Take a deleted record off the list at once. */
  const drop = useCallback(
    (id: string) => {
      const d = latest.current;
      if (d) set({ ...d, list: d.list.filter((x) => x.id !== id) });
    },
    [set],
  );
  return { list: data?.list, settings: data?.settings ?? fallback, error, put, drop };
}

// ---------------------------------------------------------------- owed to you

export interface Owed {
  /** Purchases you paid for that have not come back yet. */
  count: number;
  /** "¥20,840" (one part per currency). */
  amount: string;
  todoAmount: string;
  processAmount: string;
  /** Not submitted yet. */
  todo: number;
  /** Submitted or approved. */
  process: number;
  rejected: number;
}

/** The same numbers as the computer's Today line: what you paid yourself and are still waiting for. */
export function owedOf(list: Expense[], lang: Lang, currency: string): Owed {
  const out = list.filter(isPending);
  const by = totals(out);
  const cur = out[0]?.currency ?? currency;
  return {
    count: out.length,
    amount: moneyList(by, "pending", lang, cur),
    todoAmount: moneyList(by, "notSubmitted", lang, cur),
    processAmount: moneyList(by, "inProcess", lang, cur),
    todo: out.filter((e) => e.status === "draft").length,
    process: out.filter((e) => e.status === "submitted" || e.status === "approved").length,
    rejected: out.filter((e) => e.status === "rejected").length,
  };
}

// ---------------------------------------------------------------- labels

export const STATUS_TONE: Record<ExpenseStatus, "tint" | "warn" | "danger" | "mute" | undefined> = {
  draft: "warn",
  submitted: undefined,
  approved: undefined,
  paid: "tint",
  rejected: "danger",
  self: "mute",
};

export const catLabel = (category: string, t: TFn) => ((CATEGORIES as readonly string[]).includes(category) ? t(`exp.cat.${category}` as TKey) : category);

/** "12月3日" (or the whole date); the text as it is when it is not a date. */
export function dayLabel(date: string, fmt: Fmt, full = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  return full ? fmt.date(d) : fmt.monthDay(d);
}

export const fileCount = (e: Expense) => e.docs.reduce((n, d) => n + d.files.length, 0);

/** What was typed on the number pad: "1,280", "12.5" or "12,5" (a decimal comma). */
export function parseAmount(text: string): number {
  let s = text.replace(/，/g, ",").replace(/[^\d.,]/g, "");
  if (s.includes(",")) s = !s.includes(".") && /^\d+,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  const n = Number(s);
  return isFinite(n) && n > 0 ? round2(n) : 0;
}

// ---------------------------------------------------------------- attachments

/** Photos are saved as "receipt.<ext>" (the backend adds the time); other files keep their name. */
const assetName = (f: File) => (f.type.startsWith("image/") || !f.name ? `receipt.${(/\.([A-Za-z0-9]{1,5})$/.exec(f.name)?.[1] ?? "jpg").toLowerCase()}` : f.name);

/** Save photos (or PDFs) into the record's asset folder. */
export async function saveFiles(id: string, files: File[]): Promise<ExpenseFile[]> {
  const out: ExpenseFile[] = [];
  for (const f of files) {
    const path = await savePhoto(assetsDir(id), f, assetName(f));
    out.push({ path, name: path.split("/").pop() ?? path });
  }
  return out;
}

/**
 * Add files to a document and tick it: a given one, the first one still missing
 * ("first", as the computer does for a file dropped on the list) or the "other" one.
 */
export function attach(docs: ExpenseDoc[], where: number | "first" | "other", files: ExpenseFile[], otherName: string): ExpenseDoc[] {
  if (!files.length) return docs;
  const out = [...docs];
  let i = typeof where === "number" ? where : where === "first" ? out.findIndex((d) => !d.done) : out.findIndex((d) => d.name === otherName);
  if (i < 0 || i >= out.length) {
    out.push({ name: otherName, done: false, files: [] });
    i = out.length - 1;
  }
  out[i] = { ...out[i], done: true, files: [...out[i].files, ...files] };
  return out;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", heic: "image/heic" };
const urls = new Map<string, Promise<string>>();
/** Photos kept in memory at once. */
const KEEP = 30;

/** A blob URL for an attachment ("assets/<file>") of a record, read once. */
export function assetUrl(id: string, path: string): Promise<string> {
  const key = `${id}/${path}`;
  const known = urls.get(key);
  if (known) return known;
  const name = path.replace(/^assets\//, "");
  const ext = (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? "").toLowerCase();
  const made = api.assetBytes(assetsDir(id), name).then((bytes) => URL.createObjectURL(new Blob([bytes], { type: MIME[ext] ?? "application/octet-stream" })));
  urls.set(key, made);
  made.catch(() => urls.delete(key));
  if (urls.size > KEEP) {
    const first = urls.keys().next();
    if (!first.done) {
      void urls
        .get(first.value)
        ?.then((u) => URL.revokeObjectURL(u))
        .catch(() => {});
      urls.delete(first.value);
    }
  }
  return made;
}
