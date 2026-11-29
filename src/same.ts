// Which stories in an edition are one story that two sources ran under different links. Pairs that
// look alike are put to Clef; one it can't answer is settled by how alike they look or whether they
// share a headline. Its answers are kept, so running the day again doesn't change them.

import { each, odds } from "./clef";
import type { Env } from "./index";
import type { Item } from "./parse";
import { isNews, pairOf, sharesHeadline, type Cover } from "./rank";
import { words } from "./trends";

const MAX_PAIRS = 40;
// Similarity of the two embeddings. Two weeks of editions had 85 pairs above ALIKE or with a shared
// headline: 10 were the same story, 69 weren't and 6 could be either.
const ALIKE = 0.62;
const SURE = 0.8;

const SAME = {
  same:
    "Do both items report the same single event or announcement, so that a reader who has read one would learn the same news from the other? " +
    "Two items about the same company, person or scandal that report different developments, reactions or opinions are not the same.",
};

const about = (it: Item) => `${it.title}\n${it.brief ?? it.summary ?? ""}`;

// `known` are the answers from an earlier run of the same day.
export async function sameStories(
  env: Env,
  items: Item[],
  similarity: (a: Item, b: Item) => number,
  known: Cover["pairs"] = {},
): Promise<Cover> {
  const answered = { ...known };
  const news = items.filter(isNews);
  const bags = news.map((it) => words(it.title));
  const pairs: { a: Item; b: Item; close: number; same: boolean }[] = [];
  for (let i = 0; i < news.length; i++)
    for (let j = i + 1; j < news.length; j++) {
      const a = news[i], b = news[j];
      if (a.source === b.source || a.url === b.url) continue;
      const close = similarity(a, b);
      const headline = sharesHeadline(bags[i], bags[j]);
      const before = known[pairOf(a, b)];
      if (before !== undefined || headline || close >= ALIKE) pairs.push({ a, b, close, same: before ?? (headline || close >= SURE) });
    }
  // Those that would be joined without an answer first, in case there are too many to ask about.
  const todo = pairs.filter((p) => !(pairOf(p.a, p.b) in known)).sort((x, y) => Number(y.same) - Number(x.same) || y.close - x.close);
  if (env.AI)
    await each(todo.slice(0, MAX_PAIRS), async (p) => {
      try {
        p.same = answered[pairOf(p.a, p.b)] = (await odds(env, `Item A: ${about(p.a)}\n\nItem B: ${about(p.b)}`, SAME)).same >= 0.5;
      } catch (e) {
        console.warn("same-story check failed", p.a.url, p.b.url, String((e as Error)?.message ?? e).slice(0, 120));
      }
    });

  const out: Record<string, string[]> = {};
  const add = (it: Item, other: Item) => {
    const list = (out[it.url] ??= []);
    if (!list.includes(other.source)) list.push(other.source);
  };
  for (const { a, b, same } of pairs)
    if (same) {
      add(a, b);
      add(b, a);
    }
  return { by: out, pairs: answered };
}
