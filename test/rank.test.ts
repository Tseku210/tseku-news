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

describe("rank: pictures", () => {
  const now = Date.parse("2026-11-28T00:00:00Z");
  const one = (url: string, image?: string, source = "hn") => rank([{ title: "t", url, source, image }], now)[0];

  it.each([
    ["a GitHub card", "https://github.com/a/b/issues/6", "https://opengraph.githubassets.com/10d3/a/b/issues/6"],
    ["an X avatar", "https://x.com/a/status/1", "https://pbs.twimg.com/profile_images/7/S_400x400.jpg"],
    ["a logo", "https://d.tech/blog/post", "https://d.tech/images/DanielSadaLogo.png"],
    ["a site's stock share picture", "https://m.net/posts/agents", "https://m.net/assets/open-graph-image.png"],
    ["a default share picture", "https://docker.com/blog/new", "https://docker.com/social/docker-og-default.png"],
  ])("drops %s, with its bonus", (_, url, image) => {
    const it = one(url, image);
    expect(it.image).toBeUndefined();
    expect(it.score).toBe(one(url).score);
  });

  it.each([
    ["a photo", "https://n.com/a", "https://cdn.n.com/2026/photo.jpg", "hn"],
    ["a share picture made for the article", "https://k.dev/blog/why-slow", "https://k.dev/blog/why-slow/og.png", "hn"],
    ["one whose slug is spelled differently", "https://t.com/posts/studiodisplay", "https://t.com/studio-display/og.png", "hn"],
    ["a home page's share picture", "https://stulle.app/", "https://stulle.app/og.jpg", "hn"],
    ["a word that contains logo", "https://n.com/a-b", "https://n.com/img/catalogo.jpg", "hn"],
    ["a picture in a post", "https://x.com/a/status/1", "https://pbs.twimg.com/media/HYI.jpg", "x-naval"],
  ])("keeps %s", (_, url, image, source) => {
    const it = one(url, image, source);
    expect(it.image).toBe(image);
    expect(it.score).toBeCloseTo(one(url, undefined, source).score + 0.4);
  });

  it("does not lead with a share card", () => {
    const ranked = rank(
      [
        { title: "Farewell", url: "https://github.com/a/b/issues/6", source: "hn", meta: "969 points", image: "https://opengraph.githubassets.com/1/a/b/issues/6" },
        { title: "Model", url: "https://o.com/model", source: "openai", image: "https://cdn.o.com/photo.jpg" },
      ],
      now,
    );
    expect(ranked[0].title).toBe("Farewell");
    expect(topPicks(ranked)[0].title).toBe("Model");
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
