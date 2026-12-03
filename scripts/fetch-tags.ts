/**
 * Reads every source's real tag vocabulary from its own `getSearchFilters()`.
 *
 * A source knows its tags; the page only knew the ones the build happened to
 * record. This calls the installed source's own filters (the same call the app
 * makes when you open its search screen) and writes the result into
 * `web/sources.meta.json`, so the page's tag directory is the app's tag
 * directory — genres, themes and formats included.
 *
 *   npx tsx scripts/fetch-tags.ts [slug…]
 */
import { emulateSourceEntry } from "@suwatte/toolchain/emulator";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The filters the toolchain builds: `{ id, title, kind: { select: { props } } }`. */
type Filter = {
  id?: string;
  title?: string;
  kind?: { select?: { props?: { options?: Option[] } } } & Record<string, any>;
};
type Option = { id?: string; title?: string };

/** Options can hang off a select, a picker or a multi-select filter. */
function optionsOf(filter: Filter): Option[] {
  const kind: any = filter.kind ?? {};
  for (const value of Object.values(kind)) {
    const options = (value as any)?.props?.options;
    if (Array.isArray(options)) return options;
  }
  return [];
}

const keep = (filter: Filter) =>
  /genre|tag|theme|format|demographic|content/i.test(`${filter.id ?? ""} ${filter.title ?? ""}`);

async function main() {
  const only = process.argv.slice(2);
  const metaPath = path.join(root, "web", "sources.meta.json");
  const meta = JSON.parse(await readFile(metaPath, "utf8"));
  const slugs = (await readdir(path.join(root, "src", "sources"))).filter(
    (slug) => only.length === 0 || only.includes(slug)
  );

  let updated = 0;
  let total = 0;
  for (const slug of slugs) {
    const keepAlive = setInterval(() => undefined, 1000);
    try {
      const mod = await import(`../src/sources/${slug}/index`);
      const source: any = emulateSourceEntry(mod);
      if (typeof source.getSearchFilters !== "function") continue;
      const filters: Filter[] = await Promise.race([
        Promise.resolve(source.getSearchFilters()),
        new Promise<Filter[]>((resolve) => setTimeout(() => resolve([]), 20_000)),
      ]);
      // Short option lists are curated genres; a 5,000-entry tag vocabulary is
      // a tag *directory*, and the page's directory is its own control. Filter
      // by size so the useful vocabulary wins. The ceiling is 260 because one
      // source's complete vocabulary is 229 names and it has no other filter
      // to describe it with (HentaiNexus).
      const candidates = filters
        .filter(keep)
        .map((filter) => optionsOf(filter))
        .filter((options) => options.length > 0 && options.length <= 260)
        .sort((a, b) => a.length - b.length);

      const tags: string[] = [];
      for (const options of candidates) {
        for (const option of options) {
          const label = option.title ?? option.id;
          if (label && !tags.includes(label)) tags.push(label);
          if (tags.length >= 260) break;
        }
        if (tags.length >= 260) break;
      }
      if (!tags.length) continue;
      const extra = (meta[slug] ??= {});
      // Keep any hand-written genres that the source's filters do not list.
      const merged = tags.slice().sort((a, b) => a.localeCompare(b));
      for (const existing of extra.genres ?? []) {
        if (!merged.some((tag) => tag.toLowerCase() === String(existing).toLowerCase())) merged.push(existing);
      }
      extra.genres = merged;
      extra.tagsFromFilters = true;
      updated += 1;
      total += tags.length;
    } catch {
      // A source that cannot answer keeps the vocabulary it already had.
    } finally {
      clearInterval(keepAlive);
    }
  }

  await writeFile(metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  console.log(`Tags: ${total} read from ${updated} source(s)' own getSearchFilters().`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
