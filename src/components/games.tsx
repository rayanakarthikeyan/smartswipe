"use client";
import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  Lightbulb,
  Shuffle,
  X,
  SendHorizontal,
  Trophy,
} from "lucide-react";
import type {
  TriviaCard,
  ConnectCard,
  RareAirCard,
  Group,
  Answer,
} from "../lib/schemas";
import { matchAnswer } from "../lib/engine/validators";
import { shuffle } from "../lib/text";

type Game<T> = { card: T; finish: (points: number) => void };
export function Trivia({ card, finish }: Game<TriviaCard>) {
  const [choice, setChoice] = useState<number>();
  const done = choice !== undefined;
  return (
    <div className="game">
      <h1>{card.question}</h1>
      <div className="options grid">
        {card.options.map((text, i) => {
          const correct = done && i === card.correctIndex,
            wrong = done && !correct && choice === i;
          return (
            <button
              className={correct ? "correct" : wrong ? "wrong" : ""}
              key={text}
              disabled={done}
              onClick={() => {
                setChoice(i);
                finish(i === card.correctIndex ? 10 : 0);
              }}
            >
              <span className="letter">{String.fromCharCode(65 + i)}</span>
              {text}
              {correct ? (
                <Check size={20} className="ml-auto" />
              ) : wrong ? (
                <X size={20} className="ml-auto" />
              ) : null}
            </button>
          );
        })}
      </div>
      {done && (
        <aside className="fact rise" role="status">
          <strong className="flex items-center gap-2">
            <Lightbulb size={17} /> Smart Fact{" "}
            <span className="ml-auto">
              {choice === card.correctIndex ? "Correct! +10 XP" : "Good try"}
            </span>
          </strong>
          <p>{card.smartFact}</p>
          <a href={card.sourceUrl} target="_blank" rel="noreferrer">
            Wikipedia <ArrowUpRight size={13} />
          </a>
        </aside>
      )}
    </div>
  );
}

function BoardRow({ group }: { group: Group }) {
  return (
    <div
      className={"solved level" + group.difficulty}
      title={group.explanation}
    >
      <b>{group.categoryTitle}</b>
      <span>{group.items.join(" · ")}</span>
    </div>
  );
}
export function Connect({ card, finish }: Game<ConnectCard>) {
  const [tiles, setTiles] = useState(() => {
    let state = parseInt(card.id.replace(/-/g, "").slice(0, 8), 16) || 1;
    return shuffle(
      card.groups.flatMap((g) => g.items),
      () =>
        (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296,
    );
  });
  const [picked, setPicked] = useState<string[]>([]),
    [solved, setSolved] = useState<Group[]>([]);
  const [lives, setLives] = useState(4),
    [hint, setHint] = useState("");
  const won = solved.length === 4,
    done = won || !lives;
  function check() {
    const counts = card.groups.map(
      (g) => g.items.filter((t) => picked.includes(t)).length,
    );
    const match = card.groups[counts.indexOf(4)];
    if (match) {
      setSolved([...solved, match]);
      setTiles(tiles.filter((t) => !picked.includes(t)));
      setHint(match.explanation);
      if (solved.length === 3) finish(40);
    } else {
      setLives(lives - 1);
      setHint(counts.includes(3) ? "One away!" : "Try a different group");
      if (lives === 1) finish(0);
    }
    setPicked([]);
  }
  return (
    <div className="game connect">
      <div className="flex items-center justify-between gap-2">
        <h1>
          {done
            ? won
              ? "Solved! +40 XP"
              : "Out of lives"
            : "Find four groups of four"}
        </h1>
        <span className="lives flex gap-1" aria-label={lives + " lives"}>
          {[1, 2, 3, 4].map((n) => (
            <Heart
              key={n}
              size={16}
              color={lives >= n ? "#fa536b" : "var(--muted)"}
              fill={lives >= n ? "#fa536b" : "none"}
            />
          ))}
        </span>
      </div>
      <div className="board grid grid-cols-4">
        {(done ? card.groups : solved).map((g) => (
          <BoardRow group={g} key={g.difficulty} />
        ))}
        {!done &&
          tiles.map((t) => (
            <button
              className={t.length > 11 ? "long" : ""}
              key={t}
              aria-pressed={picked.includes(t)}
              onClick={() => {
                setHint("");
                if (picked.includes(t))
                  setPicked(picked.filter((p) => p !== t));
                else if (picked.length < 4) setPicked([...picked, t]);
              }}
            >
              {t}
            </button>
          ))}
      </div>
      <div className="hint" role="status">
        {done ? "" : hint}
      </div>
      {!done && (
        <div className="game-actions flex gap-3">
          <button onClick={() => setTiles(shuffle(tiles))}>
            <Shuffle size={15} />
            Shuffle
          </button>
          <button
            disabled={!picked.length}
            onClick={() => {
              setPicked([]);
              setHint("");
            }}
          >
            Clear
          </button>
          <button
            className="secondary ml-auto"
            disabled={picked.length !== 4}
            onClick={check}
          >
            Submit {picked.length}/4
          </button>
        </div>
      )}
      {done && (
        <details>
          <summary>Why these groups?</summary>
          {card.groups.map((g) => (
            <p key={g.difficulty}>
              <b>{g.categoryTitle}</b> · {g.explanation}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}

export function RareAir({ card, finish }: Game<RareAirCard>) {
  const [guess, setGuess] = useState(""),
    [answer, setAnswer] = useState<Answer>();
  const [show, setShow] = useState(false),
    [done, setDone] = useState(false),
    [miss, setMiss] = useState(false);
  function submit() {
    if (done) return;
    const found = matchAnswer(guess, card.validAnswers);
    if (found) {
      setAnswer(found);
      finish(found.points);
      setDone(true);
    } else setMiss(true);
  }
  return (
    <div className="game rare">
      <h1>{card.prompt}</h1>
      <p className="copy">
        Find a name on the {card.validAnswers.length}-answer ladder. The rarer
        your pick, the more XP you earn.
      </p>
      <div className={"meter " + (answer?.rarityTier ?? "")}>
        <span>
          Common <b>10</b>
        </span>
        <span>
          Uncommon <b>40</b>
        </span>
        <span>
          Rare <b>100</b>
        </span>
      </div>
      {!done ? (
        <form
          className="guess flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            aria-label="Your answer"
            placeholder="Type your answer…"
            value={guess}
            maxLength={100}
            onChange={(e) => {
              setGuess(e.target.value);
              setMiss(false);
            }}
          />
          <button
            className="primary"
            disabled={!guess.trim()}
            aria-label="Submit guess"
          >
            <SendHorizontal size={18} />
          </button>
        </form>
      ) : (
        answer && (
          <div className="reward rise" role="status">
            <Trophy size={21} />
            {answer.rarityTier === "rare"
              ? "RARE AIR!"
              : answer.canonicalName}{" "}
            +{answer.points} XP
          </div>
        )
      )}
      {miss && !done && (
        <p className="hint" role="status">
          Not on this ladder. Try another name.
        </p>
      )}
      <button
        className="reveal"
        aria-expanded={show}
        onClick={() => {
          if (!done) {
            setDone(true);
            finish(0);
          }
          setShow(!show);
        }}
      >
        {show ? "Hide" : "Reveal"} rarity ladder{" "}
        {show ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {show && (
        <div className="ladder rise">
          <small>
            {card.validAnswers.some((a) => a.pageviews30d === null)
              ? "Ranked by article size"
              : "Ranked by views over 30 days"}
          </small>
          {card.validAnswers.map((a) => (
            <a
              key={a.sourceUrl}
              href={a.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className={a === answer ? "hit" : ""}
            >
              {a.canonicalName}
              <ArrowUpRight size={13} />
              <span className="ml-auto">
                {a.pageviews30d?.toLocaleString("en-US") ?? "—"}
              </span>
              <b>+{a.points}</b>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
