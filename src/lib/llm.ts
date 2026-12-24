export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type LlmMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

/** retryAfterMs: how long this model needs before another try, or null when retrying cannot help. */
export class LlmError extends Error {
  constructor(message: string, readonly retryAfterMs: number | null) {
    super(message);
  }
}

const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const DEFAULT_FALLBACK_MODELS = "openai/gpt-oss-20b,qwen/qwen3.8-27b";
const CALL_TIMEOUT_MS = 30_000;
const MIN_CALL_MS = 2_000;
const MAX_ATTEMPTS = 4;
const BACKOFF_MS = 1_500;
const RETIRED_MS = 3_600_000;

export const llmConfigured = () => Boolean(process.env.GROQ_API_KEY);

async function callModel(model: string, messages: LlmMessage[], tools: unknown[], timeoutMs: number) {
  let response: Response;
  try {
    response = await fetch(`${(process.env.GROQ_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({ model, messages, tools, tool_choice: "auto", temperature: 0.2, max_completion_tokens: 2048 }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new LlmError(timedOut ? "The model timed out" : "The model could not be reached", BACKOFF_MS);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    console.error(`[llm] ${model} returned ${response.status}: ${text.slice(0, 500)}`);
    // Groq answers 400 when the model writes a malformed tool call. Asking again usually works.
    if (response.status === 400 && text.includes("tool_use_failed")) throw new LlmError("The model produced an invalid tool call", 0);
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      throw new LlmError("The model's rate limit was reached", seconds > 0 ? seconds * 1000 : BACKOFF_MS);
    }
    // Groq retires models often. Set a missing one aside so the others carry on.
    if (response.status === 404 || text.includes("model_decommissioned")) throw new LlmError("The model is no longer available", RETIRED_MS);
    throw new LlmError(`The model returned HTTP ${response.status}`, response.status >= 500 ? BACKOFF_MS : null);
  }

  const body = await response.json().catch(() => null);
  const message = body?.choices?.[0]?.message;
  if (!message) throw new LlmError("The model returned an unreadable response", BACKOFF_MS);
  return {
    content: typeof message.content === "string" ? message.content : null,
    toolCalls: (Array.isArray(message.tool_calls) ? message.tool_calls : []) as ToolCall[],
  };
}

/** When each model may be used again. Groq counts rate limits per model, for all requests together. */
const readyAt = new Map<string, number>();

function modelList(): string[] {
  const fallbacks = process.env.GROQ_FALLBACK_MODELS ?? DEFAULT_FALLBACK_MODELS;
  return [process.env.GROQ_MODEL || DEFAULT_MODEL, ...fallbacks.split(",").map((m) => m.trim()).filter(Boolean)];
}

/** One completion. Temporary failures are retried on the first model that is available, in order of preference. */
export async function complete(messages: LlmMessage[], tools: unknown[], deadline: number) {
  if (!llmConfigured()) throw new LlmError("GROQ_API_KEY is not configured", null);
  const models = modelList();

  for (let attempt = 1; ; attempt++) {
    const now = Date.now();
    const ready = (model: string) => Math.max(readyAt.get(model) ?? 0, now);
    const model = models.reduce((best, next) => (ready(next) < ready(best) ? next : best));
    const wait = ready(model) - now;
    if (now + wait + MIN_CALL_MS > deadline) throw new LlmError("Every Groq model is rate limited or unavailable right now", null);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await callModel(model, messages, tools, Math.min(CALL_TIMEOUT_MS, deadline - Date.now()));
    } catch (error) {
      if (!(error instanceof LlmError) || error.retryAfterMs === null || attempt === MAX_ATTEMPTS) throw error;
      readyAt.set(model, Date.now() + error.retryAfterMs);
    }
  }
}
