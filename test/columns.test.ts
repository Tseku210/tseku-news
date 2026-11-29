import { describe, expect, it } from "vitest";
import { columns, lines, GUTTER, PAGE_W } from "../src/columns";
import { renderEdition } from "../src/render";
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
});
