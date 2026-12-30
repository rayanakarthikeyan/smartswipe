import { z } from "zod";
import { normalize } from "./text";

export const Topic = z
  .string()
  .trim()
  .min(2)
  .max(96)
  .regex(/^[^\p{Cc}<>]+$/u)
  .refine((value) => !!normalize(value));
const text = z.string().trim().min(1).max(360);
const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((s) => !!normalize(s));
const wiki = z.string().regex(/^https:\/\/en\.wikipedia\.org\/wiki\/[^\s?#]+$/);
const common = { id: z.string().min(1).max(140), topic: Topic };
export const Difficulty = z.enum(["warmup", "enthusiast", "deep_cut"]);
export const TriviaCard = z.strictObject({
  ...common,
  type: z.literal("trivia"),
  difficulty: Difficulty,
  question: text,
  options: z
    .array(name)
    .length(4)
    .refine((values) => new Set(values.map(normalize)).size === 4),
  correctIndex: z.int().min(0).max(3),
  smartFact: text,
  evidenceSpan: z.string().trim().min(1).max(600),
  sourceUrl: wiki,
  primaryEntity: name,
});
export const Group = z.strictObject({
  categoryTitle: name,
  difficulty: z.int().min(1).max(4),
  items: z.array(name).length(4),
  explanation: text,
});
export const ConnectCard = z.strictObject({
  ...common,
  type: z.literal("connect"),
  groups: z.array(Group).length(4),
});
export const Tier = z.enum(["common", "uncommon", "rare"]);
export const Answer = z.strictObject({
  canonicalName: name,
  aliases: z.array(name).max(8),
  rarityTier: Tier,
  points: z.union([z.literal(10), z.literal(40), z.literal(100)]),
  pageviews30d: z.int().nonnegative().nullable(),
  sourceUrl: wiki,
});
export const RareAirCard = z.strictObject({
  ...common,
  type: z.literal("rare_air"),
  prompt: text,
  validAnswers: z.array(Answer).min(10).max(20),
});
export const Card = z.discriminatedUnion("type", [
  TriviaCard,
  ConnectCard,
  RareAirCard,
]);
export const Telemetry = z.strictObject({
  pipelineVersion: z.enum(["v1_baseline", "v2_verified", "editorial"]),
  latencyMs: z.int().nonnegative(),
  timeToFirstCardMs: z.int().nonnegative(),
  promptTokens: z.int().nonnegative(),
  completionTokens: z.int().nonnegative(),
  estimatedCostUsd: z.number().nonnegative(),
  repairsTriggered: z.int().nonnegative(),
  rejectedCandidates: z.int().nonnegative(),
  groundingSources: z.array(wiki),
});
export const Playable = z.strictObject({
  card: Card,
  telemetry: Telemetry,
  checks: z.array(z.string()),
  repairs: z.array(z.string()),
});
export const FeedDeck = z
  .strictObject({ cards: z.array(Playable).length(6), telemetry: Telemetry })
  .superRefine(({ cards }, ctx) => {
    const kinds = cards.map(({ card }) =>
      card.type === "trivia" ? card.difficulty : card.type,
    );
    if (
      new Set(cards.map((c) => c.card.id)).size !== 6 ||
      kinds.sort().join() !==
        "connect,deep_cut,enthusiast,rare_air,rare_air,warmup"
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Expected six distinct cards covering all game slots",
      });
    }
  });
export type Difficulty = z.infer<typeof Difficulty>;
export type TriviaCard = z.infer<typeof TriviaCard>;
export type Group = z.infer<typeof Group>;
export type ConnectCard = z.infer<typeof ConnectCard>;
export type RareAirCard = z.infer<typeof RareAirCard>;
export type Answer = z.infer<typeof Answer>;
export type Card = z.infer<typeof Card>;
export type Playable = z.infer<typeof Playable>;
export type FeedDeck = z.infer<typeof FeedDeck>;
export type Telemetry = z.infer<typeof Telemetry>;
