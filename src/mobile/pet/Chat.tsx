// A chat with the pet, through the assistant's service (the "pet" model) exactly as on the
// computer: its harness adds who it is, how it is doing and what it remembers; what it decides
// to remember comes back as hidden tags and goes into its memory (pet/memory.json, synced).
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { runAi, type AiRun } from "../../lib/ai";
import { errorText } from "../../lib/api";
import { useI18n } from "../../i18n";
import { chatted } from "../../lib/pet/engine";
import { forget, loadChat, loadMemory, parseReply, recall, remember, saveChat, saveMemory, type ChatLine } from "../../lib/pet/memory";
import { petSystem, userTurn } from "../../lib/pet/brain";
import type { Act } from "../../components/pet/PetSprite";
import { useM } from "../context";
import { useNav } from "../nav";
import { Btn, Card, Empty, Loading, Page } from "../ui";
import { AiSettingsPage, useAiReady } from "../assistant/ai";
import { Sprite, useRun, useThePet } from "./shared";

const EMOTE_ACT: Record<string, Act> = { happy: "happy", sad: "sad", wave: "wave", eat: "eat", sleep: "sleep", play: "play", shy: "wave", think: "read", surprised: "happy" };
// The same counters as the computer's pet chat (per device).
const USAGE_KEY = "kero.pet.usage";
const DAILY_LIMIT_KEY = "kero.pet.dailyLimit";

function usage(): { date: string; n: number } {
  const today = new Date().toDateString();
  try {
    const v = JSON.parse(localStorage.getItem(USAGE_KEY) || "null") as { date?: string; n?: number } | null;
    if (v && v.date === today && typeof v.n === "number") return { date: today, n: v.n };
  } catch {
    /* ignore */
  }
  return { date: today, n: 0 };
}

function dailyLimit(): number {
  try {
    const n = Number(localStorage.getItem(DAILY_LIMIT_KEY));
    return n > 0 ? n : 80;
  } catch {
    return 80;
  }
}

export function ChatPage() {
  const { t, lang } = useI18n();
  const nav = useNav();
  const m = useM();
  const pet = useThePet();
  const { act, play } = useRun(pet);
  const hasAi = useAiReady();
  const [lines, setLines] = useState<ChatLine[] | null>(null);
  const [input, setInput] = useState("");
  const [run, setRun] = useState<AiRun | null>(null);
  const [stream, setStream] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const runRef = useRef<AiRun | null>(null);
  runRef.current = run;

  useEffect(() => {
    void loadChat().then(setLines);
    // Leaving the page stops a reply that is still coming.
    return () => runRef.current?.cancel();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lines, stream, run]);

  const title = pet.profile?.name || t("pet.noName");
  if (!pet.loaded || !lines)
    return (
      <Page title={t("pet.chat")}>
        <Loading />
      </Page>
    );
  const s = pet.state;
  const p = pet.profile;
  if (!s || !p)
    return (
      <Page title={t("pet.chat")}>
        <Empty title={t("social.err.noPet")} />
      </Page>
    );

  // Why it can't talk right now, if it can't.
  const blocked = !s.hatched ? t("k.pet.chatEgg") : s.dead ? t("pet.err.dead") : s.away ? t("pet.err.away") : !hasAi ? t("pet.chatNoAi") : !m.info.license.pro ? t("k.pet.chatPro") : "";

  const send = async () => {
    const text = input.trim();
    if (!text || run || blocked) return;
    const u = usage();
    if (u.n >= dailyLimit()) {
      setError(t("k.pet.chatLimit", { n: dailyLimit() }));
      return;
    }
    setInput("");
    setError(null);
    const now = new Date();
    const userLine: ChatLine = { role: "user", content: text, at: now.toISOString() };
    const before = lines;
    setLines([...before, userLine]);
    try {
      const mem = await loadMemory();
      const recent = before
        .slice(-4)
        .map((l) => l.content)
        .join(" ");
      const recalled = recall(mem, `${text} ${recent}`, 10, now).filter((x) => !x.pinned);
      const history = before.slice(-14).map(({ role, content }) => ({ role, content }));
      const r = runAi({
        messages: [...history, { role: "user", content: userTurn(text, s, recalled, now) }],
        tools: true,
        purpose: "pet",
        system: petSystem(p, mem, lang, s),
        onDelta: (full) => setStream(parseReply(full).text),
      });
      setRun(r);
      const raw = await r.promise;
      const parsed = parseReply(raw);
      const reply: ChatLine = { role: "assistant", content: parsed.text || "…", at: new Date().toISOString() };
      const next = [...before, userLine, reply];
      setLines(next);
      void saveChat(next).catch(() => {});
      try {
        localStorage.setItem(USAGE_KEY, JSON.stringify({ date: u.date, n: u.n + 1 }));
      } catch {
        /* ignore */
      }
      if (parsed.remember.length || parsed.forget.length) {
        let store = remember(mem, parsed.remember);
        for (const f of parsed.forget) store = forget(store, f);
        await saveMemory(store);
      }
      // A chat makes it a little happier and closer.
      void pet.act((st) => chatted(st)).catch(() => {});
      const emote = parsed.emote ? EMOTE_ACT[parsed.emote] : undefined;
      if (emote) play(emote, 2600);
    } catch (e) {
      setError(errorText(e));
      setLines(before);
      setInput(text);
    } finally {
      setStream("");
      setRun(null);
    }
  };

  const composer = (
    <>
      <input
        className="k-pet-chat-input"
        value={input}
        placeholder={t("pet.chatPh")}
        enterKeyHint="send"
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      {run ? (
        <button className="k-pet-send" aria-label={t("ai.stop")} onClick={() => run.cancel()}>
          <Square size={15} />
        </button>
      ) : (
        <button className="k-pet-send" aria-label={t("social.send")} disabled={!input.trim()} onClick={() => void send()}>
          <ArrowUp size={19} />
        </button>
      )}
    </>
  );

  return (
    <Page title={title} footer={blocked ? undefined : composer}>
      <div className="k-pet-stage small">
        <Sprite pet={pet} size={120} act={run ? "talk" : act} />
      </div>
      {blocked ? (
        <Card>
          <div className="k-mute">{blocked}</div>
          {s.hatched && !s.dead && !s.away && !hasAi && (
            <div className="k-pet-btns">
              <Btn onClick={() => nav.push(() => <AiSettingsPage />)}>{t("k.pet.aiSetup")}</Btn>
            </div>
          )}
        </Card>
      ) : (
        lines.length === 0 && !run && <p className="k-pet-hello">{t("pet.chatHello", { name: title })}</p>
      )}
      <div className="k-pet-chat">
        {lines.slice(-30).map((l, i) => (
          <div key={i} className={`k-pet-line ${l.role}`}>
            {l.content}
          </div>
        ))}
        {run && <div className="k-pet-line assistant">{stream || "…"}</div>}
      </div>
      {error && <div className="k-banner warn pre">{error}</div>}
      <div ref={end} />
    </Page>
  );
}
