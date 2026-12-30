import { config } from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import { presets } from "../src/lib/topics";
import { cacheFeed, readFeed } from "../src/lib/cache";
import { seed } from "../src/lib/seeds";
import { v2Verified } from "../src/lib/engine/v2Verified";
config({ path: ".env.local", quiet: true });
process.env.WAIT_FOR_QUOTA = "1";
async function main() {
  await mkdir("src/data", { recursive: true });
  const refresh = process.argv.includes("--refresh");
  const publish = process.argv.includes("--publish");
  for (const [i, topic] of presets.entries()) {
    let deck = (await seed(topic)) ?? (await readFeed(topic));
    if (refresh || !deck) {
      deck = await v2Verified(topic, {
        onCard: ({ card, telemetry }, slot) =>
          console.log(
            topic,
            slot,
            telemetry.latencyMs + "ms",
            card.type === "trivia"
              ? card.question
              : card.type === "rare_air"
                ? card.prompt
                : "board",
          ),
      });
    }
    await cacheFeed(topic, deck);
    if (publish)
      await writeFile(
        "src/data/" + i + ".json",
        JSON.stringify(deck, null, 2) + "\n",
      );
    console.log("Saved", topic, deck.telemetry.estimatedCostUsd);
  }
}
main().catch((e) => {
  console.error(e.message.slice(0, 360));
  process.exitCode = 1;
});
