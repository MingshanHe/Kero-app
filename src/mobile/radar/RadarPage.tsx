// The radar's first page: one day's papers, best first, with the day's reports; older days a tap
// away. Updating happens on the computer; this page can ask for it.
import { useState } from "react";
import { BookOpen, Check, ChevronLeft, ChevronRight, Clock, ExternalLink, Info, Plus, Radar, ThumbsDown } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { DayFile, Direction, RadarPaper } from "../../lib/radar/model";
import { useI18n } from "../../i18n";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Btn, Card, Chips, Empty, IconBtn, Item, List, Loading, Page, Sec, Sheet, toast } from "../ui";
import { useAsk, usePaperActions, type PaperActions } from "./actions";
import { authorsShort, bestDir, fresh, groupDay, headline, loadRadar, RADAR_KEY, scoreOf, srcLabel, todayDate, useDirs } from "./data";
import { RadarPaperPage } from "./PaperPage";
import { AboutPage, ReportPage } from "./Pages";

export function RadarPage() {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(RADAR_KEY, loadRadar);
  const dirs = useDirs();
  const actions = usePaperActions(dirs);
  const { state, asking, ask } = useAsk(data?.update ?? "idle");
  const [picked, setPicked] = useState<string | null>(null);
  const [dir, setDir] = useState("");
  const [showOther, setShowOther] = useState(false);
  const [pickDay, setPickDay] = useState(false);

  const today = todayDate();
  const days = data?.days ?? [];
  const day: DayFile | null = days.find((d) => d.date === picked) ?? days[0] ?? null;
  const at = day ? days.indexOf(day) : -1;
  const curDir = dirs.some((d) => d.id === dir) ? dir : "";
  const label = (date: string) => (date === today ? t("radar.today") : `${fmt.monthDay(new Date(date + "T12:00"))} ${fmt.weekdayShort(new Date(date + "T12:00"))}`);
  const go = (d: DayFile | undefined) => {
    if (!d) return;
    setPicked(d.date);
    setShowOther(false);
  };

  const about = <IconBtn icon={<Info size={19} />} label={t("k.radar.about")} onClick={() => nav.push(() => <AboutPage />)} />;

  // What is said about updating: a computer is at it, was asked, or can be asked.
  const status =
    state === "running" ? (
      <div className="k-banner">
        <span>{t("k.radar.running")}</span>
      </div>
    ) : state === "asked" ? (
      <div className="k-banner">
        <span>{t("k.radar.asked")}</span>
      </div>
    ) : null;
  const askBtn = (
    <Btn small busy={asking} onClick={ask}>
      {t("k.radar.ask")}
    </Btn>
  );

  if (!data) {
    return <Page title={t("k.mod.radar")}>{loading ? <Loading /> : <Empty icon={<Radar size={30} />} title={t("k.radar.loadFailed")} body={error ?? undefined} />}</Page>;
  }
  if (!day) {
    return (
      <Page title={t("k.mod.radar")} right={about}>
        {status}
        <Empty icon={<Radar size={30} />} title={t("k.radar.emptyTitle")} body={t("k.radar.emptyBody")}>
          {state === "idle" && <Btn onClick={ask} busy={asking}>{t("k.radar.ask")}</Btn>}
        </Empty>
      </Page>
    );
  }

  const g = groupDay(day.papers, curDir);
  const shown = [...g.must, ...g.worth, ...(showOther ? g.other : [])];
  const left = shown.filter((p) => !actions.marks[p.key]);
  const reports = (curDir ? dirs.filter((d) => d.id === curDir) : dirs).filter((d) => day.reports[d.id]);
  const openPaper = (p: RadarPaper) => nav.push(() => <RadarPaperPage p={p} />);
  const group = (title: string, list: RadarPaper[]) =>
    list.length > 0 && (
      <Sec title={title ? `${title} · ${list.length}` : undefined}>
        {list.map((p) => (
          <PaperCard key={p.key} p={p} dirs={dirs} dir={curDir} actions={actions} onOpen={() => openPaper(p)} />
        ))}
      </Sec>
    );

  return (
    <Page title={t("k.mod.radar")} right={about}>
      {status}
      {state === "idle" && days[0].date !== today && (
        <div className="k-banner">
          <span>{t("k.radar.noToday")}</span>
          {askBtn}
        </div>
      )}

      <div className="k-radar-days">
        <button className="k-radar-step" disabled={at >= days.length - 1} aria-label={t("radar.prevDay")} onClick={() => go(days[at + 1])}>
          <ChevronLeft size={20} />
        </button>
        <button className="k-radar-day" onClick={() => setPickDay(true)}>
          <b>{label(day.date)}</b>
          <small>{t("k.radar.dayCount", { n: g.must.length + g.worth.length + g.other.length })}</small>
        </button>
        <button className="k-radar-step" disabled={at <= 0} aria-label={t("radar.nextDay")} onClick={() => go(days[at - 1])}>
          <ChevronRight size={20} />
        </button>
      </div>

      {dirs.length > 1 && (
        <Chips
          value={curDir}
          options={[{ id: "", label: t("radar.allDirs") }, ...dirs.map((d) => ({ id: d.id, label: d.name }))]}
          onChange={(id) => {
            setDir(id);
            setShowOther(false);
          }}
        />
      )}

      {reports.length > 0 && (
        <Sec title={t("k.radar.report")}>
          <List>
            {reports.map((d) => (
              <Item
                key={d.id}
                title={headline(day.reports[d.id].md)}
                sub={dirs.length > 1 ? d.name : undefined}
                chevron
                onClick={() => nav.push(() => <ReportPage title={d.name} report={day.reports[d.id]} papers={day.papers} />)}
              />
            ))}
          </List>
        </Sec>
      )}

      {shown.length === 0 && g.other.length === 0 && <Empty title={t("k.radar.noneDir")} />}
      {group(g.hasAi ? t("radar.g.must") : t("radar.g.top"), g.must)}
      {group(t("radar.g.worth"), g.worth)}
      {g.other.length > 0 && (
        <button className="k-linkbtn k-radar-more" onClick={() => setShowOther((s) => !s)}>
          {t("radar.g.other", { n: g.other.length })}
        </button>
      )}
      {showOther && group("", g.other)}
      {left.length > 0 && (
        <div className="k-radar-rest">
          <Btn kind="ghost" small icon={<Check size={15} />} onClick={() => actions.allRead(left)}>
            {t("radar.markRest")}
          </Btn>
        </div>
      )}

      {pickDay && (
        <Sheet title={t("k.radar.pickDay")} onClose={() => setPickDay(false)}>
          <List>
            {days.map((d) => (
              <Item
                key={d.date}
                title={label(d.date)}
                tone={d.date === day.date ? "tint" : undefined}
                value={t("k.radar.dayNew", { n: fresh(d, actions.marks).length, total: d.papers.length })}
                onClick={() => {
                  go(d);
                  setPickDay(false);
                }}
              />
            ))}
          </List>
        </Sheet>
      )}
    </Page>
  );
}

/** One paper of the list: what it is and why it matters; tap for the rest. */
function PaperCard({ p, dirs, dir, actions, onOpen }: { p: RadarPaper; dirs: Direction[]; dir: string; actions: PaperActions; onOpen: () => void }) {
  const { t } = useI18n();
  const m = actions.marks[p.key];
  const score = scoreOf(p, dir);
  // With every direction shown, say which one the paper is for.
  const d = !dir && dirs.length > 1 ? bestDir(p, dirs) : undefined;
  const where = [d?.name, p.src?.[0] ? srcLabel(p.src[0]) : p.venue].filter(Boolean).join(" · ");
  const dim = m?.vote === "down" || (!!m && !m.vote && m.state === "read");
  const paperId = m?.paperId;

  return (
    <Card className={`k-radar-paper${dim ? " dim" : ""}`}>
      <button className="k-radar-main" onClick={onOpen}>
        <span className="k-radar-top">
          {score > 0 && <b className="k-radar-score k-num">{score.toFixed(1)}</b>}
          <span className="k-radar-where">{where}</span>
        </span>
        <span className="k-radar-title">{p.title}</span>
        <span className="k-radar-authors">{authorsShort(p)}</span>
        {p.sum && <span className="k-radar-sum">{p.sum}</span>}
        {p.why && <span className="k-radar-why">{p.why}</span>}
      </button>
      <div className="k-radar-acts">
        {paperId ? (
          <Btn small icon={<BookOpen size={15} />} onClick={() => actions.openInLibrary(paperId)}>
            {t("k.radar.inLibrary")}
          </Btn>
        ) : (
          <Btn small icon={<Plus size={15} />} busy={actions.adding === p.key} onClick={() => actions.add(p)}>
            {t("radar.add")}
          </Btn>
        )}
        <span className="k-grow" />
        <button className={`k-radar-act${m?.state === "later" ? " on" : ""}`} aria-label={t("k.radar.later")} aria-pressed={m?.state === "later"} disabled={m?.state === "added"} onClick={() => actions.toggleLater(p)}>
          <Clock size={18} />
        </button>
        <button className={`k-radar-act${m?.vote === "down" ? " on" : ""}`} aria-label={t("k.radar.down")} aria-pressed={m?.vote === "down"} onClick={() => actions.toggleDown(p)}>
          <ThumbsDown size={18} />
        </button>
        {p.url && (
          <button className="k-radar-act" aria-label={t("radar.openSource")} onClick={() => void api.openUrl(p.url).catch((e) => toast(errorText(e)))}>
            <ExternalLink size={18} />
          </button>
        )}
      </div>
    </Card>
  );
}
