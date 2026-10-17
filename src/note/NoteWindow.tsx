// A note in its own window: meeting notes next to the main window, which stays free for looking at
// experiment data, figures and papers. Links clicked here open in the main window; the toolbar can
// keep the window on top, insert a link to what the main window shows, time the meeting, or hand
// the note back to the main window.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, CornerDownLeft, Link2, Pin, PinOff } from "lucide-react";
import { api, errorText, isTauri } from "../lib/api";
import { PrefsProvider } from "../lib/prefs";
import { I18nProvider, useI18n } from "../i18n";
import { pageLink, type KeroLink } from "../lib/notebook";
import { cardsDir, toCard } from "../lib/records";
import { useMeetingKinds } from "../lib/meetings";
import type { AppInfo, Card, NotePage, PaperMeta, Project } from "../lib/types";
import { usePages } from "../views/projects/usePages";
import { PageEditor } from "../views/projects/ProjectNotebook";
import { MeetingKindsModal } from "../views/projects/MeetingForm";
import { noteWindowTarget, onNoteMsg, pinNoteWindow, saveNoteGeometry, sendNoteMsg } from "../lib/noteWindows";
import { ToastHost } from "../components/Toast";

const target = noteWindowTarget();

export function NoteWindow() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getAppInfo().then(setInfo).catch((e) => setError(errorText(e)));
  }, []);
  if (error) return <div className="boot-error">Kero: {error}</div>;
  if (!info || !target) return <div className="boot" />;
  return (
    <PrefsProvider info={info} onInfo={setInfo}>
      {(prefs) => (
        <I18nProvider lang={prefs.lang}>
          <NoteBody info={info} pid={target.project} pageId={target.page} />
          <ToastHost />
        </I18nProvider>
      )}
    </PrefsProvider>
  );
}

function NoteBody({ info, pid, pageId }: { info: AppInfo; pid: string; pageId: string }) {
  const { t } = useI18n();
  const nb = usePages(pid, t("nb.firstPage"));
  const [project, setProject] = useState<Project | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [pinned, setPinned] = useState(false);
  const [mainAt, setMainAt] = useState<{ href: string; title: string } | null>(null);
  const [kinds, saveKinds] = useMeetingKinds();
  const [kindsOpen, setKindsOpen] = useState(false);
  const [opened] = useState(() => Date.now());
  const [now, setNow] = useState(Date.now());
  const page = nb.pages.find((p) => p.id === pageId) ?? null;

  useEffect(() => {
    api
      .projectsList()
      .then((ps) => setProject(ps.find((p) => p.id === pid) ?? null))
      .catch(() => {});
    api
      .recordsList(cardsDir(pid))
      .then((rs) => setCards(rs.map(toCard)))
      .catch(() => {});
    api.libraryList().then(setPapers).catch(() => {});
  }, [pid]);

  // Tell the main window this note is open here (it shows it read-only meanwhile).
  useEffect(() => {
    const hello = () => sendNoteMsg({ type: "note-open", page: pageId, project: pid });
    hello();
    const off = onNoteMsg((m) => {
      if (m.type === "note-ping") hello();
      else if (m.type === "main-location") setMainAt({ href: m.href, title: m.title });
      else if (m.type === "note-recall" && m.page === pageId) void closeWindow();
    });
    sendNoteMsg({ type: "main-location-ask" });
    const bye = () => sendNoteMsg({ type: "note-close", page: pageId });
    window.addEventListener("beforeunload", bye);
    let unClose: (() => void) | undefined;
    if (isTauri)
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
        getCurrentWindow()
          .onCloseRequested(() => bye())
          .then((u) => (unClose = u)),
      );
    return () => {
      off();
      window.removeEventListener("beforeunload", bye);
      unClose?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, pid]);

  // Window title and remembered size / place (per kind of note).
  useEffect(() => {
    document.title = page?.title || "Kero";
    if (isTauri && page) void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().setTitle(page.title || "Kero").catch(() => {}));
  }, [page?.title, page]);
  useEffect(() => {
    if (!page) return;
    let timer: number | undefined;
    const save = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => saveNoteGeometry(page.type, { x: window.screenX, y: window.screenY, width: window.innerWidth, height: window.innerHeight }), 500);
    };
    window.addEventListener("resize", save);
    const poll = window.setInterval(save, 15_000);
    return () => {
      window.removeEventListener("resize", save);
      window.clearInterval(poll);
      window.clearTimeout(timer);
    };
  }, [page]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const closeWindow = useCallback(async () => {
    sendNoteMsg({ type: "note-close", page: pageId });
    if (isTauri) {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } else window.close();
  }, [pageId]);

  const openInMain = (link: KeroLink | string) => {
    const href = typeof link === "string" ? link : linkHref(link);
    sendNoteMsg({ type: "open-link", href });
  };

  const insertMain = () => {
    if (!mainAt || !page) return;
    window.dispatchEvent(new CustomEvent("kero-page-insert-link", { detail: { page: page.id, href: mainAt.href, label: mainAt.title } }));
  };

  // Meeting timer: from the meeting's start time today, else from when the window opened.
  const started = useMemo(() => {
    const m = page?.meet;
    if (m?.start && m.date) {
      const d = new Date(`${m.date}T${m.start}`);
      if (!isNaN(d.getTime()) && d.getTime() <= now && now - d.getTime() < 12 * 3600_000) return d.getTime();
    }
    return opened;
  }, [page?.meet, opened, now]);
  const mins = Math.max(0, Math.floor((now - started) / 60_000));

  if (!nb.loaded || !project) return <div className="boot" />;
  if (!page) return <div className="empty-state note-gone">{t("nb.windowGone")}</div>;

  return (
    <div className="note-window">
      <div className="note-toolbar" data-tauri-drag-region>
        <button
          className={`icon-btn ${pinned ? "on" : ""}`}
          title={pinned ? t("nb.unpin") : t("nb.pin")}
          onClick={() => {
            const next = !pinned;
            setPinned(next);
            void pinNoteWindow(next).catch(() => setPinned(!next));
          }}
        >
          {pinned ? <Pin size={15} /> : <PinOff size={15} />}
        </button>
        <button className="btn tiny ghost" disabled={!mainAt} title={mainAt ? mainAt.title : t("nb.insertMainNone")} onClick={insertMain}>
          <Link2 size={13} /> {t("nb.insertMain")}
        </button>
        <span className="spacer" />
        {page.type === "meeting" && (
          <span className="note-timer muted small" title={t("nb.meetTimer")}>
            <Clock size={12} /> {mins >= 60 ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}` : `${mins} min`}
          </span>
        )}
        <button className="btn tiny ghost" title={t("nb.backToMain")} onClick={() => void closeWindow().then(() => openInMain(pageLink(pid, page.id)))}>
          <CornerDownLeft size={13} /> {t("nb.backToMainShort")}
        </button>
      </div>
      <div className="note-scroll">
        <PageEditor
          key={page.id}
          page={page}
          project={project}
          pages={nb.pages}
          cards={cards}
          papers={papers}
          nb={nb}
          dataDir={info.dataDir ?? ""}
          aiReady={info.ai.hasKey}
          onSelect={(id) => openInMain(pageLink(pid, id))}
          onOpenLink={(l) => openInMain(l)}
          onOpenSettings={() => openInMain("kero://project/" + pid)}
          kinds={kinds}
          onEditKinds={() => setKindsOpen(true)}
          onNewChild={(type) =>
            void nb.create({ parent: page.id, type, title: "" }).then((p) => openInMain(pageLink(pid, p.id)))
          }
          onDelete={() =>
            void api.confirm(t("nb.deleteConfirm", { title: page.title || t("nb.untitled") })).then(async (ok) => {
              if (!ok) return;
              await nb.remove(page.id);
              await closeWindow();
            })
          }
          onDuplicate={() =>
            void nb
              .create({ ...page, id: undefined, title: `${page.title || t("nb.untitled")} ${t("nb.copySuffix")}`, createdAt: undefined, updatedAt: undefined } as Partial<NotePage>)
              .then((p) => openInMain(pageLink(pid, p.id)))
          }
        />
      </div>
      {kindsOpen && <MeetingKindsModal kinds={kinds} onSave={saveKinds} onClose={() => setKindsOpen(false)} />}
    </div>
  );
}

function linkHref(l: KeroLink): string {
  const base = `kero://${l.kind}/${encodeURIComponent(l.key).replace(/%2F/g, "/")}`;
  const frag = [l.page ? `page=${l.page}` : "", l.highlight ? `h=${l.highlight}` : ""].filter(Boolean).join("&");
  return frag ? `${base}#${frag}` : base;
}
