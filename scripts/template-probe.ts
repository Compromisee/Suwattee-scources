/**
 * Template probe: finds which (if any) shared template can read a site.
 *
 * Each candidate is walked through catalogue → series → chapter → pages using
 * the shipping parsers for every template in turn, so a site is only recorded
 * once a real chapter has actually produced real page images.
 *
 *   npx tsx scripts/template-probe.ts candidates.json results.json [limit]
 */
import { readFile, writeFile } from "node:fs/promises";
import { ContentRating } from "@suwatte/toolchain";

import * as madara from "../src/templates/madara/parsers";
import * as mts from "../src/templates/mangathemesia/parsers";

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const RATING = ContentRating.MATURE;

async function get(url: string): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: controller.signal,
    });
    return { status: res.status, body: await res.text() };
  } finally {
    clearTimeout(timer);
  }
}

async function post(url: string, body: string): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Requested-With": "XMLHttpRequest",
        Referer: url.replace(/\/wp-admin\/.*$/, "/"),
      },
      body,
      signal: controller.signal,
    });
    return { status: res.status, body: await res.text() };
  } finally {
    clearTimeout(timer);
  }
}

interface Candidate {
  slug: string;
  name: string;
  baseUrl: string;
  theme?: string;
}

interface Result extends Candidate {
  template?: "madara" | "mangathemesia";
  stage: "pages" | "chapters" | "content" | "listing" | "dead";
  items?: number;
  title?: string;
  chapters?: number;
  pages?: number;
  genres?: { id: string; title: string }[];
  error?: string;
}

interface TemplateParsers {
  parseListing: (html: string, base: string, rating: ContentRating) => { id: string; title: string; webUrl?: string }[];
  parseContent: (html: string, id: string, base: string, rating: ContentRating) => { title: string };
  parseChapters: (html: string, base: string, lang: string) => { webUrl?: string; id: string }[];
  parsePages: (html: string, base: string) => string[];
  parseGenreOptions: (html: string, base: string) => { id: string; title: string }[];
}

const TEMPLATES: Record<"madara" | "mangathemesia", { parsers: TemplateParsers; listing: string[]; series: (base: string, id: string) => string }> = {
  madara: {
    parsers: madara as unknown as TemplateParsers,
    listing: ["/", "/title/?m_orderby=views", "/?s=a&post_type=wp-manga&m_orderby=views"],
    series: (base, id) => `${base}/${id.replace(/^\/+/, "")}/`,
  },
  mangathemesia: {
    parsers: mts as unknown as TemplateParsers,
    listing: ["/", "/manga/?order=update", "/manga/", "/comics/", "/series/"],
    series: (base, id) => `${base}/${id.replace(/^\/+|\/+$/g, "")}/`,
  },
};

/** Everything below is identical for both templates; only the parsers differ. */
async function runTemplate(
  candidate: Candidate,
  key: "madara" | "mangathemesia"
): Promise<Result | null> {
  const base = candidate.baseUrl.replace(/\/$/, "");
  const { parsers, listing: listingPaths, series } = TEMPLATES[key];

  let items: ReturnType<TemplateParsers["parseListing"]> = [];
  for (const path of listingPaths) {
    const page = await get(`${base}${path}`).catch(() => ({ status: 0, body: "" }));
    if (page.status === 200) {
      items = parsers.parseListing(page.body, base, RATING);
      if (items.length > 0) break;
    }
  }
  if (items.length === 0) return null;

  for (const item of items.slice(0, 4)) {
    const url = item.webUrl ?? series(base, item.id);
    const detail = await get(url).catch(() => ({ status: 0, body: "" }));
    if (detail.status !== 200) continue;

    const content = parsers.parseContent(detail.body, item.id, base, RATING);
    const genres = parsers.parseGenreOptions(detail.body, base);
    let chapters = parsers.parseChapters(detail.body, base, "en");

    if (chapters.length === 0 && key === "madara") {
      const postId = detail.body.match(/rating-post-id"\s+value="(\d+)"/)?.[1];
      if (postId) {
        const ajax = await post(`${base}/wp-admin/admin-ajax.php`, `action=manga_get_chapters&manga=${postId}`).catch(
          () => ({ status: 0, body: "" })
        );
        try {
          const payload = (JSON.parse(ajax.body) as { data?: string }).data ?? "";
          chapters = parsers.parseChapters(payload, base, "en");
        } catch {
          /* keep empty */
        }
      }
    }

    if (chapters.length === 0) {
      return {
        ...candidate,
        template: key,
        stage: "content",
        items: items.length,
        title: content.title,
        chapters: 0,
        genres,
      };
    }

    const chapterPage = await get(chapters[0].webUrl ?? chapters[0].id).catch(() => ({
      status: 0,
      body: "",
    }));
    const pages = chapterPage.status === 200 ? parsers.parsePages(chapterPage.body, base) : [];

    return {
      ...candidate,
      template: key,
      stage: pages.length > 0 ? "pages" : "chapters",
      items: items.length,
      title: content.title,
      chapters: chapters.length,
      pages: pages.length,
      genres,
    };
  }

  return { ...candidate, template: key, stage: "listing", items: items.length };
}

async function probeOne(candidate: Candidate): Promise<Result> {
  const best: Result[] = [];
  for (const key of ["madara", "mangathemesia"] as const) {
    const result = await runTemplate(candidate, key).catch(() => null);
    if (!result) continue;
    best.push(result);
    if (result.stage === "pages") break;
  }
  if (best.length === 0) return { ...candidate, stage: "dead" };
  best.sort((a, b) => (b.pages ?? 0) - (a.pages ?? 0));
  return best[0];
}

async function main() {
  const [, , inputPath, outputPath, limitArg] = process.argv;
  const candidates = JSON.parse(await readFile(inputPath, "utf8")) as Candidate[];
  const limit = limitArg ? Number(limitArg) : candidates.length;
  const queue = candidates.slice(0, limit);

  const results: Result[] = [];
  let index = 0;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      while (index < queue.length) {
        const candidate = queue[index++];
        const result = await probeOne(candidate);
        results.push(result);
        process.stderr.write(
          `${result.stage.padEnd(8)} ${(result.template ?? "-").padEnd(13)} ${candidate.slug.padEnd(26)} ${
            result.items ?? 0
          }/${result.chapters ?? 0}/${result.pages ?? 0}\n`
        );
      }
    })
  );

  results.sort((a, b) => a.slug.localeCompare(b.slug));
  await writeFile(outputPath, JSON.stringify(results, null, 1));
  const tally = results.reduce<Record<string, number>>((acc, result) => {
    const key = `${result.stage}:${result.template ?? "-"}`;
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  process.stderr.write(`${JSON.stringify(tally)}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
