import type { OppType, SourceStatus } from "@/lib/types";

export const TYPE_STYLES: Record<OppType, string> = {
  Internship: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  Hackathon: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  Competition: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300",
  Scholarship: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  Fellowship: "bg-pink-100 text-pink-800 dark:bg-pink-500/15 dark:text-pink-300",
  "Open Source": "bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300",
};

export const STATUS_DOT: Record<SourceStatus, string> = {
  ok: "bg-emerald-500",
  thin: "bg-amber-400",
  failed: "bg-red-500",
  unused: "bg-slate-300 dark:bg-slate-600",
};

export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Whole days from today (IST) until an ISO date. */
export function daysUntil(iso: string): number {
  const a = Date.parse(todayIST() + "T00:00:00Z");
  const b = Date.parse(iso + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

export function formatDate(iso: string): string {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
