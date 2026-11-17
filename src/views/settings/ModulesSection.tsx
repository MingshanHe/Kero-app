// Settings → Sidebar and modules: show / hide / turn off each module, delete a module's data
// (moved to the trash for 30 days), put deleted data back, and where the layout is kept.
import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { Loader2, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { TrashedModule } from "../../lib/types";
import { useI18n } from "../../i18n";
import { isModuleId, MODULES, moduleDef, useLayout, type ModuleDef } from "../../lib/modules";

const size = (n: number) => (n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(1)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ModulesSection() {
  const { t } = useI18n();
  const nav = useLayout();
  const [trash, setTrash] = useState<TrashedModule[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const loadTrash = useCallback(() => void api.moduleTrashList().then(setTrash, () => setTrash([])), []);
  useEffect(loadTrash, [loadTrash]);

  const state = (m: ModuleDef): "shown" | "hidden" | "off" => (nav.isOff(m.id) ? "off" : nav.isShown(m.id) ? "shown" : "hidden");
  const setState = async (m: ModuleDef, s: "shown" | "hidden" | "off") => {
    if (s === "off" && !nav.isOff(m.id) && m.affects && !(await api.confirm(t(m.affects)))) return;
    // One layout write: the hidden flag and the off list together.
    const items = nav.layout.items.map((it) => (it.kind === "module" && it.id === m.id ? { kind: "module" as const, id: m.id, ...(s === "hidden" ? { hidden: true } : {}) } : it));
    const rest = nav.layout.off.filter((x) => x !== m.id);
    nav.setLayout({ ...nav.layout, items, off: s === "off" ? [...rest, m.id] : rest });
  };

  const del = async (m: ModuleDef) => {
    setError(null);
    setNote(null);
    setBusy(m.id);
    try {
      const sz = await api.moduleDataSize(m.id);
      if (!sz.files) {
        setNote(t("mod.noData", { name: t(m.label) }));
        return;
      }
      if (!(await api.confirm(t("mod.deleteConfirm", { name: t(m.label), files: sz.files, size: size(sz.bytes) })))) return;
      await api.moduleDeleteData(m.id);
      setNote(t("mod.deleted", { name: t(m.label) }));
      loadTrash();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const restore = async (x: TrashedModule) => {
    setError(null);
    setNote(null);
    setBusy(x.id);
    try {
      await api.moduleRestore(x.id);
      setNote(t("mod.restored", { name: isModuleId(x.module) ? t(moduleDef(x.module).label) : x.module }));
      loadTrash();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <h2 className="section-title">{t("settings.nav.sidebar")}</h2>
      <section className="card">
        <h3>{t("side.title")}</h3>
        <p className="muted">{t("side.hint")}</p>
        <div className="inline-row">
          <button className="btn" onClick={() => nav.setEditing(true)}>
            <Pencil size={14} /> {t("side.edit")}
          </button>
          <button className="btn ghost" onClick={nav.reset}>
            <RotateCcw size={14} /> {t("side.reset")}
          </button>
        </div>
        <label className="check" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={nav.local} onChange={(e) => nav.setLocal(e.target.checked)} /> {t("side.local")}
        </label>
        <p className="muted small">{t("side.localHint")}</p>
      </section>

      <section className="card">
        <h3>{t("mod.title")}</h3>
        <p className="muted">{t("mod.hint")}</p>
        <div className="modules-table">
          {MODULES.map((m) => {
            const s = state(m);
            const Icon = m.icon;
            return (
              <div key={m.id} className={`modules-row ${s}`}>
                <Icon size={16} />
                <div className="modules-name">
                  <span>{t(m.label)}</span>
                  {s === "off" && m.stops && <small>{t(m.stops)}</small>}
                  {s === "off" && !m.stops && <small>{t("mod.offKept")}</small>}
                </div>
                <div className="seg small fit">
                  <button className={s === "shown" ? "on" : ""} onClick={() => void setState(m, "shown")}>
                    {t("mod.shown")}
                  </button>
                  <button className={s === "hidden" ? "on" : ""} onClick={() => void setState(m, "hidden")}>
                    {t("mod.hidden")}
                  </button>
                  {m.closable && (
                    <button className={s === "off" ? "on" : ""} onClick={() => void setState(m, "off")}>
                      {t("mod.off")}
                    </button>
                  )}
                </div>
                {m.id !== "today" ? (
                  <button className="icon-btn" disabled={!!busy} onClick={() => void del(m)} title={t("mod.delete")}>
                    {busy === m.id ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
                  </button>
                ) : (
                  <span className="icon-btn" aria-hidden />
                )}
              </div>
            );
          })}
        </div>
        <p className="muted small">{t("mod.levels")}</p>
        {note && <div className="banner ok">{note}</div>}
        {error && <div className="banner error pre">{error}</div>}
      </section>

      {trash.length > 0 && (
        <section className="card">
          <h3>{t("mod.trash")}</h3>
          <p className="muted">{t("mod.trashHint")}</p>
          {trash.map((x) => (
            <div key={x.id} className="trash-row">
              <span className="grow">
                {isModuleId(x.module) ? t(moduleDef(x.module).label) : x.module}
                <span className="muted small">
                  {" · "}
                  {format(new Date(x.at), "yyyy-MM-dd HH:mm")} · {t("mod.files", { n: x.files })} · {size(x.bytes)}
                </span>
              </span>
              <button className="btn small" disabled={!!busy} onClick={() => void restore(x)}>
                {busy === x.id ? <Loader2 size={13} className="spin" /> : <RotateCcw size={13} />} {t("mod.restore")}
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
