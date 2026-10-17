// Questions about the research — the ones you ask yourself, a reviewer would ask, or a committee
// would ask at the defense — each with your answer and how ready it is. Saved in project.json.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronRight, GripVertical, MessageCircleQuestion, Plus, Sparkles, Trash2 } from "lucide-react";
import type { DefenseItem, DefenseKind, DefenseStatus, NotePage, Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { AiDraftModal } from "../../components/AiDraftModal";
import { storyText } from "./StoryBoard";

const KINDS: DefenseKind[] = ["core", "reviewer", "committee", "self"];
const STATUSES: DefenseStatus[] = ["open", "draft", "ready"];
const rid = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Lines that look like questions in an AI answer ("1. …?", "- …?"). */
function parseQuestions(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, "").replace(/\*\*/g, "").trim())
    .filter((l) => l.length > 6 && /[?？]$/.test(l));
}

export function DefenseQA({
  project,
  pages,
  aiReady,
  onSave,
}: {
  project: Project;
  pages: NotePage[];
  aiReady: boolean;
  onSave: (items: DefenseItem[]) => void;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<DefenseItem[]>(project.defense ?? []);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<DefenseStatus | "">("");
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null);
  const [ai, setAi] = useState<{ mode: "ask" } | { mode: "review"; id: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const ref = useRef(items);
  ref.current = items;

  useEffect(() => {
    setItems(project.defense ?? []);
    setOpen(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const commit = (next: DefenseItem[], debounce = false) => {
    setItems(next);
    window.clearTimeout(timer.current);
    if (debounce) timer.current = window.setTimeout(() => onSave(ref.current), 700);
    else onSave(next);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const patch = (id: string, p: Partial<DefenseItem>, debounce = false) =>
    commit(ref.current.map((x) => (x.id === id ? { ...x, ...p, updatedAt: new Date().toISOString() } : x)), debounce);

  const add = (q = "", kind: DefenseKind = "self") => {
    const it: DefenseItem = { id: rid(), q, a: "", kind, status: "open", updatedAt: new Date().toISOString() };
    commit([...ref.current, it]);
    setOpen((s) => new Set(s).add(it.id));
    return it;
  };

  const drop = (id: string, targetId: string | null) => {
    setDrag(null);
    if (!targetId || id === targetId) return;
    const list = [...ref.current];
    const from = list.findIndex((x) => x.id === id);
    const [moved] = list.splice(from, 1);
    const to = list.findIndex((x) => x.id === targetId);
    list.splice(to < 0 ? list.length : to, 0, moved);
    commit(list);
  };

  // Pointer-based drag by the grip (native drag & drop doesn't work in the desktop app).
  const startDrag = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    let over: string | null = null;
    setDrag({ id, over: null });
    const move = (ev: PointerEvent) => {
      over = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-defense]")?.dataset.defense ?? null;
      setDrag({ id, over });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      drop(id, over);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const context = () => {
    const exps = pages
      .filter((p) => p.type === "experiment" && p.exp)
      .slice(0, 12)
      .map((p) => `- ${p.title} [${p.exp!.status}] ${p.exp!.conclusion || p.exp!.result}`.slice(0, 240));
    return [
      `Project: ${project.name}`,
      project.question ? `Research question: ${project.question}` : "",
      project.keywords?.length ? `Keywords: ${project.keywords.join(", ")}` : "",
      project.story?.nodes.length ? `Research story:\n${storyText(project.story, t)}` : "",
      exps.length ? `Experiments:\n${exps.join("\n")}` : "",
      items.length ? `Questions already prepared:\n${items.map((x) => `- ${x.q}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  const ready = items.filter((x) => x.status === "ready").length;
  const shown = items.filter((x) => !filter || x.status === filter);
  const aiItem = ai?.mode === "review" ? items.find((x) => x.id === ai.id) : undefined;

  return (
    <section className="card defense-card">
      <div className="subsection-head">
        <h3>
          <MessageCircleQuestion size={15} /> {t("def.title")}
        </h3>
        {items.length > 0 && (
          <span className="defense-progress">
            <span className="bar">
              <span style={{ width: `${Math.round((ready / items.length) * 100)}%` }} />
            </span>
            <em className="muted small">{t("def.progress", { ready, total: items.length })}</em>
          </span>
        )}
        <span className="spacer" />
        <button className="btn small ghost" disabled={!aiReady} onClick={() => setAi({ mode: "ask" })} title={aiReady ? t("def.aiAskHint") : t("ai.needKey")}>
          <Sparkles size={13} /> {t("def.aiAsk")}
        </button>
        <button className="btn small primary" onClick={() => add()}>
          <Plus size={13} /> {t("def.add")}
        </button>
      </div>
      <p className="muted small">{t("def.hint")}</p>
      {items.length > 0 && (
        <div className="segmented small-seg defense-filter">
          <button className={filter === "" ? "on" : ""} onClick={() => setFilter("")}>
            {t("exp.all")} <em>{items.length}</em>
          </button>
          {STATUSES.map((s) => (
            <button key={s} className={filter === s ? "on" : ""} onClick={() => setFilter(s)}>
              {t(`def.status.${s}` as TKey)} <em>{items.filter((x) => x.status === s).length}</em>
            </button>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <div className="defense-empty">
          <p className="muted small">{t("def.empty")}</p>
          <div className="inline-row">
            {(["def.seed1", "def.seed2", "def.seed3"] as TKey[]).map((k) => (
              <button key={k} className="chip" onClick={() => add(t(k), "core")}>
                + {t(k)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ol className="defense-list">
          {shown.map((x) => {
            const isOpen = open.has(x.id);
            return (
              <li
                key={x.id}
                data-defense={x.id}
                className={`defense-item ${x.status} ${drag?.over === x.id && drag.id !== x.id ? "over" : ""} ${drag?.id === x.id ? "dragging" : ""}`}
              >
                <div className="defense-row">
                  <span className="defense-grip" onPointerDown={(e) => startDrag(e, x.id)} title={t("def.drag")}>
                    <GripVertical size={13} />
                  </span>
                  <button className="icon-btn tiny" onClick={() =>
                      setOpen((s) => {
                        const n = new Set(s);
                        if (n.has(x.id)) n.delete(x.id);
                        else n.add(x.id);
                        return n;
                      })
                    }>
                    {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <input className="defense-q" value={x.q} placeholder={t("def.qPh")} onChange={(e) => patch(x.id, { q: e.target.value }, true)} onFocus={() => setOpen((s) => new Set(s).add(x.id))} />
                  <select className="defense-kind" value={x.kind} onChange={(e) => patch(x.id, { kind: e.target.value as DefenseKind })}>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`def.kind.${k}` as TKey)}
                      </option>
                    ))}
                  </select>
                  <button
                    className={`defense-status ${x.status}`}
                    onClick={() => patch(x.id, { status: STATUSES[(STATUSES.indexOf(x.status) + 1) % STATUSES.length] })}
                    title={t("def.statusHint")}
                  >
                    {t(`def.status.${x.status}` as TKey)}
                  </button>
                </div>
                {isOpen && (
                  <div className="defense-answer">
                    <textarea
                      value={x.a}
                      rows={Math.min(14, Math.max(3, x.a.split("\n").length + 1))}
                      placeholder={t("def.aPh")}
                      onChange={(e) => patch(x.id, { a: e.target.value, status: x.status === "open" && e.target.value.trim() ? "draft" : x.status }, true)}
                    />
                    <div className="inline-row">
                      <button className="btn tiny ghost" disabled={!aiReady || !x.q.trim()} onClick={() => setAi({ mode: "review", id: x.id })}>
                        <Sparkles size={12} /> {x.a.trim() ? t("def.aiReview") : t("def.aiDraft")}
                      </button>
                      <span className="spacer" />
                      <button className="icon-btn tiny danger" title={t("common.delete")} onClick={() => commit(ref.current.filter((y) => y.id !== x.id))}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {ai?.mode === "ask" && (
        <AiDraftModal
          title={t("def.aiAsk")}
          build={async () => ({ prompt: t("def.aiAskPrompt"), context: context() })}
          actions={[
            {
              label: t("def.addAll"),
              primary: true,
              onClick: (text) => {
                const qs = parseQuestions(text);
                const now = new Date().toISOString();
                commit([...ref.current, ...qs.map((q) => ({ id: rid(), q, a: "", kind: "committee" as DefenseKind, status: "open" as DefenseStatus, updatedAt: now }))]);
                setAi(null);
              },
            },
            { label: t("common.copy"), onClick: (text) => void navigator.clipboard?.writeText(text) },
          ]}
          onClose={() => setAi(null)}
        />
      )}
      {ai?.mode === "review" && aiItem && (
        <AiDraftModal
          title={aiItem.a.trim() ? t("def.aiReview") : t("def.aiDraft")}
          build={async () => ({
            prompt: t(aiItem.a.trim() ? "def.aiReviewPrompt" : "def.aiDraftPrompt"),
            context: `${context()}\n\nQuestion: ${aiItem.q}\n\nMy answer:\n${aiItem.a || "(none yet)"}`,
          })}
          actions={[
            ...(aiItem.a.trim()
              ? []
              : [
                  {
                    label: t("def.useDraft"),
                    primary: true,
                    onClick: (text: string) => {
                      patch(aiItem.id, { a: text.trim(), status: "draft" });
                      setAi(null);
                    },
                  },
                ]),
            {
              label: t("def.appendNote"),
              primary: !!aiItem.a.trim(),
              onClick: (text: string) => {
                patch(aiItem.id, { a: `${aiItem.a.trimEnd()}\n\n— ${t("def.feedback")} —\n${text.trim()}` });
                setAi(null);
              },
            },
            { label: t("common.copy"), onClick: (text: string) => void navigator.clipboard?.writeText(text) },
          ]}
          onClose={() => setAi(null)}
        />
      )}
    </section>
  );
}
