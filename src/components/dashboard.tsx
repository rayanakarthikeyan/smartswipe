"use client";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Scale,
  Check,
  AlertTriangle,
} from "lucide-react";
import type { Card } from "../lib/schemas";
import { summarize, type Report, type Summary } from "../lib/evaluation";

const rows: [keyof Summary, string, string, boolean?][] = [
  ["passRate", "Constraint pass rate", "%"],
  ["solvable", "Ambiguity-free Connect", "%"],
  ["grounding", "Evidence faithfulness", "%"],
  ["duplication", "Cross-card duplication", "%", true],
  ["funWin", "Blind preference · fun", "%"],
  ["distractorWin", "Blind preference · distractors", "%"],
  ["p50", "First card · p50", "ms", true],
  ["p95", "First card · p95", "ms", true],
  ["perThousand", "Cost per 1,000 cards", "$", true],
];
function display(n: number, unit: string) {
  if (unit === "$") return "$" + n.toFixed(3);
  if (unit === "ms") return n.toLocaleString("en-US") + " ms";
  return Math.round(n * 10) / 10 + "%";
}
function Specimen({ card }: { card: Card }) {
  if (card.type === "trivia")
    return (
      <>
        <h3>{card.question}</h3>
        <ol>
          {card.options.map((o, i) => (
            <li className={i === card.correctIndex ? "key" : ""} key={i}>
              <span>{String.fromCharCode(65 + i)}</span>
              {o}
              {i === card.correctIndex && <Check size={16} />}
            </li>
          ))}
        </ol>
        <p>{card.smartFact}</p>
        <blockquote>“{card.evidenceSpan}”</blockquote>
        <a
          className="source"
          href={card.sourceUrl}
          target="_blank"
          rel="noreferrer"
        >
          Cited page <ArrowUpRight size={14} />
        </a>
      </>
    );
  if (card.type === "connect")
    return (
      <>
        {card.groups.map((g) => (
          <div className="example-group" key={g.difficulty}>
            <h3>{g.categoryTitle}</h3>
            <p>{g.items.join(" · ")}</p>
          </div>
        ))}
      </>
    );
  return (
    <>
      <h3>{card.prompt}</h3>
      {card.validAnswers.map((a, i) => (
        <p key={i}>
          {a.canonicalName} · {a.rarityTier}
        </p>
      ))}
    </>
  );
}
function Examples({ diffs }: { diffs: Report["diffs"] }) {
  const [current, setCurrent] = useState(0);
  const f = diffs[current];
  if (!f) return null;
  return (
    <section className="sheet comparison">
      <div className="heading-row">
        <div>
          <p className="kicker">Failure explorer</p>
          <h2>{f.topic}</h2>
        </div>
        <div className="flex items-center gap-3">
          <button
            className="circle"
            aria-label="Previous example"
            onClick={() =>
              setCurrent((current + diffs.length - 1) % diffs.length)
            }
          >
            <ChevronLeft size={18} />
          </button>
          {current + 1} / {diffs.length}
          <button
            className="circle"
            aria-label="Next example"
            onClick={() => setCurrent((current + 1) % diffs.length)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="examples grid gap-4 md:grid-cols-2">
        <article>
          <h4>
            <i className="swatch v1" />
            v1 · Baseline
          </h4>
          <aside className="flag">
            <AlertTriangle size={16} />
            {f.issues.join(" · ")}
          </aside>
          <Specimen card={f.before} />
        </article>
        <article>
          <h4>
            <i className="swatch v2" />
            v2 · Verified
          </h4>
          <aside className="flag passed">
            <Check size={16} />
            {f.repairs.length
              ? f.repairs.length + " repair(s) before acceptance"
              : "Passed on first attempt"}
          </aside>
          <Specimen card={f.after} />
          {f.repairs.map((r, i) => (
            <p className="copy" key={i}>
              {r}
            </p>
          ))}
        </article>
      </div>
      <div className="judgment">
        <Scale size={17} />
        <span>
          <b>Blind judge</b> · {f.judge}
        </span>
      </div>
    </section>
  );
}
export function Dashboard({ report }: { report: Report }) {
  const [filter, setFilter] = useState("");
  const [model, setModel] = useState("");
  const byModel = report.byModel ?? {};
  const cohorts = Object.keys(byModel);
  const subset = report.rows.filter(
    (r) => !model || model === (r.model ?? report.model),
  );
  const selected = subset.filter((r) => !filter || filter === r.category);
  const scores =
    filter && model
      ? {
          v1_baseline: summarize(selected, "v1_baseline"),
          v2_verified: summarize(selected, "v2_verified"),
        }
      : (report.categories[filter] ?? byModel[model] ?? report.summary);
  const count = selected.length;
  const diffs = report.diffs.filter((f) =>
    selected.some((r) => r.topic === f.topic),
  );
  const incomplete = report.rows.length < report.requested;
  return (
    <>
      <p className="subtitle">
        Comparing single-shot generation with grounded, verified decks.
      </p>
      <div className="runline">
        <span className={"runstatus " + (incomplete ? "partial" : "")}>
          {incomplete ? "Partial run · " : ""}
          {report.rows.length}/{report.requested} topics
        </span>
        <span>{report.rows.length * 12} cards</span>
        <span>
          {cohorts.length > 1 ? cohorts.length + " model groups" : report.model}
        </span>
        <span>{new Date(report.createdAt).toISOString().slice(0, 10)} UTC</span>
      </div>
      <section className="sheet">
        <div className="heading-row">
          <div>
            <h2>Head to head</h2>
            <p className="copy">
              {count} paired topics · {count * 6} cards per pipeline
            </p>
          </div>
          <div className="flex max-w-full gap-2 flex-wrap">
            {cohorts.length > 1 && (
              <select
                aria-label="Model"
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setFilter("");
                }}
              >
                <option value="">All models</option>
                {cohorts.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Category"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All categories</option>
              {Array.from(new Set(subset.map((r) => r.category))).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        <table className="metrics">
          <thead>
            <tr>
              <th>Metric</th>
              <th>
                <i className="swatch v1" />
                v1 · Baseline
              </th>
              <th>
                <i className="swatch v2" />
                v2 · Verified
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([key, label, unit, lower]) => {
              const a = scores.v1_baseline[key],
                b = scores.v2_verified[key],
                scale = unit === "%" ? 100 : Math.max(1, a, b);
              return (
                <tr key={key}>
                  <th scope="row">
                    {label}
                    {lower ? (
                      <ArrowDown size={13} aria-label="Lower is better" />
                    ) : (
                      <ArrowUp size={13} aria-label="Higher is better" />
                    )}
                  </th>
                  {[a, b].map((value, i) => (
                    <td key={i}>
                      <div>
                        {display(value, unit)}
                        <span className="track-value">
                          <i
                            className={i ? "v2" : "v1"}
                            style={{ width: (100 * value) / scale + "%" }}
                          />
                        </span>
                      </div>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        <details className="notes">
          <summary>How the metrics work</summary>
          {cohorts.length > 1 && (
            <p>
              Each pair uses the same model to generate both decks and judge
              them. The groups cover different topics. Comparing their scores
              directly would confound topic choice with model performance.
            </p>
          )}
          {incomplete && (
            <p>Awaiting a complete pair for {report.incomplete.join(", ")}.</p>
          )}
          <p>
            Constraint checks count accepted cards with valid options, grids or
            answer ladders. Solvability also requires the blind judge to find no
            ambiguous grouping. Evidence requires an exact quote in a retrieved
            page and a faithful answer according to the judge. Failure to find a
            quote does not by itself establish a false claim.
          </p>
          <p>
            Each pair is randomly ordered. The judge chooses fun on all cards
            and distractor quality on trivia only. Ties count for neither side.
            Costs use estimated generation and verification token prices,
            excluding the evaluation judge. Timing includes grounding, retries
            and provider waits.
          </p>
          <p>
            Only completed paired decks enter these aggregates. The failure
            explorer compares the same game slot from separate runs. A v2 repair
            applies to a v2 draft.
          </p>
        </details>
      </section>
      <Examples key={model + filter} diffs={diffs} />
    </>
  );
}
