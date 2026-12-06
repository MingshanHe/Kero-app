// Expenses (报销): note a purchase and photograph its receipt on the spot, then
// follow it until the money is back. The records are the computer's
// (expenses/<id>.md, lib/expenses); categories and budgets are set up there.
import "./expenses.css";
import { ReceiptText } from "lucide-react";
import { useI18n } from "../../i18n";
import type { HubModule } from "../modules";
import { useNav, type Nav } from "../nav";
import { Stat } from "../ui";
import { CaptureForm } from "./Capture";
import { owedOf, useExpenses } from "./data";
import { ExpensesPage } from "./ExpensesPage";

const open = (nav: Nav) => nav.push(() => <ExpensesPage />);

/** Today: what you are still owed. Nothing while there are no expenses at all. */
function Tile() {
  const { t, lang } = useI18n();
  const nav = useNav();
  const { list, settings } = useExpenses();
  if (!list || !list.length) return null;
  const owed = owedOf(list, lang, settings.currency);
  const todo = owed.todo + owed.rejected;
  const sub = todo > 0 ? t("k.expenses.nToSubmit", { n: todo }) : owed.process > 0 ? t("exp.todayProcess", { n: owed.process }) : t("k.expenses.allClear");
  return <Stat label={t("k.expenses.owed")} value={owed.amount} sub={sub} onClick={() => open(nav)} />;
}

/** The hub: how many still have to be handed in, else the amount on its way back. */
function Info() {
  const { t, lang } = useI18n();
  const { list, settings } = useExpenses();
  if (!list) return null;
  const owed = owedOf(list, lang, settings.currency);
  const todo = owed.todo + owed.rejected;
  if (todo > 0) return <>{t("k.expenses.nToSubmit", { n: todo })}</>;
  return owed.count > 0 ? <>{owed.amount}</> : null;
}

export const expensesModule: HubModule = {
  id: "expenses",
  icon: ReceiptText,
  title: "k.mod.expenses",
  desktop: "expenses",
  open,
  Info,
  Tile,
  capture: { icon: ReceiptText, label: "k.mod.expenses", Form: CaptureForm },
};
