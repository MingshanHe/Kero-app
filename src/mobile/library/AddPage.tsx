// Add a paper from the phone: paste a DOI, an arXiv id or a link; the details are looked up
// the way the computer's "add by DOI / arXiv" does (no PDF comes with it).
import { useState } from "react";
import { api, errorText } from "../../lib/api";
import { useI18n } from "../../i18n";
import { useNav } from "../nav";
import { invalidate } from "../store";
import { Btn, Note, Page, toast } from "../ui";
import { LIB_KEY } from "./data";
import { PaperPage } from "./PaperPage";

export function AddPage() {
  const { t } = useI18n();
  const nav = useNav();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) setQ(text);
    } catch {
      toast(t("k.library.pasteFailed"));
    }
  };

  const add = async () => {
    const query = q.trim();
    if (!query || busy) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api.lookupMetadata(query);
      const saved = await api.libraryCreate(found);
      invalidate(LIB_KEY);
      toast(t("k.library.added"));
      // The new paper takes this page's place.
      nav.pop();
      nav.push(() => <PaperPage id={saved.id} />);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page
      title={t("k.library.add")}
      footer={
        <Btn kind="fill" busy={busy} disabled={!q.trim()} onClick={() => void add()}>
          {busy ? t("k.library.looking") : t("k.library.addGo")}
        </Btn>
      }
    >
      <div className="k-card k-library-addbox">
        <textarea
          className="k-textarea"
          rows={3}
          value={q}
          placeholder={t("k.library.addPh")}
          autoFocus
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setQ(e.target.value)}
        />
        <Btn small kind="ghost" onClick={() => void paste()}>
          {t("k.library.paste")}
        </Btn>
      </div>
      {error && <div className="k-banner warn pre">{error}</div>}
      <Note>{t("k.library.addHint")}</Note>
    </Page>
  );
}
