/**
 * Finds Web APIs the published bundles depend on.
 *
 * Suwatte evaluates a bundle in JavaScriptCore, which has no URLSearchParams,
 * TextDecoder, atob or structuredClone. A missing one surfaces as
 * "ReferenceError: Can't find variable: URLSearchParams" the moment a search
 * runs. This walks the *emitted* bundles (what the app downloads) and reports
 * which of those names each source can reach.
 *
 *   npx tsx scripts/audit-host-globals.ts
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "docs", "sources");

/** Web APIs a JavaScriptCore host does not promise. */
const HOSTILE = [
  "URLSearchParams",
  "TextEncoder",
  "TextDecoder",
  "structuredClone",
  "AbortController",
  "AbortSignal",
  "queueMicrotask",
  "Intl",
];

async function main() {
  const files = (await readdir(dir)).filter((file) => file.endsWith(".stt"));
  const hits: Record<string, string[]> = {};
  for (const file of files) {
    const code = await readFile(path.join(dir, file), "utf8");
    const found = HOSTILE.filter((name) => new RegExp(`\\b${name}\\b`).test(code));
    if (found.length) hits[file.replace(/\.stt$/, "")] = found;
  }
  const slugs = Object.keys(hits);
  console.log(`${slugs.length} of ${files.length} bundle(s) touch a Web API the app may not provide`);
  for (const slug of slugs.slice(0, 40)) console.log(`  ${slug}: ${hits[slug].join(", ")}`);
  if (slugs.length > 40) console.log(`  … and ${slugs.length - 40} more`);
}

main();
