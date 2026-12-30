import { z } from "zod";
import { client, meter } from "../llm/client";
import { Card, FeedDeck, Tier } from "../schemas";
import { wikiUrl } from "../grounding/wiki";
import { boardIdea, runClock, split, type OnCard } from "./shared";
import { normalize } from "../text";

// Some models encode "no alias" as an empty string. Drop that sentinel at
// the wire boundary. Retain duplicate and incorrect names for evaluation.
export const baselineAliases = z
  .array(z.string())
  .max(2)
  .transform((values) =>
    values.map((v) => v.trim()).filter((v) => normalize(v).length > 0),
  );

const trivia = z.strictObject({
  questions: z
    .array(
      z.strictObject({
        question: z.string(),
        options: z.array(z.string()).length(4),
        correctIndex: z.int().min(0).max(3),
        smartFact: z.string(),
        evidenceSpan: z.string(),
        sourceTitle: z.string(),
        primaryEntity: z.string(),
      }),
    )
    .length(3),
});
const rare = z.strictObject({
  challenges: z
    .array(
      z.strictObject({
        prompt: z.string(),
        answers: z
          .array(
            z.strictObject({
              name: z.string(),
              aliases: baselineAliases,
              tier: Tier,
            }),
          )
          .length(10),
      }),
    )
    .length(2),
});

// Benchmark-only. Baseline guesses, including citations, are never served by /api/feed.
export async function v1Baseline(topic: string, onCard?: OnCard) {
  const ai = client(),
    clock = runClock("v1_baseline", onCard),
    base = { topic },
    t = meter(),
    c = meter(),
    r = meter();
  await Promise.all([
    ai
      .generate(
        trivia,
        "Write three 4-option trivia questions about the topic, easy to hard. Give the zero-based correct index, the main entity, a short explanatory fact and a supporting quote with its likely English Wikipedia article title.",
        base,
        t,
      )
      .then(({ questions }) => {
        questions.forEach(({ sourceTitle, ...q }, i) => {
          const difficulty = (["warmup", "enthusiast", "deep_cut"] as const)[i];
          clock.accept(
            difficulty,
            Card.parse({
              ...base,
              id: crypto.randomUUID(),
              type: "trivia",
              difficulty,
              ...q,
              sourceUrl: wikiUrl(sourceTitle),
            }),
            split(t, 3, i),
            [],
            ["Schema"],
          );
        });
      }),
    ai
      .generate(
        boardIdea,
        "Make a Connect 4×4 puzzle on the topic with four groups of four related terms. Order groups from easy to hard.",
        base,
        c,
      )
      .then(({ groups }) => {
        clock.accept(
          "connect",
          Card.parse({
            ...base,
            type: "connect",
            id: crypto.randomUUID(),
            groups: groups.map((g, i) => ({ ...g, difficulty: i + 1 })),
          }),
          c,
          [],
          ["Schema"],
        );
      }),
    ai
      .generate(
        rare,
        "Write two different 'Name a …' challenges about this topic. Supply ten valid answers per challenge, aliases and your estimate of how rare each is.",
        base,
        r,
      )
      .then(({ challenges }) => {
        challenges.forEach(({ prompt, answers }, i) =>
          clock.accept(
            i ? "rare2" : "rare1",
            Card.parse({
              ...base,
              type: "rare_air",
              prompt,
              id: crypto.randomUUID(),
              validAnswers: answers.map((a) => ({
                canonicalName: a.name,
                aliases: a.aliases,
                rarityTier: a.tier,
                points: ({ common: 10, uncommon: 40, rare: 100 } as const)[
                  a.tier
                ],
                pageviews30d: null,
                sourceUrl: wikiUrl(a.name),
              })),
            }),
            split(r, 2, i),
            [],
            ["Schema"],
          ),
        );
      }),
  ]);
  return FeedDeck.parse(clock.done());
}
