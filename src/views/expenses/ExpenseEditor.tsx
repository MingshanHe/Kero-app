import { useEffect, useRef, useState } from "react";
import { Check, Copy, FileText, Mail, Paperclip, Plus, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { registerDropTarget } from "../../lib/fileDrop";
import {
  CATEGORIES,
  CURRENCIES,
  FLOW,
  filePath,
  itemsTotal,
  statusLabel,
  withStatus,
  money,
  type Expense,
  type ExpenseDoc,
  type ExpenseFile,
  type ExpenseStatus,
} from "../../lib/expenses";
import type { Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|heic)$/i;

interface Props {
  expense: Expense;
  projects: Project[];
  vendors: string[];
  funds: string[];
  dataDir: string;
  onChange: (e: Expense) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onClose: () => void;
}

/** One purchase: what, how much, who paid, documents and where it is in the process. */
export function ExpenseEditor({ expense: e, projects, vendors, funds, dataDir, onChange, onDelete, onDuplicate, onClose }: Props) {
  const { t, lang } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busyDoc, setBusyDoc] = useState<number | null>(null);
  const cur = useRef(e);
  cur.current = e;
  const docsRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<Expense>) => onChange({ ...cur.current, ...patch });
  const setStatus = (s: ExpenseStatus) => onChange(withStatus(cur.current, s));

  useEffect(() => {
    if (!e.title) titleRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ items

  const setItems = (items: Expense["items"]) => set(items.length ? { items, amount: itemsTotal(items) } : { items });

  // ------------------------------------------------------------ documents

  const setDocs = (docs: ExpenseDoc[]) => set({ docs });
  const patchDoc = (i: number, p: Partial<ExpenseDoc>) => setDocs(cur.current.docs.map((d, j) => (j === i ? { ...d, ...p } : d)));

  /** Copy files into expenses/<id>/assets and attach them to a document (a new one if `index` is null). */
  const attach = async (index: number | null, paths: string[]) => {
    const added: ExpenseFile[] = [];
    setBusyDoc(index ?? -1);
    for (const p of paths) {
      try {
        const rel = await api.assetImport(`expenses/${cur.current.id}/assets`, p);
        added.push({ path: rel, name: p.split(/[\\/]/).pop() ?? rel });
      } catch (err) {
        setError(errorText(err));
      }
    }
    setBusyDoc(null);
    if (!added.length) return;
    const docs = [...cur.current.docs];
    let i = index;
    if (i === null || i >= docs.length) {
      i = docs.findIndex((d) => !d.done);
      if (i < 0) {
        docs.push({ name: t("exp.otherDoc"), done: false, files: [] });
        i = docs.length - 1;
      }
    }
    docs[i] = { ...docs[i], done: true, files: [...docs[i].files, ...added] };
    setDocs(docs);
  };

  const pick = async (index: number | null) => {
    const paths = await api.pickFiles(t("exp.attach"));
    if (paths.length) await attach(index, paths);
  };

  // Files dragged from Finder / Explorer: onto a document row, or anywhere in the list.
  useEffect(() => {
    const el = docsRef.current;
    if (!el) return;
    return registerDropTarget(el, (paths, x, y) => {
      const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-doc]");
      void attach(row ? Number(row.dataset.doc) : null, paths);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.id]);

  const openFile = (f: ExpenseFile, reveal: boolean) =>
    void api.openDataFile(filePath(dataDir, e.id, f), reveal).catch((err) => setError(errorText(err)));

  const isMine = e.paidBy === "me";
  const step = FLOW.indexOf(e.status);
  const hasItems = e.items.length > 0;

  return (
    <div className="exp-editor">
      <div className="exp-ed-head">
        <input
          ref={titleRef}
          className="exp-ed-title"
          value={e.title}
          placeholder={t("exp.titlePh")}
          onChange={(ev) => set({ title: ev.target.value })}
        />
        <button className="icon-btn" title={t("exp.duplicate")} onClick={onDuplicate}>
          <Copy size={15} />
        </button>
        <button className="icon-btn danger" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={15} />
        </button>
        <button className="icon-btn" title={t("common.close")} onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* progress */}
      <div className="exp-flow">
        {FLOW.map((s, i) => (
          <button
            key={s}
            className={`exp-step ${e.status === s ? "on" : ""} ${step >= 0 && i < step ? "done" : ""}`}
            onClick={() => setStatus(s)}
          >
            <i>{step >= 0 && i < step ? <Check size={11} /> : i + 1}</i>
            <span>{statusLabel(s, e.paidBy, t)}</span>
          </button>
        ))}
        <span className="exp-flow-side">
          <button className={`exp-alt rejected ${e.status === "rejected" ? "on" : ""}`} onClick={() => setStatus("rejected")}>
            {t("exp.status.rejected")}
          </button>
          {isMine && (
            <button className={`exp-alt self ${e.status === "self" ? "on" : ""}`} title={t("exp.selfHint")} onClick={() => setStatus("self")}>
              {t("exp.status.self")}
            </button>
          )}
        </span>
      </div>

      <div className="exp-grid">
        <label className="field">
          <span>{t("exp.f.date")}</span>
          <input type="date" value={e.date} onChange={(ev) => set({ date: ev.target.value })} />
        </label>
        <label className="field">
          <span>{t("exp.f.amount")}</span>
          <div className="exp-amount">
            <input
              type="number"
              min="0"
              step="any"
              value={e.amount || ""}
              disabled={hasItems}
              title={hasItems ? t("exp.amountFromItems") : ""}
              onChange={(ev) => set({ amount: Math.max(0, Number(ev.target.value) || 0) })}
            />
            <select value={e.currency} onChange={(ev) => set({ currency: ev.target.value })}>
              {[...new Set([e.currency, ...CURRENCIES])].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </label>
        <div className="field">
          <span>{t("exp.f.paidBy")}</span>
          <div className="segmented small">
            <button className={isMine ? "on" : ""} onClick={() => set({ paidBy: "me" })}>
              {t("exp.paidBy.me")}
            </button>
            <button className={!isMine ? "on" : ""} onClick={() => set({ paidBy: "lab", ...(e.status === "self" ? { status: "draft" as const } : {}) })}>
              {t("exp.paidBy.lab")}
            </button>
          </div>
        </div>
        <label className="field">
          <span>{t("exp.f.vendor")}</span>
          <input list="exp-vendors" value={e.vendor} placeholder={t("exp.vendorPh")} onChange={(ev) => set({ vendor: ev.target.value })} />
          <datalist id="exp-vendors">
            {vendors.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>{t("exp.f.category")}</span>
          <select value={e.category} onChange={(ev) => set({ category: ev.target.value })}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`exp.cat.${c}` as TKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("exp.f.project")}</span>
          <select value={e.project} onChange={(ev) => set({ project: ev.target.value })}>
            <option value="">{t("exp.noProject")}</option>
            {projects
              .filter((p) => !p.archived || p.id === e.project)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span>{t("exp.f.fund")}</span>
          <input list="exp-funds" value={e.fund} placeholder={t("exp.fundPh")} onChange={(ev) => set({ fund: ev.target.value })} />
          <datalist id="exp-funds">
            {funds.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>{t("exp.f.claim")}</span>
          <input value={e.claim} placeholder={t("exp.claimPh")} onChange={(ev) => set({ claim: ev.target.value })} />
        </label>
        {e.status !== "draft" && e.status !== "self" && (
          <label className="field">
            <span>{t("exp.f.submittedAt")}</span>
            <input type="date" value={e.submittedAt} onChange={(ev) => set({ submittedAt: ev.target.value })} />
          </label>
        )}
        {e.status === "approved" && (
          <label className="field">
            <span>{t("exp.f.approvedAt")}</span>
            <input type="date" value={e.approvedAt} onChange={(ev) => set({ approvedAt: ev.target.value })} />
          </label>
        )}
        {e.status === "paid" && (
          <label className="field">
            <span>{isMine ? t("exp.f.paidAt") : t("exp.f.paidAtLab")}</span>
            <input type="date" value={e.paidAt} onChange={(ev) => set({ paidAt: ev.target.value })} />
          </label>
        )}
        {e.status === "paid" && isMine && (
          <label className="field">
            <span>{t("exp.f.received")}</span>
            <input
              type="number"
              min="0"
              step="any"
              value={e.received ?? e.amount ?? ""}
              onChange={(ev) => set({ received: ev.target.value === "" ? null : Math.max(0, Number(ev.target.value) || 0) })}
            />
          </label>
        )}
      </div>

      {/* line items */}
      <section className="exp-sec">
        <div className="exp-sec-head">
          <h4>{t("exp.items")}</h4>
          <span className="muted small">{hasItems ? t("exp.itemsTotal", { total: money(itemsTotal(e.items), e.currency, lang) }) : t("exp.itemsHint")}</span>
          <span className="spacer" />
          <button className="btn tiny ghost" onClick={() => setItems([...e.items, { name: "", qty: 1, price: 0 }])}>
            <Plus size={12} /> {t("exp.addItem")}
          </button>
        </div>
        {hasItems && (
          <table className="exp-items">
            <thead>
              <tr>
                <th>{t("exp.item.name")}</th>
                <th className="num">{t("exp.item.qty")}</th>
                <th className="num">{t("exp.item.price")}</th>
                <th className="num">{t("exp.item.subtotal")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {e.items.map((it, i) => (
                <tr key={i}>
                  <td>
                    <input value={it.name} placeholder={t("exp.item.namePh")} onChange={(ev) => setItems(e.items.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
                  </td>
                  <td className="num">
                    <input type="number" min="0" step="any" value={it.qty || ""} onChange={(ev) => setItems(e.items.map((x, j) => (j === i ? { ...x, qty: Number(ev.target.value) || 0 } : x)))} />
                  </td>
                  <td className="num">
                    <input type="number" min="0" step="any" value={it.price || ""} onChange={(ev) => setItems(e.items.map((x, j) => (j === i ? { ...x, price: Number(ev.target.value) || 0 } : x)))} />
                  </td>
                  <td className="num muted">{money((it.qty || 0) * (it.price || 0), e.currency, lang)}</td>
                  <td>
                    <button className="icon-btn tiny" onClick={() => setItems(e.items.filter((_, j) => j !== i))}>
                      <X size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* documents */}
      <section className="exp-sec">
        <div className="exp-sec-head">
          <h4>{t("exp.docs")}</h4>
          <span className="muted small">
            {t("exp.docsProgress", { done: e.docs.filter((d) => d.done).length, n: e.docs.length })}
          </span>
          <span className="spacer" />
          <button className="btn tiny ghost" onClick={() => setDocs([...e.docs, { name: "", done: false, files: [] }])}>
            <Plus size={12} /> {t("exp.addDoc")}
          </button>
        </div>
        <div className="exp-docs-list" ref={docsRef}>
          {e.docs.map((d, i) => (
            <div key={i} className={`exp-doc ${d.done ? "done" : ""}`} data-doc={i}>
              <input type="checkbox" checked={d.done} onChange={(ev) => patchDoc(i, { done: ev.target.checked })} />
              <input className="exp-doc-name" value={d.name} placeholder={t("exp.docNamePh")} onChange={(ev) => patchDoc(i, { name: ev.target.value })} />
              <div className="exp-files">
                {d.files.map((f, j) => (
                  <span key={f.path} className="exp-file">
                    <button title={t("exp.openFileHint")} onClick={(ev) => openFile(f, ev.altKey)}>
                      {IMAGE.test(f.path) ? <img src={api.fileUrl(filePath(dataDir, e.id, f))} alt="" /> : <FileText size={12} />}
                      <span>{f.name}</span>
                    </button>
                    <button className="exp-file-x" title={t("exp.removeFile")} onClick={() => patchDoc(i, { files: d.files.filter((_, k) => k !== j) })}>
                      <X size={10} />
                    </button>
                  </span>
                ))}
              </div>
              <button className="icon-btn tiny" title={t("exp.attach")} onClick={() => void pick(i)} disabled={busyDoc !== null}>
                <Paperclip size={12} />
              </button>
              <button className="icon-btn tiny" title={t("common.delete")} onClick={() => setDocs(e.docs.filter((_, j) => j !== i))}>
                <X size={12} />
              </button>
            </div>
          ))}
          {e.docs.length === 0 && <p className="muted small">{t("exp.noDocs")}</p>}
          <p className="muted small exp-drop-hint">{busyDoc !== null ? t("exp.attaching") : t("exp.dropHint")}</p>
        </div>
      </section>

      <section className="exp-sec">
        <div className="exp-sec-head">
          <h4>{t("exp.notes")}</h4>
        </div>
        <textarea className="exp-notes" value={e.notes} placeholder={t("exp.notesPh")} onChange={(ev) => set({ notes: ev.target.value })} />
      </section>

      {e.source?.type === "mail" && (
        <p className="muted small exp-source">
          <Mail size={12} /> {t("exp.fromMail", { subject: e.source.subject })}
        </p>
      )}
      {error && <div className="banner error pre">{error}</div>}
    </div>
  );
}
