// Positions I am looking at (postdoc, PhD, RA…) on the phone: where each
// application stands, by stage; one position's page; adding a new one.
import "./jobs.css";
import { useState } from "react";
import { Briefcase, ChevronRight, Plus } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { fromYmd } from "../../lib/dates";
import { JOB_STATUSES, type Job, type JobStatus } from "../../lib/jobs";
import { daysUntil } from "../../lib/records";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Btn, Card, Chips, Empty, IconBtn, List, Loading, Page, Tag } from "../ui";
import { byDeadline, dueText, isActive, JOBS_KEY, loadJobs, STATUS_TONE } from "./model";
import { JobDetail, NewJob } from "./Detail";

type Filter = "active" | "all" | JobStatus;

function JobsPage() {
  const { t } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(JOBS_KEY, loadJobs);
  const [filter, setFilter] = useState<Filter>("active");
  const add = () => nav.push(() => <NewJob />);
  const jobs = data ?? [];
  const count = (s: JobStatus) => jobs.filter((j) => j.status === s).length;
  const options: { id: Filter; label: string; n: number }[] = [
    { id: "active", label: t("k.jobs.active"), n: jobs.filter(isActive).length },
    ...JOB_STATUSES.filter((s) => count(s) > 0).map((s) => ({ id: s as Filter, label: t(`jobs.status.${s}` as TKey), n: count(s) })),
    { id: "all", label: t("jobs.kind.all"), n: jobs.length },
  ];
  const visible = jobs.filter((j) => (filter === "all" ? true : filter === "active" ? isActive(j) : j.status === filter)).sort(byDeadline);
  return (
    <Page title={t("k.mod.jobs")} right={<IconBtn icon={<Plus size={20} />} label={t("jobs.new")} onClick={add} />}>
      {!data ? (
        loading ? (
          <Loading />
        ) : (
          <Empty title={error ?? t("jobs.emptyTitle")} />
        )
      ) : jobs.length === 0 ? (
        <Empty icon={<Briefcase size={28} />} title={t("jobs.emptyTitle")} body={t("k.jobs.emptyBody")}>
          <Btn kind="fill" icon={<Plus size={17} />} onClick={add}>
            {t("jobs.new")}
          </Btn>
        </Empty>
      ) : (
        <>
          <Chips<Filter> value={filter} options={options} onChange={setFilter} />
          {visible.length > 0 ? (
            <List>
              {visible.map((j) => (
                <JobRow key={j.id} j={j} onOpen={() => nav.push(() => <JobDetail id={j.id} />)} />
              ))}
            </List>
          ) : (
            <Card tone="plain">
              <span className="k-mute">{t("k.jobs.noneHere")}</span>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}

function JobRow({ j, onOpen }: { j: Job; onOpen: () => void }) {
  const { t, fmt } = useI18n();
  const n = isActive(j) ? daysUntil(j.deadline) : null;
  const where = [j.institution, [j.city, j.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  return (
    <button className="k-item tap" onClick={onOpen}>
      <span className="k-item-main">
        <span className="k-item-title">{j.title || t("jobs.untitled")}</span>
        {where && <span className="k-item-sub">{where}</span>}
        {n !== null && <span className={`k-jobs-due${n < 0 ? " late" : n <= 7 ? " soon" : ""}`}>{t("k.jobs.dueLine", { date: fmt.monthDay(fromYmd(j.deadline)), left: dueText(t, n) })}</span>}
      </span>
      <span className="k-jobs-side">
        <Tag tone={STATUS_TONE[j.status]}>{t(`jobs.status.${j.status}` as TKey)}</Tag>
        {j.sample && <small>{t("jobs.sample")}</small>}
      </span>
      <ChevronRight className="k-item-chev" size={17} />
    </button>
  );
}

/** On the hub tile: how many applications are still going. */
function Info() {
  const { t } = useI18n();
  const { data } = useLoad(JOBS_KEY, loadJobs);
  const n = (data ?? []).filter(isActive).length;
  return n > 0 ? <>{t("k.jobs.info", { n })}</> : null;
}

export const jobsModule: HubModule = {
  id: "jobs",
  icon: Briefcase,
  title: "k.mod.jobs",
  desktop: "jobs",
  open: (nav) => nav.push(() => <JobsPage />),
  Info,
};
