/**
 * Live smoke test for one source, driven through the official emulator so the
 * same globals the app provides (HttpClient, ObjectStore, ...) are installed.
 *
 *   npx tsx scripts/smoke.ts madaradex
 */
import { emulateSourceEntry } from "@suwatte/toolchain/emulator";

const slug = process.argv[2] ?? "madaradex";

async function main() {
  // The emulator's rate limiter uses unref'd timers, so keep the loop alive.
  const keepAlive = setInterval(() => undefined, 1000);
  const modulePath = `../src/sources/${slug}/index`;
  const mod = await import(modulePath);
  const source: any = emulateSourceEntry(mod);

  console.log(`\n=== ${slug} ===`);

  const home = await source.getHomePage?.();
  console.log("feeds:", home?.feeds?.map((feed: any) => feed.id).join(", "));

  const feedKey = home?.feeds?.[0]?.id ?? "popular";
  const list = await source.getItemList({ key: feedKey }, 1);
  console.log(`getItemList(${feedKey}): ${list.items.length} items, lastPage=${list.isLastPage}`);
  console.log("  sample:", list.items.slice(0, 3).map((item: any) => item.title).join(" | "));

  const filters = await source.getSearchFilters?.();
  if (filters) console.log("filters:", filters.map((f: any) => `${f.id}:${Object.keys(f.kind)[0]}`).join(", "));

  const search = await source.getSearchResults({ query: process.argv[3] ?? "solo" }, 1);
  console.log(`search: ${search.items.length} items`, search.items.slice(0, 3).map((i: any) => i.title));

  const target = list.items[0] ?? search.items[0];
  if (!target) throw new Error("no items returned");

  const content = await source.getContent(target.id);
  console.log("getContent:", content.title);
  console.log("  status:", content.status, "| type:", content.contentType, "| rating:", content.rating);
  console.log("  genres:", (content.genres ?? []).map((g: any) => g.title).join(", ") || "none");
  console.log("  cover:", String(content.coverImage ?? "").slice(0, 90));

  const chapters = await source.getChapters(target.id);
  console.log(`getChapters: ${chapters.length}`);
  if (chapters.length > 0) {
    console.log("  oldest:", chapters[0].title ?? chapters[0].number, "| newest:", chapters.at(-1)?.title ?? chapters.at(-1)?.number);
    const pages = await source.getChapterPages(target.id, chapters[0].id);
    console.log(`getChapterPages: ${pages.length}`);
    console.log("  first page:", String(pages[0]?.url ?? "").slice(0, 100));
  }

  clearInterval(keepAlive);
}

main()
  .catch((error) => {
    console.error("FAILED:", error?.constructor?.name, "-", error?.message);
    process.exitCode = 1;
  })
  .finally(() => {
    setTimeout(() => process.exit(process.exitCode ?? 0), 200).unref();
  });
