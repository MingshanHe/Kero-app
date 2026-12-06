// jobs: not built yet.
import { Briefcase } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const jobsModule: HubModule = { id: "jobs", icon: Briefcase, title: "k.mod.jobs", desktop: "jobs", open: (nav) => nav.push(() => <Soon title="k.mod.jobs" />) };
