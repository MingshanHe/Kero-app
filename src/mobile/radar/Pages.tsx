// The radar's two small pages: a direction's report for a day, and what the radar is set to follow.
import { Radar } from "lucide-react";
import type { RadarPaper, Report } from "../../lib/radar/model";
import { useI18n } from "../../i18n";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Btn, Card, Empty, Item, List, Loading, Note, Page, Sec, Tag } from "../ui";
import { useAsk } from "./actions";
import { DIRS_KEY, loadDirs, loadRadar, RADAR_KEY } from "./data";
import { RadarPaperPage } from "./PaperPage";

/** A direction's daily report, and the papers it was written from ([P1], [P2]… in the text). */
export function ReportPage({ title, report, papers }: { title: string; report: Report; papers: RadarPaper[] }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const cited = report.papers.map((k, i) => ({ n: i + 1, p: papers.find((x) => x.key === k) })).filter((c): c is { n: number; p: RadarPaper } => !!c.p);
  const when = new Date(report.at);
  return (
    <Page title={title}>
      <Card>
        <Markdown text={report.md} />
      </Card>
      {!Number.isNaN(when.getTime()) && <Note>{t("radar.reportBy", { model: report.model, time: fmt.time(when) })}</Note>}
      {cited.length > 0 && (
        <Sec title={t("k.radar.reportPapers")}>
          <List>
            {cited.map(({ n, p }) => (
              <Item key={p.key} lead={<span className="k-radar-ref k-num">P{n}</span>} title={p.title} chevron onClick={() => nav.push(() => <RadarPaperPage p={p} />)} />
            ))}
          </List>
        </Sec>
      )}
    </Page>
  );
}

/** What the radar follows (read-only: directions and sources are set on the computer). */
export function AboutPage() {
  const { t } = useI18n();
  const { data, loading } = useLoad(DIRS_KEY, loadDirs);
  const radar = useLoad(RADAR_KEY, loadRadar);
  const { state, asking, ask } = useAsk(radar.data?.update ?? "idle");
  const dirs = data?.dirs ?? [];

  return (
    <Page
      title={t("k.radar.about")}
      footer={
        <Btn kind="soft" busy={asking} disabled={state !== "idle"} onClick={ask}>
          {t(state === "running" ? "k.radar.running" : state === "asked" ? "k.radar.asked" : "k.radar.ask")}
        </Btn>
      }
    >
      <Card tone="tint">{t("k.radar.aboutBody")}</Card>
      {!data && loading ? (
        <Loading />
      ) : dirs.length === 0 ? (
        <Empty icon={<Radar size={30} />} title={t("k.radar.noDirs")} body={t("k.radar.noDirsBody")} />
      ) : (
        <Sec title={t("k.radar.dirs")}>
          {dirs.map((d) => (
            <Card key={d.id}>
              <div className="k-radar-dirname">{d.name}</div>
              {d.desc && <div className="k-radar-dirdesc">{d.desc}</div>}
              {(d.cats.length > 0 || d.plus.length > 0 || d.must.length > 0) && (
                <div className="k-radar-tags">
                  {d.cats.map((x) => (
                    <Tag key={`c-${x}`} tone="tint">
                      {x}
                    </Tag>
                  ))}
                  {[...d.must, ...d.plus].slice(0, 16).map((x, i) => (
                    <Tag key={`w-${i}`}>{x}</Tag>
                  ))}
                </div>
              )}
              {d.authors.length > 0 && <div className="k-radar-dirpeople">{t("k.radar.people", { names: d.authors.map((a) => a.name).join(", ") })}</div>}
            </Card>
          ))}
          <Note>{t("k.radar.dirsHint")}</Note>
        </Sec>
      )}
    </Page>
  );
}
