<picture>
  <source media="(max-width: 680px)" srcset="docs/visuals/cover-mobile.svg">
  <img width="100%" src="docs/visuals/cover.svg" alt="SmartSwipe — a six-card game for any topic, built with Next.js, TypeScript and Gemini.">
</picture>

<p align="center">
  <a href="#run-locally"><strong>Play locally</strong></a> &nbsp; · &nbsp;
  <a href="#what-runs-where"><strong>Game engine</strong></a> &nbsp; · &nbsp;
  <a href="#how-i-measured-it"><strong>Results</strong></a> &nbsp; · &nbsp;
  <a href="docs/screenshots/evals.png"><strong>Dashboard</strong></a>
</p>

Pick a topic like IPL cricket. Answer a trivia question, sort 16 tiles into four groups, then try to name an uncommon answer. **Six decks work without an API key.** Open the Pipeline Inspector on a trivia card to see the Wikipedia excerpt behind the answer.

![SmartSwipe desktop feed showing an IPL trivia question](docs/screenshots/feed.png)

[![CI](https://github.com/rayanakarthikeyan/smartswipe/actions/workflows/ci.yml/badge.svg)](https://github.com/rayanakarthikeyan/smartswipe/actions/workflows/ci.yml) &nbsp; [Phone preview](docs/screenshots/mobile.png) · [Connect grid](docs/screenshots/connect.png) · [Rare Air](docs/screenshots/rare-air.png)

## What I improved

In one [Christopher Nolan puzzle](docs/evaluation.md#one-board-two-kinds-of-duplicate), Gemini put *Inception* under both Nolan films and words ending in “ception”. The board had the right shape, but a player had no way to tell the two tiles apart.

I added a [TypeScript check](src/lib/engine/validators.ts) for 16 distinct tiles. A separate model call tries to solve the shuffled board without seeing the category names. If a group fails, the [generator](src/lib/engine/v2Verified.ts) can rewrite just that group, with a limit of two retries. I also grounded trivia in Wikipedia excerpts and added [checks for repeated cards](src/lib/engine/dedup.ts) across each round.

<picture>
  <source media="(max-width: 680px)" srcset="docs/visuals/engine-mobile.svg">
  <img width="100%" src="docs/visuals/engine.svg" alt="Wikipedia excerpts inform generation. TypeScript checks the cards, a blind solver tests Connect boards and the browser scores the game.">
</picture>

## How I measured it

**The verified version passed more rules, but the model judge preferred the original games for fun.** I compared a single prompt per game type with a version that retrieves sources, checks each card and can repair a failed group. Both used the same Gemini model on the same topics.

<picture>
  <source media="(max-width: 680px)" srcset="docs/visuals/comparison-mobile.svg">
  <img width="100%" src="docs/visuals/comparison.svg" alt="On 25 completed topics, baseline versus verified rule pass rates were 88.7% and 100%. Unambiguous boards were 64% and 72%. A blind model judge preferred the baseline for fun in 70% of comparisons and the verified version in 18.7%.">
</picture>

Only **25 of 50 planned topics** produced complete pairs. Each version supplied 150 cards. A blind model judge saw the two versions in random order and chose the baseline for fun in 105 of 150 comparisons. The preference bars omit ties. A useful next test would ask players to compare different wrong answers while holding the facts fixed.

<details>
<summary>Exact counts and the evaluation dashboard</summary>

| Measure | Baseline | Verified |
| --- | ---: | ---: |
| Cards passing format and game rules | 133/150 (88.7%) | 150/150 (100%) |
| Cards flagged as repeats within a round | 11/150 (7.3%) | 0/150 (0%) |
| Boards passing checks and judged unambiguous | 16/25 (64%) | 18/25 (72%) |

[![Saved SmartSwipe benchmark dashboard with timing, costs and failure analysis](docs/screenshots/evals.png)](docs/screenshots/evals.png)

</details>

[Full results and limitations](docs/evaluation.md) · [Benchmark script](scripts/run-evals.ts) · [Raw results and ten failure examples](evals/results.json)

## Run locally

Use Node.js 22 or 24 and npm.

```sh
npm ci
npm run dev
```

Open [the feed](http://localhost:3000) or [the engineering dashboard](http://localhost:3000/evals). **No key is needed to play the six included decks or inspect saved evaluations.** With no provider configured, reaching the end of a deck moves to the next preset.

Try IPL Cricket first. Pick an answer and open **Pipeline Inspector** to check the source excerpt. Press ↓ for Connect, then ↓ again for Rare Air. Try an IPL team's abbreviation. On a phone, swipe vertically.

<details>
<summary>Preview Connect and Rare Air</summary>

| Connect 4×4 | Rare Air |
| --- | --- |
| ![Connect grid](docs/screenshots/connect.png) | ![Rarity ladder](docs/screenshots/rare-air.png) |

</details>

## Generate new games

Copy [`.env.example`](.env.example) to `.env.local`. Set `LLM_API_KEY` and `LLM_MODEL` for your provider. Gemini models start with `gemini-`. For OpenAI, use a model with strict structured outputs, such as `gpt-4.1-mini`. The SDK and keys stay on the server.

- `EMBEDDING_MODEL` enables cosine separation checks on Connect tiles. Without it, the deterministic checks and blind solver still run.
- For an unlisted model, set `INPUT_USD_PER_MILLION` and `OUTPUT_USD_PER_MILLION`. Set `EMBEDDING_USD_PER_MILLION` for a different embedding price. Rates are estimates for comparison. Check [Google's price table](https://ai.google.dev/gemini-api/docs/pricing) or [OpenAI's model pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini) before a large run.
- A custom interest goes to Wikipedia search and your model provider. Use public topics. A new deck can make several billable requests. When you reach the last card, the feed starts preparing another round.

## What runs where

| Step | Implementation |
| --- | --- |
| Grounding | [wiki.ts](src/lib/grounding/wiki.ts) fetches four ranked English Wikipedia pages with extracts and article links. It falls back to the summary endpoint for missing extracts. |
| Generation | [v2Verified.ts](src/lib/engine/v2Verified.ts) runs the game writers concurrently. A suitable single-year sentence can produce a first question locally. The model selects a numbered fact for other questions. TypeScript supplies the original excerpt and URL. |
| Verification | [validators.ts](src/lib/engine/validators.ts) checks distractor length, stem leakage, tile uniqueness, overlap and answer aliases. A second model call sees shuffled tiles alone. Up to two single-group repairs are allowed. |
| Rarity | Answer articles are checked against Wikipedia. The top 30% by views score 10 XP, the middle 40% score 40 and the bottom 30% score 100. An incomplete 30-day window switches the whole ladder to article length. |
| Delivery | [POST /api/feed](src/app/api/feed/route.ts) streams validated cards as newline-delimited JSON. Cached decks use regular JSON. The browser handles guesses, shuffling, hints, scoring and streaks locally. |

The bundled [preset decks](src/data) combine reviewed generation runs with editorial cards. The inspector identifies the origin of each card. `npm run prewarm` copies the reviewed packs to the local disk cache. `npm run prewarm -- --refresh` generates fresh candidates in `.cache/feeds.json`. Add `--publish` to replace the bundled JSON intentionally. Review replacements before committing them.

## Reproduce the benchmark

```sh
npx tsx scripts/run-evals.ts --limit 10
npx tsx scripts/run-evals.ts --limit 50
```

Both commands need live API access. The harness interleaves [five categories](evals/topics.json), runs a single-shot [baseline](src/lib/engine/v1Baseline.ts) and the verified pipeline on every topic, then randomizes the two sides independently for each card pair. It saves judged results to [evals/results.json](evals/results.json). The dashboard uses those results directly. Use `--resume` after interruption with the same model and code revision to reuse completed checkpoints.

A quota limit split the saved run across two Gemini models. The dashboard lets you inspect each group separately. The [evaluation notes](docs/evaluation.md) explain the unfinished topics, model versions and limits of the comparison.

## Checks

```sh
npm run check
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser suite plays through a handpicked deck, exercises touch and keyboard controls, checks the custom-interest form and opens the dashboard. It runs against a production server on port 3077 unless `BASE_URL` is set. Set `SCREENSHOTS=1` to update the README images.

## Deployment notes

Use a Node.js host with streaming responses. The memory cache and request limiter are per process. Disk writes are best effort on read-only or ephemeral hosts. Configure a shared rate limit and a provider spend cap before opening live generation to untrusted traffic. The per-card inspector reports generation time, including verification, rather than the time to serve a cached card.

## Sources

Article excerpts are credited to Wikipedia contributors on each linked page, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). SmartSwipe adapts article facts into questions. Popularity data comes from [Wikimedia Analytics](https://wikitech.wikimedia.org/wiki/Analytics/AQS/Pageviews). Topic banners are original generated illustrations. Inter and Space Grotesk are served locally through Fontsource.
