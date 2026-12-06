// pet: not built yet.
import { PawPrint } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const petModule: HubModule = { id: "pet", icon: PawPrint, title: "k.mod.pet", desktop: "pet", open: (nav) => nav.push(() => <Soon title="k.mod.pet" />) };
