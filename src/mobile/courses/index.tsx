// courses: not built yet.
import { GraduationCap } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const coursesModule: HubModule = { id: "courses", icon: GraduationCap, title: "k.mod.courses", desktop: "courses", open: (nav) => nav.push(() => <Soon title="k.mod.courses" />) };
