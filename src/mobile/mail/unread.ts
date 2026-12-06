// Unread counts of the inboxes: shared by the hub tile and the inbox page, and
// asked again after anything that changes them (a mail read, archived, trashed).
import { useEffect, useState } from "react";
import { api } from "../../lib/api";

let counts: Record<string, number> = {};
const NONE: Record<string, number> = {};
const watchers = new Set<() => void>();

export function refreshUnread() {
  api
    .gmailUnreadCounts()
    .then((c) => {
      counts = c;
      watchers.forEach((f) => f());
    })
    .catch(() => {});
}

/** Unread threads per account (empty until loaded). `key` names the accounts in use: "" = none,
 *  and a new key asks again. */
export function useUnread(key: string): Record<string, number> {
  const [, redraw] = useState(0);
  useEffect(() => {
    const on = () => redraw((n) => n + 1);
    watchers.add(on);
    if (key) refreshUnread();
    return () => {
      watchers.delete(on);
    };
  }, [key]);
  return key ? counts : NONE;
}
