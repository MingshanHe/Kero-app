// cards: not built yet.
import { LayoutGrid } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const cardsModule: HubModule = { id: "cards", icon: LayoutGrid, title: "k.mod.cards", hidden: true, open: (nav) => nav.push(() => <Soon title="k.mod.cards" />) };
