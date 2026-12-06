// The phone's modules: what the hub lists, what they add to Today, to quick
// capture and to settings. Each module lives in its own folder and exports one
// HubModule from its index.tsx; this file only lists them.
import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import type { TKey } from "../i18n";
import type { ModuleId } from "../lib/modules";
import type { Nav } from "./nav";
import { petModule } from "./pet";
import { focusModule } from "./focus";
import { journalModule } from "./journal";
import { ideasModule } from "./ideas";
import { expensesModule } from "./expenses";
import { boardModule } from "./board";
import { searchModule } from "./search";
import { libraryModule } from "./library";
import { radarModule } from "./radar";
import { submissionsModule } from "./submissions";
import { coursesModule } from "./courses";
import { jobsModule } from "./jobs";
import { assistantModule } from "./assistant";
import { cardsModule } from "./cards";
import { pluginsModule } from "./plugins";
import { mailModule } from "./mail";

export interface HubModule {
  id: string;
  icon: LucideIcon;
  /** The module's name. */
  title: TKey;
  /** Open the module's first page. */
  open: (nav: Nav) => void;
  /** The desktop module it belongs to: turned off there, it is left out here too. */
  desktop?: ModuleId;
  /** Not a tile on the hub (search, custom cards: reached another way). */
  hidden?: boolean;
  /** A few words under the name on the hub tile ("3 new", "1 to hand in"). Renders text only. */
  Info?: ComponentType;
  /** A small tile in Today's two-column grid. */
  Tile?: ComponentType;
  /** A full-width block on Today, after the tiles. Renders nothing when it has nothing to say. */
  Section?: ComponentType;
  /** In Today's header, top right (the pet). */
  Companion?: ComponentType;
  /** A kind in quick capture with its own form. */
  capture?: { icon: LucideIcon; label: TKey; Form: ComponentType<{ onClose: () => void }> };
  /** A line in Me → settings. */
  settings?: { title: TKey; Value?: ComponentType; open: (nav: Nav) => void };
}

export const MODULES: HubModule[] = [
  petModule,
  focusModule,
  journalModule,
  ideasModule,
  boardModule,
  expensesModule,
  radarModule,
  libraryModule,
  submissionsModule,
  coursesModule,
  jobsModule,
  mailModule,
  assistantModule,
  pluginsModule,
  cardsModule,
  searchModule,
];
