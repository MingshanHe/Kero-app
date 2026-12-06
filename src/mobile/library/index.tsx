// library: your papers on the phone — find one, see where you are with it, read its PDF and notes.
import "./library.css";
import { LibraryBig } from "lucide-react";
import { useI18n } from "../../i18n";
import type { HubModule } from "../modules";
import { useLoad } from "../store";
import { LIB_KEY, loadLibrary, statusOf } from "./data";
import { LibraryPage } from "./LibraryPage";

/** On the hub tile: how many are unread, or how many there are. */
function Info() {
  const { t } = useI18n();
  const { data } = useLoad(LIB_KEY, loadLibrary);
  if (!data || data.papers.length === 0) return null;
  const unread = data.papers.filter((p) => statusOf(p) === "unread").length;
  return <>{unread > 0 ? t("k.library.infoUnread", { n: unread }) : t("k.library.count", { n: data.papers.length })}</>;
}

export const libraryModule: HubModule = {
  id: "library",
  icon: LibraryBig,
  title: "k.mod.library",
  desktop: "library",
  open: (nav) => nav.push(() => <LibraryPage />),
  Info,
};
