// Plugins on the phone: the installed ones run here as on the computer (same
// sandbox, same permissions), their Today cards sit on Today, and new ones can
// be made on the phone by describing them to the AI.
import "./plugins.css";
import { Puzzle } from "lucide-react";
import type { HubModule } from "../modules";
import { PluginsInfo, PluginsPage, TodayPlugins } from "./pages";

export const pluginsModule: HubModule = {
  id: "plugins",
  icon: Puzzle,
  title: "k.mod.plugins",
  open: (nav) => nav.push(() => <PluginsPage />),
  Info: PluginsInfo,
  Section: TodayPlugins,
};
