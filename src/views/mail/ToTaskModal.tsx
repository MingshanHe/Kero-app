import { useEffect, useState } from "react";
import { api, errorText } from "../../lib/api";
import { cardsDir, fromCard, newId, toCard } from "../../lib/records";
import type { Project, ThreadSummary } from "../../lib/types";
import { useI18n } from "../../i18n";
import { DateField } from "../../components/DateField";

export function ToTaskModal({ thread, onClose, onDone }: { thread: ThreadSummary; onClose: () => void; onDone: () => void }) {
  const { t, fmt } = useI18n();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [column, setColumn] = useState("");
  const [title, setTitle] = useState(thread.subject);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .projectsList()
      .then((ps) => {
        const active = ps.filter((p) => !p.archived);
        setProjects(active);
        if (active[0]) {
          setProjectId(active[0].id);
          setColumn(active[0].columns[0]?.id ?? "todo");
        }
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  const project = projects?.find((p) => p.id === projectId);

  const create = async () => {
    if (!project) return;
    setBusy(true);
    try {
      const existing = (await api.recordsList(cardsDir(project.id))).map(toCard).filter((c) => c.column === column);
      const order = existing.reduce((m, c) => Math.max(m, c.order), 0) + 1000;
      const now = new Date().toISOString();
      await api.recordSave(
        cardsDir(project.id),
        fromCard({
          id: newId("c"),
          title: title.trim() || thread.subject,
          column,
          order,
          due,
          labels: [],
          papers: [],
          createdAt: now,
          updatedAt: now,
          source: { type: "mail", account: thread.account, threadId: thread.id, subject: thread.subject },
          body: `${t("mail.fromMail", { from: thread.from || thread.fromEmail, date: fmt.date(new Date(thread.date)) })}\n\n> ${thread.snippet}\n`,
        }),
      );
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{t("mail.toTask")}</h2>
        {error && <div className="banner error pre">{error}</div>}
        {projects && projects.length === 0 && <p className="muted">{t("mail.noProjects")}</p>}
        {projects && projects.length > 0 && (
          <>
            <label className="field">
              <span>{t("cal.fieldTitle")}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="field-row">
              <label className="field grow">
                <span>{t("nav.projects")}</span>
                <select
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setColumn(projects.find((p) => p.id === e.target.value)?.columns[0]?.id ?? "todo");
                  }}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field grow">
                <span>{t("proj.column")}</span>
                <select value={column} onChange={(e) => setColumn(e.target.value)}>
                  {project?.columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>{t("proj.due")}</span>
              <DateField value={due} onChange={(v) => setDue(v)} />
            </label>
          </>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={create} disabled={busy || !project}>
            {t("common.add")}
          </button>
        </div>
      </div>
    </div>
  );
}
