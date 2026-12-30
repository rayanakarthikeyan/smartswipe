import type { Answer, ConnectCard, RareAirCard, TriviaCard } from "../schemas";
import { normalize, tokens } from "../text";
import { jaccard } from "./dedup";

const indirect =
  /\b(?:provided (?:options|list)|(?:above|following) (?:text|options)|this (?:list|article|extract|release schedule)|scheduled for release|according to (?:the )?(?:source|article|passage)|dataset)\b/i;

export function selfContained(prompt: string) {
  return !indirect.test(prompt);
}

export function validateTrivia(card: TriviaCard, context?: string) {
  const errors: string[] = [];
  if (!selfContained(card.question))
    errors.push("Question refers to unavailable material");
  const options = card.options.map(normalize);
  if (
    options.length !== 4 ||
    options.some((o) => !o) ||
    new Set(options).size !== 4
  )
    errors.push("Use four distinct options");
  const answer = options[card.correctIndex];
  if (
    !answer ||
    (" " + normalize(card.question) + " ").includes(" " + answer + " ")
  )
    errors.push("Answer leaked in question");
  const lengths = card.options
    .map((o) => Array.from(o.trim()).length)
    .sort((a, b) => a - b);
  if (lengths[3] > 2.2 * ((lengths[1] + lengths[2]) / 2))
    errors.push("Unbalanced option lengths");
  if (context !== undefined) {
    const quote = card.evidenceSpan.trim();
    if (
      !quote ||
      !context.includes(quote) ||
      !jaccard(tokens(quote), tokens(context))
    )
      errors.push("Missing exact evidence from cited page");
  }
  return errors;
}

export type GroupIssue = { index: number; reason: string };
export function validateConnect(card: ConnectCard): GroupIssue[] {
  const errors: GroupIssue[] = [];
  const seen = new Set<string>(),
    levels = new Set<number>(),
    categories = new Set<string>();
  const words = card.groups.flatMap((g) =>
    Array.from(tokens(g.categoryTitle)).filter(
      (t) =>
        ![
          "a",
          "an",
          "of",
          "and",
          "the",
          "in",
          "on",
          "to",
          "for",
          "by",
          "with",
          "at",
          "or",
          "as",
        ].includes(t),
    ),
  );
  if (card.groups.length !== 4)
    errors.push({ index: 0, reason: "Expected four groups" });
  card.groups.forEach((group, index) => {
    if (
      group.items.length !== 4 ||
      levels.has(group.difficulty) ||
      categories.has(normalize(group.categoryTitle))
    )
      errors.push({
        index,
        reason: "Need four items and distinct categories and levels",
      });
    levels.add(group.difficulty);
    categories.add(normalize(group.categoryTitle));
    for (const item of group.items) {
      const key = normalize(item);
      if (!key || seen.has(key))
        errors.push({ index, reason: "Duplicate or empty tile: " + item });
      seen.add(key);
      if (words.some((word) => key.includes(word)))
        errors.push({ index, reason: "Category word in tile: " + item });
    }
  });
  return errors;
}

function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length)
    throw new Error("Invalid embedding dimension");
  const norm = Math.hypot(...a) * Math.hypot(...b);
  if (!Number.isFinite(norm) || !norm) throw new Error("Invalid embedding");
  return a.reduce((sum, v, i) => sum + v * b[i], 0) / norm;
}
// G is the mean of the six within-group pairs. P is the strongest competing group's mean.
export function separation(vectors: number[][]) {
  if (vectors.length !== 16) throw new Error("Expected sixteen vectors");
  const groups = [0, 4, 8, 12].map((i) => vectors.slice(i, i + 4));
  return groups.map((group, i) => {
    const intra =
      group.reduce(
        (sum, a, j) =>
          sum + group.slice(j + 1).reduce((s, b) => s + cosine(a, b), 0),
        0,
      ) / 6;
    const cross = groups
      .filter((_, k) => i !== k)
      .map(
        (others) =>
          group.reduce(
            (sum, a) => sum + others.reduce((s, b) => s + cosine(a, b), 0),
            0,
          ) / 16,
      );
    return intra - Math.max(...cross);
  });
}

export type Candidate = Pick<
  Answer,
  "canonicalName" | "aliases" | "sourceUrl" | "pageviews30d"
> & { length: number; linkCount: number };
const points = { common: 10, uncommon: 40, rare: 100 } as const;
export function calibrate(candidates: Candidate[]): Answer[] {
  // A single unit per ladder: never compare bytes to page views.
  const useTraffic = candidates.every((c) => c.pageviews30d !== null);
  const score = (c: Candidate) =>
    useTraffic ? c.pageviews30d! : c.length + 100 * c.linkCount;
  const ranked = [...candidates].sort(
    (a, b) =>
      score(b) - score(a) ||
      a.canonicalName.localeCompare(b.canonicalName, "en"),
  );
  const tail = Math.round(0.3 * ranked.length);
  return ranked.map(
    ({ canonicalName, aliases, sourceUrl, pageviews30d }, index) => {
      const rarityTier =
        index < tail
          ? "common"
          : index >= ranked.length - tail
            ? "rare"
            : "uncommon";
      return {
        canonicalName,
        aliases,
        sourceUrl,
        pageviews30d,
        rarityTier,
        points: points[rarityTier],
      };
    },
  );
}
export function validateRare(card: RareAirCard, entities?: Set<string>) {
  const errors: string[] = [];
  if (!selfContained(card.prompt))
    errors.push("Challenge refers to unavailable material");
  const seen = new Map<string, number>();
  if (card.validAnswers.length < 10 || card.validAnswers.length > 20)
    errors.push("Expected 10–20 answers");
  card.validAnswers.forEach((answer, i) => {
    if (entities && !entities.has(answer.sourceUrl))
      errors.push("Unknown entity: " + answer.canonicalName);
    if (answer.points !== points[answer.rarityTier])
      errors.push("Incorrect points for tier");
    for (const value of [answer.canonicalName, ...answer.aliases]) {
      const key = normalize(value);
      if (!key || (seen.has(key) && seen.get(key) !== i))
        errors.push("Ambiguous alias: " + value);
      seen.set(key, i);
    }
  });
  return errors;
}

function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(
          next[j - 1] + 1,
          row[j] + 1,
          row[j - 1] + Number(a[i - 1] !== b[j - 1]),
        ),
      );
    row = next;
  }
  return row[b.length];
}
export function matchAnswer(input: string, answers: Answer[]) {
  const key = normalize(input);
  if (!key || key.length > 100) return;
  let best: Answer | undefined,
    distance = Infinity;
  for (const answer of answers) {
    const score = Math.min(
      ...[answer.canonicalName, ...answer.aliases].map((alias) => {
        const candidate = normalize(alias);
        const len = Math.min(candidate.length, key.length);
        const tolerance = len < 5 ? 0 : len < 10 ? 1 : 2;
        const d =
          Math.abs(candidate.length - key.length) > tolerance
            ? Infinity
            : editDistance(candidate, key);
        return d <= tolerance ? d : Infinity;
      }),
    );
    if (score < distance) {
      best = answer;
      distance = score;
    } else if (score === distance) best = undefined;
  }
  return best;
}
