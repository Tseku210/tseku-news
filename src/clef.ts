// Clef reads a text and answers fixed questions about it with probabilities. It writes nothing,
// and it doesn't always give the same answer twice.

import type { Env } from "./index";

const MODEL = "@cf/cloudflare/clef";
const CONCURRENCY = 4;
const TIMEOUT_MS = 15_000; // most answers take under a second, and the rest of the daily run is waiting

type Question = { type: "noul"; instructions: string } | { type: "choice"; instructions: string; criteria: Record<string, string> };
type Answer = { noul?: unknown; choice?: unknown };

async function ask(env: Env, state: string, questions: Record<string, Question>): Promise<Record<string, Answer | undefined>> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const late = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("the checker took too long"))));
  const run = env.AI!.run(MODEL as keyof AiModels, { model: "clef", state, questions } as never);
  const res = (await Promise.race([run, late])) as { answers?: Record<string, Answer | undefined> } | null;
  return res?.answers ?? {};
}

// How likely the answer to each yes-or-no question is a yes, from 0 to 1.
export async function odds<K extends string>(env: Env, state: string, questions: Record<K, string>): Promise<Record<K, number>> {
  const keys = Object.keys(questions) as K[];
  const answers = await ask(env, state, Object.fromEntries(keys.map((k) => [k, { type: "noul", instructions: questions[k] }])));
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const p = answers[k]?.noul;
    if (typeof p !== "number") throw new Error("no answer from the checker");
    out[k] = p;
  }
  return out;
}

// The option that fits best. Each is given with what belongs in it.
export async function choose<K extends string>(env: Env, state: string, instructions: string, options: Record<K, string>): Promise<K> {
  const { pick } = await ask(env, state, { pick: { type: "choice", instructions, criteria: options } });
  if (typeof pick?.choice !== "string" || !Object.hasOwn(options, pick.choice)) throw new Error("no answer from the checker");
  return pick.choice as K;
}

// Run a check on each thing in the list, a few at a time.
export async function each<T>(list: T[], check: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < list.length) await check(list[next++]);
    }),
  );
}
