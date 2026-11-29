// Topic trends from the D1 story archive: stories per topic per day, and the names
// in this week's headlines against an average week of the three before.

import type { Env } from "./index";
import { TOPICS, type Topic } from "./sources";
import { storiesSince, type TrendRow } from "./db";

const STOP = new Set(
  `the and for with that this from your you are was were has have had not but its it's into over about after before more than what when where which who why how new now out all can will just get got one two our their them they his her him she he use using used via per off amid says said say make makes made why yes also may might could would should here there then very much many most some any each only own same such too own week day year years today first last next back still even like vs inc ltd co www com http https
the a an to of in on at by is be as or if do does did so up no we us my me i
show ask tell launch launches launched hn pdf video guide how-to ships ship shipped raises raised adds added release released releases
introducing introduces announces announced unveils lets gets big small best better top way ways things need want why`.split(/\s+/),
);

export function words(title: string): Set<string> {
  const out = new Set<string>();
  for (const m of title.toLowerCase().matchAll(/[\p{L}\p{N}][\p{L}\p{N}.+#-]*[\p{L}\p{N}+#]|[\p{L}]{3,}/gu)) {
    const w = m[0];
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
    out.add(w);
  }
  return out;
}

export interface Name {
  name: string;
  week: number; // headlines in the last 7 days
  before: number; // headlines in an average week before that
  latest: { title: string; url: string }[]; // newest headlines first
}

export interface Trends {
  days: string[]; // oldest first
  perTopic: { topic: Topic; label: string; counts: number[]; total: number }[];
  names: Name[]; // most mentioned first
  lead?: Name; // the most mentioned name that is clearly up on an average week
  weeks: number; // weeks of history behind `before`; 0 while there is less than one
}

const DAY_MS = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Posts are whole tweets rather than headlines, and repos are there for being repos.
const NOT_NEWS = new Set<string>(["posts", "repos"]);
// A name counts as news when several headlines from more than one source carry it.
const MIN_HEADLINES = 4;
const MIN_SOURCES = 2;
const SHOWN = 18;

// Capitalised, but they name nothing in particular.
const GENERIC = new Set(
  `ai ceo cto cfo ipo llm llms api apis hn vc gpu gpus agi us u.s uk eu i'm show ask tell
january february march april may june july august september october november december
monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/),
);

const tokens = (title: string) =>
  [...title.matchAll(/[\p{L}\p{N}](?:[\p{L}\p{N}.+#&-]*[\p{L}\p{N}+#])?/gu)].map((m) => ({ text: m[0], at: m.index, key: m[0].toLowerCase() }));
type Token = ReturnType<typeof tokens>[number];
const capital = (w: string) => /^\p{Lu}|\p{Ll}\p{Lu}/u.test(w);

// Words written with a capital in the middle of sentence-case headlines are names. The first
// word of a headline and headlines In Title Case say nothing either way about their words,
// except that a lower-case word in them is not a name.
function nameWords(titles: Token[][]): Set<string> {
  const seen = new Map<string, { capital: number; lower: number }>();
  for (const all of titles) {
    const rest = all.slice(1);
    const long = rest.filter((t) => t.text.length > 3 && /^\p{L}/u.test(t.text));
    const titleCase = long.filter((t) => capital(t.text)).length > 0.6 * long.length;
    for (const t of rest) {
      const e = seen.get(t.key) ?? { capital: 0, lower: 0 };
      if (!capital(t.text)) e.lower++;
      else if (!titleCase) e.capital++;
      seen.set(t.key, e);
    }
  }
  const out = new Set<string>();
  for (const [w, e] of seen) if (w.length > 2 && e.capital >= 2 && e.capital >= 3 * e.lower && !GENERIC.has(w)) out.add(w);
  return out;
}

// Every name in the headlines, with the rows that carry it. Two names that nearly always
// come side by side ("Jensen Huang") are one.
function namesIn(rows: TrendRow[]): { name: string; rows: TrendRow[] }[] {
  const titles = rows.map((r) => tokens(r.title));
  const isName = nameWords(titles);
  const at = new Map<string, Set<number>>();
  const spelling = new Map<string, Map<string, number>>();
  const pairs = new Map<string, { a: string; b: string; n: number }>();
  titles.forEach((ts, i) => {
    const pairsHere = new Set<string>();
    ts.forEach((t, j) => {
      if (!isName.has(t.key)) return;
      at.set(t.key, (at.get(t.key) ?? new Set()).add(i));
      const sp = spelling.get(t.key) ?? new Map<string, number>();
      if (capital(t.text)) spelling.set(t.key, sp.set(t.text, (sp.get(t.text) ?? 0) + 1));
      const next = ts[j + 1];
      if (!next || !isName.has(next.key) || next.at !== t.at + t.text.length + 1) return;
      const k = `${t.key} ${next.key}`;
      if (pairsHere.has(k)) return;
      pairsHere.add(k);
      pairs.set(k, { a: t.key, b: next.key, n: (pairs.get(k)?.n ?? 0) + 1 });
    });
  });
  const spelled = (w: string) => [...(spelling.get(w) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? w;
  const joined = new Set<string>();
  const out: { name: string; rows: TrendRow[] }[] = [];
  const add = (name: string, ...words: string[]) =>
    out.push({ name, rows: [...new Set(words.flatMap((w) => [...at.get(w)!]))].map((i) => rows[i]) });
  for (const { a, b, n } of [...pairs.values()].sort((x, y) => y.n - x.n)) {
    const [few, many] = [at.get(a)!.size, at.get(b)!.size].sort((x, y) => x - y);
    if (joined.has(a) || joined.has(b) || n < 3 || n < 0.8 * few || n < 0.6 * many) continue;
    joined.add(a).add(b);
    add(`${spelled(a)} ${spelled(b)}`, a, b);
  }
  for (const w of at.keys()) if (!joined.has(w)) add(spelled(w), w);
  return out;
}

// Trends as of `today`, from the stories of the 28 days up to it.
export function trends(rows: TrendRow[], today: string): Trends {
  const end = Date.parse(`${today}T00:00:00Z`);
  const weekStart = iso(end - 6 * DAY_MS);

  const days = Array.from({ length: 14 }, (_, i) => iso(end - (13 - i) * DAY_MS));
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  const perTopic = TOPICS.map((t) => ({ topic: t.id, label: t.label, counts: days.map(() => 0), total: 0 }));
  const byTopic = new Map(perTopic.map((p) => [p.topic, p]));
  const older = new Set<string>();
  for (const r of rows) {
    if (r.edition < weekStart) older.add(r.edition);
    const p = byTopic.get(r.topic);
    const i = dayIdx.get(r.edition);
    if (p && i != null) {
      p.counts[i]++;
      p.total++;
    }
  }

  // Only days that have an edition count, so a young archive isn't averaged over empty weeks.
  const weeks = older.size >= 7 ? older.size / 7 : 0;
  const names = namesIn(rows.filter((r) => !NOT_NEWS.has(r.topic)))
    .map(({ name, rows }) => {
      const now = rows.filter((r) => r.edition >= weekStart).sort((a, b) => b.edition.localeCompare(a.edition));
      return {
        name,
        week: now.length,
        before: weeks ? (rows.length - now.length) / weeks : 0,
        sources: new Set(now.map((r) => r.source)).size,
        latest: now.slice(0, 6).map(({ title, url }) => ({ title, url })),
      };
    })
    .filter((n) => n.week >= MIN_HEADLINES && n.sources >= MIN_SOURCES)
    .sort((a, b) => b.week - a.week || a.before - b.before)
    .slice(0, SHOWN)
    .map(({ sources, ...n }): Name => n);
  // Up by more than half of what counts that small vary by on their own.
  const lead = weeks ? names.find((n) => n.week - n.before > 0.5 * Math.sqrt(n.before + 1)) : undefined;

  return { days, perTopic, names, lead, weeks };
}

export async function computeTrends(env: Env, today: string): Promise<Trends> {
  return trends(await storiesSince(env, iso(Date.parse(`${today}T00:00:00Z`) - 27 * DAY_MS)), today);
}
