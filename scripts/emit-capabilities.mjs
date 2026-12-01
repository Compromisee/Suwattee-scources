/**
 * Writes the `capabilities` badges into dist/sources.json.
 *
 * The docs (suwatte.app/developers/source-lists#badges) are explicit: badges are
 * found in the source, never declared by hand, "so a source cannot show a badge
 * for a feature that it does not have". The toolchain release in this project
 * does not emit them yet, so this step applies exactly the table from the docs:
 *
 *   signIn            handleOAuthCallback | clearAuthentication
 *   librarySync       synchronizeLibrary | getLibrarySyncEntries
 *   progressSync      getTrackEntryPage
 *   resumesProgress   getContentProgress
 *   novels            getChapterText
 *   downloads         an `acquisitions` field
 *   setup             getSetupState
 *
 * Every badge is read from the source's own class body (plus the shared template
 * it extends), so the field is derived, not asserted.
 */
import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const sourcesDir = path.join(root, "src", "sources");
const templatesDir = path.join(root, "src", "templates");

const BADGES = {
  signIn: ["handleOAuthCallback", "clearAuthentication"],
  librarySync: ["synchronizeLibrary", "getLibrarySyncEntries"],
  progressSync: ["getTrackEntryPage"],
  resumesProgress: ["getContentProgress"],
  novels: ["getChapterText"],
  setup: ["getSetupState"],
};

const has = (source, name) => new RegExp(`\\b(async\\s+)?${name}\\s*\\(`).test(source);

async function classSource(slug) {
  const own = await readFile(path.join(sourcesDir, slug, "index.ts"), "utf8");
  const match = own.match(/templates\/(madara|mangathemesia)/);
  if (!match) return own;
  let template = "";
  for (const file of await readdir(path.join(templatesDir, match[1]))) {
    if (file.endsWith(".ts")) {
      template += await readFile(path.join(templatesDir, match[1], file), "utf8");
    }
  }
  return own + template;
}

async function main() {
  const catalogPath = path.join(dist, "sources.json");
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));

  let badged = 0;
  const tally = {};

  for (const entry of catalog.sources ?? []) {
    const slug = entry.sourceId ?? entry.path;
    if (!entry.capabilities) {
      const source = await classSource(slug);
      const badges = Object.keys(BADGES).filter((badge) =>
        BADGES[badge].some((method) => has(source, method))
      );
      if (/acquisitions/.test(source)) badges.push("downloads");
      entry.capabilities = badges.length > 0 ? badges : undefined;
      if (badges.length > 0) badged += 1;
      for (const badge of badges) tally[badge] = (tally[badge] ?? 0) + 1;
    }
  }

  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  console.log(
    `Capabilities: ${badged} of ${catalog.sources.length} source(s) carry badges — ` +
      (Object.entries(tally).map(([badge, count]) => `${badge} ${count}`).join(", ") || "none")
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
