// Me → Home-screen widgets: which widgets Kero has (each with a small picture of what it
// would show right now), and how to put one on the home screen. Nothing to set.
import "./widgets.css";
import { useMemo, type ReactNode } from "react";
import { useI18n } from "../../i18n";
import { PetSprite } from "../../components/pet/PetSprite";
import { levelOf } from "../../lib/pet/engine";
import { eggSvg } from "../../lib/pet/pixel";
import { useM } from "../context";
import { moodWord, sayOf, Sprite, usePetOff, useThePet } from "../pet/shared";
import { useLoad } from "../store";
import { Card, Note, Page, Sec } from "../ui";
import { buildWidget } from "../widget";
import { boardPart } from "./board";

export function WidgetsPage() {
  const { t } = useI18n();
  return (
    <Page title={t("k.wg.title")}>
      <p className="k-wg-intro">{t("k.wg.intro")}</p>
      <Kind name={t("k.wg.pet.name")} sizes={t("k.wg.pet.sizes")} desc={t("k.wg.pet.desc")}>
        <PetTile />
      </Kind>
      <Kind name={t("k.wg.today.name")} sizes={t("k.wg.today.sizes")} desc={t("k.wg.today.desc")}>
        <TodayTile />
      </Kind>
      <Kind name={t("k.wg.board.title")} sizes={t("k.wg.board.sizes")} desc={t("k.wg.board.desc")}>
        <BoardTile />
      </Kind>

      <Sec title={t("k.wg.how")}>
        <Card>
          <ol className="k-wg-steps">
            {[t("k.wg.step1"), t("k.wg.step2"), t("k.wg.step3")].map((text, i) => (
              <li key={i}>
                <span className="k-wg-step-n">{i + 1}</span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Note>{t("k.wg.note.tap")}</Note>
        <Note>{t("k.wg.note.bag")}</Note>
        <Note>{t("k.wg.note.lock")}</Note>
      </Sec>
    </Page>
  );
}

/** One widget: its small picture, then its name, sizes and what it is for. */
function Kind({ name, sizes, desc, children }: { name: string; sizes: string; desc: string; children: ReactNode }) {
  return (
    <Card className="k-wg-kind">
      {children}
      <div className="k-wg-about">
        <div className="k-wg-kind-name">{name}</div>
        <div className="k-wg-sizes">{sizes}</div>
        <div className="k-wg-desc">{desc}</div>
      </div>
    </Card>
  );
}

/** The pet as the small widget shows it (an egg when there is none yet, or it is off here). */
function PetTile() {
  const { t } = useI18n();
  const off = usePetOff();
  const pet = useThePet(undefined, 60_000);
  const egg = useMemo(() => eggSvg("dots", 0), []);
  const s = pet.state;
  const p = pet.profile;
  if (!pet.loaded) return <div className="k-wg-tile" />;
  if (off || !s || !p)
    return (
      <div className="k-wg-tile k-wg-pet">
        <PetSprite svg={egg} stage="egg" size={54} />
        <div className="k-wg-line">{off ? t("k.wg.pet.off") : t("k.wg.pet.none")}</div>
      </div>
    );
  return (
    <div className="k-wg-tile k-wg-pet">
      <Sprite pet={pet} size={54} />
      <div className="k-wg-row">
        <span className="k-wg-name">{p.name || t("pet.noName")}</span>
        {s.hatched && <span className="k-wg-dim">Lv {levelOf(s.exp)}</span>}
      </div>
      <div className="k-wg-line">{sayOf(t, s, p) || moodWord(t, s)}</div>
    </div>
  );
}

/** What is left today and what is due, as the schedule widget lists them. */
function TodayTile() {
  const { t, fmt } = useI18n();
  const m = useM();
  const snap = useMemo(() => buildWidget(m.data, t, fmt), [m.data, t, fmt]);
  const rows = [...snap.items, ...snap.due].slice(0, 2);
  return (
    <div className="k-wg-tile">
      <div className="k-wg-head">{snap.heading}</div>
      {rows.length === 0 && <div className="k-wg-line">{snap.allDoneText}</div>}
      {rows.map((r, i) => (
        <div key={i} className="k-wg-item">
          <i style={{ background: r.color }} />
          <span>
            <b>{r.title}</b>
            <small>{r.time}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

/** The first projects with their bars, and what was done this week. */
function BoardTile() {
  const { t } = useI18n();
  const m = useM();
  const { data } = useLoad("wg.board", () => boardPart(m.data, t));
  if (!data) return <div className="k-wg-tile" />;
  const week = data.stats[0];
  return (
    <div className="k-wg-tile">
      <div className="k-wg-head">{data.title}</div>
      {data.projects.length === 0 && <div className="k-wg-line">{data.empty}</div>}
      {data.projects.slice(0, 2).map((p, i) => (
        <div key={i} className="k-wg-project">
          <div className="k-wg-row">
            <span className="k-wg-name">{p.name}</span>
            <span className="k-wg-dim">
              {p.done}/{p.total}
            </span>
          </div>
          <div className="k-wg-track">
            <i style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%`, background: p.color }} />
          </div>
        </div>
      ))}
      {week && (
        <div className="k-wg-row k-wg-stat">
          <span className="k-wg-dim">{week.label}</span>
          <span className="k-wg-name">{week.value}</span>
        </div>
      )}
    </div>
  );
}
