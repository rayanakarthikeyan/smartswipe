import { readFile } from "node:fs/promises";
import { FeedDeck } from "./schemas";
import { presets } from "./topics";
const stored = new Map<number, FeedDeck>();
export async function seed(topic: string) {
  const index = presets.findIndex((t) => t === topic);
  if (index < 0) return;
  if (stored.has(index)) return stored.get(index);
  try {
    const data = FeedDeck.parse(
      JSON.parse(
        await readFile(process.cwd() + "/src/data/" + index + ".json", "utf8"),
      ),
    );
    stored.set(index, data);
    return data;
  } catch {
    return undefined;
  }
}
