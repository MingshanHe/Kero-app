// focus: not built yet.
import { Timer } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const focusModule: HubModule = { id: "focus", icon: Timer, title: "k.mod.focus", open: (nav) => nav.push(() => <Soon title="k.mod.focus" />) };
