import { useEffect, useRef, useState } from "react";
import { ArrowUp, Copy, Loader2, Square, Trash2, Wrench } from "lucide-react";
import { runAi, type AiRun } from "../lib/ai";
import { errorText } from "../lib/api";
import type { ChatMessage } from "../lib/types";
import { useI18n, type TKey } from "../i18n";
import { MarkdownEditor } from "./MarkdownEditor";
import { ErrorBoundary } from "./ErrorBoundary";

interface Turn extends ChatMessage {
  id: string;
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

interface Props {
  tools: boolean;
  /** Extra material for the model (computed lazily, once per conversation). */
  context?: () => Promise<string>;
  suggestions?: string[];
  placeholder?: string;
  disabledReason?: string | null;
  onOpenSettings?: () => void;
}

let seq = 0;
const nextId = () => `t${Date.now().toString(36)}${seq++}`;

export function ChatBox({ tools, context, suggestions = [], placeholder, disabledReason, onOpenSettings }: Props) {
  const { t } = useI18n();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [run, setRun] = useState<AiRun | null>(null);
  const contextCache = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [turns]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || run || disabledReason) return;
    setInput("");
    const user: Turn = { id: nextId(), role: "user", content: q };
    const reply: Turn = { id: nextId(), role: "assistant", content: "", tools: [], streaming: true };
    // Failed and empty answers are left out (Claude refuses an empty turn).
    const history = [...turns.filter((x) => !x.error && x.content.trim()), user].map(({ role, content }) => ({ role, content }));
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
      if (context && contextCache.current === null) contextCache.current = await context();
      const r = runAi({
        messages: history,
        tools,
        context: contextCache.current ?? undefined,
        onDelta: (full) => {
          pending = full;
          if (!frame) frame = requestAnimationFrame(flush);
        },
        onTool: (name) => setTurns((ts) => ts.map((x) => (x.id === reply.id ? { ...x, tools: [...(x.tools ?? []), name] } : x))),
      });
      setRun(r);
      const final = await r.promise;
      if (frame) cancelAnimationFrame(frame);
      patch({ content: final, streaming: false, cut: r.stopped() === "length" });
    } catch (e) {
      if (frame) cancelAnimationFrame(frame);
      patch({ error: errorText(e), streaming: false });
    } finally {
      setRun(null);
    }
  };

  return (
    <div className="chatbox">
      <div className="chat-scroll" ref={scroller}>
        {turns.length === 0 && (
          <div className="chat-empty">
            {disabledReason ? (
              <div className="hint-card static">
                {disabledReason}{" "}
                {onOpenSettings && (
                  <button className="link" onClick={onOpenSettings}>
                    {t("ai.openSettings")}
                  </button>
                )}
              </div>
            ) : (
              suggestions.map((s) => (
                <button key={s} className="chat-suggestion" onClick={() => send(s)}>
                  {s}
                </button>
              ))
            )}
          </div>
        )}
        {turns.map((m) => (
          <div key={m.id} className={`chat-turn ${m.role}`}>
            {m.tools && m.tools.length > 0 && (
              <div className="chat-tools">
                {m.tools.map((name, i) => (
                  <span key={i} className="chip">
                    <Wrench size={11} /> {TOOL_LABEL[name] ? t(TOOL_LABEL[name]) : name}
                  </span>
                ))}
              </div>
            )}
            {m.role === "user" ? (
              <div className="chat-bubble">{m.content}</div>
            ) : m.error ? (
              <div className="banner error pre">{m.error}</div>
            ) : m.streaming ? (
              <div className="chat-answer streaming">
                {m.content || (
                  <span className="muted">
                    <Loader2 size={13} className="spin" /> {t("ai.thinking")}
                  </span>
                )}
              </div>
            ) : (
              <div className="chat-answer">
                <ErrorBoundary name="chat-answer" fallback={() => <div className="chat-answer-plain">{m.content}</div>}>
                  <MarkdownEditor docKey={m.id} value={m.content} readOnly toolbar={false} className="compact" />
                </ErrorBoundary>
                <button className="icon-btn chat-copy" title={t("common.copy")} onClick={() => navigator.clipboard?.writeText(m.content)}>
                  <Copy size={13} />
                </button>
                {m.cut && (
                  <div className="chat-cut muted small">
                    {t("ai.cut")}{" "}
                    {!run && m.id === turns[turns.length - 1]?.id && (
                      <button className="link small" onClick={() => void send(t("ai.continueMsg"))}>
                        {t("ai.continue")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="chat-input">
        {turns.length > 0 && !run && (
          <button className="icon-btn" title={t("ai.clear")} onClick={() => (setTurns([]), (contextCache.current = null))}>
            <Trash2 size={15} />
          </button>
        )}
        <textarea
          rows={1}
          value={input}
          disabled={!!disabledReason}
          placeholder={placeholder ?? t("ai.placeholder")}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(input);
            }
          }}
        />
        {run ? (
          <button className="icon-btn send" title={t("ai.stop")} onClick={() => run.cancel()}>
            <Square size={14} />
          </button>
        ) : (
          <button className="icon-btn send" title={t("mail.send")} onClick={() => send(input)} disabled={!input.trim() || !!disabledReason}>
            <ArrowUp size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
