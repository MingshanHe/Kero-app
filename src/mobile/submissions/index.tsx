// submissions: not built yet.
import { Send } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const submissionsModule: HubModule = { id: "submissions", icon: Send, title: "k.mod.submissions", desktop: "submissions", open: (nav) => nav.push(() => <Soon title="k.mod.submissions" />) };
