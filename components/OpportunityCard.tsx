import type { Opportunity } from "@/lib/types";
import { TYPE_STYLES, daysUntil, formatDate } from "./ui";

function FitCircle({ score }: { score: number }) {
  const color =
    score >= 8
      ? "border-emerald-500 text-emerald-700 dark:text-emerald-300"
      : score >= 5
        ? "border-amber-400 text-amber-700 dark:text-amber-300"
        : "border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400";
  return (
    <div className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full border-[3px] ${color}`} title="Fit score">
      <span className="text-base font-bold leading-none">{score}</span>
      <span className="text-[9px] uppercase tracking-wide opacity-70">fit</span>
    </div>
  );
}

export default function OpportunityCard({ o }: { o: Opportunity }) {
  const days = o.deadline_iso ? daysUntil(o.deadline_iso) : null;
  const urgent = days !== null && days <= 7;

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TYPE_STYLES[o.type]}`}>{o.type}</span>
          <h3 className="mt-2 text-base font-semibold leading-snug text-slate-900 dark:text-slate-100">{o.title}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">{o.organization}</p>
        </div>
        <FitCircle score={o.fit_score} />
      </div>

      <dl className="grid grid-cols-1 gap-1.5 text-sm">
        <div className="flex gap-2">
          <dt className="text-slate-400">📍</dt>
          <dd className="text-slate-700 dark:text-slate-300">
            {o.mode !== "Unknown" ? `${o.mode} · ` : ""}
            {o.location}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-slate-400">⏰</dt>
          <dd>
            {o.deadline_iso ? (
              <span className={urgent ? "font-semibold text-red-600 dark:text-red-400" : "text-slate-700 dark:text-slate-300"}>
                {formatDate(o.deadline_iso)}
                {days !== null && days >= 0 && <span className="ml-1 text-xs">({days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} left`})</span>}
              </span>
            ) : (
              <span className="text-slate-400">
                {o.deadline_text ? `${o.deadline_text} · ` : ""}Deadline not listed - check link
              </span>
            )}
          </dd>
        </div>
        {o.stipend_or_prize && (
          <div className="flex gap-2">
            <dt className="text-slate-400">💰</dt>
            <dd className="text-slate-700 dark:text-slate-300">{o.stipend_or_prize}</dd>
          </div>
        )}
        {o.eligibility && (
          <div className="flex gap-2">
            <dt className="text-slate-400">🎓</dt>
            <dd className="text-slate-700 dark:text-slate-300">{o.eligibility}</dd>
          </div>
        )}
      </dl>

      {o.why_it_fits && <p className="text-sm italic text-slate-600 dark:text-slate-400">{o.why_it_fits}</p>}

      {o.keyword_matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {o.keyword_matches.map((k) => (
            <span key={k} className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              {k}
            </span>
          ))}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 pt-2">
        <span className="truncate text-xs text-slate-400" title={o.evidence}>
          via {o.source_name}
        </span>
        <a
          href={o.link}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          Apply / View ↗
        </a>
      </div>
    </article>
  );
}
