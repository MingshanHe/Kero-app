// "Make a new plugin": say what you want, the AI writes it, you look at it running
// (in the sandbox, with no access to your data) and at what it wants to use, then
// install it. The same pages change a plugin made here before.
import { useEffect, useRef, useState } from "react";
import { Loader2, Play, Sparkles, TriangleAlert } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { grantsOf, PERMISSION_LABEL } from "../../lib/plugins/host";
import { parseManifest, SENSITIVE, text, type Permission } from "../../lib/plugins/manifest";
import { AiSettingsPage, useAiReady } from "../assistant/ai";
import { useNav } from "../nav";
import { Btn, Card, Empty, Item, List, Note, Page, Sec, Toggle, toast } from "../ui";
import { askedBy, generate, GenError, manifestFor, onByDefault, type Base, type Draft, type GenRun } from "./generate";
import { PreviewFrame, usePhonePlugins } from "./host";

const IDEAS: TKey[] = ["k.plugins.make.idea1", "k.plugins.make.idea2", "k.plugins.make.idea3"];

/**
 * Describe the plugin (or, with `base`, the change to it). `home` is how many pages were open
 * when the flow started: after installing, the pages of the flow are closed down to there.
 */
export function MakePage({ home, base, name }: { home: number; base?: Base; name?: string }) {
  const { t } = useI18n();
  const nav = useNav();
  const host = usePhonePlugins();
  const aiReady = useAiReady();
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState(false);
  const [chars, setChars] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const run = useRef<GenRun | null>(null);
  // Leaving the page stops the writing.
  useEffect(() => () => run.current?.cancel(), []);

  const title = base ? t("k.plugins.make.changeTitle", { name: name ?? "" }) : t("k.plugins.make");

  const go = async () => {
    if (!host || !say.trim() || busy) return;
    setBusy(true);
    setError(null);
    setChars(0);
    const r = generate({ request: say, taken: host.entries.map((e) => e.info.id), base, onProgress: setChars });
    run.current = r;
    try {
      const draft = await r.promise;
      if (run.current !== r) return;
      nav.push(() => <ReviewPage draft={draft} home={home} update={!!base && !base.fresh} />);
    } catch (e) {
      // An answer that could not be used twice: say so plainly. Anything else is the AI service's own message.
      if (run.current === r) setError(e instanceof GenError ? t("k.plugins.make.bad") : errorText(e));
    } finally {
      if (run.current === r) {
        run.current = null;
        setBusy(false);
      }
    }
  };
  const stop = () => {
    run.current?.cancel();
    run.current = null;
    setBusy(false);
  };

  if (!aiReady)
    return (
      <Page title={title}>
        <Empty icon={<Sparkles size={30} />} title={t("k.plugins.make.needAi")} body={t("k.plugins.make.needAiBody")}>
          <Btn kind="fill" onClick={() => nav.push(() => <AiSettingsPage />)}>
            {t("k.plugins.make.setAi")}
          </Btn>
        </Empty>
      </Page>
    );

  return (
    <Page
      title={title}
      footer={
        busy ? (
          <Btn kind="ghost" onClick={stop}>
            {t("m.cancel")}
          </Btn>
        ) : (
          <Btn kind="fill" icon={<Sparkles size={18} />} onClick={() => void go()} disabled={!say.trim() || !host}>
            {t(base ? "k.plugins.make.goChange" : "k.plugins.make.go")}
          </Btn>
        )
      }
    >
      <div className="k-card">
        <textarea className="k-textarea" rows={5} value={say} maxLength={2000} disabled={busy} placeholder={t(base ? "k.plugins.make.changePh" : "k.plugins.make.ph")} onChange={(e) => setSay(e.target.value)} />
      </div>
      {busy ? (
        <div className="k-plugins-writing">
          <Loader2 size={18} className="m-spin" />
          <span>{chars ? t("k.plugins.make.writing", { n: chars }) : t("k.plugins.make.thinking")}</span>
        </div>
      ) : (
        <>
          {error && (
            <div className="k-banner warn k-plugins-gap">
              <TriangleAlert size={18} />
              <span>{error}</span>
            </div>
          )}
          {!base && (
            <Sec title={t("k.plugins.make.ideas")}>
              <List>
                {IDEAS.map((k) => (
                  <Item key={k} title={t(k)} onClick={() => setSay(t(k))} />
                ))}
              </List>
            </Sec>
          )}
          <Note>{t(base ? "k.plugins.make.changeNote" : "k.plugins.make.note")}</Note>
        </>
      )}
    </Page>
  );
}

const kb = (chars: number) => `${(chars / 1024).toFixed(1)} KB`;

/** What was made: try it, choose what it may use, install. */
function ReviewPage({ draft, home, update }: { draft: Draft; home: number; update: boolean }) {
  const { t, lang } = useI18n();
  const nav = useNav();
  // The pages open when the installing ends (a preview may have been opened and closed meanwhile).
  const navNow = useRef(nav);
  navNow.current = nav;
  const host = usePhonePlugins();
  const m = draft.manifest;
  const asked = askedBy(draft);
  // On at first: reading that is not private, and what this plugin was already allowed before.
  // Changing tasks or the library, the network, the AI and the journal stay off until turned on here.
  const [allowed, setAllowed] = useState<Permission[]>(() => {
    const before = host?.entries.find((e) => e.info.id === m.id)?.info.granted ?? [];
    return asked.filter((p) => onByDefault(p) || before.includes(p));
  });
  const [busy, setBusy] = useState(false);
  const name = text(m.name, lang);
  const refused = t("k.plugins.review.refused");
  const code = (entry: string) => draft.files.find((f) => f.path === entry)?.content ?? "";

  const install = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const raw = manifestFor(draft, allowed);
      const final = parseManifest(raw).manifest;
      if (!final) throw new Error(t("k.plugins.make.bad"));
      await api.pluginSaveFiles(m.id, [{ path: "kero-plugin.json", content: `${JSON.stringify(raw, null, 2)}\n` }, ...draft.files]);
      // On, with exactly what was allowed on this page.
      await api.pluginSetState(m.id, true, grantsOf(final));
      await host?.reload();
      toast(t(update ? "k.plugins.review.updated" : "k.plugins.review.installed"));
      for (let i = navNow.current.depth; i > home; i--) navNow.current.pop();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title={t("k.plugins.review")}
      footer={
        <>
          <Btn kind="ghost" disabled={busy} onClick={() => nav.push(() => <MakePage home={home} base={{ raw: draft.raw, files: draft.files, fresh: !update }} name={name} />)}>
            {t("k.plugins.review.change")}
          </Btn>
          <Btn kind="fill" busy={busy} onClick={() => void install()}>
            {t(update ? "k.plugins.review.update" : "plg.install")}
          </Btn>
        </>
      }
    >
      <Card>
        <div className="k-plugins-name">{name}</div>
        <div className="k-mute k-small">{text(m.description, lang)}</div>
      </Card>

      {m.contributes.todayCards.map((c) => (
        <Sec key={c.id} title={t("k.plugins.review.card")}>
          <div className="k-card k-plugins-card">
            <div className="k-plugins-card-head">{text(c.title, lang) || name}</div>
            <PreviewFrame pluginId={m.id} kind="card" entry={c.entry} code={code(c.entry)} viewId={c.id} height={c.height ?? 120} refused={refused} />
          </div>
        </Sec>
      ))}

      {m.contributes.views.length > 0 && (
        <Sec title={t("k.plugins.review.page")}>
          <List>
            {m.contributes.views.map((v) => (
              <Item
                key={v.id}
                lead={<Play size={18} />}
                title={text(v.title, lang)}
                sub={t("k.plugins.review.tryPage")}
                chevron
                onClick={() =>
                  nav.push(() => (
                    <Page title={text(v.title, lang)} flush>
                      <div className="k-plugins-view">
                        <PreviewFrame pluginId={m.id} kind="view" entry={v.entry} code={code(v.entry)} viewId={v.id} refused={refused} />
                      </div>
                    </Page>
                  ))
                }
              />
            ))}
          </List>
        </Sec>
      )}

      <Sec title={t("k.plugins.review.access")}>
        <List>
          <Item title={t("plg.perm.storage")} />
          {asked.map((p) => (
            <Item
              key={p}
              title={t(PERMISSION_LABEL[p] as TKey)}
              sub={p === "network" ? m.network.join(", ") : undefined}
              lead={SENSITIVE.includes(p) ? <TriangleAlert size={18} className="k-plugins-warn" /> : undefined}
              trail={<Toggle checked={allowed.includes(p)} onChange={(on) => setAllowed(on ? [...allowed, p] : allowed.filter((x) => x !== p))} label={t(PERMISSION_LABEL[p] as TKey)} />}
            />
          ))}
        </List>
        <Note>{!asked.length ? t("k.plugins.review.onlyOwn") : asked.some((p) => !allowed.includes(p)) ? t("k.plugins.review.offNote") : t("k.plugins.review.accessNote")}</Note>
      </Sec>

      <Sec title={t("k.plugins.review.files")}>
        <List>
          {draft.files.map((f) => (
            <Item key={f.path} title={f.path} value={kb(f.content.length)} />
          ))}
        </List>
        <Note>{t("k.plugins.review.safe")}</Note>
      </Sec>
    </Page>
  );
}
