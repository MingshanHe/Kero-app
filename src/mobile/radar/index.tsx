// radar: the papers the computer's radar found for you, to look through on the phone.
import "./radar.css";
import { Radar } from "lucide-react";
import { useI18n } from "../../i18n";
import type { HubModule } from "../modules";
import { useNav, type Nav } from "../nav";
import { useLoad } from "../store";
import { Item, List, Sec } from "../ui";
import { authorsShort, fresh, loadToday, TODAY_KEY, useMarks } from "./data";
import { RadarPage } from "./RadarPage";
import { RadarPaperPage } from "./PaperPage";

const open = (nav: Nav) => nav.push(() => <RadarPage />);

/** Today's papers you haven't looked at (nothing while today's file or the marks aren't there). */
function useFresh() {
  const { data: day } = useLoad(TODAY_KEY, loadToday);
  const { marks, ready } = useMarks();
  return day && ready ? fresh(day, marks) : [];
}

/** On the hub tile: how many new papers today. */
function Info() {
  const { t } = useI18n();
  const n = useFresh().length;
  return n > 0 ? <>{t("k.radar.info", { n })}</> : null;
}

/** On Today: the three best papers of the day, while there are unread ones. */
function Section() {
  const { t } = useI18n();
  const nav = useNav();
  const list = useFresh();
  if (list.length === 0) return null;
  return (
    <Sec title={`${t("k.radar.today")} · ${list.length}`} action={<button onClick={() => open(nav)}>{t("m.seeAll")}</button>}>
      <List>
        {list.slice(0, 3).map((p) => (
          <Item key={p.key} title={p.title} sub={p.sum || p.why || authorsShort(p)} onClick={() => nav.push(() => <RadarPaperPage p={p} />)} />
        ))}
      </List>
    </Sec>
  );
}

export const radarModule: HubModule = {
  id: "radar",
  icon: Radar,
  title: "k.mod.radar",
  desktop: "library",
  open,
  Info,
  Section,
};
