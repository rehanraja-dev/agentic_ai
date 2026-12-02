"use client";

import { useMemo, useRef, useState } from "react";
import { CATEGORIES, OPP_TYPES, type Category, type Opportunity, type OppType, type PageStatus, type RadarEvent, type SourceReport, type StepId, type Understanding } from "@/lib/types";
import OpportunityCard from "./OpportunityCard";
import SourcesPanel from "./SourcesPanel";
import { TYPE_STYLES, daysUntil, todayIST } from "./ui";
import { useSaved, SAVE_STATUSES, oppKey, type SaveStatus } from "./useSaved";
import { whatsappForList } from "./actions";

const STEPS: { id: StepId; label: string }[] = [
  { id: "understand", label: "Understanding you" },
  { id: "search", label: "Searching trusted sites" },
  { id: "read", label: "Reading pages" },
  { id: "match", label: "Matching" },
  { id: "done", label: "Done" },
];

type StepState = "pending" | "active" | "done";
const initialSteps = (): Record<StepId, StepState> => ({ understand: "pending", search: "pending", read: "pending", match: "pending", done: "pending" });

const EXAMPLES: { label: string; lookingFor: string; profile: string; chips: Category[] }[] = [
  {
    label: "Paid AI/ML internship, 3rd year B.Tech",
    lookingFor: "Paid machine learning or AI internship, remote or in Bengaluru",
    profile: "3rd year B.Tech CSE student at a college in Bengaluru.\nSkills: Python, PyTorch, scikit-learn, SQL.\nInterested in NLP and computer vision.",
    chips: ["Internships"],
  },
  {
    label: "Hackathons for beginners in web dev",
    lookingFor: "Beginner-friendly hackathons for web development, online or in Pune",
    profile: "2nd year BCA student in Pune.\nKnow HTML, CSS, JavaScript and some React.\nLooking for my first hackathon.",
    chips: ["Hackathons"],
  },
  {
    label: "Scholarships for engineering students",
    lookingFor: "Scholarships for engineering students, merit or need based",
    profile: "1st year B.E. Mechanical student in Lucknow, Uttar Pradesh.\nFamily income under 3 lakh per year. 92% in Class 12.",
    chips: ["Scholarships"],
  },
];

const PAGE_STYLE: Record<PageStatus, string> = {
  reading: "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400 animate-pulse",
  ok: "border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300",
  thin: "border-amber-200 text-amber-700 dark:border-amber-800 dark:text-amber-300",
  failed: "border-red-200 text-red-600 line-through dark:border-red-900 dark:text-red-400",
  matched: "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-300",
};

export default function RadarApp() {
  const [lookingFor, setLookingFor] = useState("");
  const [profile, setProfile] = useState("");
  const [chips, setChips] = useState<Category[]>([]); // empty = All

  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(false);
  const [steps, setSteps] = useState(initialSteps);
  const [understanding, setUnderstanding] = useState<Understanding | null>(null);
  const [pages, setPages] = useState<Record<string, { label: string; status: PageStatus; found?: number }>>({});
  const [results, setResults] = useState<Opportunity[] | null>(null);
  const [partial, setPartial] = useState<Opportunity[]>([]); // streamed before final ranking
  const [view, setView] = useState<"results" | "saved">("results");
  const [savedFilter, setSavedFilter] = useState<SaveStatus | "All">("All");
  const saved = useSaved();
  const [dropped, setDropped] = useState(0);
  const [sources, setSources] = useState<SourceReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<OppType[]>([]);
  const [closingSoon, setClosingSoon] = useState(false);
  const [sort, setSort] = useState<"match" | "deadline">("match");

  const abortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const toggleChip = (c: Category) => setChips((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  function handleEvent(e: RadarEvent) {
    switch (e.type) {
      case "step":
        setSteps((s) => ({ ...s, [e.step]: e.status }));
        break;
      case "understanding":
        setUnderstanding(e.data);
        break;
      case "page":
        setPages((p) => ({ ...p, [e.url]: { label: e.label, status: e.status, found: e.found } }));
        break;
      case "sources":
        setSources(e.data);
        break;
      case "partial":
        setPartial((prev) => [...prev, ...e.data]);
        break;
      case "results":
        setPartial([]);
        setResults(e.data);
        setDropped(e.dropped);
        setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
        break;
      case "error":
        setError(e.message);
        break;
    }
  }

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    if (!lookingFor.trim() || running) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setRunning(true);
    setStarted(true);
    setSteps(initialSteps());
    setUnderstanding(null);
    setPages({});
    setResults(null);
    setPartial([]);
    setView("results");
    setSources(null);
    setError(null);
    setTypeFilter([]);
    setClosingSoon(false);

    try {
      const res = await fetch("/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lookingFor, profile, categories: chips }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        setError(j?.error || "Something went wrong. Please try again.");
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (line) {
            try {
              handleEvent(JSON.parse(line.slice(6)) as RadarEvent);
            } catch {
              /* ignore malformed event */
            }
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError("Couldn't reach the Opportunity Radar server. Check your connection and try again.");
    } finally {
      setRunning(false);
    }
  }

  const visible = useMemo(() => {
    if (!results) return [];
    let list = results;
    if (typeFilter.length) list = list.filter((o) => typeFilter.includes(o.type));
    if (closingSoon) list = list.filter((o) => o.deadline_iso && daysUntil(o.deadline_iso) <= 7);
    if (sort === "deadline") {
      list = [...list].sort((a, b) => (a.deadline_iso ?? "9999").localeCompare(b.deadline_iso ?? "9999") || b.fit_score - a.fit_score);
    }
    return list;
  }, [results, typeFilter, closingSoon, sort]);

  const typesPresent = useMemo(() => OPP_TYPES.filter((t) => results?.some((o) => o.type === t)), [results]);

  // Early matches while the search is still running: dedupe, best fit first.
  const early = useMemo(() => {
    const byKey = new Map<string, Opportunity>();
    for (const o of partial) if (!byKey.has(oppKey(o))) byKey.set(oppKey(o), o);
    return [...byKey.values()].sort((a, b) => b.fit_score - a.fit_score);
  }, [partial]);

  // My list: newest first, expired items last.
  const savedList = useMemo(() => {
    // Only touch the clock when there is something to sort (prerender has an empty list).
    if (saved.list.length === 0) return [];
    const today = todayIST();
    return saved.list
      .filter((s) => savedFilter === "All" || s.status === savedFilter)
      .sort((a, b) => {
        const ea = a.opp.deadline_iso && a.opp.deadline_iso < today ? 1 : 0;
        const eb = b.opp.deadline_iso && b.opp.deadline_iso < today ? 1 : 0;
        return ea - eb || b.savedAt.localeCompare(a.savedAt);
      });
  }, [saved.list, savedFilter]);

  const card = (o: Opportunity) => (
    <OpportunityCard key={o.id + oppKey(o)} o={o} savedStatus={saved.statusOf(o)} onToggleSave={saved.toggle} onStatus={saved.setStatus} />
  );
  const pageEntries = Object.entries(pages);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6">
      {/* Top bar */}
      <nav className="flex justify-end pt-4">
        <button
          type="button"
          onClick={() => {
            setView("saved");
            setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
          }}
          className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" strokeLinejoin="round" />
          </svg>
          My list
          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs text-white">{saved.list.length}</span>
        </button>
      </nav>

      {/* Hero */}
      <section className="pt-6 pb-8 text-center sm:pt-10">
        <div className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-300">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-indigo-500" />
          </span>
          Live web data
        </div>
        <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">Opportunity Radar</h1>
        <p className="mx-auto mt-3 max-w-xl text-base text-slate-600 sm:text-lg dark:text-slate-400">Live opportunities from 20 trusted sources, matched to you</p>
      </section>

      {/* Form */}
      <form onSubmit={run} className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 shadow-lg shadow-indigo-500/5 sm:p-7 dark:border-slate-800 dark:bg-slate-900">
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200" htmlFor="lookingFor">
          What are you looking for?
        </label>
        <input
          id="lookingFor"
          value={lookingFor}
          onChange={(e) => setLookingFor(e.target.value)}
          placeholder="e.g. paid ML internship, remote, or AI hackathons"
          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
        />

        <label className="mt-5 block text-sm font-semibold text-slate-800 dark:text-slate-200" htmlFor="profile">
          About you
        </label>
        <textarea
          id="profile"
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
          rows={3}
          placeholder="Course, year, college/city, skills, interests (2-4 lines)"
          className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
        />

        <div className="mt-5 flex flex-wrap gap-2">
          <Chip active={chips.length === 0} onClick={() => setChips([])}>
            All
          </Chip>
          {CATEGORIES.map((c) => (
            <Chip key={c} active={chips.includes(c)} onClick={() => toggleChip(c)}>
              {c}
            </Chip>
          ))}
        </div>

        <div className="mt-5">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Try an example</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => {
                  setLookingFor(ex.lookingFor);
                  setProfile(ex.profile);
                  setChips(ex.chips);
                }}
                className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-600 transition hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-400 dark:hover:text-indigo-300"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={running || !lookingFor.trim()}
          className="mt-6 w-full rounded-2xl bg-indigo-600 px-6 py-4 text-lg font-semibold text-white shadow-lg shadow-indigo-600/25 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {running ? "Scanning the web…" : "Find opportunities"}
        </button>
      </form>

      {/* Error */}
      {error && (
        <div role="alert" className="mx-auto mt-6 max-w-3xl rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Progress */}
      {started && (
        <section className="mx-auto mt-8 max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <ol className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {STEPS.map((s, i) => {
              const st = steps[s.id];
              return (
                <li key={s.id} className="flex items-center gap-2 text-sm">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      st === "done"
                        ? "bg-emerald-500 text-white"
                        : st === "active"
                          ? "bg-indigo-600 text-white ring-4 ring-indigo-100 dark:ring-indigo-500/20"
                          : "bg-slate-100 text-slate-400 dark:bg-slate-800"
                    }`}
                  >
                    {st === "done" ? "✓" : st === "active" ? <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> : i + 1}
                  </span>
                  <span className={st === "pending" ? "text-slate-400" : "font-medium text-slate-800 dark:text-slate-200"}>{s.label}</span>
                </li>
              );
            })}
          </ol>

          {understanding && (
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">What we understood</p>
              <div className="flex flex-wrap gap-1.5">
                {understanding.keywords.map((k) => (
                  <span key={k} className="rounded-full bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white">
                    {k}
                  </span>
                ))}
                {understanding.categories.map((c) => (
                  <span key={c} className="rounded-full border border-indigo-200 px-2.5 py-1 text-xs text-indigo-700 dark:border-indigo-800 dark:text-indigo-300">
                    {c}
                  </span>
                ))}
                {understanding.level !== "unknown" && (
                  <span className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400">{understanding.level}</span>
                )}
                {understanding.location_preference && (
                  <span className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400">📍 {understanding.location_preference}</span>
                )}
              </div>
            </div>
          )}

          {pageEntries.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Pages ({pageEntries.length})</p>
              <div className="flex flex-wrap gap-1.5">
                {pageEntries.map(([url, p]) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" title={url} className={`max-w-[14rem] truncate rounded-full border px-2.5 py-1 text-xs ${PAGE_STYLE[p.status]}`}>
                    {p.label}
                    {p.status === "matched" && typeof p.found === "number" ? ` · ${p.found}` : ""}
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <div ref={resultsRef} className="scroll-mt-6" />

      {/* Tabs */}
      {(results || early.length > 0 || view === "saved") && (
        <div className="mt-10 flex gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/60">
          {(
            [
              ["results", results ? `Results (${results.length})` : running ? "Results (searching…)" : "Results"],
              ["saved", `My list (${saved.list.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`flex-1 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                view === id ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Early matches, streamed while pages are still being read */}
      {view === "results" && !results && early.length > 0 && (
        <section className="mt-6">
          <div className="mb-4 flex items-center gap-2">
            <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {early.length} early {early.length === 1 ? "match" : "matches"}
            </h2>
            <span className="text-sm text-slate-500">still reading pages, final ranking soon</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{early.map(card)}</div>
        </section>
      )}

      {/* My list */}
      {view === "saved" && (
        <section className="mt-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">My list</h2>
              <p className="text-sm text-slate-500">Saved in this browser only. No account needed.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(["All", ...SAVE_STATUSES] as const).map((s) => {
                const n = s === "All" ? saved.list.length : saved.list.filter((x) => x.status === s).length;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSavedFilter(s)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      savedFilter === s ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {s} {n > 0 && <span className="opacity-70">{n}</span>}
                  </button>
                );
              })}
              {savedList.length > 0 && (
                <ShareListButton href={whatsappForList(savedList.map((s) => s.opp), "My shortlisted opportunities")} />
              )}
            </div>
          </div>
          {saved.list.length === 0 ? (
            <EmptyState text="Nothing saved yet. Tap the bookmark on any card to keep it here and track where you applied." />
          ) : savedList.length === 0 ? (
            <EmptyState text={`No items marked “${savedFilter}”.`} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{savedList.map((s) => card(s.opp))}</div>
          )}
        </section>
      )}

      {/* Results */}
      {view === "results" && results && (
        <section className="mt-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                {results.length} {results.length === 1 ? "opportunity" : "opportunities"} for you
              </h2>
              {dropped > 0 && <p className="text-sm text-slate-500">{dropped} expired item{dropped === 1 ? "" : "s"} hidden</p>}
            </div>
            {results.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {typesPresent.map((t) => (
                  <button
                    key={t}
                    onClick={() => setTypeFilter((f) => (f.includes(t) ? f.filter((x) => x !== t) : [...f, t]))}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${typeFilter.includes(t) ? TYPE_STYLES[t] + " ring-2 ring-current" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"}`}
                  >
                    {t}
                  </button>
                ))}
                <label className="flex cursor-pointer items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  <input type="checkbox" checked={closingSoon} onChange={(e) => setClosingSoon(e.target.checked)} className="accent-indigo-600" />
                  Closing soon
                </label>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as "match" | "deadline")}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  aria-label="Sort"
                >
                  <option value="match">Best match</option>
                  <option value="deadline">Deadline</option>
                </select>
                {visible.length > 0 && <ShareListButton href={whatsappForList(visible, `Open opportunities: ${lookingFor}`.slice(0, 120))} />}
              </div>
            )}
          </div>

          {results.length === 0 ? (
            <EmptyState text="No open opportunities matched this time. Try broader words, pick “All” categories, or check back in a few days, new listings appear all the time." />
          ) : visible.length === 0 ? (
            <EmptyState text="No results match these filters. Clear a filter to see more." />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{visible.map(card)}</div>
          )}
        </section>
      )}

      {/* Sources */}
      <section className="mt-10">
        <SourcesPanel reports={sources} />
      </section>
    </main>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
        active ? "bg-indigo-600 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
      }`}
    >
      {children}
    </button>
  );
}

function ShareListButton({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white transition hover:bg-emerald-700"
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z" />
      </svg>
      Share list
    </a>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-slate-700 dark:bg-slate-900">
      <div className="text-4xl">🔭</div>
      <p className="mx-auto mt-3 max-w-md text-slate-600 dark:text-slate-400">{text}</p>
    </div>
  );
}
