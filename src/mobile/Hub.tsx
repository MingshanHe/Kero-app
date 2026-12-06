// The hub: every module as a tile, in the order you chose, and the search.
import { ArrowDown, ArrowUp, Search, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../i18n";
import { usePhoneLayout, useModules } from "./layout";
import { searchModule } from "./search";
import { useNav } from "./nav";
import { SampleBanner } from "./Today";
import { useM } from "./context";
import { IconBtn, Item, List, Note, Page, Toggle } from "./ui";

export function HubScreen() {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const mods = useModules().filter((x) => !x.hidden);
  return (
    <Page title={t("k.tab.hub")} eyebrow={t("k.hub.eyebrow")} right={<IconBtn icon={<SlidersHorizontal size={18} />} label={t("k.hub.edit")} onClick={() => nav.push(() => <HubEdit />)} />}>
      {m.sample && <SampleBanner />}
      <button className="k-search" style={{ width: "100%", marginBottom: 14 }} onClick={() => searchModule.open(nav)}>
        <Search size={17} />
        <span>{t("k.hub.search")}</span>
      </button>
      <div className="k-grid3">
        {mods.map((x) => {
          const Icon = x.icon;
          const Info = x.Info;
          return (
            <button key={x.id} className="k-card k-mod tap" onClick={() => x.open(nav)}>
              <Icon size={22} className="k-mod-icon" />
              <span className="k-mod-name">{t(x.title)}</span>
              {Info && (
                <span className="k-mod-info">
                  <Info />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </Page>
  );
}

/** Show, hide and reorder the hub's tiles. */
function HubEdit() {
  const { t } = useI18n();
  const { layout, save } = usePhoneLayout();
  const mods = useModules(true).filter((x) => !x.hidden);
  const ids = mods.map((x) => x.id);
  const move = (id: string, by: number) => {
    const i = ids.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    save({ ...layout, order: next });
  };
  const show = (id: string, on: boolean) => save({ ...layout, order: ids, hidden: on ? layout.hidden.filter((x) => x !== id) : [...layout.hidden, id] });
  return (
    <Page title={t("k.hub.edit")}>
      <List>
        {mods.map((x, i) => {
          const Icon = x.icon;
          return (
            <Item
              key={x.id}
              lead={<Icon size={20} />}
              title={t(x.title)}
              trail={
                <span className="k-rowflex">
                  <button className="k-iconbtn" style={{ width: 32, height: 32, background: "none" }} onClick={() => move(x.id, -1)} disabled={i === 0} aria-label="↑">
                    <ArrowUp size={16} />
                  </button>
                  <button className="k-iconbtn" style={{ width: 32, height: 32, background: "none" }} onClick={() => move(x.id, 1)} disabled={i === mods.length - 1} aria-label="↓">
                    <ArrowDown size={16} />
                  </button>
                  <Toggle checked={!layout.hidden.includes(x.id)} onChange={(v) => show(x.id, v)} label={t(x.title)} />
                </span>
              }
            />
          );
        })}
      </List>
      <Note>{t("k.hub.editHint")}</Note>
    </Page>
  );
}
