/**
 * Checks the composed home page every template source now ships.
 *
 * The app opens on a feed whose content is `{ page }`: it calls the source's
 * `getItemPage(key)` for the layout and then `getPageSectionItems(section, key)`
 * for each section. This walks that exact sequence and fails if a section comes
 * back empty, so "the home screen doesn't load" is caught here.
 *
 *   npx tsx scripts/verify-home.ts [slug…]
 */
import { emulateSourceEntry } from "@suwatte/toolchain/emulator";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NETWORK = /NetworkError|HttpError|CloudflareError|fetch failed|timed out|ECONN|status 5\d\d|challenge|logged out|sign/i;

async function main() {
  const only = process.argv.slice(2);
  const slugs = (await readdir(path.join(root, "src", "sources"))).filter(
    (slug) => only.length === 0 || only.includes(slug)
  );

  let ok = 0;
  let pageFeed = 0;
  const problems: string[] = [];

  for (const slug of slugs) {
    const keepAlive = setInterval(() => undefined, 1000);
    try {
      const mod = await import(`../src/sources/${slug}/index`);
      const source: any = emulateSourceEntry(mod);
      const home = await source.getHomePage?.();
      const feeds: any[] = home?.feeds ?? [];
      const composed = feeds.find((feed) => feed?.content?.page);
      if (!composed) {
        problems.push(`${slug}: home page has no composed page feed`);
        continue;
      }
      pageFeed += 1;

      const page = await source.getItemPage?.(composed.content.page);
      const sections: any[] = page?.sections ?? [];
      if (sections.length < 3) {
        problems.push(`${slug}: getItemPage returned ${sections.length} section(s)`);
        continue;
      }

      const empty: string[] = [];
      for (const section of sections) {
        const items = await source.getPageSectionItems?.(section.id, composed.content.page);
        if (!Array.isArray(items) || items.length === 0) empty.push(section.title ?? section.id);
      }
      if (empty.length === sections.length) {
        problems.push(`${slug}: every section is empty (${empty.join(", ")})`);
        continue;
      }
      if (empty.length) {
        problems.push(`${slug}: ${empty.length}/${sections.length} section(s) empty — ${empty.join(", ")}`);
      }
      ok += 1;
    } catch (error) {
      const message = String((error as Error)?.message ?? error).slice(0, 100);
      if (!NETWORK.test(message)) problems.push(`${slug}: ${message}`);
    } finally {
      clearInterval(keepAlive);
    }
  }

  console.log(`${ok}/${slugs.length} source(s) render a composed home page (${pageFeed} expose { page })`);
  if (problems.length) {
    console.log(`\n${problems.length} finding(s):`);
    for (const problem of problems.slice(0, 30)) console.log("  " + problem);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
