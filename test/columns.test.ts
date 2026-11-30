import { describe, expect, it } from "vitest";
import { columns, lines, GUTTER, PAGE_W } from "../src/columns";
import { renderEdition, renderFeed } from "../src/render";
import type { Item } from "../src/parse";
import { SOURCES } from "../src/sources";

// Texts of uneven length, the same ones on every run.
const texts = (n: number) => Array.from({ length: n }, (_, i) => "word ".repeat(8 + ((i * 37) % 50)));
const height = (t: string, w: number) => 60 + lines(t, 15, w) * 21.75;

describe("columns", () => {
  it("places every item once and ends the columns level", () => {
    for (let n = 2; n <= 24; n++) {
      const list = texts(n);
      const cols = columns(list, [3, 2], height, () => 18);
      if (!cols) continue;
      const total = cols.reduce((a, c) => a + c.fr, 0);
      const room = PAGE_W - GUTTER * (cols.length - 1);
      const ends = cols.map((c) => c.items.reduce((a, t) => a + height(t, (room * c.fr) / total), 0));
      const short = cols.map((c, k) => (Math.max(...ends) - ends[k]) / c.items.length);
      expect(cols.flatMap((c) => c.items).sort()).toEqual([...list].sort());
      expect(Math.max(...short)).toBeLessThanOrEqual(n < 4 ? 18.5 : 36.5);
    }
  });

  it("sets seven or more stories in columns", () => {
    for (let n = 7; n <= 24; n++) expect(columns(texts(n), [3, 2], height, () => 18)).toBeDefined();
  });
});

describe("renderEdition", () => {
  it("shows every story exactly once, however many there are and whether or not they have text and pictures", () => {
    const src = SOURCES.find((s) => s.topic === "ai")!.id;
    for (const [summary, image] of [[true, true], [true, false], [false, true], [false, false]])
      for (let n = 1; n <= 24; n++) {
        const items: Item[] = texts(n).map((t, i) => ({
          title: `Story ${i} about something`,
          url: `https://example.com/${i}`,
          source: src,
          ...(summary && { summary: t }),
          ...(image && { image: `https://example.com/${i}.png` }),
        }));
        const ed = { date: "2026-11-29", generatedAt: "2026-11-28T23:00:00Z", items, report: {} };
        const html = renderEdition(ed, [ed.date], true, { signedIn: false, all: true });
        for (const it of items) expect(html.split(`>${it.title}</a></h`).length - 1, `${it.title} of ${n}`).toBe(1);
      }
  });

  // Three stories of one section, few enough that the front page takes them all.
  const onFront = () => {
    const src = SOURCES.filter((s) => s.topic === "mongolia").slice(0, 2).map((s) => s.id);
    const items: Item[] = [0, 1, 2].map((i) => ({ title: `Mongolia ${i} happened`, url: `https://example.mn/${i}`, source: src[i % 2], image: "https://example.mn/p.png" }));
    return { date: "2026-11-29", generatedAt: "2026-11-28T23:00:00Z", items, report: {} };
  };
  const menu = (html: string) => [...html.matchAll(/<a href="#(\w+)">[^<]*<small>(\d+)<\/small>/g)].map((m) => `${m[1]} ${m[2]}`);

  it("keeps a section, and its link in the menu, when all its stories are on the front page", () => {
    const ed = onFront();
    const html = renderEdition(ed, [ed.date], true, { signedIn: false, all: true });
    expect(menu(html)).toEqual(["mongolia 3"]);
    const section = html.slice(html.indexOf('<section id="mongolia"'));
    expect(section).toContain("On the front page");
    for (const it of ed.items) expect(section.split(`href="${it.url}"`).length - 1, it.title).toBe(1);
  });

  it("leaves a section out when it has no stories, and its menu link with it", () => {
    const ed = onFront();
    const html = renderEdition(ed, [ed.date], true, { signedIn: false, all: true });
    expect(html).not.toContain('<section id="startups"');
  });

  // Enough stories of one section for a lead, full stories and briefs, each with its own thread line.
  describe("a thread line", () => {
    const THREAD = `Many say <img src=x onerror=alert(1)> & "it" isn't faster`;
    const ESCAPED = "Many say &lt;img src=x onerror=alert(1)&gt; &amp; &quot;it&quot; isn&#39;t faster";
    const src = SOURCES.find((s) => s.topic === "tech")!.id;
    const edition = (n: number, over: (i: number) => Partial<Item>) => ({
      date: "2026-11-29",
      generatedAt: "2026-11-28T23:00:00Z",
      report: {},
      items: Array.from({ length: n }, (_, i): Item => ({ title: `Tech story ${i} happened`, url: `https://example.com/${i}`, source: src, ...over(i) })),
    });
    const show = (ed: ReturnType<typeof edition>) => renderEdition(ed, [ed.date], true, { signedIn: false, all: true });
    const articles = (html: string) =>
      [...html.matchAll(/<article class="([^"]*)"([^>]*)>([\s\S]*?)<\/article>/g)].map(([, cls, attrs, inner]) => ({ brief: / ?\bbrief\b/.test(cls), cls, attrs, inner }));

    it("is shown, escaped, after the summary of leads and full stories but not of briefs", () => {
      const ed = edition(20, (i) => ({ brief: "Acme did a thing. ".repeat(8).trim(), thread: `${THREAD} ${i}` }));
      const html = show(ed);
      expect(html).not.toContain("<img src=x");
      const all = articles(html);
      const [short, full] = [all.filter((a) => a.brief), all.filter((a) => !a.brief)];
      expect(short.length).toBeGreaterThan(3);
      expect(full.filter((a) => / lead /.test(a.cls)).length).toBe(2);
      for (const a of full) expect(a.inner).toMatch(new RegExp(`Acme did a thing\\.<span class="thread"><b>From the thread</b> ${ESCAPED.replace(/[()]/g, "\\$&")} \\d+</span></p>`));
      for (const a of short) expect(a.inner).not.toContain("Many say");
      expect(renderFeed(ed, "https://news.tseku.dev")).not.toContain("Many say");
    });

    it("is shown on its own for a story without a summary", () => {
      const html = show(edition(1, () => ({ thread: THREAD })));
      expect(html).toMatch(/<p[^>]*><span class="thread"><b>From the thread<\/b> Many say/);
      expect(show(edition(1, () => ({})))).not.toContain("From the thread");
    });

    const LONG = "Many say that it is not faster on the machines they have. ".repeat(4).trim();

    const lead = (over: Partial<Item>) => {
      const html = show(edition(1, () => ({ image: "https://example.com/p.png", ...over })));
      const [, pic, h, a] = /--pic:([\d.]+);--h:(\d+);--a:([\d.]+)fr/.exec(html)!;
      return { pic: Number(pic), h: Number(h), a: Number(a) };
    };

    it("widens the lead's picture to match the taller text", () => {
      const it = { title: "word ".repeat(9).trim(), brief: "Acme did a thing. ".repeat(6) };
      expect(lead({ ...it, thread: LONG }).pic).toBeGreaterThan(lead(it).pic);
    });

    it("leaves less room for a lead's headline beside it", () => {
      const it = { title: "word ".repeat(11).trim(), brief: "Acme did a thing. ".repeat(6) };
      expect(lead({ ...it, thread: LONG }).a).toBeLessThan(lead(it).a);
    });

    it("fills a lead with little summary, so its headline isn't set larger", () => {
      for (let n = 5; n <= 20; n++) {
        const it = { title: "word ".repeat(n).trim(), brief: "Acme did a thing." };
        expect(lead({ ...it, thread: "Many say that it is not faster on the machines they have, and one found it slower." }).h, `${n} words`).toBe(54);
      }
      expect(lead({ title: "word ".repeat(9).trim(), brief: "Acme did a thing." }).h).toBeGreaterThan(54);
    });

    // A full story is the second one: the first is the lead.
    const second = (over: Partial<Item>) => articles(show(edition(2, () => over)))[1].cls;

    it("gives a story without a summary room for its text", () => {
      expect(second({})).toContain("bare");
      expect(second({ thread: LONG })).not.toContain("bare");
    });

    it("counts when the source is put under the shorter side of a strip", () => {
      const title = "A headline that goes on ".repeat(6).trim();
      expect(second({ title, brief: "Acme did a thing, in short." })).toContain("foot-r");
      expect(second({ title, brief: "Acme did a thing, in short.", thread: LONG.repeat(2) })).not.toContain("foot-r");
    });

    it("counts in a column's height, so the columns still end level", () => {
      for (const withThread of [[2, 3, 4], [3, 6], [5], [4, 5, 6, 7], [2, 8]]) {
        const ed = edition(10, (i) => ({ brief: "Acme did a thing. ".repeat(5).trim(), thread: withThread.includes(i) ? LONG.repeat(2) : undefined }));
        // The section after the front page, which takes the first two.
        const html = show(ed);
        const [, frs, cols] = /<section id="tech"[\s\S]*?<div class="cols" style="--cols:([^"]*)">([\s\S]*?)<\/section>/.exec(html)!;
        const fr = [...frs.matchAll(/([\d.]+)fr\)/g)].map((m) => Number(m[1]));
        const total = fr.reduce((a, b) => a + b, 0);
        const ends = cols.split('<div class="col">').slice(1).map((col, k) => {
          const w = ((PAGE_W - GUTTER * (fr.length - 1)) * fr[k]) / total;
          const list = articles(col);
          const tall = list.map(({ inner }) => 100 + [/<p>([^<]*)/, /<\/b>([^<]*)/].reduce((h, re) => h + lines(re.exec(inner)?.[1] ?? "", 15, w) * 21.75, 0));
          return { tall: tall.reduce((a, b) => a + b, 0), n: list.length };
        });
        const longest = Math.max(...ends.map((e) => e.tall));
        // What a story can be stretched by without it showing, and as much again where it must.
        for (const e of ends) expect((longest - e.tall) / e.n, `threads on ${withThread}`).toBeLessThanOrEqual(40);
      }
    });
  });

  it("links a story's comment count to its thread, or the word Discussion when it has no count", () => {
    const show = (meta?: string) => {
      const ed = onFront();
      ed.items = [{ ...ed.items[0], meta, discuss: "https://news.example/1" }];
      return renderEdition(ed, [ed.date], true, { signedIn: false, all: true });
    };
    const link = (text: string) => `<a href="https://news.example/1" target="_blank" rel="noopener">${text}</a>`;
    const counted = show("549 points · 275 comments");
    expect(counted).toContain(`549 points · ${link("275 comments")}`);
    expect(counted).not.toContain("Discussion");
    expect(show()).toContain(link("Discussion"));
  });

  it("offers like, save and hide once for a story that is listed again in its section", () => {
    const ed = onFront();
    const html = renderEdition(ed, [ed.date], true, { signedIn: true, all: true });
    expect(html.split('data-k="hide"').length - 1).toBe(ed.items.length);
  });
});
