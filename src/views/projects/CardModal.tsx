import { useEffect, useRef, useState } from "react";
import { BookOpen, Mail, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import type { AppInfo, Card, PaperMeta, Project } from "../../lib/types";
import { useI18n } from "../../i18n";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { TagInput } from "../../components/TagInput";
import { AddToCalendar } from "../../components/AddToCalendar";
import { PaperPicker } from "../../components/PaperPicker";
import { DateField } from "../../components/DateField";
import { stampCard } from "../../lib/plan";

interface Props {
  card: Card;
  project: Project;
  info: AppInfo;
  onChange: (c: Card) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function CardModal({ card, project, info, onChange, onDelete, onClose }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(card);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(card);

  useEffect(() => {
    api.libraryList().then(setPapers).catch(() => {});
  }, []);

  const flush = () => {
    window.clearTimeout(timer.current);
    if (JSON.stringify(latest.current) !== JSON.stringify(card)) onChange(latest.current);
  };

  const update = (patch: Partial<Card>, immediate = false) => {
    // Moved to "in progress" / "done": the start / done day is filled in (shown on the timeline).
    const next = patch.column ? stampCard({ ...latest.current, ...patch }, latest.current, project) : { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    window.clearTimeout(timer.current);
    if (immediate) onChange(next);
    else timer.current = window.setTimeout(() => onChange(latest.current), 600);
  };

  const close = () => {
    flush();
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const remove = async () => {
    if (await api.confirm(t("proj.deleteCardConfirm", { title: draft.title }))) onDelete();
  };

  const linked = draft.papers.map((id) => papers.find((p) => p.id === id)).filter((p): p is PaperMeta => !!p);

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal wide card-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <textarea
            className="pd-title"
            rows={1}
            value={draft.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder={t("proj.cardTitlePlaceholder")}
          />
          <button className="icon-btn danger" title={t("common.delete")} onClick={remove}>
            <Trash2 size={16} />
          </button>
          <button className="icon-btn" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="card-fields">
          <label className="field">
            <span>{t("proj.column")}</span>
            <select value={draft.column} onChange={(e) => update({ column: e.target.value }, true)}>
              {project.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("plan.start")}</span>
            <DateField value={draft.start ?? ""} onChange={(v) => update({ start: v || undefined }, true)} />
          </label>
          <label className="field">
            <span>{t("proj.due")}</span>
            <DateField value={draft.due} onChange={(v) => update({ due: v }, true)} />
          </label>
          <div className="field">
            <span>&nbsp;</span>
            <AddToCalendar accounts={info.accounts} title={draft.title} date={draft.due} description={`Kero · ${project.name}`} />
          </div>
        </div>
        <div className="field">
          <span>{t("lib.field.tags")}</span>
          <TagInput values={draft.labels} onChange={(labels) => update({ labels }, true)} placeholder={t("lib.addTag")} />
        </div>
        <div className="field">
          <span>{t("proj.papers")}</span>
          <div className="linked-papers">
            {linked.map((p) => (
              <span key={p.id} className="chip">
                <BookOpen size={11} /> {p.title || p.id}
                <button onClick={() => update({ papers: draft.papers.filter((x) => x !== p.id) }, true)}>×</button>
              </span>
            ))}
            <PaperPicker papers={papers} exclude={draft.papers} onPick={(id) => update({ papers: [...draft.papers, id] }, true)} />
          </div>
        </div>
        {draft.source && (
          <p className="muted small source-line">
            <Mail size={12} /> {t("proj.fromMail", { subject: draft.source.subject, account: draft.source.account })}
          </p>
        )}
        <div className="card-body">
          <MarkdownEditor docKey={card.id} value={card.body} onChange={(body) => update({ body })} placeholder={t("proj.bodyPlaceholder")} zoomKey="card" />
        </div>
      </div>
    </div>
  );
}
