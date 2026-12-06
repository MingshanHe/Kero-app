// assistant: not built yet.
import { Sparkles } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const assistantModule: HubModule = { id: "assistant", icon: Sparkles, title: "k.mod.assistant", open: (nav) => nav.push(() => <Soon title="k.mod.assistant" />) };
