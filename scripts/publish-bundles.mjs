/**
 * Turns the toolchain's `.stt` bundles into files every static host serves as
 * JavaScript.
 *
 * Why: a `.stt` file is plain JavaScript, but GitHub Pages (and most CDNs) hand
 * out an unknown extension as `application/octet-stream` or, worse, as the
 * 404 page. Suwatte evaluates what it downloads, so a page of HTML arrives as
 * SyntaxError: Unexpected token '<'.
 *
 * For each source this writes, next to the toolchain's own bundles:
 *
 *   <slug>.js           `export * from "./<slug>.module.js";` — the path the
 *                       source list points at. One line, so a host, a proxy or a
 *                       person reading sources.json sees nothing to parse.
 *   <slug>.js.stt       the same line, for an app that appends the extension.
 *   <slug>.module.js    the bundle, minified with esbuild (same code, ~45%
 *                       smaller; the "use httpclient" directive is preserved).
 *
 * The `.stt` files stay in dist/sources/ exactly as the toolchain wrote them.
 */
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "dist", "sources");
const to = path.join(root, "dist", "sources");

if (!existsSync(from)) {
  console.error("dist/sources is missing — run `suwatte build` first.");
  process.exit(1);
}

await mkdir(to, { recursive: true });

// `.stt` only — `<slug>.js.stt` is a shim this script wrote on a previous run.
const bundles = (await readdir(from)).filter(
  (file) => file.endsWith(".stt") && !file.endsWith(".js.stt") && !file.endsWith(".module.stt")
);
let bytesIn = 0;
let bytesOut = 0;

for (const file of bundles) {
  const slug = file.replace(/\.stt$/, "");
  const source = await readFile(path.join(from, file), "utf8");
  bytesIn += source.length;

  // Minify only — the toolchain's bundle is already a complete IIFE that ends
  // with `var SourcePackage = (…)()`. Re-bundling it would wrap it a second time
  // and hide the global the app reads.
  const { code } = await transform(source, {
    loader: "js",
    minify: true,
    target: "es2019",
    legalComments: "none",
  });
  const module = code;
  // The directive has to stay in the first 512 bytes of the file the app reads.
  // Minification folds `var global = globalThis; var SourcePackage = …` into one
  // comma-separated declaration, so match the assignment, not the `var`.
  if (!module.startsWith('"use httpclient";') || !/SourcePackage\s*=/.test(module)) {
    throw new Error(`${slug}: the directive or the SourcePackage global did not survive minification`);
  }
  bytesOut += module.length;

  const shim = `// ${slug} — the bundle is ${slug}.module.js\nexport * from "./${slug}.module.js";\n`;
  await writeFile(path.join(to, `${slug}.module.js`), module, "utf8");
  // The list points at `<slug>.js`. `<slug>.js.stt` is the same shim, so an
  // older app that still appends the extension finds a file too.
  await writeFile(path.join(to, `${slug}.js`), shim, "utf8");
  await writeFile(path.join(to, `${slug}.js.stt`), shim, "utf8");
}

console.log(
  `Published ${bundles.length} bundle(s): ${(bytesIn / 1e6).toFixed(1)} MB → ${(bytesOut / 1e6).toFixed(1)} MB of JavaScript.`
);
