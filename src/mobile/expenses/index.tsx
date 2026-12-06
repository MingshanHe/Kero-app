// expenses: not built yet.
import { ReceiptText } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const expensesModule: HubModule = { id: "expenses", icon: ReceiptText, title: "k.mod.expenses", desktop: "expenses", open: (nav) => nav.push(() => <Soon title="k.mod.expenses" />) };
