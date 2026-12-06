// plugins: not built yet.
import { Puzzle } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const pluginsModule: HubModule = { id: "plugins", icon: Puzzle, title: "k.mod.plugins", open: (nav) => nav.push(() => <Soon title="k.mod.plugins" />) };
