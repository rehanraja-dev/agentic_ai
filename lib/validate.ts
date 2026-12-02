// Step 6: validate and rank in code (no AI).
import type { Opportunity } from "./types";

/** Today's date in India as YYYY-MM-DD. */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function daysAgo(today: string, days: number): string {
  const d = new Date(today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const normText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** How much useful info an item carries; used to pick the better duplicate. */
function infoScore(o: Opportunity): number {
  return (
    (o.deadline_iso ? 3 : 0) +
    (o.stipend_or_prize ? 1 : 0) +
    (o.eligibility ? 1 : 0) +
    (o.evidence ? 1 : 0) +
    (o.link !== o.page_url ? 1 : 0) +
    (o.location && o.location !== "Not specified" ? 1 : 0)
  );
}

export function validateAndRank(items: Opportunity[], today: string, max = 30): { kept: Opportunity[]; expired: Opportunity[] } {
  const expired: Opportunity[] = [];
  const live: Opportunity[] = [];
  for (const o of items) {
    if (o.deadline_iso && o.deadline_iso < today) expired.push(o);
    else live.push(o);
  }

  const byKey = new Map<string, Opportunity>();
  for (const o of live) {
    const key = normText(o.title) + "|" + normText(o.organization);
    const prev = byKey.get(key);
    if (!prev || infoScore(o) > infoScore(prev)) byKey.set(key, o);
  }

  const kept = [...byKey.values()]
    .sort((a, b) => {
      if (b.fit_score !== a.fit_score) return b.fit_score - a.fit_score;
      const da = a.deadline_iso ?? "9999-12-31";
      const db = b.deadline_iso ?? "9999-12-31";
      return da.localeCompare(db);
    })
    .slice(0, max)
    .map((o, i) => ({ ...o, id: `opp-${i}` }));

  return { kept, expired };
}
