import { api } from "./api";
import type { ChatMessage } from "./types";

export interface AiRun {
  promise: Promise<string>;
  cancel: () => void;
}

interface Options {
  messages: ChatMessage[];
  tools?: boolean;
  context?: string;
  onDelta?: (fullText: string, delta: string) => void;
  onTool?: (name: string, args: Record<string, unknown>) => void;
}

/** Start an AI request; streamed text arrives through onDelta. */
export function runAi({ messages, tools = false, context, onDelta, onTool }: Options): AiRun {
  const requestId = `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let text = "";
  const unsubs: Promise<() => void>[] = [
    api.onAiStream((e) => {
      if (e.id !== requestId) return;
      text += e.delta;
      onDelta?.(text, e.delta);
    }),
    api.onAiTool((e) => {
      if (e.id === requestId) onTool?.(e.name, e.args);
    }),
  ];
  const promise = Promise.all(unsubs)
    .then(() => api.aiChat({ requestId, messages, tools, context }))
    .finally(() => unsubs.forEach((u) => u.then((f) => f())));
  return { promise, cancel: () => void api.aiCancel(requestId) };
}

/** Pull the first JSON array out of a model reply (tolerates ```json fences). */
export function extractJsonArray<T>(text: string): T[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
