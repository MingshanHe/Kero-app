// Shown instead of a module that is turned off (Settings → Sidebar and modules).
import { Power } from "lucide-react";
import { useI18n } from "../i18n";
import { moduleDef, useLayout, type ModuleId } from "../lib/modules";

export function ModuleOff({ id }: { id: ModuleId }) {
  const { t } = useI18n();
  const { setOff } = useLayout();
  const def = moduleDef(id);
  return (
    <div className="module-off">
      <Power size={34} />
      <h2>{t("mod.offTitle", { name: t(def.label) })}</h2>
      <p className="muted">{def.stops ? t(def.stops) : t("mod.offKept")}</p>
      <button className="btn primary" onClick={() => setOff(id, false)}>
        {t("mod.turnOn")}
      </button>
    </div>
  );
}
