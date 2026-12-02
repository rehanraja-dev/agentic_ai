// Client-side helpers: calendar (.ics) download and WhatsApp share links. No APIs, no cost.
import type { Opportunity } from "@/lib/types";
import { formatDate } from "./ui";

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** Fold lines longer than 75 octets, as RFC 5545 requires. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = " " + rest.slice(74);
  }
  out.push(rest);
  return out.join("\r\n");
}

/**
 * Download an all-day calendar event on the deadline, with reminders 3 days and 1 day before.
 * Works with Google Calendar, Apple Calendar and Outlook.
 */
export function downloadIcs(o: Opportunity) {
  if (!o.deadline_iso) return;
  const day = o.deadline_iso.replace(/-/g, "");
  const next = new Date(o.deadline_iso + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  const dayAfter = next.toISOString().slice(0, 10).replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const uid = `${day}-${Math.random().toString(36).slice(2)}@opportunity-radar`;
  const description = [
    `${o.type} by ${o.organization}`,
    o.stipend_or_prize ? `Stipend/prize: ${o.stipend_or_prize}` : "",
    o.eligibility ? `Eligibility: ${o.eligibility}` : "",
    `Apply: ${o.link}`,
  ]
    .filter(Boolean)
    .join("\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Opportunity Radar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${day}`,
    `DTEND;VALUE=DATE:${dayAfter}`,
    `SUMMARY:${icsEscape(`Deadline: ${o.title}`)}`,
    `DESCRIPTION:${icsEscape(description)}`,
    `URL:${o.link}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(`3 days left: ${o.title}`)}`,
    "TRIGGER:-P3D",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(`Last day tomorrow: ${o.title}`)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([lines.map(fold).join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${o.title.replace(/[^a-z0-9]+/gi, "-").slice(0, 50).replace(/^-|-$/g, "") || "deadline"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const wa = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export function whatsappForOpportunity(o: Opportunity): string {
  const parts = [
    `*${o.title}*`,
    `${o.type} · ${o.organization}`,
    o.deadline_iso ? `⏰ Deadline: ${formatDate(o.deadline_iso)}` : "",
    o.stipend_or_prize ? `💰 ${o.stipend_or_prize}` : "",
    o.eligibility ? `🎓 ${o.eligibility}` : "",
    `👉 ${o.link}`,
    "",
    "Found with Opportunity Radar",
  ];
  return wa(parts.filter((p, i) => p || i === parts.length - 2).join("\n"));
}

export function whatsappForList(items: Opportunity[], heading: string): string {
  const top = items.slice(0, 8).map((o, i) => {
    const deadline = o.deadline_iso ? ` (till ${formatDate(o.deadline_iso)})` : "";
    return `${i + 1}. *${o.title}* · ${o.organization}${deadline}\n${o.link}`;
  });
  return wa([`*${heading}*`, "", ...top, "", "Found with Opportunity Radar"].join("\n"));
}
