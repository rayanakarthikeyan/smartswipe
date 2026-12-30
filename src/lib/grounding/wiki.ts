import { z } from "zod";
import { normalize } from "../text";
import type { Candidate } from "../engine/validators";

const API = "https://en.wikipedia.org/w/api.php";
const headers = {
  "User-Agent":
    process.env.WIKI_USER_AGENT ||
    "SmartSwipe/1.0 (https://github.com/rayanakarthikeyan/smartswipe)",
};
const titlePath = (s: string) =>
  encodeURIComponent(s.replaceAll(" ", "_")).replaceAll("%2F", "/");
export const wikiUrl = (s: string) =>
  "https://en.wikipedia.org/wiki/" + titlePath(s);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let scheduled = 0;
async function get<T>(url: string, schema: z.ZodType<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const start = Math.max(Date.now(), scheduled);
    scheduled = start + 110;
    await delay(start - Date.now());
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
    if (response.ok) return schema.parse(await response.json());
    if (response.status === 429 || response.status >= 500) {
      const wait = Number(response.headers.get("retry-after") || 1) * 1000;
      if (wait > 20000) break;
      scheduled = Math.max(scheduled, Date.now() + wait * (attempt + 1));
      continue;
    }
    throw new Error("Wikipedia request failed (" + response.status + ")");
  }
  throw new Error("Wikimedia temporarily unavailable");
}
function query<T>(args: Record<string, string>, schema: z.ZodType<T>) {
  return get(
    API +
      "?" +
      new URLSearchParams({
        action: "query",
        format: "json",
        formatversion: "2",
        ...args,
      }),
    schema,
  );
}
const title = z.object({ title: z.string() });
const pages = z.object({
  query: z.object({
    pages: z.array(
      title.extend({
        length: z.number().optional(),
        extract: z.string().optional(),
        links: z.array(title).optional(),
      }),
    ),
  }),
});
export type Source = {
  title: string;
  url: string;
  facts: string[];
  entities: string[];
};
export function sentences(text: string) {
  return Array.from(
    new Intl.Segmenter("en", { granularity: "sentence" }).segment(text),
    (s) => s.segment.trim(),
  ).filter(
    (s) =>
      s.length >= 32 &&
      s.length <= 540 &&
      !s.startsWith("=") &&
      /[A-Z0-9]/.test(s),
  );
}

export async function ground(topic: string): Promise<Source[]> {
  const search = await query(
    { list: "search", srsearch: topic, srlimit: "4", srprop: "" },
    z.object({ query: z.object({ search: z.array(title) }) }),
  );
  const titles = search.query.search.map((t) => t.title);
  if (!titles.length)
    throw new Error("No Wikipedia pages found. Try a more specific interest.");
  const [summaries, details] = await Promise.all([
    Promise.all(
      titles.map((t) =>
        get(
          "https://en.wikipedia.org/api/rest_v1/page/summary/" + titlePath(t),
          z.object({ extract: z.string() }),
        ).catch(() => ({ extract: "" })),
      ),
    ),
    query(
      {
        titles: titles.join("|"),
        prop: "extracts|links",
        plnamespace: "0",
        pllimit: "max",
        exlimit: "4",
        explaintext: "1",
        exchars: "4400",
      },
      pages,
    ),
  ]);
  const sources = titles
    .map((t, i) => {
      const data = details.query.pages.find((p) => p.title === t);
      const facts = [
        ...new Set([
          ...sentences(summaries[i].extract),
          ...sentences(data?.extract ?? ""),
        ]),
      ].slice(0, 15);
      return {
        title: t,
        url: wikiUrl(t),
        facts,
        entities: (data?.links || []).map((l) => l.title),
      };
    })
    .filter((s) => s.facts.length);
  if (!sources.length) throw new Error("Wikipedia returned no usable evidence");
  return sources;
}

export function linkedEntities(sources: Source[]) {
  // Preserve exact article identities. Prefer links mentioned in the extracts.
  const text = sources
    .flatMap((s) => s.facts)
    .join(" ")
    .toLowerCase();
  const titles = Array.from(
    new Set(sources.flatMap((s) => [s.title, ...s.entities])),
  ).filter((t) => t.length <= 76);
  return titles.sort(
    (a, b) =>
      Number(text.includes(b.toLowerCase())) -
      Number(text.includes(a.toLowerCase())),
  );
}
export function trafficWindow(now = new Date()) {
  const day = 86400000;
  const format = (n: number) =>
    new Date(+now - n * day).toISOString().slice(0, 10).replaceAll("-", "");
  // Inclusive UTC endpoints. Leave two days for the data to settle.
  return { start: format(31), end: format(2) };
}
const traffic = z.object({
  items: z.array(z.object({ views: z.int().nonnegative() })).length(30),
});
const viewCache = new Map<string, Promise<number | null>>();
export function views(title: string) {
  const { start, end } = trafficWindow();
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/${encodeURIComponent(title.replaceAll(" ", "_"))}/daily/${start}/${end}`;
  if (!viewCache.has(url)) {
    if (viewCache.size >= 2048)
      viewCache.delete(viewCache.keys().next().value!);
    viewCache.set(
      url,
      get(url, traffic)
        .then((r) => r.items.reduce((sum, d) => sum + d.views, 0))
        .catch(() => null),
    );
  }
  return viewCache.get(url)!;
}

export async function measure(
  answers: { canonicalName: string; aliases: string[] }[],
): Promise<Candidate[]> {
  const data = await query(
    { titles: answers.map((a) => a.canonicalName).join("|"), prop: "info" },
    pages,
  );
  const lengths = new Map(
    data.query.pages.map((p) => [normalize(p.title), p.length]),
  );
  const measured: Candidate[] = [];
  for (let i = 0; i < answers.length; i += 4) {
    await Promise.all(
      answers.slice(i, i + 4).map(async (a) => {
        const length = lengths.get(normalize(a.canonicalName));
        if (!length) return;
        const pageviews30d = await views(a.canonicalName);
        measured.push({
          ...a,
          sourceUrl: wikiUrl(a.canonicalName),
          pageviews30d,
          length,
          linkCount: 0,
        });
      }),
    );
  }
  return measured;
}
