// Each source's track record across daily runs, kept in KV under "health", so a
// source that fails day after day, or quietly stops having anything new, is noticed.

import type { Source } from "./sources";

export interface SourceHealth {
  firstSeen: string; // YYYY-MM-DD of the first run that reported it
  lastNew?: string; // last run day it added at least one story
  failingSince?: string; // first day of the current run of errors
  lastError?: string;
}
export type Health = Record<string, SourceHealth>;

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

// Fold one edition's report ("12 new" | "error: …" | "not run") into the record.
export function nextHealth(prev: Health, report: Record<string, string>, date: string): Health {
  const out: Health = { ...prev };
  for (const [id, line] of Object.entries(report)) {
    const h: SourceHealth = { ...(prev[id] ?? { firstSeen: date }) };
    if (line.startsWith("error")) {
      h.failingSince ??= date;
      h.lastError = line.replace(/^error:\s*/, "");
    } else if (line !== "not run") {
      delete h.failingSince;
      delete h.lastError;
      if (parseInt(line, 10) > 0) h.lastNew = date;
    }
    out[id] = h;
  }
  return out;
}

// Quiet for this long means the page or feed has probably changed.
const STALE_DAYS = 21;

// What the reader should look at: sources failing on two or more days, and
// sources with nothing new for three weeks. People's posts and personal blogs
// can go quiet for weeks on their own, so they are only flagged when failing.
export function attention(
  health: Health,
  date: string,
  sources: Pick<Source, "id" | "name" | "kind" | "topic">[],
): { name: string; note: string }[] {
  const out: { name: string; note: string }[] = [];
  for (const s of sources) {
    const h = health[s.id];
    if (!h) continue;
    if (h.failingSince && days(h.failingSince, date) >= 1) {
      out.push({ name: s.name, note: `failing since ${h.failingSince}: ${h.lastError ?? "error"}` });
    } else if (s.kind !== "social" && s.topic !== "blogs") {
      const since = h.lastNew ?? h.firstSeen;
      if (days(since, date) >= STALE_DAYS)
        out.push({ name: s.name, note: h.lastNew ? `nothing new since ${h.lastNew}` : `nothing new since tracking began on ${h.firstSeen}` });
    }
  }
  return out;
}
