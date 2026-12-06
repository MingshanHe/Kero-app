// The assistant's service on the phone: is one set up, and the page that sets it up.
// Other modules (the pet's chat, generated plugins) use these two.
//
// The key lives in this phone's keychain and is never synced, so the phone has
// its own page for it; the computer's settings are not touched.
import { useState } from "react";
import { Check as CheckIcon } from "lucide-react";
import { useI18n } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { AI_PRESETS } from "../../lib/aiPresets";
import type { AiConfig, AiSettingsInput } from "../../lib/types";
import { useM } from "../context";
import { Btn, Chips, Field, Item, List, Note, Page, Sec, Segmented, Sheet, toast } from "../ui";

/** True when a model and its key are set on this phone. */
export function useAiReady(): boolean {
  const m = useM();
  return m.info.ai.hasKey && !!m.info.ai.model;
}

/** The preset an address belongs to ("custom" when none), as on the computer. */
function presetOf(provider: string, baseUrl: string): string {
  const url = baseUrl.trim().replace(/\/+$/, "");
  const p = AI_PRESETS.find((x) => x.baseUrl === url || (x.id === "anthropic" && /anthropic\.com/.test(url)));
  if (!p) return "custom";
  if (p.id === "anthropic" && provider === "openai") return "custom"; // Claude through the OpenAI-compatible layer
  return p.id;
}

type Busy = "save" | "models" | "test";

/** Settings of the AI service (provider, address, model, key). Push it with nav.push(() => <AiSettingsPage />). */
export function AiSettingsPage() {
  const { t } = useI18n();
  const m = useM();
  // What is saved on this phone. Kept here as well: with the sample data on, m.info is not replaced.
  const [saved, setSaved] = useState<AiConfig>(m.info.ai);
  const [provider, setProvider] = useState<string>(saved.provider || (/anthropic\.com/.test(saved.baseUrl) ? "anthropic" : "openai"));
  const [baseUrl, setBaseUrl] = useState(saved.baseUrl);
  const [preset, setPreset] = useState(() => presetOf(saved.provider, saved.baseUrl));
  const [model, setModel] = useState(saved.model);
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const hasKey = saved.hasKey || !!apiKey.trim();

  const pickPreset = (id: string) => {
    setPreset(id);
    const p = AI_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setProvider(p.provider);
    setBaseUrl(p.baseUrl);
    // Another service: its usual model, unless you typed one of your own.
    if (!model.trim() || AI_PRESETS.some((x) => x.model && x.model === model)) setModel(p.model);
  };

  /** Save the fields of this page. Everything else of the service (the pet's and the avatar
   *  painter's models, the two switches) is sent back as it is, so nothing is wiped. */
  const save = async () => {
    // A new key starts sending personal content to a third-party AI service: ask first (App
    // Review guideline 5.1.2(i)).
    if (apiKey.trim()) {
      let service = baseUrl.trim();
      try {
        service = new URL(service).host || service;
      } catch {
        // Not a full address: show it as typed.
      }
      if (!(await api.confirm(t("k.assistant.consent", { service: service || provider })))) throw new Error(t("k.assistant.consentNo"));
    }
    const input: AiSettingsInput = {
      provider,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      petModel: saved.petModel ?? "",
      avatarModel: saved.avatarModel ?? "",
      allowGoogle: saved.allowGoogle,
      autoBrief: saved.autoBrief,
      // null keeps the stored key.
      apiKey: apiKey.trim() ? apiKey.trim() : null,
    };
    const next = await api.aiSetConfig(input);
    setSaved(next.ai);
    setBaseUrl(next.ai.baseUrl);
    setApiKey("");
    if (!m.sample) m.setInfo(next);
  };

  const run = async (what: Busy, fn: () => Promise<void>) => {
    setBusy(what);
    setResult(null);
    try {
      await fn();
    } catch (e) {
      setResult({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const onSave = () =>
    run("save", async () => {
      await save();
      toast(t("save.saved"));
    });

  // The list comes from the saved address and key, so save first.
  const onModels = () =>
    run("models", async () => {
      await save();
      const list = await api.aiModels();
      if (list.length) setModels(list);
      else toast(t("k.assistant.noModels"));
    });

  const onTest = () =>
    run("test", async () => {
      await save();
      const reply = await api.aiChat({
        requestId: `ai-test-${Date.now().toString(36)}`,
        messages: [{ role: "user", content: "OK?" }],
        tools: false,
        system: "This is a connection test. Reply with the single word OK.",
      });
      setResult({ ok: true, text: t("k.assistant.testOk", { reply: reply.trim().slice(0, 60) }) });
    });

  return (
    <Page
      title={t("k.assistant.service")}
      footer={
        <Btn kind="fill" busy={busy === "save"} disabled={!!busy} onClick={() => void onSave()}>
          {t("m.save")}
        </Btn>
      }
    >
      <Sec title={t("k.assistant.provider")}>
        <Chips value={preset} options={[...AI_PRESETS.map((p) => ({ id: p.id, label: p.label })), { id: "custom", label: t("ai.custom") }]} onChange={pickPreset} />
        <div className="k-card flush">
          {preset === "custom" && (
            <div className="k-field stack">
              <span className="k-field-label">{t("ai.kind")}</span>
              <Segmented
                value={provider === "anthropic" ? "anthropic" : "openai"}
                options={[
                  { id: "openai", label: t("ai.kind.openai") },
                  { id: "anthropic", label: t("ai.kind.anthropic") },
                ]}
                onChange={(v) => setProvider(v)}
              />
            </div>
          )}
          <Field label={t("ai.baseUrl")} stack>
            <input
              value={baseUrl}
              onChange={(e) => {
                setBaseUrl(e.target.value);
                setPreset(presetOf(provider, e.target.value));
              }}
              placeholder={provider === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com/v1"}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </Field>
          <Field label="API Key" stack>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={saved.hasKey ? t("k.assistant.keySaved") : "sk-…"} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </Field>
          <Field label={t("ai.model")} stack>
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={AI_PRESETS.find((p) => p.id === preset)?.model || t("k.assistant.modelPh")} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </Field>
          <Item tone="tint" title={busy === "models" ? t("k.assistant.fetching") : t("k.assistant.fetchModels")} onClick={busy || !hasKey ? undefined : () => void onModels()} />
        </div>
        <Note>{t("k.assistant.keyNote")}</Note>
      </Sec>

      <Sec>
        <Btn kind="soft" wide busy={busy === "test"} disabled={!!busy || !hasKey || !model.trim()} onClick={() => void onTest()}>
          {t("k.assistant.test")}
        </Btn>
        {result && <div className={`k-banner pre${result.ok ? "" : " warn"}`}>{result.text}</div>}
      </Sec>

      {models && (
        <Sheet title={t("k.assistant.pickModel")} onClose={() => setModels(null)}>
          <List>
            {models.map((id) => (
              <Item
                key={id}
                title={id}
                trail={id === model ? <CheckIcon size={17} /> : undefined}
                onClick={() => {
                  setModel(id);
                  setModels(null);
                }}
              />
            ))}
          </List>
        </Sheet>
      )}
    </Page>
  );
}
