// The pet in its room (小窝): the back of the room, the pet, then what stands in front of it.
import { useMemo } from "react";
import { useI18n } from "../../i18n";
import { PetSprite, type Act } from "../../components/pet/PetSprite";
import { arrange, type ActionResult, type PetState, type Stage } from "../../lib/pet/engine";
import { FURNITURE, roomSvg } from "../../lib/pet/room";
import { nameOf } from "../../lib/pet/catalog";
import type { PixelOutfit } from "../../lib/pet/pixel";

export function RoomScene({ placed, svg, stage, outfit, act = "idle", petSize, className }: { placed: string[]; svg: string; stage: Stage; outfit?: PixelOutfit; act?: Act; petSize: number; className?: string }) {
  const key = placed.join(",");
  const back = useMemo(() => roomSvg(placed, "back"), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const front = useMemo(() => roomSvg(placed, "front"), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`pet-room ${className ?? ""}`}>
      <div className="pet-room-layer" dangerouslySetInnerHTML={{ __html: back }} />
      {svg && (
        <div className="pet-room-pet">
          <PetSprite svg={svg} act={act} stage={stage} outfit={outfit} size={petSize} />
        </div>
      )}
      <div className="pet-room-layer front" dangerouslySetInnerHTML={{ __html: front }} />
    </div>
  );
}

/** The room card in the pet house: the room, and the furniture you own to put out or away. */
export function RoomCard({ state, svg, stage, run }: { state: PetState; svg: string; stage: Stage; run: (fn: (s: PetState) => ActionResult) => Promise<boolean> }) {
  const { t, lang } = useI18n();
  const owned = FURNITURE.filter((f) => (state.items[f.id] ?? 0) > 0);
  const placed = state.room ?? [];
  return (
    <section className="card">
      <h3>🏠 {t("pet.room")}</h3>
      <RoomScene placed={placed} svg={svg} stage={stage} outfit={state.outfit} petSize={140} className="big" />
      <div className="pet-room-items">
        {owned.map((f) => {
          const on = placed.includes(f.id);
          return (
            <button key={f.id} className={`chip ${on ? "on" : ""}`} title={on ? t("pet.roomPutAway") : t("pet.roomPutOut")} onClick={() => void run((s) => arrange(s, f.id, !on))}>
              {f.emoji} {nameOf(f.name, lang)}
            </button>
          );
        })}
        {!owned.length && <span className="muted small">{t("pet.roomEmpty")}</span>}
      </div>
    </section>
  );
}
