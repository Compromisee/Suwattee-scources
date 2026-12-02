# Suwatte sources + install catalog

A Suwatte **source list** — **Compromisee's Sources** — with **164 sources** built against
[`@suwatte/toolchain`](https://www.npmjs.com/package/@suwatte/toolchain) v1, plus a
self-contained static catalog page where tapping a source opens the Suwatte app.

- **142 of them are template sources** — sites running the WordPress **Madara** or
  **MangaThemesia** theme, driven by two shared templates in `src/templates/`
  (see [Template sources](#template-sources)). A live sweep through the official
  emulator (`npm run verify:sources`) walks every source feed → search → genre →
  series page → chapters → page images: **160 of 164 pass**, 11 of those behind a
  Cloudflare challenge the app resolves through `cloudflareResolutionURL`, and
  5 are labelled *Partial* on the page and in `web/sources.meta.json` because the
  site itself withholds the data (edge 503, sign-in only, or chapters that only
  exist inside the site's own reader). Together they cover **11 languages**:
  English, Thai, Indonesian, Turkish, Spanish, Portuguese, Arabic, French,
  Italian, Japanese, Vietnamese.
- **The list is Compromisee's**: 15 sources here are ports of
  [Compromisee/Inkget-sources](https://github.com/Compromisee/Inkget-sources)
  (MIT) — Dynasty Reader and MangaDex as JSON/HTML readers of their own, and
  Asura Scans, ElfToon, Natomanga, ManhwaBuddy, Manhwa18, XComic, BaeToon,
  WebtoonClub, Writers' Scans, Omega Scans, MangaDass, ManhwaTop, ToonX and
  Manga Read Z on the shared templates. 12 of them are verified end to end;
  ManhwaTop and ToonX sit behind a Cloudflare challenge the app resolves.
  The Inkget index's other sources were already here (Chikari, MangaKatana,
  Weeb Central, Flame Comics, Asura Scans, MadaraDex, Madara Scans, Manga
  District, Manga Read, Pornhwaz, Toonkotsu) and now carry the credit too;
  the rest of that index (MangaDot, WEBTOON, MangaK, plus the gallery sites)
  are not portable to this contract or duplicate an existing source.
- **The original 22** are unchanged below: 3 written for this repository
  (MadaraDex, ComiX, Kagane), 12 imported, 7 ported.
- **12 imported** from [ld3z/suwatte-sources](https://github.com/ld3z/suwatte-sources)
  (GPL-3.0, unmodified): Atsumaru, Atsumaru Novels, **Chikari**, Chikari Novels,
  LNORI, Lunar (Novels), Madokami, Novel Archive, NovelBuddy, NovelFire, Toonkotsu,
  yaoi.me.
- **6 ported** from [Mantton/SuwatteSources](https://github.com/Mantton/SuwatteSources)
  (MIT) runners onto toolchain v1 — the template layer he relies on does not exist
  here, so each one is a fresh implementation against the live site: Asura Scans,
  Flame Comics, MangaKatana, MangaPill, Toonily, Weeb Central.
- **1 more** ported from [keiyoushi/extensions-source](https://github.com/keiyoushi/extensions-source)
  (Apache-2.0): **ManhwaRead** — full tag support, Cloudflare handoff, mirrors.
- **4 more** from Mantton's list are tracked in [Porting queue](#porting-queue).

The template sources were found through, and their base URLs and template
behaviour were cross-checked against,
[keiyoushi/extensions-source](https://github.com/keiyoushi/extensions-source)
(Apache-2.0). No Kotlin code was copied: the parsers here are written against the
themes' own markup. Credits: [Attribution](#attribution).

Because the imported sources are GPL-3.0, **this repository is distributed under
GPL-3.0** (see [`LICENSES/`](LICENSES) and [`NOTICE`](NOTICE)).

```
npm install
npm run build            # dist/ (Cloudflare-style) + docs/ (GitHub Pages)
npm run check            # tsc + the docs conformance gate + the live source sweep
npm run preview          # serve dist/ on http://localhost:4173
```

## How an install resolves (and why `.json` in the address breaks it)

A source list is a **folder**, not a file. Given a base address the app fetches:

```
<address>/sources.json
<address>/sources/<path>.stt
<address>/assets/<thumbnail>
```

So the address to save in Suwatte is

```
https://<owner>.github.io/<repo>/          ← save this
https://<owner>.github.io/<repo>/sources.json   ← not this
```

A saved address ending in `sources.json` makes the app request
`…/sources.json/sources/<path>.stt`, which answers with the 404 page — surfaced as
`SyntaxError: Unexpected token '<'` — and `…/sources.json/assets/…` for icons, which
is why no icons appeared. The page's *Copy list URL* and *Add the list* buttons now
copy the folder, and the address is derived from the page URL (or pinned by
`CATALOG_LIST_URL` in CI), so it is right on any host.

Each artifact is published **once**, under the documented name:

| file | meaning |
| --- | --- |
| `sources/<slug>.stt` | what `<path>.stt` resolves to — the whole minified bundle |

A second copy under the bare `<slug>` was dropped: the app appends `.stt`, and two
identical copies doubled the published folder for nothing (137 MB → 71 MB).
`"use httpclient"` stays inside the first 512 bytes of every file.

`docs/sources/` is **generated and git-ignored** (`npm run build` rewrites it; CI
publishes it). `docs/assets/` is published by the same pass, so a checkout with no
build still installs the list and still shows every icon. Icons are PNG at
`assets/<thumbnail>` for every entry — the imported `.jxl` files stay in `assets/`
for the app but are never named in the list, since neither a browser nor the icon
loader decodes JXL.

`npm run verify:published` does exactly what the app does against a running static
server: fetch `<base>/sources.json`, then for **every** entry fetch
`<base>/sources/<path>.stt`, reject HTML, evaluate the bundle, check
`SourcePackage.SourceMetadata` against the entry, check `bootstrap()`, walk the
home page feed → layout → sections, and check every thumbnail is a PNG. `--deep`
walks eight sources through those published bundles (feed → chapters → pages).

## Why every entry now has a thumbnail

`sources.json` names a `thumbnail` for all 164 entries (it named 22 before), and
`scripts/make-thumbs.py` generates the missing flat letter-marks, so the app never
asks for an asset that is not there.

## The page

Dark by default: near-black paper (`#0b0b0c`), warm off-white ink, one coral
accent. The motion layer (`web/motion.css`, `web/motion.js`) draws rather than
animates:

- the twelve column rules sweep down the page on load (`scaleY`, staggered 40 ms);
- a three-layer line-art drawing in the masthead draws itself with
  `stroke-dashoffset` and drifts with the pointer (parallax, depths 8/16/30 px per
  layer, eased in a `requestAnimationFrame` loop — no scroll listeners on the art);
- section hairlines extend, sections and cards rise as they enter
  (`IntersectionObserver`, cards picked up again after every filter change);
- the coverage ribbon grows its segments into place;
- a hairline in the left gutter tracks reading progress;
- `prefers-reduced-motion: reduce` turns every one of these off and shows the
  drawing finished. Nothing in the motion layer touches the data on the page.

### The home screen, and where it came from

The page opens on a **phone drawn in hairlines, filled with a real home feed**.
It is not a mock-up: during `npm run build`, `scripts/publish-bundles.mjs` boots
each published bundle, calls its own `getHomePage()` (and the first page of each
feed, or the first section of a composed page) and writes
`docs/sources/<slug>.json`. `scripts/assemble-site.mjs` folds those captures into
`window.CATALOG.previews`, so the phone plays back what the source actually
returned over HTTP — 149 of 164 sources answered with rows during the last build;
the rest are the ones their upstreams block (Cloudflare, sign-in) and are labelled
as such.

The technique itself is Bergelmir's — the largest Suwatte list, 113 sources at
`bergelmir.mantton.com`, installed by 83 people per wotaku.wiki. Reading its
published bundles shows the shape it uses for every source: `getHomePage()`
returns a **page feed** (`content: { page }`) plus plain list feeds, and the app
then asks for the **layout** (`getItemPage(key)` → ordered sections with a
`PageSectionStyle`) and fills each section on demand
(`getPageSectionItems(sectionKey, pageKey)`). Its AniList source, for example,
declares `HIGHLIGHT` → `GRID` → `GRID` → `LIST` → `DETAIL_VERTICAL`; its Asura
Scans source uses `HIGHLIGHT` → `DETAIL_HORIZONTAL` → `DEFAULT` → `GALLERY`.

That is now what the templates here do: `src/templates/mangathemesia` and
`src/templates/madara` (plus `mangadex`, `madaradex` and `lnori`) ship a composed
`home` feed with five styled sections and resolve each one lazily instead of
returning one flat list. `scripts/verify-home.ts` and `verify-published.ts` walk
that exact sequence — page, sections, rows — so an empty home screen fails the
build rather than shipping.

Screenshots live in `screenshots/` (generated in headless Chromium, not part of the
published site): `dark-top`, `dark-grid`, `dark-detail`, `dark-tags`, `dark-spec`,
`dark-mobile`, plus full-page `preview-desktop` / `preview-mobile`.

## What this list is

**Compromisee's sources, and nothing else.** The page and the published
`sources.json` carry the 27 sources whose cards credit a Compromisee repository
(`Compromisee/Inkget-sources`, `InkgetSv2` — including the entries in its
`hidden-sources.json`, which is where HentaiEnvy and Manga District are listed). The other
sources in `src/` still build and stay available locally, but they are not
published and not shown. One rule, applied in the three places that matter:
`scripts/assemble-site.mjs` (the installed list), `scripts/publish-bundles.mjs`
(the bundles that get published) and `web/catalog.js` (the page).

## Filters, at the top

One sticky panel above the listing, covering every source in the list:

| control | what it does |
| --- | --- |
| Search | titles, sites, genres, tags and features. `/` focuses it, `Esc` clears it |
| Status | ready to read / ported / imported / partial / needs verification |
| Kind | manga & comics vs novels |
| Type | Manga, Manhwa, Manhua, Webtoon |
| Language | every language a source declares |
| Feature | the capabilities a source publishes: sign-in, filters, reader… |
| Chapters | a **range** (`min`/`max`) — how many chapters the source answered for its top titles |
| Tags & genres | a searchable directory of every tag, with **Match: all / any** (AND/OR) |
| 18+ only | mature sources only |

Every control composes: type + language + chapter range + two tags at once is one
pass over the list, and the count line says what is left.

The tag vocabulary is not hand-written. `scripts/fetch-tags.ts` calls each
source's own `getSearchFilters()` — the same call the app makes when you open its
search screen — and writes the option lists into `web/sources.meta.json`, so the
directory on the page is the vocabulary the app filters with. The chapter numbers
come from the build's own walk: `scripts/publish-bundles.mjs` calls `getChapters`
for a few titles per source and records real counts.

## Icons

`scripts/make-icons.py` composes the icon the app installs, one per source:

- a **real site logo** (`assets/logos/<slug>.png`, harvested by
  `scripts/fetch-logos.py`) where it has enough detail to read at 40pt;
- otherwise the **letter mark**, on the source's own colour.

Either way the published file is a 256×256 8-bit **RGB** PNG with no alpha, no
palette and no animation, cropped to the artwork and scaled to fill the tile —
32-pixel favicons previously sat tiny in the middle of a 256-pixel canvas and
were invisible at the size the app draws them. `verify:published` now rejects an
icon that is missing, is not a PNG, is under 128px, or is not 8-bit RGB.

## Language groups

A Suwatte list has no grouping field — `RunnerList` is `{ listName, runners }`, and
the app files each runner under whatever `supportedLanguages` it declares. So the
grouping is published twice over:

- **On the page**, the catalogue is shelved by language: *English* (77),
  *Thai* (31), *Indonesian* (20), *Turkish* (13), *Spanish* (12), Arabic,
  Portuguese (BR), French, Italian, Japanese, Vietnamese, plus a
  *Multi-language* shelf when a source speaks more than one. Each shelf folds
  after 12 cards with its own "show more", and each heading is also a filter —
  tapping *Thai* narrows the whole board to Thai.
- **In the app**, each language is its own list, at its own address:

  ```
  https://<owner>.github.io/<repo>/               ← the whole list
  https://<owner>.github.io/<repo>/lang/en/       ← English only
  ```

  Add two of them and Suwatte holds two lists in *Saved Lists*, each one a clean
  group of that language. The folders carry the same entries as the root list, so
  an install from either place is identical, and `verify:published` fails if a
  language folder carries a source that does not declare that language.

`./build.sh` writes all of them with no npm and no Node.

## Hosting on GitHub Pages

The published site is **fully static** — one HTML page, `sources.json`, the
source bundles and a folder of logos. There is no server component, no Worker and
no external request except the `sources.json` the app itself fetches.

1. **Settings → Pages → Source: GitHub Actions.**
2. Push to `main`: `.github/workflows/pages.yml` builds and publishes `docs/`.
3. Install in Suwatte with the **folder**:
   `https://<owner>.github.io/<repo>/` — not `…/sources.json`.

`docs/` is generated by `npm run build` (`docs/index.html`, `docs/sources.json`,
`docs/assets/`, `docs/sources/*.stt`, `docs/404.html`, `docs/main.css`,
`docs/.nojekyll`) so the page and the list it advertises are served from the same
origin — which is what Suwatte needs. Only the shell is committed (about 4 MB);
the bundles are rebuilt in CI and published from there. Details and the custom-domain recipe: [`docs/SETUP.md`](docs/SETUP.md).

Every link on the page is relative (`./sources.json`, `./assets/…`), so the catalog
works from a project subpath, a custom domain, a `file://` path or any other static
host. The optional `cloudflare/` worker and `.github/workflows/deploy.yml` are kept
for people who would rather deploy the same output to Cloudflare Pages.

Built on [Suwatte](https://suwatte.mantton.com) by Mantton; the Kagane source is a
port of [MHExtensions](https://github.com/marbou92/MHExtensions) by marbou92
(Apache-2.0). Full credits, licences and per-file provenance: [Attribution](#attribution).

## Built to the developer docs

Everything here follows the official Suwatte developer docs
([suwatte.app/developers](https://www.suwatte.app/developers/introduction/)) and
that conformance is **checked by a program, not claimed**:

```
npm run conformance   # scripts/conformance.ts — six rules over every built source
```

The gate reads the *emitted bundles* in `dist/sources/*.stt`, not the TypeScript
that produced them, and writes `dist/conformance.json`:

| # | Rule | What is checked |
| --- | --- | --- |
| 1 | Delegate class | every source default-exports a class with a static `info` and the three necessary methods (`getSearchResults`, `getItemList`, `getContent`) |
| 2 | Directives | `"use httpclient"` sits inside the **first 512 bytes** of every bundle — where the toolchain actually reads it — and each source needs it because page images borrow the client |
| 3 | Capabilities | capabilities are inferred from the methods a source has; the badges in `dist/sources.json` (`novels` 7, `signIn` 1) are recomputed from the code |
| 4 | Networking | every source that can meet a challenge sets `cloudflareResolutionURL` in `getConfiguration()`, and page-image requests use `imageReferer` / `useClientForImageRequests` as the docs describe |
| 5 | Source list | `sources.json` carries every necessary field (`id`, `name`, numeric `version`, `website`, `languages`, `rating`, `path`, `variantId`, `sourceId`, `environment`), ids and paths are unique, and every artifact and thumbnail resolves |
| 6 | Badges | the derived badge set matches what the docs' capability table allows |

`npm run check` runs the same gate plus `tsc --noEmit` and the live sweep, and
`npm run build` refuses to assemble the site when a rule fails.

The catalog page shows the result **at the top**: the row under the title is a
*Built to the spec* band with one line per rule, each linking to its docs page and
carrying the live count from `dist/conformance.json` (`SPEC ✓ 149 SOURCES`,
`CHECKED <date> · NOVELS 7 · SIGNIN 1`). If a rule ever fails, the band turns red
on that line instead of showing a pass.

## Add the list to Suwatte

Host `dist/` anywhere that serves JSON over HTTPS, then in Suwatte:

**Settings → Sources → Manage Sources → Add source list** → paste
`https://<your-host>/sources.json`.

The catalog page in the same folder does the same thing with one tap:
every card links to `suwatte://AddSourceFromList?list=…&source=…`, and the hero
button links to `suwatte://AddSourceList?list=…`.

The page lists all 164 sources with search, **language**, type, status and **kind**
(manga vs novel) filters, genre chips, an **18+ only** switch and per-row detail
panels showing what each source supports and what it is based on.

The five filter dropdowns are the page's own listboxes (button + panel, full
keyboard support: arrows, Home/End, Enter, Escape, Tab, type-ahead) rather than
native `<select>`s, so they match the hairline editorial type. The list renders
40 rows at a time with a **Load 40 more** control, and the language ribbon at the
top doubles as a filter — click a segment, get those sources.

## The sources

| Source | Site | Status | Notes |
| --- | --- | --- | --- |
| **MadaraDex** | madaradex.org | Ready to read | Madara theme. Catalogue, genre/type/status filters, keyword search, chapters and page images. Verified end to end. |
| **ComiX** | comix.to | Partial | Reads the catalogue ComiX server-renders into each page: trending, most followed, latest updates, full title details and local search. Chapter lists are handed out only to a signed-in reader session, so they are not available. |
| **Kagane** | kagane.si (mirrors: .cx, .moe, .net) | Needs verification | **Port of the Mihon Kagane extension (MHExtensions, Apache-2.0).** Full `/api/v2` flow: search, series details, the columnar books index, the integrity-token handshake, signed page manifests, mirror switching. |

### Hand-written for this build

| Source | Site | Status | Notes |
| --- | --- | --- | --- |
| **HentaiEnvy** | hentaienvy.com | Ready to read | Gallery site: doujinshi, manga, image sets, artist CG and western galleries. 7 feeds, a 5-section home screen, category/language/tag filters, the site's own text search (`/search/?key=`, and `/advanced-search/` with its category and language checkboxes), and a reader that rebuilds every page from the gallery's image server — including `.webp` galleries, whose real extension is read from the reader page rather than assumed from the thumbnail. |
| **Manga District** | mangadistrict.com | Ready to read | Madara theme **with the site's own home skin**: the `MUST READ` hero slider, `WEEKLY PICKS`, `NEW RELEASES` and `TODAY'S TRENDS` widgets are parsed as their own sections, on top of the template's catalogue, series pages, chapter lists and reader. Filters add release year to the template's genres/type/status. |

### Template sources

A Madara site and a MangaThemesia site render the same markup, so they are one
implementation each, not one source each:

```
src/templates/madara/          listing, series page, chapter list, reader, filters
src/templates/mangathemesia/   same surface for MangaThemesia sites
src/sources/<slug>/index.ts    ~25 lines: id, name, baseUrl, language, rating, genres
```

One gate runs before a site becomes a source:

```
npx tsx scripts/verify-sources.ts [slug]   # does it still read, end to end?
```

`verify-sources` walks every source through the official emulator (feed → search
→ genre → content → chapters → pages) and is the source of truth for each source's status.

The conformance gate has two scopes. `npm run conformance` (`--published`) checks
the sources this list actually ships — that verdict is what the page shows, and it
is written to `docs/conformance.json` because `dist/` is scratch and gets deleted.
`npm run conformance:all` checks every source kept in `src/`. Sources that stop
listing titles are deleted; sources that lose only chapters or pages are marked
*Partial* with a note saying exactly what works.

Cloudflare is handled the same way as the hand-written sources: the client sets
`cloudflareResolutionURL`, and a short challenge body raises `CloudflareError` so
the app hands the check to the reader instead of the source pretending to succeed.

### Imported from ld3z/suwatte-sources

| Source | Site | Kind | Notes |
| --- | --- | --- | --- |
| **Chikari** | chikari.moe | Manga | **Adult mode (+18) toggle**, excluded genres, excluded tags, content-rating cap, content-type picker, 64 genre/tag filters |
| Chikari (Novels) | chikari.moe | Novel | Same settings surface, text reader |
| Atsumaru | atsumaru.com | Manga | Settings, 40 genres |
| Atsumaru (Novels) | atsumaru.com | Novel | Text reader |
| LNORI | lnori.com | Novel | Account-backed reading |
| Lunar (Novels) | lunarx.to | Novel | Genre facets from the API |
| Madokami | manga.madokami.al | Manga | Account (basic auth) required |
| Novel Archive | novelarchive.com | Novel | Tag filters |
| NovelBuddy | novelbuddy.cf | Novel | Tag filters |
| NovelFire | novelfire.net | Novel | Tag filters |
| Toonkotsu | toonkotsu.cc | Manga | Settings, 27 genres |
| yaoi.me | yaoi.me | Manga | 58 genre/tag filters |

These are byte-for-byte copies of upstream — no edits — so an upstream fix can be
re-applied by copying the folder again. Their `.jxl` artwork is kept for the app;
the catalog page uses flat PNG letter-marks (`scripts/make-thumbs.py`) because browsers cannot render JXL.

### Ported from Mantton's runners

Mantton's sources target `@suwatte/daisuke` v3 and share a template layer
(`tachiyomi/`, `madara/`, `mangathemesia/`, …) that has no toolchain-v1 equivalent.
Rather than ship that layer, each of these six is rewritten against the site's own
endpoints, using the runner as the reference for endpoints and selectors.

| Source | Site | Status | Notes |
| --- | --- | --- | --- |
| **Asura Scans** | asurascans.com | Ported | Talks to `api.asurascans.com`: catalogue ordering, genre/status search, chapter list and page manifest. Verified end to end. |
| **Flame Comics** | flamecomics.xyz | Ported | Reads the Next.js `__NEXT_DATA__` payload for the whole catalogue, the chapter list and each chapter's page manifest. Verified end to end. |
| **MangaKatana** | mangakatana.com | Ported | Browse, per-genre listings, search and title pages; page images come from the `thzq` array the reader ships. Verified on a 202-chapter title. |
| **MangaPill** | mangapill.com | Ported | Homepage rails plus search (the site has no unfiltered listing), title details, chapter list and reader. Verified end to end. |
| **Toonily** | toonily.com | Needs verification | Madara theme: listings, `/serie/…` titles, chapters and reader, with the age-gate cookies set. The site answers unknown clients with a Cloudflare interstitial, so the app hands the challenge to the reader. |
| **Weeb Central** | weebcentral.com | Partial | `/search/data` listings, title details and the long-strip reader work; the site's "show all chapters" endpoint now answers `307 → /404` to non-browser clients, so chapter lists are the recent ones its title page shows. |

All 22 are `jsc` sources using `HttpClient` (`"use httpclient"`), so they run in
Suwatte's JavaScriptCore runtime; ours declare app **7.0.0** or newer.

### How Cloudflare is handled

Two mechanisms, the same pair the reference Suwatte sources use:

1. **`cloudflareResolutionURL` on the client.** When a site answers with an
   interstitial, the source throws the global `CloudflareError`. Suwatte opens the
   site in a WebView, the reader clears the check once, and the resulting cookies
   are attached to every later request from that source. No proxy, no key, no
   third-party service in the middle.
2. **Cookie and header continuity in a request interceptor.** MadaraDex also runs
   its own bot filter on top of Cloudflare: it wants an `mdx_fp` fingerprint and
   exchanges it for `mdx_auth` over `admin-ajax.php`. `src/sources/madaradex/cloudflare.ts`
   keeps that pair fresh, stores it in `ObjectStore`, retries a `403` once, and
   `useClientForImageRequests` makes the page loader use the same session for the
   image CDN.

There is also an **optional https redirect**: `cloudflare/worker.js` (copied to
`dist/_worker.js`) turns a normal link into a deep link with a `302`:

```
https://<your-host>/add?source=madaradex   → 302 suwatte://AddSourceFromList?list=…&source=madaradex
https://<your-host>/add-list               → 302 suwatte://AddSourceList?list=…
https://<your-host>/health                 → {"ok":true,"list":"…/sources.json"}
```

That is what makes the catalog tappable from a QR code, a Discord message or a
shortener, where `suwatte://` is not clickable. The worker never proxies source
traffic — sources talk to the sites directly. Set `CATALOG_REDIRECT_BASE` when
building to show the per-card "copy https link" button:

```bash
CATALOG_REDIRECT_BASE=https://suwatte-sources.example.workers.dev npm run build
```

## Attribution

This repository is a **Suwatte** project: the app, the runtime and the source
toolchain are Mantton's work — <https://github.com/Mantton/Suwatte> ·
<https://github.com/Suwatte/Toolchain> · <https://suwatte.mantton.com>.

### Ported code

**Kagane** (`src/sources/kagane`) is a port of the Kagane extension for Mihon by
**marbou92**, from [MHExtensions](https://github.com/marbou92/MHExtensions)
(`src/en/kagane/Kagane.kt`, `KaganeDto.kt`, `Filters.kt`), which is
**Apache License 2.0**.

| Upstream | Link | Licence | What was taken |
| --- | --- | --- | --- |
| MHExtensions — Kagane | <https://github.com/marbou92/MHExtensions/tree/main/src/en/kagane> | Apache-2.0 | Endpoint list, integrity-token handshake, mirror list, sort/content-rating values, chapter-title modes, columnar books-index mapping, page-manifest URL shape |
| MHExtensions — comixto | <https://github.com/marbou92/MHExtensions/tree/main/src/all/comixto> | Apache-2.0 | Reference only — its reader needs a JS-executing WebView |
| keiyoushi — Comix | <https://github.com/keiyoushi/extensions-source/tree/main/src/en/comix> | Apache-2.0 | Reference only |
| keiyoushi — MadaraDex | <https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex> | Apache-2.0 | Reference only |
| Mantton — Development Suwatte Sources | <https://github.com/Mantton/SuwatteSources> | MIT | Reference for Cloudflare/header handling |

The Kagane port is a rewrite in TypeScript, not a copy: Kotlin coroutines and
`KeiSource` helpers become `HttpClient` calls and plain functions, and the
Cloudflare solver (a window-attached WebView that runs the site's JavaScript)
becomes Suwatte's own `cloudflareResolutionURL` handoff. The Apache-2.0 text is in
[`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt) and the attribution notice is
in [`NOTICE`](NOTICE); both ship with the build.

**MadaraDex** and **ComiX** are original code written for this repository against
each site's public pages; the projects above were consulted for behaviour only
(what a site requires, in what order), and no code from them is reproduced. Each
source file carries a header saying so, and every card on the catalog page shows
its "Based on" links.

### Imported sources

Twelve sources are copied **verbatim** from
**[ld3z/suwatte-sources](https://github.com/ld3z/suwatte-sources)** (GPL-3.0):

| Upstream | Link | Licence | What was taken |
| --- | --- | --- | --- |
| ld3z/suwatte-sources | <https://github.com/ld3z/suwatte-sources> | **GPL-3.0** | `src/sources/{atsumaru,atsumaru-novels,chikari,chikari-novels,lnori,lunarx,madokami,novelarchive,novelbuddy,novelfire,toonkotsu,yaoime}` and their `assets/*.jxl`, unmodified |

### Runner references (no code copied)

| Upstream | Link | Licence | What was taken |
| --- | --- | --- | --- |
| Mantton/SuwatteSources | <https://github.com/Mantton/SuwatteSources> | MIT | Endpoint lists, selector shapes and behaviour for Asura Scans, Flame Comics, MangaKatana, MangaPill, Toonily and Weeb Central. The TypeScript here is written for toolchain v1 and shares no code with the runners. |

The full GPL-3.0 text is in [`LICENSES/GPL-3.0.txt`](LICENSES/GPL-3.0.txt). Adding
GPL-3.0 code makes the combined work GPL-3.0, which is why `package.json` now says
`GPL-3.0-only`; the Apache-2.0 Kagane port and the original sources are compatible
with that.

### Porting queue

Six of Mantton's runners are now ported (see above). What is left, and why:

- **Bato** — `bato.to` no longer serves the site: CloudFront redirects every request
  to `coda-cj.jp/closed.html`. Nothing to port against.
- **MangaKakalot / Manganato** — both hosts time out from here (and `mangakakalot.com`
  is not one of Mantton's runners; the family lives behind the same network).
- **MangaDex** — the API answers with an `/edge/challenge` redirect for non-browser
  clients, so a port would need its own challenge handling before it could be tested.
- **MangaFox** (`mangafox.la`) — reachable and mapped (`/manga/{slug}/`, `/c{n}/1.html`),
  next in the queue.
- **Comick** — `comick.io` redirects and its API host is not resolvable from here.

The other ~34 runners are catalogue variants of the same Madara / MangaThemesia /
MMRCMS templates; they are worth doing once a shared template layer is written, which
is the reason they are queued rather than shipped broken.

### Why ComiX is only partial

The Mihon implementation is not portable here: it mints API tokens by evaluating
the site's own JavaScript in a WebView (`ComixWebView.kt`), and it descrambles
page images with a 5×5 tile grid plus a byte XOR keyed from `x-scramble-*`
response headers (`ComixPageTee.kt`, `Descrambler.kt`). A Suwatte source cannot
run site JavaScript, so this repository reads the catalogue ComiX server-renders
into each page instead — browse, details and local search work; chapters and pages
do not.

If Suwatte grows an authorisation WebView that can hand a token back to a source,
that is the piece to wire in: `POST`/`GET` the `/api/v1/manga/{hid}/chapters` and
`/api/v1/chapters/{id}` routes in `src/sources/comix/index.ts` and add
`redrawImage` for the tile descrambler.

## Layout

```
src/templates/   MangaThemesia + Madara engines (a source folder = a config)
src/sources/     164 sources; most are a config over a template
src/support/     compat.ts — host-free URL/query/base64 helpers. Use these, never
                 URLSearchParams / new URL / atob / TextDecoder
web/             index.html + catalog.js + main.css + motion.css/js (the page)
assets/          <slug>.png thumbnails, logos/<slug>.png real site marks
scripts/         build, publish, and the gates in "What runs" above
docs/            generated site (shell + lang/ committed; sources/ rebuilt and ignored)
screenshots/     generated PNGs, not published
cloudflare/      optional redirect worker, if you deploy to Cloudflare Pages
NOTICE, LICENSES/ attribution and the Apache-2.0 text for the Kagane port
```

`web/sources.meta.json` is what gives each row its genres, types, feature tags,
`logo` slug and the status badge; the build merges it into the page data and inlines
the logo as a data URI, so `dist/index.html` stays one portable file. Edit it when
you add a source — it is display metadata only, `sources.json` stays canonical.

### Logos

Each row shows the mark the site itself publishes, harvested from its
`<link rel="icon">` / `apple-touch-icon` / `og:image` and normalised to a 128px
square PNG in `assets/logos/`. Variants reuse their parent mark
(`atsumaru-novels` → `atsumaru`, `chikari-novels` → `chikari`). Two honest
exceptions: **madokami** publishes no icon at all and **lunarx** ships only a 16px
favicon, so those two fall back to initials / an upscaled favicon rather than an
invented logo. Logos remain the property of their sites and are used here only to
identify them.

## Testing a source

```bash
npx tsx scripts/smoke.ts madaradex solo
npx tsx scripts/smoke.ts comix full
npm run verify:home -- mangadex   # feed → layout → every section, over the source's own class
npm run verify:jscore -- mangadex # the same bundle with URLSearchParams/atob/… deleted
npm run check:page                # renders docs/index.html and reports what it built
npx tsx scripts/smoke.ts kagane solo    # expected: CloudflareError until the app solves the check
npx tsx scripts/smoke.ts chikari solo   # imported source, verified live
npx tsx scripts/smoke.ts atsumaru solo  # expected: CloudflareError from this network
```

The script installs the same globals the app provides (`HttpClient`,
`ObjectStore`, …) and walks home → list → search → content → chapters → pages, so
a failure names the exact call that broke.

## Building without npm

`./build.sh` needs nothing but bash and python3:

```bash
./build.sh           # rebuilds docs/index.html + docs/lang/<code>/ from the last build
./build.sh --serve    # …then serves docs/ at http://localhost:8000
```

It inlines `web/main.css`, `web/motion.css`, `web/catalog.js` and `web/motion.js`
into `web/index.html`, merges `docs/sources.json`, `web/sources.meta.json` and the
captured home previews into `window.CATALOG`, and rewrites every
`lang/<code>/sources.json`. That covers everything the page and the lists need —
editing `web/` never needs the JavaScript toolchain.

What it cannot do is compile `src/` to `.stt`: that is the Suwatte toolchain, which
is a TypeScript build (`npm run build`). The bundles in `docs/sources/` stay as the
last one published them — and since a fresh checkout has none, do one
`npm run build` before the first `./build.sh`.

## What runs, and what it proves

Every claim on the page is produced by one of these, not typed by hand.

| command | what it checks |
| --- | --- |
| `npm run build` | `suwatte build` → minify → publish `docs/sources/<slug>.stt` → capture each source's home feed → capabilities → conformance gate → assemble the site |
| `npm run audit:globals` | scans all 164 published bundles for `URLSearchParams`, `TextEncoder/Decoder`, `atob`, `btoa`, `structuredClone`, `new URL` — the JavaScriptCore APIs the app does not provide. Must print `0 of 164` |
| `npm run verify:jscore` | evaluates **every** bundle with those globals deleted, then walks home → list → search → filters. The real runtime, not Node's |
| `npm run verify:home` | walks the composed home page: `getHomePage()` → `getItemPage(key)` → `getPageSectionItems()` per section, over each source's own class |
| `npx tsx scripts/fetch-tags.ts` | reads every source's real tag vocabulary from its own `getSearchFilters()` |
| `python3 scripts/make-icons.py` | composes the installed icon per source (real logo, else letter mark), 256px RGB |
| `npm run verify:published` | the app's exact HTTP sequence against a static server: list → `<path>.stt` per entry → evaluate → metadata → home page → every thumbnail is a PNG → every `lang/<code>/` list carries only its own language. `-- --deep` adds feed → chapters → pages for eight sources |
| `npm run check:page` | renders the built `docs/index.html` in jsdom and reports what the page actually built: ticker, phone rows, cards, filters, conformance rows, and any script error |
| `npm run check` | `tsc --noEmit` + conformance + the live source walk |

The last four are the ones that catch the failures reported from the app: a
`ReferenceError` in JavaScriptCore, an empty home screen, an install that resolves
to HTML, and an icon that never loads.

## Adding another source

1. `mkdir src/sources/<slug>` and add `info.ts` + `index.ts` (default-export a class
   that implements `Delegate`, with `static info`).
2. Put `"use httpclient";` on the **first line** of `index.ts` — the build scans the
   first 512 bytes to pick the runtime.
3. Add `assets/<slug>.png` (app thumbnail), `assets/logos/<slug>.png` (the site's
   real logo — `python3 scripts/fetch-logos.py` fetches it) and an entry in
   `web/sources.meta.json`.
   *If the site runs Madara or MangaThemesia, do not write a source at all:* copy
   an existing folder from `src/sources/` and change the config.
4. Bump `version` in `info.ts` for every release; the app compares it to decide if
   an update exists.

## Known limits

- **ComiX** chapter reading needs the site's reader token, which is minted inside a
  signed-in WebView. Browse, details and search work; chapters report
  `ChapterUnavailableError` with that explanation.
- **Kagane** can only be read after the in-app verification (Cloudflare's managed
  challenge), and page images are signed per chapter, so a token can expire
  mid-chapter; the source re-mints it on the next request.
- **The page cannot fetch covers.** The home previews ship titles and section
  names only. Covers come from the sources' own CDNs, which send no CORS headers,
  and a static page has no server to proxy them — so the phone draws its art in
  hairlines instead of inventing images.
- Sources are unauthenticated: no account features, no reading progress sync back
  to the sites, and no downloads beyond what Suwatte itself caches.

## Licence / disclaimer

For personal use. Each source reads a third-party site; respect that site's terms
and your local law.
