// ideas: not built yet.
import { Lightbulb } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const ideasModule: HubModule = { id: "ideas", icon: Lightbulb, title: "k.mod.ideas", desktop: "ideas", open: (nav) => nav.push(() => <Soon title="k.mod.ideas" />) };
