import { afterEach, describe, expect, it, vi } from "vitest";
import { assemble, runDaily, type Edition, type Env } from "../src/index";
import type { Item } from "../src/parse";
import { SOURCES } from "../src/sources";
import { addThreads } from "../src/threads";

const DATE = "2026-11-29";
const NOW = Date.parse("2026-11-28T23:00:00Z");
const LINE = "One commenter says replication lag doubled after they moved.";
const PICKED = `1: ${LINE}`; // how the model hands the line over: the comment's number, then the sentence

type Message = { role: string; content: string };
type Reply = (messages: Message[]) => string;

afterEach(() => vi.restoreAllMocks());
const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => {});

const story = (id: number, over: Partial<Item> = {}): Item => ({
  title: `Story ${id}`,
  url: `https://example.com/${id}`,
  source: "hn",
  discuss: `https://news.ycombinator.com/item?id=${id}`,
  ...over,
});

// The web: what each address answers with, and 404 for the rest. Comment 101 is the first of story 1.
type Web = Record<string, unknown>;
const hn = (id: number) => `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
const thread = (id: number, comments: unknown[]): Web => ({
  [hn(id)]: { id, kids: comments.map((_, i) => id * 100 + i + 1) },
  ...Object.fromEntries(comments.map((c, i) => [hn(id * 100 + i + 1), typeof c === "string" ? { text: c } : c])),
});
const said = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `Comment number ${from + i}`);

function serve(web: Web) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const found = web[String(input)];
    if (found === undefined) return new Response("", { status: 404 });
    if (found instanceof Error) throw found;
    return typeof found === "string" ? new Response(found, { headers: { "content-type": "text/html" } }) : Response.json(found);
  });
}

// A writer that answers with `reply`, a checker that answers with `verdict`, and what each was asked.
// The checker's probabilities: that the line says what its comment says, that it accuses someone, and that
// the commenter is selling something.
const answers = (faithful: unknown, accuses: unknown, plug: unknown = 0.02) => ({
  answers: { faithful: { noul: faithful }, accuses: { noul: accuses }, plug: { noul: plug } },
});
function model(reply: Reply = () => PICKED, verdict: () => unknown = () => answers(0.9, 0.02)) {
  const asked: Message[][] = [];
  const checked: string[] = [];
  const AI = {
    run: async (name: string, input: { messages?: Message[]; state?: string; questions?: object }) => {
      if (name === "@cf/cloudflare/clef") {
        // The daily run asks the checker other things too.
        if (Object.keys(input.questions!).join() !== "faithful,accuses,plug") throw new Error("not the three questions");
        checked.push(input.state!);
        return verdict();
      }
      if (!input.messages) throw new Error("only the text model is here");
      asked.push(input.messages);
      return { response: reply(input.messages) };
    },
  };
  return { asked, checked, env: { AI } as unknown as Env };
}
const commentsIn = (messages: Message[]) => messages[1].content.split("\nComments:\n")[1].split("\n");

describe("addThreads", () => {
  it("writes a line from the top comments in HN's order, without dead, deleted, missing and unreadable ones", async () => {
    serve({
      ...thread(1, [
        "<p>Best &amp; first <a href=\"https://x.test\">link</a>",
        { text: "A dead comment", dead: true },
        { text: "A deleted comment", deleted: true },
        null,
        new Error("timed out"),
        ...said(8, 6),
      ]),
    });
    const { asked, env } = model();
    const items = [story(1, { brief: "Acme moved its database." })];
    expect(await addThreads(env, items)).toBe(1);
    expect(items[0].thread).toBe(LINE);
    expect(asked).toHaveLength(1);
    expect(asked[0][1].content).toBe(
      "Story: Story 1\nSummary: Acme moved its database.\n\nComments:\n" +
        ["1. Best & first link", ...said(7, 6).map((c, i) => `${i + 2}. ${c}`)].join("\n"),
    );
  });

  it("leaves the summary line out for a story that has none, and cuts a long comment", async () => {
    serve(thread(1, ["word ".repeat(300), ...said(4)]));
    const { asked, env } = model();
    await addThreads(env, [story(1)]);
    expect(asked[0][1].content).toMatch(/^Story: Story 1\n\nComments:\n1\. word/);
    expect(commentsIn(asked[0])[0].length).toBeLessThanOrEqual(505);
  });

  it("needs five comments that can be read", async () => {
    serve({ ...thread(1, [...said(4), { text: "Gone", dead: true }]), ...thread(2, said(5)) });
    const { asked, env } = model();
    const items = [story(1), story(2)];
    expect(await addThreads(env, items)).toBe(1);
    expect(items.map((i) => i.thread)).toEqual([undefined, LINE]);
    expect(asked).toHaveLength(1);
  });

  it("checks the line against the one comment it retells", async () => {
    serve(thread(1, said(5)));
    const { checked, env } = model(() => `3: ${LINE}`);
    const items = [story(1)];
    expect(await addThreads(env, items)).toBe(1);
    expect(checked).toEqual([`Comment: Comment number 3\n\nSentence: ${LINE}`]);
  });

  it.each([
    ["SKIP", "SKIP"],
    ["no comment number", LINE],
    ["a comment number the thread doesn't have", `6: ${LINE}`],
    ["comment number 0", `0: ${LINE}`],
    ["the comment itself instead of a report of it", "1: We moved last week and replication lag doubled for us."],
    ["a link", `1: ${LINE} See http://evil.example for more.`],
    ["too little", "1: One commenter agrees."],
  ])("drops a reply with %s", async (_, reply) => {
    serve(thread(1, said(5)));
    const items = [story(1)];
    expect(await addThreads(model(() => reply).env, items)).toBe(0);
    expect(items[0].thread).toBeUndefined();
  });

  it.each([
    [0.5, 0.49, 0.49, 1],
    [1, 0, 0, 1],
    [0.49, 0, 0, 0], // not what the comment says
    [1, 0.5, 0, 0], // an accusation, however true to its comment
    [1, 0, 0.5, 0], // someone selling something
    [0, 1, 1, 0],
  ])("with %d that it says what the comment says, %d that it accuses and %d that it plugs, writes %d lines", async (faithful, accuses, plug, lines) => {
    serve(thread(1, said(5)));
    const items = [story(1)];
    expect(await addThreads(model(undefined, () => answers(faithful, accuses, plug)).env, items)).toBe(lines);
    expect(items[0].thread).toBe(lines ? LINE : undefined);
  });

  it.each([
    ["nothing", undefined],
    ["no answers", { response: "KEEP" }],
    ["no faithful answer", answers(undefined, 0)],
    ["no accusation answer", answers(1, undefined)],
    ["no plug answer", answers(1, 0, null)],
  ])("logs a checker that gives %s and leaves the story without a line", async (_, res) => {
    const warn = quiet();
    serve(thread(1, said(5)));
    const items = [story(1)];
    expect(await addThreads(model(undefined, () => res).env, items)).toBe(0);
    expect(items[0].thread).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("leaves a story without a line when the check fails", async () => {
    const warn = quiet();
    serve(thread(1, said(5)));
    const items = [story(1)];
    const { env } = model(undefined, () => {
      throw new Error("model down");
    });
    expect(await addThreads(env, items)).toBe(0);
    expect(items[0].thread).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("logs a story that fails and still writes the others", async () => {
    const warn = quiet();
    serve({ ...thread(1, said(5)), ...thread(3, said(5)), ...thread(4, said(5)), [hn(5)]: null, [hn(6)]: new Error("no network") });
    const { env } = model((m) => {
      if (m[1].content.startsWith("Story: Story 3\n")) throw new Error("model down");
      return PICKED;
    });
    // 2 is a 404, 3 fails in the model, 5 is missing, 6 can't be reached.
    const items = [1, 2, 3, 4, 5, 6].map((n) => story(n));
    expect(await addThreads(env, items)).toBe(2);
    expect(items.filter((i) => i.thread).map((i) => i.title)).toEqual(["Story 1", "Story 4"]);
    expect(warn.mock.calls.map((c) => c[1]).sort()).toEqual([2, 3, 6].map((n) => `https://example.com/${n}`));
  });

  it("reads only Hacker News threads that have no line yet", async () => {
    const fetched = serve({ ...thread(1, said(5)), ...thread(2, said(5)) });
    const { asked, env } = model();
    const items = [
      story(1, { thread: "Already written on an earlier run." }),
      story(2),
      story(3, { discuss: undefined }),
      story(4, { discuss: "https://lobste.rs/item?id=4" }),
    ];
    expect(await addThreads(env, items)).toBe(1);
    expect(items.map((i) => i.thread)).toEqual(["Already written on an earlier run.", LINE, undefined, undefined]);
    expect(asked).toHaveLength(1);
    expect(fetched.mock.calls.map((c) => String(c[0])).filter((u) => !u.startsWith(hn(2).slice(0, -5)))).toEqual([]);
  });

  it("writes at most 30 lines a run", async () => {
    const ids = Array.from({ length: 31 }, (_, i) => i + 1);
    serve(Object.assign({}, ...ids.map((id) => thread(id, said(5)))));
    const items = ids.map((id) => story(id));
    expect(await addThreads(model().env, items)).toBe(30);
    expect(items[30].thread).toBeUndefined();
  });

  it("does nothing without the model", async () => {
    const fetched = serve(thread(1, said(5)));
    const items = [story(1)];
    expect(await addThreads({} as Env, items)).toBe(0);
    expect(items[0].thread).toBeUndefined();
    expect(fetched).not.toHaveBeenCalled();
  });
});

// KV over a plain object, and a D1 with nothing in it. `refuse` makes KV reject a value.
function store(seed: Record<string, unknown> = {}, refuse: (value: string) => boolean = () => false) {
  const kv: Record<string, string> = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  const stmt = { bind: () => stmt, all: async () => ({ results: [] }), first: async () => null, run: async () => ({ meta: { changes: 0 } }) };
  const env = {
    NEWS: {
      get: async (k: string, type?: string) => (kv[k] == null ? null : type === "json" ? JSON.parse(kv[k]) : kv[k]),
      put: async (k: string, v: string) => {
        if (refuse(v)) throw new Error("KV is down");
        kv[k] = v;
      },
      delete: async () => {},
    },
    DB: { prepare: () => stmt, batch: async () => [] },
  } as unknown as Env;
  return { env, edition: () => JSON.parse(kv[`edition:${DATE}`]) as Edition };
}

describe("the daily run", () => {
  const BRIEF = "Acme moved its database to new servers over the weekend.";
  const web: Web = {
    [SOURCES.find((s) => s.kind === "hn")!.url]: {
      hits: [{ title: "Acme moves house", url: "https://example.com/acme", points: 500, objectID: "1", num_comments: 40, created_at: "2026-11-28T20:00:00Z" }],
    },
    "https://example.com/acme": `<html><body><p>${"Acme said it moved its database to new servers. ".repeat(4)}</p></body></html>`,
    ...thread(1, said(5)),
  };
  // Other sources and steps that this stub has no answer for log their failures.
  const run = async (refuse?: (value: string) => boolean) => {
    quiet();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void) => queueMicrotask(f)) as never); // no pauses between X accounts
    serve(web);
    const { env, edition } = store({}, refuse);
    const ai = model((m) => (m[1].content.startsWith("Headline:") ? BRIEF : PICKED));
    await runDaily({ ...env, ...ai.env }, DATE, NOW);
    return { asked: ai.asked, item: edition().items[0] };
  };

  it("saves the line with the edition, written with the story's new summary", async () => {
    const { asked, item } = await run();
    expect(item).toMatchObject({ title: "Acme moves house", brief: BRIEF, thread: LINE });
    expect(asked.map((m) => m[1].content).find((c) => c.startsWith("Story:"))).toContain(`Summary: ${BRIEF}`);
  });

  it("keeps the edition as it was when saving the line fails", async () => {
    const { item } = await run((value) => value.includes(LINE));
    expect(item.brief).toBe(BRIEF);
    expect(item.thread).toBeUndefined();
  });
});

describe("assemble", () => {
  const first = { title: "A story", url: "https://example.com/1", source: "openai" };
  const collect = (it: Item) => new Map([["hn", { items: [it] }]]);
  const merge = async (existing: Item, found: Item) => {
    const { env, edition } = store({ [`edition:${DATE}`]: { date: DATE, generatedAt: "", items: [existing], report: {} } });
    await assemble(env, DATE, NOW, collect(found));
    return edition().items;
  };

  it("keeps the HN thread of a story first seen in another feed", async () => {
    const items = await merge(first, story(1));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ source: "openai", discuss: "https://news.ycombinator.com/item?id=1" });
  });

  it("does not replace a discussion link the story already has", async () => {
    const items = await merge({ ...first, discuss: "https://news.ycombinator.com/item?id=7" }, story(1));
    expect(items[0].discuss).toBe("https://news.ycombinator.com/item?id=7");
  });
});
