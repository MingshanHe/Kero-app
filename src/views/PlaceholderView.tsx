import { KanbanSquare, Mail, Send } from "lucide-react";
import type { ViewId } from "../lib/types";
import { useI18n, type TKey } from "../i18n";

const CONTENT: Partial<Record<ViewId, { title: TKey; version: string; icon: typeof Mail; items: TKey[] }>> = {
  mail: {
    title: "nav.mail",
    version: "v0.3",
    icon: Mail,
    items: ["plan.mail.1", "plan.mail.2", "plan.mail.3", "plan.mail.4"],
  },
  projects: {
    title: "nav.projects",
    version: "v0.3",
    icon: KanbanSquare,
    items: ["plan.projects.1", "plan.projects.2", "plan.projects.3"],
  },
  submissions: {
    title: "nav.submissions",
    version: "v0.3",
    icon: Send,
    items: ["plan.submissions.1", "plan.submissions.2", "plan.submissions.3", "plan.submissions.4"],
  },
};

export function PlaceholderView({ view }: { view: ViewId }) {
  const { t } = useI18n();
  const c = CONTENT[view];
  if (!c) return null;
  const Icon = c.icon;
  return (
    <div className="placeholder">
      <header className="page-head" data-tauri-drag-region />
      <div className="placeholder-card">
        <div className="placeholder-icon">
          <Icon size={30} />
        </div>
        <h1>
          {t(c.title)} <span className="badge large">{c.version}</span>
        </h1>
        <p className="muted">{t("plan.inProgress")}</p>
        <ul>
          {c.items.map((i) => (
            <li key={i}>{t(i)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
