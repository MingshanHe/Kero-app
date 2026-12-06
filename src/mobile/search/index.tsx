// search: not built yet.
import { Search } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const searchModule: HubModule = { id: "search", icon: Search, title: "k.mod.search", hidden: true, open: (nav) => nav.push(() => <Soon title="k.mod.search" />) };
