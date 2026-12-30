import type { Card, FeedDeck, Telemetry } from "./schemas";
import type { Source } from "./grounding/wiki";
import {
  validateConnect,
  validateRare,
  validateTrivia,
} from "./engine/validators";
import { duplicate } from "./engine/dedup";

export type Version = "v1_baseline" | "v2_verified";
export type Failure = {
  topic: string;
  index: number;
  before: Card;
  after: Card;
  issues: string[];
  repairs: string[];
  judge: string;
};
export type Counts = {
  passed: number;
  solvable: number;
  grounded: number;
  duplicates: number;
  fun: number;
  distractors: number;
  cards: number;
  trivia: number;
  connect: number;
};
export type Summary = {
  passRate: number;
  solvable: number;
  grounding: number;
  duplication: number;
  funWin: number;
  distractorWin: number;
  p50: number;
  p95: number;
  perThousand: number;
};
export type Row = {
  model?: string;
  topic: string;
  category: string;
  results: Record<Version, { counts: Counts; telemetry: Telemetry }>;
  judgeCost: number;
  timestamp: string;
};
export type Report = {
  model: string;
  createdAt: string;
  requested: number;
  rows: Row[];
  summary: Record<Version, Summary>;
  categories: Record<string, Record<Version, Summary>>;
  byModel?: Record<string, Record<Version, Summary>>;
  diffs: Failure[];
  incomplete: string[];
};
export type Verdict = {
  faithful: boolean;
  ambiguous: boolean;
  plausible: boolean;
};
export type Judgment = {
  a: Verdict;
  b: Verdict;
  fun: "A" | "B" | "tie";
  distractors: "A" | "B" | "tie";
  reason: string;
};
export function inspect(card: Card, previous: Card[], sources: Source[]) {
  const context =
    card.type === "trivia"
      ? (sources.find((s) => s.url === card.sourceUrl)?.facts.join(" ") ?? "")
      : "";
  const issues =
    card.type === "trivia"
      ? validateTrivia(card)
      : card.type === "connect"
        ? validateConnect(card).map((x) => x.reason)
        : validateRare(card);
  const evidence =
    card.type === "trivia" &&
    card.evidenceSpan.length > 0 &&
    context.includes(card.evidenceSpan);
  return { issues, evidence, duplicate: !!duplicate(card, previous) };
}
export function assess(
  deck: FeedDeck,
  sources: Source[],
  judgments: Judgment[],
  isA: boolean[],
) {
  const counts: Counts = {
    passed: 0,
    solvable: 0,
    grounded: 0,
    duplicates: 0,
    fun: 0,
    distractors: 0,
    cards: deck.cards.length,
    trivia: 0,
    connect: 0,
  };
  const issues = deck.cards.map(({ card }, i) => {
    const check = inspect(
      card,
      deck.cards.slice(0, i).map((c) => c.card),
      sources,
    );
    const j = judgments[i],
      side = isA[i] ? "A" : "B",
      verdict = isA[i] ? j.a : j.b;
    const errors = [...check.issues];
    if (!errors.length) counts.passed++;
    if (check.duplicate) {
      counts.duplicates++;
      errors.push("Cross-card repetition");
    }
    if (card.type === "connect") {
      counts.connect++;
      if (verdict.ambiguous) errors.push("Ambiguous grouping");
      else if (!check.issues.length) counts.solvable++;
    }
    if (card.type === "trivia") {
      counts.trivia++;
      if (!check.evidence) errors.push("No exact evidence on the cited page");
      if (!verdict.faithful) errors.push("Judge flagged an unsupported fact");
      if (check.evidence && verdict.faithful) counts.grounded++;
      if (!verdict.plausible) errors.push("Implausible distractors");
      if (j.distractors === side) counts.distractors++;
    }
    if (j.fun === side) counts.fun++;
    return errors;
  });
  return { counts, issues };
}
export function percentile(values: number[], p: number) {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}
export function summarize(rows: Row[], version: Version): Summary {
  if (!rows.length) throw new Error("Cannot aggregate an empty benchmark");
  const runs = rows.map((row) => row.results[version]);
  const sum = (key: keyof Counts) =>
    runs.reduce((n, r) => n + r.counts[key], 0);
  const rate = (n: keyof Counts, d: keyof Counts = "cards") =>
    (100 * sum(n)) / sum(d);
  const ttfc = runs.map((r) => r.telemetry.timeToFirstCardMs);
  return {
    passRate: rate("passed"),
    solvable: rate("solvable", "connect"),
    grounding: rate("grounded", "trivia"),
    duplication: rate("duplicates"),
    funWin: rate("fun"),
    distractorWin: rate("distractors", "trivia"),
    p50: percentile(ttfc, 0.5),
    p95: percentile(ttfc, 0.95),
    perThousand:
      (1000 * runs.reduce((s, r) => s + r.telemetry.estimatedCostUsd, 0)) /
      sum("cards"),
  };
}

export function report(
  rows: Row[],
  examples: Failure[],
  model: string,
  requested: number,
  incomplete: string[],
): Report {
  const both = (set: Row[]) => ({
    v1_baseline: summarize(set, "v1_baseline"),
    v2_verified: summarize(set, "v2_verified"),
  });
  const categories = Object.fromEntries(
    [...new Set(rows.map((r) => r.category))].map((c) => [
      c,
      both(rows.filter((r) => r.category === c)),
    ]),
  );
  const models = [...new Set(rows.map((r) => r.model ?? model))];
  const byModel = Object.fromEntries(
    models.map((m) => [m, both(rows.filter((r) => (r.model ?? model) === m))]),
  );
  const priority = (f: Failure) =>
    Number(f.before.type === "connect") * 5 +
    f.issues.length +
    Number(!!f.repairs.length);
  const ranked = examples.slice().sort((a, b) => priority(b) - priority(a));
  const selected: Failure[] = [];
  for (const f of ranked)
    if (!selected.some((d) => d.topic === f.topic)) selected.push(f);
  const diffs = [
    ...selected,
    ...ranked.filter((f) => !selected.includes(f)),
  ].slice(0, 10);
  return {
    model: models.join(" + "),
    byModel,
    requested,
    createdAt: new Date().toISOString(),
    rows,
    summary: both(rows),
    categories,
    diffs,
    incomplete,
  };
}
