import { TriviaCard } from "../schemas";
import type { Source } from "../grounding/wiki";
import { shuffle } from "../text";
import { validateTrivia } from "./validators";

// A narrow, deterministic fast path. Only mask one unambiguous four-digit year
// in a short self-contained sentence. Otherwise defer to the grounded writer.
export function quickTrivia(topic: string, source: Source, round: number) {
  const facts = source.facts.filter(
    (text) =>
      text.length <= 146 &&
      !/^(he|she|they|it|its|his|her|this|the following|that|these|in addition)\b/i.test(
        text,
      ) &&
      !text.includes("–") &&
      (text.match(/\b(?:1[5-9]|20)\d\d\b/g) ?? []).length === 1,
  );
  const evidenceSpan = facts[round % facts.length];
  if (!evidenceSpan) return;
  const answer = evidenceSpan.match(/\b(?:1[5-9]|20)\d\d\b/)![0];
  const year = Number(answer);
  const offsets =
    year + 3 > new Date().getUTCFullYear() ? [-2, -5, -9] : [-4, -1, 3];
  const options = shuffle([answer, ...offsets.map((n) => String(year + n))]);
  const question = /^founded in \d{4}, it\b/i.test(evidenceSpan)
    ? `In which year was the ${source.title} founded?`
    : /\(born [^)]*\d{4}\)/.test(evidenceSpan) &&
        evidenceSpan.includes(source.title)
      ? `In what year was ${source.title} born?`
      : evidenceSpan.replace(answer, "____");
  const parsed = TriviaCard.safeParse({
    id: crypto.randomUUID(),
    type: "trivia",
    topic,
    difficulty: "warmup",
    question,
    options,
    correctIndex: options.indexOf(answer),
    evidenceSpan,
    smartFact: evidenceSpan,
    sourceUrl: source.url,
    primaryEntity: source.title,
  });
  if (parsed.success && !validateTrivia(parsed.data, evidenceSpan).length)
    return parsed.data;
}
