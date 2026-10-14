// Reimbursements (报销): lab purchases you paid for yourself (or the lab paid), the documents each
// one needs and where it is in the process. One Markdown record per purchase in expenses/ (synced with
// the data folder); attachments go to expenses/<id>/assets/ and move to the trash with the record.
import { api } from "./api";
import { newId, today } from "./records";
import type { RecordFile } from "./types";
import type { Lang, TFn, TKey } from "../i18n";

export const EXPENSES_DIR = "expenses";
export const SETTINGS_FILE = "expenses/settings.json";

export type ExpenseStatus = "draft" | "submitted" | "approved" | "paid" | "rejected" | "self";
/** In the order of the process; "rejected" and "self" are side branches. */
export const STATUSES: ExpenseStatus[] = ["draft", "submitted", "approved", "paid", "rejected", "self"];
export const FLOW: ExpenseStatus[] = ["draft", "submitted", "approved", "paid"];
export type PaidBy = "me" | "lab";
export const CATEGORIES = ["consumables", "reagents", "equipment", "books", "software", "travel", "conference", "other"] as const;
export const CURRENCIES = ["JPY", "CNY", "USD", "EUR", "GBP", "HKD", "TWD", "KRW", "SGD", "AUD", "CAD", "CHF"];

export interface ExpenseItem {
  name: string;
  qty: number;
  /** Unit price. */
  price: number;
}

export interface ExpenseFile {
  /** "assets/<file>", relative to expenses/<id>/. */
  path: string;
  /** The original file name (shown in the list). */
  name: string;
}

export interface ExpenseDoc {
  /** "领收书", "納品書", "Invoice"… */
  name: string;
  done: boolean;
  files: ExpenseFile[];
}

export interface Expense {
  id: string;
  title: string;
  vendor: string;
  /** Purchase date, YYYY-MM-DD. */
  date: string;
  amount: number;
  currency: string;
  paidBy: PaidBy;
  category: string;
  /** Project id ("" = none). */
  project: string;
  /** Budget / grant the money comes from. */
  fund: string;
  status: ExpenseStatus;
  submittedAt: string;
  approvedAt: string;
  paidAt: string;
  /** What actually came back (null = the full amount). */
  received: number | null;
  /** Claim / batch number when several purchases were submitted together. */
  claim: string;
  items: ExpenseItem[];
  docs: ExpenseDoc[];
  source?: { type: "mail"; account: string; threadId: string; subject: string };
  createdAt: string;
  updatedAt: string;
  notes: string;
}

export interface ExpenseSettings {
  currency: string;
  /** First month of the fiscal year (1–12): April in Japan. */
  fyStart: number;
  /** Documents a purchase needs when you paid yourself / when the lab paid. */
  docsMe: string[];
  docsLab: string[];
  /** Budgets / grants offered when filling in the fund. */
  funds: string[];
}

// ---------------------------------------------------------------- settings

/** A sensible currency for where this computer is. */
export function localCurrency(lang: Lang): string {
  let tz = "";
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    /* ignore */
  }
  if (tz === "Asia/Tokyo") return "JPY";
  if (/^Asia\/(Shanghai|Chongqing|Harbin|Urumqi|Macau)$/.test(tz)) return "CNY";
  if (tz === "Asia/Hong_Kong") return "HKD";
  if (tz === "Asia/Taipei") return "TWD";
  if (tz === "Asia/Seoul") return "KRW";
  if (tz === "Asia/Singapore") return "SGD";
  if (tz === "Europe/London") return "GBP";
  if (tz === "Europe/Zurich") return "CHF";
  if (tz.startsWith("Europe/")) return "EUR";
  if (tz.startsWith("Australia/")) return "AUD";
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Montreal)$/.test(tz)) return "CAD";
  if (tz.startsWith("America/")) return "USD";
  return lang === "ja" ? "JPY" : lang === "zh" ? "CNY" : lang === "ko" ? "KRW" : "USD";
}

export function defaultSettings(lang: Lang): ExpenseSettings {
  const currency = localCurrency(lang);
  const japan = currency === "JPY";
  const docs: Record<Lang, [string[], string[]]> = {
    zh: japan
      ? [
          ["领收书（領収書）", "纳品书（納品書）", "付款凭证（信用卡明细等）"],
          ["报价单（見積書）", "纳品书（納品書）", "请求书（請求書）"],
        ]
      : [
          ["发票", "订单截图 / 购物清单", "付款记录"],
          ["报价单", "发票", "验收单"],
        ],
    en: [
      ["Receipt", "Order details", "Proof of payment"],
      ["Quote", "Delivery note", "Invoice"],
    ],
    ja: [
      ["領収書", "納品書", "支払いの証明（カード明細など）"],
      ["見積書", "納品書", "請求書"],
    ],
    ko: japan
      ? [
          ["영수증（領収書）", "납품서（納品書）", "결제 증빙（카드 명세 등）"],
          ["견적서（見積書）", "납품서（納品書）", "청구서（請求書）"],
        ]
      : [
          ["영수증", "주문 내역", "결제 증빙"],
          ["견적서", "거래명세서", "세금계산서"],
        ],
  };
  return { currency, fyStart: japan ? 4 : 1, docsMe: docs[lang][0], docsLab: docs[lang][1], funds: [] };
}

function normalizeSettings(raw: unknown, lang: Lang): ExpenseSettings {
  const d = defaultSettings(lang);
  const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = (x: unknown, fallback: string[]) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && !!s.trim()) : fallback);
  const fy = Number(v.fyStart);
  return {
    currency: typeof v.currency === "string" && v.currency ? v.currency : d.currency,
    fyStart: fy >= 1 && fy <= 12 ? Math.round(fy) : d.fyStart,
    docsMe: list(v.docsMe, d.docsMe),
    docsLab: list(v.docsLab, d.docsLab),
    funds: list(v.funds, d.funds),
  };
}

export async function loadSettings(lang: Lang): Promise<ExpenseSettings> {
  try {
    const text = await api.dataRead(SETTINGS_FILE);
    return normalizeSettings(text.trim() ? JSON.parse(text) : {}, lang);
  } catch {
    return defaultSettings(lang);
  }
}

export async function saveSettings(s: ExpenseSettings): Promise<void> {
  await api.dataWrite(SETTINGS_FILE, JSON.stringify(s, null, 2));
}

// ---------------------------------------------------------------- records

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() && isFinite(Number(v)) ? Number(v) : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function toExpense(r: RecordFile): Expense {
  const m = r.meta;
  const status = STATUSES.includes(m.status as ExpenseStatus) ? (m.status as ExpenseStatus) : "draft";
  const src = obj(m.source);
  return {
    id: r.id,
    title: str(m.title),
    vendor: str(m.vendor),
    date: str(m.date),
    amount: num(m.amount),
    currency: str(m.currency) || "JPY",
    paidBy: m.paidBy === "lab" ? "lab" : "me",
    category: str(m.category) || "consumables",
    project: str(m.project),
    fund: str(m.fund),
    status,
    submittedAt: str(m.submittedAt),
    approvedAt: str(m.approvedAt),
    paidAt: str(m.paidAt),
    received: m.received === null || m.received === undefined || m.received === "" ? null : num(m.received),
    claim: str(m.claim),
    items: arr(m.items).map((x) => {
      const i = obj(x);
      return { name: str(i.name), qty: num(i.qty) || 1, price: num(i.price) };
    }),
    docs: arr(m.docs).map((x) => {
      const d = obj(x);
      const files = arr(d.files)
        .map((f) => (typeof f === "string" ? { path: f, name: f.split("/").pop() ?? f } : { path: str(obj(f).path), name: str(obj(f).name) }))
        .filter((f) => f.path.startsWith("assets/"));
      return { name: str(d.name), done: !!d.done, files: files.map((f) => ({ path: f.path, name: f.name || (f.path.split("/").pop() ?? "") })) };
    }),
    source: src.type === "mail" ? { type: "mail", account: str(src.account), threadId: str(src.threadId), subject: str(src.subject) } : undefined,
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    notes: r.body,
  };
}

export function fromExpense(e: Expense): RecordFile {
  const { id, notes, source, ...meta } = e;
  return { id, body: notes, meta: { ...meta, ...(source ? { source } : {}), updatedAt: new Date().toISOString() } };
}

export function newExpense(settings: ExpenseSettings, patch: Partial<Expense> = {}): Expense {
  const now = new Date().toISOString();
  const paidBy = patch.paidBy ?? "me";
  return {
    id: newId("e"),
    title: "",
    vendor: "",
    date: today(),
    amount: 0,
    currency: settings.currency,
    paidBy,
    category: "consumables",
    project: "",
    fund: "",
    status: "draft",
    submittedAt: "",
    approvedAt: "",
    paidAt: "",
    received: null,
    claim: "",
    items: [],
    docs: (paidBy === "lab" ? settings.docsLab : settings.docsMe).map((name) => ({ name, done: false, files: [] })),
    createdAt: now,
    updatedAt: now,
    notes: "",
    ...patch,
  };
}

/** Absolute path of an attachment. */
export const filePath = (dataDir: string, id: string, f: ExpenseFile) => `${dataDir.replace(/[\\/]+$/, "")}/${EXPENSES_DIR}/${id}/${f.path}`;

/** Same purchase again (repeat orders): today's date, nothing submitted, documents still to collect. */
export function duplicate(e: Expense): Expense {
  const now = new Date().toISOString();
  return {
    ...e,
    id: newId("e"),
    date: today(),
    status: "draft",
    submittedAt: "",
    approvedAt: "",
    paidAt: "",
    received: null,
    claim: "",
    docs: e.docs.map((d) => ({ name: d.name, done: false, files: [] })),
    source: undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const itemsTotal = (items: ExpenseItem[]) => round2(items.reduce((s, i) => s + (i.qty || 0) * (i.price || 0), 0));
export const docsDone = (e: Expense) => e.docs.filter((d) => d.done).length;
/** Still being prepared and some documents are missing. */
export const missingDocs = (e: Expense) => (e.status === "draft" || e.status === "rejected") && e.docs.some((d) => !d.done);
/** Money you're still waiting for. */
export const isPending = (e: Expense) => e.paidBy === "me" && (e.status === "draft" || e.status === "rejected" || e.status === "submitted" || e.status === "approved");

/** Move to a status, filling in the dates that go with it. */
export function withStatus(e: Expense, status: ExpenseStatus): Expense {
  const d = today();
  const next: Expense = { ...e, status };
  if ((status === "submitted" || status === "approved" || status === "paid") && !next.submittedAt) next.submittedAt = d;
  if (status === "approved" && !next.approvedAt) next.approvedAt = d;
  if (status === "paid" && !next.paidAt) next.paidAt = d;
  if (status === "draft") {
    next.submittedAt = "";
    next.approvedAt = "";
    next.paidAt = "";
  }
  return next;
}

// ---------------------------------------------------------------- totals

export interface Totals {
  count: number;
  /** Everything, whoever paid. */
  total: number;
  /** Paid out of your own pocket. */
  mine: number;
  /** Yours, not reimbursed yet (not submitted + in process). */
  pending: number;
  notSubmitted: number;
  inProcess: number;
  received: number;
  /** Yours and not reimbursable. */
  selfPaid: number;
  /** Paid by the lab / university directly. */
  lab: number;
}

const emptyTotals = (): Totals => ({ count: 0, total: 0, mine: 0, pending: 0, notSubmitted: 0, inProcess: 0, received: 0, selfPaid: 0, lab: 0 });

/** Totals per currency (amounts in different currencies are never added up). */
export function totals(list: Expense[]): Map<string, Totals> {
  const out = new Map<string, Totals>();
  for (const e of list) {
    const t = out.get(e.currency) ?? emptyTotals();
    t.count++;
    t.total += e.amount;
    if (e.paidBy === "lab") t.lab += e.amount;
    else {
      t.mine += e.amount;
      if (e.status === "self") t.selfPaid += e.amount;
      else if (e.status === "paid") t.received += e.received ?? e.amount;
      else if (e.status === "submitted" || e.status === "approved") t.inProcess += e.amount;
      else t.notSubmitted += e.amount;
    }
    out.set(e.currency, t);
  }
  for (const t of out.values()) {
    for (const k of Object.keys(t) as (keyof Totals)[]) if (k !== "count") t[k] = round2(t[k]);
    t.pending = round2(t.notSubmitted + t.inProcess);
  }
  return out;
}

/** Sum of `pick` per key (category, project, fund…), largest first. */
export function breakdown(list: Expense[], key: (e: Expense) => string): { key: string; amount: number; count: number }[] {
  const m = new Map<string, { amount: number; count: number }>();
  for (const e of list) {
    const k = key(e);
    const c = m.get(k) ?? { amount: 0, count: 0 };
    c.amount += e.amount;
    c.count++;
    m.set(k, c);
  }
  return [...m.entries()].map(([k, v]) => ({ key: k, amount: round2(v.amount), count: v.count })).sort((a, b) => b.amount - a.amount);
}

// ---------------------------------------------------------------- periods

export type Period = "month" | "lastMonth" | "fy" | "lastFy" | "year" | "all";
export const PERIODS: Period[] = ["month", "lastMonth", "fy", "lastFy", "year", "all"];

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** [from, to] (inclusive, YYYY-MM-DD), or null for all time. */
export function periodRange(p: Period, fyStart: number, now = new Date()): [string, string] | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case "month":
      return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))];
    case "lastMonth":
      return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
    case "year":
      return [`${y}-01-01`, `${y}-12-31`];
    case "fy":
    case "lastFy": {
      const start0 = fyStart - 1;
      let fy = m >= start0 ? y : y - 1;
      if (p === "lastFy") fy--;
      return [ymd(new Date(fy, start0, 1)), ymd(new Date(fy + 1, start0, 0))];
    }
    default:
      return null;
  }
}

/** Fiscal year label: "FY2026" (Apr 2026 – Mar 2027) or "2026" for calendar years. */
export function fyLabel(fyStart: number, now = new Date()): string {
  const y = now.getMonth() >= fyStart - 1 ? now.getFullYear() : now.getFullYear() - 1;
  return fyStart === 1 ? String(y) : `FY${y}`;
}

// ---------------------------------------------------------------- formatting

const LOCALES: Record<Lang, string> = { zh: "zh-CN", en: "en-US", ja: "ja-JP", ko: "ko-KR" };

export function money(amount: number, currency: string, lang: Lang): string {
  try {
    return new Intl.NumberFormat(LOCALES[lang], {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: ["JPY", "KRW", "TWD"].includes(currency) ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

/** Totals in several currencies: "¥12,000 · $35.20". */
export function moneyList(byCurrency: Map<string, Totals>, pick: keyof Totals, lang: Lang, fallbackCurrency: string): string {
  const parts = [...byCurrency.entries()].filter(([, t]) => t[pick]).map(([c, t]) => money(t[pick], c, lang));
  return parts.length ? parts.join(" · ") : money(0, fallbackCurrency, lang);
}

export const statusLabel = (s: ExpenseStatus, paidBy: PaidBy, t: TFn) => t((s === "paid" && paidBy === "lab" ? "exp.status.paidLab" : `exp.status.${s}`) as TKey);

// ---------------------------------------------------------------- export

function csvCell(v: string | number): string {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A CSV the accounting office (or Excel) can open; starts with a BOM so Excel reads UTF-8. */
export function toCsv(list: Expense[], t: TFn, projectName: (id: string) => string): string {
  const head = ["date", "title", "vendor", "category", "project", "fund", "paidBy", "amount", "currency", "status", "submittedAt", "paidAt", "received", "claim", "docs", "notes"].map((k) => t(`exp.csv.${k}` as TKey));
  const rows = list.map((e) =>
    [
      e.date,
      e.title,
      e.vendor,
      t(`exp.cat.${e.category}` as TKey),
      projectName(e.project),
      e.fund,
      t(e.paidBy === "lab" ? "exp.paidBy.lab" : "exp.paidBy.me"),
      e.amount,
      e.currency,
      statusLabel(e.status, e.paidBy, t),
      e.submittedAt,
      e.paidAt,
      e.status === "paid" ? e.received ?? e.amount : "",
      e.claim,
      `${docsDone(e)}/${e.docs.length}`,
      e.notes.replace(/\s+/g, " ").trim(),
    ].map(csvCell),
  );
  return "﻿" + [head.map(csvCell), ...rows].map((r) => r.join(",")).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- from mail

const SYMBOLS: Record<string, string> = { "¥": "", "￥": "", $: "USD", "€": "EUR", "£": "GBP", "円": "JPY", "元": "CNY", yen: "JPY", rmb: "CNY", usd: "USD", jpy: "JPY", cny: "CNY", eur: "EUR", gbp: "GBP" };
const TOTAL_WORDS = /(合計|総額|ご請求金額|お支払い?金額|支払金額|請求金額|合计|总计|总额|实付|应付|实付款|订单总额|支付金额|grand total|order total|total|amount paid|amount due|amount charged|charged)/i;

/**
 * The amount of an order confirmation / receipt mail: the largest amount next to a "total" word,
 * otherwise the largest amount. "¥" is yen unless your currency is yuan.
 */
export function guessAmount(text: string, defaultCurrency: string): { amount: number; currency: string } | null {
  const re = /(¥|￥|\$|€|£|USD|JPY|CNY|RMB|EUR|GBP)\s?([0-9]{1,3}(?:[,，][0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)|([0-9]{1,3}(?:[,，][0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s?(円|元|yen|USD|JPY|CNY|RMB|EUR|GBP)/gi;
  let best: { amount: number; currency: string; total: boolean } | null = null;
  for (const m of text.matchAll(re)) {
    const sym = (m[1] ?? m[4] ?? "").toLowerCase();
    const raw = (m[2] ?? m[3] ?? "").replace(/[,，]/g, "");
    const amount = Number(raw);
    if (!isFinite(amount) || amount <= 0 || amount > 1e9) continue;
    let currency = SYMBOLS[sym] ?? sym.toUpperCase();
    if (!currency) currency = defaultCurrency === "CNY" ? "CNY" : "JPY";
    if (currency === "RMB") currency = "CNY";
    const before = text.slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0);
    const total = TOTAL_WORDS.test(before);
    if (!best || (total && !best.total) || (total === best.total && amount > best.amount)) best = { amount, currency, total };
  }
  return best ? { amount: best.amount, currency: best.currency } : null;
}
