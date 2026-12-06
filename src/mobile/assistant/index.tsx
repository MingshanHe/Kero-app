// assistant: the chat with Kero's assistant (Chat.tsx), today's brief on the Today
// page (Brief.tsx), and the settings of the AI service every module uses (ai.tsx).
import "./assistant.css";
import { Sparkles } from "lucide-react";
import { useI18n } from "../../i18n";
import { useM } from "../context";
import type { HubModule } from "../modules";
import { AiSettingsPage, useAiReady } from "./ai";
import { BriefSection } from "./Brief";
import { AssistantPage } from "./Chat";

/** The model in use, or "not set up": under the hub tile and on the settings line. */
function ModelName() {
  const { t } = useI18n();
  const m = useM();
  const ready = useAiReady();
  return <>{ready ? m.info.ai.model : t("k.assistant.unset")}</>;
}

export const assistantModule: HubModule = {
  id: "assistant",
  icon: Sparkles,
  title: "k.mod.assistant",
  open: (nav) => nav.push(() => <AssistantPage />),
  Info: ModelName,
  Section: BriefSection,
  settings: { title: "k.assistant.service", Value: ModelName, open: (nav) => nav.push(() => <AiSettingsPage />) },
};
