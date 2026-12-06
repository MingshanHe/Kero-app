// library: not built yet.
import { LibraryBig } from "lucide-react";
import type { HubModule } from "../modules";
import { Soon } from "../Soon";

export const libraryModule: HubModule = { id: "library", icon: LibraryBig, title: "k.mod.library", desktop: "library", open: (nav) => nav.push(() => <Soon title="k.mod.library" />) };
