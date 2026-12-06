// board: not built yet.
import { Kanban } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const boardModule: HubModule = { id: "board", icon: Kanban, title: "k.mod.board", desktop: "board", open: (nav) => nav.push(() => <Soon title="k.mod.board" />) };
