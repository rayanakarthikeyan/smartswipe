import { z } from "zod";
import {
  client,
  meter,
  addUsage,
  ProviderError,
  type Meter,
  type Client,
} from "../llm/client";
import {
  Card,
  FeedDeck,
  type Difficulty,
  ConnectCard,
  TriviaCard,
  RareAirCard,
} from "../schemas";
import {
  expandLinks,
  ground,
  linkedEntities,
  measure,
  wikiUrl,
  type Source,
} from "../grounding/wiki";
import {
  calibrate,
  validateConnect,
  validateRare,
  validateTrivia,
  separation,
} from "./validators";
import { duplicate } from "./dedup";
import { alternateDate, quickTrivia } from "./quickTrivia";
import { normalize, shuffle } from "../text";
import {
  boardIdea,
  boardTask,
  groupIdea,
  runClock,
  split,
  type OnCard,
  type Slot,
} from "./shared";

const quiz = z.strictObject({
  fact: z.int().min(0),
  question: z.string(),
  answer: z.string(),
  distractors: z.array(z.string()).length(3),
  smartFact: z.string(),
  primaryEntity: z.string(),
});
const challenge = z.strictObject({
  prompt: z.string(),
  titles: z.array(z.string()).min(10).max(16),
});
const pair = z.strictObject({ rounds: z.array(challenge).length(2) });
const solver = z.strictObject({
  solution: z.array(z.array(z.string()).length(4)).length(4),
  ambiguous: z
    .array(z.strictObject({ item: z.string(), reason: z.string() }))
    .max(4),
});
const task = `Create a single punchy general-audience trivia question about this interest using ONE numbered fact. Return its zero-based fact number. The short answer MUST occur literally inside that fact, and the question must be unambiguous from that sentence alone. Do not include the answer in the stem. Use 3 distinct believable distractors of similar character length, same type as the answer. Give essential context like season/year and proper noun, including the source title if necessary. Avoid references to text, list or dataset. For warmup prefer a timeless, famous fact from the first page. Aim for under 85 characters, options under 28. Give a fun one-sentence explanation. Primary entity should be the specific person, object or event being tested, not the umbrella topic. Respect difficulty and exclusions.`;
const rareTask = `Build a "Name a …" challenge. Pick a coherent category of at least 10, ideally 14, DISTINCT exact article titles from the supplied list. Copy each title verbatim. All answers must clearly fit the prompt. Choose an accessible category relevant to the interest, widen to its field if needed. Prefer people, places, works or objects. No redirects or alternative names for the same entity. Prompt under 100 characters, no hints or examples. NEVER reference a list, article, data, source or dataset. Avoid excluded categories.`;

function describe(e: unknown) {
  if (e instanceof ProviderError) throw e;
  if (e instanceof z.ZodError)
    return (
      "Invalid " +
      e.issues
        .map((i) => i.path.join("."))
        .join(", ")
        .slice(0, 130)
    );
  return e instanceof Error ? e.message.slice(0, 180) : "Invalid candidate";
}
export function aliases(title: string) {
  const simple = title.replace(/\s+\([^()]+\)$/, "").replace(/^The /, "");
  const names = new Set<string>([simple]);
  if (/^[A-Z][\p{L}.'-]+ [A-Z][\p{L}.'-]+$/u.test(simple))
    names.add(simple.split(" ")[1]);
  names.delete(title);
  return Array.from(names);
}
export async function verifyBoard(
  ai: Client,
  topic: string,
  sources: Source[],
  usage: Meter,
  repairs: string[],
  avoid: string[],
) {
  const context = sources.map((s) => [s.title, s.facts.slice(0, 2)]);
  const draft = await ai.generate(
    boardIdea,
    boardTask +
      " Use four different kinds of thing, such as people, places, objects and actions. Avoid sets that are special cases of one another. Use actual names, no vague paraphrases.",
    { topic, context, avoid },
    usage,
  );
  const id = crypto.randomUUID();
  let margins: number[] | undefined;
  for (let attempt = 0; ; attempt++) {
    const candidate = {
      type: "connect" as const,
      topic,
      id,
      groups: draft.groups.map((g, i) => ({ ...g, difficulty: i + 1 })),
    };
    const issues = validateConnect(candidate);
    const items = candidate.groups.flatMap((g) => g.items);
    for (const [i, g] of candidate.groups.entries())
      if (g.items.some((t) => t.trim().length > 24))
        issues.push({ index: i, reason: "Shorten long tiles" });
    if (!issues.length) {
      const vectors = await ai.embed(items, usage);
      if (vectors) {
        margins = separation(vectors);
        margins.forEach((s, index) => {
          if (s < 0)
            issues.push({
              index,
              reason: "Negative embedding margin " + s.toFixed(3),
            });
        });
      }
    }
    if (!issues.length) {
      const { solution, ambiguous } = await ai.generate(
        solver,
        `Solve this word grouping puzzle. Return four specific groups of four, copying each input tile exactly once. Then check your solution. If an item belongs equally well in two of your groups, give its name and the two precise category rules it satisfies. Sharing a broad theme or being associated with a group is insufficient. Use an empty ambiguous array for a unique solution.`,
        { tiles: shuffle(items) },
        usage,
      );
      const groups = solution.map((row) => new Set(row.map(normalize)));
      const mismatch = candidate.groups.findIndex(
        (g) =>
          !groups.some((row) => g.items.every((t) => row.has(normalize(t)))),
      );
      if (mismatch !== -1)
        issues.push({
          index: mismatch,
          reason:
            "Blind solver could not recover this group. Use a more distinct connection.",
        });
      for (const hit of ambiguous) {
        const index = candidate.groups.findIndex((g) =>
          g.items.some((t) => normalize(t) === normalize(hit.item)),
        );
        if (index < 0) throw new Error("Solver referenced unknown tile");
        issues.push({ index, reason: hit.item + ": " + hit.reason });
      }
    }
    if (!issues.length) return { card: ConnectCard.parse(candidate), margins };
    const { index, reason } = issues[0];
    if (attempt === 2)
      throw new Error("Board rejected after two targeted repairs: " + reason);
    repairs.push("Group " + (index + 1) + " · " + reason);
    if (process.env.DEBUG_LLM)
      console.warn(
        "Board repair",
        issues,
        draft.groups.map((g) => g.categoryTitle),
      );
    draft.groups[index] = await ai.generate(
      groupIdea,
      "Design ONE new semantic group for a word puzzle, distinct from every fixed group. Your group MUST be directly about the given topic, using established terminology. Use a different aspect of the same topic. Four short standalone tiles under 18 characters and a unique category title. Do not repeat or reuse ANY word from the category titles in tiles, or vice versa. No ambiguities.",
      {
        topic,
        fixed: draft.groups.filter((_, i) => i !== index),
        rejected: draft.groups[index],
        issues: issues.filter((i) => i.index === index),
      },
      usage,
    );
  }
}

export async function v2Verified(
  topic: string,
  options: {
    onCard?: OnCard;
    round?: number;
    onSources?: (s: Source[]) => void;
    previous?: Card[];
  } = {},
) {
  const clock = runClock("v2_verified", options.onCard),
    ai = client();
  const sources = await ground(topic);
  options.onSources?.(sources);
  const previous = options.previous ?? [];
  const current = () => [
    ...previous,
    ...Array.from(clock.accepted.values(), (entry) => entry.card),
  ];
  const exclude = () =>
    current().map((c) =>
      c.type === "trivia"
        ? c.primaryEntity
        : c.type === "connect"
          ? c.groups.map((g) => g.categoryTitle).join(", ")
          : c.prompt,
    );
  const facts = sources
    .flatMap((s) =>
      s.facts.map((text) => ({ text, url: s.url, title: s.title })),
    )
    .filter(
      (f) =>
        !/(?:scheduled for release|list of .{0,30}(?:upcoming|releases)|incomplete list)/i.test(
          f.text,
        ),
    );
  if (!facts.length) throw new Error("No standalone evidence found");
  const titles = linkedEntities(sources);
  const sourceUrls = sources.map((s) => s.url);
  const round = options.round ?? 0;

  function accept(
    slot: Slot,
    card: Card,
    m: Meter,
    urls: string[],
    checks: string[],
    repairs: string[],
    rejected = repairs.length,
  ) {
    if (duplicate(card, current()))
      throw new Error(
        "Duplicate entity or excessive overlap. Choose an unrelated angle.",
      );
    clock.accept(
      slot,
      card,
      m,
      urls,
      [...checks, "Deck deduplication"],
      repairs,
      rejected,
    );
  }
  async function trivia(difficulty: Difficulty, n: number) {
    const usage = meter(),
      repairs: string[] = [];
    if (difficulty === "warmup") {
      const fast = quickTrivia(topic, sources[0], round);
      if (fast && !duplicate(fast, current())) {
        accept(
          difficulty,
          fast,
          usage,
          [fast.sourceUrl],
          [
            "Local year extraction",
            "Unique options",
            "Balanced lengths",
            "Hidden answer",
            "Exact source excerpt",
          ],
          repairs,
        );
        return;
      }
    }
    for (let attempt = 0; ; attempt++) {
      const asked = new Set(
        current().flatMap((card) =>
          card.type === "trivia" ? [card.evidenceSpan] : [],
        ),
      );
      const available = facts.filter((f) => !asked.has(f.text));
      const choices =
        available.length < 6 || attempt > 0
          ? available
          : available.filter((_, i) => (i + round) % 3 === n);
      const evidence = choices.slice(0, 12);
      try {
        const q = await ai.generate(
          quiz,
          task +
            " Focus on a surprising detail relevant to the player's interest. Use an engaging clue and credible same-era alternatives. Do not ask about release lists, page metadata or future schedules.",
          {
            topic,
            difficulty,
            facts: evidence.map((s, i) => [i, s.title, s.text]),
            avoid: exclude(),
            feedback: repairs,
          },
          usage,
        );
        const source = evidence[q.fact];
        if (
          !source ||
          !(" " + normalize(source.text) + " ").includes(
            " " + normalize(q.answer) + " ",
          )
        )
          throw new Error(
            "Choose a short answer copied literally from a numbered fact.",
          );
        const options = shuffle([q.answer, ...q.distractors]);
        const card = TriviaCard.parse({
          id: crypto.randomUUID(),
          type: "trivia",
          topic,
          difficulty,
          question: q.question,
          options,
          correctIndex: options.indexOf(q.answer),
          smartFact: q.smartFact,
          evidenceSpan: source.text,
          sourceUrl: source.url,
          primaryEntity: q.primaryEntity,
        });
        const issues = validateTrivia(
          card,
          sources.find((s) => s.url === source.url)?.facts.join(" ") ?? "",
        );
        if (issues.length) throw new Error(issues.join(", "));
        accept(
          difficulty,
          card,
          usage,
          [source.url],
          [
            "Unique options",
            "Balanced lengths",
            "Hidden answer",
            "Exact source excerpt",
          ],
          repairs,
        );
        return;
      } catch (e) {
        const why = describe(e);
        repairs.push(why);
        if (attempt === 2) {
          const alternate = alternateDate(
            topic,
            sources,
            current(),
            difficulty,
            round,
          );
          if (!alternate) throw new Error("Trivia rejected: " + why);
          accept(
            difficulty,
            alternate,
            usage,
            [alternate.sourceUrl],
            [
              "Local year extraction",
              "Unique options",
              "Balanced lengths",
              "Hidden answer",
              "Exact source excerpt",
            ],
            repairs,
          );
          return;
        }
      }
    }
  }
  async function board() {
    const usage = meter(),
      repairs: string[] = [];
    const generate = () =>
      verifyBoard(ai, topic, sources, usage, repairs, exclude());
    let result = await generate();
    if (duplicate(result.card, current())) {
      repairs.push("A previous round used the same board");
      result = await generate();
    }
    const { card, margins } = result;
    const checks = ["16 unique tiles", "No category leaks", "Blind solver"];
    if (margins)
      checks.push("Minimum separation " + Math.min(...margins).toFixed(3));
    accept("connect", card, usage, sourceUrls, checks, repairs);
  }
  async function ladders() {
    const joint = meter();
    const allowed = new Map(titles.map((t) => [normalize(t), t]));
    const pool =
      titles.length <= 420
        ? titles
        : [...titles.slice(0, 70), ...shuffle(titles.slice(70)).slice(0, 350)];
    const data = { topic, titles: pool, avoid: exclude() };
    const { rounds } = await ai.generate(
      pair,
      rareTask +
        " Create TWO very different challenges with disjoint answers and categories.",
      data,
      joint,
    );
    // Validate and register sequentially so a second, overlapping ladder can be regenerated.
    for (const [i, initial] of rounds.entries()) {
      const usage = meter(),
        repairs: string[] = [];
      addUsage(usage, split(joint, 2, i));
      let next = initial;
      for (let attempt = 0; ; attempt++) {
        try {
          const extra = next.titles.filter((t) => !allowed.has(normalize(t)));
          if (extra.length)
            for (const t of await expandLinks(topic, sources, extra))
              allowed.set(normalize(t), t);
          const selected = [
            ...new Set(
              next.titles
                .map((t) => allowed.get(normalize(t)))
                .filter((t): t is string => !!t),
            ),
          ];
          if (selected.length < 10)
            throw new Error("Select 14 distinct titles exactly as listed");
          const answers = selected.map((canonicalName) => ({
            canonicalName,
            aliases: aliases(canonicalName).filter(
              (a) =>
                !selected.some(
                  (t) =>
                    t !== canonicalName &&
                    [t, ...aliases(t)].map(normalize).includes(normalize(a)),
                ),
            ),
          }));
          const measured = await measure(answers);
          const validAnswers = calibrate(measured);
          const card = RareAirCard.parse({
            id: crypto.randomUUID(),
            topic,
            type: "rare_air",
            prompt: next.prompt.replace(
              / (?:from|in|on) (?:the )?(?:provided |given )?(?:list|dataset|data|options)\b/i,
              "",
            ),
            validAnswers,
          });
          const issues = validateRare(card, new Set(selected.map(wikiUrl)));
          if (issues.length) throw new Error(issues.join(", "));
          const basis = validAnswers.some((a) => a.pageviews30d === null)
            ? "Article length fallback"
            : "30-day pageviews";
          accept(
            i ? "rare2" : "rare1",
            card,
            usage,
            validAnswers.map((a) => a.sourceUrl),
            ["Linked Wikipedia entities", "Distinct aliases", basis],
            repairs,
          );
          break;
        } catch (e) {
          const why = describe(e);
          if (attempt === 2) throw new Error("Rare Air rejected: " + why);
          repairs.push(why);
          next = await ai.generate(
            challenge,
            rareTask,
            {
              ...data,
              titles: pool.filter(
                (t) =>
                  !current().some(
                    (c) =>
                      c.type === "rare_air" &&
                      c.validAnswers.some((a) => a.canonicalName === t),
                  ),
              ),
              avoid: exclude(),
              feedback: repairs,
            },
            usage,
          );
        }
      }
    }
  }
  const results = await Promise.allSettled([
    trivia("warmup", 0),
    trivia("enthusiast", 1),
    trivia("deep_cut", 2),
    board(),
    ladders(),
  ]);
  if (process.env.DEBUG_LLM)
    for (const r of results)
      if (r.status === "rejected") console.warn(r.reason.message.slice(0, 160));
  for (const r of results) if (r.status === "rejected") throw r.reason;
  return FeedDeck.parse(clock.done());
}
