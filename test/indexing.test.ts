import { timingSafeEqual } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import worker, { type Edition, type Env } from "../src/index";
import type { Item } from "../src/parse";
import { SOURCES } from "../src/sources";

// What search engines and link previews are given, read from the Worker's own answers.

const SITE = "https://news.tseku.dev";
const LATEST = "2026-11-29";
const OLD = "2026-11-28";
const GONE = "2026-11-27"; // listed, but its edition is missing
const GENERATED = "2026-11-28T23:00:07.000Z";

const ai = SOURCES.filter((s) => s.topic === "ai");
const story = (title: string, n = 0): Item => ({ title, url: `https://example.com/${encodeURIComponent(title)}`, source: ai[n].id });
const edition = (date: string, ...items: Item[]): Edition => ({ date, generatedAt: GENERATED, items, report: {} });

const NASTY = `Rust's "unsafe" </title><script>alert(1)</script> & you`;
const NASTY_ESCAPED = "Rust&#39;s &quot;unsafe&quot; &lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; you";
const CYRILLIC = "Монголын стартап 5 сая доллар босгожээ";

const SEED: Record<string, unknown> = {
  latest: LATEST,
  dates: [LATEST, OLD, GONE],
  [`edition:${LATEST}`]: edition(LATEST, story(NASTY)),
  [`edition:${OLD}`]: edition(OLD, story(CYRILLIC)),
  bootstrap: "1", // never start a real run
};

// KV over a plain object, and a D1 with nothing in it.
function env(over: Record<string, unknown> = {}): Env {
  const kv = { ...SEED, ...over };
  const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
  const stmt = { bind: () => stmt, all: async () => ({ results: [] }), first: async () => null, run: async () => ({ meta: { changes: 0 } }) };
  return {
    NEWS: {
      get: async (k: string, type?: string) => (kv[k] == null ? null : type === "json" ? structuredClone(kv[k]) : text(kv[k])),
      put: async () => {},
      delete: async () => {},
    },
    DB: { prepare: () => stmt, batch: async () => [] },
    ADMIN_TOKEN: "open sesame",
  } as unknown as Env;
}

const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
const get = (path: string, e = env(), headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://news.tseku.dev${path}`, { headers }), e, ctx);
const body = async (path: string, e = env()) => (await get(path, e)).text();

const attr = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1]);
const head = (html: string) => {
  const h = html.slice(0, html.indexOf("<style>"));
  return {
    title: attr(h, /<title>([^<]*)<\/title>/g),
    description: attr(h, /<meta name="description" content="([^"]*)">/g),
    canonical: attr(h, /<link rel="canonical" href="([^"]*)">/g),
    robots: attr(h, /<meta name="robots" content="([^"]*)">/g),
    og: Object.fromEntries([...h.matchAll(/<meta property="og:([a-z_]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]])),
  };
};
const headOf = async (path: string, e = env()) => head(await body(path, e));

// Node has no crypto.subtle.timingSafeEqual; Workers do.
beforeAll(() => {
  Object.defineProperty(crypto.subtle, "timingSafeEqual", { value: timingSafeEqual, configurable: true });
});
async function signedIn(): Promise<Record<string, string>> {
  const res = await worker.fetch(
    new Request(`${SITE}/login`, { method: "POST", headers: { origin: SITE }, body: new URLSearchParams({ token: "open sesame" }) }),
    env(),
    ctx,
  );
  return { cookie: res.headers.get("set-cookie")!.split(";")[0] };
}

describe("/sitemap.xml", () => {
  const entries = (xml: string) =>
    [...xml.matchAll(/<url><loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?<\/url>/g)].map((m) => [m[1], m[2]]);

  it("lists each page once, today's edition only at /, with lastmod where it is known", async () => {
    const res = await get("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(entries(await res.text())).toEqual([
      [`${SITE}/`, GENERATED],
      [`${SITE}/archive`, undefined],
      [`${SITE}/trends`, undefined],
      [`${SITE}/d/${OLD}`, OLD],
      [`${SITE}/d/${GONE}`, GONE],
    ]);
  });

  it("gives / no lastmod when its edition is missing", async () => {
    expect(entries(await body("/sitemap.xml", env({ [`edition:${LATEST}`]: null })))[0]).toEqual([`${SITE}/`, undefined]);
  });

  it("is never the building page, even before the first edition", async () => {
    const res = await get("/sitemap.xml", env({ latest: null, dates: null }));
    expect(res.headers.get("content-type")).toContain("application/xml");
    expect(entries(await res.text()).map(([loc]) => loc)).toEqual([`${SITE}/`, `${SITE}/archive`, `${SITE}/trends`]);
  });
});

describe("/robots.txt", () => {
  it("allows everything and names the sitemap, as a file that is valid on its own", async () => {
    const lines = (await body("/robots.txt")).split("\n").filter(Boolean);
    expect(lines).toEqual(["User-agent: *", "Allow: /", `Sitemap: ${SITE}/sitemap.xml`]);
  });
});

describe("canonical link", () => {
  it.each([
    ["/", "/"],
    ["/?all", "/"],
    ["/?utm_source=x", "/"],
    [`/d/${LATEST}`, "/"],
    [`/d/${LATEST}?all`, "/"],
    [`/d/${OLD}`, `/d/${OLD}`],
    [`/d/${OLD}?all`, `/d/${OLD}`],
    ["/archive", "/archive"],
    ["/archive/", "/archive"],
    ["/trends", "/trends"],
  ])("%s points at %s and may be indexed", async (path, to) => {
    const h = await headOf(path);
    expect(h.canonical).toEqual([SITE + to]);
    expect(h.og.url).toBe(SITE + to);
    expect(h.robots).toEqual([]);
  });
});

describe("titles and descriptions", () => {
  it.each(["/", `/d/${OLD}`, "/archive", "/trends"])("%s has Open Graph tags that say what its title and description say", async (path) => {
    const h = await headOf(path);
    expect(h.og).toMatchObject({ type: "website", site_name: "The Tseku Daily", title: h.title[0], description: h.description[0] });
  });

  it("differ from page to page", async () => {
    const pages = await Promise.all(["/", `/d/${OLD}`, "/archive", "/trends"].map((p) => headOf(p)));
    expect(new Set(pages.map((h) => h.title[0])).size).toBe(4);
    expect(new Set(pages.map((h) => h.description[0])).size).toBe(4);
  });

  it("give an edition's date in words and its lead headline", async () => {
    const h = await headOf(`/d/${OLD}`);
    expect(h.title[0]).toContain("28 November 2026");
    expect(h.description[0]).toContain(CYRILLIC);
  });

  it("escape a headline everywhere", async () => {
    const html = await body("/");
    expect(head(html).description[0]).toContain(NASTY_ESCAPED);
    expect(head(html).og.description).toContain(NASTY_ESCAPED);
    expect(html).not.toContain("<script>alert(1)");
  });

  it("stay short enough to be shown whole when headlines are long", async () => {
    const long = [0, 1, 2].map((n) => story(`Story ${n} ${"goes on and on ".repeat(20)}`, n));
    const h = await headOf("/", env({ [`edition:${LATEST}`]: edition(LATEST, ...long) }));
    expect(h.description[0].length).toBeLessThanOrEqual(200);
    expect(h.description[0]).toMatch(/^Story \d goes on/);
  });

  it("still name the day when an edition has no stories", async () => {
    const h = await headOf("/", env({ [`edition:${LATEST}`]: edition(LATEST) }));
    expect(h.title[0]).toContain("29 November 2026");
    expect(h.description[0]).toContain("29 November 2026");
  });

  it("describe /trends by the names in the news, escaped", async () => {
    const e = env();
    const titles = Array.from({ length: 6 }, (_, i) => `The plan of AT&T-Labs for today ${i}`);
    const results = titles.map((title, i) => ({ title, topic: "ai", edition: LATEST, url: `https://example.com/${i}`, source: ai[i % 2].id }));
    const stmt = { bind: () => stmt, all: async () => ({ results }) };
    e.DB = { prepare: () => stmt } as unknown as D1Database;
    expect((await headOf("/trends", e)).description[0]).toContain("AT&amp;T-Labs");
  });
});

describe("noindex", () => {
  it.each([
    ["/login", {}],
    ["/search", {}],
    ["/search?q=anthropic", {}],
    ["/nowhere", {}],
    [`/d/${GONE}`, {}],
    ["/", { [`edition:${LATEST}`]: null }],
    ["/", { latest: null }], // the building page
  ])("is on %s %o, with no canonical link or Open Graph tags", async (path, over) => {
    const h = await headOf(path, env(over));
    expect(h.robots).toEqual(["noindex"]);
    expect(h.canonical).toEqual([]);
    expect(h.og).toEqual({});
  });

  it("is on /saved", async () => {
    const res = await get("/saved", env(), await signedIn());
    expect(res.status).toBe(200);
    expect(head(await res.text()).robots).toEqual(["noindex"]);
  });
});

describe("a missing edition", () => {
  it("is a passing failure on /, so it isn't indexed or dropped", async () => {
    const res = await get("/", env({ [`edition:${LATEST}`]: null }));
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("<h1>Not found</h1>");
  });

  it("is not found on its own address", async () => {
    expect((await get(`/d/${GONE}`)).status).toBe(404);
  });
});

describe("signed-in pages", () => {
  it.each(["/", `/d/${OLD}`, "/archive", "/trends"])("%s is not cached and keeps the head it had", async (path) => {
    const res = await get(path, env(), await signedIn());
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain('href="/logout"');
    const h = head(html);
    expect(h.title[0]).toMatch(/^news\.tseku\.dev · (2026-11-2[89]|archive|trends)$/);
    expect(h.description).toEqual(["A daily brief of technology, AI, software development, startups and Mongolian startup news."]);
    expect([h.canonical, h.robots, h.og]).toEqual([[], [], {}]);
  });
});
