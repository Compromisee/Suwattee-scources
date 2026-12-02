/**
 * Publishes each toolchain bundle under the names a Suwatte client can ask for.
 *
 * A source list is a *directory*: the app fetches
 *   <address>/sources.json
 *   <address>/sources/<path>.stt      (path is documented without the extension)
 *   <address>/assets/<thumbnail>
 * so both the artifact and the thumbnail have to exist at those exact paths.
 *
 * Because `docs/sources/` is generated (and git-ignored — 70 MB of the workspace
 * budget), this pass also publishes `docs/assets/`: the app thumbnails and site
 * logos the list points at, so a checkout with no build still installs.
 *
 * One file per source: `sources/<slug>.stt`, which is what `<path>.stt` resolves
 * to. It is the whole bundle, minified — not a re-export shim — so a client that
 * evaluates what it downloads finds `SourcePackage` in the first file it opens.
 *
 * The page's previews come from the same pass: `<slug>.json` carries the
 * installed source's own `getHomePage()` answer and a first page of each feed,
 * so the site can show the real home screens instead of a mock-up. A bundle that
 * cannot be walked simply has no preview file.
 */
import { copyFile, readdir, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import { installEmulatorGlobals } from "@suwatte/toolchain/emulator";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "dist", "sources");
// Written straight into the published folder: docs/ is what gets committed, so
// the bundles are never duplicated under dist/ as well.
const to = path.join(root, "docs", "sources");

/** A PNG every icon loader can decode: 8-bit RGB, no palette, no alpha, no APNG. */
const flattenIcon = async (file, to) => {
  const { stdout } = await run("python3", [
    "-c",
    [
      "import sys",
      "from PIL import Image",
      "src, dst = sys.argv[1], sys.argv[2]",
      "im = Image.open(src)",
      "if im.format == 'PNG' and im.mode == 'RGB' and im.info.get('interlace') in (None, 0) and not im.info.get('loop'):",
      "    im.save(dst, 'PNG', optimize=True)",
      "else:",
      "    im.convert('RGB').save(dst, 'PNG', optimize=True)",
    ].join("\n"),
    file,
    to,
  ]);
  return stdout;
};

const publishAssets = async () => {
  const assetsTo = path.join(root, "docs", "assets");
  const assetsFrom = path.join(root, "assets");
  await mkdir(assetsTo, { recursive: true });
  for (const file of existsSync(assetsFrom) ? await readdir(assetsFrom) : []) {
    if (!/\.(png|jpe?g|webp|svg)$/i.test(file)) continue;
    if (file.endsWith(".png")) {
      // Re-encode rather than copy: Nuke, which the app renders icons with, is
      // fussy about palette/alpha PNGs and shows its placeholder instead.
      await flattenIcon(path.join(assetsFrom, file), path.join(assetsTo, file)).catch(() =>
        copyFile(path.join(assetsFrom, file), path.join(assetsTo, file))
      );
      continue;
    }
    await copyFile(path.join(assetsFrom, file), path.join(assetsTo, file));
  }
  const logosFrom = path.join(assetsFrom, "logos");
  if (existsSync(logosFrom)) {
    await mkdir(path.join(assetsTo, "logos"), { recursive: true });
    for (const file of await readdir(logosFrom)) {
      if (!file.endsWith(".png")) continue;
      await copyFile(path.join(logosFrom, file), path.join(assetsTo, "logos", file));
    }
  }
};

// `--previews-only`: re-walk the bundles that are already published and rewrite
// their home previews, without touching the bundles themselves. That is all it
// takes to refresh the page after a change to what a preview carries.
if (process.argv.includes("--previews-only")) {
  installEmulatorGlobals();
  const published = (await readdir(to)).filter((file) => file.endsWith(".stt"));
  let written = 0;
  for (const file of published) {
    const slug = file.replace(/\.stt$/, "");
    const preview = await previewOf(await readFile(path.join(to, file), "utf8"));
    if (!preview) continue;
    await writeFile(path.join(to, `${slug}.json`), JSON.stringify(preview), "utf8");
    written += 1;
  }
  console.log(`Previews: ${written}/${published.length} source(s) re-walked.`);
  process.exit(0);
}

if (!existsSync(from)) {
  // A checkout with no build still installs the list, and the site still renders
  // every icon: publish the assets on their own and leave the bundles alone.
  console.log("dist/sources is missing (bundles not rebuilt) — publishing icons only.");
  await publishAssets();
  process.exit(0);
}

// Icons first, then the bundles: `assets/` and `sources/` are siblings under
// docs/, and staging the icons after the wipe keeps a stale run from deleting
// the icons a previous make-icons.py pass produced.
await publishAssets();
await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });

// The list is Compromisee's, so only those bundles are published. Everything else
// stays in dist/ for anyone building the full catalogue locally.
const meta = JSON.parse(await readFile(path.join(root, "web", "sources.meta.json"), "utf8"));
const isOwned = (slug) =>
  ((meta[slug] ?? {}).attribution ?? []).some((credit) =>
    String(credit.url ?? "").toLowerCase().includes("/compromisee")
  );

// `.stt` only — the `.js*` names are written here on a previous run.
const bundles = (await readdir(from)).filter(
  (file) => file.endsWith(".stt") && !file.includes(".js.") && isOwned(file.replace(/\.stt$/, ""))
);
let bytesIn = 0;
let bytesOut = 0;

installEmulatorGlobals();
const previews = {};
const PREVIEW_WIDTH = 240;

/** Chapter counts for a few titles: the app's own getChapters, or nothing. */
async function chapterCounts(source, items) {
  if (typeof source.getChapters !== "function") return [];
  return Promise.all(
    items.map((item) =>
      Promise.race([
        Promise.resolve(source.getChapters(item.id)).then((chapters) => chapters?.length ?? null),
        new Promise((resolve) => setTimeout(() => resolve(null), 12_000)),
      ]).catch(() => null)
    )
  );
}

/** The installed source's own home screen, for the page to draw. */
async function previewOf(code) {
  const keepAlive = setInterval(() => undefined, 1000);
  try {
    const exported = new Function(`${code}\nreturn SourcePackage;`)();
    const source = exported.bootstrap();
    const home = await Promise.race([
      Promise.resolve(source.getHomePage?.()),
      new Promise((_, reject) => setTimeout(() => reject(new Error("getHomePage timed out")), 15_000)),
    ]);
    const feeds = (home?.feeds ?? []).slice(0, 4);
    if (!feeds.length) return null;

    const out = [];
    for (const feed of feeds) {
      let items = [];
      let sections = [];
      if (feed.content?.list) {
        const list = await Promise.race([
          Promise.resolve(source.getItemList(feed.content.list, 1)),
          new Promise((_, reject) => setTimeout(() => reject(new Error("list timed out")), 15_000)),
        ]).catch(() => null);
        items = list?.items ?? [];
      } else if (feed.content?.page) {
        // A composed page: show the sections' titles and the first section's
        // items, which is what the app puts above the fold.
        const page = await Promise.race([
          Promise.resolve(source.getItemPage?.(feed.content.page)),
          new Promise((_, reject) => setTimeout(() => reject(new Error("page timed out")), 15_000)),
        ]).catch(() => null);
        sections = page?.sections?.map((section) => section.title).slice(0, 5) ?? [];
        const first = page?.sections?.[0];
        if (first) {
          const resolved = await Promise.race([
            Promise.resolve(source.getPageSectionItems?.(first.id, feed.content.page)),
            new Promise((_, reject) => setTimeout(() => reject(new Error("section timed out")), 15_000)),
          ]).catch(() => null);
          items = resolved ?? [];
        }
      }
      out.push({
        title: feed.title,
        composed: Boolean(feed.content?.page),
        sections: sections.length ? sections : undefined,
        // Chapter counts for the first few titles: the page's chapter-range
        // filter is built from real numbers, not guesses.
        items: items.slice(0, 8).map((item) => ({
          title: String(item.title ?? "").slice(0, 90),
          cover: item.cover ? String(item.cover) : null,
        })),
        chapterCounts: await chapterCounts(source, items.slice(0, 3)),
      });
    }
    return { feeds: out.filter((feed) => feed.items?.length || feed.sections?.length) };
  } catch {
    return null;
  } finally {
    clearInterval(keepAlive);
  }
}

for (const file of bundles) {
  const slug = file.replace(/\.stt$/, "");
  const source = await readFile(path.join(from, file), "utf8");
  bytesIn += source.length;

  // Minify only. The toolchain's output is already a complete IIFE ending in
  // `var SourcePackage = (…)()`; re-bundling would wrap it twice and hide the
  // global the app reads.
  const { code } = await transform(source, {
    loader: "js",
    minify: true,
    target: "es2019",
    legalComments: "none",
  });

  // The directive has to be in the first 512 bytes of the file the app reads.
  // Minification folds `var global = …; var SourcePackage = …` into one
  // comma-separated declaration, so match the assignment, not the `var`.
  if (!code.startsWith('"use httpclient";') || !/SourcePackage\s*=/.test(code)) {
    throw new Error(`${slug}: the directive or the SourcePackage global did not survive minification`);
  }
  bytesOut += code.length;

  // One minified file per source. Pages gzips it on the wire itself, so a
  // pre-compressed copy would only spend the repository's size budget.
  // (The preview for the page is written below, next to the bundle.)
  await writeFile(path.join(to, `${slug}.stt`), code, "utf8");

  const preview = await previewOf(code);
  if (preview) {
    previews[slug] = preview;
    await writeFile(path.join(to, `${slug}.json`), JSON.stringify(preview), "utf8");
  }
}

console.log(
  `Published ${bundles.length} bundle(s) as <slug>.stt: ${(bytesIn / 1e6).toFixed(1)} MB → ${(bytesOut / 1e6).toFixed(1)} MB.`
);
console.log(
  `Home previews: ${Object.keys(previews).length}/${bundles.length} source(s) answered their own home feed.`
);
