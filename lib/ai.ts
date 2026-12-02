// Server-only AI steps (understand, triage, extract). The provider is chosen in ./llm.
import { generateJSON } from "./llm";
import { CATEGORIES, OPP_TYPES, type Category, type Mode, type Opportunity, type OppType, type Understanding } from "./types";
import type { SearchResult } from "./tinyfish";

const MODES: Mode[] = ["Online", "In-person", "Hybrid", "Remote", "Unknown"];

/**
 * Prompts ask for {"items": [...]}, but models vary: some return a bare array, some a
 * different wrapper key, and some (in JSON-object mode) a single item object.
 * `itemKey` is a field every real item has ("title" or "url"), used to spot a lone item.
 */
function asArray(raw: unknown, itemKey: string): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.items)) return obj.items;
  if (itemKey in obj) return [obj]; // a single item, not wrapped
  // Any other wrapper: the first array whose elements are objects (not e.g. keyword_matches).
  for (const v of Object.values(obj)) {
    if (Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && !Array.isArray(x))) return v;
  }
  return [];
}

const strArr = (v: unknown, max = 20): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()).slice(0, max) : [];
const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v.trim() ? v.trim() : fallback);

// ---------------------------------------------------------------- Step 1: understand

export async function understand(lookingFor: string, profile: string, chips: Category[], today: string): Promise<Understanding> {
  const prompt = `You help Indian college students find currently open opportunities.
Today's date: ${today}

What the student is looking for: """${lookingFor}"""
About the student: """${profile}"""
${chips.length ? `The student selected these categories: ${chips.join(", ")}. Use exactly these.` : "The student did not pick categories; choose the ones that fit."}

Return JSON with this exact shape:
{
  "categories": [one or more of ${JSON.stringify(CATEGORIES)}],
  "keywords": [5-8 specific keywords, e.g. "machine learning", "NLP", "Python", "stipend"],
  "skills": [skills the student has],
  "level": "1st year" | "2nd year" | "3rd year" | "final year" | "graduate",
  "location_preference": "remote" | "<city name>" | "any",
  "search_queries": [5 short, specific search queries combining keywords with opportunity words like
    "internship apply", "hackathon registration open", "scholarship ${yearRange(today)} last date",
    "fellowship ${Number(today.slice(0, 4)) + 1} apply"]
}`;
  const raw = await generateJSON<Partial<Understanding>>(prompt);
  let categories = strArr(raw.categories).filter((c): c is Category => (CATEGORIES as string[]).includes(c));
  if (chips.length) categories = chips;
  if (!categories.length) categories = [...CATEGORIES];
  const keywords = strArr(raw.keywords, 8);
  let queries = strArr(raw.search_queries, 5);
  if (!queries.length) queries = [lookingFor.slice(0, 120)];
  return {
    categories,
    keywords: keywords.length ? keywords : lookingFor.split(/[,\s]+/).filter((w) => w.length > 3).slice(0, 6),
    skills: strArr(raw.skills, 15),
    level: str(raw.level, "unknown"),
    location_preference: str(raw.location_preference, "any"),
    search_queries: queries,
  };
}

function yearRange(today: string) {
  const y = Number(today.slice(0, 4));
  return `${y}-${String(y + 1).slice(2)}`;
}

// ---------------------------------------------------------------- Step 3: triage

export async function triage(results: SearchResult[], keywords: string[], today: string): Promise<{ url: string; reason: string }[]> {
  if (!results.length) return [];
  const list = results.map((r, i) => ({ i, title: r.title, snippet: r.snippet?.slice(0, 300), url: r.url, date: r.date ?? null }));
  const prompt = `Today's date: ${today}
Student keywords: ${JSON.stringify(keywords)}

Here are web search results:
${JSON.stringify(list)}

Pick the 8 most promising URLs that look like a SPECIFIC opportunity page (one internship, hackathon,
competition, scholarship, fellowship or open-source program) or a LIVE listing page of open opportunities.
Reject listicles ("top 10", "best", "how to", "tips"), news recaps, blog posts, winners/results pages,
and anything clearly past its date.
Return a JSON object: { "items": [{ "url": "<exact url from the list>", "reason": "<short reason>" }] } (at most 8 items).`;
  const raw = await generateJSON<unknown>(prompt);
  const arr = asArray(raw, "url");
  const allowed = new Set(results.map((r) => r.url));
  return arr
    .map((x) => ({ url: str((x as { url?: unknown })?.url), reason: str((x as { reason?: unknown })?.reason) }))
    .filter((x) => allowed.has(x.url))
    .slice(0, 8);
}

// ---------------------------------------------------------------- Step 5: extract and match

export interface ExtractInput {
  text: string;
  pageUrl: string;
  sourceName: string;
  today: string;
  keywords: string[];
  profile: string;
  understanding: Understanding;
}

export async function extract(input: ExtractInput): Promise<Opportunity[]> {
  const { text, pageUrl, sourceName, today, keywords, profile, understanding } = input;
  const prompt = `Today's date: ${today}
Page URL: ${pageUrl}
Source: ${sourceName}
Student keywords: ${JSON.stringify(keywords)}
Student profile: """${profile}"""
Student level: ${understanding.level}; location preference: ${understanding.location_preference}; skills: ${JSON.stringify(understanding.skills)}

Extract ONLY real, specific opportunities that are currently open or upcoming as of today. Ignore ads,
navigation, and expired items. If the page only shows past dates or the program is between cycles,
return { "items": [] }. NEVER invent or guess deadlines. A listing page can hold many items; a page about
one opportunity holds one item. Return a JSON object with an "items" array (max 10 items), even for one item:
{ "items": [{ "title": string, "organization": string,
   "type": one of ${JSON.stringify(OPP_TYPES)},
   "mode": one of ${JSON.stringify(MODES)},
   "location": string,
   "deadline_text": string (as written on the page, or "" if not shown),
   "deadline_iso": "YYYY-MM-DD" or null (null unless the page states a clear date),
   "eligibility": one line,
   "stipend_or_prize": string or null,
   "link": the specific opportunity URL if present in the page, otherwise the page URL,
   "evidence": short quote from the page showing the deadline or open status,
   "keyword_matches": [which student keywords it matches],
   "fit_score": integer 1-10 based on keywords, skills, level and location,
   "why_it_fits": one sentence written directly to the student (use "you") }] }

PAGE TEXT:
"""
${text.slice(0, 20000)}
"""`;
  const raw = await generateJSON<unknown>(prompt);
  const arr = asArray(raw, "title");
  return arr
    .slice(0, 10)
    .map((x) => normalizeOpportunity(x as Record<string, unknown>, pageUrl, sourceName, keywords))
    .filter((x): x is Opportunity => x !== null);
}

function normalizeOpportunity(r: Record<string, unknown>, pageUrl: string, sourceName: string, keywords: string[]): Opportunity | null {
  const title = str(r.title);
  if (!title) return null;
  const type = (OPP_TYPES as string[]).includes(str(r.type)) ? (str(r.type) as OppType) : guessType(title);
  const mode = (MODES as string[]).includes(str(r.mode)) ? (str(r.mode) as Mode) : "Unknown";
  const iso = str(r.deadline_iso);
  const deadline_iso = /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso)) ? iso : null;
  const fit = Math.round(Number(r.fit_score));
  const kwLower = keywords.map((k) => k.toLowerCase());
  return {
    id: "",
    title,
    organization: str(r.organization, sourceName),
    type,
    mode,
    location: str(r.location, mode === "Remote" || mode === "Online" ? "Online" : "Not specified"),
    deadline_text: str(r.deadline_text),
    deadline_iso,
    eligibility: str(r.eligibility),
    stipend_or_prize: str(r.stipend_or_prize) || null,
    link: resolveLink(str(r.link), pageUrl),
    evidence: str(r.evidence).slice(0, 300),
    keyword_matches: strArr(r.keyword_matches, 8).filter((k) => kwLower.includes(k.toLowerCase())),
    fit_score: Number.isFinite(fit) ? Math.min(10, Math.max(1, fit)) : 5,
    why_it_fits: str(r.why_it_fits),
    source_name: sourceName,
    page_url: pageUrl,
  };
}

function resolveLink(link: string, pageUrl: string): string {
  if (!link) return pageUrl;
  try {
    const u = new URL(link, pageUrl);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : pageUrl;
  } catch {
    return pageUrl;
  }
}

function guessType(title: string): OppType {
  const t = title.toLowerCase();
  if (t.includes("hackathon")) return "Hackathon";
  if (t.includes("scholarship")) return "Scholarship";
  if (t.includes("fellowship")) return "Fellowship";
  if (t.includes("intern")) return "Internship";
  if (t.includes("summer of code") || t.includes("open source")) return "Open Source";
  return "Competition";
}
