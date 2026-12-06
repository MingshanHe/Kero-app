// Small helpers of the phone's mail pages.
import { isSameDay, isSameYear } from "date-fns";
import type { Fmt } from "../../i18n";
import { htmlToText } from "../../lib/mailText";
import { GMAIL_SCOPE, type AppInfo, type GoogleAccount, type MailMessage } from "../../lib/types";

/** The Google accounts whose mail can be read (signed in with the mail permission). */
export const mailAccounts = (info: AppInfo): GoogleAccount[] => info.accounts.filter((a) => a.scopes?.includes(GMAIL_SCOPE));

/** A message as plain text (HTML-only mail is turned into text, as the computer does for quotes). */
export const bodyText = (m: MailMessage): string => (m.text && m.text.trim() ? m.text : htmlToText(m.html ?? ""));

/** A time today, a day this year, a full date before that. */
export function dateLabel(ms: number, fmt: Fmt): string {
  const d = new Date(ms);
  const now = new Date();
  if (isSameDay(d, now)) return fmt.time(d);
  if (isSameYear(d, now)) return fmt.monthDay(d);
  return fmt.date(d);
}

export const sameThread = (a: { account: string; id: string }, b: { account: string; id: string }) => a.id === b.id && a.account === b.account;
