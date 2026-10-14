// Export daily / weekly reports as PDF: pick what to include and a layout, preview it, then print
// (the system dialog's "Save as PDF"). The document is rendered with the same editor as the app, so
// tables, images (at their set size), formulas and checkboxes look the same as on screen.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FileDown, Loader2, Printer, X } from "lucide-react";
import { api, errorText, isMac } from "../lib/api";
import { fromYmd, weekDays, weekKey, weekStartFromKey, ymd } from "../lib/dates";
import { dataPath } from "../lib/attachments";
import { usePrefs } from "../lib/prefs";
import { useI18n } from "../i18n";
import { MarkdownEditor } from "./MarkdownEditor";

type Range = "day" | "week" | "weekDays" | "days" | "custom";
type Layout = "simple" | "formal";
type Paper = "A4" | "Letter";

interface Section {
  key: string;
  title: string;
  md: string;
  assetBase?: string;
  /** Starts the appendix (page break before it). */
  appendix?: boolean;
}

/** Drop the document's own "# title" line (the export prints its own heading). */
function stripTitle(md: string): string {
  const lines = md.replace(/^﻿/, "").split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  if (lines[0]?.startsWith("# ")) lines.shift();
  return lines.join("\n").trim();
}

const SAFE = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").trim();

export function ReportExport({ kind, date, dataDir, onClose }: { kind: "daily" | "weekly"; date: string; dataDir: string; onClose: () => void }) {
  const { t, fmt } = useI18n();
  const { prefs, setPrefs } = usePrefs();
  const anchor = fromYmd(date);
  const week = weekKey(anchor);
  const days = weekDays(kind === "weekly" ? weekStartFromKey(week) : anchor);
  const [range, setRange] = useState<Range>(kind === "daily" ? "day" : "weekDays");
  const [from, setFrom] = useState(ymd(days[0]));
  const [to, setTo] = useState(ymd(days[6]));
  const [layout, setLayout] = useState<Layout>(() => (localStorage.getItem("kero.export.layout") === "simple" ? "simple" : "formal"));
  const [paper, setPaper] = useState<Paper>(() => (localStorage.getItem("kero.export.paper") === "Letter" ? "Letter" : "A4"));
  const [name, setName] = useState(prefs.reportName);
  const [aff, setAff] = useState(prefs.reportAffiliation);
  const [sections, setSections] = useState<Section[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  const dayBase = (d: string) => (dataDir ? dataPath(dataDir, `journal/${d.slice(0, 4)}/${d.slice(5, 7)}`) : undefined);
  const dayTitle = (d: string) => fmt.longDate(fromYmd(d));
  const weekRange = `${fmt.monthDay(days[0])} – ${fmt.monthDay(days[6])}`;

  // Load what the chosen range includes.
  useEffect(() => {
    let alive = true;
    setSections(null);
    setError(null);
    const load = async (): Promise<Section[]> => {
      const daily = async (start: string, end: string, appendix = false) =>
        (await api.journalRange(start, end))
          .filter((d) => d.content.trim())
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((d, i) => ({ key: d.date, title: dayTitle(d.date), md: stripTitle(d.content), assetBase: dayBase(d.date), appendix: appendix && i === 0 }));
      const weekly = async (): Promise<Section[]> => {
        const md = (await api.weeklyRead(week)) ?? "";
        return [{ key: week, title: `${t("weekly.title", { week })} (${weekRange})`, md: stripTitle(md), assetBase: dataDir ? dataPath(dataDir, `weekly/${week.slice(0, 4)}`) : undefined }];
      };
      switch (range) {
        case "day": {
          const md = (await api.journalRead(date)) ?? "";
          return [{ key: date, title: dayTitle(date), md: stripTitle(md), assetBase: dayBase(date) }];
        }
        case "week":
          return weekly();
        case "weekDays":
          return [...(await weekly()), ...(await daily(ymd(days[0]), ymd(days[6]), true))];
        case "days":
          return daily(ymd(days[0]), ymd(days[6]));
        default:
          return from && to && from <= to ? daily(from, to) : [];
      }
    };
    load()
      .then((s) => alive && setSections(s))
      .catch((e) => alive && (setError(errorText(e)), setSections([])));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, from, to, date, week]);

  const docTitle =
    range === "day"
      ? t("export.dailyTitle")
      : range === "week" || range === "weekDays"
        ? t("export.weeklyTitle")
        : t("export.dailyCollection");
  const period =
    range === "day"
      ? dayTitle(date)
      : range === "custom"
        ? `${from && fmt.date(fromYmd(from))} – ${to && fmt.date(fromYmd(to))}`
        : `${week} · ${fmt.date(days[0])} – ${fmt.date(days[6])}`;
  const fileName = SAFE(
    [range === "day" ? `${t("export.dailyTitle")}_${date}` : range === "custom" ? `${t("export.dailyCollection")}_${from}_${to}` : `${docTitle}_${week}`, name.trim()]
      .filter(Boolean)
      .join("_"),
  );

  // While the dialog is open: page size / margins for printing, and the file name the
  // "Save as PDF" dialog suggests (it uses the document title).
  useEffect(() => {
    const style = document.createElement("style");
    style.id = "kero-page-style";
    // Running header and page numbers (page margin boxes: shown by WebView2 on Windows).
    const box = `font-size: 8.5pt; color: #888; font-family: "Segoe UI", "Microsoft YaHei UI", "Yu Gothic UI", "Malgun Gothic", -apple-system, sans-serif;`;
    const str = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    const boxes =
      layout === "formal"
        ? `@top-left { content: ${str([name.trim(), aff.trim()].filter(Boolean).join(" · "))}; ${box} }
           @top-right { content: ${str(`${docTitle} · ${period}`)}; ${box} }
           @bottom-center { content: counter(page) " / " counter(pages); ${box} }`
        : "";
    style.textContent = `@page { size: ${paper === "A4" ? "A4" : "letter"}; margin: 16mm 16mm 18mm; ${boxes} }`;
    document.head.appendChild(style);
    const old = document.title;
    document.title = fileName;
    return () => {
      style.remove();
      document.title = old;
    };
  }, [paper, layout, fileName, name, aff, docTitle, period]);

  const print = async () => {
    setPrinting(true);
    setPrefs({ reportName: name.trim(), reportAffiliation: aff.trim() });
    try {
      localStorage.setItem("kero.export.layout", layout);
      localStorage.setItem("kero.export.paper", paper);
    } catch {
      /* storage unavailable */
    }
    // Let images in the print copy finish loading first.
    await new Promise((r) => setTimeout(r, 300));
    try {
      await api.printPage();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPrinting(false);
    }
  };

  const ranges: { id: Range; label: string }[] =
    kind === "daily"
      ? [
          { id: "day", label: t("export.range.day") },
          { id: "days", label: t("export.range.days", { week }) },
          { id: "custom", label: t("export.range.custom") },
        ]
      : [
          { id: "weekDays", label: t("export.range.weekDays") },
          { id: "week", label: t("export.range.week") },
          { id: "days", label: t("export.range.days", { week }) },
          { id: "custom", label: t("export.range.custom") },
        ];

  const doc = useMemo(
    () =>
      sections ? (
        <PrintDoc sections={sections} layout={layout} title={docTitle} period={period} name={name.trim()} affiliation={aff.trim()} emptyText={t("export.empty")} appendixTitle={t("export.appendix")} running={!isMac} />
      ) : null,
    [sections, layout, docTitle, period, name, aff, t],
  );

  return (
    <div className="overlay" onMouseDown={() => !printing && onClose()}>
      <div className="modal export-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <FileDown size={17} className="accent" />
          <h2>{t("export.title")}</h2>
          <span className="spacer" />
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="export-body">
          <div className="export-options">
            <div className="field">
              <span>{t("export.range")}</span>
              <div className="export-radios">
                {ranges.map((r) => (
                  <label key={r.id} className="check small">
                    <input type="radio" name="range" checked={range === r.id} onChange={() => setRange(r.id)} /> {r.label}
                  </label>
                ))}
              </div>
              {range === "custom" && (
                <div className="export-dates">
                  <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                  <span>–</span>
                  <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </div>
              )}
            </div>
            <div className="field">
              <span>{t("export.layout")}</span>
              <div className="segmented small-seg">
                <button className={layout === "formal" ? "on" : ""} onClick={() => setLayout("formal")}>
                  {t("export.formal")}
                </button>
                <button className={layout === "simple" ? "on" : ""} onClick={() => setLayout("simple")}>
                  {t("export.simple")}
                </button>
              </div>
            </div>
            <div className="field">
              <span>{t("export.paper")}</span>
              <div className="segmented small-seg">
                {(["A4", "Letter"] as Paper[]).map((p) => (
                  <button key={p} className={paper === p ? "on" : ""} onClick={() => setPaper(p)}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span>{t("export.name")}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("export.namePh")} />
            </label>
            <label className="field">
              <span>{t("export.affiliation")}</span>
              <input value={aff} onChange={(e) => setAff(e.target.value)} placeholder={t("export.affiliationPh")} />
            </label>
            <p className="muted small">{isMac ? t("export.howMac") : t("export.howWin")}</p>
            <p className="muted small">
              {t("export.fileName")} <code>{fileName}.pdf</code>
            </p>
            {error && <div className="banner error pre">{error}</div>}
          </div>
          <div className="export-preview">
            {sections === null ? (
              <div className="muted pad">
                <Loader2 size={15} className="spin" />
              </div>
            ) : (
              <div className={`export-page ${paper}`}>{doc}</div>
            )}
          </div>
        </div>
        <div className="modal-actions">
          <span className="muted small">{sections ? t("export.count", { n: sections.filter((s) => s.md).length }) : ""}</span>
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose} disabled={printing}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={() => void print()} disabled={!sections || printing}>
            {printing ? <Loader2 size={14} className="spin" /> : <Printer size={14} />} {t("export.print")}
          </button>
        </div>
      </div>
      {/* The copy that is printed (hidden on screen). */}
      {doc && createPortal(<div id="kero-print">{doc}</div>, document.body)}
    </div>
  );
}

function PrintDoc({
  sections,
  layout,
  title,
  period,
  name,
  affiliation,
  emptyText,
  appendixTitle,
  running,
}: {
  sections: Section[];
  layout: Layout;
  title: string;
  period: string;
  name: string;
  affiliation: string;
  emptyText: string;
  appendixTitle: string;
  /** Preview the running header (printed by the page margin boxes, Windows only). */
  running: boolean;
}) {
  const single = sections.length === 1;
  return (
    <div className={`print-doc ${layout}`}>
      {running && layout === "formal" && (
        <div className="print-running">
          <span>{[name, affiliation].filter(Boolean).join(" · ")}</span>
          <span>
            {title} · {period}
          </span>
        </div>
      )}
      <header className="print-head">
        <h1>{single && sections[0].title && layout === "simple" ? sections[0].title : title}</h1>
        {layout === "formal" ? (
          <div className="print-meta">
            {(name || affiliation) && <div className="print-who">{[name, affiliation].filter(Boolean).join("　")}</div>}
            <div className="print-period">{period}</div>
          </div>
        ) : (
          !single && <div className="print-period">{period}</div>
        )}
      </header>
      {sections.length === 0 && <p className="print-empty">{emptyText}</p>}
      {sections.map((s) => (
        <section key={s.key} className={`print-section ${s.appendix ? "appendix" : ""}`}>
          {s.appendix && <h2 className="print-appendix">{appendixTitle}</h2>}
          {!(single && layout === "simple") && <h2 className="print-section-title">{s.title}</h2>}
          {s.md ? (
            <MarkdownEditor docKey={`print:${s.key}:${s.md.length}`} value={s.md} readOnly toolbar={false} className="print-md" assetBase={s.assetBase} />
          ) : (
            <p className="print-empty">{emptyText}</p>
          )}
        </section>
      ))}
    </div>
  );
}

