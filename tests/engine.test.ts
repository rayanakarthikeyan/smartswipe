import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { alternateDate, quickTrivia } from "../src/lib/engine/quickTrivia";
import { baselineAliases } from "../src/lib/engine/v1Baseline";
import { z } from "zod";
import { split, runClock, slots } from "../src/lib/engine/shared";
import { aliases, verifyBoard } from "../src/lib/engine/v2Verified";
import { normalize } from "../src/lib/text";
import { seed } from "../src/lib/seeds";
import { presets } from "../src/lib/topics";
import { Lru } from "../src/lib/cache";
import { meter, withDeadline, type Client } from "../src/lib/llm/client";
import { duplicate } from "../src/lib/engine/dedup";
import {
  validateTrivia,
  validateConnect,
  validateRare,
} from "../src/lib/engine/validators";
import { FeedDeck } from "../src/lib/schemas";
import { wikiUrl, views } from "../src/lib/grounding/wiki";
import data from "../src/data/0.json";

const cricket = FeedDeck.parse(data);
describe("seed packs", () => {
  it.each(presets)("checks the complete reviewed %s deck", async (topic) => {
    const deck = (await seed(topic))!;
    expect(deck.cards).toHaveLength(6);
    for (const [i, { card, telemetry }] of deck.cards.entries()) {
      expect(card.topic).toBe(topic);
      expect(
        duplicate(
          card,
          deck.cards.slice(0, i).map((p) => p.card),
        ),
      ).toBeUndefined();
      expect(telemetry.groundingSources.length).toBeGreaterThan(0);
      if (card.type === "trivia") expect(validateTrivia(card)).toEqual([]);
      if (card.type === "connect") expect(validateConnect(card)).toEqual([]);
      if (card.type === "rare_air") {
        expect(validateRare(card, new Set(telemetry.groundingSources))).toEqual(
          [],
        );
        for (const t of ["rare", "common"])
          expect(
            card.validAnswers.filter((a) => a.rarityTier === t),
          ).toHaveLength(Math.round(0.3 * card.validAnswers.length));
      }
    }
  });
  it("rejects decks missing a required game even when all ids are unique", () => {
    const bad = structuredClone(cricket);
    bad.cards[0].card = { ...bad.cards[1].card, id: "replacement" };
    expect(FeedDeck.safeParse(bad).success).toBe(false);
  });
  it("evicts the least recently read deck", () => {
    const cache = new Lru<string>(2);
    cache.set("a", "first");
    cache.set("b", "second");
    cache.get("a");
    cache.set("c", "third");
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe("first");
  });
});
describe("fast path and aliases", () => {
  it("omits missing aliases without repairing baseline duplicates", () => {
    expect(baselineAliases.parse(["", "  "])).toEqual([]);
    expect(baselineAliases.parse([" DC ", "DC"])).toEqual(["DC", "DC"]);
    expect(z.toJSONSchema(baselineAliases, { io: "input" })).toMatchObject({
      type: "array",
      maxItems: 2,
    });
  });
  const source = {
    url: wikiUrl("Cricket"),
    title: "Cricket",
    entities: [],
    facts: ["The first official match was played in 1877."],
  };
  it("masks a single year in the source and keeps the exact evidence", () => {
    const card = quickTrivia("Cricket", source, 0)!;
    expect(card.options[card.correctIndex]).toBe("1877");
    expect(card.question).not.toContain("1877");
    expect(validateTrivia(card, source.facts[0])).toEqual([]);
  });
  it("defers ambiguous year ranges and pronouns", () => {
    expect(
      quickTrivia(
        "Cricket",
        {
          ...source,
          facts: ["He won in 1987.", "The matches ran from 1987 to 1993."],
        },
        0,
      ),
    ).toBeUndefined();
  });
  it("turns an implicit founding date into a standalone question", () => {
    const card = quickTrivia(
      "IPL Cricket",
      {
        ...source,
        title: "Indian Premier League",
        facts: ["Founded in 2007, it features ten city-based franchise teams."],
      },
      0,
    );
    expect(card?.question).toBe(
      "In which year was the Indian Premier League founded?",
    );
    expect(card?.options[card.correctIndex]).toBe("2007");
  });
  it("requires fresh evidence and an unused entity for a local repair", () => {
    const used = quickTrivia("Cricket", source, 0)!;
    const another = {
      ...source,
      title: "World Cup",
      url: wikiUrl("World Cup"),
    };
    expect(
      alternateDate("Cricket", [source, another], [used], "deep_cut", 0),
    ).toBeUndefined();
    const fresh = {
      ...another,
      facts: ["The inaugural Cricket World Cup took place in England in 1975."],
    };
    const result = alternateDate(
      "Cricket",
      [source, fresh],
      [used],
      "deep_cut",
      0,
    );
    expect(result?.sourceUrl).toBe(fresh.url);
    expect(result?.difficulty).toBe("deep_cut");
    expect(result?.options[result.correctIndex]).toBe("1975");
  });
  it("preserves article identities but accepts shortened titles", () => {
    expect(aliases("Memento (film)")).toContain("Memento");
    expect(aliases("Guy Pearce")).toContain("Pearce");
    expect(normalize("O’Neill")).toBe("oneill");
  });
});
describe("call accounting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());
  it("settles and cancels a stalled provider operation", async () => {
    const abort = vi.fn();
    const request = withDeadline(
      (signal) => new Promise(() => signal.addEventListener("abort", abort)),
      20,
    );
    const rejected = expect(request).rejects.toMatchObject({ status: 504 });
    await vi.advanceTimersByTimeAsync(21);
    await rejected;
    expect(abort).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("clears the provider deadline after a normal response", async () => {
    expect(await withDeadline(async () => "complete", 20)).toBe("complete");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("measures the first emitted card independently of final slot order", () => {
    const emit = vi.fn();
    const clock = runClock("v2_verified", emit);
    const total = {
      promptTokens: 43,
      completionTokens: 59,
      estimatedCostUsd: 0.03,
    };
    const order = [2, 0, 5, 3, 4, 1];
    for (const i of order) {
      vi.advanceTimersByTime(17);
      clock.accept(
        slots[i],
        cricket.cards[i].card,
        split(total, 6, i),
        [wikiUrl("Cricket")],
        [],
        i === 2 ? ["bad alias"] : [],
      );
    }
    const deck = FeedDeck.parse(clock.done());
    expect(emit.mock.calls[0][1]).toBe("rare1");
    expect(deck.cards[0].card.type).toBe("trivia");
    expect(deck.telemetry).toMatchObject({
      latencyMs: 102,
      timeToFirstCardMs: 17,
      rejectedCandidates: 1,
      repairsTriggered: 1,
      promptTokens: 43,
      completionTokens: 59,
      groundingSources: [wikiUrl("Cricket")],
    });
    expect(deck.telemetry.estimatedCostUsd).toBeCloseTo(0.03);
  });
});
describe("solver protocol", () => {
  const board = cricket.cards[1].card;
  if (board.type !== "connect") throw new Error("Invalid test deck");
  it("shows the solver tiles alone and replaces only the affected group", async () => {
    const replacement = {
      categoryTitle: "Equipment",
      items: ["Bat", "Helmet", "Gloves", "Pads"],
      explanation: "Items used by a batter.",
    };
    const generate = vi
      .fn()
      .mockResolvedValueOnce(structuredClone(board))
      .mockResolvedValueOnce({
        solution: board.groups.map((g) => g.items),
        ambiguous: [{ item: "Slip", reason: "Overlapping meaning" }],
      })
      .mockResolvedValueOnce(replacement)
      .mockResolvedValueOnce({
        solution: board.groups
          .map((g, i) => (i === 1 ? replacement.items : g.items))
          .reverse(),
        ambiguous: [],
      });
    const repairs: string[] = [];
    const { card } = await verifyBoard(
      { generate, embed: vi.fn().mockResolvedValue(null) } as Client,
      board.topic,
      [],
      meter(),
      repairs,
      [],
    );
    expect(Object.keys(generate.mock.calls[1][2])).toEqual(["tiles"]);
    expect(generate.mock.calls[1][2].tiles).toHaveLength(16);
    expect(repairs).toHaveLength(1);
    expect(card.groups[1]).toEqual({ ...replacement, difficulty: 2 });
    expect(card.groups[2]).toEqual(board.groups[2]);
  });
  it("rejects unresolved ambiguity after exactly two targeted attempts", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce(structuredClone(board))
      .mockImplementation(
        async (_schema: unknown, _task: string, data: { tiles?: string[] }) =>
          data.tiles
            ? {
                solution: board.groups.map((g) => g.items),
                ambiguous: [{ item: "Slip", reason: "Still ambiguous" }],
              }
            : board.groups[1],
      );
    const repairs: string[] = [];
    await expect(
      verifyBoard(
        { generate, embed: vi.fn().mockResolvedValue(null) } as Client,
        board.topic,
        [],
        meter(),
        repairs,
        [],
      ),
    ).rejects.toThrow("two targeted");
    expect(repairs).toHaveLength(2);
  });
  it("rejects a different partition even if the solver reports no ambiguous tiles", async () => {
    const alternate = board.groups.map((g) => [...g.items]);
    [alternate[0][0], alternate[1][0]] = [alternate[1][0], alternate[0][0]];
    const generate = vi
      .fn()
      .mockResolvedValueOnce(structuredClone(board))
      .mockImplementation(
        async (_schema: unknown, _task: string, data: { tiles?: string[] }) =>
          data.tiles ? { solution: alternate, ambiguous: [] } : board.groups[0],
      );
    await expect(
      verifyBoard(
        { generate, embed: vi.fn().mockResolvedValue(null) } as Client,
        board.topic,
        [],
        meter(),
        [],
        [],
      ),
    ).rejects.toThrow("could not recover this group");
  });
});
it("uses the fallback for incomplete pageview windows", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ items: [{ views: 99 }] })),
  );
  try {
    expect(await views("Incomplete sample")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
