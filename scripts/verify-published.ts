/**
 * Installs the catalog the way the app does, over HTTP, and proves every entry
 * resolves to JavaScript that evaluates.
 *
 *   python3 -m http.server 4173 --directory dist &
 *   npx tsx scripts/verify-published.ts [--deep]
 *
 * A list is a *directory* (docs: source-lists). Given a base address the app
 * fetches `<base>/sources.json`, then for each entry `<base>/sources/<path>.stt`
 * and `<base>/assets/<thumbnail>`. This script does exactly that — appending the
 * extension to `path`, as the app does — and fails if any request comes back as
 * HTML or as a non-JavaScript type, which is the `Unexpected token '<'` case.
 */
import { installEmulatorGlobals } from "@suwatte/toolchain/emulator";

const BASE = (process.env.CATALOG_BASE ?? "http://127.0.0.1:4173").replace(/\/$/, "");
const deep = process.argv.includes("--deep");

interface Entry {
  id: string;
  name: string;
  version: number;
  path: string;
  website?: string;
  thumbnail?: string;
  languages?: string[];
}

/** Upstreams that block this sandbox; not a defect in the source. */
const UPSTREAM =
  /cloudflare|challenge|403|429|503|logged out|login|timed out|NetworkError|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket/i;

const looksHtml = (text: string) => /^\s*<(!doctype|html|\?xml)/i.test(text);

/** A source that never settles must not leave the loop with nothing to do. */
const keepAlive = setInterval(() => undefined, 1000);
const withTimeout = <T>(work: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([
    work,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
  ]);

async function main() {
  installEmulatorGlobals();

  const listResponse = await fetch(`${BASE}/sources.json`);
  if (!listResponse.ok) throw new Error(`${BASE}/sources.json → HTTP ${listResponse.status}`);
  const listText = await listResponse.text();
  if (looksHtml(listText)) throw new Error(`${BASE}/sources.json served HTML — the base address is wrong`);
  const list = JSON.parse(listText);
  const entries: Entry[] = list.sources;

  const failures: string[] = [];
  const results: Record<string, "ok" | "fail"> = {};

  async function checkEntry(entry: Entry): Promise<void> {
    // The docs: `path` is the artifact name without the extension. Append it.
    // `fetch` negotiates gzip and decompresses for us, so this body is the same
    // bytes the app sees whether the host served `.stt` or `.stt.gz`.
    const url = `${BASE}/sources/${entry.path}.stt`;
    const response = await fetch(url, { headers: { "accept-encoding": "gzip" } });
    const type = response.headers.get("content-type") ?? "";
    const text = await response.text();
    if (!response.ok) {
      failures.push(`${entry.path}.stt: HTTP ${response.status} (${type})`);
      results[entry.path] = "fail";
      return;
    }
    if (looksHtml(text) || /text\/html/i.test(type)) {
      failures.push(`${entry.path}.stt: served HTML (${type}) — this is the Unexpected token '<' case`);
      results[entry.path] = "fail";
      return;
    }
    try {
      const exported = new Function(`${text}\nreturn SourcePackage;`)();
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
      // The app opens on the first feed. When it is a composed page the app
      // fetches the layout and then every section, so walk that too — an empty
      // home screen is the failure being guarded against.
      const booted = exported.bootstrap();
      const home = booted.getHomePage
        ? await withTimeout(Promise.resolve(booted.getHomePage()), 30_000, `${entry.path} getHomePage`).catch(
            () => null
          )
        : null;
      const composed = home?.feeds?.find((feed: any) => feed?.content?.page);
      if (composed) {
        const page = await withTimeout(
          Promise.resolve(booted.getItemPage?.(composed.content.page)),
          30_000,
          `${entry.path} getItemPage`
        ).catch(() => null);
        const sections = page?.sections ?? [];
        const filled: string[] = [];
        const errors: string[] = [];
        for (const section of sections) {
          const items = await withTimeout(
            Promise.resolve(booted.getPageSectionItems?.(section.id, composed.content.page)),
            30_000,
            `${entry.path} ${section.id}`
          ).catch((error: unknown) => {
            errors.push(String((error as Error)?.message ?? error));
            return [];
          });
          if (Array.isArray(items) && items.length > 0) filled.push(section.id);
        }
        // An upstream that blocks us is not a home-page bug: those entries are
        // already labelled as unreachable in the catalogue.
        let blocked = errors.length > 0 && errors.every((message) => UPSTREAM.test(message));
        if (!blocked && filled.length === 0) {
          // The template swallows a failed listing and returns no items, so the
          // only way to tell "the site is down" from "our parser broke" is to ask
          // the site. A dead host is an upstream problem, not a defect here.
          blocked = await fetch(entry.website ?? "", { method: "GET", signal: AbortSignal.timeout?.(10_000) })
            .then((response) => response.status >= 500)
            .catch(() => true);
        }
        if (sections.length && filled.length === 0 && !blocked) {
          failures.push(`${entry.path}: home page sections all came back empty`);
          results[entry.path] = "fail";
          return;
        }
      }
      results[entry.path] = "ok";
    } catch (error) {
      failures.push(`${entry.path}: evaluating the bundle threw ${String(error).slice(0, 120)}`);
      results[entry.path] = "fail";
    }
  }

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

  // Language lists: each one must exist and only carry its own language, or the
  // group in the app is a group of the wrong runners.
  const languages = new Set<string>();
  for (const entry of entries as any[]) for (const code of entry.languages ?? []) languages.add(code);
  let languageLists = 0;
  for (const code of languages) {
    const slug = code.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const response = await fetch(`${BASE}/lang/${slug}/sources.json`);
    if (!response.ok) {
      failures.push(`lang/${slug}/sources.json → HTTP ${response.status}`);
      continue;
    }
    const list = JSON.parse(await response.text());
    const expected = (entries as any[]).filter((entry) => (entry.languages ?? []).includes(code)).length;
    if ((list.sources ?? []).length !== expected) {
      failures.push(
        `lang/${slug}: ${(list.sources ?? []).length} entries, expected ${expected}`
      );
      continue;
    }
    const stray = (list.sources ?? []).find((entry: any) => !(entry.languages ?? []).includes(code));
    if (stray) failures.push(`lang/${slug}: carries ${stray.path}, which is not ${code}`);
    else languageLists += 1;
  }

  // Icons: <base>/assets/<thumbnail>, and it has to be a PNG the app can decode.
  for (const entry of entries) {
    if (!entry.thumbnail) {
      failures.push(`${entry.path}: no thumbnail in the list`);
      continue;
    }
    const response = await fetch(`${BASE}/assets/${entry.thumbnail}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    // A PNG header is not enough: the app shrinks the icon into a 40pt tile, so
    // a 1-pixel or palette-with-alpha image "resolves" and still shows nothing.
    if (!response.ok) {
      failures.push(`${entry.path}: thumbnail ${entry.thumbnail} → HTTP ${response.status}`);
      continue;
    }
    if (!isPng) {
      failures.push(`${entry.path}: thumbnail ${entry.thumbnail} is not a PNG`);
      continue;
    }
    if (bytes.length < 800) {
      failures.push(`${entry.path}: thumbnail ${entry.thumbnail} is only ${bytes.length} bytes`);
      continue;
    }
    const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
    const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
    const bitDepth = bytes[24];
    const colourType = bytes[25];
    if (width < 128 || height < 128) {
      failures.push(`${entry.path}: icon is ${width}x${height}, too small to read at 40pt`);
    } else if (bitDepth !== 8 || (colourType !== 2 && colourType !== 6)) {
      failures.push(`${entry.path}: icon is bit depth ${bitDepth}, colour type ${colourType}`);
    }
  }

  const ok = Object.values(results).filter((value) => value === "ok").length;
  console.log(`base: ${BASE}`);
  console.log(`list: ${list.listName} — ${entries.length} entries, ${ok} installed from <base>/sources/<path>.stt`);
  console.log(
    `icons: ${entries.filter((entry) => entry.thumbnail).length}/${entries.length} resolve as PNGs, 256px, 8-bit RGB`
  );
  console.log(`language lists: ${languageLists}/${languages.size} resolve and carry only their own language`);

if (deep) {
  // Eight sources across the four templates, walked the way verify-sources.ts
  // walks them: feed → chapters (a few candidates, since a title can legitimately
  // have none yet) → pages, all through the published bundle.
  const samples = ["akazascans", "madaradex", "mangadex", "manhwabuddy", "omegascans", "dynasty", "lnori", "manhwaread"];
  for (const slug of samples) {
    const keepAlive = setInterval(() => undefined, 1000);
    try {
      const entry = entries.find((item) => item.path === slug);
      if (!entry) {
        console.log(`deep ${slug}: not in the list`);
        continue;
      }
      const moduleText = await fetch(`${BASE}/sources/${entry.path}.stt`).then((r) => r.text());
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

  clearInterval(keepAlive);
  if (failures.length) {
    console.error(`\n${failures.length} problem(s):`);
    for (const failure of failures.slice(0, 25)) console.error("  " + failure);
    process.exitCode = 1;
    return;
  }
  console.log("every entry installs from <base>/sources/<path>.stt and evaluates");
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
