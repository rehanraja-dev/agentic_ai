// npm run test:sources
// Fetches every source URL in config/sources.ts with TinyFish Fetch and prints a status table.
import { SOURCES } from "../config/sources";
import { fetchPages } from "../lib/tinyfish";
import { friendlyError } from "../lib/errors";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fall back to variables already in the environment.
}

const OK_CHARS = 500;

function pad(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n);
}

async function main() {
  if (!process.env.TINYFISH_API_KEY) {
    console.error("TINYFISH_API_KEY is not set. Add it to .env.local first.");
    process.exit(1);
  }
  console.log(`Fetching ${SOURCES.length} sources with TinyFish Fetch (this can take up to ~2 minutes)...\n`);
  const started = Date.now();
  const results = await fetchPages(SOURCES.map((s) => s.url));

  const rows = SOURCES.map((s) => {
    const r = results.get(s.url);
    const chars = r && r.ok ? r.page.text.length : 0;
    const status = !r || !r.ok ? "failed" : chars >= OK_CHARS ? "ok" : "thin";
    const preview = r && r.ok ? r.page.text.replace(/\s+/g, " ").trim().slice(0, 120) : `(${r && !r.ok ? r.error : "no result"})`;
    return { name: s.name + (s.jsHeavy ? " *" : ""), status, chars, preview };
  });

  const icon = { ok: "🟢", thin: "🟡", failed: "🔴" } as const;
  console.log(`${pad("Source", 34)} ${pad("Status", 9)} ${"Chars".padStart(7)}  First 120 characters`);
  console.log("-".repeat(180));
  for (const r of rows) {
    console.log(`${pad(r.name, 34)} ${icon[r.status as keyof typeof icon]} ${pad(r.status, 6)} ${String(r.chars).padStart(7)}  ${r.preview}`);
  }
  const count = (st: string) => rows.filter((r) => r.status === st).length;
  console.log("-".repeat(180));
  console.log(`ok: ${count("ok")}   thin: ${count("thin")}   failed: ${count("failed")}   (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  console.log("* = jsHeavy source (may return thin text with Fetch)");
}

main().catch((err) => {
  console.error(friendlyError(err));
  console.error(err);
  process.exit(1);
});
