// Today's dashboard: the blocks you chose, under the day's agenda. It reads
// its inputs after the page is up, keeps what it read last time, and reads
// again when the data folder changes. Nothing here holds the page back.
import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useI18n } from "../../i18n";
import { computeStats } from "../../lib/dashboard";
import { dayStr } from "../../lib/plan";
import type { Marks, TimeSettings } from "../../lib/timeStats";
import { useM } from "../context";
import { useModules } from "../layout";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { AnnivBlock, DeadlinesBlock, ExpsBlock, FeedBlock, HeatBlock, OutputBlock, ProjectsBlock, ReadingBlock, RhythmBlock, SubsBlock, TimeBlock, WeekBlock, type Open } from "./blocks";
import { loadDash, type DashOn } from "./data";
import { TodayEdit } from "./Edit";
import { useTodayLayout, type BlockId } from "./layout";

/** Minutes of focus a day the rhythm index measures against (the command center's default). */
const FOCUS_GOAL = 240;

export function Dashboard({ now, settings, marks }: { now: Date; settings: TimeSettings; marks: Marks }) {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const mods = useModules();
  const layout = useTodayLayout();

  // A module taken off the phone (or turned off on the computer) is not read and not shown.
  const has = (id: string) => mods.some((x) => x.id === id);
  const on: DashOn = { board: has("board"), focus: has("focus"), journal: has("journal"), library: has("library"), radar: has("radar") };
  const key = `today.dash.${[on.board, on.focus, on.journal, on.library, on.radar].map((x) => (x ? 1 : 0)).join("")}`;
  const { data, loading, reload } = useLoad(key, () => loadDash(on));

  // The app read its data again (the refresh button, back in the foreground): so does the dashboard.
  const loadedAt = m.data.loadedAt;
  const seen = useRef(loadedAt);
  useEffect(() => {
    if (seen.current === loadedAt) return;
    const first = seen.current === 0;
    seen.current = loadedAt;
    if (!first) reload();
  }, [loadedAt, reload]);

  const today = dayStr(now);
  const submissions = has("submissions") ? m.data.submissions : null;
  const s = useMemo(
    () =>
      data
        ? computeStats({ today, items: data.items, projects: data.projects, submissions, sessions: data.sessions, journal: data.journal, papers: data.papers, radar: data.radar, events: null, focusGoal: FOCUS_GOAL })
        : null,
    [data, today, submissions],
  );

  const open: Open = (id) => mods.find((x) => x.id === id)?.open(nav);
  const block = (id: BlockId): ReactNode => {
    switch (id) {
      case "rhythm":
        return s && <RhythmBlock s={s} />;
      case "week":
        return s && <WeekBlock s={s} open={open} />;
      case "deadlines":
        return s && data && <DeadlinesBlock s={s} projects={data.projects} submissions={submissions} due={has("courses") ? m.data.due : []} now={now} open={open} />;
      case "projects":
        return s && <ProjectsBlock s={s} open={open} />;
      case "heat":
        return s && <HeatBlock s={s} />;
      case "feed":
        return s && <FeedBlock s={s} now={now} open={open} />;
      case "anniv":
        return <AnnivBlock list={m.data.anniversaries} />;
      case "time":
        return <TimeBlock events={m.data.events} settings={settings} marks={marks} now={now} />;
      case "exps":
        return s && <ExpsBlock s={s} open={open} />;
      case "subs":
        return s && <SubsBlock s={s} open={open} />;
      case "output":
        return s && <OutputBlock s={s} open={open} />;
      case "reading":
        return s && <ReadingBlock s={s} open={open} />;
    }
  };

  return (
    <>
      {layout.order
        .filter((id) => !layout.off.includes(id))
        .map((id) => (
          <Fragment key={id}>{block(id)}</Fragment>
        ))}
      {!data && loading && <div className="k-td-wait" aria-hidden="true" />}
      <button className="k-td-edit" onClick={() => nav.push(() => <TodayEdit />)}>
        <SlidersHorizontal size={14} />
        {t("k.td.edit")}
      </button>
    </>
  );
}
