# Workspace status

Last updated by an agent run on 2026-11-08. This file is for whoever picks the
project up next; `README.md` is the public documentation.

## Size / budget

| path | size | files | tracked? |
| --- | --- | --- | --- |
| whole project (no `node_modules`) | **29 MB** | 1,093 | — |
| `docs/` | 19 MB | 700 | shell + published bundles (git-ignored) |
| `docs/sources/` (generated) | 12 MB | 34 `.stt` + 34 `.json` — exactly the published set | no — `npm run build` rewrites it |
| `docs/assets/` | 1.8 MB | 176 | yes |
| `node_modules/` | — | — | no |
| `screenshots/` | 15 PNGs | — | no |

Budget is 128 MB / 10,000 files. The only large thing is the generated bundle
folder; `dist/` is deleted after a build (CI rebuilds it) so it never counts twice.

## Scope: Compromisee's sources only

The published list, the page and the bundles are **34 sources** — the ones whose
cards credit a Compromisee repo (two of them, HentaiEnvy and Manga District, are
listed in Compromisee's `hidden-sources.json`). The other 133 stay in `src/`
(buildable, not published). Enforced in `scripts/assemble-site.mjs`, `scripts/publish-bundles.mjs`
and `web/catalog.js`.

## This session: seven new sources + a custom Weeb Central layout

The list grew from 27 to **34 published sources**. The two the request named
(`comix`, `kagane`) were already written but unpublished; the other five are new
this session — **non-NSFW:** Weeb Central (layout rework; already published),
MangaTaro, Akaza Scans · **NSFW:** Drake Scans, Arena Scans, King of Shojo. Three of
the new directories talk to JSON APIs rather than markup.

| source | kind | what was done | state |
| --- | --- | --- | --- |
| **Weeb Central** | non-NSFW | bespoke home layout: composed page (Hot This Week hero, Latest Updates rail, Browse grid) plus the sort feeds as tabs; **chapter lists fixed** (see below) | live |
| **MangaTaro** | non-NSFW | new source: `POST /wp-json/manga/v1/load` catalogue, signed `/auth/manga-chapters`, `/auth/chapter-content` reader | live |
| **Akaza Scans** | non-NSFW | new source (MangaThemesia template) | live |
| **Arena Scans** | NSFW | new source (MangaThemesia template) | live |
| **King of Shojo** | NSFW | new source (MangaThemesia template) | live |
| **Drake Scans** (drakecomic) | NSFW | new source: `/api/series` catalogue, title-payload chapter rows, reader page manifest | live |
| **ComiX** | NSFW | now published; chapter tab shows the detail payload's latest chapter | partial |
| **Kagane** | NSFW | now published; mirrors reordered so the live host is tried first | cloudflare |

### Weeb Central: the chapter list actually works now

The previous note ("the show-all endpoint 307s to `/404`") was half right: it does
for `/series/{ulid}/{Slug}/full-chapter-list`, which is the URL the title page links.
The **slug-less** `/series/{ulid}/full-chapter-list` answers with the complete list —
371 chapters for Blue Lock, numbered 1→370. `getChapters` now calls that first, strips
the slug, and only falls back to the title page's recent list if it is refused. The
Home tab is a composed page (`getItemPage` + `getPageSectionItems`) reading the site's
own Hot rail (title-only markup, so the covers are fetched from each title page),
the `/latest-updates/<n>` rail and `/search/data`.

### MangaTaro: a signed endpoint, solved natively

Every list on the site is drawn by JavaScript. The reader and the chapter list sit
behind `/auth/manga-chapters`, which is signed with
`md5(ts + "mng_ch_" + UTC hour)[:16]` — the theme's own token, computed in-page.
Suwatte's v5 `Crypto.md5` is the same MD5, so the list is fetched rather than
guessed: Dandadan returns 256 chapters, 1→254 ascending, and its reader 65 pages
(19 for the chapter tried through the app path). The token is verified live and the
title page's anchors remain as a fallback.

### Drake Scans: chapter rows from the payload, pages from the reader

`/api/series` has no per-title route and only carries chapters for a batch's first
entries, so the title page's server payload is the source of truth: it embeds every
row (`{"id":"drake-c-<id>","number":<n>,"title":…}`) and the overview object
(genres, status, type, `chapterCount`). The site caps that payload at 100 rows and
does not paginate it server-side, so a 327-chapter title lists its first 100;
`chapterCount` is recorded in the status note rather than papered over. Page images
come from the reader page, which carries one `imageUrl` per page in order.

### ComiX and Kagane: what is and is not verifiable here

- **ComiX** answers `/api/v1/manga/<hid>/chapters` with `403 missing_token`; the
  token is minted by its obfuscated client script (`secure-*.js`), which cannot be
  run from a source. Catalogue, title details (493-char summary, cover, genres),
  search and the latest-chapter entry are verified; the chapter tab shows
  `Latest: Chapter N` from the detail payload instead of an empty list.
- **Kagane** has no mirror that answers curl: `kagane.si` no longer resolves,
  `.cx`/`.net` 301 to `kagane.moe`, and `.moe` returns the Cloudflare challenge.
  Mirror order is now `.cx` → `.net` → `.moe` → `.si` so the first answering host
  wins, and `cloudflareResolutionURL` hands the challenge to the app. Marked
  **Needs verification**: everything past the challenge is the ported `/api/v2`
  flow, untouched.

## This session (part three): three more sources — MangaK, HentaiNexus, OniSaga

The list went from 34 to **37 published sources**. Each was researched against the
site itself before a line was written; the notes below say what is verified and
what is not.

| source | kind | what it is | state |
| --- | --- | --- | --- |
| **MangaK** (`mangak`) | non-NSFW | Next.js reader; all data read from `/_next/data/<buildId>/…` plus its own API | live |
| **HentaiNexus** (`hentainexus`) | NSFW | FAKKU-style doujinshi library; one work = one chapter; encrypted reader blob | live |
| **OniSaga** (`onisaga`) | non-NSFW | 53,500-work aggregator, 24 languages, behind Cloudflare | needs verification |

### MangaK — the data is already JSON

Every screen is also served at `/_next/data/<buildId>/<route>.json`; `buildId`
rotates per deploy, so it is read once from a page and re-read if a route 404s.
Chapters come from the site's own API (`api.mangak.io/titles/<id>/chapters`),
because the title payload only carries the newest 50 — one title went from 50 to
**130 chapters, 1→130**, once the API route was used. Reader pages come from the
chapter payload (`initialChapter.images`), which held all **158** pages of one
chapter; the API's `/images` route only returns a 3-page preview, so it is a
fallback. Genres (72) and tags come from the site's directories; its tag names are
free text, so only names that read as tags are offered.

### HentaiNexus — the reader cipher, ported and checked

`/read/<id>` ships `initReader("<base64>")`. The base64 is a ciphertext, not JSON:
hostname XOR on the first 20 bytes, a 64-byte key stream, a CRC-like walk that
picks one of eight primes, then a modified RC4. `decryptReader()` is a direct port
of that scheme, cross-checked against keiyoushi's published `en/hentainexus`
(Apache-2.0 — the description, not the code). Verified on a live page: 167 entries
out, 167 image URLs. Tags are the site's own directory — **229 names**.

### OniSaga — publishable, but not verifiable from here

The site's structure and vocabulary are documented (31 genres, 59 themes, type,
format, status, demographic, content rating, 24 languages) and the source is built
against them, including the 18+ form POST the site's own button performs. But
every request from the build sandbox meets Cloudflare's interstitial (HTTP 403),
so the parsers have never seen a live response. It is published as **needs
verification**, sets `cloudflareResolutionURL`, and raises `CloudflareError` so the
app opens the check instead of showing a parse failure. Its home feeds are six
views of `/browse`, which is where the site's own "See all" links point.

## This session (part two): ElfToon, per-source tags, chapter ranges

Three things the request named, and what each one cost to make true.

### 1. ElfToon: bespoke layout + the full chapter list

| what | before | now |
| --- | --- | --- |
| chapter list | 100 (page one only) | **148** for `infinite-evolution-from-zero` (1→148), **136** for `after-the-school-belle-dumped-me-i-became-a-martial-arts-god`; 13 for a 13-chapter title |
| home tab | the stock sort feeds | composed page: Trending Now (hero), Most Popular, Latest Updates, Top Rated (grid) + the same four as tabs |

Chapters: the site paginates rows (`?page=N`, 100 a page) and renders page 2 *without*
describing its rows in the Next.js flight payload, so `paginatedChapters: true` on the
config makes the template walk the pages, reading each page's `/chapter/<n>` anchors as
well as its payload rows. It stops on the `chapterCount` the site publishes, a page with
no new numbers, or 25 pages — a short title still costs one request. Chapter numbers are
never assumed to run 1..N (one title returns 163→245), so nothing is sliced by position.

Home: `/api/series?page&limit&sort&q&genre&status&type` is the site's own catalogue API.
It only offers `popular`, `latest`, `rating`, `trending` — those four, nothing invented.

### 2. Tags are each site's own, not one shared list

The root cause was `MADARA_GENRES`, a hardcoded 38-item fallback in the MangaThemesia
template that was also used by the Madara template. 16 published sources were being
served exactly it, so the tag directory looked standardised because it *was*.

- `parseGenreOptions` in both templates now reads genre links (`/genre/`, `/genres/`,
  `/manga-genre/`, `/webtoon-genre/`, `/latest/<tag>`), Next.js payload genre objects,
  and Madara's `input[name='genre[]']` checkboxes; it strips count badges (`Action2443`).
- `cachedGenres()` is now **awaited**, not filled in the background. The old background
  fill raced the caller, which is why `fetch-tags.ts` sometimes recorded the fallback.
- The fallback only applies when a site's home page, `/genres`, `/genre` (MangaThemesia)
  or its search page (Madara) all fail to list anything.
- Result: **32 distinct tag vocabularies across 34 sources**; the largest remaining group
  is 3 (madarascans, manhwatop, writerscans — their markup carries no genre menu at all,
  so they keep the documented fallback; manhwatop answers 403 from this sandbox).
  `mangadistrict` was returning an empty genre picker (it called the now-async helper
  without awaiting it) — fixed, it reports its own 104 tags.

The page now has a **“listed by” switch** next to the tag directory: `every source`
(the union, 352 tags across 32 vocabularies) or one source at a time, showing that
source's own names and count. The union is a view, never a claim that the names agree.

### 3. Chapter min/max range

The inputs existed but silently dropped every source without a measured count. Now:

- A source with a measured count is filtered on it; **a source with no measurement stays
  visible** and the note says how many, so the filter never hides a source the build
  simply could not count.
- New **“counted only”** checkbox switches to the strict view (measured sources only).
- The note reports the range and the tally as you type:
  `9 of 30 counted sources report ≤ 50 · 4 uncounted stay visible`,
  `0 of 30 counted sources report 40–60 · 4 uncounted stay visible`.
- Measured by the build's own `getChapters` walk on the first three titles of each of a
  source's feeds (`scripts/publish-bundles.mjs`), so the numbers are real requests.

### Gate after these changes

`npm run build` → 34/34 home previews; `npx tsc --noEmit` clean;
`npx tsx scripts/conformance.ts --published` → **34 sources, 0 errors, 0 warnings**;
`bash build.sh` → 34 sources / 34 previews / 32 logos / 5 language lists;
`node scripts/page-check.mjs` → `errors: []`, `tagScopeChoices 35`, `chapterOnlyToggle 1`;
`verify-published.ts` → 34/34 install from `<base>/sources/<path>.stt` and evaluate.

## Where things stand

- **37 published sources**, all with a 256px RGB icon.
- **Filters (top of the page):** search, status, kind, type, language, feature,
  chapter `min`/`max` range + **counted only**, a searchable tag directory with
  **match all/any** and a **listed-by** switch (one source's vocabulary at a time), 18+.
  Tag vocabulary comes from each source's own `getSearchFilters()`
  (`scripts/fetch-tags.ts`); chapter counts from the build's `getChapters` walk.
- **Icons:** `scripts/make-icons.py` — real logo where it reads at 40pt, else the
  letter mark; always 256px 8-bit RGB, cropped and filled.
- **Conformance:** the gate now runs over the **published** set
  (`tsx scripts/conformance.ts --published`): `34 of 167`, `0 error(s),
  0 warning(s)`. It writes its verdict to `docs/conformance.json`, because
  `dist/` is deleted after a build; the page reads it from there, so the spec
  band shows real results instead of `spec gate not run`. `--all` scope is still
  available as `npm run conformance:all`.
- **Install contract:** save the folder (`…/<repo>/`), app fetches
  `sources.json` → `sources/<path>.stt` → `assets/<thumbnail>`. One file per source.
- **Runtime compatibility:** `npm run audit:globals` → `0 of 164` bundles touch a
  Web API JavaScriptCore lacks; `npm run verify:jscore` → 152/164 pass with those
  globals deleted, the other 12 are Cloudflare/login walls.
- **Home pages:** composed `{ page }` feed on both templates, plus `mangadex`,
  `madaradex`, `lnori` — `getItemPage()` sections filled by
  `getPageSectionItems()`. Bergelmir's published bundles are the reference for the
  shape; see README "The home screen, and where it came from".
- **Page:** phone preview plays back each source's captured home feed
  (25/27 answered with rows), hairline ticker of real source names, 7-row spec
  band with live verdicts, cards filed into language shelves.
- **Screenshots:** `screenshots/` was regenerated in headless Chromium
  (Playwright + `playwright install-deps`) — the jsdom-only check could not see
  layout, and the browser pass found two real bugs: cards stuck invisible at
  `opacity: 0` (shelved cards were never handed to the IntersectionObserver) and
  the hero ticker sliding under its own label. Both fixed, both now gated in
  `scripts/page-check.mjs` (`watchedCards`, `tickerWindow`).

## Building / launching without npm

```bash
./build.sh          # inlines web/ into docs/index.html, rewrites docs/lang/<code>/
./build.sh --serve  # …plus http://localhost:8000 serving docs/
```

bash + python3 only. Compiling `src/` → `.stt` still needs `npm run build` (Suwatte
toolchain); the page and the lists never do.

## Language groups

- **Page:** catalogue shelved by language (English 77, Thai 31, Indonesian 20,
  Turkish 13, Spanish 12, Arabic 3, Portuguese (BR) 3, French 2, Italian 1,
  Japanese 1, Vietnamese 1), each shelf folding after 12 cards with its own
  "show more", plus a language chip row and a "Language groups" panel with a
  one-tap install per language.
- **App:** a list has no grouping field (`RunnerList = { listName, runners }`), so
  each language is published as its own list at `docs/lang/<code>/`. Add
  `…/lang/en/` and the app holds an English list. 11 folders, all verified by
  `verify:published` (`language lists: 1/1 resolve and carry only their own
  language`).

## Commands

```bash
npm install
npm run build            # ~13 min: build → minify → publish → capture previews → gate → assemble
npm run audit:globals
npm run verify:jscore
npm run verify:home -- mangadex
npm run serve            # http://localhost:4173, serves docs/
./build.sh --serve       # the same, with no npm or Node
npm run verify:published # in another shell, against npm run serve
npm run check:page       # renders docs/index.html in jsdom, prints what it built
```

`npm run build` compiles all sources (`suwatte build`) and then fails the
conformance gate for the 138 sources that are deliberately not published — that
line is expected in this scope; `node scripts/publish-bundles.mjs` prints
`Published 27 bundle(s)` and `Home previews: 27/27 source(s) answered their own
home feed`.
`node scripts/publish-bundles.mjs --previews-only` re-walks the published bundles
and rewrites their home previews without touching the bundles (~24 min).

Last verified against a local server over `docs/`: `27 entries, 27 installed`,
`icons: 27/27 resolve as PNGs, 256px, 8-bit RGB`,
`language lists: 5/5 resolve and carry only their own language` (en, es, ja, ko, ru
— the extra four exist because HentaiEnvy also publishes in those languages).

## Fixed this session (chapter lists, titles, covers, summaries)

Four reported faults, all reproduced in the emulator first, then fixed:

| source | symptom | cause |
| --- | --- | --- |
| **BaeToon** | random, partial chapter list; no description | It is a Next.js app. The rendered rows are a 20-item slice with one row *per source* ("C. 153" on comix, the same chapter on kingofshojo), so `C. 153` was read as chapter 153. The full list (Serena: 183) and the synopsis are in the React payload. |
| **MadaraDex** | every title "18+NSFW"; cover became a placeholder; 80 chapters for every title | The card's anchor wraps the `18+`/NSFW badges, so its text was the badge. `og:image` is `cropped-logo.png`, so the real cover (in the page rail) was skipped. The chapter list is paginated 80/page; page 1 was the only one read. |
| **WebtoonClub** | chapters 1, 2107, 397, 4103 | The rendered chips run link text and the row's date together ("Latest · Ch. 5" + "4d ago"). The real list is JSON at `/api/comics/<id>/chapters`. |
| **Manga District / others** | — | Unaffected; its chapters already sorted. |

The sweep that followed found three more ordering bugs in the same list, all
fixed: `chikari` sorted descending, `elftoon` reversed an already-ascending list,
`mangadass` picked up other titles' chapter links from the page, and `mangadex`
interleaved same-number scanlations. All 27 published sources now return a
chapter list that is ordered by chapter number (`scripts/tmp-wide.ts` walk,
`unsorted: none`).

## Open items

- `manhwatop` and `toonkotsu` return no home rows from this sandbox because their
  upstream blocks it. The app may well load them; the page says `25/27 answered
  their home feed in this build` rather than pretending.
- Sources behind Cloudflare are marked *Needs verification* on the page; the
  source sets `cloudflareResolutionURL` and raises `CloudflareError` so the app
  hands the check to the reader instead of failing silently.
- Covers are not shown on the page: source CDNs send no CORS headers and a static
  page cannot proxy them. Titles and section names only.
- Playwright is unavailable in this sandbox (`libatk`), so page checks run in
  jsdom (`npm run check:page`).
