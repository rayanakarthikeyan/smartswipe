"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Aperture,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clapperboard,
  CodeXml,
  Grid2X2,
  Layers3,
  LoaderCircle,
  Network,
  Plus,
  Rocket,
  Search,
  Sparkles,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { Header } from "./header";
import { Trivia, Connect, RareAir } from "./games";
import type { Playable } from "../lib/schemas";
import { presets } from "../lib/topics";

function Bat() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
    >
      <path
        d="M3 16 13 6l5 5L8 21a2 2 0 0 1-2 0l-3-3q-1-1 0-2ZM15 8l5-5m-4 6 5-5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx="18.7" cy="18.5" r="2.6" />
    </svg>
  );
}
function Ball() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <circle cx="12" cy="12" r="10" />
      <path
        d="m12 7-5 4 2 5h6l2-5-5-4ZM12 7V2m5 9 5-1M7 11l-5-1m7 6-3 4m9-4 3 4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
const icons = [Bat, Clapperboard, Aperture, Ball, Network, Rocket];

function Hero({ entry }: { entry: Playable }) {
  const c = entry.card;
  const index = presets.findIndex((t) => t === c.topic);
  const [Icon, game] =
    c.type === "trivia"
      ? ([Layers3, "Swipe Trivia"] as const)
      : c.type === "connect"
        ? ([Grid2X2, "Connect 4×4"] as const)
        : ([Trophy, "Rare Air"] as const);
  const level =
    c.type === "trivia"
      ? ["warmup", "enthusiast", "deep_cut"].indexOf(c.difficulty)
      : 1;
  return (
    <div
      className={"hero " + (index < 0 ? "custom" : "")}
      style={{ backgroundPosition: "center " + Math.max(0, index) * 20 + "%" }}
    >
      <div className="hero-content">
        <span className="mode">
          <Icon size={15} strokeWidth={2.4} />
          {game}
        </span>
        <p
          className={
            c.topic.length > 21
              ? "long-title"
              : c.topic.length > 13
                ? "mid-title"
                : ""
          }
        >
          {c.topic}
        </p>
        <div className="metadata flex items-center">
          {c.type === "trivia" ? (
            <>
              <span className={"difficulty d" + level}>
                <i />
                <i />
                <i />
              </span>
              {["Warmup", "Enthusiast", "Deep cut"][level]}
            </>
          ) : c.type === "connect" ? (
            "4 groups"
          ) : (
            "Rarity challenge"
          )}
          <span className="separator">·</span>
          <Zap size={15} color="#ffdc6b" fill="#ffdc6b" />
          {c.type === "trivia"
            ? "+10"
            : c.type === "connect"
              ? "+40"
              : "10–100"}{" "}
          XP
        </div>
      </div>
    </div>
  );
}

function Inspector({ entry }: { entry: Playable }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { card, telemetry: t, checks, repairs } = entry;
  return (
    <>
      <button className="inspect" onClick={() => ref.current?.showModal()}>
        <CodeXml size={17} />
        Pipeline Inspector
        <ChevronRight size={14} />
      </button>
      <dialog
        className="panel"
        ref={ref}
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <div className="panel-inner">
          <div className="flex items-center justify-between">
            <h2>Pipeline Inspector</h2>
            <button
              aria-label="Close inspector"
              onClick={() => ref.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <p className="kicker">
            {t.pipelineVersion.replace("_", " · ")} /{" "}
            {card.type.replace("_", " ")}
          </p>
          <div className="inspector-stats grid grid-cols-3">
            <span>
              Latency<b>{t.latencyMs.toLocaleString("en-US")} ms</b>
            </span>
            <span>
              Est. cost<b>${t.estimatedCostUsd.toFixed(6)}</b>
            </span>
            <span>
              Repairs<b>{t.repairsTriggered}</b>
            </span>
          </div>
          <p className="copy">
            {t.promptTokens} input · {t.completionTokens} output tokens ·{" "}
            {t.rejectedCandidates} rejected
          </p>
          <h3>Checks passed</h3>
          <ul>
            {checks.map((check) => (
              <li key={check}>
                <Check size={15} />
                {check}
              </li>
            ))}
          </ul>
          {!!repairs.length && (
            <>
              <h3>Repair history</h3>
              {repairs.map((r, i) => (
                <p className="copy" key={i}>
                  {r}
                </p>
              ))}
            </>
          )}
          <h3>Grounding sources</h3>
          {card.type === "trivia" && (
            <blockquote>{card.evidenceSpan}</blockquote>
          )}
          {t.groundingSources.map((url) => (
            <a
              key={url}
              className="source"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              {decodeURIComponent(url.split("/wiki/")[1]).replaceAll("_", " ")}
              <ArrowUpRight size={14} />
            </a>
          ))}
        </div>
      </dialog>
    </>
  );
}

async function fetchCards(
  topic: string,
  round: number,
  signal: AbortSignal,
  append: (cards: Playable[]) => void,
) {
  const res = await fetch("/api/feed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, round }),
    signal,
  });
  if (!res.ok)
    throw new Error((await res.json()).error || "Could not load the deck.");
  if (res.headers.get("content-type")?.includes("application/json")) {
    append((await res.json()).cards);
    return;
  }
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (pending + value).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.entry) append([event.entry]);
      else if (event.error) throw new Error(event.error);
    }
  }
}
export function Feed({
  initial,
  live,
}: {
  initial: Playable[];
  live: boolean;
}) {
  const [cards, setCards] = useState(initial),
    [topic, setTopic] = useState<string>(presets[0]);
  const [index, setIndex] = useState(0),
    [direction, setDirection] = useState(1),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [score, setScore] = useState({ xp: 0, streak: 0 });
  const [custom, setCustom] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    request = useRef<AbortController | null>(null),
    round = useRef(0);
  const recorded = useRef(new Set<string>()),
    touch = useRef<{ x: number; y: number } | null>(null);
  const load = useCallback(async (name: string, page = 0) => {
    request.current?.abort();
    const controller = (request.current = new AbortController());
    const { signal } = controller;
    setBusy(true);
    setError("");
    round.current = page;
    if (!page) {
      setTopic(name);
      setIndex(0);
      setCards([]);
      setDirection(1);
    }
    try {
      await fetchCards(name, page, signal, (items) => {
        if (!signal.aborted) setCards((old) => [...old, ...items]);
      });
    } catch (e) {
      if (!signal.aborted)
        setError(e instanceof Error ? e.message : "Could not load your deck.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => () => request.current?.abort(), []);
  const move = useCallback(
    (by: number) => {
      const i = index + by;
      if (i < 0 || i > cards.length || !cards.length) return;
      if (i === cards.length && !busy) {
        if (!live) {
          void load(
            presets[
              (presets.findIndex((t) => t === topic) + 1) % presets.length
            ],
          );
          return;
        }
        void load(topic, round.current + 1);
      } else if (
        live &&
        !busy &&
        by > 0 &&
        i === cards.length - 1 &&
        cards.length >= 6 &&
        !error
      ) {
        // Request the next deck only when the player reaches the last card.
        void load(topic, round.current + 1);
      }
      if (i >= 48) {
        setCards((existing) => existing.slice(24));
        setIndex(i - 24);
      } else setIndex(i);
      setDirection(by);
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [cards.length, index, busy, load, topic, live, error],
  );
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement)?.matches("input,textarea,select")
      )
        return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        move(e.key === "ArrowDown" ? 1 : -1);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [move]);
  function finish(id: string, points: number) {
    if (recorded.current.has(id)) return;
    recorded.current.add(id);
    setScore((old) => ({
      xp: old.xp + points,
      streak: points ? old.streak + 1 : 0,
    }));
  }
  const current = cards[index];
  return (
    <>
      <Header score={score} />
      <main className="feed">
        <nav className="topics" aria-label="Interests">
          {presets.map((t, i) => {
            const Icon = icons[i];
            return (
              <button
                aria-pressed={topic === t}
                key={t}
                onClick={() => {
                  if (topic !== t || error) void load(t);
                }}
              >
                <Icon size={16} />
                {t}
              </button>
            );
          })}
          <button
            aria-label="Custom"
            className="new-topic"
            aria-pressed={!presets.some((t) => t === topic)}
            onClick={() => dialog.current?.showModal()}
          >
            <Plus size={17} />
            <span>Custom</span>
          </button>
        </nav>
        <dialog
          className="panel"
          ref={dialog}
          onClick={(e) => {
            if (e.target === dialog.current) dialog.current.close();
          }}
        >
          <form
            className="panel-inner"
            onSubmit={(e) => {
              e.preventDefault();
              if (custom.trim().length < 2) return;
              dialog.current?.close();
              void load(custom.trim());
            }}
          >
            <div className="flex items-center justify-between">
              <h2>Play your interest</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </div>
            <p className="copy">
              Pick a subject or combine a few to create a fresh deck.
            </p>
            <div className="custom-input">
              <Search size={18} />
              <input
                placeholder="Chess, space exploration…"
                aria-label="Interest"
                autoFocus
                required
                minLength={2}
                maxLength={96}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </div>
            <button
              className="primary w-full"
              disabled={custom.trim().length < 2}
            >
              <Sparkles size={16} />
              Generate deck
            </button>
          </form>
        </dialog>
        <div className="stage">
          <div className="frame">
            <div
              className="track"
              onTouchStart={(e) => {
                if (
                  document.querySelector("dialog[open]") ||
                  (e.target as HTMLElement).closest(".ladder")
                )
                  return;
                const t = e.touches[0];
                touch.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const start = touch.current;
                touch.current = null;
                if (!start) return;
                const t = e.changedTouches[0],
                  dy = start.y - t.clientY;
                if (
                  Math.abs(dy) < 58 ||
                  Math.abs(dy) < 1.4 * Math.abs(start.x - t.clientX)
                )
                  return;
                if (window.scrollY > 5 && dy < 0) return;
                if (
                  dy > 0 &&
                  document.documentElement.scrollHeight -
                    window.innerHeight -
                    window.scrollY >
                    12
                )
                  return;
                move(dy > 0 ? 1 : -1);
              }}
            >
              {cards.map((entry, i) => {
                if (Math.abs(i - index) > 12) return null;
                const card = entry.card,
                  complete = (p: number) => finish(card.id, p);
                return (
                  <article
                    key={card.id}
                    hidden={index !== i}
                    className={
                      "playcard " + (direction > 0 ? "forward" : "backward")
                    }
                    aria-label={card.topic + " card " + (i + 1)}
                  >
                    <Hero entry={entry} />
                    {card.type === "trivia" ? (
                      <Trivia card={card} finish={complete} />
                    ) : card.type === "connect" ? (
                      <Connect card={card} finish={complete} />
                    ) : (
                      <RareAir card={card} finish={complete} />
                    )}
                    <footer className="card-foot flex justify-between items-center">
                      <Inspector entry={entry} />
                      <button className="primary" onClick={() => move(1)}>
                        Next card
                        {busy && i === cards.length - 1 ? (
                          <LoaderCircle size={17} className="animate-spin" />
                        ) : (
                          <ArrowDown size={17} strokeWidth={2.5} />
                        )}
                      </button>
                    </footer>
                  </article>
                );
              })}
              {!current && (
                <div className="playcard pending" role="status">
                  {busy ? (
                    <>
                      <LoaderCircle size={32} className="animate-spin" />
                      <h2>Building your deck…</h2>
                      <p>Finding sources and checking answers for {topic}</p>
                    </>
                  ) : (
                    <>
                      <h2>Deck unavailable</h2>
                      <p>{error}</p>
                      <button
                        className="primary"
                        onClick={() => void load(topic, round.current)}
                      >
                        Retry
                      </button>
                    </>
                  )}
                  {!!index && (
                    <button onClick={() => move(-1)}>Previous card</button>
                  )}
                </div>
              )}
            </div>
            <aside className="rail" aria-label="Feed controls">
              <button
                className="circle"
                disabled={!index}
                aria-label="Previous card"
                onClick={() => move(-1)}
              >
                <ArrowUp size={19} />
              </button>
              <div className="steps" aria-label={"Card " + (index + 1)}>
                {Array.from({ length: 6 }, (_, i) => (
                  <i key={i} className={i === index % 6 ? "active" : ""} />
                ))}
              </div>
              <button
                className="circle"
                disabled={!current}
                aria-label="Swipe to next card"
                onClick={() => move(1)}
              >
                <ArrowDown size={19} />
              </button>
            </aside>
          </div>
          {current && error ? (
            <p role="alert" className="notice">
              {error}
            </p>
          ) : (
            <span className="tip">
              <kbd>
                <ArrowUp size={12} />
              </kbd>
              <kbd>
                <ArrowDown size={12} />
              </kbd>{" "}
              Use arrow keys to navigate
            </span>
          )}
        </div>
      </main>
    </>
  );
}
