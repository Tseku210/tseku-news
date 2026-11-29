import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/index";
import type { Item } from "../src/parse";
import { coverage } from "../src/rank";
import { sameStories } from "../src/same";

afterEach(() => vi.restoreAllMocks());

const story = (title: string, source: string, over: Partial<Item> = {}): Item => ({ title, url: `https://${source}.test/${encodeURIComponent(title)}`, source, ...over });

// A checker that answers with `verdict`, and the pairs it was shown.
function checker(verdict: (state: string) => unknown) {
  const shown: string[] = [];
  const run = async (_: string, input: { state: string; questions: Record<string, unknown> }) => {
    shown.push(input.state);
    return { answers: Object.fromEntries(Object.keys(input.questions).map((k) => [k, { noul: verdict(input.state) }])) };
  };
  return { shown, env: { AI: { run } } as unknown as Env };
}
const alike = (n: number) => () => n;

// Two stories that share no headline words, and two that share enough to look the same.
const APART = [story("Nvidia ships a chip", "openai"), story("Jensen Huang unveils Rubin", "tc-ai")];
const WORDS = [story("Nvidia Rubin chip ships early", "openai"), story("Nvidia Rubin chip delayed again", "tc-ai")];
const joined = (list: Item[]) => ({ [list[0].url]: [list[1].source], [list[1].url]: [list[0].source] });

describe("sameStories", () => {
  it.each([
    ["alike, and the checker says the same", APART, 0.62, 0.5, true],
    ["alike, and the checker says not", APART, 0.95, 0.49, false],
    ["not alike, with different headlines", APART, 0.61, 1, false],
    ["sharing a headline, and the checker says the same", WORDS, 0, 0.5, true],
    ["sharing a headline, and the checker says not", WORDS, 0.95, 0.49, false],
  ])("two stories that are %s", async (_, pair, similarity, same, together) => {
    expect((await sameStories(checker(() => same).env, pair, alike(similarity))).by).toEqual(together ? joined(pair) : {});
  });

  it("shows the checker both headlines and what the stories say", async () => {
    const { shown, env } = checker(() => 1);
    await sameStories(env, [{ ...APART[0], brief: "It is fast.", summary: "Excerpt" }, { ...APART[1], summary: "It is early." }], alike(0.7));
    expect(shown).toEqual(["Item A: Nvidia ships a chip\nIt is fast.\n\nItem B: Jensen Huang unveils Rubin\nIt is early."]);
  });

  it.each([
    ["from one source", [APART[0], { ...APART[1], source: "openai" }]],
    ["with one link", [APART[0], { ...APART[1], url: APART[0].url }]],
    ["when one is a post", [APART[0], { ...APART[1], source: "x-naval" }]],
    ["when one is a repo", [APART[0], { ...APART[1], source: "gh-trending" }]],
  ])("doesn't ask about two stories %s", async (_, pair) => {
    const { shown, env } = checker(() => 1);
    expect((await sameStories(env, pair, alike(0.99))).by).toEqual({});
    expect(shown).toEqual([]);
  });

  // Without an answer: a shared headline or a similarity of 0.8 settles it.
  const settled: [string, Item[], number, boolean][] = [
    ["a little alike", APART, 0.79, false],
    ["very alike", APART, 0.8, true],
    ["sharing a headline", WORDS, 0, true],
  ];
  it.each(settled)("when the checker fails, two stories %s", async (_, pair, similarity, together) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sameStories(checker(() => undefined).env, pair, alike(similarity))).toEqual({ by: together ? joined(pair) : {}, pairs: {} });
    expect(warn).toHaveBeenCalledOnce();
  });
  it.each(settled)("without the model, two stories %s", async (_, pair, similarity, together) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await sameStories({} as Env, pair, alike(similarity))).by).toEqual(together ? joined(pair) : {});
    expect(warn).not.toHaveBeenCalled();
  });

  it("asks first about pairs that it would join without an answer", async () => {
    const crowd = Array.from({ length: 40 }, (_, i) => story(`Left${i}`, "openai"));
    const { shown, env } = checker(() => 0);
    const { by: got } = await sameStories(env, [...crowd, ...WORDS], (a) => (a.title.startsWith("Left") ? 0.7 : 0));
    expect(shown).toHaveLength(40);
    expect(got).toEqual({});
  });

  it("asks about 40 pairs at most, the most alike first", async () => {
    const left = Array.from({ length: 42 }, (_, i) => story(`Left${i}`, "openai"));
    const right = story("Right", "tc-ai");
    const { shown, env } = checker(() => 0);
    const { by: got } = await sameStories(env, [...left, right], (a) => 0.9 - Number(a.title.slice(4)) / 1000);
    expect(shown).toHaveLength(40);
    expect(Object.keys(got).sort()).toEqual([left[40].url, left[41].url, right.url].sort()); // past the cap, as if it weren't there
  });

  it("names each source once", async () => {
    const list = [APART[0], APART[1], { ...APART[1], url: "https://tc-ai.test/2" }];
    expect((await sameStories(checker(() => 1).env, list, alike(0.7))).by[APART[0].url]).toEqual(["tc-ai"]);
  });
});

describe("running the day again", () => {
  const down = () => checker(() => undefined);
  it.each([
    ["one story", 0.9, WORDS, 0, joined(WORDS)],
    ["two stories", 0.1, WORDS, 0, {}],
    ["one story, though they look less alike now", 0.9, APART, 0.7, joined(APART)],
  ])("keeps the answer that a pair is %s", async (_, says, pair, similarity, by) => {
    const first = await sameStories(checker(() => says).env, pair, alike(similarity));
    const { shown, env } = down();
    expect(await sameStories(env, pair, alike(0), first.pairs)).toEqual({ by, pairs: first.pairs });
    expect(shown).toEqual([]);
  });

  it.each([0.9, 0.1])("keeps an answer of %d when the stories come in another order", async (says) => {
    const first = await sameStories(checker(() => says).env, WORDS, alike(0));
    const { shown, env } = down();
    const again = await sameStories(env, WORDS.toReversed(), alike(0), first.pairs);
    expect(again.by).toEqual(first.by);
    expect(Object.fromEntries(coverage(WORDS.toReversed(), again))).toEqual(first.by);
    expect(shown).toEqual([]);
  });

  it("asks again about a pair that got no answer, and about new stories", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = await sameStories(down().env, WORDS, alike(0));
    const fresh = story("Nvidia Rubin chip recalled", "hn");
    const { shown, env } = checker(() => 0);
    expect((await sameStories(env, [...WORDS, fresh], alike(0), first.pairs)).by).toEqual({});
    expect(shown).toHaveLength(3);
  });
});

it("gives up on a checker that never answers", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const c = new AbortController();
    queueMicrotask(() => c.abort());
    return c.signal;
  });
  const env = { AI: { run: () => new Promise(() => {}) } } as unknown as Env;
  expect((await sameStories(env, WORDS, alike(0))).by).toEqual(joined(WORDS));
  expect(String(warn.mock.calls[0].at(-1))).toContain("too long");
});

describe("coverage", () => {
  const related = (list: Item[], cover?: Parameters<typeof coverage>[1]) => Object.fromEntries(coverage(list, cover));

  const pair = (list: Item[]) => list.map((x) => x.url).sort().join(" ");
  it("goes by headline words for a pair without an answer", () => {
    expect(related(WORDS)).toEqual(joined(WORDS));
    expect(related(WORDS, { by: {}, pairs: { [pair(APART)]: false } })).toEqual(joined(WORDS));
  });

  it("takes three shared words for one story only when they are half of the shorter headline", () => {
    const long = (more: string, source: string) => story(`Nvidia Rubin chip ${more}`, source);
    expect(related([long("ships early", "openai"), long("delayed once more", "tc-ai")])).not.toEqual({});
    expect(related([long("factory suppliers report record quarterly demand", "openai"), long("engineers describe cooling problems inside datacenters", "tc-ai")])).toEqual({});
  });

  it("doesn't bring back a pair the checker refused", () => {
    expect(related(WORDS, { by: {}, pairs: { [pair(WORDS)]: false } })).toEqual({});
  });

  it("shows what the daily run found", () => {
    expect(related(APART, { by: joined(APART), pairs: {} })).toEqual(joined(APART));
  });
});
