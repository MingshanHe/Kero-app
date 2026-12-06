// Submissions on the phone: my papers and where each one stands, the deadlines
// of the venues I follow, and a warning on Today when a deadline is close.
// The files of a submission stay on the computer (they are not synced).
import "./submissions.css";
import { useState } from "react";
import { ChevronRight, Plus, Send } from "lucide-react";
import { useI18n } from "../../i18n";
import { fromYmd } from "../../lib/dates";
import { daysUntil } from "../../lib/records";
import type { Submission } from "../../lib/types";
import { useM } from "../context";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Btn, Card, Empty, IconBtn, List, Loading, Page, Sec, Segmented, Tag } from "../ui";
import { byDeadline, currentStageDays, dueText, isActive, loadSubs, STATUS_KEY, STATUS_TONE, SUBS_KEY } from "./model";
import { NewSubmission, SubmissionDetail } from "./Detail";
import { FollowPage, WatchList } from "./Watch";

type Seg = "mine" | "watch";

function SubmissionsPage() {
  const { t } = useI18n();
  const nav = useNav();
  const [seg, setSeg] = useState<Seg>("mine");
  const add = () => nav.push(() => (seg === "mine" ? <NewSubmission /> : <FollowPage />));
  return (
    <Page title={t("k.mod.submissions")} right={<IconBtn icon={<Plus size={20} />} label={seg === "mine" ? t("sub.new") : t("watch.follow")} onClick={add} />}>
      <div className="k-submissions-seg">
        <Segmented<Seg>
          value={seg}
          options={[
            { id: "mine", label: t("k.submissions.mine") },
            { id: "watch", label: t("k.submissions.deadlines") },
          ]}
          onChange={setSeg}
        />
      </div>
      {seg === "mine" ? <Mine /> : <WatchList />}
    </Page>
  );
}

/** My submissions: the ones still going first, the finished ones folded away. */
function Mine() {
  const { t } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(SUBS_KEY, loadSubs);
  const [showClosed, setShowClosed] = useState(false);
  if (!data) return loading ? <Loading /> : <Empty title={error ?? t("k.submissions.empty")} />;
  const open = (s: Submission) => nav.push(() => <SubmissionDetail id={s.id} />);
  const active = data.filter(isActive).sort(byDeadline);
  const closed = data.filter((s) => !isActive(s)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (data.length === 0) {
    return (
      <Empty icon={<Send size={28} />} title={t("k.submissions.empty")} body={t("k.submissions.emptyBody")}>
        <Btn kind="fill" icon={<Plus size={17} />} onClick={() => nav.push(() => <NewSubmission />)}>
          {t("sub.new")}
        </Btn>
      </Empty>
    );
  }
  return (
    <>
      <Sec title={t("k.submissions.active", { n: active.length })}>
        {active.length > 0 ? (
          <List>
            {active.map((s) => (
              <SubRow key={s.id} s={s} onOpen={() => open(s)} />
            ))}
          </List>
        ) : (
          <Card tone="plain">
            <span className="k-mute">{t("k.submissions.noneActive")}</span>
          </Card>
        )}
      </Sec>
      {closed.length > 0 && (
        <Sec title={t("k.submissions.closed", { n: closed.length })} action={<button onClick={() => setShowClosed((v) => !v)}>{showClosed ? t("k.submissions.hide") : t("k.submissions.show")}</button>}>
          {showClosed && (
            <List>
              {closed.map((s) => (
                <SubRow key={s.id} s={s} onOpen={() => open(s)} />
              ))}
            </List>
          )}
        </Sec>
      )}
    </>
  );
}

function SubRow({ s, onOpen }: { s: Submission; onOpen: () => void }) {
  const { t, fmt } = useI18n();
  const days = currentStageDays(s);
  const n = isActive(s) ? daysUntil(s.deadline) : null;
  return (
    <button className="k-item tap" onClick={onOpen}>
      <span className="k-item-main">
        <span className="k-item-title">{s.title || t("sub.untitled")}</span>
        {s.venue && <span className="k-item-sub">{s.venue}</span>}
        {n !== null && (
          <span className={`k-submissions-due${n < 0 ? " late" : n <= 7 ? " soon" : ""}`}>{t("k.submissions.dueLine", { date: fmt.monthDay(fromYmd(s.deadline)), left: dueText(t, n) })}</span>
        )}
      </span>
      <span className="k-submissions-side">
        <Tag tone={STATUS_TONE[s.status]}>{t(STATUS_KEY[s.status])}</Tag>
        {days !== null && <small>{t("sub.dayN", { n: days })}</small>}
      </span>
      <ChevronRight className="k-item-chev" size={17} />
    </button>
  );
}

/** On the hub tile: how many are still going. */
function Info() {
  const { t } = useI18n();
  const n = useM().data.submissions.filter(isActive).length;
  return n > 0 ? <>{t("k.submissions.info", { n })}</> : null;
}

/** On Today: only when a deadline of mine is at most a week away. */
function TodaySection() {
  const { t } = useI18n();
  const nav = useNav();
  const soon = useM()
    .data.submissions.filter(isActive)
    .map((s) => ({ s, n: daysUntil(s.deadline) }))
    .filter((x): x is { s: Submission; n: number } => x.n !== null && x.n >= 0 && x.n <= 7)
    .sort((a, b) => a.n - b.n);
  if (soon.length === 0) return null;
  const { s, n } = soon[0];
  const title = s.title || s.venue || t("sub.untitled");
  return (
    <Sec>
      <Card tone="warn" onClick={() => nav.push(() => <SubmissionDetail id={s.id} />)}>
        <div className="k-submissions-warn">
          <Send size={18} />
          <span className="k-grow">{n === 0 ? t("k.submissions.todayNow", { title }) : t("k.submissions.todayIn", { title, n })}</span>
        </div>
        {soon.length > 1 && <div className="k-submissions-more">{t("k.submissions.todayMore", { n: soon.length - 1 })}</div>}
      </Card>
    </Sec>
  );
}

export const submissionsModule: HubModule = {
  id: "submissions",
  icon: Send,
  title: "k.mod.submissions",
  desktop: "submissions",
  open: (nav) => nav.push(() => <SubmissionsPage />),
  Info,
  Section: TodaySection,
};
