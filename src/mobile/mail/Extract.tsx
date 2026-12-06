// "Extract to-dos": the assistant reads a mail thread and proposes tasks; the ones
// you keep go to a project's board, as on the computer (same prompt, same cards).
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { extractJsonArray, runAi } from "../../lib/ai";
import { ymd } from "../../lib/dates";
import { threadText } from "../../lib/mailText";
import { cardsDir, fromCard, newId, toCard } from "../../lib/records";
import type { MailMessage, ThreadSummary } from "../../lib/types";
import { useM } from "../context";
import { useNav } from "../nav";
import { Btn, Chips, Empty, Item, List, Loading, Note, Page, Sec, Tick, toast } from "../ui";

interface Found {
  title: string;
  due: string;
  notes: string;
  checked: boolean;
}

export function ExtractPage({ thread, messages }: { thread: ThreadSummary; messages: MailMessage[] }) {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const projects = m.data.projects;
  const [items, setItems] = useState<Found[] | null>(null);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const r = runAi({
      messages: [{ role: "user", content: t("ai.prompt.extract", { today: ymd(new Date()) }) }],
      context: threadText(messages),
    });
    r.promise
      .then((text) => {
        if (!alive) return;
        setItems(
          extractJsonArray<{ title?: string; due?: string; notes?: string }>(text)
            .filter((x) => x && typeof x.title === "string" && x.title.trim())
            .map((x) => ({
              title: (x.title ?? "").trim(),
              due: typeof x.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.due) ? x.due : "",
              notes: typeof x.notes === "string" ? x.notes : "",
              checked: true,
            })),
        );
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
      r.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = (items ?? []).filter((i) => i.checked);
  const project = projects.find((p) => p.id === projectId);

  const create = async () => {
    if (!project || !chosen.length) return;
    setBusy(true);
    try {
      const column = project.columns[0]?.id ?? "todo";
      const existing = (await api.recordsList(cardsDir(project.id))).map(toCard).filter((c) => c.column === column);
      let order = existing.reduce((max, c) => Math.max(max, c.order), 0);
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
      toast(t("ai.tasksCreated", { n: chosen.length }));
      void m.reload();
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  const toggle = (i: number) => setItems((list) => list && list.map((x, j) => (j === i ? { ...x, checked: !x.checked } : x)));

  return (
    <Page
      title={t("ai.extractTasks")}
      footer={
        items && items.length > 0 ? (
          <Btn kind="fill" busy={busy} disabled={!project || !chosen.length} onClick={() => void create()}>
            {t("ai.createTasks")}
          </Btn>
        ) : undefined
      }
    >
      {error && <div className="k-banner warn pre">{error}</div>}
      {!items && !error && <Loading />}
      {items && items.length === 0 && <Empty title={t("ai.noTasksFound")} />}
      {items && items.length > 0 && (
        <>
          <List>
            {items.map((it, i) => (
              <Item key={i} lead={<Tick done={it.checked} onClick={() => toggle(i)} label={it.title} />} title={it.title} sub={[it.due, it.notes].filter(Boolean).join(" · ") || undefined} />
            ))}
          </List>
          {projects.length === 0 ? (
            <Note>{t("mail.noProjects")}</Note>
          ) : (
            projects.length > 1 && (
              <Sec title={t("k.mail.toProject")}>
                <Chips value={projectId} options={projects.map((p) => ({ id: p.id, label: p.name }))} onChange={(id) => setProjectId(id)} />
              </Sec>
            )
          )}
        </>
      )}
    </Page>
  );
}
