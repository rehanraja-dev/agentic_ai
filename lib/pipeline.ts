// The Opportunity Radar pipeline. Runs on the server only and reports progress through `emit`.
import { SOURCES, sourceForUrl } from "@/config/sources";
import { search, fetchPages, type SearchResult, type FetchOutcome } from "./tinyfish";
import { understand, triage, extract } from "./ai";
import { isFatal } from "./errors";
import { todayIST, daysAgo, validateAndRank } from "./validate";
import { CATEGORIES, type Category, type Opportunity, type RadarEvent, type RadarRequest, type SourceReport, type SourceStatus } from "./types";

const OPEN_WEB_EXCLUDE = [
  "instagram.com", "facebook.com", "x.com", "twitter.com", "linkedin.com",
  "youtube.com", "reddit.com", "pinterest.com", "quora.com", "medium.com",
];
const MAX_PER_DOMAIN = 3;
const OK_CHARS = 500;
const MIN_EXTRACT_CHARS = 200;

const log = (...args: unknown[]) => console.log("[radar]", ...args);

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const shortLabel = (url: string) => {
  const s = sourceForUrl(url);
  if (s) return s.name;
  return hostOf(url) || url;
};

const statusFor = (o: FetchOutcome | undefined): SourceStatus =>
  !o || !o.ok ? "failed" : o.page.text.length >= OK_CHARS ? "ok" : "thin";

const RANK: Record<SourceStatus, number> = { unused: 0, failed: 1, thin: 2, ok: 3 };

export async function runRadar(req: RadarRequest, emit: (e: RadarEvent) => void): Promise<void> {
  const today = todayIST();
  const chips = (req.categories || []).filter((c): c is Category => (CATEGORIES as string[]).includes(c));
  log("---- new search", { today, lookingFor: req.lookingFor, chips });

  // ---------------------------------------------------------------- STEP 1: understand
  emit({ type: "step", step: "understand", status: "active" });
  const u = await understand(req.lookingFor, req.profile, chips, today);
  log("understanding:", JSON.stringify(u));
  log("queries generated:", u.search_queries);
  emit({ type: "understanding", data: u });
  emit({ type: "step", step: "understand", status: "done" });

  const selected = SOURCES.filter((s) => u.categories.includes(s.category));
  const domains = selected.map((s) => s.domain);

  // ---------------------------------------------------------------- STEP 2B: listing pages (starts now, in parallel with search)
  const listingUrls = selected.map((s) => s.url);
  const internshalaKeywordUrls: string[] = [];
  if (selected.some((s) => s.domain === "internshala.com")) {
    for (const kw of u.keywords.slice(0, 2)) {
      // "AI internship" -> "ai" so the URL is ai-internship, not ai-internship-internship.
      const slug = slugify(kw.replace(/\b(internships?|interns?)\b/gi, ""));
      const url = `https://internshala.com/internships/${slug}-internship/`;
      if (slug && !internshalaKeywordUrls.includes(url)) internshalaKeywordUrls.push(url);
    }
  }
  const allListing = [...listingUrls, ...internshalaKeywordUrls];
  log(`listing pages to fetch (${allListing.length}):`, allListing);
  emit({ type: "step", step: "read", status: "active" });
  for (const url of allListing) emit({ type: "page", url, label: shortLabel(url), status: "reading" });
  const listingPromise = fetchPages(allListing);
  // Keep a handled reference so an early fatal error elsewhere never leaves an unhandled rejection.
  listingPromise.catch(() => {});

  // ---------------------------------------------------------------- STEP 2A: keyword search
  emit({ type: "step", step: "search", status: "active" });
  const afterDate = daysAgo(today, 60);
  const purpose = `Find currently open ${u.categories.join(", ").toLowerCase()} for an Indian college student: ${req.lookingFor}`;
  const searchJobs: Promise<SearchResult[]>[] = u.search_queries.map((q) =>
    search({ query: q, location: "IN", language: "en", after_date: afterDate, include_domains: domains, purpose }),
  );
  searchJobs.push(
    search({ query: u.search_queries[0], location: "IN", language: "en", after_date: afterDate, exclude_domains: OPEN_WEB_EXCLUDE, purpose }),
  );
  const settled = await Promise.allSettled(searchJobs);
  const merged: SearchResult[] = [];
  const seen = new Set<string>();
  const perDomain = new Map<string, number>();
  settled.forEach((s, i) => {
    const label = i < u.search_queries.length ? `"${u.search_queries[i]}" (trusted)` : "open web";
    if (s.status === "rejected") {
      log(`search failed ${label}:`, (s.reason as Error)?.message);
      if (isFatal(s.reason)) throw s.reason;
      return;
    }
    log(`search ${label}: ${s.value.length} results`);
    for (const r of s.value) {
      if (!r.url || seen.has(r.url)) continue;
      const host = hostOf(r.url);
      const n = perDomain.get(host) || 0;
      if (n >= MAX_PER_DOMAIN) continue;
      seen.add(r.url);
      perDomain.set(host, n + 1);
      merged.push(r);
    }
  });
  if (settled.every((s) => s.status === "rejected")) {
    // Every search failed for a non-fatal reason (network/rate). Surface it.
    throw (settled[0] as PromiseRejectedResult).reason;
  }
  log(`merged search results: ${merged.length}`);

  // ---------------------------------------------------------------- STEP 3: triage
  let triaged: { url: string; reason: string }[] = [];
  try {
    triaged = await triage(merged, u.keywords, today);
  } catch (err) {
    if (isFatal(err)) throw err;
    log("triage failed, continuing with listing pages only:", (err as Error).message);
  }
  const listingSet = new Set(allListing);
  triaged = triaged.filter((t) => !listingSet.has(t.url));
  log(`triaged URLs (${triaged.length}):`);
  for (const t of triaged) log(`  ${t.url} - ${t.reason}`);
  emit({ type: "step", step: "search", status: "done" });

  // ---------------------------------------------------------------- STEP 4: fetch
  for (const t of triaged) emit({ type: "page", url: t.url, label: shortLabel(t.url), status: "reading" });
  const [listingRes, triagedRes] = await Promise.all([listingPromise, fetchPages(triaged.map((t) => t.url))]);
  const fetched = new Map<string, FetchOutcome>([...listingRes, ...triagedRes]);

  for (const [url, o] of fetched) {
    const st = statusFor(o);
    log(`page ${st.padEnd(6)} ${o.ok ? o.page.text.length : 0} chars  ${url}${o.ok ? "" : "  (" + o.error + ")"}`);
    emit({ type: "page", url, label: shortLabel(url), status: st === "unused" ? "failed" : st });
  }
  emit({ type: "step", step: "read", status: "done" });

  // ---------------------------------------------------------------- STEP 5: extract and match
  emit({ type: "step", step: "match", status: "active" });
  const pages = [...fetched.values()].filter(
    (o): o is Extract<FetchOutcome, { ok: true }> => o.ok && o.page.text.length >= MIN_EXTRACT_CHARS,
  );
  const foundByUrl = new Map<string, number>();
  let partialSeq = 0;
  const all: Opportunity[] = [];
  await Promise.all(
    pages.map(async ({ page }) => {
      const src = sourceForUrl(page.url);
      const sourceName = src?.name || hostOf(page.url);
      try {
        const items = await extract({
          text: page.text,
          pageUrl: page.url,
          sourceName,
          today,
          keywords: u.keywords,
          profile: req.profile,
          understanding: u,
        });
        log(`extracted ${items.length} items from ${page.url}`);
        foundByUrl.set(page.url, items.length);
        all.push(...items);
        emit({ type: "page", url: page.url, label: shortLabel(page.url), status: "matched", found: items.length });
        // Stream this page's live (not expired) items so cards appear before the final ranking.
        const live = items.filter((o) => !o.deadline_iso || o.deadline_iso >= today).map((o) => ({ ...o, id: `p${++partialSeq}` }));
        if (live.length) emit({ type: "partial", data: live });
      } catch (err) {
        if (isFatal(err)) throw err;
        log(`extract failed for ${page.url}:`, (err as Error).message);
      }
    }),
  );
  emit({ type: "step", step: "match", status: "done" });

  // ---------------------------------------------------------------- STEP 6: validate and rank
  const { kept, expired } = validateAndRank(all, today);
  log(`items: ${all.length} extracted, ${expired.length} dropped as expired, ${kept.length} kept after dedupe`);
  for (const e of expired) log(`  expired: ${e.title} (${e.deadline_iso}) via ${e.source_name}`);

  // Source report: best status across every page from a source's domain.
  const foundBySource = new Map<string, number>();
  for (const o of kept) foundBySource.set(o.source_name, (foundBySource.get(o.source_name) || 0) + 1);
  const reports: SourceReport[] = SOURCES.map((s) => {
    const isSelected = selected.includes(s);
    let status: SourceStatus = "unused";
    let chars = 0;
    for (const [url, o] of fetched) {
      if (sourceForUrl(url) !== s) continue;
      const isKeywordPage = internshalaKeywordUrls.includes(url);
      const st = statusFor(o);
      // A failed or thin Internshala keyword page is ignored, never a downgrade.
      if (isKeywordPage && st !== "ok") continue;
      if (RANK[st] > RANK[status]) status = st;
      if (o.ok) chars = Math.max(chars, o.page.text.length);
    }
    // A selected source with no usable page at all counts as failed.
    if (isSelected && status === "unused") status = "failed";
    return { name: s.name, url: s.url, category: s.category, status, chars, found: foundBySource.get(s.name) || 0 };
  });
  emit({ type: "sources", data: reports });
  emit({ type: "results", data: kept, dropped: expired.length });
  emit({ type: "step", step: "done", status: "done" });
  log("---- done");
}
