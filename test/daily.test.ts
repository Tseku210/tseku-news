import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureIndexed } from "../src/db";
import worker, { runDaily, type Edition, type Env } from "../src/index";
import { SOURCES } from "../src/sources";
import { getCover } from "../src/taste";

// The daily run against a real SQLite with the real migrations, and what the pages show after it.

const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
const DATE = "2026-11-29";
const NOW = Date.parse("2026-11-28T23:00:00Z");

afterEach(() => vi.restoreAllMocks());

function database() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  type Arg = string | number | null | Uint8Array;
  const stmt = (sql: string, args: Arg[] = []) => ({
    bind: (...a: (Arg | ArrayBuffer)[]) => stmt(sql, a.map((x) => (x instanceof ArrayBuffer ? new Uint8Array(x) : x))),
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }),
  });
  const batch = (list: ReturnType<typeof stmt>[]) => Promise.all(list.map((s) => s.run()));
  return { db, DB: { prepare: (sql: string) => stmt(sql), batch } as unknown as D1Database };
}

function kv(store: Map<string, string>) {
  return {
    get: async (k: string, type?: string) => (!store.has(k) ? null : type === "json" ? JSON.parse(store.get(k)!) : store.get(k)),
    put: async (k: string, v: string) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
  } as unknown as KVNamespace;
}

// Two pairs of stories whose headlines share their words, and one pair that only means the same.
const HN = SOURCES.find((s) => s.kind === "hn")!;
const at = (id: string) => SOURCES.find((s) => s.id === id)!.url;
const hit = (title: string, n: number) => ({
  title, url: `https://example.com/${n}`, points: 500, objectID: String(n), num_comments: 0, created_at: "2026-11-28T20:00:00Z",
});
const feed = (title: string, url: string) =>
  `<rss><channel><item><title>${title}</title><link>${url}</link><pubDate>Sat, 28 Nov 2026 20:00:00 GMT</pubDate></item></channel></rss>`;
const WEB: Record<string, () => Response> = {
  [HN.url]: () => Response.json({ hits: [hit("Acme Falcon model released today", 1), hit("Orbit Widget compiler rewrite finished", 2), hit("Quartz gets bought", 3)] }),
  [at("openai")]: () => new Response(feed("Acme Falcon model released worldwide", "https://openai.com/falcon")),
  [at("tc-startups")]: () => new Response(feed("Harbor pays millions for rival", "https://techcrunch.com/harbor")),
  [at("github-blog")]: () => new Response(feed("Orbit Widget compiler rewrite abandoned", "https://github.blog/widget")),
};

// Clef says the Falcon stories are one, and the Quartz stories, and no others. The embeddings of the
// Quartz stories are alike and unlike the rest.
const ONE = [/Falcon/, /Quartz|Harbor/];
function models(sections: Record<string, string>) {
  return {
    run: async (_: string, input: { state?: string; text?: string[]; questions?: Record<string, { type: string }> }) => {
      if (input.text) return { data: input.text.map((t) => (ONE[1].test(t) ? [0, 1] : [1, 0])) };
      if (!input.questions) throw new Error("no writer here");
      const [[name, q]] = Object.entries(input.questions);
      const s = input.state!;
      if (q.type === "choice") return { answers: { [name]: { choice: Object.entries(sections).find(([word]) => s.includes(word))?.[1] } } };
      const same = ONE.some((re) => s.split("Item B:").every((half) => re.test(half)));
      return { answers: { [name]: { noul: same ? 0.97 : 0.03 } } };
    },
  } as unknown as Ai;
}

function world(sections: Record<string, string> = { Falcon: "ai", Widget: "dev", Quartz: "startups" }) {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void) => queueMicrotask(f)) as never); // no pauses between X accounts
  vi.spyOn(globalThis, "fetch").mockImplementation(async (u) => WEB[String(u)]?.() ?? new Response("", { status: 404 }));
  const store = new Map<string, string>();
  const { db, DB } = database();
  const env = { NEWS: kv(store), DB, AI: models(sections) } as Env;
  const edition = () => JSON.parse(store.get(`edition:${DATE}`)!) as Edition;
  const topics = () => Object.fromEntries((db.prepare("SELECT url, topic FROM stories").all() as { url: string; topic: string }[]).map((r) => [r.url, r.topic]));
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const page = async (path: string) => (await worker.fetch(new Request(`https://news.tseku.dev${path}`), env, ctx)).text();
  return { env, store, db, edition, topics, page };
}

describe("the daily run", () => {
  it("files each Hacker News story under its own section in the edition, the database and the feed", async () => {
    const w = world();
    await runDaily(w.env, DATE, NOW);
    expect(Object.fromEntries(w.edition().items.map((i) => [i.url, i.topic]))).toEqual({
      "https://example.com/1": "ai",
      "https://example.com/2": "dev",
      "https://example.com/3": "startups",
      "https://techcrunch.com/harbor": undefined,
      "https://openai.com/falcon": undefined,
      "https://github.blog/widget": undefined,
    });
    expect(w.topics()).toEqual({
      "https://example.com/1": "ai",
      "https://example.com/2": "dev",
      "https://example.com/3": "startups",
      "https://techcrunch.com/harbor": "startups",
      "https://openai.com/falcon": "ai",
      "https://github.blog/widget": "dev",
    });
    const entry = (await w.page("/feed.xml")).split("<item>").find((x) => x.includes("https://example.com/1"));
    expect(entry).toContain("<category>ai</category>");
  });

  it("says which other sources ran a story, only where the checker agreed", async () => {
    const w = world();
    await runDaily(w.env, DATE, NOW);
    const kicks = (await w.page("/")).match(/<div class="kick"[^>]*>.*?<\/div>/g)!.join("\n");
    expect(kicks).toMatch(/title="Also covered by[^"]*OpenAI News/);
    expect(kicks).toMatch(/title="Also covered by[^"]*Hacker News/);
    expect(kicks).toMatch(/title="Also covered by[^"]*TechCrunch Startups/);
    expect(kicks).not.toMatch(/Also covered by[^"]*GitHub Blog/);
  });

  it("stands by the checker's answers when run again while the checker is down", async () => {
    const w = world();
    await runDaily(w.env, DATE, NOW);
    const stories = async () => (await w.page("/")).replace(/<details>.*<\/details>/s, ""); // without each source's count for the run
    const html = await stories();
    w.env.AI = { run: async () => Promise.reject(new Error("down")) } as unknown as Ai;
    await runDaily(w.env, DATE, NOW);
    expect(await stories()).toBe(html);
  });

  it("finds the sections of a story that couldn't be sorted before, when run again", async () => {
    const w = world({ Falcon: "ai" });
    await runDaily(w.env, DATE, NOW);
    expect(w.topics()["https://example.com/2"]).toBe("tech");
    w.env.AI = models({ Widget: "dev" });
    await runDaily(w.env, DATE, NOW);
    expect(w.topics()).toMatchObject({ "https://example.com/1": "ai", "https://example.com/2": "dev" });
  });
});

describe("the search index", () => {
  const ed = (topic?: "ai"): Edition => ({
    date: DATE, generatedAt: "", report: {}, items: [{ title: "A story", url: "https://example.com/1", source: "hn", topic }],
  });

  it("takes the section of a story that a page view indexed before it had one", async () => {
    const w = world();
    await ensureIndexed(w.env, ed());
    expect(w.topics()).toEqual({ "https://example.com/1": "tech" });
    await ensureIndexed(w.env, ed("ai"));
    expect(w.topics()).toEqual({ "https://example.com/1": "ai" });
    expect(w.db.prepare("SELECT count(*) AS n FROM stories_fts WHERE stories_fts MATCH 'story'").get()).toMatchObject({ n: 1 });
  });

  it("takes sections that changed without changing in number", async () => {
    const w = world();
    const two = (a: "ai" | "dev", b: "ai" | "dev"): Edition => ({
      ...ed(), items: [a, b].map((topic, n) => ({ title: "A story", url: `https://example.com/${n}`, source: "hn", topic })),
    });
    await ensureIndexed(w.env, two("ai", "dev"));
    await ensureIndexed(w.env, two("dev", "ai"));
    expect(w.topics()).toEqual({ "https://example.com/0": "dev", "https://example.com/1": "ai" });
  });

  it("keeps a section when an edition that hasn't got it yet is indexed after", async () => {
    const w = world();
    await ensureIndexed(w.env, ed("ai"));
    await ensureIndexed(w.env, ed());
    expect(w.topics()).toEqual({ "https://example.com/1": "ai" });
  });
});

describe("the saved coverage", () => {
  it.each([
    ["none", {}, { by: {}, pairs: {} }],
    ["from before Clef", { cover: { "https://a.test": ["hn"] } }, { by: { "https://a.test": ["hn"] }, pairs: {} }],
    ["from Clef", { cover: { "https://a.test": ["hn"] }, same: { by: {}, pairs: { "a b": false } } }, { by: {}, pairs: { "a b": false } }],
  ])("is read when it is %s", async (_, saved, cover) => {
    const store = new Map(Object.entries(saved).map(([k, v]) => [`${k}:${DATE}`, JSON.stringify(v)]));
    expect(await getCover({ NEWS: kv(store) } as Env, DATE)).toEqual(cover);
  });
});
