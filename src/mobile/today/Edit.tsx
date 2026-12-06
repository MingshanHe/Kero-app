// Choose Today's dashboard blocks: turn them on or off and put them in order.
import { ArrowDown, ArrowUp } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { Btn, Item, List, Note, Page, Toggle } from "../ui";
import { resetTodayLayout, saveTodayLayout, useTodayLayout, type BlockId } from "./layout";

export function TodayEdit() {
  const { t } = useI18n();
  const layout = useTodayLayout();
  const ids = layout.order;
  const move = (id: BlockId, by: number) => {
    const i = ids.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    saveTodayLayout({ ...layout, order: next });
  };
  const show = (id: BlockId, on: boolean) => saveTodayLayout({ ...layout, off: on ? layout.off.filter((x) => x !== id) : [...layout.off, id] });
  return (
    <Page title={t("k.td.edit.title")}>
      <List>
        {ids.map((id, i) => (
          <Item
            key={id}
            title={t(`k.td.b.${id}` as TKey)}
            sub={t(`k.td.b.${id}.sub` as TKey)}
            trail={
              <span className="k-td-moves">
                <button className="k-td-move" onClick={() => move(id, -1)} disabled={i === 0} aria-label={t("k.td.edit.up")}>
                  <ArrowUp size={17} />
                </button>
                <button className="k-td-move" onClick={() => move(id, 1)} disabled={i === ids.length - 1} aria-label={t("k.td.edit.down")}>
                  <ArrowDown size={17} />
                </button>
                <Toggle checked={!layout.off.includes(id)} onChange={(v) => show(id, v)} label={t(`k.td.b.${id}` as TKey)} />
              </span>
            }
          />
        ))}
      </List>
      <Note>{t("k.td.edit.hint")}</Note>
      <div className="k-td-reset">
        <Btn kind="ghost" small onClick={resetTodayLayout}>
          {t("k.td.edit.reset")}
        </Btn>
      </div>
    </Page>
  );
}
