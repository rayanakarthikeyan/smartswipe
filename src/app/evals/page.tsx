import { readFile } from "node:fs/promises";
import { Header } from "../../components/header";
import { Dashboard } from "../../components/dashboard";
import type { Report } from "../../lib/evaluation";
import "./evals.css";

export const metadata = { title: "Engine evaluations" };
export const dynamic = "force-dynamic";
export default async function Evals() {
  let report: Report | undefined;
  try {
    report = JSON.parse(
      await readFile(process.cwd() + "/evals/results.json", "utf8"),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return (
    <>
      <Header />
      <main className="eval-page">
        <p className="kicker">SmartSwipe / Evals</p>
        <h1>Engine benchmarks</h1>
        {report ? (
          <Dashboard report={report} />
        ) : (
          <section className="sheet">
            <h2>No completed comparisons yet</h2>
            <p>
              Run <code>npm run evals -- --limit 10</code> with provider
              credentials to populate this page.
            </p>
          </section>
        )}
      </main>
    </>
  );
}
