// Quick capture: an idea, a line for today's journal, a to-do (board card) or
// a calendar event — two taps from anywhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { useI18n } from "../i18n";
import { api, errorText } from "../lib/api";
import { cardsDir, fromCard, newId } from "../lib/records";
import { fromIdea, IDEAS_DIR } from "../lib/notebook";
import { ymd } from "../lib/dates";
import { useM, type CaptureKind } from "./context";
import { Segmented, Sheet, toast } from "./ui";
import { NewEventFields, useNewEvent } from "./EventSheet";

const LAST_PROJECT = "kero.m.lastProject";

export function CaptureSheet({ initial, onClose }: { initial: CaptureKind; onClose: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const [kind, setKind] = useState<CaptureKind>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const projects = m.data.projects;
  const [projectId, setProjectId] = useState(() => {
    let last = "";
    try {
      last = localStorage.getItem(LAST_PROJECT) ?? "";
    } catch {
      /* ignore */
    }
    return projects.some((p) => p.id === last) ? last : projects[0]?.id ?? "";
  });
  const [due, setDue] = useState("");
  const ev = useNewEvent(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const id = window.setTimeout(() => ref.current?.focus(), 250);
    return () => window.clearTimeout(id);
  }, [kind]);
  const google = m.info.accounts.length > 0;

  const placeholder = useMemo(
    () => ({ idea: t("m.cap.ideaPh"), note: t("m.cap.notePh"), todo: t("m.cap.todoPh"), event: t("m.cap.eventPh") })[kind],
    [kind, t],
  );
  const ready = text.trim().length > 0 && !(kind === "todo" && !projectId) && !(kind === "event" && (!google || !ev.ready));

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const body = text.trim();
    try {
      if (kind === "idea") {
        const now = new Date().toISOString();
        const [first, ...rest] = body.split("\n");
        await api.recordSave(
          IDEAS_DIR,
          fromIdea({ id: newId("id"), title: first.slice(0, 120), status: "spark", tags: [], papers: [], promotedTo: "", createdAt: now, updatedAt: now, body: rest.join("\n").trim() }),
        );
      } else if (kind === "note") {
        const time = new Date();
        const hhmm = `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
        await api.journalAppend(ymd(time), `- ${hhmm} ${body.replace(/\n+/g, " ")}`);
      } else if (kind === "todo") {
        const p = projects.find((x) => x.id === projectId);
        const column = p?.columns[0]?.id ?? "todo";
        const now = new Date().toISOString();
        await api.recordSave(cardsDir(projectId), fromCard({ id: newId("c"), title: body.slice(0, 200), column, order: Date.now(), due, labels: [], papers: [], createdAt: now, updatedAt: now, body: "" }));
        try {
          localStorage.setItem(LAST_PROJECT, projectId);
        } catch {
          /* ignore */
        }
      } else if (kind === "event") {
        await api.calendarCreateEvent(ev.input(body));
      }
      toast(t("m.cap.saved"));
      onClose();
      void m.reload();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t("m.tab.add")} onClose={onClose} onDone={() => void save()} doneDisabled={!ready || busy}>
      <div className="m-cap-kinds">
        <Segmented<CaptureKind>
          value={kind}
          onChange={setKind}
          options={[
            { id: "idea", label: t("m.cap.idea") },
            { id: "note", label: t("m.cap.note") },
            { id: "todo", label: t("m.cap.todo") },
            { id: "event", label: t("m.cap.event") },
          ]}
        />
      </div>
      <div className="m-card m-cap-card">
        <textarea
          ref={ref}
          className="m-cap-text"
          value={text}
          placeholder={placeholder}
          rows={kind === "idea" ? 6 : 3}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <div className="m-cap-hint">
        <Mic size={13} /> {t("m.cap.voiceHint")}
      </div>
      {kind === "todo" &&
        (projects.length === 0 ? (
          <div className="m-banner small">{t("m.cap.noProject")}</div>
        ) : (
          <div className="m-card">
            <label className="m-field">
              <span>{t("m.cap.project")}</span>
              <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="m-field">
              <span>{t("m.cap.due")}</span>
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          </div>
        ))}
      {kind === "event" && (google ? <NewEventFields ev={ev} /> : <div className="m-banner small">{t("m.cap.needGoogle")}</div>)}
      {kind === "note" && <div className="m-cap-hint">{t("m.cap.noteHint")}</div>}
    </Sheet>
  );
}
