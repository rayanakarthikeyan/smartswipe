# Evaluating SmartSwipe

A deck can be accurate and still make a dull game. This benchmark scores those questions separately. [Run-level data](../evals/results.json) backs the charts and examples at `/evals`.

## Recorded results

The saved run includes **25 of 50 topics**, with 150 cards per pipeline. Provider quota limits, rejected candidates and an interrupted run left 25 topics without a complete comparison. Their names are in the report's `incomplete` array. The percentages below apply only to completed pairs.

| Measure | Baseline | Verified |
| --- | ---: | ---: |
| Deterministic checks passed | 88.7% | 100% |
| Ambiguity-free Connect boards | 64% | 72% |
| Trivia with exact evidence and a positive faithfulness verdict | 0% | 90.7% |
| Repeated cards | 7.3% | 0% |
| Fun preference | 70% | 18.7% |
| Distractor preference | 64% | 26.7% |
| Median time to first card | 2,473 ms | 2,461 ms |
| 95th percentile time to first card | 13,329 ms | 5,586 ms |
| Estimated generation cost per 1,000 cards | $0.535 | $0.617 |

The verified cards cleared more constraints and had fewer repeats. The judge preferred baseline games for fun and distractors. The median verified first card arrived inside the three-second target, while the slowest runs missed it. The strongest next experiment would hold the evidence fixed and test more challenging distractors with human players.

## Setup

[The suite](../evals/topics.json) has ten interests in each of five buckets. The harness walks across the buckets before moving to the next row, so the first ten include two topics per bucket.

1. Both pipelines receive the same interest and use the same model. The baseline makes one independent call per game type, with no retrieved material or repair. Its claimed citations remain unverified until evaluation.
2. The verified writer retrieves Wikipedia extracts and linked articles, then creates candidates concurrently. It can turn a single unambiguous year into a question locally. Other trivia writers select a source sentence by index. The emitted evidence is copied from that sentence.
3. TypeScript validates candidates before they enter the feed. Connect uses a separate shuffled board with the four intended categories removed. Repairs replace only one group, with a limit of two. Embedding separation is optional and was disabled for the recorded run.
4. A judge sees six matched slots. Each gets an independent random A/B assignment. Pipeline labels, telemetry and validation results are withheld. The judge sees article excerpts, questions, options, answers and explanations. Its structured verdicts are mapped back to their original sides before aggregation.

The recorded comparisons span two batches. The first 18 completed pairs used Gemini 3.5 Flash-Lite and [5ed20f8](https://github.com/rayanakarthikeyan/smartswipe/tree/5ed20f8). That model reported its quota limit. Seven additional pairs used Gemini 3.1 Flash-Lite. Their single-shot writer used [066ba8d](https://github.com/rayanakarthikeyan/smartswipe/tree/066ba8d) or later, with the strengthened blind solver and alternate date checks at [1cf9b73](https://github.com/rayanakarthikeyan/smartswipe/tree/1cf9b73). The dashboard lets you isolate either group.

Both sides and the judge always use the same model within a pair. The overall rates describe this particular mix of topics, models and code revisions. The two groups cover different interests and the later batch includes previously rejected topics. Their difference cannot isolate a model effect. Fresh runs can change with the model, article text, traffic window and random draws.

## Reading the numbers

| Metric | Calculation |
| --- | --- |
| Constraint pass | Share of delivered cards passing their deterministic format-specific checks. See [validators](../src/lib/engine/validators.ts). |
| Ambiguity-free | Number of Connect boards passing the deterministic checks that the evaluation judge also marks unambiguous, divided by all Connect boards. |
| Evidence | Fraction of trivia questions with both an exact excerpt on the cited retrieved page and a positive faithfulness verdict. A missing quote is a provenance failure, even if the answer is correct. |
| Duplication | Share of cards with a repeated primary entity or token-set Jaccard similarity greater than 0.70 against an earlier card in the same deck. |
| Fun and distractor wins | Direct wins divided by all pairs for fun, and trivia pairs for distractors. Neither side wins a tie. |
| Time to first card | Nearest-rank p50 and p95 over the first accepted card from each run, including network and quota waits. The three-second target applies to cold starts. |
| Cost per 1,000 | Estimated token spend on generation and verification divided by delivered cards, multiplied by 1,000. Judge spend is stored separately. Shared calls allocate cost equally among their cards. |

Every row represents a full pair of decks plus a judge ballot. A rejected candidate within a completed run contributes to repair counts and cost. Unfinished topics are listed separately and excluded from the aggregate. This makes the pass rate conditional on delivery. It cannot measure availability. Provider delays can dominate the latency tail, especially under a shared quota.

[The aggregator](../src/lib/evaluation.ts) ranks actual baseline failures by number of issues, prioritizes grouping failures and instances with repair history, then selects distinct topics first. Each example pairs the failed baseline card with the independently generated v2 card in that slot. A repair refers to an earlier v2 candidate. The UI identifies first-attempt successes.

## One board, two kinds of duplicate

The Christopher Nolan example in [the saved comparisons](../evals/results.json) shows where a simple check works and where it falls short.

| Board | Tiles and groups | What the check saw |
| --- | --- | --- |
| Baseline | *Inception* appeared in both “Directed by Christopher Nolan” and “Words ending in 'ception'”. | Only 15 distinct labels across 16 tiles. The validator flagged the duplicate. |
| Verified | *Inception* appeared once. The production companies group included both *Syncopy* and *Syncopy Inc*. | All 16 labels were distinct after normalization. The board passed, and the judge marked it unambiguous. |

The two boards were generated independently. The verified board passed on its first attempt. A player could still reasonably treat the two Syncopy labels as the same answer. A useful follow-up test would check company aliases within a group and measure how often that rule also rejects genuinely different names.

## What the first run caught

- A search for Bollywood in the 2000s returned release schedules from other years. Several well-formed questions asked essentially the same thing. The feed now excludes list pages from that specific search, drops schedule snippets and rejects questions that refer to unseen options.
- A busy Wikipedia search returned HTTP 200 with an API error instead of articles. The client now handles the error code and retries with backoff. A generator query fetches search results, leads and links together.
- A model proposed swapping words across groups without showing that either new group worked. The solver now returns its full partition of all sixteen tiles. TypeScript compares the four unordered sets to the intended solution before accepting a board.
- The blind judge sometimes prefers the baseline. Good citations establish traceability. They cannot determine whether a clue feels rewarding or whether the wrong answers are convincing.

## Reproduction and limits

Run `npx tsx scripts/run-evals.ts --limit 50` with the credentials described in the [README](../README.md). A new run writes a progress snapshot after each completed pair. A partial run exits nonzero. Save any previous report before launching a fresh run.

`--resume` reuses completed rows for the active model and local checkpoints under `.cache/bench`. Use matching topic order and settings. To finish outstanding topics while retaining the other model's completed rows, use `npx tsx scripts/run-evals.ts --limit 50 --resume --include-prior-models`. This is the explicit opt-in for mixed batches. The harness never pairs a baseline with a verified deck produced by a different model.

The same model family writes and judges the cards. Randomized order limits position bias, but the judge can still have stylistic preferences. The Rare Air ladder is a finite set of checked answers. Article popularity approximates familiarity and an article link alone cannot prove every claimed relationship. The four search results form a limited reference set. Human playtesting would be the next check on both fun and ambiguity.
