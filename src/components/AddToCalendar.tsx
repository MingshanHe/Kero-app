import { useState } from "react";
import { CalendarPlus, Check } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { GoogleAccount } from "../lib/types";
import { useI18n } from "../i18n";

interface Props {
  accounts: GoogleAccount[];
  title: string;
  /** YYYY-MM-DD */
  date: string;
  description?: string;
}

/** Create an all-day event in an account's primary Google calendar. */
export function AddToCalendar({ accounts, title, date, description }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!accounts.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const create = async (account: string) => {
    setOpen(false);
    setState("busy");
    setError(null);
    try {
      const [y, m, d] = date.split("-").map(Number);
      const next = new Date(y, m - 1, d + 1);
      const end = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
      await api.calendarCreateEvent({ account, calendarId: "primary", title, start: date, end, allDay: true, description });
      setState("done");
    } catch (e) {
      setError(errorText(e));
      setState("idle");
    }
  };

  return (
    <span className="add-cal">
      <button
        type="button"
        className="btn small ghost"
        disabled={state === "busy"}
        onClick={() => (accounts.length === 1 ? create(accounts[0].email) : setOpen((o) => !o))}
        title={error ?? undefined}
      >
        {state === "done" ? <Check size={13} /> : <CalendarPlus size={13} />}{" "}
        {state === "done" ? t("cal.added") : t("cal.addToCalendar")}
      </button>
      {open && (
        <span className="add-cal-menu">
          {accounts.map((a) => (
            <button key={a.email} type="button" onClick={() => create(a.email)}>
              <i style={{ background: a.color }} /> {a.email}
            </button>
          ))}
        </span>
      )}
      {error && <span className="small-error">{error}</span>}
    </span>
  );
}
