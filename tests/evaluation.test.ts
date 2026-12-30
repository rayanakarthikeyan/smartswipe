import { describe, expect, it } from "vitest";
import {
  assess,
  percentile,
  summarize,
  type Judgment,
  type Report,
} from "../src/lib/evaluation";
import topics from "../evals/topics.json";
import { FeedDeck } from "../src/lib/schemas";
import { readFileSync, existsSync } from "node:fs";
import data from "../src/data/0.json";

describe("benchmark integrity", () => {
  it("covers 50 distinct topics across five equal buckets", () => {
    expect(topics.map((c) => c.topics.length)).toEqual([10, 10, 10, 10, 10]);
    expect(new Set(topics.flatMap((c) => c.topics)).size).toBe(50);
  });
  it("uses nearest rank for tail latency", () => {
    expect(percentile([10, 15, 20, 5], 0.5)).toBe(10);
    expect(percentile([10, 15, 20, 5], 0.95)).toBe(20);
  });
  it("undoes random ordering and credits no win on ties", () => {
    const deck = FeedDeck.parse(data);
    const side = { faithful: true, ambiguous: false, plausible: true };
    const ballots: Judgment[] = deck.cards.map(() => ({
      a: side,
      b: side,
      fun: "A",
      distractors: "tie",
      reason: "",
    }));
    const order = [true, false, true, false, true, true];
    const a = assess(deck, [], ballots, order).counts,
      b = assess(
        deck,
        [],
        ballots,
        order.map((x) => !x),
      ).counts;
    expect([a.fun, b.fun]).toEqual([4, 2]);
    expect([a.distractors, b.distractors]).toEqual([0, 0]);
    expect(a.grounded).toBe(0);
  });
  it.runIf(existsSync("evals/results.json"))(
    "can recompute every published aggregate from run-level evidence",
    () => {
      const report: Report = JSON.parse(
        readFileSync("evals/results.json", "utf8"),
      );
      expect(report.rows.length + report.incomplete.length).toBe(
        report.requested,
      );
      expect(new Set(report.rows.map((r) => r.topic)).size).toBe(
        report.rows.length,
      );
      for (const version of ["v1_baseline", "v2_verified"] as const) {
        expect(summarize(report.rows, version)).toEqual(
          report.summary[version],
        );
        for (const [model, comparison] of Object.entries(
          report.byModel ?? {},
        )) {
          const cohort = report.rows.filter(
            (row) => (row.model ?? report.model) === model,
          );
          expect(summarize(cohort, version)).toEqual(comparison[version]);
        }
        for (const [category, comparison] of Object.entries(report.categories))
          expect(
            summarize(
              report.rows.filter((r) => r.category === category),
              version,
            ),
          ).toEqual(comparison[version]);
        for (const { results } of report.rows) {
          const t = results[version].telemetry;
          expect(t.pipelineVersion).toBe(version);
          expect(t.promptTokens).toBeGreaterThan(0);
          expect(t.completionTokens).toBeGreaterThan(0);
          expect(t.timeToFirstCardMs).toBeLessThanOrEqual(t.latencyMs);
          if (version === "v2_verified")
            expect(t.groundingSources.length).toBeGreaterThan(0);
        }
      }
    },
  );
});
