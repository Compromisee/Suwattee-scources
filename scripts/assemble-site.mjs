/**
 * Build step two: takes the catalog the Suwatte toolchain emitted and installs
 * this project's own static site on top of it.
 *
 *   dist/sources.json      written by `suwatte build` (the app reads this)
 *   dist/sources/*.stt     written by `suwatte build` (the bundles)
 *   dist/index.html        this script: one self-contained page
 *   docs/index.html        a copy of it plus the list itself, so GitHub Pages can
 *                          serve the page and the source list from one repo
 *
 * Everything written here is static: no server, no worker, no redirects. The
 * only network request the page makes is to the raw sources.json the app reads.
 */
import { readFile, writeFile, copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const web = path.join(root, "web");
const assets = path.join(root, "assets");

const read = (file) => readFile(file, "utf8");
const readJson = async (file) => JSON.parse(await read(file));

async function main() {
  if (!existsSync(path.join(dist, "sources.json"))) {
    throw new Error("dist/sources.json is missing — run `suwatte build` first.");
  }

  const catalog = await readJson(path.join(dist, "sources.json"));
  // Install layout, per the docs: a list is a directory. The app fetches
  // <address>/sources.json, then <address>/sources/<path>.stt and
  // <address>/assets/<thumbnail>. publish-bundles.mjs has already written each
  // bundle under both `<slug>.stt` and `<slug>.js`, and the icons are rewritten
  // to PNG below, so every name in the list resolves at those two places.
  const listedThumbnail = (slug) =>
    existsSync(path.join(assets, `${slug}.png`))
      ? `${slug}.png`
      : existsSync(path.join(assets, "logos", `${slug}.png`))
        ? `logos/${slug}.png`
        : null;

  const meta = existsSync(path.join(web, "sources.meta.json"))
    ? await readJson(path.join(web, "sources.meta.json"))
    : {};

  // Real site logos, one 128px PNG per slug, inlined so dist/index.html stays
  // a single portable file as well as being copied to dist/assets/logos/.
  const logoDir = path.join(assets, "logos");
  const logoData = {};
  for (const file of existsSync(logoDir) ? await readdir(logoDir) : []) {
    if (!file.endsWith(".png")) continue;
    const bytes = await readFile(path.join(logoDir, file));
    logoData[file.replace(/\.png$/, "")] = `data:image/png;base64,${bytes.toString("base64")}`;
  }

  const thumbnailData = {};
  for (const file of existsSync(assets) ? await readdir(assets) : []) {
    if (!/\.(png|jpe?g|webp)$/i.test(file)) continue;
    const bytes = await readFile(path.join(assets, file));
    const mime = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg";
    thumbnailData[file] = `data:${mime};base64,${bytes.toString("base64")}`;
  }

  // Home previews: each published source's own home feed, captured during the
  // build (`scripts/publish-bundles.mjs`). Titles only — the app resolves covers
  // at read time and the page must stay a static file with no third-party calls.
  const previewDir = path.join(root, "docs", "sources");
  const previews = {};
  for (const file of existsSync(previewDir) ? await readdir(previewDir) : []) {
    if (!file.endsWith(".json")) continue;
    try {
      previews[file.replace(/\.json$/, "")] = JSON.parse(await read(path.join(previewDir, file)));
    } catch {
      // A half-written preview is simply not shown.
    }
  }

  const sources = (catalog.sources ?? []).map((source) => {
    const extra = meta[source.path] ?? meta[source.sourceId] ?? {};
    return {
      id: source.id,
      name: source.name,
      version: source.version,
      website: source.website,
      path: source.path,
      languages: source.languages ?? [],
      rating: source.rating,
      environment: source.environment,
      thumbnail: source.thumbnail,
      // Browsers cannot render JXL; imported sources keep their .jxl for the
      // app and use a generated PNG of the same name on the page.
      logo: extra.logo && logoData[extra.logo] ? extra.logo : null,
      // Every entry names a thumbnail below assets/, as the docs require.
      thumbnail: source.thumbnail ?? (thumbnailData[`${source.path}.png`] ? `${source.path}.png` : null),
      logoData: (extra.logo && logoData[extra.logo]) || undefined,
      // Sources with a real logo render it instead, so their thumbnail is not
      // inlined — it stays on disk for the app and keeps the page light.
      thumbnailData:
        (extra.logo && logoData[extra.logo]
          ? undefined
          : (source.thumbnail && thumbnailData[source.thumbnail]) ||
            thumbnailData[`${source.path}.png`]) || undefined,
      status: extra.status ?? "live",
      statusNote: extra.statusNote,
      summary: extra.summary,
      tagline: extra.tagline,
      types: extra.types ?? [],
      features: extra.features ?? [],
      genres: extra.genres ?? [],
      attribution: extra.attribution ?? [],
      cloudflare: extra.cloudflare,
      bundle: `sources/${source.path}.stt`,
      preview: previews[source.path] ?? null,
    };
  });

  // The list the app installs. `path` stays the artifact name the toolchain
  // wrote (the docs' shape: no extension); every entry names an icon that exists
  // as a PNG, so the app never asks for a .jxl it cannot decode.
  /** Compromisee's sources: credited to a Compromisee repository on their card. */
  const isOwned = (path) => {
    const extra = meta[path] ?? {};
    return (extra.attribution ?? []).some((credit) =>
      String(credit.url ?? "").toLowerCase().includes("/compromisee")
    );
  };

  const installable = {
    ...catalog,
    // This list is Compromisee's. Everything else in the repo's src/ stays
    // buildable, but only these entries are published to the app.
    sources: catalog.sources
      .filter((source) => isOwned(source.path))
      .map((source) => ({
        ...source,
        thumbnail: listedThumbnail(source.path) ?? source.thumbnail,
      })),
  };
  await writeFile(path.join(dist, "sources.json"), JSON.stringify(installable), "utf8");
  // One list per language, in a folder of its own. The app groups a list's
  // runners by nothing but their language field, so a folder is the only way to
  // get "English sources", "Thai sources", … as separate groups in the app.
  // Same entries as the main list, so an install from either place is identical.
  const docs = path.join(root, "docs");
  const LANGUAGES = {};
  for (const source of installable.sources) {
    for (const code of source.languages ?? []) {
      (LANGUAGES[code] ??= []).push(source);
    }
  }
  for (const [code, members] of Object.entries(LANGUAGES)) {
    const slug = String(code).toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const folder = path.join(dist, "lang", slug);
    await mkdir(folder, { recursive: true });
    const list = {
      ...installable,
      listName: `${installable.listName ?? "Sources"} — ${code}`,
      sources: members,
    };
    for (const out of [folder, path.join(docs, "lang", slug)]) {
      await mkdir(out, { recursive: true });
      await writeFile(path.join(out, "sources.json"), JSON.stringify(list), "utf8");
    }
  }

  // The conformance gate writes its verdict next to the catalog, so the page can
  // state the same numbers it passed with.
  const conformance = existsSync(path.join(root, "docs", "conformance.json"))
    ? await readJson(path.join(root, "docs", "conformance.json"))
    : existsSync(path.join(dist, "conformance.json"))
      ? await readJson(path.join(dist, "conformance.json"))
    : null;

  const siteData = {
    conformance,
    listName: catalog.listName ?? "Suwatte Source List",
    generatedAt: catalog.generatedAt,
    catalogVersion: catalog.catalogVersion,
    // The folder that holds the list, not the .json. The app appends
    // /sources.json, /sources/<path>.stt and /assets/<thumbnail> to it.
    listUrl: process.env.CATALOG_LIST_URL ?? "",
    // Every source's captured home feed, keyed by slug — the page's own home
    // screen is built from these, so what it shows is what the app shows.
    previews,
    redirectBase: process.env.CATALOG_REDIRECT_BASE ?? "",
    sources,
  };

  const [template, css, motionCss, js, motionJs] = await Promise.all([
    read(path.join(web, "index.html")),
    read(path.join(web, "main.css")),
    read(path.join(web, "motion.css")),
    read(path.join(web, "catalog.js")),
    read(path.join(web, "motion.js")),
  ]);

  const dataScript = `<script>window.CATALOG = ${JSON.stringify(siteData)};</script>`;

  // One file that works from any host, a file:// path or a sandboxed preview.
  const inline = template
    .replace(
      '<link rel="stylesheet" href="./main.css" />',
      `<style>\n${css}\n</style>`
    )
    .replace(
      '<link rel="stylesheet" href="./motion.css" />',
      `<style>\n${motionCss}\n</style>`
    )
    .replace(
      '<script src="./catalog-data.js"></script>\n    <script src="./catalog.js"></script>',
      `${dataScript}\n    <script>\n${js}\n</script>`
    )
    .replace(
      '<script src="./motion.js"></script>',
      `<script>\n${motionJs}\n</script>`
    );

  await mkdir(path.join(dist, "assets"), { recursive: true });

  // The install bundles sit at <list>/sources/<path>, next to the list;
  // publish-bundles.mjs writes them into docs/sources/ directly, under both
  // <slug>.stt and <slug>. Nothing is copied from there, so the published folder
  // is not duplicated (the workspace has a size budget).

  // GitHub Pages serves project sites from /<repo>/, so nothing may be rooted.
  const pagesCopy = inline
    .replace(/(href|src)="\/assets\//g, '$1="./assets/')
    .replace(/(href|src)="\/main\.css"/g, '$1="./main.css"');

  await mkdir(path.join(docs, "assets", "logos"), { recursive: true });

  await Promise.all([
    writeFile(path.join(docs, "index.html"), pagesCopy, "utf8"),
    writeFile(path.join(docs, "main.css"), css, "utf8"),
    writeFile(path.join(docs, "catalog.js"), js, "utf8"),
    writeFile(path.join(docs, "motion.css"), motionCss, "utf8"),
    writeFile(path.join(docs, "motion.js"), motionJs, "utf8"),
    writeFile(path.join(docs, "catalog-data.js"), `window.CATALOG = ${JSON.stringify(siteData)};\n`, "utf8"),
    copyFile(path.join(dist, "sources.json"), path.join(docs, "sources.json")),
    writeFile(path.join(docs, ".nojekyll"), "", "utf8"),
    writeFile(path.join(docs, "robots.txt"), "User-agent: *\nAllow: /\n", "utf8"),
    writeFile(
      path.join(docs, "404.html"),
      [
        '<!doctype html>',
        '<html lang="en"><head><meta charset="utf-8" />',
        '<meta name="viewport" content="width=device-width, initial-scale=1" />',
        "<title>Not found · Compromisee's Sources</title>",
        '<link rel="stylesheet" href="/main.css" />',
        "</head><body>",
        '<main style="padding:12vh 6vw;font-family:ui-monospace,monospace">',
        "<p>404</p>",
        '<h1 style="font-size:clamp(2rem,6vw,4rem);margin:0 0 16px">That page does not exist</h1>',
        '<p><a href="/">Back to the source catalog</a></p>',
        "</main></body></html>",
        "",
      ].join("\n"),
      "utf8"
    ),
    writeFile(path.join(dist, "index.html"), inline, "utf8"),
    writeFile(path.join(dist, "main.css"), css, "utf8"),
    writeFile(path.join(dist, "catalog.js"), js, "utf8"),
    writeFile(path.join(dist, "motion.css"), motionCss, "utf8"),
    writeFile(path.join(dist, "motion.js"), motionJs, "utf8"),
    writeFile(path.join(dist, "catalog-data.js"), `window.CATALOG = ${JSON.stringify(siteData)};\n`, "utf8"),
  ]);

  for (const out of [path.join(dist, "assets"), path.join(docs, "assets")]) {
    await mkdir(path.join(out, "logos"), { recursive: true });
    if (!existsSync(logoDir)) continue;
    for (const file of await readdir(logoDir)) {
      if (!file.endsWith(".png")) continue;
      await copyFile(path.join(logoDir, file), path.join(out, "logos", file));
    }
    if (!existsSync(assets)) continue;
    for (const file of await readdir(assets)) {
      if (!/\.(png|jpe?g|webp|svg|jxl)$/i.test(file)) continue;
      await copyFile(path.join(assets, file), path.join(out, file));
    }
  }

  // Cloudflare Pages: headers, a redirect worker and a robots file.
  await writeFile(
    path.join(dist, "_headers"),
    [
      "/sources.json",
      "  Cache-Control: public, max-age=300, must-revalidate",
      "  Access-Control-Allow-Origin: *",
      "",
      "/sources/*.stt",
      "  Cache-Control: public, max-age=300, must-revalidate",
      "  Access-Control-Allow-Origin: *",
      "",
      "/assets/*",
      "  Cache-Control: public, max-age=86400",
      "",
    ].join("\n"),
    "utf8"
  );

  const workerSource = path.join(root, "cloudflare", "worker.js");
  if (existsSync(workerSource)) {
    await copyFile(workerSource, path.join(dist, "_worker.js"));
  }

  await writeFile(
    path.join(dist, "robots.txt"),
    "User-agent: *\nAllow: /\n",
    "utf8"
  );

  console.log(
    `Assembled site: ${sources.length} source(s), ${Object.keys(logoData).length} logo(s), ${Object.keys(thumbnailData).length} thumbnail(s).`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
