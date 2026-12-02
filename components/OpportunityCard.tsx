import type { Opportunity } from "@/lib/types";
import { TYPE_STYLES, daysUntil, formatDate } from "./ui";
import { SAVE_STATUSES, type SaveStatus } from "./useSaved";
import { downloadIcs, whatsappForOpportunity } from "./actions";

const STATUS_STYLE: Record<SaveStatus, string> = {
  Saved: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  Applied: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  Interviewing: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  Selected: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  Rejected: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
};

interface CardProps {
  o: Opportunity;
  savedStatus: SaveStatus | null;
  onToggleSave: (o: Opportunity) => void;
  onStatus: (o: Opportunity, s: SaveStatus) => void;
}

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 dark:border-slate-700 dark:text-slate-400 dark:hover:text-indigo-300";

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

export default function OpportunityCard({ o, savedStatus, onToggleSave, onStatus }: CardProps) {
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

      {savedStatus && (
        <label className="flex items-center gap-2 text-xs text-slate-500">
          Status
          <select
            value={savedStatus}
            onChange={(e) => onStatus(o, e.target.value as SaveStatus)}
            className={`rounded-full border-0 px-2.5 py-1 text-xs font-semibold outline-none ${STATUS_STYLE[savedStatus]}`}
          >
            {SAVE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="mt-auto flex flex-col gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <span className="truncate text-xs text-slate-400" title={o.evidence}>
          via {o.source_name}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleSave(o)}
            aria-pressed={!!savedStatus}
            aria-label={savedStatus ? "Remove from My list" : "Save to My list"}
            title={savedStatus ? "Remove from My list" : "Save to My list"}
            className={`${iconBtn} ${savedStatus ? "border-indigo-300 bg-indigo-50 text-indigo-600 dark:border-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" : ""}`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill={savedStatus ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" strokeLinejoin="round" />
            </svg>
          </button>
          {o.deadline_iso && (
            <button type="button" onClick={() => downloadIcs(o)} aria-label="Add deadline to calendar" title="Add deadline to calendar (reminders 3 days and 1 day before)" className={iconBtn}>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" strokeLinecap="round" />
              </svg>
            </button>
          )}
          <a
            href={whatsappForOpportunity(o)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Share on WhatsApp"
            title="Share on WhatsApp"
            className={`${iconBtn} hover:border-emerald-300 hover:text-emerald-600 dark:hover:text-emerald-400`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
              <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z" />
            </svg>
          </a>
          <a
            href={o.link}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            Apply / View ↗
          </a>
        </div>
      </div>
    </article>
  );
}
