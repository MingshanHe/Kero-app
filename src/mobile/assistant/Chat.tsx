// The chat with Kero's assistant. It runs like the computer's panel (same system
// prompt, same tools over the data folder), and starts with what the phone has
// already loaded — the coming days' schedule and everything with a due date.
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Plus, Sparkles, Square, Wrench } from "lucide-react";
import { addDays, startOfDay } from "date-fns";
import { useI18n, type TKey } from "../../i18n";
import { errorText } from "../../lib/api";
import { runAi, type AiRun } from "../../lib/ai";
import { hm, ymd } from "../../lib/dates";
import type { ChatMessage } from "../../lib/types";
import { useM } from "../context";
import { dayEntries, type MobileData } from "../data";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { AccountsPage } from "../Settings";
import { ProPage } from "../Pro";
import { Btn, Empty, IconBtn, Item, List, Page, toast } from "../ui";
import { AiSettingsPage, useAiReady } from "./ai";

interface Turn extends ChatMessage {
  id: string;
  /** Tools the assistant used for this answer. */
  tools?: string[];
  error?: string;
  streaming?: boolean;
  /** Cut off by the length limit: offer "continue". */
  cut?: boolean;
}

const TOOL_LABEL: Record<string, TKey> = {
  search_kero: "ai.tool.search_kero",
  get_journal: "ai.tool.get_journal",
  get_weekly_report: "ai.tool.get_weekly_report",
  list_papers: "ai.tool.list_papers",
  get_paper: "ai.tool.get_paper",
  list_tasks: "ai.tool.list_tasks",
  list_submissions: "ai.tool.list_submissions",
  create_task: "ai.tool.create_task",
  append_to_journal: "ai.tool.append_to_journal",
  list_events: "ai.tool.list_events",
  list_unread_mail: "ai.tool.list_unread_mail",
  radar_today: "ai.tool.radar_today",
  radar_search: "ai.tool.radar_search",
  radar_update: "ai.tool.radar_update",
};

const SUGGESTIONS: TKey[] = ["k.assistant.s.today", "k.assistant.s.week", "k.assistant.s.due", "ai.suggest.papers"];

// ---------------------------------------------------------------- the conversation, kept

// In memory while the app runs, and the last one on this phone for the next launch.
const STORE = "kero.m.assistant.chat";
const KEEP = 40;
let memory: Turn[] | null = null;

function loadTurns(): Turn[] {
  if (!memory) {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) || "[]") as unknown;
      memory = Array.isArray(v) ? (v as Turn[]).filter((x) => !!x && typeof x.id === "string" && typeof x.content === "string" && (x.role === "user" || x.role === "assistant")) : [];
    } catch {
      memory = [];
    }
  }
  // An answer that was still arriving when the page was left: it stopped there.
  return memory.map((x) => (x.streaming ? { ...x, streaming: false } : x));
}

function keepTurns(turns: Turn[]) {
  memory = turns;
  // Not while an answer is arriving (that would be a write per frame).
  if (turns.some((x) => x.streaming)) return;
  try {
    localStorage.setItem(STORE, JSON.stringify(turns.slice(-KEEP)));
  } catch {
    /* storage unavailable */
  }
}

let seq = 0;
const nextId = () => `t${Date.now().toString(36)}${seq++}`;

// ---------------------------------------------------------------- context

const CLOSED = new Set(["accepted", "rejected", "withdrawn"]);

/** What the phone has loaded, for the model: the schedule of today and the next week,
 *  everything open with a due date, submissions and projects. */
function dataContext(d: MobileData, done: Record<string, boolean>): string {
  const today0 = startOfDay(new Date());
  const lines: string[] = ["Schedule (today and the next 7 days):"];
  let n = 0;
  for (let i = 0; i < 8; i++) {
    const day = addDays(today0, i);
    const entries = dayEntries(d, day);
    if (!entries.length) continue;
    lines.push(`${ymd(day)}${i === 0 ? " (today)" : ""}:`);
    for (const e of entries) {
      lines.push(`- ${e.allDay ? "all day" : `${hm(e.start)}-${hm(e.end)}`} ${e.title}${e.sub ? ` @ ${e.sub}` : ""}${e.kind === "class" ? " (class)" : ""}`);
      n++;
    }
  }
  if (!n) lines.push("- (nothing)");

  const open = d.due.filter((x) => !done[x.key]);
  const dated = open.filter((x) => x.due);
  lines.push("\nOpen items with a due date (kind: card = board task, assignment = course work, action = meeting action, submission = paper deadline):");
  dated.slice(0, 40).forEach((x) => lines.push(`- ${x.due}${x.time ? ` ${x.time}` : ""} [${x.kind}] ${x.title}${x.sub ? ` — ${x.sub}` : ""}`));
  if (!dated.length) lines.push("- (none)");
  if (open.length > dated.length) lines.push(`(${open.length - dated.length} more open items have no due date.)`);

  const subs = d.submissions.filter((s) => !CLOSED.has(s.status));
  if (subs.length) {
    lines.push("\nSubmissions:");
    subs.slice(0, 15).forEach((s) => lines.push(`- ${s.title || s.venue} (${s.venue}) status=${s.status}${s.deadline ? ` deadline=${s.deadline}` : ""}`));
  }
  if (d.projects.length) lines.push(`\nProjects: ${d.projects.map((p) => p.name).join(", ")}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------- page

/** The module's first page: the chat, or what is missing before it can be used. */
export function AssistantPage() {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const ready = useAiReady();
  // The assistant is a Pro feature, as on the computer (the backend refuses the request otherwise).
  if (!m.info.license.pro)
    return (
      <Page title={t("k.mod.assistant")}>
        {m.info.license.store ? (
          <Empty icon={<Sparkles size={36} />} title={t("k.pro.needTitle")} body={t("k.pro.assistantBody")}>
            <Btn onClick={() => nav.push(() => <ProPage />)}>{t("k.pro.open")}</Btn>
          </Empty>
        ) : (
          <Empty icon={<Sparkles size={36} />} title={t("k.assistant.proTitle")} body={t("k.assistant.proBody")}>
            <Btn onClick={() => nav.push(() => <AccountsPage />)}>{t("k.me.accounts")}</Btn>
          </Empty>
        )}
      </Page>
    );
  if (!ready)
    return (
      <Page title={t("k.mod.assistant")}>
        <Empty icon={<Sparkles size={36} />} title={t("k.assistant.setupTitle")} body={t("k.assistant.setupBody")}>
          <Btn kind="fill" onClick={() => nav.push(() => <AiSettingsPage />)}>
            {t("ai.openSettings")}
          </Btn>
        </Empty>
      </Page>
    );
  return <Chat />;
}

function Chat() {
  const { t } = useI18n();
  const m = useM();
  const [turns, setTurns] = useState<Turn[]>(loadTurns);
  const [input, setInput] = useState("");
  const [run, setRun] = useState<AiRun | null>(null);
  const runRef = useRef<AiRun | null>(null);
  /** Built once per conversation, so the service can cache the prompt between questions. */
  const context = useRef<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    keepTurns(turns);
    end.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  // Leaving the page stops the answer.
  useEffect(() => () => runRef.current?.cancel(), []);

  // The box grows with the text, up to a few lines.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 116)}px`;
  }, [input]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || runRef.current) return;
    setInput("");
    const user: Turn = { id: nextId(), role: "user", content: q };
    const reply: Turn = { id: nextId(), role: "assistant", content: "", tools: [], streaming: true };
    // Failed and empty answers are left out (Claude refuses an empty turn).
    const history: ChatMessage[] = [...turns.filter((x) => !x.error && x.content.trim()), user].map(({ role, content }) => ({ role, content }));
    setTurns((ts) => [...ts, user, reply]);
    const patch = (p: Partial<Turn>) => setTurns((ts) => ts.map((x) => (x.id === reply.id ? { ...x, ...p } : x)));
    // Streamed text arrives token by token; render at most once per frame.
    let pending: string | null = null;
    let frame = 0;
    const flush = () => {
      frame = 0;
      if (pending !== null) patch({ content: pending });
      pending = null;
    };
    try {
      if (context.current === null) context.current = dataContext(m.data, m.doneKeys);
      const r = runAi({
        messages: history,
        tools: true,
        context: context.current,
        onDelta: (full) => {
          pending = full;
          if (!frame) frame = requestAnimationFrame(flush);
        },
        onTool: (name) => setTurns((ts) => ts.map((x) => (x.id === reply.id ? { ...x, tools: [...(x.tools ?? []), name] } : x))),
      });
      runRef.current = r;
      setRun(r);
      const final = await r.promise;
      if (frame) cancelAnimationFrame(frame);
      patch({ content: final, streaming: false, cut: r.stopped() === "length" });
    } catch (e) {
      if (frame) cancelAnimationFrame(frame);
      patch({ error: errorText(e), streaming: false });
    } finally {
      runRef.current = null;
      setRun(null);
    }
  };

  const newChat = () => {
    setTurns([]);
    context.current = null;
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => toast(t("ai.copied")),
      () => {},
    );
  };

  const lastId = turns[turns.length - 1]?.id;

  return (
    <Page
      title={t("k.mod.assistant")}
      right={turns.length > 0 && !run ? <IconBtn icon={<Plus size={19} />} label={t("k.assistant.new")} onClick={newChat} /> : undefined}
      footer={
        <div className="k-assistant-composer">
          <textarea ref={box} rows={1} value={input} placeholder={t("k.assistant.placeholder")} onChange={(e) => setInput(e.target.value)} />
          {run ? (
            <button className="k-assistant-send stop" aria-label={t("ai.stop")} onClick={() => run.cancel()}>
              <Square size={15} />
            </button>
          ) : (
            <button className="k-assistant-send" aria-label={t("mail.send")} disabled={!input.trim()} onClick={() => void send(input)}>
              <ArrowUp size={20} />
            </button>
          )}
        </div>
      }
    >
      {turns.length === 0 ? (
        <>
          <div className="k-assistant-hello">
            <Sparkles size={26} />
            <div className="k-assistant-hello-title">{t("k.assistant.hello")}</div>
            <div className="k-small">{m.info.ai.model}</div>
          </div>
          <List>
            {SUGGESTIONS.map((k) => (
              <Item key={k} title={t(k)} chevron onClick={() => void send(t(k))} />
            ))}
          </List>
        </>
      ) : (
        <div className="k-assistant-turns">
          {turns.map((x) =>
            x.role === "user" ? (
              <div key={x.id} className="k-assistant-q">
                {x.content}
              </div>
            ) : (
              <div key={x.id} className="k-assistant-a">
                {x.tools && x.tools.length > 0 && (
                  <div className="k-assistant-tools">
                    <Wrench size={12} />
                    <span>
                      {[...new Set(x.tools)]
                        .map((name) => {
                          const key = TOOL_LABEL[name];
                          return key ? t(key) : name;
                        })
                        .join(" · ")}
                    </span>
                  </div>
                )}
                {x.error ? (
                  <div className="k-banner warn pre">{x.error}</div>
                ) : x.content ? (
                  <Markdown text={x.content} />
                ) : (
                  <span className="k-mute">{x.streaming ? t("ai.thinking") : t("k.assistant.stopped")}</span>
                )}
                {!x.streaming && !x.error && x.content && (
                  <div className="k-assistant-foot">
                    <button className="k-linkbtn" onClick={() => copy(x.content)}>
                      {t("common.copy")}
                    </button>
                    {x.cut && !run && x.id === lastId && (
                      <button className="k-linkbtn" onClick={() => void send(t("ai.continueMsg"))}>
                        {t("ai.continue")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      )}
      <div ref={end} className="k-assistant-end" />
    </Page>
  );
}
