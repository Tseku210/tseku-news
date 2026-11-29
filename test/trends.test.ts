import { describe, expect, it } from "vitest";
import type { TrendRow } from "../src/db";
import { trends } from "../src/trends";

const TODAY = "2026-11-29";
const day = (ago: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - ago * 86_400_000).toISOString().slice(0, 10);

let n = 0;
const row = (title: string, ago: number, source = "hn", topic: TrendRow["topic"] = "tech"): TrendRow => ({
  title, source, topic, edition: day(ago), url: `https://example.com/${n++}`,
});
// `count` stories from two sources in turn, on consecutive days from `ago` back.
const run = (title: string, count: number, ago: number) =>
  Array.from({ length: count }, (_, i) => row(title, ago + (i % 7), i % 2 ? "hn" : "tc-ai"));
// An edition on each of `days` days before this week, so there is history to compare with.
const history = (days: number) => Array.from({ length: days }, (_, i) => row("a quiet day with no news in it", 7 + i));
const names = (rows: TrendRow[]) => trends(rows, TODAY).names.map((x) => x.name);

describe("trends", () => {
  it("lists names and leaves out ordinary words", () => {
    expect(names(run("The users found that Anthropic makes faster agents", 6, 0))).toEqual(["Anthropic"]);
  });

  it("leaves out Mongolian words that aren't names", () => {
    expect(names(run("Өнөөдөр нэг арга хэмжээ болж байна", 8, 0))).toEqual([]);
  });

  it("takes no names from headlines in title case", () => {
    expect(names(run("Testing The Desktop With Faster Windows Tools", 6, 0))).toEqual([]);
  });

  it("joins a first and last name that come together, counting each headline once", () => {
    const rows = [...run("The return of Jensen Huang is confirmed", 5, 0), row("What we know about Huang so far", 0)];
    expect(trends(rows, TODAY).names).toMatchObject([{ name: "Jensen Huang", week: 6 }]);
  });

  it("needs more than one source", () => {
    expect(names(Array.from({ length: 8 }, (_, i) => row("The plan of Anthropic for today", i % 7)))).toEqual([]);
  });

  it("ignores posts and repos", () => {
    const rows = [0, 1, 2, 3, 4, 5].map((i) => row("we are excited about Anthropic today", i, i % 2 ? "x-vercel" : "x-shadcn", "posts"));
    expect(names(rows)).toEqual([]);
  });

  it("averages only over the history there is", () => {
    const rows = [...history(7), ...run("The plan of Anthropic for today", 14, 7), ...run("The plan of Anthropic for today", 14, 0)];
    const t = trends(rows, TODAY);
    expect(t.weeks).toBe(1);
    expect(t.names).toMatchObject([{ week: 14, before: 14 }]);
    expect(t.lead).toBe(undefined);
  });

  it("averages over three weeks once they are there", () => {
    const rows = [...history(21), ...run("The plan of Anthropic for today", 6, 7), ...run("The plan of Anthropic for today", 12, 0)];
    const t = trends(rows, TODAY);
    expect(t.names).toMatchObject([{ week: 12, before: 2 }]);
    expect(t.lead?.name).toBe("Anthropic");
  });

  it("compares with nothing until there is a week of history", () => {
    const t = trends([...history(6), ...run("The plan of Anthropic for today", 12, 0)], TODAY);
    expect(t.weeks).toBe(0);
    expect(t.lead).toBe(undefined);
  });
});
