// Server-only LLM layer: one generateJSON() that tries providers and models in order.
// Providers: OpenRouter (OpenAI-compatible Chat Completions) and Gemini (@google/genai).
import { GoogleGenAI, ApiError } from "@google/genai";
import { createLimiter } from "./limiter";
import { ServiceError, kindFromStatus, type Service } from "./errors";

type Provider = "openrouter" | "gemini";

const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";
const GEMINI_DEFAULT_FALLBACKS = "gemini-3.7-flash,gemini-3.5-flash-lite";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_DEFAULT_MODEL = "baidu/ernie-5.5-flash-preview:free";
const OPENROUTER_DEFAULT_FALLBACKS = "nvidia/nemotron-3.5-super-vl:free,google/gemma-4-31b-it:free,anthropic/claude-haiku-5.5";
const OPENROUTER_TIMEOUT_MS = 90_000;

/** Max 4 LLM calls in flight, across providers. */
const llmLimit = createLimiter(4);

// Provider+model pairs that just returned "overloaded" are skipped for 2 minutes.
const BUSY_MS = 2 * 60 * 1000;
const busyUntil = new Map<string, number>();

const hasKey = (v: string | undefined) => !!v && !v.startsWith("your_");
const list = (v: string | undefined, fallback: string) =>
  (v ?? fallback).split(",").map((s) => s.trim()).filter(Boolean);

/**
 * Provider order. LLM_PROVIDERS (e.g. "openrouter,gemini") wins; otherwise every provider
 * with a key, OpenRouter first.
 */
function providers(): Provider[] {
  const configured = list(process.env.LLM_PROVIDERS, "openrouter,gemini").filter(
    (p): p is Provider => p === "openrouter" || p === "gemini",
  );
  const usable = configured.filter((p) =>
    p === "openrouter" ? hasKey(process.env.OPENROUTER_API_KEY) : hasKey(process.env.GEMINI_API_KEY),
  );
  if (!usable.length) {
    throw new ServiceError("AI", "config", "No AI key found. Add OPENROUTER_API_KEY or GEMINI_API_KEY to .env.local and restart the server.");
  }
  return usable;
}

function models(p: Provider): string[] {
  const chain =
    p === "openrouter"
      ? [process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL, ...list(process.env.OPENROUTER_FALLBACK_MODELS, OPENROUTER_DEFAULT_FALLBACKS)]
      : [process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL, ...list(process.env.GEMINI_FALLBACK_MODELS, GEMINI_DEFAULT_FALLBACKS)];
  return [...new Set(chain)];
}

// ---------------------------------------------------------------- Gemini

let gemini: GoogleGenAI | null = null;
async function callGemini(model: string, prompt: string): Promise<string> {
  // Keep SDK retries short (default is 5 attempts with up to 60s waits); we fall back instead.
  gemini ??= new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!,
    httpOptions: { retryOptions: { attempts: 2, initialDelay: 1, maxDelay: 4 } },
  });
  try {
    const res = await gemini.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: "application/json", temperature: 0.2 },
    });
    return res.text ?? "";
  } catch (err) {
    if (err instanceof ApiError) {
      // An invalid key comes back as 400 "API key not valid".
      throw new ServiceError("Gemini", /api key/i.test(err.message) ? "auth" : statusKind(err.status), err.message.slice(0, 300), err.status);
    }
    throw new ServiceError("Gemini", "network", (err as Error)?.message || "Gemini call failed");
  }
}

// ---------------------------------------------------------------- OpenRouter

async function callOpenRouter(model: string, prompt: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "X-OpenRouter-Title": "Opportunity Radar",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "You reply with valid JSON only. No markdown, no commentary." },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new ServiceError("OpenRouter", "network", timedOut ? "OpenRouter request timed out" : "Network error reaching OpenRouter");
  }
  const body = await res.text();
  if (!res.ok) {
    throw new ServiceError("OpenRouter", statusKind(res.status), `HTTP ${res.status}: ${body.slice(0, 300)}`, res.status);
  }
  let data: { choices?: { message?: { content?: string | null } }[]; error?: { code?: number; message?: string } };
  try {
    data = JSON.parse(body);
  } catch {
    throw new ServiceError("OpenRouter", "other", "OpenRouter returned a non-JSON response");
  }
  // OpenRouter can return 200 with an error object (e.g. upstream provider failure).
  if (data.error) {
    const code = Number(data.error.code) || 502;
    throw new ServiceError("OpenRouter", statusKind(code), data.error.message?.slice(0, 300) || "OpenRouter error", code);
  }
  return data.choices?.[0]?.message?.content ?? "";
}

// ---------------------------------------------------------------- shared

function statusKind(status: number) {
  const k = kindFromStatus(status);
  if (k === "credits") return "credits" as const;
  if (status >= 500 || status === 408) return "busy" as const;
  return k;
}

/** Errors worth trying the next model or provider for. */
const shouldFallBack = (e: ServiceError) =>
  e.kind === "busy" || e.kind === "rate" || e.kind === "network" || e.kind === "credits" || e.status === 404 || e.status === 400 || e.kind === "other";

function parseJSON<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const m = cleaned.match(/[\[{][\s\S]*[\]}]/);
    if (m) return JSON.parse(m[0]) as T;
    throw new Error("not JSON");
  }
}

/**
 * Generate JSON from a prompt. Tries each provider and model in order, skipping ones that
 * were overloaded in the last 2 minutes. A rejected key skips the rest of that provider.
 * Throws the most actionable error if everything fails.
 */
export async function generateJSON<T>(prompt: string): Promise<T> {
  const attempts: { provider: Provider; model: string }[] = [];
  for (const p of providers()) for (const m of models(p)) attempts.push({ provider: p, model: m });

  const now = Date.now();
  const fresh = attempts.filter((a) => (busyUntil.get(`${a.provider}:${a.model}`) ?? 0) <= now);
  const order = fresh.length ? fresh : attempts;

  const errors: ServiceError[] = [];
  const badKey = new Set<Provider>();
  const isBusy = (tag: string) => (busyUntil.get(tag) ?? 0) > Date.now();
  for (const [idx, { provider, model }] of order.entries()) {
    if (badKey.has(provider)) continue;
    const tag = `${provider}:${model}`;
    try {
      const text = await llmLimit(() => {
        // Parallel calls queue here; if another call marked this model busy while we waited,
        // skip straight to the next model instead of hitting the rate limit again.
        const laterFresh = order.slice(idx + 1).some((a) => !badKey.has(a.provider) && !isBusy(`${a.provider}:${a.model}`));
        if (isBusy(tag) && laterFresh) return Promise.resolve(SKIP);
        return provider === "openrouter" ? callOpenRouter(model, prompt) : callGemini(model, prompt);
      });
      if (text === SKIP) continue;
      if (!text) throw new ServiceError(svc(provider), "other", "empty response");
      if (process.env.LLM_DEBUG) console.log(`[llm] raw from ${tag}: ${text.slice(0, 1500)}`);
      let out: T;
      try {
        out = parseJSON<T>(text);
      } catch {
        throw new ServiceError(svc(provider), "other", "response was not valid JSON");
      }
      if (errors.length) console.log(`[llm] answered by ${tag} after ${errors.length} fallback(s)`);
      return out;
    } catch (err) {
      const e = err instanceof ServiceError ? err : new ServiceError(svc(provider), "other", (err as Error)?.message || "call failed");
      console.error(`[llm] ${tag}: ${e.kind} error (${e.status ?? "-"}): ${e.message.slice(0, 160)}`);
      errors.push(e);
      if (e.kind === "busy" || e.kind === "rate") busyUntil.set(tag, Date.now() + BUSY_MS);
      if (e.kind === "auth") badKey.add(provider);
      else if (!shouldFallBack(e)) throw e;
      console.warn(`[llm] falling back from ${tag}`);
    }
  }
  throw pickError(errors);
}

const svc = (p: Provider): Service => (p === "openrouter" ? "OpenRouter" : "Gemini");

/** Marker returned instead of calling a model that became busy while the call was queued. */
const SKIP = "\u0000skip";

/** Prefer auth > credits > rate > busy > other, so the user sees the actionable problem. */
function pickError(errors: ServiceError[]): ServiceError {
  const rank = { config: 0, auth: 1, credits: 2, rate: 3, busy: 4, network: 5, other: 6 } as const;
  return [...errors].sort((a, b) => rank[a.kind] - rank[b.kind])[0] ?? new ServiceError("AI", "other", "AI call failed");
}
