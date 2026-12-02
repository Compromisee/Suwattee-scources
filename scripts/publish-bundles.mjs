/**
 * Publishes each toolchain bundle under the names a Suwatte client can ask for.
 *
 * A source list is a *directory*: the app fetches
 *   <address>/sources.json
 *   <address>/sources/<path>.stt      (path is documented without the extension)
 *   <address>/assets/<thumbnail>
 * so both the artifact and the thumbnail have to exist at those exact paths.
 *
 * For every source this writes two files with identical, complete content — the
 * bundle, minified:
 *
 *   sources/<slug>.stt   what `<path>.stt` resolves to (the documented shape)
 *   sources/<slug>       for a client that uses `path` verbatim
 *
 * Both are the whole bundle, not a re-export shim: a client that evaluates what
 * it downloads must find `SourcePackage` in the first file it opens, whatever
 * its JavaScriptCore does with module syntax.
 */
import { readdir, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "dist", "sources");
const to = path.join(root, "assets", "publish");

if (!existsSync(from)) {
  console.error("dist/sources is missing — run `suwatte build` first.");
  process.exit(1);
}

await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });

// `.stt` only — the `.js*` names are written here on a previous run.
const bundles = (await readdir(from)).filter((file) => file.endsWith(".stt") && !file.includes(".js."));
let bytesIn = 0;
let bytesOut = 0;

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

  await writeFile(path.join(to, `${slug}.stt`), code, "utf8");
  await writeFile(path.join(to, slug), code, "utf8");
}

console.log(
  `Published ${bundles.length} bundle(s) as <slug>.stt and <slug>: ${(bytesIn / 1e6).toFixed(1)} MB → ${(bytesOut / 1e6).toFixed(1)} MB per name.`
);
