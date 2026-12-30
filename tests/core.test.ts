import { describe, expect, it } from "vitest";
import {
  Card,
  FeedDeck,
  type ConnectCard,
  type TriviaCard,
  type RareAirCard,
} from "../src/lib/schemas";
import {
  calibrate,
  matchAnswer,
  separation,
  validateConnect,
  validateRare,
  validateTrivia,
} from "../src/lib/engine/validators";
import { duplicate, jaccard } from "../src/lib/engine/dedup";
import {
  linkedEntities,
  sentences,
  trafficWindow,
  wikiUrl,
} from "../src/lib/grounding/wiki";
import { normalize, shuffle } from "../src/lib/text";

const base = { topic: "IPL Cricket", id: "one" };
const quote = "The Rajasthan Royals won the first edition in 2008.";
const trivia: TriviaCard = {
  ...base,
  type: "trivia",
  difficulty: "warmup",
  options: [
    "Rajasthan Royals",
    "Chennai Super Kings",
    "Delhi Capitals",
    "Mumbai Indians",
  ],
  question: "Which team won the first tournament?",
  correctIndex: 0,
  smartFact: quote,
  evidenceSpan: quote,
  sourceUrl: wikiUrl("Indian Premier League"),
  primaryEntity: "Rajasthan Royals",
};
const connect: ConnectCard = {
  ...base,
  type: "connect",
  groups: ["capital", "flower", "fish", "film"].map((categoryTitle, i) => ({
    categoryTitle,
    items: ["a", "b", "c", "d"].map((s) => s + i),
    difficulty: i + 1,
    explanation: "Explanation.",
  })),
};
const candidates = Array.from({ length: 10 }, (_, i) => ({
  canonicalName: "Team " + i,
  aliases: i === 0 ? ["São Paulo", "SP"] : [],
  length: 10 - i,
  linkCount: 0,
  sourceUrl: wikiUrl("Team " + i),
  pageviews30d: i,
}));
const rare: RareAirCard = {
  ...base,
  type: "rare_air",
  prompt: "Name a club",
  validAnswers: calibrate(candidates),
};
describe("domain boundaries", () => {
  it("accepts all three game variants and rejects unknown fields", () => {
    for (const card of [trivia, connect, rare]) {
      expect(Card.parse(card)).toEqual(card);
      expect(Card.safeParse({ ...card, injected: true }).success).toBe(false);
    }
  });
  it("rejects invalid source URLs, option indices, lengths and partial feeds", () => {
    for (const change of [
      { sourceUrl: "javascript:alert(1)" },
      { sourceUrl: "https://en.wikipedia.org.bad/wiki/X" },
      { correctIndex: 4 },
      { options: ["foo", "FOO!", "a", "b"] },
    ])
      expect(Card.safeParse({ ...trivia, ...change }).success).toBe(false);
    expect(Card.safeParse({ ...rare, validAnswers: [] }).success).toBe(false);
    expect(FeedDeck.safeParse({ cards: [] }).success).toBe(false);
  });
});
describe("trivia verification", () => {
  it("rejects prompts that rely on an unseen list or release schedule", () => {
    expect(
      validateTrivia({
        ...trivia,
        question: "When is this release schedule set?",
      }),
    ).toContain("Question refers to unavailable material");
    expect(
      validateRare({
        ...rare,
        prompt: "Name a team from the provided options.",
      }),
    ).toContain("Challenge refers to unavailable material");
    expect(
      validateRare({
        ...rare,
        prompt: "Name a team that won the championship.",
      }),
    ).toEqual([]);
  });
  it("requires literal evidence on the cited page", () => {
    expect(validateTrivia(trivia, "Text. " + quote)).toEqual([]);
    expect(validateTrivia(trivia, quote.replace("2008", "2009"))).toHaveLength(
      1,
    );
  });
  it("catches leaked answers despite punctuation", () =>
    expect(
      validateTrivia({ ...trivia, question: "Did RAJASTHAN—Royals win?" }),
    ).toHaveLength(1));
  it("uses token boundaries", () =>
    expect(
      validateTrivia({ ...trivia, question: "Rajasthan Royalsville?" }),
    ).toEqual([]));
  it("detects duplicates and extreme outliers", () => {
    expect(
      validateTrivia({ ...trivia, options: ["a", "A!", "c", "d"] }),
    ).toHaveLength(1);
    expect(
      validateTrivia({ ...trivia, options: ["11", "12", "13", "very long"] }),
    ).toHaveLength(1);
  });
});
describe("semantic groups", () => {
  it("requires distinct normalized tiles, categories and difficulties", () => {
    expect(validateConnect(connect)).toEqual([]);
    const c = structuredClone(connect);
    c.groups[1].items[2] = " Á0! ";
    expect(validateConnect(c)[0].index).toBe(1);
    c.groups[2].difficulty = 1;
    expect(validateConnect(c)).toHaveLength(2);
  });
  it("detects category substring leaks across groups", () => {
    const c = structuredClone(connect);
    c.groups[0].items[0] = "Swordfish";
    expect(validateConnect(c)[0].reason).toContain("Category word");
  });
  it("measures separation and flags negative margins", () => {
    const vectors = Array.from({ length: 16 }, (_, i) =>
      [0, 1, 2, 3].map((j) => Number(j === Math.floor(i / 4))),
    );
    expect(separation(vectors)).toEqual([1, 1, 1, 1]);
    vectors[0] = vectors[1] = vectors[2] = vectors[4];
    expect(separation(vectors)[0]).toBeLessThan(0);
    expect(() => separation([])).toThrow();
    expect(() => separation(vectors.map(() => [0]))).toThrow();
  });
});
describe("Rare Air", () => {
  it("ranks high traffic first and assigns 30/40/30 percent", () => {
    expect(rare.validAnswers.map((a) => a.points)).toEqual([
      10, 10, 10, 40, 40, 40, 40, 100, 100, 100,
    ]);
    expect(rare.validAnswers[0].canonicalName).toBe("Team 9");
  });
  it("uses a consistent fallback across mixed units", () => {
    const result = calibrate([
      ...candidates.slice(0, 9),
      { ...candidates[9], pageviews30d: null },
    ]);
    expect(result[0].canonicalName).toBe("Team 0");
  });
  it("matches accents, punctuation, one typo and exact initials", () => {
    for (const input of ["sao-paulo", "Sao Paulx", "SP"])
      expect(matchAnswer(input, rare.validAnswers)?.canonicalName).toBe(
        "Team 0",
      );
    for (const input of ["", "S", "XP", "Team z", "unrelated"])
      expect(matchAnswer(input, rare.validAnswers)).toBeUndefined();
  });
  it("rejects ungrounded entries, shared aliases and mismatched rewards", () => {
    expect(
      validateRare(rare, new Set(candidates.map((c) => c.sourceUrl))),
    ).toEqual([]);
    expect(validateRare(rare, new Set())).toHaveLength(10);
    const c = structuredClone(rare);
    c.validAnswers[0].aliases = ["sp"];
    c.validAnswers[0].points = 100;
    expect(validateRare(c)).toHaveLength(2);
  });
});
describe("cross-card deduplication", () => {
  it("matches canonical entities even for unrelated stems", () => {
    expect(
      duplicate(
        {
          ...trivia,
          primaryEntity: "Rájasthan-ROYALS!",
          question: "Completely different?",
        },
        [trivia],
      ),
    ).toBe(trivia);
  });
  it("catches high overlap in stems and shuffled boards", () => {
    expect(
      duplicate(
        {
          ...trivia,
          primaryEntity: "New",
          question: trivia.question + " Once?",
        },
        [trivia],
      ),
    ).toBe(trivia);
    expect(
      duplicate({ ...connect, groups: shuffle(connect.groups) }, [connect]),
    ).toBe(connect);
    expect(duplicate({ ...rare, prompt: "Try a team" }, [rare])).toBe(rare);
    expect(duplicate(rare, [connect, trivia])).toBeUndefined();
  });
  it("does not conflate empty sets", () =>
    expect(jaccard(new Set(), new Set())).toBe(0));
});
describe("grounding utilities", () => {
  it("builds a complete UTC window across year boundaries", () =>
    expect(trafficWindow(new Date("2026-01-01T00:02Z"))).toEqual({
      start: "20251201",
      end: "20251230",
    }));
  it("selects full facts and exact linked titles", () => {
    expect(sentences("No. " + quote)).toEqual([quote]);
    expect(
      linkedEntities([
        {
          title: "Cricket",
          url: "",
          facts: [quote],
          entities: ["Rajasthan Royals", "Cricket"],
        },
      ]),
    ).toEqual(["Rajasthan Royals", "Cricket"]);
    expect(normalize("Café")).toBe("cafe");
  });
});
