// Two versions of a project paper side by side — only the changes: paragraphs (layout doesn't
// count), figures and tables (pictures compared, changed areas boxed), and the sources.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FileCode, Image as ImageIcon, Loader2, Type } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { compareSources, comparePdfs, type CompareResult, type FigChange, type SourceChange } from "../../lib/compare";
import type { Piece } from "../../lib/diff";
import { mainPdf, sourceFile, versionByN, versionDir, type Manuscript, type MsVersion } from "../../lib/manuscripts";

function Pieces({ pieces }: { pieces: Piece[] }) {
  return (
    <span className="cmp-pieces">
      {pieces.map((p, i) => (p.t === "eq" ? <span key={i}>{p.s}</span> : p.t === "del" ? <del key={i}>{p.s}</del> : <ins key={i}>{p.s}</ins>))}
    </span>
  );
}

function Figure({ img, boxes, tone }: { img: string; boxes: FigChange["boxes"]; tone: "old" | "new" }) {
  const { t } = useI18n();
  if (!img) return <div className="cmp-fig-empty muted small">{t("ms.cmp.noPicture")}</div>;
  return (
    <div className={`cmp-fig ${tone}`}>
      <img src={img} alt="" />
      {boxes.map((b, i) => (
        <i key={i} className="cmp-box" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />
      ))}
    </div>
  );
}

const vName = (v: MsVersion | undefined) => (v ? `v${v.n}${v.label ? ` · ${v.label}` : ""}` : "");

export function ManuscriptCompare({
  pid,
  ms,
  a,
  b,
  onBack,
  onChange,
  onOpen,
}: {
  pid: string;
  ms: Manuscript;
  a: number;
  b: number;
  onBack: () => void;
  onChange: (a: number, b: number) => void;
  /** Open a version at a page. */
  onOpen: (v: number, page?: number) => void;
}) {
  const { t } = useI18n();
  const va = versionByN(ms, a);
  const vb = versionByN(ms, b);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [sources, setSources] = useState<SourceChange[] | null>(null);
  const [progress, setProgress] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"text" | "figures" | "source">("text");
  const msRef = useRef(ms);
  msRef.current = ms;
  const keyA = `${a}:${mainPdf(va)?.sha256 ?? ""}:${sourceFile(va)?.name ?? ""}`;
  const keyB = `${b}:${mainPdf(vb)?.sha256 ?? ""}:${sourceFile(vb)?.name ?? ""}`;

  useEffect(() => {
    let alive = true;
    const va = versionByN(msRef.current, a);
    const vb = versionByN(msRef.current, b);
    setResult(null);
    setSources(null);
    setError(null);
    const pa = mainPdf(va);
    const pb = mainPdf(vb);
    if (!va || !vb || !pa || !pb) {
      setError(t("ms.cmp.needPdf"));
      return;
    }
    (async () => {
      try {
        setProgress(t("ms.cmp.loading"));
        const [da, db] = await Promise.all([api.assetBytes(versionDir(pid, ms.id, va.n), pa.name), api.assetBytes(versionDir(pid, ms.id, vb.n), pb.name)]);
        const r = await comparePdfs(da, db, (step, done, total) => {
          if (!alive) return;
          setProgress(step === "figures" ? t("ms.cmp.stepFigures", { done, total }) : t("ms.cmp.stepText", { v: step === "textA" ? `v${va.n}` : `v${vb.n}`, done, total }));
        });
        if (!alive) return;
        setResult(r);
        setProgress("");
      } catch (e) {
        if (alive) setError(errorText(e));
      }
    })();
    // Sources, when both versions have them.
    const sa = sourceFile(va);
    const sb = sourceFile(vb);
    if (sa && sb) {
      void (async () => {
        try {
          const listOf = (v: MsVersion, name: string) => (/\.(zip|docx)$/i.test(name) ? api.manuscriptZipList(pid, ms.id, v.n, name) : Promise.resolve([]));
          const [ta, tb, ea, eb] = await Promise.all([
            api.manuscriptSourceTexts(pid, ms.id, va.n, sa.name),
            api.manuscriptSourceTexts(pid, ms.id, vb.n, sb.name),
            listOf(va, sa.name),
            listOf(vb, sb.name),
          ]);
          if (alive) setSources(compareSources(ta, tb, ea, eb));
        } catch {
          if (alive) setSources([]);
        }
      })();
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, ms.id, keyA, keyB, t]);

  const counts = useMemo(() => {
    const c = { mod: 0, add: 0, del: 0 };
    for (const x of result?.text ?? []) c[x.kind]++;
    return c;
  }, [result]);
  const withPdf = ms.versions.filter((v) => mainPdf(v));

  return (
    <div className="ms-compare">
      <header className="reader-head" data-tauri-drag-region>
        <button className="btn subtle" onClick={onBack}>
          <ArrowLeft size={16} /> {t("ms.back")}
        </button>
        <h1 title={ms.title}>{ms.title || t("ms.untitled")}</h1>
        <div className="cmp-pick">
          <select value={a} onChange={(e) => onChange(Number(e.target.value), b)}>
            {withPdf.map((v) => (
              <option key={v.n} value={v.n}>
                {vName(v)}
              </option>
            ))}
          </select>
          <ArrowRight size={14} className="muted" />
          <select value={b} onChange={(e) => onChange(a, Number(e.target.value))}>
            {withPdf.map((v) => (
              <option key={v.n} value={v.n}>
                {vName(v)}
              </option>
            ))}
          </select>
        </div>
        <span className="spacer" />
      </header>
      {error && <div className="banner error pre cmp-banner">{error}</div>}
      {!result && !error && (
        <div className="cmp-loading muted">
          <Loader2 size={16} className="spin" /> {progress || t("common.loading")}
        </div>
      )}
      {result && (
        <>
          <div className="cmp-summary">
            <span>{t("ms.cmp.sumText", { n: result.text.length, mod: counts.mod, add: counts.add, del: counts.del })}</span>
            <span>{t("ms.cmp.sumFigures", { n: result.figures.length, same: result.figuresSame })}</span>
            <span>{t("ms.cmp.sumPages", { a: result.pagesA, b: result.pagesB })}</span>
            <span>{t("ms.cmp.sumWords", { a: result.wordsA.toLocaleString(), b: result.wordsB.toLocaleString(), d: `${result.wordsB - result.wordsA >= 0 ? "+" : ""}${(result.wordsB - result.wordsA).toLocaleString()}` })}</span>
            <span className="muted small">{t("ms.cmp.layoutNote")}</span>
          </div>
          <nav className="proj-tabs cmp-tabs">
            <button className={tab === "text" ? "on" : ""} onClick={() => setTab("text")}>
              <Type size={14} /> {t("ms.cmp.tabText")} <em>{result.text.length}</em>
            </button>
            <button className={tab === "figures" ? "on" : ""} onClick={() => setTab("figures")}>
              <ImageIcon size={14} /> {t("ms.cmp.tabFigures")} <em>{result.figures.length}</em>
            </button>
            {(sourceFile(va) && sourceFile(vb)) && (
              <button className={tab === "source" ? "on" : ""} onClick={() => setTab("source")}>
                <FileCode size={14} /> {t("ms.cmp.tabSource")} {sources && <em>{sources.length}</em>}
              </button>
            )}
          </nav>
          <div className="cmp-body">
            {tab === "text" && (
              <div className="cmp-list">
                {result.text.length === 0 && <div className="hint-card static">{t("ms.cmp.noText")}</div>}
                {result.text.map((c, i) => (
                  <div key={i} className={`cmp-change ${c.kind}`}>
                    <div className="cmp-change-head">
                      <span className={`cmp-kind ${c.kind}`}>{t(`ms.cmp.kind.${c.kind}` as TKey)}</span>
                      {c.pageA && (
                        <button className="link small" onClick={() => onOpen(a, c.pageA)}>
                          v{a} p.{c.pageA}
                        </button>
                      )}
                      {c.pageA && c.pageB && <ArrowRight size={11} className="muted" />}
                      {c.pageB && (
                        <button className="link small" onClick={() => onOpen(b, c.pageB)}>
                          v{b} p.{c.pageB}
                        </button>
                      )}
                    </div>
                    <div className="cmp-text">
                      <Pieces pieces={c.pieces} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {tab === "figures" && (
              <div className="cmp-list">
                {result.figures.length === 0 && <div className="hint-card static">{t("ms.cmp.noFigures", { n: result.figuresSame })}</div>}
                {result.figures.map((f, i) => {
                  const cap = (f.b ?? f.a)!.caption;
                  return (
                    <div key={i} className={`cmp-change fig ${f.status}`}>
                      <div className="cmp-change-head">
                        <span className={`cmp-kind ${f.status === "changed" ? "mod" : f.status === "added" ? "add" : "del"}`}>
                          {f.captionOnly ? t("ms.cmp.captionOnly") : t(`ms.cmp.fig.${f.status}` as TKey)}
                        </span>
                        <strong>
                          {f.a && `${t(f.kind === "table" ? "ms.cmp.table" : "ms.cmp.figure")} ${f.a.caption.num}`}
                          {f.a && f.b && f.a.caption.num !== f.b.caption.num && " → "}
                          {f.b && (!f.a || f.a.caption.num !== f.b.caption.num) && `${f.a ? "" : t(f.kind === "table" ? "ms.cmp.table" : "ms.cmp.figure") + " "}${f.b.caption.num}`}
                        </strong>
                        {f.a && (
                          <button className="link small" onClick={() => onOpen(a, f.a!.caption.page)}>
                            v{a} p.{f.a.caption.page}
                          </button>
                        )}
                        {f.b && (
                          <button className="link small" onClick={() => onOpen(b, f.b!.caption.page)}>
                            v{b} p.{f.b.caption.page}
                          </button>
                        )}
                      </div>
                      {!f.captionOnly && (
                        <div className="cmp-figs">
                          {f.a && <Figure img={f.a.img} boxes={f.status === "changed" ? f.boxes : []} tone="old" />}
                          {f.b && <Figure img={f.b.img} boxes={f.status === "changed" ? f.boxes : []} tone="new" />}
                        </div>
                      )}
                      {f.textPieces && (
                        <div className="cmp-caption small cmp-inner">
                          <span className="muted">{t("ms.cmp.innerText")}</span> <Pieces pieces={f.textPieces} />
                        </div>
                      )}
                      <div className="cmp-caption small">{f.captionPieces ? <Pieces pieces={f.captionPieces} /> : cap.body}</div>
                    </div>
                  );
                })}
                {result.figures.length > 0 && result.figuresSame > 0 && <p className="muted small pad">{t("ms.cmp.sameFigures", { n: result.figuresSame })}</p>}
              </div>
            )}
            {tab === "source" && (
              <div className="cmp-list">
                {!sources && (
                  <div className="cmp-loading muted">
                    <Loader2 size={14} className="spin" /> {t("common.loading")}
                  </div>
                )}
                {sources && sources.length === 0 && <div className="hint-card static">{t("ms.cmp.noSource")}</div>}
                {sources?.map((s) => (
                  <div key={s.path} className={`cmp-change src ${s.status}`}>
                    <div className="cmp-change-head">
                      <span className={`cmp-kind ${s.status === "modified" ? "mod" : s.status === "added" ? "add" : "del"}`}>{t(`ms.cmp.src.${s.status}` as TKey)}</span>
                      <code>{s.path}</code>
                      {s.binary && <span className="muted small">{t("ms.cmp.binary")}</span>}
                    </div>
                    {s.hunks && s.hunks.length > 0 && (
                      <pre className="cmp-hunks">
                        {s.hunks.slice(0, 60).map((h, hi) => (
                          <div key={hi} className="cmp-hunk">
                            {h.slice(0, 200).map((l, li) => (
                              <div key={li} className={`cmp-line ${l.t}`}>
                                <span className="cmp-ln">{l.t === "ins" ? "" : l.a}</span>
                                <span className="cmp-ln">{l.t === "del" ? "" : l.b}</span>
                                <span className="cmp-sign">{l.t === "ins" ? "+" : l.t === "del" ? "−" : " "}</span>
                                {l.s || " "}
                              </div>
                            ))}
                          </div>
                        ))}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
