// Quick capture: an idea, a line for today's journal, a to-do (board card), a
// calendar event — and whatever the modules add (a receipt…). Two taps from
// anywhere, photos included.
import { useEffect, useRef, useState } from "react";
import { CalendarPlus, CircleCheckBig, Lightbulb, Mic, PenLine, type LucideIcon } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { api, errorText } from "../lib/api";
import { cardsDir, fromCard, newId } from "../lib/records";
import { fromIdea, IDEAS_DIR } from "../lib/notebook";
import { ymd } from "../lib/dates";
import { useM, type CaptureKind } from "./context";
import { useModules } from "./layout";
import { PhotoStrip, savePhoto, type Shot } from "./photos";
import { invalidateAll } from "./store";
import { Field, Sheet, toast } from "./ui";
import { NewEventFields, useNewEvent } from "./EventSheet";

const LAST_PROJECT = "kero.m.lastProject";
const BUILT_IN: { id: string; icon: LucideIcon; label: TKey; ph: TKey }[] = [
  { id: "idea", icon: Lightbulb, label: "m.cap.idea", ph: "m.cap.ideaPh" },
  { id: "note", icon: PenLine, label: "m.cap.note", ph: "m.cap.notePh" },
  { id: "todo", icon: CircleCheckBig, label: "m.cap.todo", ph: "m.cap.todoPh" },
  { id: "event", icon: CalendarPlus, label: "m.cap.event", ph: "m.cap.eventPh" },
];

export function CaptureSheet({ initial, onClose }: { initial: CaptureKind; onClose: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const extra = useModules().filter((x) => x.capture);
  const [kind, setKind] = useState<CaptureKind>(initial);
  const [text, setText] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const projects = m.data.projects;
  const [projectId, setProjectId] = useState(() => {
    let last = "";
    try {
      last = localStorage.getItem(LAST_PROJECT) ?? "";
    } catch {
      /* ignore */
    }
    return projects.some((p) => p.id === last) ? last : (projects[0]?.id ?? "");
  });
  const [due, setDue] = useState("");
  const ev = useNewEvent(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const builtIn = BUILT_IN.find((k) => k.id === kind);
  const mod = builtIn ? undefined : extra.find((x) => x.id === kind);
  useEffect(() => {
    if (!builtIn) return;
    const id = window.setTimeout(() => ref.current?.focus(), 250);
    return () => window.clearTimeout(id);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const google = m.info.accounts.length > 0;
  const photos = kind === "idea" || kind === "note";

  const hasText = text.trim().length > 0;
  const ready = builtIn !== undefined && (hasText || (photos && shots.length > 0)) && !(kind === "todo" && !projectId) && !(kind === "event" && (!google || !ev.ready));

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const body = text.trim();
    try {
      if (kind === "idea") {
        const now = new Date().toISOString();
        const [first, ...rest] = body.split("\n");
        const images: string[] = [];
        for (const s of shots) images.push(`![](${await savePhoto("ideas/assets", s.file, s.file.name)})`);
        await api.recordSave(
          IDEAS_DIR,
          fromIdea({
            id: newId("id"),
            title: (first || t("k.cap.photoTitle")).slice(0, 120),
            status: "spark",
            tags: [],
            papers: [],
            promotedTo: "",
            createdAt: now,
            updatedAt: now,
            body: [rest.join("\n").trim(), ...images].filter(Boolean).join("\n\n"),
          }),
        );
      } else if (kind === "note") {
        const time = new Date();
        const day = ymd(time);
        const hhmm = `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
        const dir = `journal/${day.slice(0, 4)}/${day.slice(5, 7)}/assets`;
        const lines = [`- ${hhmm} ${body.replace(/\n+/g, " ")}`.trimEnd()];
        for (const s of shots) lines.push(`  ![](${await savePhoto(dir, s.file, s.file.name)})`);
        await api.journalAppend(day, lines.join("\n"));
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
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      toast(t("m.cap.saved"));
      onClose();
      invalidateAll();
      void m.reload();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const Form = mod?.capture?.Form;
  return (
    <Sheet title={t("m.tab.add")} onClose={onClose} onDone={builtIn ? () => void save() : undefined} doneDisabled={!ready || busy}>
      <div className="k-kinds" style={{ gridTemplateColumns: `repeat(${Math.min(5, BUILT_IN.length + extra.length)}, 1fr)` }}>
        {BUILT_IN.map((k) => (
          <button key={k.id} className={`k-kind${kind === k.id ? " on" : ""}`} onClick={() => setKind(k.id)}>
            <k.icon size={20} />
            {t(k.label)}
          </button>
        ))}
        {extra.map((x) => {
          const Icon = x.capture!.icon;
          return (
            <button key={x.id} className={`k-kind${kind === x.id ? " on" : ""}`} onClick={() => setKind(x.id)}>
              <Icon size={20} />
              {t(x.capture!.label)}
            </button>
          );
        })}
      </div>

      {Form && (
        <div className="k-sheet-pad">
          <Form onClose={onClose} />
        </div>
      )}

      {builtIn && (
        <>
          <div className="k-card">
            <textarea ref={ref} className="k-textarea" value={text} placeholder={t(builtIn.ph)} rows={kind === "idea" ? 5 : 3} onChange={(e) => setText(e.target.value)} />
            {photos && <PhotoStrip shots={shots} onChange={setShots} label={t("k.cap.photo")} />}
          </div>
          <div className="k-cap-hint">
            <Mic size={13} /> {kind === "note" ? t("m.cap.noteHint") : t("m.cap.voiceHint")}
          </div>
          {kind === "todo" &&
            (projects.length === 0 ? (
              <div className="k-banner">{t("m.cap.noProject")}</div>
            ) : (
              <div className="k-card flush">
                <Field label={t("m.cap.project")}>
                  <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("m.cap.due")}>
                  <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                </Field>
              </div>
            ))}
          {kind === "event" && (google ? <NewEventFields ev={ev} /> : <div className="k-banner">{t("k.cap.needGoogle")}</div>)}
        </>
      )}
    </Sheet>
  );
}
