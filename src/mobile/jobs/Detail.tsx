// One position: its stage (move it on, or change it), the dates, the link, the
// history and my notes; the notes editor; and the short form for a new one.
import { useState } from "react";
import { Check as CheckIcon, ExternalLink } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { fromYmd } from "../../lib/dates";
import { JOB_KINDS, JOB_STATUSES, type Job, type JobKind, type JobStatus } from "../../lib/jobs";
import { daysUntil } from "../../lib/records";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Empty, Field, Item, List, Loading, Page, Sec, Sheet, Tag, toast } from "../ui";
import { deleteJob, dueText, historyOf, isActive, JOBS_KEY, loadJobs, newJob, nextStage, PIPELINE, saveJob, STATUS_TONE, withStatus } from "./model";

const isYmd = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

export function JobDetail({ id }: { id: string }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const { data, loading, set } = useLoad(JOBS_KEY, loadJobs);
  const [picking, setPicking] = useState(false);
  const j = data?.find((x) => x.id === id);
  if (!data || !j) return <Page title={t("k.mod.jobs")}>{!data && loading ? <Loading /> : <Empty title={t("k.jobs.gone")} />}</Page>;

  const save = async (next: Job) => {
    set(data.map((x) => (x.id === next.id ? next : x)));
    try {
      await saveJob(next);
    } catch (e) {
      toast(errorText(e));
    }
    // Other pages showing the list read it again (and this one, if the save failed).
    invalidate(JOBS_KEY);
  };
  const remove = async () => {
    try {
      if (!(await api.confirm(t("jobs.deleteConfirm", { title: j.title || t("jobs.untitled") })))) return;
      await deleteJob(j.id);
      nav.pop();
      invalidate(JOBS_KEY);
    } catch (e) {
      toast(errorText(e));
    }
  };

  const status = (s: JobStatus) => t(`jobs.status.${s}` as TKey);
  const day = (d: string) => (isYmd(d) ? fmt.date(fromYmd(d)) : d);
  const step = PIPELINE.indexOf(j.status);
  const next = nextStage(j);
  const n = isActive(j) ? daysUntil(j.deadline) : null;
  const where = [j.institution, j.group].filter(Boolean).join(" · ");
  const place = [j.city, j.country].filter(Boolean).join(", ");
  const history = historyOf(j);

  return (
    <Page title={j.institution || t("k.mod.jobs")}>
      <Card>
        <div className="k-jobs-title">{j.title || t("jobs.untitled")}</div>
        {where && <div className="k-mute k-small">{where}</div>}
        <div className="k-jobs-tags">
          <Tag>{t(`jobs.kind.${j.kind}` as TKey)}</Tag>
          {j.sample && <Tag tone="mute">{t("jobs.sample")}</Tag>}
          {place && <span className="k-small k-mute">{place}</span>}
        </div>
      </Card>

      <Card>
        <div className="k-jobs-stage">
          <span className="k-mute k-small">{t("jobs.field.status")}</span>
          <Tag tone={STATUS_TONE[j.status]}>{status(j.status)}</Tag>
        </div>
        <div className="k-jobs-steps" aria-hidden="true">
          {PIPELINE.map((s, i) => (
            <i key={s} className={step >= 0 && i <= step ? "on" : ""} />
          ))}
        </div>
        <div className="k-jobs-ends">
          <span>{status(PIPELINE[0])}</span>
          <span>{status(PIPELINE[PIPELINE.length - 1])}</span>
        </div>
        <div className="k-jobs-actions">
          {next && (
            <Btn kind="fill" onClick={() => void save(withStatus(j, next))}>
              {t("k.jobs.advance", { stage: status(next) })}
            </Btn>
          )}
          <Btn kind="soft" onClick={() => setPicking(true)}>
            {t("k.jobs.changeStage")}
          </Btn>
        </div>
      </Card>
      {n !== null && n <= 7 && (
        <Card tone="warn">
          <span className="k-strong">{t("k.jobs.dueLine", { date: fmt.monthDay(fromYmd(j.deadline)), left: dueText(t, n) })}</span>
        </Card>
      )}

      <Sec title={t("k.jobs.facts")}>
        <div className="k-card flush">
          <Field label={t("jobs.field.deadline")}>
            <input type="date" value={j.deadline} onChange={(e) => void save({ ...j, deadline: e.target.value })} />
          </Field>
          {j.start && <Item title={t("jobs.field.start")} value={day(j.start)} />}
          {j.duration && <Item title={t("jobs.field.duration")} value={j.duration} />}
          {j.funding && <Item title={t("jobs.field.funding")} value={j.funding} />}
          {j.fields.length > 0 && <Item title={t("jobs.field.fields")} value={j.fields.join(", ")} />}
          {j.source && <Item title={t("jobs.field.source")} value={j.source} />}
          {j.url && <Item title={t("jobs.openLink")} tone="tint" trail={<ExternalLink size={16} className="k-jobs-out" />} onClick={() => void api.openUrl(j.url).catch((e) => toast(errorText(e)))} />}
        </div>
      </Sec>

      {j.requirements.trim() && (
        <Sec title={t("jobs.field.requirements")}>
          <Card>
            <div className="k-jobs-plain">{j.requirements}</div>
          </Card>
        </Sec>
      )}

      {history.length > 0 && (
        <Sec title={t("jobs.timeline")}>
          <List>
            {history.map((h) => (
              <div key={h.id} className="k-item">
                <span className="k-item-main">
                  <span className="k-jobs-entry">
                    <Tag tone={STATUS_TONE[h.status]}>{status(h.status)}</Tag>
                    <small>{day(h.date)}</small>
                  </span>
                  {h.note && <span className="k-jobs-note">{h.note}</span>}
                </span>
              </div>
            ))}
          </List>
        </Sec>
      )}

      <Sec title={t("jobs.notes")} action={<button onClick={() => nav.push(() => <NotesEdit id={j.id} first={j.body} />)}>{t("k.jobs.editNotes")}</button>}>
        {j.body.trim() ? (
          <Card>
            <Markdown text={j.body} />
          </Card>
        ) : (
          <Card tone="plain">
            <span className="k-mute">{t("jobs.notesPh")}</span>
          </Card>
        )}
      </Sec>

      <Sec>
        <Btn kind="danger" wide onClick={() => void remove()}>
          {t("k.jobs.delete")}
        </Btn>
      </Sec>

      {picking && (
        <StageSheet
          current={j.status}
          onClose={() => setPicking(false)}
          onPick={(s) => {
            setPicking(false);
            void save(withStatus(j, s));
          }}
        />
      )}
    </Page>
  );
}

function StageSheet({ current, onClose, onPick }: { current: JobStatus; onClose: () => void; onPick: (s: JobStatus) => void }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(current);
  return (
    <Sheet title={t("k.jobs.changeStage")} onClose={onClose} onDone={() => onPick(status)} doneDisabled={status === current}>
      <List>
        {JOB_STATUSES.map((s) => (
          <Item key={s} title={t(`jobs.status.${s}` as TKey)} onClick={() => setStatus(s)} tone={s === status ? "tint" : undefined} trail={s === status ? <CheckIcon size={18} className="k-jobs-check" /> : undefined} />
        ))}
      </List>
    </Sheet>
  );
}

/** My notes on a position, as plain Markdown text. */
function NotesEdit({ id, first }: { id: string; first: string }) {
  const { t } = useI18n();
  const nav = useNav();
  const [text, setText] = useState(first);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      // The position as it is now on disk: only the notes change.
      const cur = (await loadJobs()).find((x) => x.id === id);
      if (!cur) throw new Error(t("k.jobs.gone"));
      await saveJob({ ...cur, body: text });
      invalidate(JOBS_KEY);
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Page
      title={t("jobs.notes")}
      footer={
        <Btn kind="fill" wide busy={busy} disabled={text === first} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      <Card>
        <textarea className="k-editor" value={text} placeholder={t("jobs.notesPh")} onChange={(e) => setText(e.target.value)} />
      </Card>
    </Page>
  );
}

/** A new position: where, what, the link and how far along it is. The rest is filled in later. */
export function NewJob() {
  const { t } = useI18n();
  const nav = useNav();
  const [institution, setInstitution] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<JobKind>("postdoc");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<JobStatus>("new");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveJob(newJob({ title: title.trim(), institution: institution.trim(), kind, url: url.trim(), status }));
      invalidate(JOBS_KEY);
      toast(t("k.jobs.added"));
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Page
      title={t("jobs.new")}
      footer={
        <Btn kind="fill" wide busy={busy} disabled={!title.trim() && !institution.trim()} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      <div className="k-card flush">
        <Field label={t("jobs.field.institution")}>
          <input value={institution} placeholder={t("k.jobs.institutionPh")} onChange={(e) => setInstitution(e.target.value)} />
        </Field>
        <Field label={t("jobs.field.title")}>
          <input value={title} placeholder={t("k.jobs.titlePh")} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("k.jobs.kind")}>
          <select value={kind} onChange={(e) => setKind(e.target.value as JobKind)}>
            {JOB_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`jobs.kind.${k}` as TKey)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("jobs.field.url")}>
          <input value={url} placeholder="https://" inputMode="url" autoCapitalize="off" autoCorrect="off" onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label={t("jobs.field.status")}>
          <select value={status} onChange={(e) => setStatus(e.target.value as JobStatus)}>
            {JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`jobs.status.${s}` as TKey)}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Page>
  );
}
