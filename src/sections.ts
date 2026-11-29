// Which section each Hacker News story belongs in. The other sources are each about one thing, so
// their stories go where the source does. The answer is kept on the edition's item.

import { choose, each } from "./clef";
import type { Env } from "./index";
import type { Item } from "./parse";
import { SOURCES, type Topic } from "./sources";

const MAX_PER_RUN = 30;
const MIXED = new Set(SOURCES.filter((s) => s.kind === "hn").map((s) => s.id));

const ASK = "Which section of a technology newspaper does this story belong in?";
const SECTIONS = {
  ai: "AI: models, AI companies, AI research, AI agents and tools built around them",
  dev: "Software development: programming languages, libraries, databases, tools for programmers, security bugs in software that programmers use",
  startups: "Startups: founding, funding and running young companies",
  tech: "Technology: hardware, consumer products, operating systems, large technology companies, outages, privacy and regulation of technology",
  other: "Not a technology story: science, medicine, nature, history, art, general news",
};
// The paper has no section for the rest, so they stay in Technology.
const TOPIC: Record<keyof typeof SECTIONS, Topic> = { ai: "ai", dev: "dev", startups: "startups", tech: "tech", other: "tech" };

// Give every Hacker News story without a section one. Returns how many items changed. A story
// that can't be sorted stays in its source's section, and is tried again if the run is repeated.
export async function addSections(env: Env, items: Item[]): Promise<number> {
  if (!env.AI) return 0;
  const todo = items.filter((it) => !it.topic && MIXED.has(it.source)).slice(0, MAX_PER_RUN);
  let changed = 0;
  await each(todo, async (it) => {
    try {
      it.topic = TOPIC[await choose(env, `${it.title}\n${it.brief ?? it.summary ?? ""}`, ASK, SECTIONS)];
      changed++;
    } catch (e) {
      console.warn("section failed", it.url, String((e as Error)?.message ?? e).slice(0, 120));
    }
  });
  return changed;
}
