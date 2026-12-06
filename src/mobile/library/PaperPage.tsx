// One paper: what it is, where you are with it, your notes and highlights, and the way into its PDF.
import { lazy, Suspense, useState } from "react";
import { BookOpen, ClipboardCopy, ExternalLink, Folder, LibraryBig, Star } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { toBibtex } from "../../lib/bibtex";
import { collectionPath } from "../../lib/collections";
import type { PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Empty, IconBtn, Item, List, Loading, Note, Page, Sec, Segmented, Tag, toast } from "../ui";
import { highlightsKey, LIB_KEY, loadHighlights, loadLibrary, loadNotes, notesKey, STATUS_LABEL, STATUSES, statusOf, titleOf } from "./data";

// pdf.js is big: it is loaded when a PDF is opened, not with the app.
const ReaderPage = lazy(() => import("./ReaderPage").then((m) => ({ default: m.ReaderPage })));

/** Abstracts longer than this start folded. */
const LONG = 320;
/** Authors named in full (a collaboration's hundreds are cut here). */
const MANY = 20;

export function PaperPage({ id }: { id: string }) {
  const { t } = useI18n();
  const nav = useNav();
  const lib = useLoad(LIB_KEY, loadLibrary);
  const notes = useLoad(notesKey(id), () => loadNotes(id));
  const highlights = useLoad(highlightsKey(id), () => loadHighlights(id));
  const [open, setOpen] = useState(false);

  const paper = lib.data?.papers.find((p) => p.id === id);
  if (!paper || !lib.data) {
    return (
      <Page title={t("k.mod.library")}>
        {lib.loading ? <Loading /> : <Empty icon={<LibraryBig size={30} />} title={t("k.library.missing")} body={lib.error ?? undefined} />}
      </Page>
    );
  }
  const collections = lib.data.collections;
  const all = lib.data.papers;

  const update = async (patch: Partial<PaperMeta>) => {
    const next: PaperMeta = { ...paper, ...patch };
    // Shown at once; then everything is read again from the saved files.
    lib.set({ collections, papers: all.map((p) => (p.id === id ? next : p)) });
    try {
      await api.libraryUpdate(next);
      invalidate(LIB_KEY);
    } catch (e) {
      toast(errorText(e));
      lib.reload();
    }
  };

  const read = (page?: number) =>
    nav.push(() => (
      <Suspense
        fallback={
          <Page title={titleOf(paper)}>
            <Loading />
          </Page>
        }
      >
        <ReaderPage paper={paper} startPage={page} />
      </Suspense>
    ));

  const copyBib = async () => {
    try {
      await navigator.clipboard.writeText(toBibtex(paper));
      toast(t("k.library.bibCopied"));
    } catch (e) {
      toast(errorText(e));
    }
  };

  const links: { label: string; value: string; url: string }[] = [];
  if (paper.doi) links.push({ label: "DOI", value: paper.doi, url: `https://doi.org/${paper.doi}` });
  if (paper.arxiv) links.push({ label: "arXiv", value: paper.arxiv, url: `https://arxiv.org/abs/${paper.arxiv}` });
  if (/^https?:\/\//.test(paper.url) && !links.some((l) => l.url === paper.url)) links.push({ label: t("k.library.web"), value: paper.url.replace(/^https?:\/\/(www\.)?/, ""), url: paper.url });

  const venue = [paper.venue, paper.year ?? ""].filter(Boolean).join(" · ");
  const folds = paper.abstract.length > LONG;
  const noteText = notes.data ?? "";
  const hl = highlights.data ?? [];
  const editNotes = () => {
    // Not before the notes are read: an empty editor would overwrite them.
    if (notes.data === undefined) return;
    nav.push(() => <NotesEditPage id={id} initial={noteText} />);
  };

  return (
    <Page
      title={t("k.mod.library")}
      right={
        <IconBtn
          icon={<Star size={19} fill={paper.favorite ? "currentColor" : "none"} />}
          label={t(paper.favorite ? "k.library.unfav" : "k.library.favIt")}
          tone={paper.favorite ? "tint" : undefined}
          onClick={() => void update({ favorite: !paper.favorite })}
        />
      }
      footer={
        paper.pdf ? (
          <Btn kind="fill" icon={<BookOpen size={18} />} onClick={() => read()}>
            {t("k.library.read")}
          </Btn>
        ) : undefined
      }
    >
      <div className="k-library-head">
        <h2 className="k-library-title">{titleOf(paper)}</h2>
        {paper.authors.length > 0 && <div className="k-library-authors">{paper.authors.length > MANY ? t("k.library.etal", { a: paper.authors.slice(0, MANY).join(", ") }) : paper.authors.join(", ")}</div>}
        {venue && <div className="k-library-venue">{venue}</div>}
        {(paper.tags.length > 0 || paper.collections.length > 0) && (
          <div className="k-library-tags">
            {paper.tags.map((x) => (
              <Tag key={`t-${x}`}>{x}</Tag>
            ))}
            {paper.collections
              .filter((c) => collections.some((x) => x.id === c))
              .map((c) => (
                <Tag key={`c-${c}`} tone="mute">
                  <Folder size={12} />
                  {collectionPath(collections, c)}
                </Tag>
              ))}
          </div>
        )}
      </div>

      <Segmented value={statusOf(paper)} options={STATUSES.map((s) => ({ id: s, label: t(STATUS_LABEL[s]) }))} onChange={(s) => void update({ status: s })} />
      {!paper.pdf && <Note>{t("k.library.noPdf")}</Note>}

      {paper.abstract.trim() && (
        <Sec title={t("k.library.abstract")}>
          <Card onClick={folds ? () => setOpen((o) => !o) : undefined}>
            <span className={`k-library-abs${folds && !open ? " folded" : ""}`}>{paper.abstract}</span>
            {folds && <span className="k-library-fold">{t(open ? "k.library.less" : "k.library.moreText")}</span>}
          </Card>
        </Sec>
      )}

      <Sec title={t("k.library.notes")} action={notes.data !== undefined && noteText.trim() ? <button onClick={editNotes}>{t("k.library.edit")}</button> : undefined}>
        {noteText.trim() ? (
          <Card>
            <Markdown text={noteText} />
          </Card>
        ) : notes.error ? (
          <Card tone="plain">
            <span className="k-mute">{notes.error}</span>
          </Card>
        ) : (
          <Card tone="plain" onClick={editNotes}>
            <span className="k-mute">{t("k.library.notesEmpty")}</span>
          </Card>
        )}
      </Sec>

      {hl.length > 0 && (
        <Sec title={t("k.library.highlights", { n: hl.length })}>
          <List>
            {hl.map((h) => (
              <button key={h.id} className="k-library-hl" disabled={!paper.pdf} onClick={() => read(h.page)}>
                <i style={{ background: h.color }} />
                <span className="k-library-hl-main">
                  <span className="k-library-hl-text">{h.text}</span>
                  {h.note && <span className="k-library-hl-note">{h.note}</span>}
                  <span className="k-library-hl-page">{t("k.library.page", { n: h.page })}</span>
                </span>
              </button>
            ))}
          </List>
        </Sec>
      )}

      <Sec title={t("k.library.links")}>
        <List>
          {links.map((l) => (
            <Item key={l.url} title={l.label} value={l.value} trail={<ExternalLink size={16} className="k-item-chev" />} onClick={() => void api.openUrl(l.url).catch((e) => toast(errorText(e)))} />
          ))}
          <Item title={t("k.library.bib")} trail={<ClipboardCopy size={16} className="k-item-chev" />} onClick={() => void copyBib()} />
        </List>
      </Sec>
    </Page>
  );
}

/** notes.md of a paper, as plain Markdown. */
function NotesEditPage({ id, initial }: { id: string; initial: string }) {
  const { t } = useI18n();
  const nav = useNav();
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await api.paperNotesWrite(id, text);
      invalidate(notesKey(id));
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page
      title={t("k.library.notes")}
      footer={
        <Btn kind="fill" busy={busy} disabled={text === initial} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      <textarea className="k-editor" value={text} placeholder={t("k.library.notesPh")} autoFocus onChange={(e) => setText(e.target.value)} />
    </Page>
  );
}
