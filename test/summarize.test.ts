import { expect, it } from "vitest";
import type { Env } from "../src/index";
import { addBriefs } from "../src/summarize";

interface Input {
  chat_template_kwargs?: { enable_thinking?: boolean };
}

// Summarise one story with a model that gives this reply, and count the calls to it. Like the real
// one, it thinks unless told not to, and then has no tokens left to reply with.
async function summarise(reply: string) {
  let calls = 0;
  const run = async (_model: string, input: Input) => {
    calls++;
    const thinks = input.chat_template_kwargs?.enable_thinking !== false;
    return { choices: [{ message: thinks ? { content: "", reasoning_content: reply } : { content: reply } }] };
  };
  const stmt = { bind: () => stmt, all: async () => ({ results: [] }) };
  const env = {
    DB: { prepare: () => stmt, batch: async () => [] },
    AI: { run },
  } as unknown as Env;
  const story = { title: "Acme ships a release", url: "https://example.com/1", source: "openai", summary: "Acme shipped its release today.", brief: undefined };
  await addBriefs(env, [story], new Map(), 0);
  return { brief: story.brief, calls };
}

it("uses a summary as it is, even with words the model is asked to leave out", async () => {
  const reply = "Acme shipped a significant release, allowing teams to search every table.";
  expect(await summarise(reply)).toEqual({ brief: reply, calls: 1 });
});

it("gives a story no summary when the model skips it", async () => {
  expect(await summarise("SKIP")).toEqual({ brief: undefined, calls: 1 });
});
