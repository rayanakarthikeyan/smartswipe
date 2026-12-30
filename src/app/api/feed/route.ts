import { z } from "zod";
import { Topic } from "../../../lib/schemas";
import { seed } from "../../../lib/seeds";
import { readFeed, cacheFeed, Lru } from "../../../lib/cache";
import { v2Verified } from "../../../lib/engine/v2Verified";
import { ProviderError } from "../../../lib/llm/client";
export const runtime = "nodejs";
export const maxDuration = 120;

const input = z.strictObject({
  topic: Topic,
  round: z.int().min(0).max(1_000_000).default(0),
});
const windows = new Lru<{ count: number; expires: number }>(1024);
let active = 0;
function allowed(request: Request) {
  const key = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  let window = windows.get(key);
  if (!window || window.expires <= Date.now()) {
    window = { count: 0, expires: Date.now() + 60_000 };
    windows.set(key, window);
  }
  return active < 4 && ++window.count <= 8;
}
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.includes("application/json"))
    return Response.json({ error: "Send a JSON body." }, { status: 415 });
  if (Number(req.headers.get("content-length")) > 2000)
    return new Response(null, { status: 413 });
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Enter an interest of 2–96 characters." },
      { status: 400 },
    );
  const { topic, round } = parsed.data;
  const cached = (await seed(topic)) ?? (await readFeed(topic));
  if (!round && cached) return Response.json(cached);
  if (!process.env.LLM_API_KEY)
    return Response.json(
      { error: "Custom generation needs a model key. Try a preset." },
      { status: 503 },
    );
  if (!allowed(req))
    return Response.json(
      { error: "Too many decks in progress. Try again in a minute." },
      { status: 429 },
    );
  active++;
  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: unknown) {
        if (!cancelled)
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
      try {
        const deck = await v2Verified(topic, {
          round,
          previous: round ? cached?.cards.map((p) => p.card) : undefined,
          onCard: (entry) => send({ entry }),
        });
        if (!round)
          await cacheFeed(topic, deck).catch(() =>
            console.warn("Feed cache unavailable"),
          );
        send({ done: deck.telemetry });
      } catch (error) {
        send({
          error:
            error instanceof ProviderError
              ? error.message
              : "Some cards didn’t pass verification. Try again or pick a different interest.",
        });
      } finally {
        active--;
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
