// Talking with the pet: a small chat next to it, through the AI assistant's service (the "pet"
// model). The pet's harness adds who it is, how it's doing and what it remembers; what it decides
// to remember comes back as hidden tags and goes into its memory.
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Square, X } from "lucide-react";
import { runAi, type AiRun } from "../lib/ai";
import { errorText } from "../lib/api";
import { useI18n } from "../i18n";
import type { PetProfile, PetState } from "../lib/pet/engine";
import { forget, loadChat, loadMemory, parseReply, recall, remember, saveChat, saveMemory, type ChatLine } from "../lib/pet/memory";
import { petSystem, userTurn } from "../lib/pet/brain";
import type { Act } from "../components/pet/PetSprite";

const EMOTE_ACT: Record<string, Act> = { happy: "happy", sad: "sad", wave: "wave", eat: "eat", sleep: "sleep", play: "play", shy: "wave", think: "read", surprised: "happy" };
const USAGE_KEY = "kero.pet.usage";
export const DAILY_LIMIT_KEY = "kero.pet.dailyLimit";

function usage(): { date: string; n: number } {
  const today = new Date().toDateString();
  try {
    const v = JSON.parse(localStorage.getItem(USAGE_KEY) || "null");
    if (v && v.date === today) return v;
  } catch {
    /* ignore */
  }
  return { date: today, n: 0 };
}
export function dailyLimit(): number {
  try {
    const n = Number(localStorage.getItem(DAILY_LIMIT_KEY));
    return n > 0 ? n : 80;
  } catch {
    return 80;
  }
}

export function PetChat({
  profile,
  state,
  aiReady,
  onClose,
  onAct,
  onTalking,
  onChatted,
  onOpenSettings,
}: {
  profile: PetProfile;
  state: PetState;
  aiReady: boolean;
  onClose: () => void;
  onAct: (a: Act) => void;
  onTalking: (on: boolean) => void;
  onChatted: () => void;
  onOpenSettings: () => void;
}) {
  const { t, lang } = useI18n();
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [input, setInput] = useState("");
  const [run, setRun] = useState<AiRun | null>(null);
  const [stream, setStream] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    void loadChat().then(setLines);
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }, []);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [lines, stream]);

  const send = async () => {
    const text = input.trim();
    if (!text || run) return;
    const u = usage();
    if (u.n >= dailyLimit()) {
      setError(t("pet.chatLimit", { n: dailyLimit() }));
      return;
    }
    setInput("");
    setError(null);
    const now = new Date();
    const userLine: ChatLine = { role: "user", content: text, at: now.toISOString() };
    const before = lines;
    setLines([...before, userLine]);
    onTalking(true);
    try {
      const mem = await loadMemory();
      const recent = before.slice(-4).map((l) => l.content).join(" ");
      const recalled = recall(mem, `${text} ${recent}`, 10, now).filter((m) => !m.pinned);
      const history = before.slice(-14).map(({ role, content }) => ({ role, content }));
      const r = runAi({
        messages: [...history, { role: "user", content: userTurn(text, state, recalled, now) }],
        tools: true,
        purpose: "pet",
        system: petSystem(profile, mem, lang, state),
        onDelta: (full) => setStream(parseReply(full).text),
      });
      setRun(r);
      const raw = await r.promise;
      const p = parseReply(raw);
      const reply: ChatLine = { role: "assistant", content: p.text || "…", at: new Date().toISOString() };
      const next = [...before, userLine, reply];
      setLines(next);
      void saveChat(next);
      try {
        localStorage.setItem(USAGE_KEY, JSON.stringify({ date: u.date, n: u.n + 1 }));
      } catch {
        /* ignore */
      }
      if (p.remember.length || p.forget.length) {
        let m = remember(mem, p.remember);
        for (const f of p.forget) m = forget(m, f);
        await saveMemory(m);
      }
      onChatted();
      if (p.emote && EMOTE_ACT[p.emote]) onAct(EMOTE_ACT[p.emote]);
    } catch (e) {
      setError(errorText(e));
      setLines(before);
      setInput(text);
    } finally {
      setStream("");
      setRun(null);
      onTalking(false);
    }
  };

  return (
    <div className="pet-chat">
      <div className="pet-menu-head">
        <b>💬 {profile.name || t("pet.noName")}</b>
        <span className="spacer" />
        <button className="pet-back" title={t("common.close")} onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      {!aiReady ? (
        <p className="small muted">
          {t("pet.chatNoAi")}{" "}
          <button className="link small" onClick={onOpenSettings}>
            {t("ai.openSettings")}
          </button>
        </p>
      ) : (
        <>
          <div className="pet-chat-list" ref={scroller}>
            {lines.length === 0 && !stream && <p className="small muted">{t("pet.chatHello", { name: profile.name || t("pet.noName") })}</p>}
            {lines.slice(-12).map((l, i) => (
              <div key={i} className={`pet-line ${l.role}`}>
                {l.content}
              </div>
            ))}
            {run && <div className="pet-line assistant">{stream || <Loader2 size={13} className="spin" />}</div>}
          </div>
          {error && <div className="pet-chat-error small">{error}</div>}
          <div className="pet-chat-input">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              placeholder={t("pet.chatPh")}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
                if (e.key === "Escape") onClose();
              }}
            />
            {run ? (
              <button className="pet-send" title={t("ai.stop")} onClick={() => run.cancel()}>
                <Square size={12} />
              </button>
            ) : (
              <button className="pet-send" disabled={!input.trim()} onClick={() => void send()}>
                <ArrowUp size={14} />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
