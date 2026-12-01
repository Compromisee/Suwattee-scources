/** Finds which catalogue path a site actually lists titles on. */
import { ContentRating } from "@suwatte/toolchain";
import * as madara from "../src/templates/madara/parsers";
import * as mts from "../src/templates/mangathemesia/parsers";

const PATHS = ["/", "/manga/", "/manga/?order=update", "/title/", "/comics/", "/comic/", "/series/", "/webtoon/", "/all/", "/catalogue/", "/?s=a&post_type=wp-manga"];

async function main() {
  const slug = process.argv[2];
  const path = `../src/sources/${slug}/index.ts`;
  const text = await (await import("node:fs/promises")).readFile(new URL(path, import.meta.url), "utf8");
  const base = text.split('baseUrl: "')[1].split('"')[0];
  console.log(slug, base);
  for (const candidate of PATHS) {
    const url = base + candidate;
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" } });
      if (!res.ok) { console.log("  ", res.status, candidate); continue; }
      const html = await res.text();
      const a = (madara.parseListing(html, base, ContentRating.MATURE) || []).length;
      const b = (mts.parseListing(html, base, ContentRating.MATURE) || []).length;
      console.log("  ", res.status, candidate, "madara:", a, "mts:", b);
    } catch (error) {
      console.log("   err", candidate, String(error).slice(0, 40));
    }
  }
}
main();
