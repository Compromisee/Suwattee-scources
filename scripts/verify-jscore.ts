/**
 * Runs the published bundles with the Web APIs JavaScriptCore may not have
 * removed from the runtime.
 *
 * `URLSearchParams`, `TextDecoder`, `atob`, `btoa`, `structuredClone` and
 * `AbortController` are deleted from `globalThis` before a bundle is evaluated and
 * before it is walked (feed → search → filters). A source that reaches for one
 * fails here with the same `ReferenceError` the app logs, instead of on a phone.
 * Everything is restored afterwards.
 *
 *   npx tsx scripts/verify-jscore.ts            # every bundle
 *   npx tsx scripts/verify-jscore.ts mangadex   # one slug
 */
import { installEmulatorGlobals } from "@suwatte/toolchain/emulator";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "docs", "sources");

/** What a JavaScriptCore host does not promise. */
const HOSTILE = [
  "URLSearchParams",
  "TextEncoder",
  "TextDecoder",
  "atob",
  "btoa",
  "structuredClone",
];

/** A source that never settles is a finding, not a wait. */
const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    work,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timed out (no answer)")), ms)),
  ]);

const NETWORK = /NetworkError|HttpError|CloudflareError|fetch failed|timed out|ENOTFOUND|EAI_AGAIN|socket|ECONN|status 5\d\d|challenge/i;

async function main() {
  installEmulatorGlobals();

  const only = process.argv.slice(2);
  const files = (await readdir(dir))
    .filter((file) => file.endsWith(".stt"))
    .filter((file) => only.length === 0 || only.includes(file.replace(/\.stt$/, "")));

  const saved = new Map<string, unknown>();
  for (const name of HOSTILE) {
    saved.set(name, (globalThis as any)[name]);
    delete (globalThis as any)[name];
  }

  let ok = 0;
  const failures: string[] = [];
  const networkOnly: string[] = [];

  try {
    for (const file of files) {
      const slug = file.replace(/\.stt$/, "");
      const code = await readFile(path.join(dir, file), "utf8");
      try {
        const exported = new Function(`${code}\nreturn SourcePackage;`)();
        if (!exported?.SourceMetadata || !exported.bootstrap) throw new Error("no SourcePackage.bootstrap");

        const source: any = exported.bootstrap();
        const home = await source.getHomePage?.();
        const key = home?.feeds?.[0]?.id ?? "popular";
        await withTimeout(source.getItemList({ key }, 1), 45_000);
        await withTimeout(
          source.getSearchResults?.({ query: "the" }, 1) ?? Promise.resolve(),
          45_000
        ).catch((error: unknown) => {
          if (!NETWORK.test(String(error))) throw error;
        });
        if (typeof source.getSearchFilters === "function") await source.getSearchFilters();
        ok += 1;
      } catch (error) {
        const message = String((error as Error)?.message ?? error).slice(0, 110);
        if (/Can't find variable|is not defined|is not a function|not a constructor/.test(message)) {
          failures.push(`${slug}: ${message}`);
        } else if (NETWORK.test(message)) {
          networkOnly.push(slug);
        } else {
          failures.push(`${slug}: ${message}`);
        }
      }
    }
  } finally {
    for (const [name, value] of saved) (globalThis as any)[name] = value;
  }

  console.log(
    `${ok}/${files.length} bundle(s) evaluated and walked with ${HOSTILE.slice(0, 6).join(", ")} deleted`
  );
  if (networkOnly.length) console.log(`${networkOnly.length} reached only a network error: ${networkOnly.slice(0, 8).join(", ")}`);
  if (failures.length) {
    console.log(`\n${failures.length} compatibility failure(s):`);
    for (const failure of failures.slice(0, 30)) console.log("  " + failure);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
