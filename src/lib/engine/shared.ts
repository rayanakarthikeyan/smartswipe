import { z } from "zod";
import { meter, addUsage, type Meter } from "../llm/client";
import { Telemetry, Playable, type Card, type FeedDeck } from "../schemas";

export const slots = [
  "warmup",
  "connect",
  "rare1",
  "enthusiast",
  "rare2",
  "deep_cut",
] as const;
export type Slot = (typeof slots)[number];
export type OnCard = (playable: Playable, slot: Slot) => void;
export const groupIdea = z.strictObject({
  categoryTitle: z.string(),
  items: z.array(z.string()).length(4),
  explanation: z.string(),
});
export const boardIdea = z.strictObject({
  groups: z.array(groupIdea).length(4),
});
export const boardTask = `Design a delightful semantic grouping game about the topic. 4 disjoint groups of four SHORT standalone tiles (aim 12 characters, max 20). Arrange easiest to hardest. Concrete thematic categories, e.g. four locations, four people, four objects, four actions. Each tile must fit exactly one group. No category title word may occur even as a substring in ANY tile. Avoid vague, overlapping sets, name variants and repeats. Explain the link in one short sentence.`;

export function split(total: Meter, n: number, i: number): Meter {
  const part = (k: number) => Math.floor(k / n) + (i < k % n ? 1 : 0);
  return {
    promptTokens: part(total.promptTokens),
    completionTokens: part(total.completionTokens),
    estimatedCostUsd: total.estimatedCostUsd / n,
  };
}
export function runClock(
  pipelineVersion: Telemetry["pipelineVersion"],
  onCard?: OnCard,
) {
  const start = Date.now();
  let first: number | undefined;
  const accepted = new Map<Slot, Playable>();
  const elapsed = () => Date.now() - start;
  function accept(
    slot: Slot,
    card: Card,
    usage: Meter,
    sources: string[],
    checks: string[],
    repairs: string[] = [],
    rejected = repairs.length,
  ) {
    const latencyMs = elapsed();
    first ??= latencyMs;
    const entry = Playable.parse({
      card,
      checks,
      repairs,
      telemetry: {
        ...usage,
        pipelineVersion,
        latencyMs,
        timeToFirstCardMs: latencyMs,
        repairsTriggered: repairs.length,
        rejectedCandidates: rejected,
        groundingSources: sources,
      },
    });
    accepted.set(slot, entry);
    onCard?.(entry, slot);
  }
  function done(): FeedDeck {
    const cards = slots.map((slot) => accepted.get(slot)!);
    const usage = meter();
    let repairsTriggered = 0,
      rejectedCandidates = 0;
    const urls = new Set<string>();
    for (const { telemetry: t } of cards) {
      addUsage(usage, t);
      repairsTriggered += t.repairsTriggered;
      rejectedCandidates += t.rejectedCandidates;
      t.groundingSources.forEach((url) => urls.add(url));
    }
    return {
      cards,
      telemetry: Telemetry.parse({
        pipelineVersion,
        ...usage,
        latencyMs: elapsed(),
        timeToFirstCardMs: first,
        groundingSources: [...urls],
        repairsTriggered,
        rejectedCandidates,
      }),
    };
  }
  return { accepted, accept, done };
}
