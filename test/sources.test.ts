import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSource, type Env } from "../src/index";
import { pageCategories } from "../src/parse";
import { rank } from "../src/rank";
import { SOURCES } from "../src/sources";

const NOW = Date.parse("2026-11-27T23:00:00Z");
const LEMON = SOURCES.find((s) => s.id === "lemonpress")!;

// Article pages carry the category inside script data, as escaped JSON, next to
// a menu that links to every category.
const menu = `<nav><a href="/category/technology">Технологи</a><a href="/category/economy">Эдийн засаг</a></nav>`;
const cat = (key: string) => `{\\"key\\":\\"${key}\\",\\"name\\":\\"x\\",\\"taxonomyKey\\":\\"category\\",\\"taxonomyName\\":\\"Category\\"}`;
const article = (...keys: string[]) =>
  `<html><head></head><body>${menu}<script>self.__next_f.push([1,"{\\"categories\\":[${keys.map(cat).join(",")}],\\"additionalValues\\":{}}"])</script></body></html>`;

const entry = (id: string, date = "Fri, 27 Nov 2026 00:30:00 GMT") =>
  `<item><title><![CDATA[Story ${id}]]></title><link>https://lemonpress.mn/post/${id}</link><pubDate>${date}</pubDate></item>`;

// Serve a feed and its article pages; a page given as a number answers with that status.
function serve(pages: Record<string, string | number>, feed = `<rss>${Object.keys(pages).map((id) => entry(id)).join("")}</rss>`) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const page = url.endsWith("/rss.xml") ? feed : pages[url.split("/").pop()!];
    return typeof page === "string" ? new Response(page) : new Response("", { status: page ?? 404 });
  });
  return asked;
}
const collect = async (seen: string[] = []) =>
  (await collectSource(LEMON, new Set(seen), NOW, {} as Env)).map((i) => i.url.split("/").pop());

afterEach(() => vi.unstubAllGlobals());

describe("pageCategories", () => {
  it("reads every category of the article, and not the menu's", () => {
    expect(pageCategories(article("economy", "market"))).toEqual(["economy", "market"]);
  });
  it("reads unescaped JSON too", () => {
    expect(pageCategories(`<script>{"categories":[{"key":"business","taxonomyKey":"category"}]}</script>`)).toEqual(["business"]);
  });
  it("is empty when the page names none", () => {
    expect(pageCategories(menu)).toEqual([]);
    expect(pageCategories(article())).toEqual([]);
  });
});

describe("Lemon Press", () => {
  it("keeps technology, business, market and economy, and nothing else", async () => {
    const keys = ["technology", "business", "market", "economy", "surtalchilgaa", "news", "politics", "world", "interview"];
    serve(Object.fromEntries(keys.map((k) => [k, article(k)])));
    expect(await collect()).toEqual(["technology", "business", "market", "economy"]);
  });
  it("drops an article that is also filed under advertising", async () => {
    serve({ good: article("business"), ad: article("business", "surtalchilgaa") });
    expect(await collect()).toEqual(["good"]);
  });
  it("leaves out an article whose page fails or names no category", async () => {
    serve({ good: article("market"), broken: 500, bare: menu });
    expect(await collect()).toEqual(["good"]);
  });
  it("is a quiet day, not an error, when every article is in another category", async () => {
    serve({ a: article("politics"), b: article("surtalchilgaa") });
    expect(await collect()).toEqual([]);
  });
  it("fails when no page names a category, so a changed layout is noticed", async () => {
    serve({ a: menu, b: menu });
    await expect(collect()).rejects.toThrow(/categor/);
  });
  it("fails when no page can be read", async () => {
    serve({ a: 503, b: 503 });
    await expect(collect()).rejects.toThrow(/503/);
  });
  it("gives its places to kept articles only", async () => {
    const ads = Array.from({ length: LEMON.max + 2 }, (_, i) => [`ad${i}`, article("surtalchilgaa")]);
    serve({ ...Object.fromEntries(ads), good: article("economy") });
    expect(await collect()).toEqual(["good"]);
  });
  it("does not open articles already shown or too old", async () => {
    const asked = serve({ fresh: article("market") }, `<rss>${entry("fresh")}${entry("shown")}${entry("old", "Wed, 18 Nov 2026 00:30:00 GMT")}</rss>`);
    expect(await collect(["https://lemonpress.mn/post/shown"])).toEqual(["fresh"]);
    expect(asked).toEqual(["https://lemonpress.mn/rss.xml", "https://lemonpress.mn/post/fresh"]);
  });
});

describe("iKon, no longer read", () => {
  it("is not a source", () => {
    expect(SOURCES.map((s) => s.id)).not.toContain("ikon-tech");
  });
  it("keeps its old stories in the Mongolia section", () => {
    const [old] = rank([{ title: "Хуучин мэдээ", url: "https://ikon.mn/n/3ryb", source: "ikon-tech" }], NOW);
    expect(old.topic).toBe("mongolia");
  });
});
