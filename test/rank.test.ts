import { describe, expect, it } from "vitest";
import { important, rank, topPicks, type Ranked } from "../src/rank";

const mk = (score: number, topic = "ai", source = "openai", extra: Partial<Ranked> = {}): Ranked =>
  ({ title: `t${score}`, url: `https://x.com/${topic}/${score}`, source, score, topic, ...extra }) as Ranked;

describe("rank", () => {
  it("orders by source weight", () => {
    const now = Date.parse("2026-11-28T00:00:00Z");
    const result = rank(
      [
        { title: "Startup thing", url: "https://s.com/1", source: "tc-startups" },
        { title: "Model thing", url: "https://o.com/1", source: "openai" },
      ],
      now,
    );
    expect(result.map((r) => [r.url, r.topic])).toEqual([
      ["https://o.com/1", "ai"],
      ["https://s.com/1", "startups"],
    ]);
    expect(result[0].score).toBeCloseTo(2.8);
    expect(result[1].score).toBeCloseTo(2.1);
  });
});

describe("important", () => {
  it("keeps the best three per topic above the floor and always keeps posts", () => {
    const { kept, dropped } = important([mk(2.0), mk(1.0), mk(0.9), mk(0.85), mk(0.5), mk(0.1, "posts", "x-naval")]);
    expect(kept.map((k) => k.score)).toEqual([2, 1, 0.9, 0.1]);
    expect(dropped).toBe(2);
  });
});

describe("topPicks", () => {
  it("takes at most two per source", () => {
    expect(topPicks([mk(5), mk(4), mk(3), mk(2, "tech", "hn")]).map((x) => x.url)).toEqual([
      "https://x.com/ai/5",
      "https://x.com/ai/4",
      "https://x.com/tech/2",
    ]);
  });
  it("moves a pictured story to the lead", () => {
    expect(
      topPicks([mk(5), mk(4), mk(3), mk(2, "tech", "hn", { image: "https://i.com/a.jpg" })]).map((x) => x.url),
    ).toEqual(["https://x.com/tech/2", "https://x.com/ai/5", "https://x.com/ai/4"]);
  });
});
