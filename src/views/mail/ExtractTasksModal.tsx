import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { extractJsonArray, runAi, type AiRun } from "../../lib/ai";
import { cardsDir, fromCard, newId, toCard } from "../../lib/records";
import type { MailMessage, Project, ThreadSummary } from "../../lib/types";
import { useI18n } from "../../i18n";
import { threadText } from "../../lib/mailText";
import { DateField } from "../../components/DateField";

interface Item {
  title: string;
  due: string;
  notes: string;
  checked: boolean;
}

export function ExtractTasksModal({
  thread,
  messages,
  onClose,
  onDone,
}: {
  thread: ThreadSummary;
  messages: MailMessage[];
  onClose: () => void;
  onDone: (n: number) => void;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<Item[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<AiRun | null>(null);

  useEffect(() => {
    api
      .projectsList()
      .then((ps) => {
        const active = ps.filter((p) => !p.archived);
        setProjects(active);
        if (active[0]) setProjectId(active[0].id);
      })
      .catch(() => {});
    const r = runAi({
      messages: [{ role: "user", content: t("ai.prompt.extract", { today: new Date().toISOString().slice(0, 10) }) }],
      context: threadText(messages),
    });
    runRef.current = r;
    r.promise
      .then((text) => {
        const list = extractJsonArray<{ title?: string; due?: string; notes?: string }>(text)
          .filter((x) => x && typeof x.title === "string" && x.title.trim())
          .map((x) => ({
            title: x.title!.trim(),
            due: typeof x.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.due) ? x.due : "",
            notes: typeof x.notes === "string" ? x.notes : "",
            checked: true,
          }));
        setItems(list);
      })
      .catch((e) => setError(errorText(e)));
    return () => r.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async () => {
    const project = projects.find((p) => p.id === projectId);
    if (!project || !items) return;
    setBusy(true);
    try {
      const column = project.columns[0]?.id ?? "todo";
      const existing = (await api.recordsList(cardsDir(project.id))).map(toCard).filter((c) => c.column === column);
      let order = existing.reduce((m, c) => Math.max(m, c.order), 0);
      const chosen = items.filter((i) => i.checked);
      for (const it of chosen) {
        order += 1000;
        const now = new Date().toISOString();
        await api.recordSave(
          cardsDir(project.id),
          fromCard({
            id: newId("c"),
            title: it.title,
            column,
            order,
            due: it.due,
            labels: [],
            papers: [],
            createdAt: now,
            updatedAt: now,
            source: { type: "mail", account: thread.account, threadId: thread.id, subject: thread.subject },
            body: it.notes,
          }),
        );
      }
      onDone(chosen.length);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const patch = (i: number, p: Partial<Item>) => setItems((list) => list && list.map((x, j) => (j === i ? { ...x, ...p } : x)));

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <Sparkles size={17} className="accent" />
          <h2>{t("ai.extractTasks")}</h2>
        </div>
        <p className="muted small">{thread.subject}</p>
        {error && <div className="banner error pre">{error}</div>}
        {!items && !error && (
          <p className="muted">
            <Loader2 size={14} className="spin" /> {t("ai.thinking")}
          </p>
        )}
        {items && items.length === 0 && <p className="muted">{t("ai.noTasksFound")}</p>}
        {items && items.length > 0 && (
          <>
            <div className="extract-list">
              {items.map((it, i) => (
                <div key={i} className="extract-item">
                  <input type="checkbox" checked={it.checked} onChange={(e) => patch(i, { checked: e.target.checked })} />
                  <input className="grow" value={it.title} onChange={(e) => patch(i, { title: e.target.value })} />
                  <DateField value={it.due} onChange={(v) => patch(i, { due: v })} />
                </div>
              ))}
            </div>
            {projects.length === 0 ? (
              <p className="muted">{t("mail.noProjects")}</p>
            ) : (
              <label className="field">
                <span>{t("nav.projects")}</span>
                <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={create} disabled={busy || !items?.some((i) => i.checked) || !projectId}>
            {t("ai.createTasks")}
          </button>
        </div>
      </div>
    </div>
  );
}
