import { useEffect, useRef, useState } from "react";
import { CalendarDays, CalendarPlus, ChevronDown, ListChecks, Settings2 } from "lucide-react";
import { meetingsOf, openActions, type MeetingKind } from "../../lib/meetings";
import { today } from "../../lib/records";
import type { NotePage } from "../../lib/types";
import { useI18n } from "../../i18n";
import { kindLabel } from "./MeetingForm";

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** All meeting notes of a project: open action items first, then the meetings, newest first. */
export function ProjectMeetings({
  pages,
  kinds,
  onOpen,
  onNew,
  onEditKinds,
  onSave,
}: {
  pages: NotePage[];
  kinds: MeetingKind[];
  onOpen: (id: string) => void;
  onNew: (kind: string) => void;
  onEditKinds: () => void;
  onSave: (page: NotePage) => void;
}) {
  const { t, fmt } = useI18n();
  const day = (iso: string) => fmt.date(new Date(`${iso}T00:00:00`));
  const short = (iso: string) => fmt.monthDay(new Date(`${iso}T00:00:00`));
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  const meetings = meetingsOf(pages);
  const actions = openActions(pages);
  const now = today();
  const next = meetings
    .map((p) => p.meet!.next)
    .filter((d) => d && d >= now)
    .sort()[0];
  const kindIds = [...new Set([...kinds.map((k) => k.id), ...meetings.map((p) => p.meet!.kind)])];
  const counts = kindIds.map((id) => [id, meetings.filter((p) => p.meet!.kind === id).length] as const).filter(([id, n]) => n > 0 || kinds.some((k) => k.id === id));

  const s = q.trim().toLowerCase();
  const rows = meetings
    .filter((p) => !kind || p.meet!.kind === kind)
    .filter((p) => {
      if (!s) return true;
      const m = p.meet!;
      return `${p.title} ${m.attendees.join(" ")} ${m.agenda} ${m.decisions} ${m.actions.map((a) => `${a.text} ${a.owner}`).join(" ")} ${p.body}`.toLowerCase().includes(s);
    });

  const markDone = (page: NotePage, id: string) =>
    onSave({ ...page, meet: { ...page.meet!, actions: page.meet!.actions.map((a) => (a.id === id ? { ...a, done: true } : a)) } });

  return (
    <div className="proj-pane">
      <section className="card">
        <div className="subsection-head">
          <h3>
            <CalendarDays size={15} /> {t("meet.title")}
          </h3>
          {next && <span className="meet-next-chip">{t("meet.nextOn", { date: short(next) })}</span>}
          <span className="spacer" />
          <button className="btn small ghost" onClick={onEditKinds}>
            <Settings2 size={13} /> {t("meet.kinds")}
          </button>
          <div className="menu-wrap" ref={menuRef}>
            <button className="btn small primary" onClick={() => setMenu((m) => !m)}>
              <CalendarPlus size={13} /> {t("meet.new")} <ChevronDown size={12} />
            </button>
            {menu && (
              <div className="menu right">
                {kinds.map((k) => (
                  <button
                    key={k.id}
                    onClick={() => {
                      setMenu(false);
                      onNew(k.id);
                    }}
                  >
                    {kindLabel(k.id, kinds, t)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {actions.length > 0 && (
          <div className="meet-open">
            <h4>
              <ListChecks size={14} /> {t("meet.openActions", { n: actions.length })}
            </h4>
            {actions.map(({ page, action: a }) => (
              <div key={`${page.id}:${a.id}`} className={`meet-open-row ${a.due && a.due < now ? "overdue" : ""}`}>
                <input type="checkbox" checked={false} onChange={() => markDone(page, a.id)} title={t("meet.markDone")} />
                <span className="grow">{a.text}</span>
                {a.owner && <span className="chip">{a.owner}</span>}
                {a.due && <span className="meet-due-label">{short(a.due)}</span>}
                <button className="link small" onClick={() => onOpen(page.id)}>
                  {cut(page.title || page.meet!.date, 28)}
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="exp-filters">
          <div className="segmented">
            <button className={kind === "" ? "on" : ""} onClick={() => setKind("")}>
              {t("exp.all")} <em>{meetings.length}</em>
            </button>
            {counts.map(([id, n]) => (
              <button key={id} className={kind === id ? "on" : ""} onClick={() => setKind(id)}>
                {kindLabel(id, kinds, t)} <em>{n}</em>
              </button>
            ))}
          </div>
          <input className="exp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("meet.search")} />
        </div>

        {meetings.length === 0 ? (
          <div className="meet-empty">
            <p className="muted small">{t("meet.none")}</p>
            <button className="btn small primary" onClick={() => onNew(kinds[0]?.id ?? "group")}>
              <CalendarPlus size={13} /> {t("meet.new")}
            </button>
          </div>
        ) : (
          <div className="exp-table-wrap">
            <table className="exp-table meet-table">
              <thead>
                <tr>
                  <th>{t("meet.date")}</th>
                  <th>{t("meet.name")}</th>
                  <th>{t("meet.kind")}</th>
                  <th>{t("meet.attendees")}</th>
                  <th>{t("meet.actions")}</th>
                  <th>{t("meet.decisions")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const m = p.meet!;
                  const done = m.actions.filter((a) => a.done).length;
                  return (
                    <tr key={p.id} className="clickable" onClick={() => onOpen(p.id)}>
                      <td className="nowrap">
                        {m.date ? day(m.date) : "—"}
                        {m.start && <div className="muted small">{m.start}{m.end ? `–${m.end}` : ""}</div>}
                      </td>
                      <td>
                        <button className="link" onClick={(e) => (e.stopPropagation(), onOpen(p.id))}>
                          {p.title || t("nb.untitled")}
                        </button>
                        {m.place && <div className="muted small">{cut(m.place, 40)}</div>}
                      </td>
                      <td>
                        <span className={`meet-kind k-${kinds.findIndex((k) => k.id === m.kind) % 6}`}>{kindLabel(m.kind, kinds, t)}</span>
                      </td>
                      <td className="meet-people">{m.attendees.length ? cut(m.attendees.join(", "), 60) : "—"}</td>
                      <td className="nowrap">{m.actions.length ? `${done}/${m.actions.length}` : "—"}</td>
                      <td className="exp-result">{cut(m.decisions.replace(/\s+/g, " "), 120)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
