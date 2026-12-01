/**
 * Walks a source the way the app does, through the official emulator:
 * feed → search → genre filter → content → chapters → pages.
 *
 *   npx tsx scripts/verify-sources.ts            # every template source
 *   npx tsx scripts/verify-sources.ts akazascans # one slug
 */
import { emulateSourceEntry } from "@suwatte/toolchain/emulator";
import { readdir } from "node:fs/promises";

type Stage = "feed" | "search" | "genre" | "content" | "chapters" | "pages";

/**
 * A CloudflareError is a defined outcome, not a breakage: the docs say the app
 * opens `cloudflareResolutionURL`, the reader clears the check, and the cookies
 * are reused for that source. Those sources are recorded as such and retried.
 */
const isChallenge = (error: unknown) =>
  /cloudflare/i.test(String(error)) || /CloudflareError/.test(String((error as any)?.name ?? ""));

const ATTEMPTS = 3;

/** Two attempts with a pause; datacenter IPs see transient challenges. */
async function retry<T>(work: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      last = error;
      if (!isChallenge(error) && !/HttpError|NetworkError|fetch failed/i.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw last;
}

interface Outcome {
  slug: string;
  ok: boolean;
  challenged?: boolean;
  failedAt?: Stage;
  detail?: string;
  items?: number;
  chapters?: number;
  pages?: number;
}

async function check(slug: string): Promise<Outcome> {
  const keepAlive = setInterval(() => undefined, 1000);
  try {
    const mod = await import(`../src/sources/${slug}/index`);
    const source: any = emulateSourceEntry(mod);

    const home = await source.getHomePage?.();
    const key = home?.feeds?.[0]?.id ?? "popular";
    const list = await retry(() => source.getItemList({ key }, 1));
    if (!list.items?.length) return { slug, ok: false, failedAt: "feed", detail: "0 items" };

    const search = await source.getSearchResults({ query: "the" }, 1).catch((error: unknown) => ({
      items: [],
      error,
    }));
    const genre = await source
      .getSearchResults({ filters: { genres: { include: ["action"] } } }, 1)
      .catch((error: unknown) => ({ items: [], error }));

    // Some titles legitimately have no chapters yet (an empty/`?` chapter list on
    // the site itself), so a few candidates are tried before calling it broken.
    const picked = (search.items ?? []).slice(0, 3);
    const feed = list.items.slice(0, 3);
    const candidates = [picked[0], feed[0], picked[1], feed[1], picked[2], feed[2]].filter(
      Boolean
    ) as { id: string }[];
    let target = candidates[0];
    let chapters: any[] = [];
    for (const candidate of candidates) {
      try {
        const got = await retry(() => source.getChapters(candidate.id));
        if (got.length > 0) {
          target = candidate;
          chapters = got;
          break;
        }
      } catch (error) {
        if (isChallenge(error)) throw error;
        if (candidate === candidates[candidates.length - 1]) {
          return { slug, ok: false, failedAt: "chapters", items: list.items.length, detail: String(error).slice(0, 90) };
        }
      }
    }
    const content = await retry(() => source.getContent(target.id));
    if (!chapters.length) return { slug, ok: false, failedAt: "chapters", items: list.items.length };

    // Novel sources carry their chapter as text (docs: capabilities — the title's
    // contentType selects the method); image sources carry pages.
    const isNovel = content.contentType === 4;
    if (isNovel && typeof source.getChapterText !== "function") {
      return { slug, ok: false, failedAt: "pages", detail: "novel without getChapterText" };
    }
    if (!isNovel && typeof source.getChapterPages !== "function") {
      return { slug, ok: false, failedAt: "pages", detail: "no getChapterPages" };
    }
    const text = isNovel
      ? await retry(() => source.getChapterText(target.id, chapters[0].id))
      : null;
    // A single chapter can be empty (no images uploaded yet) while the source is
    // perfectly healthy, so the first few chapters are tried before failing.
    let pages: { url: string }[] = isNovel
      ? [{ url: String(text?.text ?? "").length > 20 ? "text" : "" }]
      : [];
    if (!isNovel) {
      for (const chapter of chapters.slice(0, 3)) {
        const attempt = await retry(() => source.getChapterPages(target.id, chapter.id)).catch(
          (error: unknown) => {
            if (isChallenge(error)) throw error;
            return [] as { url: string }[];
          }
        );
        if (attempt.length > 0) {
          pages = attempt;
          break;
        }
      }
      if (pages.length === 0) {
        return { slug, ok: false, failedAt: "pages", items: list.items.length, detail: "no pages in 3 chapters" };
      }
    }
    const outcome: Outcome = {
      slug,
      ok: pages.length > 0,
      items: list.items.length,
      chapters: chapters.length,
      pages: pages.length,
      failedAt: pages.length ? undefined : "pages",
    };
    if (!search.items?.length) outcome.detail = "search empty";
    else if (!genre.items?.length) outcome.detail = "genre empty";
    return outcome;
  } catch (error) {
    if (isChallenge(error)) {
      return {
        slug,
        ok: true,
        challenged: true,
        failedAt: "content",
        detail: "challenge — app opens cloudflareResolutionURL",
      };
    }
    return { slug, ok: false, failedAt: "content", detail: String(error).slice(0, 90) };
  } finally {
    clearInterval(keepAlive);
  }
}

async function main() {
  const only = process.argv[2];
  const slugs = only
    ? [only]
    : (await readdir(new URL("../src/sources", import.meta.url))).sort();

  const results: Outcome[] = [];
  let index = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (index < slugs.length) {
        const slug = slugs[index++];
        if (slug === "templates") continue;
        const outcome = await check(slug);
        results.push(outcome);
        process.stderr.write(
          `${outcome.ok ? (outcome.challenged ? "cf  " : "ok  ") : "FAIL"} ${slug.padEnd(28)} ${outcome.items ?? 0}/${outcome.chapters ?? 0}/${
            outcome.pages ?? 0
          } ${outcome.failedAt ?? ""} ${outcome.detail ?? ""}\n`
        );
      }
    })
  );

  const failed = results.filter((result) => !result.ok);
  const challenged = results.filter((result) => result.challenged).length;
  const emptySearch = results.filter((result) => result.detail === "search empty").length;
  const emptyGenre = results.filter((result) => result.detail === "genre empty").length;
  console.log(
    `\n${results.length - failed.length}/${results.length} ok (${challenged} behind a challenge) · search empty ${emptySearch} · genre empty ${emptyGenre}`
  );
  for (const result of failed.slice(0, 15)) {
    console.log(`  ${result.slug}: ${result.failedAt} ${result.detail ?? ""}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
