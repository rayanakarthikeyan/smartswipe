import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { FeedDeck } from "./schemas";
import { modelName } from "./llm/client";
const file = ".cache/feeds.json";
export class Lru<T> {
  private data = new Map<string, T>();
  constructor(private limit: number) {}
  get(key: string) {
    const value = this.data.get(key);
    if (value !== undefined) this.set(key, value);
    return value;
  }
  set(key: string, value: T) {
    this.data.delete(key);
    this.data.set(key, value);
    if (this.data.size > this.limit)
      this.data.delete(this.data.keys().next().value!);
  }
}
const memory = new Lru<FeedDeck>(40);
const key = (topic: string) =>
  [
    modelName(),
    process.env.EMBEDDING_MODEL ?? "none",
    topic.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " "),
  ].join(":");
async function readDisk(): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(file, "utf8")) ?? {};
  } catch {
    return {};
  }
}
export async function readFeed(topic: string) {
  const k = key(topic);
  const recent = memory.get(k);
  if (recent) return recent;
  const entry = FeedDeck.safeParse((await readDisk())[k]);
  if (entry.success) {
    memory.set(k, entry.data);
    return entry.data;
  }
}
let writing = Promise.resolve();
export async function cacheFeed(topic: string, deck: FeedDeck) {
  const id = key(topic);
  memory.set(id, FeedDeck.parse(deck));
  writing = writing
    .catch(() => {})
    .then(async () => {
      const data = await readDisk();
      delete data[id];
      data[id] = deck;
      await mkdir(".cache", { recursive: true });
      const temp = file + "." + crypto.randomUUID();
      await writeFile(
        temp,
        JSON.stringify(Object.fromEntries(Object.entries(data).slice(-60))),
      );
      await rename(temp, file);
    });
  return writing;
}
