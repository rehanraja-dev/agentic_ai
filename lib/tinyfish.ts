// Server-only TinyFish client (Search + Fetch) using the raw REST endpoints.
// Docs: https://docs.tinyfish.ai/search-api/reference  https://docs.tinyfish.ai/fetch-api
import { createLimiter, sleep } from "./limiter";
import { ServiceError, kindFromStatus } from "./errors";

const SEARCH_URL = "https://api.search.tinyfish.ai";
const FETCH_URL = "https://api.fetch.tinyfish.ai";
const SEARCH_TIMEOUT_MS = 15_000;
const FETCH_TIMEOUT_MS = 150_000;
const FETCH_BATCH = 10;
const CACHE_TTL_MS = 30 * 60 * 1000;

// Max 4 TinyFish calls in flight (the API allows 30 requests/minute per key).
const limit = createLimiter(4);

function apiKey(): string {
  const key = process.env.TINYFISH_API_KEY;
  if (!key || key.startsWith("your_")) {
    throw new ServiceError("TinyFish", "config", "TINYFISH_API_KEY is missing. Add it to .env.local and restart the server.");
  }
  return key;
}

/** One HTTP call with timeout, a single retry on 429 after 3 seconds, and typed errors. */
async function tfRequest<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const key = apiKey();
  return limit(async () => {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          ...init,
          headers: { "X-API-Key": key, "Content-Type": "application/json", ...(init.headers || {}) },
          signal: AbortSignal.timeout(timeoutMs),
          cache: "no-store",
        });
      } catch (err) {
        const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        throw new ServiceError("TinyFish", "network", timedOut ? "TinyFish request timed out" : "Network error reaching TinyFish");
      }
      if (res.status === 429 && attempt === 0) {
        console.warn("[tinyfish] 429 rate limited, retrying in 3s:", url.split("?")[0]);
        await sleep(3000);
        continue;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.error(`[tinyfish] HTTP ${res.status} from ${url.split("?")[0]}: ${body.slice(0, 300)}`);
        if (res.status === 401) {
          console.error(
            `[tinyfish] key in use ends in "…${key.slice(-4)}". Shell variables override .env.local: ` +
              `if this is an old key, run "unset TINYFISH_API_KEY" (or fix ~/.zshrc) and restart npm run dev.`,
          );
        }
        throw new ServiceError("TinyFish", kindFromStatus(res.status), `TinyFish HTTP ${res.status}`, res.status);
      }
      return (await res.json()) as T;
    }
  });
}

// ---------------------------------------------------------------- Search

export interface SearchResult {
  position: number;
  title: string;
  snippet: string;
  url: string;
  site_name?: string;
  date?: string;
}

export interface SearchParams {
  query: string;
  location?: string;
  language?: string;
  after_date?: string;
  include_domains?: string[]; // sent as a comma-separated list
  exclude_domains?: string[];
  purpose?: string;
}

let loggedFirstSearch = false;

export async function search(p: SearchParams): Promise<SearchResult[]> {
  const qs = new URLSearchParams({ query: p.query });
  if (p.location) qs.set("location", p.location);
  if (p.language) qs.set("language", p.language);
  if (p.after_date) qs.set("after_date", p.after_date);
  if (p.include_domains?.length) qs.set("include_domains", p.include_domains.join(","));
  if (p.exclude_domains?.length) qs.set("exclude_domains", p.exclude_domains.join(","));
  if (p.purpose) qs.set("purpose", p.purpose.slice(0, 2000));

  const data = await tfRequest<{ results?: SearchResult[] }>(`${SEARCH_URL}?${qs}`, { method: "GET" }, SEARCH_TIMEOUT_MS);
  if (!loggedFirstSearch) {
    loggedFirstSearch = true;
    console.log("[tinyfish] raw response of first search call:", JSON.stringify(data).slice(0, 2000));
  }
  return Array.isArray(data.results) ? data.results : [];
}

// ---------------------------------------------------------------- Fetch

export interface FetchedPage {
  url: string; // the URL we asked for
  title: string | null;
  text: string;
}

export type FetchOutcome = { ok: true; page: FetchedPage } | { ok: false; url: string; error: string };

interface FetchApiResponse {
  results?: { url: string; final_url?: string; title?: string | null; text?: string }[];
  errors?: { url: string; error?: string; code?: string; message?: string }[];
}

const cache = new Map<string, { page: FetchedPage; expires: number }>();

const norm = (u: string) => u.replace(/\/+$/, "").toLowerCase();

/**
 * Fetch clean page text for many URLs, in batches of 10, with a 30-minute in-memory cache.
 * Failed URLs come back as { ok: false } and never throw. Fatal API errors
 * (bad key, no credits) do throw so the caller can stop and explain.
 */
export async function fetchPages(urls: string[]): Promise<Map<string, FetchOutcome>> {
  const out = new Map<string, FetchOutcome>();
  const todo: string[] = [];
  const now = Date.now();

  for (const url of [...new Set(urls)]) {
    const hit = cache.get(url);
    if (hit && hit.expires > now) {
      console.log(`[tinyfish] cache hit ${url}`);
      out.set(url, { ok: true, page: hit.page });
    } else {
      todo.push(url);
    }
  }

  const batches: string[][] = [];
  for (let i = 0; i < todo.length; i += FETCH_BATCH) batches.push(todo.slice(i, i + FETCH_BATCH));

  await Promise.all(
    batches.map(async (batch) => {
      let data: FetchApiResponse;
      try {
        data = await tfRequest<FetchApiResponse>(FETCH_URL, { method: "POST", body: JSON.stringify({ urls: batch, format: "markdown" }) }, FETCH_TIMEOUT_MS);
      } catch (err) {
        if (err instanceof ServiceError && ["auth", "credits", "config"].includes(err.kind)) throw err;
        console.error(`[tinyfish] fetch batch failed (${batch.length} urls):`, (err as Error).message);
        for (const url of batch) out.set(url, { ok: false, url, error: (err as Error).message });
        return;
      }

      const byUrl = new Map<string, NonNullable<FetchApiResponse["results"]>[number]>();
      for (const r of data.results || []) {
        byUrl.set(norm(r.url), r);
        if (r.final_url) byUrl.set(norm(r.final_url), r);
      }
      const errByUrl = new Map((data.errors || []).map((e) => [norm(e.url), e]));

      for (const url of batch) {
        const r = byUrl.get(norm(url));
        if (r && typeof r.text === "string") {
          const page: FetchedPage = { url, title: r.title ?? null, text: r.text };
          cache.set(url, { page, expires: Date.now() + CACHE_TTL_MS });
          out.set(url, { ok: true, page });
        } else {
          const e = errByUrl.get(norm(url));
          out.set(url, { ok: false, url, error: e?.message || e?.error || e?.code || "no content returned" });
        }
      }
    }),
  );

  return out;
}
