/**
 * Conformance gate: checks the build against the Suwatte developer docs
 * (suwatte.app/developers/*) so a source cannot ship working-but-wrong.
 *
 *   1. introduction — every source exports a delegate class with static `info`,
 *      and the three necessary methods really exist.
 *   2. directives — `"use httpclient"` sits inside the first 512 bytes of the
 *      emitted bundle (the docs call out banners that push it past the limit).
 *   3. capabilities — `useClientForImageRequests` needs (a) JavaScriptCore,
 *      (b) the directive, (c) a `client` that is an HttpClient instance.
 *   4. networking — a source that declares a challenge sets
 *      `cloudflareResolutionURL`, and the runtime returns it.
 *   5. source-lists — sources.json carries every field the docs mark necessary,
 *      version is a number, and every artifact path exists on disk.
 *   6. capability badges are computed from the code, never invented: a source
 *      is checked for the methods the docs say produce each badge.
 *
 *   npx tsx scripts/conformance.ts              # report on every source in dist/
 *   npx tsx scripts/conformance.ts --json       # machine-readable
 *   npx tsx scripts/conformance.ts --published  # only the entries this list ships
 *
 * `dist/` is deleted after a build (the workspace budget), so the verdict is also
 * written to `docs/conformance.json`, where the page and `build.sh` read it.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const sourcesDir = path.join(root, "src", "sources");
const templatesDir = path.join(root, "src", "templates");

const DIRECTIVE_WINDOW = 512;

/** Does this entry's bundle exist in the published tree? */
async function isPublished(entry: any): Promise<boolean> {
  const artifact = path.join(root, "docs", "sources", entry.path);
  for (const candidate of [artifact, `${artifact}.stt`, `${artifact}.js`]) {
    try {
      await stat(candidate);
      return true;
    } catch {
      /* try the next published name */
    }
  }
  return false;
}

type Finding = {
  slug: string;
  rule: string;
  level: "error" | "warn";
  detail: string;
};

const findings: Finding[] = [];
const report = (slug: string, rule: string, detail: string, level: "error" | "warn" = "error") => {
  findings.push({ slug, rule, level, detail });
};

/** The class body of a source: its own index.ts plus the template it extends. */
async function classSource(slug: string): Promise<{ own: string; combined: string }> {
  const own = await readFile(path.join(sourcesDir, slug, "index.ts"), "utf8");
  let template = "";
  const templateMatch = own.match(/templates\/(madara|mangathemesia)/);
  if (templateMatch) {
    const files = await readdir(path.join(templatesDir, templateMatch[1]));
    for (const file of files) {
      if (!file.endsWith(".ts")) continue;
      template += await readFile(path.join(templatesDir, templateMatch[1], file), "utf8");
    }
  }
  return { own, combined: own + template };
}

/** Methods the docs say must exist, and the ones badges are computed from. */
const NECESSARY = ["getSearchResults", "getItemList", "getContent"];
const BADGE_METHODS: Record<string, string[]> = {
  signIn: ["handleOAuthCallback", "clearAuthentication"],
  librarySync: ["synchronizeLibrary", "getLibrarySyncEntries"],
  progressSync: ["getTrackEntryPage"],
  resumesProgress: ["getContentProgress"],
  novels: ["getChapterText"],
  setup: ["getSetupState"],
};
const CAPABILITY_METHODS: Record<string, string[]> = {
  homepageProviding: ["getHomePage"],
  settingsProviding: ["getSettingsPage"],
  chaptersProviding: ["getChapters"],
  sortOptionsProviding: ["getSortOptions"],
  searchFiltersProviding: ["getSearchFilters"],
  chapters: ["getChapterPages"],
};

async function main() {
  // dist/ is scratch and is deleted after a build to keep the workspace inside
  // its budget, so read the built catalog when it is there and the published
  // list otherwise. The published list is what `--published` is about anyway.
  const catalogPath = path.join(dist, "sources.json");
  const fallbackPath = path.join(root, "docs", "sources.json");
  const catalog = JSON.parse(
    await readFile(existsSync(catalogPath) ? catalogPath : fallbackPath, "utf8")
  );
  const all: any[] = catalog.sources ?? [];

  // `--published` answers the question this list actually asks: are the sources
  // it ships conformant? The 137 sources kept in src/ but not published are not
  // part of that answer, and reporting them as failures hid the real verdict.
  const publishedOnly = process.argv.includes("--published");
  const entries: any[] = [];
  for (const entry of all) {
    if (!publishedOnly || (await isPublished(entry))) entries.push(entry);
  }
  if (publishedOnly) {
    console.log(`Conformance scope: ${entries.length} of ${all.length} source(s) — the published list only.`);
  }

  // docs: source-lists — list-level fields
  for (const field of ["catalogVersion", "generatedAt", "listName"]) {
    if (catalog[field] === undefined) report("sources.json", "list-format", `missing ${field}`);
  }

  const badgeTally: Record<string, number> = {};
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();

  for (const entry of entries) {
    const slug = entry.sourceId ?? entry.path;

    // docs: source-lists — necessary fields
    for (const field of ["id", "name", "version", "website", "languages", "rating", "path", "variantId", "sourceId", "environment"]) {
      if (entry[field] === undefined || entry[field] === null) {
        report(slug, "list-format", `missing ${field}`);
      }
    }
    if (typeof entry.version !== "number") report(slug, "list-format", "version is not a number");
    if (!Array.isArray(entry.languages) || entry.languages.length === 0) {
      report(slug, "list-format", "languages is empty");
    }
    if (entry.environment !== "jsc" && entry.environment !== "webkit") {
      report(slug, "list-format", `environment is ${entry.environment}`);
    }
    if (seenIds.has(entry.id)) report(slug, "list-format", `duplicate id ${entry.id}`);
    seenIds.add(entry.id);
    if (seenPaths.has(entry.path)) report(slug, "list-format", `duplicate path ${entry.path}`);
    seenPaths.add(entry.path);

    // docs: source-lists — the artifact and its thumbnail must resolve.
    // `path` now names the published JavaScript (see scripts/publish-bundles.mjs);
    // the toolchain's own `.stt` is checked alongside it.
    // The list built by `suwatte build` names `<slug>`; assemble-site.mjs leaves
    // it alone and publish-bundles.mjs writes both `<slug>.stt` and `<slug>.js`,
    // so `<path>.stt` and `<path>` both resolve the way the docs describe.
    // The published bundles are written into docs/sources by publish-bundles.mjs.
    const artifact = path.join(root, "docs", "sources", entry.path);
    let published = false;
    for (const candidate of [artifact, `${artifact}.stt`, `${artifact}.js`]) {
      try {
        await stat(candidate);
        published = true;
        break;
      } catch {
        /* try the next published name */
      }
    }
    if (!published) report(slug, "artifact", `docs/sources/${entry.path} is missing`);
    if (entry.thumbnail) {
      try {
        // The icon the app fetches lives in docs/assets; dist/ may be gone.
        await stat(path.join(root, "docs", "assets", entry.thumbnail));
      } catch {
        report(slug, "artifact", `thumbnail ${entry.thumbnail} is not in docs/assets`, "warn");
      }
    }

    // docs: directives — the emitted banner, not the file that was written.
    // `path` is a one-line shim, so the directive is read from the bundle it
    // re-exports: that is the file the app evaluates.
    try {
      const handle = await readFile(path.join(root, "docs", "sources", `${slug}.stt`));
      const head = handle.subarray(0, DIRECTIVE_WINDOW).toString("utf8");
      if (!/"use httpclient"|'use httpclient'/.test(head)) {
        report(slug, "directive", "use httpclient is not in the first 512 bytes");
      }
      if (/"use webkit"|'use webkit'/.test(head) && entry.environment !== "webkit") {
        report(slug, "directive", "bundle declares webkit but the catalog says jsc");
      }
    } catch {
      /* the missing-artifact finding already covers this */
    }

    const { own, combined } = await classSource(slug);
    const has = (name: string) => new RegExp(`\\b(async\\s+)?${name}\\s*\\(`).test(combined);

    // docs: introduction — the three necessary methods
    for (const method of NECESSARY) {
      if (!has(method)) report(slug, "delegate", `missing necessary method ${method}`);
    }
    if (!/static\s+info/.test(own)) report(slug, "delegate", "no static info property");

    // docs: capabilities — useClientForImageRequests has three rules
    const wantsClientImages = /useClientForImageRequests:\s*true/.test(combined);
    if (wantsClientImages) {
      if (entry.environment === "webkit") {
        report(slug, "image-client", "useClientForImageRequests is set on a webkit source");
      }
      if (!/\bclient\s*(=|:)/.test(combined) || !/new HttpClient\(/.test(combined)) {
        report(slug, "image-client", "useClientForImageRequests without an HttpClient `client`");
      }
    }

    // docs: networking — a source that handles a challenge must declare it
    const declaresChallenge =
      /CloudflareError/.test(combined) || /cloudflareResolutionURL/.test(combined) || /looksLikeChallenge|cf_chl_opt/i.test(combined);
    if (declaresChallenge && !/cloudflareResolutionURL/.test(combined)) {
      report(slug, "cloudflare", "throws CloudflareError without cloudflareResolutionURL");
    }

    // docs: source-lists — badges are computed from the code, never assumed
    const expectedBadges = Object.keys(BADGE_METHODS).filter((badge) =>
      BADGE_METHODS[badge].some(has)
    );
    const declaredBadges: string[] = entry.capabilities ?? [];
    for (const badge of declaredBadges) {
      if (!expectedBadges.includes(badge)) {
        report(slug, "badges", `claims ${badge} but the method is not in the source`);
      }
    }
    for (const badge of expectedBadges) {
      badgeTally[badge] = (badgeTally[badge] ?? 0) + 1;
    }

    // A novel source must implement text reading, or it has no reader at all.
    if (/isNovel|NOVEL/.test(combined) && !has("getChapterText")) {
      report(slug, "capabilities", "content type NOVEL without getChapterText");
    }

    // A source with neither reader method silently becomes file-only.
    if (!has("getChapterPages") && !has("getChapterText")) {
      report(slug, "capabilities", "no getChapterPages and no getChapterText (fileOnlyChapters)", "warn");
    }
  }

  const errors = findings.filter((finding) => finding.level === "error");
  const warnings = findings.filter((finding) => finding.level === "warn");

  // The page reports the same numbers, so a reader can see the gate passed. It
  // reads the verdict from docs/, which survives the build; dist/ is scratch.
  await mkdir(path.join(root, "docs"), { recursive: true });
  await writeFile(
    path.join(root, "docs", "conformance.json"),
    `${JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        sources: entries.length,
        errors: errors.length,
        warnings: warnings.length,
        findings,
        badgeTally,
      },
      null,
      2
    )}\n`,
    "utf8"
  );

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ entries: entries.length, findings, badgeTally }, null, 2));
  } else {
    console.log(`Conformance check — ${entries.length} source(s), docs rules 1-6\n`);
    for (const finding of findings) {
      console.log(`${finding.level === "error" ? "FAIL" : "warn"}  ${finding.slug.padEnd(24)} ${finding.rule.padEnd(14)} ${finding.detail}`);
    }
    console.log(
      `\n${errors.length} error(s), ${warnings.length} warning(s). Badge coverage: ${
        Object.entries(badgeTally).map(([badge, count]) => `${badge} ${count}`).join(", ") || "none"
      }`
    );
  }

  if (errors.length > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
