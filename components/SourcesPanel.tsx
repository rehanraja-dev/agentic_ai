import { SOURCES } from "@/config/sources";
import { CATEGORIES, type SourceReport } from "@/lib/types";
import { STATUS_DOT } from "./ui";

const LABEL = { ok: "Read OK", thin: "Thin text", failed: "Failed", unused: "Not used for this search" } as const;

export default function SourcesPanel({ reports }: { reports: SourceReport[] | null }) {
  const byName = new Map((reports || []).map((r) => [r.name, r]));
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-sm font-semibold text-slate-800 dark:text-slate-200">
        <span>Sources ({SOURCES.length})</span>
        <span className="text-slate-400 transition group-open:rotate-180">▾</span>
      </summary>
      <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800">
        <div className="mb-3 flex flex-wrap gap-3 text-xs text-slate-500">
          {(Object.keys(LABEL) as (keyof typeof LABEL)[]).map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${STATUS_DOT[k]}`} /> {LABEL[k]}
            </span>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CATEGORIES.map((cat) => (
            <div key={cat}>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">{cat}</h4>
              <ul className="space-y-1">
                {SOURCES.filter((s) => s.category === cat).map((s) => {
                  const r = byName.get(s.name);
                  const status = r?.status ?? "unused";
                  return (
                    <li key={s.name} className="flex items-center justify-between gap-2 text-sm">
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-2 text-slate-700 hover:text-indigo-600 dark:text-slate-300">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[status]}`} title={LABEL[status]} />
                        <span className="truncate">{s.name}</span>
                      </a>
                      {r && r.status !== "unused" && <span className="shrink-0 text-xs text-slate-400">{r.found} found</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
