// radar: not built yet.
import { Radar } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const radarModule: HubModule = { id: "radar", icon: Radar, title: "k.mod.radar", desktop: "library", open: (nav) => nav.push(() => <Soon title="k.mod.radar" />) };
