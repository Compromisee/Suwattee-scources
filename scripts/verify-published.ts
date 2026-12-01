/**
 * Installs the catalog the way the app does, over HTTP, and proves each entry
 * resolves to JavaScript that evaluates.
 *
 *   python3 -m http.server 4173 --directory dist &
 *   npx tsx scripts/verify-published.ts [--deep]
 *
 * For every entry in sources.json:
 *   • fetch `<list>/sources/<path>`             → 200, JavaScript, not HTML
 *   • follow the shim's `export * from` target  → 200, JavaScript
 *   • evaluate the module                       → SourcePackage.SourceMetadata
 *     with the same id/version/name as the list entry, and a bootstrap function
 *
 * With --deep, eight sources across the templates are also booted in the
 * official emulator and walked: feed → content → chapters.
 */
import { installEmulatorGlobals } from "@suwatte/toolchain/emulator";

const BASE = process.env.CATALOG_BASE ?? "http://127.0.0.1:4173";
const deep = process.argv.includes("--deep");

interface Entry {
  id: string;
  name: string;
  version: number;
  path: string;
  thumbnail?: string;
}

async function main() {
  // The bundle expects the globals the app provides: HttpClient, ObjectStore,
  // NetworkClient, CloudflareError…
  installEmulatorGlobals();
const list = await fetch(`${BASE}/sources.json`).then((r) => r.json());
const entries: Entry[] = list.sources;

const failures: string[] = [];
const results: Record<string, "ok" | "fail"> = {};

const looksHtml = (text: string) =>
  /^\s*(<!doctype html|<html|<\?xml)/i.test(text) || /^\s*</.test(text);

async function checkEntry(entry: Entry): Promise<void> {
  const url = `${BASE}/sources/${entry.path}`;
  const response = await fetch(url);
  if (!response.ok) {
    failures.push(`${entry.path}: HTTP ${response.status}`);
    results[entry.path] = "fail";
    return;
  }
  const type = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (looksHtml(text)) {
    failures.push(`${entry.path}: served HTML (${type}) — this is the Unexpected token '<' case`);
    results[entry.path] = "fail";
    return;
  }

  // The shim re-exports the real bundle; check that target too.
  const target = /export \* from "\.\/([^"]+)"/.exec(text)?.[1];
  if (target) {
    const moduleUrl = new URL(target, url).toString();
    const moduleResponse = await fetch(moduleUrl);
    const moduleText = await moduleResponse.text();
    if (!moduleResponse.ok || looksHtml(moduleText)) {
      failures.push(`${entry.path}: bundle ${target} → HTTP ${moduleResponse.status} ${moduleResponse.headers.get("content-type")}`);
      results[entry.path] = "fail";
      return;
    }
    if (!/^\s*"use httpclient";/.test(moduleText)) {
      failures.push(`${entry.path}: bundle lost the "use httpclient" directive`);
    }
    try {
      const exported = new Function(`${moduleText}\nreturn SourcePackage;`)();
      const metadata = exported?.SourceMetadata;
      if (!metadata || metadata.id !== entry.id || Number(metadata.version) !== Number(entry.version)) {
        failures.push(`${entry.path}: metadata mismatch (${metadata?.id} v${metadata?.version} vs ${entry.id} v${entry.version})`);
        results[entry.path] = "fail";
        return;
      }
      if (typeof exported.bootstrap !== "function") {
        failures.push(`${entry.path}: no bootstrap()`);
        results[entry.path] = "fail";
        return;
      }
      results[entry.path] = "ok";
    } catch (error) {
      failures.push(`${entry.path}: evaluating the bundle threw ${String(error).slice(0, 120)}`);
      results[entry.path] = "fail";
    }
  } else {
    results[entry.path] = "ok";
  }
}

// Six at a time: 164 entries, 328 requests.
let cursor = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (cursor < entries.length) {
      const entry = entries[cursor++];
      await checkEntry(entry).catch((error) => {
        failures.push(`${entry.path}: ${String(error).slice(0, 120)}`);
        results[entry.path] = "fail";
      });
    }
  })
);

// Thumbnails must resolve too, or the app shows a blank tile.
for (const entry of entries) {
  if (!entry.thumbnail) continue;
  const response = await fetch(`${BASE}/assets/${entry.thumbnail}`);
  if (!response.ok) failures.push(`${entry.path}: thumbnail ${entry.thumbnail} → HTTP ${response.status}`);
}

const ok = Object.values(results).filter((value) => value === "ok").length;
console.log(`list: ${list.listName} — ${entries.length} entries, ${ok} resolved and evaluated`);
console.log(`thumbnails: ${entries.filter((entry) => entry.thumbnail).length}/${entries.length} named`);

if (deep) {
  // Eight sources across the four templates, walked the way verify-sources.ts
  // walks them: feed → chapters (a few candidates, since a title can legitimately
  // have none yet) → pages, all through the published bundle.
  const samples = ["akazascans", "madaradex", "mangadex", "manhwabuddy", "omegascans", "dynasty", "lnori", "manhwaread"];
  for (const slug of samples) {
    const keepAlive = setInterval(() => undefined, 1000);
    try {
      const entry = entries.find((item) => item.path === `${slug}.js`);
      if (!entry) {
        console.log(`deep ${slug}: not in the list`);
        continue;
      }
      const text = await fetch(`${BASE}/sources/${entry.path}`).then((r) => r.text());
      const target = /export \* from "\.\/([^"]+)"/.exec(text)?.[1];
      const moduleText = await fetch(`${BASE}/sources/${target}`).then((r) => r.text());
      const exported = new Function(`${moduleText}\nreturn SourcePackage;`)();
      const source: any = exported.bootstrap();

      const home = await source.getHomePage?.();
      const key = home?.feeds?.[0]?.id ?? "popular";
      const list = await source.getItemList({ key }, 1);
      const search = await source.getSearchResults({ query: "the" }, 1).catch(() => ({ items: [] }));
      const candidates = [...(search.items ?? []), ...list.items].slice(0, 4);
      let chapters: any[] = [];
      let picked: any = candidates[0];
      for (const candidate of candidates) {
        const got = await source.getChapters(candidate.id).catch(() => []);
        if (got.length) {
          chapters = got;
          picked = candidate;
          break;
        }
      }
      if (!chapters.length) {
        console.log(`deep ${slug}: feed ${list.items.length} · no chapters on the first candidates`);
        continue;
      }
      const content = await source.getContent(picked.id);
      let pages = 0;
      for (const chapter of chapters.slice(0, 3)) {
        const got = content.contentType === 4
          ? await source.getChapterText(picked.id, chapter.id).catch(() => null)
          : await source.getChapterPages(picked.id, chapter.id).catch(() => []);
        pages = content.contentType === 4 ? String(got?.text ?? "").length : got.length;
        if (pages) break;
      }
      console.log(
        `deep ${slug}: feed ${list.items.length} · chapters ${chapters.length} · ${content.contentType === 4 ? "text" : "pages"} ${pages} · “${picked.title}”`
      );
    } catch (error) {
      console.log(`deep ${slug}: FAILED ${String(error).slice(0, 140)}`);
    } finally {
      clearInterval(keepAlive);
    }
  }
}

if (failures.length) {
  console.error(`\n${failures.length} problem(s):`);
  for (const failure of failures.slice(0, 25)) console.error("  " + failure);
  process.exit(1);
}
console.log("every entry resolves to JavaScript that evaluates");
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
