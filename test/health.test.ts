import { describe, expect, it } from "vitest";
import { attention, nextHealth } from "../src/health";
import { requireRecentX } from "../src/social";

const SRC = [
  { id: "feed", name: "Feed", kind: "rss" as const, topic: "ai" as const },
  { id: "blog", name: "Blog", kind: "rss" as const, topic: "blogs" as const },
  { id: "x-a", name: "A", kind: "social" as const, topic: "posts" as const },
];

describe("nextHealth", () => {
  it("records the first run", () => {
    expect(nextHealth({}, { feed: "3 new", blog: "0 new" }, "2026-11-01")).toEqual({
      feed: { firstSeen: "2026-11-01", lastNew: "2026-11-01" },
      blog: { firstSeen: "2026-11-01" },
    });
  });

  it("keeps the first day of a run of errors and clears it on success", () => {
    let h = nextHealth({}, { feed: "error: HTTP 503" }, "2026-11-01");
    h = nextHealth(h, { feed: "error: HTTP 500" }, "2026-11-02");
    expect(h.feed).toEqual({ firstSeen: "2026-11-01", failingSince: "2026-11-01", lastError: "HTTP 500" });
    h = nextHealth(h, { feed: "0 new" }, "2026-11-03");
    expect(h.feed).toEqual({ firstSeen: "2026-11-01" });
  });

  it("leaves a source that did not run as it was", () => {
    const h = nextHealth({ feed: { firstSeen: "2026-11-01", lastNew: "2026-11-01" } }, { feed: "not run" }, "2026-11-05");
    expect(h.feed).toEqual({ firstSeen: "2026-11-01", lastNew: "2026-11-01" });
  });
});

describe("attention", () => {
  it("ignores a single day of errors", () => {
    expect(attention({ feed: { firstSeen: "2026-11-01", lastNew: "2026-11-28", failingSince: "2026-11-28", lastError: "x" } }, "2026-11-28", SRC)).toEqual([]);
  });

  it("flags errors on two days", () => {
    expect(attention({ feed: { firstSeen: "2026-11-01", failingSince: "2026-11-27", lastError: "HTTP 500" } }, "2026-11-28", SRC)).toEqual([
      { name: "Feed", note: "failing since 2026-11-27: HTTP 500" },
    ]);
  });

  it("flags three quiet weeks, but not for blogs or posts", () => {
    const old = { firstSeen: "2026-10-01", lastNew: "2026-11-01" };
    expect(attention({ feed: old, blog: old, "x-a": old }, "2026-11-28", SRC)).toEqual([
      { name: "Feed", note: "nothing new since 2026-11-01" },
    ]);
  });

  it("counts from the first run when there was never anything new", () => {
    expect(attention({ feed: { firstSeen: "2026-11-01" } }, "2026-11-28", SRC)).toEqual([
      { name: "Feed", note: "nothing new since tracking began on 2026-11-01" },
    ]);
  });

  it("does not flag 20 quiet days", () => {
    expect(attention({ feed: { firstSeen: "2026-11-01", lastNew: "2026-11-08" } }, "2026-11-28", SRC)).toEqual([]);
  });
});

describe("requireRecentX", () => {
  const now = Date.parse("2026-11-28T00:00:00Z");
  const post = (date: string) => ({ title: "p", url: `u${date}`, date, source: "x-a" });

  it("passes recent posts through", () => {
    const items = [post("2025-11-01T00:00:00Z"), post("2026-11-27T00:00:00Z")];
    expect(requireRecentX(items, now)).toBe(items);
  });

  it("throws when every post is older than 30 days", () => {
    expect(() => requireRecentX([post("2025-11-20T00:00:00Z")], now)).toThrow(/X_COOKIE/);
  });

  it("passes an empty timeline", () => {
    expect(requireRecentX([], now)).toEqual([]);
  });
});
