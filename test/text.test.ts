import { describe, expect, it } from "vitest";
import { mergePosts, parseBsky } from "../src/social";
import { tidy } from "../src/summarize";
import { personalize } from "../src/taste";
import { words } from "../src/trends";

describe("tidy", () => {
  it("returns undefined for SKIP", () => {
    expect(tidy("SKIP", "Title")).toBe(undefined);
  });
  it("strips a Summary: prefix and quotes", () => {
    expect(tidy('Summary: "OpenAI released a new model that writes code faster."', "OpenAI ships model")).toBe(
      "OpenAI released a new model that writes code faster.",
    );
  });
  it("rejects short replies", () => {
    expect(tidy("Too short here", "x")).toBe(undefined);
  });
  it("strips think blocks", () => {
    expect(tidy("<think>reasoning</think> The company raised money from investors today.", "T")).toBe(
      "The company raised money from investors today.",
    );
  });
  it("cuts long replies at a sentence end below 260 characters", () => {
    const long = tidy("Word word word word word word word word word. ".repeat(10), "T");
    expect(long!.length).toBe(229);
    expect(long!.endsWith(".")).toBe(true);
  });
});

describe("words", () => {
  it("extracts headline keywords", () => {
    expect([...words("The New OpenAI Model Launches GPT-5.5 for Developers")]).toEqual([
      "openai",
      "model",
      "gpt-5.5",
      "developers",
    ]);
  });
});

describe("mergePosts", () => {
  it("keeps the first copy of the same text, newest first", () => {
    const merged = mergePosts([
      [{ title: "Hello world https://t.co/x", url: "x1", date: "2026-11-27T10:00:00Z", source: "s" }],
      [
        { title: "hello WORLD", url: "b1", date: "2026-11-27T11:00:00Z", source: "s" },
        { title: "Other", url: "b2", date: "2026-11-27T12:00:00Z", source: "s" },
      ],
    ]);
    expect(merged.map((i) => i.url)).toEqual(["b2", "x1"]);
  });
});

describe("parseBsky", () => {
  it("skips reposts and replies", () => {
    const json = JSON.stringify({ feed: [
      { post: { uri: "at://did:plc:x/app.bsky.feed.post/abc", author: { handle: "anthropic.com", displayName: "Anthropic" }, record: { text: "Hello from Bluesky", createdAt: "2026-11-27T09:00:00.000Z" } } },
      { post: { uri: "at://did:plc:x/app.bsky.feed.post/rp", author: { handle: "anthropic.com" }, record: { text: "A repost" } }, reason: { $type: "repost" } },
      { post: { uri: "at://did:plc:x/app.bsky.feed.post/re", author: { handle: "anthropic.com" }, record: { text: "A reply", reply: {} } } },
    ] });
    expect(parseBsky(json, "x-anthropicai")).toEqual([
      { title: "Hello from Bluesky", url: "https://bsky.app/profile/anthropic.com/post/abc", date: "2026-11-27T09:00:00.000Z", source: "x-anthropicai", by: "Anthropic", meta: "@anthropic.com" },
    ]);
  });
});

describe("personalize", () => {
  const item = { title: "x", url: "u", source: "openai" };
  it("gives no boost with an empty profile", () => {
    expect(personalize(item, "ai", { builtAt: 0, signals: 40, src: {}, topic: {}, words: {} })).toEqual({ boost: 0 });
  });
  it("boosts a liked source", () => {
    expect(personalize(item, "ai", { builtAt: 0, signals: 40, src: { openai: 2 }, topic: {}, words: {} })).toEqual({
      boost: 1.6,
      why: "Moved up: you often like OpenAI News",
    });
  });
});
