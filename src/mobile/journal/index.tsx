// journal: not built yet.
import { NotebookPen } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const journalModule: HubModule = { id: "journal", icon: NotebookPen, title: "k.mod.journal", desktop: "journal", open: (nav) => nav.push(() => <Soon title="k.mod.journal" />) };
