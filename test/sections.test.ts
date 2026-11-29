import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/index";
import type { Item } from "../src/parse";
import { rank } from "../src/rank";
import { addSections } from "../src/sections";

afterEach(() => vi.restoreAllMocks());

const story = (n: number, over: Partial<Item> = {}): Item => ({ title: `Story ${n}`, url: `https://example.com/${n}`, source: "hn", ...over });

// A checker that puts each story where `pick` says, and what it was shown.
function checker(pick: (state: string) => unknown) {
  const shown: string[] = [];
  const run = async (_: string, input: { state: string; questions: Record<string, { type: string }> }) => {
    shown.push(input.state);
    const [[name, q]] = Object.entries(input.questions);
    if (q.type !== "choice") throw new Error("not a choice");
    return { answers: { [name]: { choice: pick(input.state) } } };
  };
  return { shown, env: { AI: { run } } as unknown as Env };
}
const section = (it: Item) => rank([it], 0)[0].topic;

describe("addSections", () => {
  it.each([
    ["ai", "ai"],
    ["dev", "dev"],
    ["startups", "startups"],
    ["tech", "tech"],
    ["other", "tech"], // the paper has no section for it
  ])("puts a Hacker News story that belongs in %s in the %s section", async (choice, topic) => {
    const items = [story(1)];
    expect(await addSections(checker(() => choice).env, items)).toBe(1);
    expect(section(items[0])).toBe(topic);
  });

  it("shows the checker the headline and what the story says", async () => {
    const { shown, env } = checker(() => "ai");
    await addSections(env, [story(1, { brief: "Acme trained a model.", summary: "An excerpt" }), story(2, { summary: "An excerpt" }), story(3)]);
    expect(shown.sort()).toEqual(["Story 1\nAcme trained a model.", "Story 2\nAn excerpt", "Story 3\n"]);
  });

  it("asks once about each story, and only about Hacker News", async () => {
    const { shown, env } = checker((s) => (s.startsWith("Story 1") ? "other" : "dev"));
    const items = [story(1), story(2), story(3, { source: "openai" }), story(4, { source: "openai", also: ["hn"] })];
    expect(await addSections(env, items)).toBe(2);
    expect(items.map(section)).toEqual(["tech", "dev", "ai", "ai"]);
    expect(await addSections(env, items)).toBe(0);
    expect(shown).toHaveLength(2);
  });

  it.each([["an answer that isn't a section", "sports"], ["a word every object has", "toString"], ["no answer", undefined]])(
    "leaves a story with %s in Technology, logs it and asks again next time",
    async (_, choice) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const items = [story(1), story(2)];
      expect(await addSections(checker((s) => (s.startsWith("Story 1") ? choice : "ai")).env, items)).toBe(1);
      expect(items.map(section)).toEqual(["tech", "ai"]);
      expect(warn).toHaveBeenCalledOnce();
      expect(await addSections(checker(() => "dev").env, items)).toBe(1);
      expect(items.map(section)).toEqual(["dev", "ai"]);
    },
  );

  it("sorts at most 30 stories a run", async () => {
    const items = Array.from({ length: 31 }, (_, i) => story(i));
    expect(await addSections(checker(() => "ai").env, items)).toBe(30);
  });

  it("does nothing without the model", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const items = [story(1)];
    expect(await addSections({} as Env, items)).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    expect(section(items[0])).toBe("tech");
  });
});
