/**
 * Checks keyword search + one genre filter on a source, through the emulator.
 *
 *   npx tsx scripts/search-check.ts akazascans shadow
 */
import { emulateSourceEntry } from "@suwatte/toolchain/emulator";

const slug = process.argv[2] ?? "akazascans";
const query = process.argv[3] ?? "shadow";

async function main() {
  const keepAlive = setInterval(() => undefined, 1000);
  const mod = await import(`../src/sources/${slug}/index`);
  const source: any = emulateSourceEntry(mod);

  const search = await source.getSearchResults({ query }, 1);
  console.log(`${slug} search "${query}": ${search.items.length}`);
  console.log(" ", search.items.slice(0, 4).map((item: any) => item.title).join(" | "));

  const genre = await source.getSearchResults({ filters: { genres: { include: ["action"] } } }, 1);
  console.log(`${slug} genre=action: ${genre.items.length}`);
  console.log(" ", genre.items.slice(0, 3).map((item: any) => item.title).join(" | "));

  clearInterval(keepAlive);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
