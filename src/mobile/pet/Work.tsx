// Sending the pet out: a job (it earns coins), a lesson (it learns), or the pet hotel while you travel.
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { board, canWork, goSchool, goWork, type ActionResult, type PetState } from "../../lib/pet/engine";
import { BOARD_PER_DAY, JOBS, LESSONS, nameOf } from "../../lib/pet/catalog";
import { useNav } from "../nav";
import { Btn, Card, Empty, Item, List, Loading, Note, Page, Sec, Segmented } from "../ui";
import { Coins, Pic, useRun, useThePet } from "./shared";

type Hours = "2" | "4" | "8";

export function WorkPage() {
  const { t, lang } = useI18n();
  const nav = useNav();
  const pet = useThePet();
  const { run } = useRun(pet);
  const [hours, setHours] = useState<Hours>("4");
  const [days, setDays] = useState(3);
  const s = pet.state;
  if (!pet.loaded)
    return (
      <Page title={t("pet.tab.work")}>
        <Loading />
      </Page>
    );
  if (!s)
    return (
      <Page title={t("pet.tab.work")}>
        <Empty title={t("social.err.noPet")} />
      </Page>
    );
  // Once it has left there is nothing more to do here: back to the pet.
  const send = async (fn: (st: PetState) => ActionResult, ok: string) => {
    if (await run(fn, ok)) nav.pop();
  };
  const attrs = `${t("pet.attr.int")} ${Math.floor(s.attrs.int)} · ${t("pet.attr.str")} ${Math.floor(s.attrs.str)} · ${t("pet.attr.charm")} ${Math.floor(s.attrs.charm)}`;
  const busy = !!s.away || !!s.dead || !s.hatched;
  return (
    <Page title={t("pet.tab.work")} right={<Coins n={s.coins} />}>
      {s.away && (
        <div className="k-banner">
          <span>{t("pet.err.away")}</span>
        </div>
      )}
      <Sec title={t("pet.jobs")} action={<span>{attrs}</span>}>
        <div className="k-pet-seg">
          <Segmented<Hours> value={hours} options={(["2", "4", "8"] as Hours[]).map((h) => ({ id: h, label: t("pet.hours", { n: h }) }))} onChange={setHours} />
        </div>
        <List>
          {JOBS.map((j) => {
            const err = canWork(s, j.id);
            const needs = Object.entries(j.needs ?? {})
              .map(([k, v]) => `${t(`pet.attr.${k}` as TKey)} ≥ ${v}`)
              .join(" · ");
            return (
              <Item
                key={j.id}
                lead={<Pic emoji={j.emoji} />}
                title={nameOf(j.name, lang)}
                sub={[t("k.pet.perHour", { n: j.rate }), needs].filter(Boolean).join(" · ")}
                trail={
                  <Btn small kind="soft" disabled={!!err} onClick={() => void send((st) => goWork(st, j.id, Number(hours)), t("pet.wentWork"))}>
                    {t("k.pet.go")}
                  </Btn>
                }
              />
            );
          })}
        </List>
        <Note>{t("k.pet.jobsHint")}</Note>
      </Sec>

      <Sec title={t("pet.lessons")}>
        <List>
          {LESSONS.map((l) => (
            <Item
              key={l.id}
              lead={<Pic emoji={l.emoji} />}
              title={nameOf(l.name, lang)}
              sub={`${t("pet.hours", { n: l.hours })} · ${Object.entries(l.gain)
                .map(([k, v]) => `${t(`pet.attr.${k}` as TKey)} +${v}`)
                .join(" · ")}`}
              trail={
                <Btn small kind="soft" disabled={busy || s.coins < l.price} onClick={() => void send((st) => goSchool(st, l.id), t("pet.wentSchool"))}>
                  <Coins n={l.price} />
                </Btn>
              }
            />
          ))}
        </List>
      </Sec>

      <Sec title={t("pet.board")}>
        <Card>
          <div className="k-rowflex">
            <button className="k-pet-step" aria-label="-1" onClick={() => setDays((d) => Math.max(1, d - 1))}>
              <Minus size={18} />
            </button>
            <span className="k-pet-days">
              {days} {t("pet.days")}
            </span>
            <button className="k-pet-step" aria-label="+1" onClick={() => setDays((d) => Math.min(30, d + 1))}>
              <Plus size={18} />
            </button>
            <span className="k-grow" />
            <Btn kind="soft" disabled={!!s.away || !!s.dead || s.coins < days * BOARD_PER_DAY} onClick={() => void send((st) => board(st, days), t("pet.boarded"))}>
              <Coins n={days * BOARD_PER_DAY} />
            </Btn>
          </div>
        </Card>
        <Note>{t("pet.boardHint", { n: BOARD_PER_DAY })}</Note>
      </Sec>
    </Page>
  );
}
