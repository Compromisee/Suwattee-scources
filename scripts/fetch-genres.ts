/**
 * Reads the genre vocabulary each source actually publishes and writes it into
 * web/sources.meta.json, so every card carries its own tags instead of a
 * generic note.
 *
 * Two passes per source:
 *   1. the delegate itself — `getSearchFilters()` through the official emulator,
 *      which is the same vocabulary the app will show in its filter sheet;
 *   2. the site's own genre index (`/manga-genre/…`, `/genre/…`, `/genres/…`)
 *      when the delegate offers nothing usable.
 *
 *   npx tsx scripts/fetch-genres.ts            # every source
 *   npx tsx scripts/fetch-genres.ts akazascans # one slug
 */
import { emulateSourceEntry } from "@suwatte/toolchain/emulator";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metaPath = path.join(root, "web", "sources.meta.json");

const clean = (values: unknown[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values ?? []) {
    const label =
      typeof value === "string"
        ? value
        : ((value as any)?.title ?? (value as any)?.name ?? (value as any)?.id ?? "");
    const trimmed = String(label).trim();
    if (!trimmed || trimmed.length > 28) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
};

const GENRE_HREF = /\/(?:manga-genre|genres?|genere|kategori|tag)\/([a-z0-9][a-z0-9-]*)\/?["'?]/gi;

async function fromSite(baseUrl: string): Promise<string[]> {
  for (const suffix of ["/manga-genre/", "/genres/", "/genre/", "/genere/"]) {
    try {
      const response = await fetch(`${baseUrl}${suffix}`, {
        headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" },
        redirect: "follow",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) continue;
      const html = await response.text();
      const found = new Set<string>();
      for (const match of html.matchAll(GENRE_HREF)) {
        const slug = match[1].toLowerCase();
        if (slug.length < 3 || /^\d+$/.test(slug)) continue;
        found.add(
          slug
            .split("-")
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(" ")
        );
      }
      if (found.size >= 5) return [...found].sort();
    } catch {
      /* try the next shape */
    }
  }
  return [];
}

async function main() {
  const meta = JSON.parse(await readFile(metaPath, "utf8"));
  const only = process.argv.slice(2);
  const slugs = (await readdir(path.join(root, "src", "sources"))).filter(
    (slug) => only.length === 0 || only.includes(slug)
  );

  const counts = { kept: 0, delegate: 0, site: 0, none: 0 };
  const queue = slugs.filter((slug) => meta[slug] && (meta[slug].genres ?? []).length < 5);
  counts.kept = slugs.length - queue.length;

  // Four at a time: the sites are rate limited, the emulator is not.
  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const slug = queue[cursor++];
      const entry = meta[slug];
      let genres: string[] = [];
      let from = "none";

      try {
        const mod = await import(`../src/sources/${slug}/index`);
        const source: any = emulateSourceEntry(mod);
        if (typeof source.getSearchFilters === "function") {
          const filters = await source.getSearchFilters();
          const genreFilter = (filters ?? []).find((filter: any) =>
            /genre|tag|kategori|kategory|category|demograf/i.test(String(filter?.id ?? ""))
          );
          // SortFilter/SearchFilter nest the config under `kind`.
          const kind = genreFilter?.kind ?? {};
          const options =
            kind?.select?.props?.options ??
            kind?.multiSelect?.props?.options ??
            genreFilter?.filter?.options ??
            genreFilter?.options ??
            [];
          genres = clean(options);
          if (genres.length >= 5) from = "delegate";
        }
      } catch {
        genres = [];
      }

      if (genres.length < 5) {
        const base = entry.website;
        if (base && /^https?:/.test(base)) {
          const siteGenres = await fromSite(base);
          if (siteGenres.length > genres.length) {
            genres = siteGenres;
            from = "site";
          }
        }
      }

      if (genres.length >= 5) {
        entry.genres = genres;
        delete entry.genresNote;
        counts[from as "delegate" | "site"] += 1;
      } else {
        counts.none += 1;
      }
      process.stdout.write(`${slug}: ${genres.length} (${from})\n`);
    }
  };

  await Promise.all([worker(), worker(), worker(), worker()]);
  await writeFile(metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  console.log(counts);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
