// Quick capture of an expense: the amount, what it was, a photo of the receipt.
// Everything else has a default and stays folded away.
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { CATEGORIES, CURRENCIES, EXPENSES_DIR, fromExpense, newExpense, type ExpenseFile, type PaidBy } from "../../lib/expenses";
import { newId, today } from "../../lib/records";
import { useI18n } from "../../i18n";
import { useM } from "../context";
import { PhotoStrip, type Shot } from "../photos";
import { invalidate } from "../store";
import { Btn, Chips, Field, Segmented, toast } from "../ui";
import { KEY, attach, catLabel, parseAmount, saveFiles, useExpenses } from "./data";

const LAST_CATEGORY = "kero.m.exp.category";

function lastCategory(): string {
  try {
    const v = localStorage.getItem(LAST_CATEGORY) ?? "";
    if ((CATEGORIES as readonly string[]).includes(v)) return v;
  } catch {
    /* ignore */
  }
  return CATEGORIES[0];
}

export function CaptureForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const { settings } = useExpenses();
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [more, setMore] = useState(false);
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState(lastCategory);
  const [paidBy, setPaidBy] = useState<PaidBy>("me");
  const [project, setProject] = useState("");
  /** "" = the currency set on the computer. */
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  // The record's id exists before its photos are saved: they go to expenses/<id>/assets.
  const id = useRef(newId("e"));
  /** Photos already written (shot id → file), so saving again after an error does not write them twice. */
  const written = useRef(new Map<string, ExpenseFile>());
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => amountRef.current?.focus(), 250);
    return () => window.clearTimeout(timer);
  }, []);

  const currency = picked || settings.currency;
  const value = parseAmount(amount);
  const ready = value > 0 || shots.length > 0 || title.trim().length > 0;
  const projectName = m.data.projects.find((p) => p.id === project)?.name ?? "";
  const summary = [date === today() ? t("k.expenses.today") : date, catLabel(category, t), t(paidBy === "lab" ? "exp.paidBy.lab" : "exp.paidBy.me"), projectName].filter(Boolean).join(" · ");

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      for (const s of shots) {
        if (written.current.has(s.id)) continue;
        const [file] = await saveFiles(id.current, [s.file]);
        written.current.set(s.id, file);
      }
      const files = shots.map((s) => written.current.get(s.id)).filter((f): f is ExpenseFile => !!f);
      const base = newExpense(settings, { id: id.current, paidBy });
      await api.recordSave(
        EXPENSES_DIR,
        fromExpense({
          ...base,
          title: title.trim() || catLabel(category, t) || t("k.expenses.untitled"),
          amount: value,
          date: date || today(),
          category,
          project,
          currency,
          // The receipt is the first document on the list.
          docs: attach(base.docs, "first", files, t("exp.otherDoc")),
        }),
      );
      try {
        localStorage.setItem(LAST_CATEGORY, category);
      } catch {
        /* ignore */
      }
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      toast(t("m.cap.saved"));
      invalidate(KEY);
      onClose();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="k-expenses-cap">
      <div className="k-card">
        <div className="k-expenses-amount">
          <span>{currency}</span>
          <input ref={amountRef} inputMode="decimal" autoComplete="off" value={amount} placeholder="0" aria-label={t("exp.f.amount")} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <input className="k-expenses-title" value={title} placeholder={t("k.expenses.titlePh")} onChange={(e) => setTitle(e.target.value)} />
        <PhotoStrip shots={shots} onChange={setShots} label={t("k.expenses.snap")} />
      </div>

      <button className={`k-expenses-more${more ? " open" : ""}`} aria-expanded={more} onClick={() => setMore(!more)}>
        <span>{summary}</span>
        <ChevronDown size={18} />
      </button>

      {more && (
        <>
          <Chips value={category} options={CATEGORIES.map((c) => ({ id: c as string, label: catLabel(c, t) }))} onChange={setCategory} />
          <div className="k-card flush">
            <Field label={t("exp.f.date")}>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <div className="k-field">
              <span className="k-field-label">{t("exp.f.paidBy")}</span>
              <span className="k-field-ctl">
                <Segmented
                  value={paidBy}
                  options={[
                    { id: "me", label: t("exp.paidBy.me") },
                    { id: "lab", label: t("exp.paidBy.lab") },
                  ]}
                  onChange={setPaidBy}
                />
              </span>
            </div>
            <Field label={t("exp.f.project")}>
              <select value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">{t("exp.noProject")}</option>
                {m.data.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("exp.f.currency")}>
              <select value={currency} onChange={(e) => setPicked(e.target.value)}>
                {[...new Set([currency, ...CURRENCIES])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </>
      )}

      <div className="k-expenses-save">
        <Btn kind="fill" wide busy={busy} disabled={!ready} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      </div>
    </div>
  );
}
