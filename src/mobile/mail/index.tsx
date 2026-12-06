// mail: not built yet.
import { Mail } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const mailModule: HubModule = { id: "mail", icon: Mail, title: "k.mod.mail", desktop: "mail", open: (nav) => nav.push(() => <Soon title="k.mod.mail" />) };
