// One expense: the amount, where it is in the process, its documents with their
// photos, and the rest of its fields (edited on their own page).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Check as CheckIcon, FileText, Loader2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  CATEGORIES,
  CURRENCIES,
  EXPENSES_DIR,
  FLOW,
  docsDone,
  fromExpense,
  money,
  statusLabel,
  withStatus,
  type Expense,
  type ExpenseDoc,
  type ExpenseFile,
  type ExpenseStatus,
  type PaidBy,
} from "../../lib/expenses";
import { useI18n } from "../../i18n";
import { useM } from "../context";
import { useNav } from "../nav";
import { invalidate } from "../store";
import { Btn, Card, Empty, Field, IconBtn, Item, List, Loading, Note, Page, Sec, Segmented, Tag, Tick, toast } from "../ui";
import { IMAGE, KEY, STATUS_TONE, assetUrl, assetsDir, attach, catLabel, dayLabel, parseAmount, saveFiles, useExpenses } from "./data";

/** `onChange` and `onGone` tell the list at once, before the files are read again. */
export function ExpenseDetail({ initial, onChange, onGone }: { initial: Expense; onChange: (e: Expense) => void; onGone: (id: string) => void }) {
  const { t, lang, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const { list } = useExpenses();
  // This page owns the record while it is open: every change is shown at once and written in order.
  const [e, setE] = useState(initial);
  const cur = useRef(initial);
  const chain = useRef<Promise<void>>(Promise.resolve());
  /** The document a photo is being added to (-1 = the "other" one). */
  const [adding, setAdding] = useState<number | null>(null);

  const commit = (next: Expense): Promise<void> => {
    cur.current = next;
    setE(next);
    onChange(next);
    const run = chain.current.then(() => api.recordSave(EXPENSES_DIR, fromExpense(next))).then(() => invalidate(KEY));
    chain.current = run.catch(() => {});
    return run;
  };
  const change = (next: Expense) => void commit(next).catch((err) => toast(errorText(err)));

  // ------------------------------------------------------------ status

  const setStatus = (s: ExpenseStatus) => {
    const c = cur.current;
    if (c.status === s) return;
    const next = withStatus(c, s);
    // A step back takes the dates of the later steps with it.
    const to = FLOW.indexOf(s);
    if (to >= 0 && to < FLOW.indexOf("paid")) {
      next.paidAt = "";
      next.received = null;
    }
    if (to >= 0 && to < FLOW.indexOf("approved")) next.approvedAt = "";
    change(next);
  };

  const isMine = e.paidBy === "me";
  const step = FLOW.indexOf(e.status);
  const nextStatus: ExpenseStatus | null = e.status === "rejected" ? "submitted" : step >= 0 && step < FLOW.length - 1 ? FLOW[step + 1] : null;
  const dates = [
    e.submittedAt && `${t("exp.status.submitted")} ${dayLabel(e.submittedAt, fmt)}`,
    e.approvedAt && `${t("exp.status.approved")} ${dayLabel(e.approvedAt, fmt)}`,
    e.paidAt && `${statusLabel("paid", e.paidBy, t)} ${dayLabel(e.paidAt, fmt)}`,
  ].filter(Boolean);

  // ------------------------------------------------------------ documents

  const patchDoc = (i: number, p: Partial<ExpenseDoc>) => change({ ...cur.current, docs: cur.current.docs.map((d, j) => (j === i ? { ...d, ...p } : d)) });

  const addFiles = async (index: number | null, files: File[]) => {
    setAdding(index ?? -1);
    let added: ExpenseFile[] = [];
    try {
      added = await saveFiles(cur.current.id, files);
    } catch (err) {
      toast(errorText(err));
    }
    setAdding(null);
    if (added.length) change({ ...cur.current, docs: attach(cur.current.docs, index ?? "other", added, t("exp.otherDoc")) });
  };

  const removeFile = (i: number, file: ExpenseFile) => {
    const c = cur.current;
    change({ ...c, docs: c.docs.map((d, j) => (j === i ? { ...d, files: d.files.filter((f) => f.path !== file.path) } : d)) });
    void api.assetTrash(assetsDir(c.id), file.path.replace(/^assets\//, "")).catch(() => {});
  };

  // ------------------------------------------------------------ fields

  const funds = [...new Set((list ?? []).map((x) => x.fund.trim()).filter(Boolean))];
  // Photos added while the edit page is open are kept: it only changes the fields.
  const edit = () => nav.push(() => <ExpenseEdit expense={cur.current} funds={funds} onSave={(next) => commit({ ...next, docs: cur.current.docs })} />);

  const remove = async () => {
    if (!(await api.confirm(t("k.expenses.deleteConfirm")))) return;
    try {
      await chain.current;
      await api.recordDelete(EXPENSES_DIR, cur.current.id);
      onGone(cur.current.id);
      invalidate(KEY);
      toast(t("k.expenses.deleted"));
      nav.pop();
    } catch (err) {
      toast(errorText(err));
    }
  };

  const projectName = e.project ? (m.data.projects.find((p) => p.id === e.project)?.name ?? t("k.expenses.archivedProject")) : "";
  const rows: [string, string][] = [
    [t("exp.f.vendor"), e.vendor],
    [t("exp.f.date"), dayLabel(e.date, fmt, true)],
    [t("exp.f.category"), catLabel(e.category, t)],
    [t("exp.f.paidBy"), t(isMine ? "exp.paidBy.me" : "exp.paidBy.lab")],
    [t("exp.f.project"), projectName],
    [t("exp.f.fund"), e.fund],
    [t("exp.f.currency"), e.currency],
  ];
  if (e.claim) rows.push([t("exp.f.claim"), e.claim]);
  if (e.status === "paid" && isMine && e.received !== null) rows.push([t("exp.f.received"), money(e.received, e.currency, lang)]);
  if (!e.notes.trim()) rows.push([t("exp.notes"), ""]);

  return (
    <Page title={t("k.mod.expenses")} right={<IconBtn icon={<Pencil size={17} />} label={t("k.expenses.edit")} onClick={edit} />}>
      <div className="k-expenses-hero">
        <div className="k-expenses-hero-amount">{money(e.amount, e.currency, lang)}</div>
        <div className="k-expenses-hero-title">{e.title || t("k.expenses.untitled")}</div>
        <div className="k-expenses-hero-sub">{[e.vendor, dayLabel(e.date, fmt)].filter(Boolean).join(" · ")}</div>
        <div className="k-expenses-hero-tags">
          <Tag tone={STATUS_TONE[e.status]}>{statusLabel(e.status, e.paidBy, t)}</Tag>
          {!isMine && <Tag>{t("exp.paidBy.labShort")}</Tag>}
        </div>
      </div>

      <Sec title={t("k.expenses.progress")}>
        <Card>
          <div className="k-expenses-steps">
            {FLOW.map((s, i) => {
              // Forward with one tap; back with the button below.
              const forward = e.status !== "self" && i > Math.max(step, 0);
              return (
                <button key={s} className={`k-expenses-step${e.status === s ? " on" : ""}${step > i ? " done" : ""}`} aria-current={e.status === s ? "step" : undefined} onClick={forward ? () => setStatus(s) : undefined}>
                  <i>{step > i ? <CheckIcon size={13} strokeWidth={3} /> : i + 1}</i>
                  <span>{statusLabel(s, e.paidBy, t)}</span>
                </button>
              );
            })}
          </div>
          {dates.length > 0 && <div className="k-expenses-dates">{dates.join(" · ")}</div>}
          {nextStatus && (
            <div className="k-expenses-next">
              <Btn kind="fill" wide onClick={() => setStatus(nextStatus)}>
                {t("k.expenses.markAs", { status: statusLabel(nextStatus, e.paidBy, t) })}
              </Btn>
            </div>
          )}
          <div className="k-expenses-alts">
            {step > 0 && (
              <Btn kind="ghost" small onClick={() => setStatus(FLOW[step - 1])}>
                {t("k.expenses.stepBack")}
              </Btn>
            )}
            {(e.status === "rejected" || e.status === "self") && (
              <Btn kind="ghost" small onClick={() => setStatus("draft")}>
                {t("k.expenses.backToDraft")}
              </Btn>
            )}
            {(e.status === "submitted" || e.status === "approved") && (
              <Btn kind="ghost" small onClick={() => setStatus("rejected")}>
                {t("k.expenses.markRejected")}
              </Btn>
            )}
            {isMine && (e.status === "draft" || e.status === "rejected") && (
              <Btn kind="ghost" small onClick={() => setStatus("self")}>
                {t("k.expenses.markSelf")}
              </Btn>
            )}
          </div>
        </Card>
      </Sec>

      <Sec title={t("exp.docs")} action={e.docs.length > 0 ? <span>{t("exp.docsProgress", { done: docsDone(e), n: e.docs.length })}</span> : undefined}>
        <div className="k-card flush">
          {e.docs.map((d, i) => {
            const name = d.name || t("exp.otherDoc");
            return (
              <div key={i} className="k-expenses-doc">
                <div className="k-expenses-doc-row">
                  <Tick done={d.done} label={name} onClick={() => patchDoc(i, { done: !d.done })} />
                  <button className="k-expenses-doc-name" onClick={() => patchDoc(i, { done: !d.done })}>
                    {name}
                  </button>
                  <PickFiles className="k-expenses-pick" label={t("k.expenses.addTo", { name })} busy={adding === i} disabled={adding !== null} onFiles={(fs) => void addFiles(i, fs)}>
                    <Camera size={19} />
                  </PickFiles>
                </div>
                {d.files.length > 0 && (
                  <div className="k-expenses-files">
                    {d.files.map((f) => (
                      <Thumb key={f.path} id={e.id} file={f} onOpen={() => nav.push(() => <FilePage id={e.id} file={f} onRemove={() => removeFile(i, f)} />)} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <PickFiles className="k-expenses-addrow" label={t("k.expenses.addOther")} busy={adding === -1} disabled={adding !== null} onFiles={(fs) => void addFiles(null, fs)}>
            <Plus size={19} />
            <span>{t("k.expenses.addOther")}</span>
          </PickFiles>
        </div>
      </Sec>

      <Sec title={t("k.expenses.details")} action={<button onClick={edit}>{t("k.expenses.edit")}</button>}>
        <List>
          {rows.map(([label, value]) => (
            <Item key={label} title={label} value={value || "—"} onClick={edit} />
          ))}
        </List>
        {!!e.notes.trim() && (
          <Card onClick={edit}>
            <div className="k-mute k-small">{t("exp.notes")}</div>
            <div className="k-expenses-notes">{e.notes.trim()}</div>
          </Card>
        )}
      </Sec>

      {e.items.length > 0 && (
        <Sec title={t("exp.items")}>
          <List>
            {e.items.map((it, i) => (
              <Item key={i} title={it.name || "—"} sub={`${it.qty} × ${money(it.price, e.currency, lang)}`} value={money((it.qty || 0) * (it.price || 0), e.currency, lang)} />
            ))}
          </List>
        </Sec>
      )}

      {e.source?.type === "mail" && <Note>{t("exp.fromMail", { subject: e.source.subject })}</Note>}

      <div className="k-expenses-delete">
        <Btn kind="danger" wide icon={<Trash2 size={16} />} onClick={() => void remove()}>
          {t("common.delete")}
        </Btn>
      </div>
    </Page>
  );
}

/** A button that takes a photo or picks files (photos, PDFs). */
function PickFiles({ className, label, busy, disabled, onFiles, children }: { className: string; label: string; busy: boolean; disabled: boolean; onFiles: (files: File[]) => void; children: ReactNode }) {
  return (
    <label className={className} aria-label={label}>
      {busy ? <Loader2 size={19} className="m-spin" /> : children}
      <input
        type="file"
        accept="image/*,application/pdf"
        multiple
        disabled={disabled}
        onChange={(ev) => {
          const files = [...(ev.target.files ?? [])];
          ev.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

/** The blob URL of a photo of the record; `failed` when the file is not on this phone. */
function useAsset(id: string, path: string | null): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    assetUrl(id, path)
      .then((url) => alive && setState({ url, failed: false }))
      .catch(() => alive && setState({ url: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [id, path]);
  return state;
}

const extOf = (path: string) => /\.([A-Za-z0-9]+)$/.exec(path)?.[1] ?? "";

function Thumb({ id, file, onOpen }: { id: string; file: ExpenseFile; onOpen: () => void }) {
  const image = IMAGE.test(file.path);
  const { url } = useAsset(id, image ? file.path : null);
  const [broken, setBroken] = useState(false);
  return (
    <button className="k-expenses-thumb" aria-label={file.name} onClick={onOpen}>
      {url && !broken ? (
        <img src={url} alt="" onError={() => setBroken(true)} />
      ) : (
        <span className="k-expenses-thumb-file">
          <FileText size={20} />
          <small>{extOf(file.path)}</small>
        </span>
      )}
    </button>
  );
}

/** A photo full screen (other files: their name), with share and remove. */
function FilePage({ id, file, onRemove }: { id: string; file: ExpenseFile; onRemove: () => void }) {
  const { t } = useI18n();
  const nav = useNav();
  const image = IMAGE.test(file.path);
  const { url, failed } = useAsset(id, image ? file.path : null);
  const [broken, setBroken] = useState(false);
  const [sharing, setSharing] = useState(false);

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      await api.shareFile(`${EXPENSES_DIR}/${id}/${file.path}`);
    } catch (err) {
      toast(errorText(err));
    } finally {
      setSharing(false);
    }
  };

  const remove = async () => {
    if (!(await api.confirm(t("k.expenses.removeConfirm")))) return;
    onRemove();
    nav.pop();
  };

  return (
    <Page
      title={file.name}
      flush
      right={<IconBtn icon={<Upload size={17} />} label={t("k.expenses.share")} onClick={() => void share()} />}
      footer={
        <>
          <Btn kind="danger" icon={<Trash2 size={16} />} onClick={() => void remove()}>
            {t("k.expenses.remove")}
          </Btn>
          <Btn kind="fill" icon={<Upload size={16} />} busy={sharing} onClick={() => void share()}>
            {t("k.expenses.share")}
          </Btn>
        </>
      }
    >
      {!image ? (
        <Empty icon={<FileText size={36} />} title={file.name} body={t("k.expenses.fileHint")} />
      ) : failed || broken ? (
        <Empty icon={<FileText size={36} />} title={file.name} body={t("k.expenses.notSynced")} />
      ) : url ? (
        <img className="k-expenses-full" src={url} alt={file.name} onError={() => setBroken(true)} />
      ) : (
        <Loading />
      )}
    </Page>
  );
}

/** The fields of an expense, saved together with the button at the bottom. */
function ExpenseEdit({ expense, funds, onSave }: { expense: Expense; funds: string[]; onSave: (e: Expense) => Promise<void> }) {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const { settings } = useExpenses();
  const [d, setD] = useState(expense);
  const [amount, setAmount] = useState(expense.amount ? String(expense.amount) : "");
  const [received, setReceived] = useState(expense.received === null ? "" : String(expense.received));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Expense>) => setD((x) => ({ ...x, ...p }));

  const isMine = d.paidBy === "me";
  // With line items (made on the computer) the amount is their total.
  const hasItems = d.items.length > 0;
  const fundList = [...new Set([...settings.funds, ...funds])];
  const projects = m.data.projects;
  // "Self-paid" makes no sense for something the lab paid.
  const setPaidBy = (v: PaidBy) => set(v === "lab" && d.status === "self" ? { paidBy: v, status: "draft" } : { paidBy: v });

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onSave({
        ...d,
        title: d.title.trim(),
        vendor: d.vendor.trim(),
        fund: d.fund.trim(),
        claim: d.claim.trim(),
        amount: hasItems ? d.amount : parseAmount(amount),
        received: d.status === "paid" && isMine ? (received.trim() ? parseAmount(received) : null) : d.received,
      });
      nav.pop();
    } catch (err) {
      toast(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Page
      title={t("k.expenses.edit")}
      footer={
        <Btn kind="fill" busy={busy} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      <div className="k-card">
        <div className="k-expenses-amount">
          <input inputMode="decimal" autoComplete="off" value={hasItems ? String(d.amount) : amount} disabled={hasItems} placeholder="0" aria-label={t("exp.f.amount")} onChange={(ev) => setAmount(ev.target.value)} />
          <select value={d.currency} aria-label={t("exp.f.currency")} onChange={(ev) => set({ currency: ev.target.value })}>
            {[...new Set([d.currency, ...CURRENCIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        {hasItems && <div className="k-mute k-small">{t("exp.amountFromItems")}</div>}
        <input className="k-expenses-title" value={d.title} placeholder={t("k.expenses.titlePh")} onChange={(ev) => set({ title: ev.target.value })} />
      </div>

      <div className="k-card flush">
        <Field label={t("exp.f.vendor")}>
          <input value={d.vendor} placeholder={t("exp.vendorPh")} onChange={(ev) => set({ vendor: ev.target.value })} />
        </Field>
        <Field label={t("exp.f.date")}>
          <input type="date" value={d.date} onChange={(ev) => set({ date: ev.target.value })} />
        </Field>
        <Field label={t("exp.f.category")}>
          <select value={d.category} onChange={(ev) => set({ category: ev.target.value })}>
            {[...new Set([d.category, ...CATEGORIES])].map((c) => (
              <option key={c} value={c}>
                {catLabel(c, t)}
              </option>
            ))}
          </select>
        </Field>
        <div className="k-field">
          <span className="k-field-label">{t("exp.f.paidBy")}</span>
          <span className="k-field-ctl">
            <Segmented
              value={d.paidBy}
              options={[
                { id: "me", label: t("exp.paidBy.me") },
                { id: "lab", label: t("exp.paidBy.lab") },
              ]}
              onChange={setPaidBy}
            />
          </span>
        </div>
        <Field label={t("exp.f.project")}>
          <select value={d.project} onChange={(ev) => set({ project: ev.target.value })}>
            <option value="">{t("exp.noProject")}</option>
            {!!d.project && !projects.some((p) => p.id === d.project) && <option value={d.project}>{t("k.expenses.archivedProject")}</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("exp.f.fund")}>
          <input list="k-expenses-funds" value={d.fund} placeholder={t("exp.fundPh")} onChange={(ev) => set({ fund: ev.target.value })} />
          <datalist id="k-expenses-funds">
            {fundList.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </Field>
        <Field label={t("exp.f.claim")}>
          <input value={d.claim} placeholder={t("exp.claimPh")} onChange={(ev) => set({ claim: ev.target.value })} />
        </Field>
        {d.status !== "draft" && d.status !== "self" && (
          <Field label={t("exp.f.submittedAt")}>
            <input type="date" value={d.submittedAt} onChange={(ev) => set({ submittedAt: ev.target.value })} />
          </Field>
        )}
        {d.status === "approved" && (
          <Field label={t("exp.f.approvedAt")}>
            <input type="date" value={d.approvedAt} onChange={(ev) => set({ approvedAt: ev.target.value })} />
          </Field>
        )}
        {d.status === "paid" && (
          <Field label={t(isMine ? "exp.f.paidAt" : "exp.f.paidAtLab")}>
            <input type="date" value={d.paidAt} onChange={(ev) => set({ paidAt: ev.target.value })} />
          </Field>
        )}
        {d.status === "paid" && isMine && (
          <Field label={t("exp.f.received")}>
            <input inputMode="decimal" autoComplete="off" value={received} placeholder={amount || String(d.amount)} onChange={(ev) => setReceived(ev.target.value)} />
          </Field>
        )}
        <Field label={t("exp.notes")} stack>
          <textarea rows={4} value={d.notes} placeholder={t("exp.notesPh")} onChange={(ev) => set({ notes: ev.target.value })} />
        </Field>
      </div>
    </Page>
  );
}
