import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, Paperclip, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { CATEGORIES, CURRENCIES, EXPENSES_DIR, defaultSettings, fromExpense, guessAmount, loadSettings, newExpense, type ExpenseFile, type ExpenseSettings, type PaidBy } from "../../lib/expenses";
import { htmlToText } from "../../lib/mailText";
import { openKeroHref } from "../../lib/notebook";
import type { MailMessage, Project, ThreadSummary } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { DateField } from "../../components/DateField";

const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const wanted = (a: MailMessage["attachments"][number]) => /pdf|image\//i.test(a.mimeType) || /\.(pdf|png|jpe?g|heic)$/i.test(a.filename);

/** An order confirmation / receipt mail → a reimbursement record, with its attachments as documents. */
export function ToExpenseModal({ thread, messages, onClose }: { thread: ThreadSummary; messages: MailMessage[]; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [settings, setSettings] = useState<ExpenseSettings>(() => defaultSettings(lang));
  const [projects, setProjects] = useState<Project[]>([]);
  const text = useMemo(() => messages.map((m) => m.text ?? htmlToText(m.html ?? "")).join("\n"), [messages]);
  const last = messages[messages.length - 1];
  const [title, setTitle] = useState(thread.subject.replace(/^(re|fw|fwd)\s*:\s*/i, ""));
  const [vendor, setVendor] = useState(thread.from || thread.fromEmail);
  const [date, setDate] = useState(ymdOf(last?.date ?? thread.date));
  const [amount, setAmount] = useState<number>(0);
  const [currency, setCurrency] = useState(settings.currency);
  const [paidBy, setPaidBy] = useState<PaidBy>("me");
  const [category, setCategory] = useState("consumables");
  const [project, setProject] = useState("");
  const attachments = useMemo(() => messages.flatMap((m) => m.attachments.map((a) => ({ m, a }))), [messages]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(attachments.filter(({ a }) => wanted(a)).map(({ a }) => a.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    void loadSettings(lang).then((s) => {
      setSettings(s);
      const g = guessAmount(text, s.currency);
      if (g) {
        setAmount(g.amount);
        setCurrency(g.currency);
      } else setCurrency(s.currency);
    });
    api
      .projectsList()
      .then((ps) => setProjects(ps.filter((p) => !p.archived)))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const e = newExpense(settings, {
        title: title.trim() || thread.subject,
        vendor: vendor.trim(),
        date,
        amount,
        currency,
        paidBy,
        category,
        project,
        source: { type: "mail", account: thread.account, threadId: thread.id, subject: thread.subject },
      });
      await api.recordSave(EXPENSES_DIR, fromExpense(e));
      const files: ExpenseFile[] = [];
      for (const { m, a } of attachments.filter(({ a }) => picked.has(a.id))) {
        try {
          const path = await api.gmailAttachmentToAsset(thread.account, m.id, a.id, `${EXPENSES_DIR}/${e.id}/assets`, a.filename);
          files.push({ path, name: a.filename });
        } catch (err) {
          setError(errorText(err));
        }
      }
      if (files.length) {
        const docs = e.docs.length ? e.docs.map((d, i) => (i === 0 ? { ...d, done: true, files } : d)) : [{ name: t("exp.otherDoc"), done: true, files }];
        await api.recordSave(EXPENSES_DIR, fromExpense({ ...e, docs }));
      }
      setCreated(e.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal to-expense" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h2>{t("exp.fromMailTitle")}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {created ? (
          <>
            <p className="exp-created">
              <CheckCircle2 size={18} /> {t("exp.created")}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={onClose}>
                {t("common.close")}
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  openKeroHref(`kero://expense/${created}`);
                  onClose();
                }}
              >
                {t("exp.openRecord")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">{t("exp.fromMailHint")}</p>
            <label className="field">
              <span>{t("exp.f.title")}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="field-row">
              <label className="field grow">
                <span>{t("exp.f.vendor")}</span>
                <input value={vendor} onChange={(e) => setVendor(e.target.value)} />
              </label>
              <label className="field">
                <span>{t("exp.f.date")}</span>
                <DateField value={date} onChange={(v) => setDate(v)} />
              </label>
            </div>
            <div className="field-row">
              <label className="field grow">
                <span>{t("exp.f.amount")}</span>
                <input type="number" min="0" step="any" value={amount || ""} onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))} />
              </label>
              <label className="field">
                <span>{t("exp.f.currency")}</span>
                <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {[...new Set([currency, ...CURRENCIES])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("exp.f.paidBy")}</span>
                <select value={paidBy} onChange={(e) => setPaidBy(e.target.value as PaidBy)}>
                  <option value="me">{t("exp.paidBy.me")}</option>
                  <option value="lab">{t("exp.paidBy.lab")}</option>
                </select>
              </label>
            </div>
            <div className="field-row">
              <label className="field grow">
                <span>{t("exp.f.category")}</span>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`exp.cat.${c}` as TKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field grow">
                <span>{t("exp.f.project")}</span>
                <select value={project} onChange={(e) => setProject(e.target.value)}>
                  <option value="">{t("exp.noProject")}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {attachments.length > 0 && (
              <div className="field">
                <span>{t("exp.mailAttachments")}</span>
                {attachments.map(({ a }) => (
                  <label key={a.id} className="check small">
                    <input
                      type="checkbox"
                      checked={picked.has(a.id)}
                      onChange={() =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (n.has(a.id)) n.delete(a.id);
                          else n.add(a.id);
                          return n;
                        })
                      }
                    />
                    <Paperclip size={12} /> {a.filename} <em className="muted">{Math.max(1, Math.round(a.size / 1024))} KB</em>
                  </label>
                ))}
              </div>
            )}
            {error && <div className="banner error pre">{error}</div>}
            <div className="modal-actions">
              <button className="btn" onClick={onClose}>
                {t("common.cancel")}
              </button>
              <button className="btn primary" onClick={() => void create()} disabled={busy}>
                {busy && <Loader2 size={14} className="spin" />} {t("exp.createRecord")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
