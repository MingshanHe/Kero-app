// pet: the computer's pet on the phone. The same pet (pet/ in the data folder, the same engine
// and store), with its page, shop, wardrobe, work, diary, chat and friends.
import { PawPrint } from "lucide-react";
import "./pet.css";
import { useI18n } from "../../i18n";
import { loadProfile } from "../../lib/pet/store";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { infoOf, noteEvents, sayOf, Sprite, usePetOff, useThePet } from "./shared";
import { PetPage } from "./Home";
import { PetSettingsPage } from "./Settings";

/** Today's header: the pet, small; a few words next to it when something is up. Tap for its page. */
function Companion() {
  const off = usePetOff();
  return off ? null : <CompanionOn />;
}

function CompanionOn() {
  const { t } = useI18n();
  const nav = useNav();
  const pet = useThePet(noteEvents, 60_000);
  const s = pet.state;
  const p = pet.profile;
  if (!s || !p) return null;
  const line = sayOf(t, s, p);
  return (
    <button className="k-pet-chip k-pet-comp" onClick={() => nav.push(() => <PetPage />)} aria-label={p.name || t("k.mod.pet")}>
      {line && <span className="k-pet-comp-say">{line}</span>}
      <span className="k-pet-face">
        <Sprite pet={pet} size={44} />
      </span>
    </button>
  );
}

/** The hub's tile: what is up with it, or its level and mood. */
function Info() {
  const { t } = useI18n();
  const pet = useThePet(noteEvents, 60_000);
  if (!pet.loaded) return null;
  if (!pet.state || !pet.profile) return <>{t("k.pet.none")}</>;
  return <>{infoOf(t, pet.state, pet.profile)}</>;
}

/** Me → settings: its name, or that it is off on this phone. */
function SettingsValue() {
  const { t } = useI18n();
  const off = usePetOff();
  const { data } = useLoad("pet.profile", loadProfile);
  return <>{off ? t("k.pet.set.off") : (data?.name ?? "")}</>;
}

export const petModule: HubModule = {
  id: "pet",
  icon: PawPrint,
  title: "k.mod.pet",
  desktop: "pet",
  open: (nav) => nav.push(() => <PetPage />),
  Info,
  Companion,
  settings: { title: "k.mod.pet", Value: SettingsValue, open: (nav) => nav.push(() => <PetSettingsPage />) },
};
