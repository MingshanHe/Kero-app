import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { addDays, format, startOfISOWeek, type Locale } from "date-fns";
import { enUS, ja as jaLocale, ko as koLocale, zhCN } from "date-fns/locale";
import { zh, type Dict } from "./zh";
import { en } from "./en";
import { ja } from "./ja";
import { ko } from "./ko";

export type Lang = "zh" | "en" | "ja" | "ko";
export type TKey = keyof Dict;
export type TVars = Record<string, string | number>;
export type TFn = (key: TKey, vars?: TVars) => string;

export const LANGS: { id: Lang; label: string }[] = [
  { id: "zh", label: "简体中文" },
  { id: "en", label: "English" },
  { id: "ja", label: "日本語" },
  { id: "ko", label: "한국어" },
];

const DICTS: Record<Lang, Dict> = { zh, en, ja, ko };
const LOCALES: Record<Lang, Locale> = { zh: zhCN, en: enUS, ja: jaLocale, ko: koLocale };

export function normLang(v: unknown): Lang {
  return v === "en" || v === "ja" || v === "ko" ? v : "zh";
}

export function translate(lang: Lang, key: TKey, vars?: TVars): string {
  let s: string = DICTS[lang][key] ?? zh[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export interface Fmt {
  /** "2026年10月11日 星期日" / "Sunday, October 11, 2026" */
  longDate: (d: Date) => string;
  /** "2026年10月" / "October 2026" */
  month: (d: Date) => string;
  /** "10月11日" / "Oct 11" */
  monthDay: (d: Date) => string;
  /** "2026年10月11日" / "Oct 11, 2026" */
  date: (d: Date) => string;
  /** "周日" / "Sun" / "日" */
  weekdayShort: (d: Date) => string;
  /** "星期日" / "Sunday" / "日曜日" */
  weekdayLong: (d: Date) => string;
  /** Monday-first one/two-letter weekday headers. */
  weekHeaders: string[];
  time: (d: Date) => string;
}

export interface I18n {
  lang: Lang;
  locale: Locale;
  t: TFn;
  fmt: Fmt;
}

function makeI18n(lang: Lang): I18n {
  const locale = LOCALES[lang];
  const t: TFn = (key, vars) => translate(lang, key, vars);
  const f = (d: Date, pattern: string) => format(d, pattern, { locale });
  const monday = startOfISOWeek(new Date(2026, 0, 5));
  return {
    lang,
    locale,
    t,
    fmt: {
      longDate: (d) => f(d, t("fmt.longDate")),
      month: (d) => f(d, t("fmt.month")),
      monthDay: (d) => f(d, t("fmt.monthDay")),
      date: (d) => f(d, t("fmt.date")),
      weekdayShort: (d) => f(d, "EEE"),
      weekdayLong: (d) => f(d, "EEEE"),
      weekHeaders: Array.from({ length: 7 }, (_, i) => f(addDays(monday, i), lang === "en" ? "EEEEEE" : "EEEEE")),
      time: (d) => f(d, "HH:mm"),
    },
  };
}

const I18nContext = createContext<I18n>(makeI18n("zh"));

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(() => makeI18n(lang), [lang]);
  // The page language picks the right CJK font (see --font in styles.css):
  // without it, Windows draws Chinese with Japanese glyph shapes.
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
  }, [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
