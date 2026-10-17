import { useEffect, useRef, useState } from "react";
import { CalendarSearch, Check, ExternalLink, KanbanSquare, Loader2, Plus, RotateCcw, Settings2, Sparkles, Trash2, X } from "lucide-react";
import { api, errorText, isMac } from "../../lib/api";
import { cardsDir, fromCard, newId, toCard } from "../../lib/records";
import { newActionId, pageLink } from "../../lib/notebook";
import type { ActionItem, CalEvent, Meeting, NotePage, Project } from "../../lib/types";
import { BUILTIN_KINDS, defaultKinds, type MeetingKind } from "../../lib/meetings";
import { useI18n, type TKey } from "../../i18n";
import { TagInput } from "../../components/TagInput";
import { AiDraftModal } from "../../components/AiDraftModal";
import { DateField } from "../../components/DateField";

const pad = (n: number) => String(n).padStart(2, "0");
const hm = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function kindLabel(kind: string, kinds: MeetingKind[], t: (k: TKey) => string): string {
  const k = kinds.find((x) => x.id === kind);
  if (k?.name) return k.name;
  if (["group", "advisor", "collab", "other"].includes(kind)) return t(`meet.kind.${kind}` as TKey);
  return kind;
}

/** Turn an action item into a card in the project's first board column; returns the card id. */
export async function actionToCard(project: Project, page: NotePage, a: ActionItem, fromLabel: string): Promise<string> {
  const column = project.columns[0]?.id ?? "todo";
  const existing = (await api.recordsList(cardsDir(project.id))).map(toCard).filter((c) => c.column === column);
  const order = existing.reduce((m, c) => Math.max(m, c.order), 0) + 1000;
  const now = new Date().toISOString();
  const id = newId("c");
  await api.recordSave(
    cardsDir(project.id),
    fromCard({
      id,
      title: a.text,
      column,
      order,
      due: a.due,
      labels: a.owner ? [a.owner] : [],
      papers: [],
      createdAt: now,
      updatedAt: now,
      body: `${fromLabel} [${page.title || page.meet?.date || ""}](${pageLink(project.id, page.id)})\n`,
    }),
  );
  return id;
}

interface Props {
  meet: Meeting;
  page: NotePage;
  project: Project;
  kinds: MeetingKind[];
  aiReady: boolean;
  onChange: (meet: Meeting) => void;
  onTitle: (title: string) => void;
  /** Add text at the end of the discussion notes. */
  onAppend: (markdown: string) => void;
  onEditKinds: () => void;
}

/** The structured part of a meeting page: when, who, agenda, decisions and action items. */
export function MeetingForm({ meet: initial, page, project, kinds, aiReady, onChange, onTitle, onAppend, onEditKinds }: Props) {
  const { t } = useI18n();
  // Edited locally, saved shortly after typing stops (and when the page closes).
  const [meet, setMeet] = useState(initial);
  const timer = useRef<number | undefined>(undefined);
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [calOpen, setCalOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ai, setAi] = useState(false);
  const calRef = useRef<HTMLDivElement>(null);
  const cur = useRef(meet);
  cur.current = meet;
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  useEffect(
    () => () => {
      if (timer.current) {
        window.clearTimeout(timer.current);
        changeRef.current(cur.current);
      }
    },
    [],
  );
  const set = (patch: Partial<Meeting>, now = false) => {
    const next = { ...cur.current, ...patch };
    cur.current = next;
    setMeet(next);
    window.clearTimeout(timer.current);
    if (now) {
      timer.current = undefined;
      onChange(next);
    } else {
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        changeRef.current(cur.current);
      }, 600);
    }
  };
  const setAction = (id: string, patch: Partial<ActionItem>, now = false) =>
    set({ actions: cur.current.actions.map((a) => (a.id === id ? { ...a, ...patch } : a)) }, now);

  // ⌘↵ adds an action item, ⌘⇧D a decision — anywhere on this meeting page (notes included).
  const formRef = useRef<HTMLDivElement>(null);
  const decisionsRef = useRef<HTMLTextAreaElement>(null);
  const [focusAction, setFocusAction] = useState<string | null>(null);
  const addAction = () => {
    const id = newActionId();
    set({ actions: [...cur.current.actions, { id, text: "", owner: "", due: "", done: false, card: "" }] });
    setFocusAction(id);
  };
  const addDecision = () => {
    const d = cur.current.decisions.replace(/\s+$/, "");
    const decisions = d ? `${d}\n- ` : "- ";
    set({ decisions });
    window.setTimeout(() => {
      const el = decisionsRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(decisions.length, decisions.length);
      el.scrollIntoView({ block: "nearest" });
    }, 0);
  };
  useEffect(() => {
    if (!focusAction) return;
    const el = formRef.current?.querySelector<HTMLInputElement>(`[data-action="${focusAction}"] input.grow`);
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
    setFocusAction(null);
  }, [focusAction, meet.actions]);
  const keys = useRef({ addAction, addDecision });
  keys.current = { addAction, addDecision };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey) return;
      const scope = formRef.current?.closest(".page-editor");
      if (!scope || !(e.target instanceof Node) || !scope.contains(e.target)) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        keys.current.addAction();
      } else if (e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        e.stopPropagation();
        keys.current.addDecision();
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);
  const mod = isMac ? "⌘" : "Ctrl+";

  useEffect(() => {
    if (!calOpen) return;
    const close = (e: MouseEvent) => {
      if (calRef.current && !calRef.current.contains(e.target as Node)) setCalOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [calOpen]);

  const openCalendar = async () => {
    setCalOpen(true);
    setEvents(null);
    const day = meet.date || new Date().toISOString().slice(0, 10);
    const from = new Date(`${day}T00:00:00`);
    const to = new Date(from.getTime() + 86400_000);
    try {
      const list = await api.calendarEvents(from.toISOString(), to.toISOString());
      setEvents(list.filter((e) => !e.allDay).sort((a, b) => a.start.localeCompare(b.start)));
    } catch (e) {
      setEvents([]);
      setError(errorText(e));
    }
  };

  const useEvent = (e: CalEvent) => {
    setCalOpen(false);
    const wasDefault = !page.title || page.title === t("meet.newTitle", { date: cur.current.date });
    set({
      date: e.start.slice(0, 10),
      start: hm(e.start),
      end: hm(e.end),
      attendees: e.attendees?.length ? e.attendees.map((a) => a.replace(/\s*<[^>]+>$/, "") || a) : cur.current.attendees,
      place: e.meetLink || e.location || cur.current.place,
      event: `${e.account}|${e.calendarId}|${e.id}`,
    }, true);
    if (wasDefault) onTitle(e.title);
  };

  const toCard = async (a: ActionItem) => {
    setBusyAction(a.id);
    try {
      const id = await actionToCard(project, page, a, t("meet.fromMeeting"));
      setAction(a.id, { card: id }, true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyAction(null);
    }
  };

  const isUrl = /^https?:\/\//i.test(meet.place.trim());
  const open = meet.actions.filter((a) => !a.done).length;

  const minutesContext = () =>
    [
      `Meeting: ${page.title}`,
      `Date: ${meet.date} ${meet.start}${meet.end ? `–${meet.end}` : ""}`,
      `Type: ${kindLabel(meet.kind, kinds, t)}`,
      meet.attendees.length ? `Attendees: ${meet.attendees.join(", ")}` : "",
      meet.agenda ? `Agenda:\n${meet.agenda}` : "",
      meet.decisions ? `Decisions:\n${meet.decisions}` : "",
      meet.actions.length ? `Action items:\n${meet.actions.map((a) => `- ${a.text}${a.owner ? ` (${a.owner})` : ""}${a.due ? ` due ${a.due}` : ""}`).join("\n")}` : "",
      `Notes:\n${page.body}`,
    ]
      .filter(Boolean)
      .join("\n\n");

  return (
    <div className="meet-form" ref={formRef}>
      <div className="meet-grid">
        <label className="field">
          <span>{t("meet.date")}</span>
          <DateField value={meet.date} onChange={(v) => set({ date: v })} />
        </label>
        <label className="field">
          <span>{t("meet.time")}</span>
          <div className="meet-time">
            <input type="time" value={meet.start} onChange={(e) => set({ start: e.target.value })} />
            <span>–</span>
            <input type="time" value={meet.end} onChange={(e) => set({ end: e.target.value })} />
          </div>
        </label>
        <label className="field">
          <span>{t("meet.kind")}</span>
          <select value={meet.kind} onChange={(e) => set({ kind: e.target.value }, true)}>
            {[...kinds.map((k) => k.id), ...(kinds.some((k) => k.id === meet.kind) ? [] : [meet.kind])].map((id) => (
              <option key={id} value={id}>
                {kindLabel(id, kinds, t)}
              </option>
            ))}
          </select>
        </label>
        <label className="field meet-place">
          <span>{t("meet.place")}</span>
          <div className="meet-place-row">
            <input value={meet.place} placeholder={t("meet.placePh")} onChange={(e) => set({ place: e.target.value })} />
            {isUrl && (
              <button className="icon-btn" title={t("meet.openLink")} onClick={() => void api.openUrl(meet.place.trim())}>
                <ExternalLink size={14} />
              </button>
            )}
          </div>
        </label>
      </div>
      <div className="field">
        <span>{t("meet.attendees")}</span>
        <TagInput values={meet.attendees} onChange={(attendees) => set({ attendees })} placeholder={t("meet.attendeesPh")} />
      </div>
      <div className="meet-row-tools">
        <div className="menu-wrap" ref={calRef}>
          <button className="btn tiny ghost" onClick={() => void openCalendar()}>
            <CalendarSearch size={13} /> {t("meet.fromCalendar")}
          </button>
          {calOpen && (
            <div className="menu meet-cal-menu">
              {events === null ? (
                <div className="muted small pad">
                  <Loader2 size={13} className="spin" />
                </div>
              ) : events.length === 0 ? (
                <div className="muted small pad">{t("meet.noEvents")}</div>
              ) : (
                events.map((e) => (
                  <button key={`${e.account}:${e.id}`} onClick={() => useEvent(e)}>
                    <i className="cal-dot" style={{ background: e.color }} />
                    <b>{hm(e.start)}</b> {e.title}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <button className="btn tiny ghost" onClick={() => setAi(true)} disabled={!aiReady} title={aiReady ? "" : t("ai.needKey")}>
          <Sparkles size={13} /> {t("meet.aiMinutes")}
        </button>
        <button className="btn tiny ghost" onClick={onEditKinds}>
          <Settings2 size={13} /> {t("meet.kinds")}
        </button>
        {meet.event && <span className="muted small">{t("meet.linkedEvent")}</span>}
      </div>

      <div className="meet-cols">
        <label className="field">
          <span>{t("meet.agenda")}</span>
          <textarea rows={3} value={meet.agenda} placeholder={t("meet.agendaPh")} onChange={(e) => set({ agenda: e.target.value })} />
        </label>
        <label className="field">
          <span title={`${mod}${isMac ? "⇧" : "Shift+"}D`}>{t("meet.decisions")}</span>
          <textarea ref={decisionsRef} rows={3} value={meet.decisions} placeholder={t("meet.decisionsPh")} onChange={(e) => set({ decisions: e.target.value })} />
        </label>
      </div>

      <div className="meet-actions">
        <div className="meet-actions-head">
          <span>{t("meet.actions")}</span>
          {meet.actions.length > 0 && <em className="muted small">{t("meet.actionsOpen", { n: open, total: meet.actions.length })}</em>}
          <span className="spacer" />
          <span className="muted small meet-keys">{t("meet.keys", { add: `${mod}↵`, dec: `${mod}${isMac ? "⇧" : "Shift+"}D` })}</span>
          <button className="btn tiny ghost" title={`${mod}↵`} onClick={addAction}>
            <Plus size={12} /> {t("meet.addAction")}
          </button>
        </div>
        {meet.actions.map((a) => (
          <div key={a.id} data-action={a.id} className={`meet-action ${a.done ? "done" : ""}`}>
            <input type="checkbox" checked={a.done} onChange={(e) => setAction(a.id, { done: e.target.checked }, true)} />
            <input className="grow" value={a.text} placeholder={t("meet.actionPh")} onChange={(e) => setAction(a.id, { text: e.target.value })} />
            <input className="meet-owner" list={`meet-owners-${page.id}`} value={a.owner} placeholder={t("meet.owner")} onChange={(e) => setAction(a.id, { owner: e.target.value })} />
            <DateField className="meet-due" value={a.due} onChange={(v) => setAction(a.id, { due: v })} />
            {a.card ? (
              <span className="meet-carded" title={t("meet.carded")}>
                <Check size={12} /> <KanbanSquare size={12} />
              </span>
            ) : (
              <button className="icon-btn tiny" title={t("meet.toCard")} disabled={!a.text.trim() || busyAction === a.id} onClick={() => void toCard(a)}>
                {busyAction === a.id ? <Loader2 size={12} className="spin" /> : <KanbanSquare size={12} />}
              </button>
            )}
            <button className="icon-btn tiny" title={t("common.delete")} onClick={() => set({ actions: meet.actions.filter((x) => x.id !== a.id) }, true)}>
              <X size={12} />
            </button>
          </div>
        ))}
        <datalist id={`meet-owners-${page.id}`}>
          {meet.attendees.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      </div>
      <label className="field meet-next">
        <span>{t("meet.next")}</span>
        <DateField value={meet.next} onChange={(v) => set({ next: v })} />
      </label>
      {error && (
        <div className="banner error pre">
          <span className="grow">{error}</span>
          <button className="icon-btn tiny" onClick={() => setError(null)}>
            <X size={12} />
          </button>
        </div>
      )}
      {ai && (
        <AiDraftModal
          title={t("meet.aiMinutes")}
          build={async () => ({ prompt: t("meet.aiPrompt"), context: minutesContext() })}
          actions={[
            {
              label: t("meet.aiInsert"),
              primary: true,
              onClick: (text) => {
                onAppend(text.trim());
                setAi(false);
              },
            },
            {
              label: t("common.copy"),
              onClick: (text) => {
                void navigator.clipboard?.writeText(text);
              },
            },
          ]}
          onClose={() => setAi(false)}
        />
      )}
    </div>
  );
}

/** Edit meeting types: their names and the notes each new meeting of that type starts with. */
export function MeetingKindsModal({ kinds, onSave, onClose }: { kinds: MeetingKind[]; onSave: (k: MeetingKind[]) => Promise<void>; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [list, setList] = useState(kinds);
  const [sel, setSel] = useState(kinds[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cur = list.find((k) => k.id === sel) ?? list[0];
  const patch = (id: string, p: Partial<MeetingKind>) => setList((l) => l.map((k) => (k.id === id ? { ...k, ...p } : k)));
  const add = () => {
    const id = `k${Date.now().toString(36)}`;
    setList((l) => [...l, { id, name: t("meet.kindNew"), template: "" }]);
    setSel(id);
  };
  const save = async () => {
    setBusy(true);
    try {
      await onSave(list.map((k) => ({ ...k, name: k.name.trim() })));
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="modal wide meet-kinds-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <Settings2 size={17} className="accent" />
          <h2>{t("meet.kinds")}</h2>
        </div>
        <p className="muted small">{t("meet.kindsHint")}</p>
        <div className="meet-kinds">
          <div className="meet-kinds-list">
            {list.map((k) => (
              <button key={k.id} className={k.id === cur?.id ? "on" : ""} onClick={() => setSel(k.id)}>
                {kindLabel(k.id, list, t)}
              </button>
            ))}
            <button className="add" onClick={add}>
              <Plus size={12} /> {t("meet.kindAdd")}
            </button>
          </div>
          {cur && (
            <div className="meet-kinds-edit">
              <label className="field">
                <span>{t("meet.kindName")}</span>
                <input
                  value={cur.name}
                  placeholder={BUILTIN_KINDS.includes(cur.id) ? t(`meet.kind.${cur.id}` as TKey) : ""}
                  onChange={(e) => patch(cur.id, { name: e.target.value })}
                />
              </label>
              <label className="field grow">
                <span>{t("meet.kindTemplate")}</span>
                <textarea rows={12} value={cur.template} onChange={(e) => patch(cur.id, { template: e.target.value })} />
              </label>
              <div className="inline-row">
                <button
                  className="btn tiny ghost danger"
                  disabled={list.length <= 1}
                  onClick={() => {
                    const rest = list.filter((k) => k.id !== cur.id);
                    setList(rest);
                    setSel(rest[0]?.id ?? "");
                  }}
                >
                  <Trash2 size={12} /> {t("common.delete")}
                </button>
              </div>
            </div>
          )}
        </div>
        {error && <div className="banner error">{error}</div>}
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => setList(defaultKinds(lang))}>
            <RotateCcw size={13} /> {t("meet.kindsReset")}
          </button>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
