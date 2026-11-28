import { describe, expect, it } from "vitest";
import {
  clean,
  decodeEntities,
  imageUrl,
  normalizeUrl,
  parseFeed,
  parseGithubTrending,
  parseHn,
  parseTldrIssue,
  parseUnread,
} from "../src/parse";

describe("normalizeUrl", () => {
  it("lowercases host, strips tracking params, fragment and trailing slash on query paths", () => {
    expect(normalizeUrl("https://Example.com/a/?utm_source=x&id=2#frag")).toBe("https://example.com/a/?id=2");
  });
  it("strips trailing slash from paths", () => {
    expect(normalizeUrl("https://example.com/post/")).toBe("https://example.com/post");
  });
  it("keeps root slash", () => {
    expect(normalizeUrl("https://example.com/")).toBe("https://example.com/");
  });
  it("rejects javascript: urls", () => {
    expect(normalizeUrl("javascript:alert(1)")).toBe(null);
  });
  it("resolves relative urls against a base", () => {
    expect(normalizeUrl("/products/abc", "https://launchpad.mn/")).toBe("https://launchpad.mn/products/abc");
  });
  it("decodes &amp; in urls", () => {
    expect(normalizeUrl("https://a.com/?x=1&amp;y=2")).toBe("https://a.com/?x=1&y=2");
  });
  it("strips fbclid", () => {
    expect(normalizeUrl("https://a.com/p?fbclid=abc")).toBe("https://a.com/p");
  });
});

describe("decodeEntities and clean", () => {
  it("decodes one level only", () => {
    expect(decodeEntities("&amp;lt;")).toBe("&lt;");
  });
  it("decodes numeric and named entities, leaves unknown", () => {
    expect(decodeEntities("&#x41;&#66;&hellip;&unknown;")).toBe("AB…&unknown;");
  });
  it("strips CDATA and tags", () => {
    expect(clean("<![CDATA[<p>Hello &amp; <b>world</b></p>]]>")).toBe("Hello & world");
  });
  it("truncates at a word with an ellipsis", () => {
    expect(clean("one two three four", 9)).toBe("one two…");
  });
});

describe("imageUrl", () => {
  it("rejects http", () => {
    expect(imageUrl("http://a.com/x.jpg")).toBe(undefined);
  });
  it("rejects gif", () => {
    expect(imageUrl("https://a.com/pixel.gif")).toBe(undefined);
  });
  it("rejects svg", () => {
    expect(imageUrl("https://a.com/x.svg")).toBe(undefined);
  });
  it("resolves relative urls", () => {
    expect(imageUrl("/img/a.jpg", "https://b.com/")).toBe("https://b.com/img/a.jpg");
  });
});

describe("parseFeed", () => {
  it("parses RSS with a limit", () => {
    const rss = `<rss><channel><item><title>First &amp; best</title><link>https://ex.com/a?utm_source=rss</link><description>&lt;p&gt;Summary text&lt;/p&gt;</description><pubDate>23 Nov 2026 10:00:00 GMT</pubDate></item><item><title>Two</title><link>https://ex.com/2</link></item><item><title>Three</title><link>https://ex.com/3</link></item></channel></rss>`;
    expect(parseFeed(rss, "src", 2)).toEqual([
      { title: "First & best", url: "https://ex.com/a", summary: "Summary text", date: "2026-11-23T10:00:00.000Z", source: "src" },
      { title: "Two", url: "https://ex.com/2", source: "src" },
    ]);
  });
  it("parses Atom", () => {
    const atom = `<feed><entry><title>Atom post</title><link rel="alternate" href="https://ex.com/atom-post/"/><summary>Short</summary><updated>2026-11-20T08:00:00Z</updated></entry></feed>`;
    expect(parseFeed(atom, "src")).toEqual([
      { title: "Atom post", url: "https://ex.com/atom-post", summary: "Short", date: "2026-11-20T08:00:00.000Z", source: "src" },
    ]);
  });
});

describe("parseHn", () => {
  it("drops low-point stories, sorts by points, falls back to the discussion link", () => {
    const json = JSON.stringify({ hits: [
      { title: "Low", url: "https://a.com/low", points: 50, objectID: "1" },
      { title: "High", url: "https://a.com/high", points: 300, objectID: "2", num_comments: 10, created_at: "2026-11-27T00:00:00.000Z" },
      { title: "Ask HN: x", points: 150, objectID: "3" },
    ] });
    expect(parseHn(json, "hn", 100)).toEqual([
      { title: "High", url: "https://a.com/high", date: "2026-11-27T00:00:00.000Z", source: "hn", meta: "300 points · 10 comments", discuss: "https://news.ycombinator.com/item?id=2" },
      { title: "Ask HN: x", url: "https://news.ycombinator.com/item?id=3", source: "hn", meta: "150 points · 0 comments", discuss: "https://news.ycombinator.com/item?id=3" },
    ]);
  });
});

describe("parseTldrIssue", () => {
  it("skips sponsors and links back to tldr.tech", () => {
    const html = `<h3>Big Tech</h3><a href="https://ex.com/story?utm_source=tldr"><strong>Story One (3 minute read)</strong></a><div>Story one summary text.</div><a href="https://sponsor.com/x"><strong>Buy this (Sponsor)</strong></a><div>ad</div><a href="https://tldr.tech/ai/2026-11-27"><strong>Self link (Website)</strong></a><h3>Next</h3>`;
    expect(parseTldrIssue(html, "tldr-ai", "2026-11-27T00:00:00.000Z")).toEqual([
      { title: "Story One", url: "https://ex.com/story", summary: "Story one summary text.", date: "2026-11-27T00:00:00.000Z", source: "tldr-ai", meta: "3 min read" },
    ]);
  });
});

describe("parseGithubTrending", () => {
  it("parses a repo row", () => {
    const html = `<article class="Box-row"><h2 class="h3"><a href="/owner/repo-name">owner / repo-name</a></h2><p class="col-9">A fast thing.</p><span itemprop="programmingLanguage">Rust</span><span>1,234 stars today</span></article>`;
    expect(parseGithubTrending(html, "gh-trending", 25)).toEqual([
      { title: "owner / repo-name", url: "https://github.com/owner/repo-name", summary: "A fast thing.", source: "gh-trending", meta: "★ 1,234 today · Rust" },
    ]);
  });
});

describe("parseUnread", () => {
  it("keeps only dated cards", () => {
    const html = `<main><div class="unread-content"><a href="/c/my-story">x</a><div class="title">Монгол түүх</div><span>11 сарын 17, 2026</span><span>5 мин</span></div><div class="unread-content"><a href="/c/undated">y</a><div class="title">Огноогүй нийтлэл</div></div></main>`;
    expect(parseUnread(html, "unread", 40)).toEqual([
      { title: "Монгол түүх", url: "https://unread.today/c/my-story", date: "2026-11-16T16:00:00.000Z", source: "unread", meta: "5 min read" },
    ]);
  });
});
