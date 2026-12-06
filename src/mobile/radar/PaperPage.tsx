// One paper of the radar: the AI's notes, the abstract, and what to do with it.
import { useEffect, useRef } from "react";
import { BookOpen, Check, Clock, ExternalLink, Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { TAGS } from "../../lib/radar/ai";
import type { RadarPaper } from "../../lib/radar/model";
import { useI18n, type TKey } from "../../i18n";
import { Btn, Card, Item, List, Note, Page, Sec, Tag, toast } from "../ui";
import { usePaperActions } from "./actions";
import { authorsShort, bestDir, scoreOf, srcLabel, useDirs } from "./data";

export function RadarPaperPage({ p }: { p: RadarPaper }) {
  const { t } = useI18n();
  const dirs = useDirs();
  const actions = usePaperActions(dirs);
  const m = actions.marks[p.key];
  const paperId = m?.paperId;

  // Opening it is looking at it.
  const seen = useRef(false);
  useEffect(() => {
    if (!actions.ready || seen.current) return;
    seen.current = true;
    actions.seen(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions.ready]);

  const open = (url: string) => void api.openUrl(url).catch((e) => toast(errorText(e)));
  const links: { label: string; value: string; url: string }[] = [];
  if (p.arxiv) links.push({ label: "arXiv", value: p.arxiv, url: `https://arxiv.org/abs/${p.arxiv}` });
  if (p.doi) links.push({ label: "DOI", value: p.doi, url: `https://doi.org/${p.doi}` });
  if (/^https?:\/\//.test(p.url) && !links.some((l) => l.url === p.url)) links.push({ label: t("k.radar.web"), value: p.url.replace(/^https?:\/\/(www\.)?/, ""), url: p.url });

  const dir = bestDir(p, dirs);
  const score = scoreOf(p);
  const tags = (p.tags ?? []).filter((x) => (TAGS as readonly string[]).includes(x));
  const srcs = (p.src ?? []).slice(0, 3).map(srcLabel);
  const meta = [p.venue, p.date].filter(Boolean).join(" · ");
  const added = m?.state === "added";

  const toggle = (on: boolean, icon: JSX.Element, label: string, onClick: () => void, disabled = false) => (
    <button className={`k-radar-toggle${on ? " on" : ""}`} aria-pressed={on} disabled={disabled} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <Page
      title={t("k.mod.radar")}
      footer={
        <>
          {paperId ? (
            <Btn kind="soft" icon={<BookOpen size={18} />} onClick={() => actions.openInLibrary(paperId)}>
              {t("k.radar.inLibrary")}
            </Btn>
          ) : (
            <Btn kind="fill" icon={<Plus size={18} />} busy={actions.adding === p.key} onClick={() => actions.add(p)}>
              {t("radar.add")}
            </Btn>
          )}
          {links.length > 0 && (
            <Btn kind="ghost" icon={<ExternalLink size={18} />} onClick={() => open(links[0].url)}>
              {t("k.radar.source")}
            </Btn>
          )}
        </>
      }
    >
      <div className="k-radar-head">
        <div className="k-radar-top">
          {score > 0 && <b className="k-radar-score k-num">{score.toFixed(1)}</b>}
          <span className="k-radar-where">{[dir?.name, ...srcs].filter(Boolean).join(" · ")}</span>
        </div>
        <h2 className="k-radar-h">{p.title}</h2>
        {p.authors.length > 0 && <div className="k-radar-by">{authorsShort(p, 12)}</div>}
        {meta && <div className="k-radar-meta">{meta}</div>}
        {tags.length > 0 && (
          <div className="k-radar-tags">
            {tags.map((x) => (
              <Tag key={x} tone="tint">
                {t(`radar.tag.${x}` as TKey)}
              </Tag>
            ))}
          </div>
        )}
      </div>

      {(p.sum || p.why) && (
        <Card tone="tint">
          <div className="k-radar-ai">{t("k.radar.ai")}</div>
          {p.sum && <div className="k-radar-aisum">{p.sum}</div>}
          {p.why && <div className="k-radar-aiwhy">{p.why}</div>}
        </Card>
      )}

      <div className="k-radar-toggles">
        {toggle(m?.vote === "up", <ThumbsUp size={18} />, t("k.radar.up"), () => actions.toggleUp(p))}
        {toggle(m?.vote === "down", <ThumbsDown size={18} />, t("k.radar.down"), () => actions.toggleDown(p))}
        {toggle(m?.state === "later", <Clock size={18} />, t("k.radar.later"), () => actions.toggleLater(p), added)}
        {toggle(m?.state === "read", <Check size={18} />, t("k.radar.read"), () => actions.toggleRead(p), added)}
      </div>
      <Note>{t("k.radar.voteHint")}</Note>

      <Sec title={t("k.radar.abstract")}>
        <Card>{p.abstract ? <div className="k-radar-abs">{p.abstract}</div> : <span className="k-mute">{t("radar.noAbstract")}</span>}</Card>
        {p.comment && <Note>{p.comment}</Note>}
      </Sec>

      {links.length > 0 && (
        <Sec title={t("k.radar.links")}>
          <List>
            {links.map((l) => (
              <Item key={l.url} title={l.label} value={l.value} trail={<ExternalLink size={16} className="k-item-chev" />} onClick={() => open(l.url)} />
            ))}
          </List>
        </Sec>
      )}
    </Page>
  );
}
