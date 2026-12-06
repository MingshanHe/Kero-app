// The pet's few settings on the phone: whether it shows on Today, its name, and which look it
// wears. Everything else (personality, bedtime, the chat's daily limit) is in the computer's pet house.
import { useEffect, useState } from "react";
import { errorText } from "../../lib/api";
import { useI18n } from "../../i18n";
import { customAvatar } from "../../lib/pet/store";
import { invalidate } from "../store";
import { Field, Item, List, Loading, Note, Page, Sec, Segmented, Toggle, toast } from "../ui";
import { setPetOff, Sprite, usePetOff, useThePet } from "./shared";

/** localStorage: the look you drew last ("custom:<id>"), so going back to the hatched one can be undone here. */
const LAST_LOOK_KEY = "kero.m.pet.lastLook";

function lastLookSaved(): string {
  try {
    const v = localStorage.getItem(LAST_LOOK_KEY) || "";
    return customAvatar(v) ? v : "";
  } catch {
    return "";
  }
}

type Look = "pixel" | "custom";

export function PetSettingsPage() {
  const { t } = useI18n();
  const off = usePetOff();
  const pet = useThePet(undefined, 60_000);
  const p = pet.profile;
  const savedName = p?.name ?? "";
  const avatar = p?.avatar ?? "";
  const [name, setName] = useState(savedName);
  const [lastLook, setLastLook] = useState(lastLookSaved);

  // The name as saved (once loaded, or changed on the computer).
  useEffect(() => setName(savedName), [savedName]);
  useEffect(() => {
    if (!customAvatar(avatar)) return;
    try {
      localStorage.setItem(LAST_LOOK_KEY, avatar);
    } catch {
      /* ignore */
    }
    setLastLook(avatar);
  }, [avatar]);

  const saveName = async () => {
    const next = name.trim();
    if (!p || next === p.name) return;
    try {
      await pet.updateProfile({ name: next });
      invalidate("pet.profile");
      toast(t("social.saved"));
    } catch (e) {
      toast(errorText(e));
    }
  };
  const setLook = async (v: Look) => {
    const next = v === "pixel" ? "pixel" : lastLook;
    if (!p || !next || next === p.avatar) return;
    try {
      await pet.updateProfile({ avatar: next });
    } catch (e) {
      toast(errorText(e));
    }
  };

  return (
    <Page title={t("k.mod.pet")}>
      <List>
        <Item title={t("k.pet.set.show")} trail={<Toggle checked={!off} onChange={(v) => setPetOff(!v)} label={t("k.pet.set.show")} />} />
      </List>
      <Note>{t("k.pet.set.showNote")}</Note>

      {!pet.loaded ? (
        <Loading />
      ) : !p ? (
        <Note>{t("k.pet.set.none")}</Note>
      ) : (
        <Sec>
          <div className="k-pet-stage small">
            <Sprite pet={pet} size={110} />
          </div>
          <div className="k-card flush">
            <Field label={t("pet.name")}>
              <input value={name} maxLength={20} enterKeyHint="done" onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} />
            </Field>
            {(customAvatar(avatar) || lastLook) && (
              <div className="k-field stack">
                <span className="k-field-label">{t("k.pet.set.look")}</span>
                <Segmented<Look>
                  value={customAvatar(avatar) ? "custom" : "pixel"}
                  options={[
                    { id: "pixel", label: t("k.pet.set.hatched") },
                    { id: "custom", label: t("k.pet.set.drawn") },
                  ]}
                  onChange={(v) => void setLook(v)}
                />
              </div>
            )}
          </div>
          <Note>{t("k.pet.set.more")}</Note>
        </Sec>
      )}
    </Page>
  );
}
