# Opportunity Radar

Opportunity Radar helps Indian college students find **currently open** internships, hackathons,
competitions, scholarships, fellowships and open-source programs that match their profile.

You describe what you want and who you are. The app then:

1. **Understands you** with Gemini: categories, keywords, skills, level, location, and 5 search queries.
   The extracted keywords appear as chips so you can see what the AI understood.
2. **Searches trusted sites** with TinyFish Search (India, English, last 60 days), restricted to the
   domains of 20 trusted sources, plus one open-web search that excludes social media.
3. **Reads pages** with TinyFish Fetch: every source listing page in your categories, plus the 8 most
   promising search results picked by Gemini (listicles, news recaps and results pages are rejected).
4. **Matches**: Gemini extracts only real, currently open opportunities from each page, never guesses
   deadlines, and scores each one against your profile (fit 1-10).
5. **Validates in code**: expired items are dropped (never shown as a fallback), duplicates are merged,
   and results are sorted by fit, then nearest deadline (max 30).

Progress streams live to the browser with Server-Sent Events. All TinyFish and Gemini calls run in
server-side code (`app/api/radar/route.ts` and `lib/`), so your API keys never reach the browser.

## Tech stack

- Next.js (App Router) + TypeScript + Tailwind CSS
- TinyFish Search and Fetch REST APIs (`lib/tinyfish.ts`)
- AI with JSON output through OpenRouter and/or Gemini (`@google/genai`), with automatic
  fallback between models and providers (`lib/llm.ts`)

## Setup in 4 steps

1. **Install**

   ```bash
   npm install
   ```

2. **Add your keys to `.env.local`** (copy from `.env.example` if it does not exist yet):

   ```bash
   TINYFISH_API_KEY=...        # required: https://agent.tinyfish.ai/api-keys
   OPENROUTER_API_KEY=...      # at least one AI key: https://openrouter.ai/keys
   GEMINI_API_KEY=...          # and/or https://aistudio.google.com/apikey
   ```

   See `.env.example` for the model settings.

   > Shell variables override `.env.local`. If you also export `TINYFISH_API_KEY` in
   > `~/.zshrc`, keep both values the same, or run `unset TINYFISH_API_KEY` before `npm run dev`.

3. **Check which sources work**

   ```bash
   npm run test:sources
   ```

   This fetches all 20 source URLs with TinyFish Fetch and prints a table with the status
   (ok / thin / failed), the number of characters returned, and the first 120 characters of text.

4. **Run the app**

   ```bash
   npm run dev
   ```

   Open http://localhost:3000.

## Adding or removing sources

All sources live in [`config/sources.ts`](config/sources.ts). Each entry looks like this:

```ts
{ name: "Devfolio", url: "https://devfolio.co/hackathons", domain: "devfolio.co", category: "Hackathons" }
```

- `url` is the listing page that is fetched for every search in that category.
- `domain` restricts TinyFish Search (`include_domains`) and attributes fetched pages to the source.
- `category` must be one of: Internships, Hackathons, Competitions, Scholarships, Fellowships, Open Source.
- `jsHeavy: true` marks pages that render most of their content with JavaScript.

To remove a source, delete its line. To add one, add a line and run `npm run test:sources` to check
that Fetch returns useful text. The Sources panel in the UI updates automatically.

## Student features

- **Early matches**: cards appear as each page is read, before the final ranking.
- **My list**: bookmark any card and track it as Saved, Applied, Interviewing, Selected or Rejected.
  Stored in the browser's localStorage, so no account is needed (and it stays on that device).
- **Calendar reminder**: the calendar button downloads an `.ics` event on the deadline, with
  reminders 3 days and 1 day before. Works with Google Calendar, Apple Calendar and Outlook.
- **WhatsApp share**: share one opportunity, the current results, or your list.

## AI providers and fallback

Every AI step (understand, triage, extract) goes through `generateJSON()` in `lib/llm.ts`:

- `LLM_PROVIDERS` sets the order (default `openrouter,gemini`). Providers without a key are skipped.
- Each provider has a main model and fallback models (`OPENROUTER_MODEL` /
  `OPENROUTER_FALLBACK_MODELS`, `GEMINI_MODEL` / `GEMINI_FALLBACK_MODELS`).
- If a model is overloaded (HTTP 5xx), rate limited, or returns bad JSON, the next model is tried.
  Overloaded models are skipped for 2 minutes. A rejected key skips the rest of that provider.
- To use only one provider, set `LLM_PROVIDERS=openrouter` or `LLM_PROVIDERS=gemini`.
- The OpenRouter defaults are **free** models (`:free`), with one cheap paid model last. Free
  models have daily request limits (check openrouter.ai for the current numbers; buying a small
  amount of credits raises them). One search uses about 10-15 AI calls.

## Notes and limits

- **jsHeavy sources** (Hack2skill, DoraHacks, Unstop, Kaggle, Buddy4Study) may return thin text with
  Fetch because their listings load with JavaScript after the first render. They still contribute
  through TinyFish Search results. They are good candidates for the
  [TinyFish Agent API](https://docs.tinyfish.ai/agent-api/reference) in a future version, which can
  scroll, click and wait for content like a real user.
- **Rate limits**: TinyFish allows 30 requests per minute per key. The app runs at most 4 TinyFish calls
  at once and retries once after 3 seconds on HTTP 429. One search uses about 6 Search calls and 2-3
  Fetch calls.
- **Caching**: fetched pages are cached in memory for 30 minutes (per URL), so repeat searches are faster
  and cheaper. The cache resets when the server restarts.
- **Dates** use Indian Standard Time.
- The app calls the TinyFish REST endpoints directly (instead of `@tiny-fish/sdk`) so it can control
  concurrency, timeouts (15s Search, 150s Fetch), the 429 retry, and friendly error messages itself.

## Debugging

The server logs every step with a `[radar]`, `[tinyfish]` or `[llm]` prefix: the generated queries,
the raw response of the first search call, results per query, triaged URLs with reasons, characters per
page, items extracted per page, and items dropped as expired. Watch the terminal running `npm run dev`.

Friendly error messages in the UI:

| Problem | Message |
| --- | --- |
| 401 / 403 | Your API key looks wrong |
| 429 | Too many requests, wait a minute |
| 402 | Daily free limit reached |
| Network | Couldn't reach TinyFish |

## Project layout

```
app/api/radar/route.ts   SSE endpoint (POST)
app/page.tsx             page shell
components/              RadarApp (form, progress, results), OpportunityCard, SourcesPanel
config/sources.ts        the 20 trusted sources
lib/pipeline.ts          the 6-step pipeline
lib/tinyfish.ts          TinyFish Search + Fetch client, limiter, retry, cache
lib/ai.ts                understand, triage, extract prompts
lib/llm.ts               OpenRouter + Gemini providers with fallback
lib/validate.ts          expiry filter, dedupe, ranking
scripts/test-sources.ts  npm run test:sources
```
