/**
 * Exercises the Madara template against live sites.
 *
 * For each candidate it walks the same path a reader would — catalogue →
 * series page → chapter list → first chapter's pages — using the exact parsers
 * the sources ship, and reports how far it got. Anything that cannot list
 * titles is dropped; anything that lists but cannot open a chapter is kept and
 * labelled partial.
 *
 *   npx tsx scripts/madara-probe.ts /tmp/cands.json out.json [limit]
 */
import { readFile, writeFile } from "node:fs/promises";
import { ContentRating } from "@suwatte/toolchain";
import {
  hasNextPage,
  parseChapters,
  parseContent,
  parseGenreOptions,
  parseListing,
  parsePages,
} from "../src/templates/madara/parsers";

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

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
  stage: "listing" | "content" | "chapters" | "pages" | "dead";
  items?: number;
  title?: string;
  chapters?: number;
  pages?: number;
  genres?: { id: string; title: string }[];
  genresOnPage?: number;
  viaAjax?: boolean;
  error?: string;
}

async function probeOne(candidate: Candidate): Promise<Result> {
  const base = candidate.baseUrl.replace(/\/$/, "");
  try {
    // Madara sites put listings on the homepage, under /title/ or only in
    // search — try all three before giving up.
    let items: ReturnType<typeof parseListing> = [];
    let statuses: number[] = [];
    for (const path of ["/", "/title/?m_orderby=views", "/?s=a&post_type=wp-manga&m_orderby=views"]) {
      const page = await get(`${base}${path}`);
      statuses.push(page.status);
      if (page.status === 200) {
        items = parseListing(page.body, base, ContentRating.MATURE);
        if (items.length > 0) break;
      }
    }
    if (items.length === 0) {
      return {
        ...candidate,
        stage: "dead",
        error: `no listing (${statuses.join("/")})`,
        items: 0,
      };
    }

    // The first row is sometimes a promo or a "latest chapter" card, so try a
    // handful of titles before deciding a site has no readable chapters.
    let best: Result | null = null;
    let sawDetail = false;

    for (const item of items.slice(0, 5)) {
      const detail = await get(item.webUrl ?? `${base}/${item.id}/`);
      if (detail.status !== 200) continue;
      sawDetail = true;

      const content = parseContent(detail.body, item.id, base, ContentRating.MATURE);
      const genres = parseGenreOptions(detail.body, base);
      let chapters = parseChapters(detail.body, base, "en");
      let viaAjax = false;

      if (chapters.length === 0) {
        const postId = detail.body.match(/rating-post-id"\s+value="(\d+)"/)?.[1];
        if (postId) {
          try {
            const ajax = await post(`${base}/wp-admin/admin-ajax.php`, `action=manga_get_chapters&manga=${postId}`);
            const payload = (JSON.parse(ajax.body) as { data?: string }).data ?? "";
            chapters = parseChapters(payload, base, "en");
            viaAjax = chapters.length > 0;
          } catch {
            /* leave chapters empty */
          }
        }
      }

      if (chapters.length === 0) {
        best = {
          ...candidate,
          stage: "content",
          items: items.length,
          title: content.title,
          genres,
          genresOnPage: content.genres?.length ?? 0,
          chapters: 0,
        };
        continue;
      }

      const chapter = chapters[0];
      const chapterPage = await get(chapter.webUrl ?? `${base}/`);
      const pages = parsePages(chapterPage.body, base);
      const result: Result = {
        ...candidate,
        stage: pages.length > 0 ? "pages" : "chapters",
        items: items.length,
        title: content.title,
        chapters: chapters.length,
        pages: pages.length,
        viaAjax,
        genres,
        genresOnPage: content.genres?.length ?? 0,
      };
      if (result.stage === "pages") return result;
      best = result;
    }

    if (!sawDetail) {
      return { ...candidate, stage: "listing", items: items.length, error: "detail unreachable" };
    }
    return best ?? { ...candidate, stage: "listing", items: items.length, error: "no detail" };
  } catch (error) {
    return { ...candidate, stage: "dead", error: String(error).slice(0, 120) };
  }
}

async function main() {
  const [, , inputPath, outputPath, limitArg] = process.argv;
  const candidates = JSON.parse(await readFile(inputPath, "utf8")) as Candidate[];
  const limit = limitArg ? Number(limitArg) : candidates.length;
  const queue = candidates.slice(0, limit);

  const results: Result[] = [];
  const concurrency = 8;
  let index = 0;

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (index < queue.length) {
        const candidate = queue[index++];
        const result = await probeOne(candidate);
        results.push(result);
        process.stderr.write(
          `${result.stage.padEnd(9)} ${candidate.slug.padEnd(28)} ${result.items ?? 0} items / ${
            result.chapters ?? 0
          } chapters / ${result.pages ?? 0} pages\n`
        );
      }
    })
  );

  results.sort((a, b) => a.slug.localeCompare(b.slug));
  await writeFile(outputPath, JSON.stringify(results, null, 1));
  const tally = results.reduce<Record<string, number>>((acc, result) => {
    acc[result.stage] = (acc[result.stage] ?? 0) + 1;
    return acc;
  }, {});
  process.stderr.write(`${JSON.stringify(tally)}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
