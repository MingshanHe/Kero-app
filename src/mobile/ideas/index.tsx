// Ideas: the list by status, searched as you type; one idea to read, to edit
// (with photos) or to delete. New ones come from quick capture.
import "./ideas.css";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Lightbulb, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { fromIdea, IDEA_ASSETS, IDEA_STATUSES, IDEAS_DIR, toIdea } from "../../lib/notebook";
import type { Idea, IdeaStatus } from "../../lib/types";
import { useM } from "../context";
import { preview, Prose } from "../journal/prose";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { PhotoStrip, savePhoto, type Shot } from "../photos";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Chips, Empty, Field, IconBtn, Item, List, Loading, Page, Tag, toast } from "../ui";

type Filter = "all" | IdeaStatus;

const LABEL: Record<IdeaStatus, TKey> = {
  spark: "idea.status.spark",
  think: "idea.status.think",
  testing: "idea.status.testing",
  promoted: "idea.status.promoted",
  shelved: "idea.status.shelved",
};

const loadIdeas = async () => (await api.recordsList(IDEAS_DIR)).map(toIdea);
const useIdeas = () => useLoad("ideas.list", loadIdeas);

const parseTags = (s: string) => [...new Set(s.split(/[\s,，、#]+/).filter(Boolean))];
const validDate = (iso: string) => {
  const d = new Date(iso);
  return iso && !isNaN(d.getTime()) ? d : null;
};

/** False once the page is gone, while a save may still be on its way. */
function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

function IdeasPage() {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const { data, loading, error } = useIdeas();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  const ideas = data ?? [];
  const s = q.trim().toLowerCase();
  const found = ideas.filter((i) => !s || `${i.title} ${i.body} ${i.tags.join(" ")}`.toLowerCase().includes(s));
  const shown = found.filter((i) => filter === "all" || i.status === filter).sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  const chips: { id: Filter; label: ReactNode; n?: number }[] = [
    { id: "all", label: t("k.ideas.all"), n: found.length },
    ...IDEA_STATUSES.map((st) => ({ id: st, label: t(LABEL[st]), n: found.filter((i) => i.status === st).length })),
  ];
  const sub = (i: Idea) => {
    const d = validDate(i.createdAt);
    return [d ? fmt.monthDay(d) : "", preview(i.body), i.tags.map((x) => `#${x}`).join(" ")].filter(Boolean).join(" · ");
  };

  return (
    <Page title={t("k.mod.ideas")} right={<IconBtn tone="tint" icon={<Plus size={19} />} label={t("k.ideas.new")} onClick={() => m.openCapture("idea")} />}>
      {data === undefined && loading ? (
        <Loading />
      ) : ideas.length === 0 ? (
        <Empty icon={<Lightbulb size={30} />} title={t("m.ideas.empty")} body={error ?? t("k.ideas.emptyHint")}>
          <Btn kind="fill" icon={<Plus size={17} />} onClick={() => m.openCapture("idea")}>
            {t("k.ideas.new")}
          </Btn>
        </Empty>
      ) : (
        <>
          <div className="k-search k-ideas-search">
            <Search size={17} />
            <input value={q} placeholder={t("idea.search")} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Chips value={filter} options={chips} onChange={setFilter} />
          {shown.length === 0 ? (
            <Card tone="plain">
              <span className="k-mute">{t("k.ideas.noMatch")}</span>
            </Card>
          ) : (
            <List>
              {shown.map((i) => (
                <Item
                  key={i.id}
                  title={i.title || t("idea.untitled")}
                  sub={sub(i) || undefined}
                  trail={filter === "all" ? <Tag tone={i.status === "spark" ? "tint" : "mute"}>{t(LABEL[i.status])}</Tag> : undefined}
                  onClick={() => nav.push(() => <IdeaPage id={i.id} />)}
                />
              ))}
            </List>
          )}
        </>
      )}
    </Page>
  );
}

function IdeaPage({ id }: { id: string }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
  const { data, loading } = useIdeas();
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const idea = data?.find((i) => i.id === id);

  if (!idea) return <Page title={t("k.mod.ideas")}>{data === undefined && loading ? <Loading /> : <Empty title={t("k.ideas.gone")} />}</Page>;

  const remove = async () => {
    if (busy || !(await api.confirm(t("idea.deleteConfirm")))) return;
    setBusy(true);
    try {
      await api.recordDelete(IDEAS_DIR, idea.id);
      invalidate("ideas.");
      void m.reload();
      if (alive.current) nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };
  const made = validDate(idea.createdAt);

  return (
    <Page title={t("k.mod.ideas")} right={<IconBtn icon={<Pencil size={17} />} label={t("k.ideas.edit")} onClick={() => nav.push(() => <IdeaEdit id={id} />)} />}>
      <h2 className="k-ideas-title">{idea.title || t("idea.untitled")}</h2>
      <div className="k-ideas-meta">
        <Tag tone={idea.status === "spark" ? "tint" : "mute"}>{t(LABEL[idea.status])}</Tag>
        {made && <span>{fmt.date(made)}</span>}
        {idea.tags.map((x) => (
          <span key={x}>#{x}</span>
        ))}
      </div>
      {idea.body.trim() ? (
        <Card>
          <Prose text={idea.body} dir={IDEAS_DIR} />
        </Card>
      ) : (
        <Card tone="plain">
          <span className="k-mute">{t("k.ideas.noBody")}</span>
        </Card>
      )}
      <div className="k-ideas-delete">
        <Btn kind="danger" icon={<Trash2 size={16} />} busy={busy} onClick={() => void remove()}>
          {t("common.delete")}
        </Btn>
      </div>
    </Page>
  );
}

function IdeaEdit({ id }: { id: string }) {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const { data } = useIdeas();
  const idea = data?.find((i) => i.id === id);
  // The form starts from the idea as it is when the page opens.
  const [title, setTitle] = useState(idea?.title ?? "");
  const [body, setBody] = useState(idea?.body ?? "");
  const [status, setStatus] = useState<IdeaStatus>(idea?.status ?? "spark");
  const [tags, setTags] = useState((idea?.tags ?? []).join(" "));
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const area = useRef<HTMLTextAreaElement>(null);

  /** The idea as last saved, the form as it was then and as it is now: read when the page is left. */
  const base = useRef(idea);
  const start = useRef({ title, body, status, tags });
  const form = useRef({ title, body, status, tags, shots });
  form.current = { title, body, status, tags, shots };
  const writing = useRef(false);
  /** Saved with the button: nothing left to keep when the page closes. */
  const done = useRef(false);
  const reload = useRef(m.reload);
  reload.current = m.reload;
  const savedWord = useRef("");
  savedWord.current = t("m.cap.saved");

  const changed = () => {
    const a = start.current;
    const f = form.current;
    return f.title !== a.title || f.body !== a.body || f.status !== a.status || f.tags !== a.tags || f.shots.length > 0;
  };

  /** Only what was touched is rewritten. Photos go into ideas/assets and to the end of the text, as quick capture does. */
  const write = async () => {
    const b = base.current;
    const a = start.current;
    const f = form.current;
    if (!b || writing.current) return;
    writing.current = true;
    try {
      const images: string[] = [];
      for (const s of f.shots) images.push(`![](${await savePhoto(IDEA_ASSETS, s.file, s.file.name)})`);
      const text = f.body === a.body ? b.body : f.body.trim();
      const next: Idea = {
        ...b,
        title: f.title === a.title ? b.title : f.title.trim(),
        status: f.status,
        tags: f.tags === a.tags ? b.tags : parseTags(f.tags),
        body: images.length ? [text.trimEnd(), ...images].filter(Boolean).join("\n\n") : text,
      };
      await api.recordSave(IDEAS_DIR, fromIdea(next));
      f.shots.forEach((s) => URL.revokeObjectURL(s.url));
      base.current = next;
      start.current = { title: f.title, body: f.body, status: f.status, tags: f.tags };
      form.current = { ...f, shots: [] };
      invalidate("ideas.");
      void reload.current();
    } finally {
      writing.current = false;
    }
  };
  const writeRef = useRef(write);
  writeRef.current = write;

  // Grow with the text (never shrink: that makes the page jump while typing).
  useLayoutEffect(() => {
    const el = area.current;
    if (el && el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight}px`;
  }, [body]);

  // Leaving the page keeps what was changed.
  useEffect(
    () => () => {
      if (done.current || writing.current || !changed()) return;
      writeRef
        .current()
        .then(() => toast(savedWord.current))
        .catch((e) => toast(errorText(e)));
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await write();
      done.current = true;
      toast(t("m.cap.saved"));
      if (!alive.current) return;
      setShots([]);
      nav.pop();
    } catch (e) {
      toast(errorText(e));
      setBusy(false);
    }
  };

  if (!idea) {
    return (
      <Page title={t("k.ideas.edit")}>
        <Empty title={t("k.ideas.gone")} />
      </Page>
    );
  }
  return (
    <Page
      title={t("k.ideas.edit")}
      footer={
        <Btn kind="fill" busy={busy} onClick={() => void save()}>
          {t("m.save")}
        </Btn>
      }
    >
      <div className="k-card flush">
        <Field label={t("k.ideas.fTitle")} stack>
          <input value={title} placeholder={t("idea.untitled")} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("k.ideas.fStatus")}>
          <select value={status} onChange={(e) => setStatus(e.target.value as IdeaStatus)}>
            {IDEA_STATUSES.map((st) => (
              <option key={st} value={st}>
                {t(LABEL[st])}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("k.ideas.fTags")} stack>
          <input value={tags} placeholder={t("k.ideas.tagsPh")} autoCapitalize="off" onChange={(e) => setTags(e.target.value)} />
        </Field>
      </div>
      <Card>
        <textarea ref={area} className="k-editor k-ideas-body" value={body} placeholder={t("k.ideas.bodyPh")} onChange={(e) => setBody(e.target.value)} />
        <PhotoStrip shots={shots} onChange={setShots} label={t("k.cap.photo")} />
      </Card>
    </Page>
  );
}

function IdeasInfo() {
  const { t } = useI18n();
  const n = useM().data.ideas.filter((i) => i.status === IDEA_STATUSES[0]).length;
  return n ? <>{t("k.ideas.sparks", { n })}</> : null;
}

export const ideasModule: HubModule = {
  id: "ideas",
  icon: Lightbulb,
  title: "k.mod.ideas",
  desktop: "ideas",
  open: (nav) => nav.push(() => <IdeasPage />),
  Info: IdeasInfo,
};
