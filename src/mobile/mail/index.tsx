// mail: a light, read-first Gmail — the inbox (Inbox.tsx), a thread (Thread.tsx),
// writing a reply or a new mail (Compose.tsx) and to-dos out of a thread (Extract.tsx).
// Labels, groups and attachments stay on the computer.
import "./mail.css";
import { Mail } from "lucide-react";
import { useI18n } from "../../i18n";
import { useM } from "../context";
import type { HubModule } from "../modules";
import { InboxPage } from "./Inbox";
import { useUnread } from "./unread";
import { mailAccounts } from "./util";

/** "3 unread" under the hub tile; nothing when everything is read (or no account). */
function UnreadInfo() {
  const { t } = useI18n();
  const m = useM();
  const emails = mailAccounts(m.info).map((a) => a.email);
  const counts = useUnread(emails.length ? `${m.sample ? "sample:" : ""}${emails.join(",")}` : "");
  const n = emails.reduce((sum, e) => sum + (counts[e] ?? 0), 0);
  return n > 0 ? <>{t("k.mail.unreadN", { n })}</> : null;
}

export const mailModule: HubModule = {
  id: "mail",
  icon: Mail,
  title: "k.mod.mail",
  desktop: "mail",
  open: (nav) => nav.push(() => <InboxPage />),
  Info: UnreadInfo,
};
