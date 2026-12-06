// The expenses page: what you are owed, then every purchase by month.
import { useState } from "react";
import { Download, Paperclip, Plus, ReceiptText } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { missingDocs, money, moneyList, statusLabel, toCsv, totals, type Expense } from "../../lib/expenses";
import { useI18n } from "../../i18n";
import { useM } from "../context";
import { useNav } from "../nav";
import { Btn, Card, Chips, Empty, IconBtn, Item, List, Loading, Page, Sec, Tag, toast } from "../ui";
import { STATUS_TONE, dayLabel, fileCount, owedOf, useExpenses } from "./data";
import { ExpenseDetail } from "./Detail";

type Filter = "all" | "todo" | "process" | "paid" | "self" | "missing";

const MATCH: Record<Filter, (e: Expense) => boolean> = {
  all: () => true,
  todo: (e) => e.status === "draft" || e.status === "rejected",
  process: (e) => e.status === "submitted" || e.status === "approved",
  paid: (e) => e.status === "paid",
  self: (e) => e.status === "self",
  missing: missingDocs,
};

export function ExpensesPage() {
  const { t, lang, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const { list, settings, error, put, drop } = useExpenses();
  const [picked, setPicked] = useState<Filter>("all");
  const [exporting, setExporting] = useState(false);

  const add = () => m.openCapture("expenses");
  const addButton = <IconBtn icon={<Plus size={20} />} label={t("k.expenses.add")} tone="tint" onClick={add} />;

  if (!list) {
    return (
      <Page title={t("k.mod.expenses")} right={addButton}>
        {error ? (
          <div className="k-banner warn pre">
            <span>{error}</span>
          </div>
        ) : (
          <Loading />
        )}
      </Page>
    );
  }
  if (!list.length) {
    return (
      <Page title={t("k.mod.expenses")} right={addButton}>
        <Empty icon={<ReceiptText size={36} />} title={t("exp.emptyTitle")} body={t("k.expenses.emptyBody")}>
          <Btn kind="fill" icon={<Plus size={17} />} onClick={add}>
            {t("k.expenses.add")}
          </Btn>
        </Empty>
      </Page>
    );
  }

  const owed = owedOf(list, lang, settings.currency);
  const count = (f: Filter) => list.filter(MATCH[f]).length;
  const options: { id: Filter; label: string; n: number }[] = [
    { id: "all", label: t("exp.all"), n: list.length },
    { id: "todo", label: t("k.expenses.stage.todo"), n: count("todo") },
    { id: "process", label: t("k.expenses.stage.process"), n: count("process") },
    { id: "paid", label: t("exp.status.paid"), n: count("paid") },
  ];
  if (count("self") > 0) options.push({ id: "self", label: t("exp.status.self"), n: count("self") });
  if (count("missing") > 0) options.push({ id: "missing", label: t("exp.missing"), n: count("missing") });
  // A chip that went away (its last record changed) falls back to everything.
  const filter: Filter = options.some((o) => o.id === picked) ? picked : "all";

  // Newest first, one block per month.
  const shown = list.filter(MATCH[filter]).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const groups: { key: string; items: Expense[] }[] = [];
  for (const e of shown) {
    const key = e.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(e);
    else groups.push({ key, items: [e] });
  }
  const monthLabel = (key: string) => (/^\d{4}-\d{2}$/.test(key) ? fmt.month(new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1)) : t("k.expenses.noDate"));

  const projectName = (id: string) => (id ? (m.data.projects.find((p) => p.id === id)?.name ?? "") : "");
  const exportCsv = async () => {
    if (!shown.length || exporting) return;
    setExporting(true);
    try {
      await api.shareText("kero-expenses.csv", toCsv(shown, t, projectName));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Page title={t("k.mod.expenses")} right={addButton}>
      <Card tone="tint">
        <div className="k-expenses-owed-label">{t("k.expenses.owed")}</div>
        <div className="k-expenses-owed">{owed.amount}</div>
        <div className="k-expenses-stages">
          <button className="k-expenses-stage" onClick={() => setPicked("todo")}>
            <span>
              {t("k.expenses.stage.todo")} · {t("exp.card.count", { n: owed.todo + owed.rejected })}
            </span>
            <b>{owed.todoAmount}</b>
          </button>
          <button className="k-expenses-stage" onClick={() => setPicked("process")}>
            <span>
              {t("k.expenses.stage.process")} · {t("exp.card.count", { n: owed.process })}
            </span>
            <b>{owed.processAmount}</b>
          </button>
        </div>
        {owed.rejected > 0 && <div className="k-expenses-rejected">{t("exp.todayRejected", { n: owed.rejected })}</div>}
      </Card>

      <div className="k-expenses-chips">
        <Chips value={filter} options={options} onChange={setPicked} />
      </div>

      {groups.length === 0 && (
        <Card tone="plain">
          <span className="k-mute">{t("exp.noMatch")}</span>
        </Card>
      )}
      {groups.map((g) => (
        <Sec key={g.key || "-"} title={monthLabel(g.key)} action={<span className="k-num">{moneyList(totals(g.items), "total", lang, settings.currency)}</span>}>
          <List>
            {g.items.map((e) => {
              const files = fileCount(e);
              return (
                <Item
                  key={e.id}
                  title={e.title || t("k.expenses.untitled")}
                  sub={
                    <>
                      {[e.vendor, dayLabel(e.date, fmt)].filter(Boolean).join(" · ")}
                      {e.paidBy === "lab" && ` · ${t("exp.paidBy.labShort")}`}
                      {files > 0 && (
                        <span className="k-expenses-clip">
                          <Paperclip size={12} />
                          {files}
                        </span>
                      )}
                    </>
                  }
                  trail={
                    <span className="k-expenses-amt">
                      <b className="k-num">{money(e.amount, e.currency, lang)}</b>
                      <Tag tone={STATUS_TONE[e.status]}>{statusLabel(e.status, e.paidBy, t)}</Tag>
                    </span>
                  }
                  onClick={() => nav.push(() => <ExpenseDetail initial={e} onChange={put} onGone={drop} />)}
                />
              );
            })}
          </List>
        </Sec>
      ))}

      <div className="k-expenses-export">
        <Btn kind="ghost" icon={<Download size={16} />} busy={exporting} disabled={!shown.length} onClick={() => void exportCsv()}>
          {t("exp.export")}
        </Btn>
      </div>
    </Page>
  );
}
