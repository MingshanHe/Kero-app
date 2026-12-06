// One submission: where it stands, its dates, the timeline and the notes;
// and the short form for a new one.
import { useState } from "react";
import { Check as CheckIcon } from "lucide-react";
import { useI18n } from "../../i18n";
import { errorText } from "../../lib/api";
import { fromYmd } from "../../lib/dates";
import { daysUntil, STATUSES } from "../../lib/records";
import type { Submission, SubmissionStatus } from "../../lib/types";
import { useM } from "../context";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Empty, Field, Item, List, Loading, Note, Page, Sec, Sheet, Tag, toast } from "../ui";
import { currentStageDays, dueText, isActive, loadSubs, newSubmission, saveSub, stages, STATUS_KEY, STATUS_TONE, SUBS_KEY, withStatus } from "./model";

const isYmd = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

export function SubmissionDetail({ id }: { id: string }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const { data, loading, set } = useLoad(SUBS_KEY, loadSubs);
  const [picking, setPicking] = useState(false);
  const s = data?.find((x) => x.id === id);
  if (!data || !s) return <Page title={t("k.mod.submissions")}>{!data && loading ? <Loading /> : <Empty title={t("k.submissions.gone")} />}</Page>;

  const save = async (next: Submission) => {
    set(data.map((x) => (x.id === next.id ? next : x)));
    try {
      await saveSub(next);
      void m.reload();
    } catch (e) {
      toast(errorText(e));
    }
    // Other pages showing the list read it again (and this one, if the save failed).
    invalidate(SUBS_KEY);
  };

  const day = (d: string) => (isYmd(d) ? fmt.date(fromYmd(d)) : "");
  const days = currentStageDays(s);
  const n = isActive(s) ? daysUntil(s.deadline) : null;
  const timeline = [...stages(s)].reverse();
  const answered = s.reviews.filter((r) => r.done).length;

  return (
    <Page title={s.venue || t("k.mod.submissions")}>
      <Card>
        <div className="k-submissions-title">{s.title || t("sub.untitled")}</div>
        {s.venue && <div className="k-mute k-small">{s.venue}</div>}
        <div className="k-submissions-now">
          <Tag tone={STATUS_TONE[s.status]}>{t(STATUS_KEY[s.status])}</Tag>
          {days !== null && <span className="k-small k-mute">{t("sub.dayN", { n: days })}</span>}
          <span className="k-grow" />
          <Btn small onClick={() => setPicking(true)}>
            {t("k.submissions.changeStatus")}
          </Btn>
        </div>
      </Card>
      {n !== null && n <= 7 && (
        <Card tone="warn">
          <span className="k-strong">{t("k.submissions.dueLine", { date: fmt.monthDay(fromYmd(s.deadline)), left: dueText(t, n) })}</span>
        </Card>
      )}

      <Sec title={t("k.submissions.dates")}>
        <div className="k-card flush">
          <Field label={t("sub.field.deadline")}>
            <input type="date" value={s.deadline} onChange={(e) => void save({ ...s, deadline: e.target.value })} />
          </Field>
          {s.submittedAt && <Item title={t("sub.field.submittedAt")} value={day(s.submittedAt)} />}
          {s.decisionAt && <Item title={t("sub.field.decisionAt")} value={day(s.decisionAt)} />}
          {s.manuscriptId && <Item title={t("sub.field.manuscriptId")} value={s.manuscriptId} />}
          {s.coauthors.length > 0 && <Item title={t("sub.field.coauthors")} value={s.coauthors.join(", ")} />}
          {s.reviews.length > 0 && <Item title={t("sub.reviews")} value={t("sub.reviewProgress", { done: answered, total: s.reviews.length })} />}
        </div>
      </Sec>

      <Sec title={t("sub.timeline")}>
        {timeline.length === 0 ? (
          <Card tone="plain">
            <span className="k-mute">{t("sub.noEntries")}</span>
          </Card>
        ) : (
          <List>
            {timeline.map(({ h, end, ongoing, days: len }, i) => (
              <div key={h.id ?? `row-${i}`} className="k-item">
                <span className="k-item-main">
                  <span className="k-submissions-stage">
                    <Tag tone={STATUS_TONE[h.status]}>{t(STATUS_KEY[h.status])}</Tag>
                    {h.date && (ongoing || end) && <small>{ongoing ? t("sub.dayN", { n: len + 1 }) : t("sub.days", { n: len })}</small>}
                  </span>
                  <span className="k-item-sub">
                    {day(h.date)}
                    {ongoing ? ` → ${t("sub.toNow")}` : end && end !== h.date ? ` → ${day(end)}` : ""}
                  </span>
                  {h.note && <span className="k-submissions-note">{h.note}</span>}
                </span>
              </div>
            ))}
          </List>
        )}
      </Sec>

      {s.body.trim() && (
        <Sec title={t("sub.notes")}>
          <Card>
            <Markdown text={s.body} />
          </Card>
        </Sec>
      )}
      <Note>{t("k.submissions.filesNote")}</Note>

      {picking && (
        <StatusSheet
          current={s.status}
          onClose={() => setPicking(false)}
          onPick={(status, note) => {
            setPicking(false);
            void save(withStatus(s, status, note));
          }}
        />
      )}
    </Page>
  );
}

/** Pick the new status, with a line for the timeline if wanted. */
function StatusSheet({ current, onClose, onPick }: { current: SubmissionStatus; onClose: () => void; onPick: (status: SubmissionStatus, note: string) => void }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(current);
  const [note, setNote] = useState("");
  return (
    <Sheet title={t("k.submissions.changeStatus")} onClose={onClose} onDone={() => onPick(status, note)} doneDisabled={status === current}>
      <List>
        {STATUSES.map((st) => (
          <Item key={st} title={t(STATUS_KEY[st])} onClick={() => setStatus(st)} tone={st === status ? "tint" : undefined} trail={st === status ? <CheckIcon size={18} className="k-submissions-check" /> : undefined} />
        ))}
      </List>
      <div className="k-card flush">
        <Field label={t("k.submissions.note")}>
          <input value={note} placeholder={t("k.submissions.notePh")} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

/** A new submission: its title, where it goes and the deadline. The rest is filled in later. */
export function NewSubmission({ venue = "", deadline = "" }: { venue?: string; deadline?: string }) {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const [title, setTitle] = useState("");
  const [where, setWhere] = useState(venue);
  const [due, setDue] = useState(deadline);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveSub(newSubmission(title.trim(), where.trim(), due));
      invalidate(SUBS_KEY);
      void m.reload();
      toast(t("k.submissions.added"));
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Page
      title={t("sub.new")}
      footer={
        <Btn kind="fill" wide busy={busy} disabled={!title.trim()} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      <div className="k-card flush">
        <Field label={t("sub.field.title")} stack>
          <textarea rows={2} value={title} placeholder={t("k.submissions.titlePh")} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("sub.field.venue")}>
          <input value={where} placeholder="IROS 2027" onChange={(e) => setWhere(e.target.value)} />
        </Field>
        <Field label={t("sub.field.deadline")}>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </div>
      <Note>{t("k.submissions.newNote")}</Note>
    </Page>
  );
}
