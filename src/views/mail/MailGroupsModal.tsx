import { useState } from "react";
import { ArrowDown, ArrowUp, Bell, BellOff, ChevronDown, ChevronRight, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  CATEGORIES,
  defaultGroups,
  isBuiltin,
  newGroupId,
  RULE_FIELDS,
  type GroupMode,
  type MailGroup,
  type MailGroupsConfig,
  type MailRule,
} from "../../lib/mailGroups";
import type { AppInfo, MailPrefs } from "../../lib/types";
import { useI18n, type TFn, type TKey } from "../../i18n";

const MODES: GroupMode[] = ["show", "collapse", "hide"];
const EMOJI = ["📥", "🎓", "🔔", "💬", "👥", "🏷️", "⭐", "🧪", "📄", "💼", "🏫", "🧾", "✈️", "💰", "🛒", "📰", "🗑️", "📁"];

export function groupLabel(g: MailGroup, t: TFn): string {
  return g.name.trim() || (isBuiltin(g.id) ? t(`mailgrp.${g.id}` as TKey) : g.id);
}

/** New-mail notifications (per computer): used here and in Settings → Accounts. */
export function MailNotifyPrefs({ info, onInfo }: { info: AppInfo; onInfo: (i: AppInfo) => void }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<MailPrefs>) =>
    api
      .mailSetPrefs({ ...info.mail, ...p })
      .then(onInfo)
      .catch((e) => setError(errorText(e)));
  return (
    <div className="mail-notify-prefs">
      <label className="check">
        <input type="checkbox" checked={info.mail.notify} onChange={(e) => void set({ notify: e.target.checked })} /> {t("mailnotif.enable")}
      </label>
      <label className="field-inline">
        <span>{t("mailnotif.interval")}</span>
        <select value={info.mail.intervalMin} onChange={(e) => void set({ intervalMin: Number(e.target.value) })}>
          {[1, 3, 5, 10, 15, 30].map((n) => (
            <option key={n} value={n}>
              {t("mailnotif.min", { n })}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">{t("mailnotif.hint")}</p>
      {error && <div className="banner error pre">{error}</div>}
    </div>
  );
}

interface Props {
  cfg: MailGroupsConfig;
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  onSave: (cfg: MailGroupsConfig) => Promise<void>;
  onClose: () => void;
}

/** Mail groups (show / collapse / hide, notifications, rules, sender assignments) and notifications. */
export function MailGroupsModal({ cfg, info, onInfo, onSave, onClose }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<MailGroupsConfig>(() => JSON.parse(JSON.stringify(cfg)));
  const [open, setOpen] = useState<string | null>(null);
  const [emojiFor, setEmojiFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (id: string, p: Partial<MailGroup>) => setDraft((d) => ({ ...d, groups: d.groups.map((g) => (g.id === id ? { ...g, ...p } : g)) }));
  const move = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      const gs = [...d.groups];
      const j = i + dir;
      if (j < 0 || j >= gs.length) return d;
      [gs[i], gs[j]] = [gs[j], gs[i]];
      return { ...d, groups: gs };
    });
  const setRules = (id: string, rules: MailRule[]) => patch(id, { rules });

  const addGroup = () => {
    const g: MailGroup = { id: newGroupId(), name: t("mailgrp.newName"), emoji: "📁", mode: "show", notify: false, rules: [{ field: "from", value: "" }] };
    setDraft((d) => ({ ...d, groups: [...d.groups, g] }));
    setOpen(g.id);
  };

  const removeGroup = async (g: MailGroup) => {
    if (!(await api.confirm(t("mailgrp.deleteConfirm", { name: groupLabel(g, t) })))) return;
    setDraft((d) => ({
      ...d,
      groups: d.groups.filter((x) => x.id !== g.id),
      senders: Object.fromEntries(Object.entries(d.senders).filter(([, id]) => id !== g.id)),
    }));
  };

  const reset = async () => {
    if (!(await api.confirm(t("mailgrp.resetConfirm")))) return;
    const def = defaultGroups();
    setDraft((d) => {
      // Keep custom groups that senders were assigned to, after the defaults.
      const used = new Set(Object.values(d.senders));
      const extra = d.groups.filter((g) => !isBuiltin(g.id) && used.has(g.id));
      return { ...def, groups: [...def.groups, ...extra], senders: d.senders };
    });
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(draft);
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const senders = Object.entries(draft.senders).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide mail-groups-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h2>{t("mailgrp.manage")}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <section className="mg-section">
          <h3>{t("mailnotif.title")}</h3>
          <MailNotifyPrefs info={info} onInfo={onInfo} />
        </section>

        <section className="mg-section">
          <div className="mg-head">
            <h3>{t("mailgrp.title")}</h3>
            <span className="spacer" />
            <label className="check">
              <input type="checkbox" checked={draft.grouped} onChange={(e) => setDraft((d) => ({ ...d, grouped: e.target.checked }))} /> {t("mailgrp.groupedInbox")}
            </label>
          </div>
          <p className="muted small">{t("mailgrp.rulesHint")}</p>
          <div className="mg-list">
            {draft.groups.map((g, i) => (
              <div key={g.id} className={`mg-row ${open === g.id ? "open" : ""}`}>
                <div className="mg-main">
                  <span className="mg-order">
                    <button className="icon-btn tiny" title={t("mailgrp.up")} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp size={12} />
                    </button>
                    <button className="icon-btn tiny" title={t("mailgrp.down")} disabled={i === draft.groups.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown size={12} />
                    </button>
                  </span>
                  <span className="mg-emoji-wrap">
                    <button className="mg-emoji" onClick={() => setEmojiFor(emojiFor === g.id ? null : g.id)}>
                      {g.emoji}
                    </button>
                    {emojiFor === g.id && (
                      <div className="mg-emoji-pop">
                        {EMOJI.map((e) => (
                          <button
                            key={e}
                            onClick={() => {
                              patch(g.id, { emoji: e });
                              setEmojiFor(null);
                            }}
                          >
                            {e}
                          </button>
                        ))}
                      </div>
                    )}
                  </span>
                  <input
                    className="mg-name"
                    value={g.name}
                    placeholder={isBuiltin(g.id) ? t(`mailgrp.${g.id}` as TKey) : t("mailgrp.name")}
                    onChange={(e) => patch(g.id, { name: e.target.value })}
                  />
                  <div className="segmented small">
                    {MODES.map((m) => (
                      <button key={m} className={g.mode === m ? "on" : ""} onClick={() => patch(g.id, { mode: m })}>
                        {t(`mailgrp.mode.${m}` as TKey)}
                      </button>
                    ))}
                  </div>
                  <button
                    className={`icon-btn ${g.notify ? "on" : ""}`}
                    title={g.notify ? t("mailgrp.notifyOn") : t("mailgrp.notifyOff")}
                    onClick={() => patch(g.id, { notify: !g.notify })}
                  >
                    {g.notify ? <Bell size={14} /> : <BellOff size={14} />}
                  </button>
                  <button className="btn tiny ghost" onClick={() => setOpen(open === g.id ? null : g.id)}>
                    {open === g.id ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {t("mailgrp.rulesN", { n: g.rules.length })}
                  </button>
                  {isBuiltin(g.id) ? (
                    <span className="mg-del-spacer" />
                  ) : (
                    <button className="icon-btn danger" title={t("mailgrp.delete")} onClick={() => void removeGroup(g)}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                {open === g.id && <RulesEditor group={g} onChange={(rules) => setRules(g.id, rules)} />}
              </div>
            ))}
          </div>
          <button className="btn small" onClick={addGroup}>
            <Plus size={13} /> {t("mailgrp.new")}
          </button>
        </section>

        <section className="mg-section">
          <h3>{t("mailgrp.senders")}</h3>
          <p className="muted small">{t("mailgrp.sendersHint")}</p>
          {senders.length === 0 ? (
            <p className="muted small">{t("mailgrp.noSenders")}</p>
          ) : (
            <div className="mg-senders">
              {senders.map(([key, id]) => (
                <div key={key} className="mg-sender">
                  <span className="grow mono small">{key}</span>
                  <select value={id} onChange={(e) => setDraft((d) => ({ ...d, senders: { ...d.senders, [key]: e.target.value } }))}>
                    {draft.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.emoji} {groupLabel(g, t)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="icon-btn"
                    title={t("common.delete")}
                    onClick={() =>
                      setDraft((d) => {
                        const next = { ...d.senders };
                        delete next[key];
                        return { ...d, senders: next };
                      })
                    }
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <p className="muted small">{t("mailgrp.syncedHint")}</p>
        {error && <div className="banner error pre">{error}</div>}
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => void reset()}>
            <RotateCcw size={13} /> {t("mailgrp.reset")}
          </button>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={() => void save()} disabled={busy}>
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

function RulesEditor({ group, onChange }: { group: MailGroup; onChange: (rules: MailRule[]) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const rules = group.rules;
  const set = (i: number, r: Partial<MailRule>) => onChange(rules.map((x, j) => (j === i ? { ...x, ...r } : x)));
  const needle = q.trim().toLowerCase();
  const shown = rules.map((r, i) => ({ r, i })).filter(({ r }) => !needle || r.value.toLowerCase().includes(needle));
  return (
    <div className="mg-rules">
      <div className="mg-rules-head">
        <button className="btn tiny ghost" onClick={() => onChange([{ field: "from", value: "" }, ...rules])}>
          <Plus size={12} /> {t("mailgrp.addRule")}
        </button>
        {rules.length > 8 && <input className="mg-rule-filter" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("mailgrp.filterRules")} />}
      </div>
      {group.id === "primary" && rules.length === 0 && <p className="muted small">{t("mailgrp.primaryHint")}</p>}
      <div className="mg-rule-list">
        {shown.map(({ r, i }) => (
          <div key={i} className="mg-rule">
            <select
              value={r.field}
              onChange={(e) => {
                const field = e.target.value as MailRule["field"];
                set(i, { field, value: field === "category" ? "promotions" : field === "bulk" ? "" : r.value });
              }}
            >
              {RULE_FIELDS.map((f) => (
                <option key={f} value={f}>
                  {t(`mailgrp.field.${f}` as TKey)}
                </option>
              ))}
            </select>
            {r.field === "category" ? (
              <select className="grow" value={r.value} onChange={(e) => set(i, { value: e.target.value })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`mailgrp.cat.${c}` as TKey)}
                  </option>
                ))}
              </select>
            ) : r.field === "bulk" ? (
              <span className="grow muted small">{t("mailgrp.bulkHint")}</span>
            ) : (
              <input
                className="grow"
                value={r.value}
                placeholder={t(`mailgrp.ph.${r.field}` as TKey)}
                onChange={(e) => set(i, { value: e.target.value })}
              />
            )}
            <button className="icon-btn" onClick={() => onChange(rules.filter((_, j) => j !== i))}>
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
