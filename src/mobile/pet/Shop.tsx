// The pet's shop (things to eat and use, bought with coins) and its wardrobe (what it wears).
import { useState } from "react";
import { Check } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { buy, equip, type PetState } from "../../lib/pet/engine";
import { ITEMS, nameOf, type ItemKind } from "../../lib/pet/catalog";
import { Btn, Chips, Empty, Item, List, Loading, Note, Page, Sec } from "../ui";
import { Coins, effectText, Pic, Sprite, useRun, useThePet } from "./shared";

/** What the phone's shop sells (furniture belongs to the room, which the computer shows). */
const SHOP_KINDS: ItemKind[] = ["food", "clean", "medicine", "toy"];

export function ShopPage() {
  const { t, lang } = useI18n();
  const pet = useThePet();
  const { run } = useRun(pet);
  const [kind, setKind] = useState<ItemKind>("food");
  const s = pet.state;
  if (!pet.loaded)
    return (
      <Page title={t("pet.tab.shop")}>
        <Loading />
      </Page>
    );
  if (!s)
    return (
      <Page title={t("pet.tab.shop")}>
        <Empty title={t("social.err.noPet")} />
      </Page>
    );
  return (
    <Page title={t("pet.tab.shop")} right={<Coins n={s.coins} />}>
      <Chips value={kind} options={SHOP_KINDS.map((k) => ({ id: k, label: t(`pet.kind.${k}` as TKey) }))} onChange={setKind} />
      <List>
        {ITEMS.filter((i) => i.kind === kind).map((it) => {
          const have = s.items[it.id] ?? 0;
          const name = nameOf(it.name, lang);
          return (
            <Item
              key={it.id}
              lead={<Pic emoji={it.emoji} />}
              title={name}
              sub={effectText(it.effect, t)}
              value={have > 0 ? (it.consumable ? `×${have}` : t("pet.owned")) : undefined}
              trail={
                it.consumable || !have ? (
                  <Btn small kind="soft" disabled={s.coins < it.price} onClick={() => void run((st) => buy(st, it.id, 1), t("pet.bought", { item: name }))}>
                    <Coins n={it.price} />
                  </Btn>
                ) : undefined
              }
            />
          );
        })}
      </List>
      <Note>{t("k.pet.shopNote")}</Note>
    </Page>
  );
}

const SLOTS: ("hat" | "face" | "neck")[] = ["hat", "face", "neck"];

export function WardrobePage() {
  const { t, lang } = useI18n();
  const pet = useThePet();
  const { run } = useRun(pet);
  const s = pet.state;
  if (!pet.loaded)
    return (
      <Page title={t("pet.tab.wardrobe")}>
        <Loading />
      </Page>
    );
  if (!s)
    return (
      <Page title={t("pet.tab.wardrobe")}>
        <Empty title={t("social.err.noPet")} />
      </Page>
    );
  // Buying an outfit puts it on.
  const buyAndWear = (slot: "hat" | "face" | "neck", id: string) => (st: PetState) => {
    const r = buy(st, id, 1);
    return r.ok ? equip(r.state, slot, id) : r;
  };
  return (
    <Page title={t("pet.tab.wardrobe")} right={<Coins n={s.coins} />}>
      <div className="k-pet-stage small">
        <Sprite pet={pet} size={150} />
      </div>
      {!s.hatched && <Note>{t("k.pet.wearLater")}</Note>}
      {SLOTS.map((slot) => {
        const worn = s.outfit[slot];
        return (
          <Sec key={slot} title={t(`pet.kind.${slot}` as TKey)}>
            <List>
              <Item title={t("pet.none")} trail={!worn ? <Check size={18} className="k-pet-on" /> : undefined} onClick={() => void run((st) => equip(st, slot, null))} />
              {ITEMS.filter((i) => i.kind === slot).map((it) => {
                const have = !!s.items[it.id];
                const name = nameOf(it.name, lang);
                return have ? (
                  <Item key={it.id} lead={<Pic emoji={it.emoji} />} title={name} trail={worn === it.id ? <Check size={18} className="k-pet-on" /> : undefined} onClick={() => void run((st) => equip(st, slot, it.id))} />
                ) : (
                  <Item
                    key={it.id}
                    lead={<Pic emoji={it.emoji} />}
                    title={name}
                    trail={
                      <Btn small kind="soft" disabled={s.coins < it.price} onClick={() => void run(buyAndWear(slot, it.id), t("pet.bought", { item: name }))}>
                        <Coins n={it.price} />
                      </Btn>
                    }
                  />
                );
              })}
            </List>
          </Sec>
        );
      })}
    </Page>
  );
}
