/**
 * Fixture checks for the ManhwaRead parsers.
 *
 * The live site answers every datacenter IP with a Cloudflare challenge, so the
 * selectors are exercised against fixtures that reproduce the documented markup
 * (keiyoushi/extensions-source `en/manhwaread`) and the reader's `chapterData`
 * payload shape.
 *
 *   npx tsx scripts/manhwaread-check.ts
 */
import {
  hasNextPage,
  parseChapterPages,
  parseChapters,
  parseContent,
  parseListing,
} from "../src/sources/manhwaread/parsers";
import { readLiveOptions } from "../src/sources/manhwaread/filters";
import { base64ToBytes, decodeBase64, parseDate } from "../src/sources/manhwaread/utils";

const BASE = "https://manhwaread.com";
let failures = 0;

function check(name: string, condition: boolean, detail = "") {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

// ------------------------------------------------------------------ listing --
const listing = `
<div class="main-container">
  <div class="manga-item">
    <a class="manga-item__link" href="https://manhwaread.com/manhwa/queen-bee/" title="Queen Bee">Queen Bee</a>
    <div class="manga-item__img"><img data-src="https://mancover.xyz/cover/queen-bee.webp" src="/placeholder.png"></div>
  </div>
  <div class="manga-item">
    <a class="manga-item__link" href="/manhwa/secret-class/">Secret Class</a>
    <div class="manga-item__img"><img src="https://mancover.xyz/cover/secret-class.webp"></div>
  </div>
  <div class="manga-item">
    <a class="manga-item__link" href="/manhwa/queen-bee/">Queen Bee</a>
  </div>
</div>
<div class="wp-pagenavi"><a class="last" href="/page/7/">7</a></div>`;

console.log("listing");
const items = parseListing(listing, BASE);
check("two unique cards", items.length === 2, JSON.stringify(items.map((i) => i.id)));
check("slug as id", items[0]?.id === "queen-bee");
check("title from link", items[0]?.title === "Queen Bee", items[0]?.title);
check("lazy cover preferred", items[0]?.coverImage === "https://mancover.xyz/cover/queen-bee.webp");
check("relative href made absolute", items[1]?.webUrl === `${BASE}/manhwa/secret-class/`, items[1]?.webUrl);
check("next page while pager is ahead", hasNextPage(listing, 1) === true);
check("no next page on the last page", hasNextPage(listing, 7) === false);

// ------------------------------------------------------------------ details --
const detail = `
<html><head><meta property="og:image" content="https://mancover.xyz/cover/queen-bee.webp"></head>
<body>
<div id="mangaSummary">
  <div class="manga-titles">
    <h1>Queen Bee</h1>
    <h2>The Landlord's Little Girl | The Landlord's Daughter | 집주인 딸내미</h2>
  </div>
  <div class="manga-status" data-status="completed"><span>Completed</span></div>
  <div class="manga-genres"><a href="/tag/drama">Drama</a><a href="/tag/romance">Romance</a></div>
  <div class="row"><span class="text-primary">Author:</span>
    <div class="flex"><a href="/author/benpeu"><span>Benpeu</span></a></div>
  </div>
  <div class="row"><span class="text-primary">Artist:</span>
    <div class="flex"><a href="/artist/queen"><span>Queen Studio</span></a></div>
  </div>
  <div class="row"><span class="text-primary">Publisher:</span>
    <div class="flex"><a href="/publisher/anytoon"><span>Anytoon</span></a></div>
  </div>
  <div class="row"><span class="text-primary">Tags:</span>
    <div class="flex"><a href="/tag/age-gap"><span>Age Gap</span></a><a href="/tag/drama"><span>Drama</span></a></div>
  </div>
  <div id="mangaRating"><span class="rating__current">4.5</span><span class="rating__count">(1200)</span></div>
  <i class="fa fa-eye"></i><span>1,234,567</span>
  <i class="fa fa-comments"></i><span>88</span>
</div>
<div id="mangaDesc"><div class="manga-desc__content"><p>A landlord's daughter.</p><p>Second line.</p></div></div>
<div id="chaptersList">
  <a class="chapter-item" href="/manhwa/queen-bee/chapter-345-the-end/">
    <span class="chapter-item__name">Chapter 345 - The End</span>
    <span class="chapter-item__date">14/01/2025</span>
  </a>
  <a class="chapter-item" href="/manhwa/queen-bee/chapter-1/">
    <span class="chapter-item__name">Chapter 1</span>
    <span class="chapter-item__date">01/03/2024</span>
  </a>
</div>
</body></html>`;

console.log("details");
const content = parseContent(detail, "queen-bee", BASE);
check("title", content.title === "Queen Bee", content.title);
check("alt titles split", content.additionalTitles.length === 3, JSON.stringify(content.additionalTitles));
check("status completed", content.status === 2, String(content.status));
check("genres + tags merged", content.genres.length === 3, JSON.stringify(content.genres.map((g) => g.title)));
check("author credit", content.credits.some((c) => c.name === "Benpeu" && c.role === "Story"));
check("artist credit", content.credits.some((c) => c.name === "Queen Studio" && c.role === "Art"));
check("summary text", content.summary.includes("landlord's daughter"), content.summary.slice(0, 60));
check("rating in summary", content.summary.includes("Rating: 4.5"), content.summary.slice(0, 40));
check("cover from og:image", content.coverImage.includes("queen-bee.webp"));

const seeds = parseChapters(detail, "queen-bee", BASE);
check("chapter count", seeds.length === 2, String(seeds.length));
check("chapter number", seeds[0]?.number === 345, String(seeds[0]?.number));
check("chapter date", seeds[0]?.date?.getFullYear() === 2025);
check("chapter order kept", seeds[1]?.number === 1);

// ------------------------------------------------------------------- reader --
const pages = ["001.jpg", "002.jpg", "003.jpg"].map((src) => ({ src }));
const encoded = Buffer.from(JSON.stringify(pages), "utf8").toString("base64");
const chapterHtml = `<html><body><script>
  var chapterData = {"data":"${encoded}","base":"https://cdn.manhwaread.com/manga/queen-bee/chapter-1"};
  var somethingElse = {"a":1};
</script></body></html>`;

console.log("reader");
const urls = parseChapterPages(chapterHtml);
check("three pages", urls.length === 3, JSON.stringify(urls));
check("page url shape", urls[0] === "https://cdn.manhwaread.com/manga/queen-bee/chapter-1/001.jpg", urls[0]);
check("no pages without payload", parseChapterPages("<html>nope</html>").length === 0);

console.log("base64");
check("round trips ascii", decodeBase64(Buffer.from("hello world", "utf8").toString("base64")) === "hello world");
check(
  "round trips utf-8",
  decodeBase64(Buffer.from("새엄마의 친구들 — ok", "utf8").toString("base64")) === "새엄마의 친구들 — ok"
);
check("byte count", base64ToBytes(Buffer.from("abc").toString("base64")).length === 3);

console.log("dates");
check("d/M/yyyy", parseDate("14/01/2025")?.getMonth() === 0);
check("relative label ignored", parseDate("3w") === undefined);

// ------------------------------------------------------------------ filters --
const form = `
<form>
  <label for="g-650">Action</label><input id="g-650" type="checkbox" name="genres[]" value="650">
  <label for="g-531">Hentai</label><input id="g-531" type="checkbox" name="genres[]" value="531">
  <select name="publishers[]"><option value="1770">Anytoon</option><option value="1116">Bomtoon</option></select>
  <input type="checkbox" name="including[]" value="561"><span>Age Gap</span>
  <input type="checkbox" name="excluding[]" value="855"><span>Ahegao</span>
  <input type="checkbox" name="artists[]" value="2412"><span>|FUYI</span>
</form>`;

console.log("filters");
const live = readLiveOptions(form);
check("live form detected", live.live === true);
check("genres read", live.genres.slice(0, 2).map((g) => g.title).join("|") === "Action|Hentai", JSON.stringify(live.genres.slice(0, 2)));
check("publishers from select", live.publishers[0]?.title === "Anytoon", JSON.stringify(live.publishers[0]));
check("tags include + exclude merged", live.tags.some((t) => t.id === "561") && live.tags.some((t) => t.id === "855"));
check("no tag counts leaking into labels", live.tags.every((t) => !/\d{2,}$/.test(t.title)), JSON.stringify(live.tags.slice(0, 3)));
check("artists read", live.artists[0]?.id === "2412");
check("fallback when the form is missing", readLiveOptions("").live === false);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
