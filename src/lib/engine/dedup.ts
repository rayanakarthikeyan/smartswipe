import type { Card } from "../schemas";
import { normalize, tokens } from "../text";

export function jaccard(a: Set<string>, b: Set<string>) {
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared / Math.max(1, a.size + b.size - shared);
}
export function fingerprint(card: Card) {
  switch (card.type) {
    case "trivia":
      return {
        entity: normalize(card.primaryEntity),
        words: tokens(card.question),
      };
    case "connect":
      return {
        entity: "",
        words: tokens(
          card.groups
            .flatMap((group) => [group.categoryTitle, ...group.items])
            .join(" "),
        ),
      };
    case "rare_air":
      return {
        entity: normalize(card.prompt),
        words: tokens(
          card.prompt +
            " " +
            card.validAnswers.map((a) => a.canonicalName).join(" "),
        ),
      };
  }
}
export function duplicate(card: Card, previous: Card[]) {
  const a = fingerprint(card);
  return previous.find((c) => {
    const b = fingerprint(c);
    return (
      (a.entity && a.entity === b.entity) || jaccard(a.words, b.words) > 0.7
    );
  });
}
