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

Each artifact is published under **both** names, with identical, complete content:

| file | meaning |
| --- | --- |
| `sources/<slug>.stt` | what `<path>.stt` resolves to — the documented shape |
| `sources/<slug>` | what `<path>` resolves to, for a client that uses it verbatim |

Both are the minified bundle (128.0 MB → 68.8 MB), with `"use httpclient"` still
inside the first 512 bytes. Icons are PNG at `assets/<thumbnail>` for every entry —
the imported `.jxl` files stay in `assets/` for the app but are never named in the
list, since no browser or icon loader decodes JXL.

`npm run verify:published` does exactly what the app does against a running static
server: fetch `<base>/sources.json`, then for **every** entry fetch
`<base>/sources/<path>.stt`, reject HTML, evaluate the bundle, check
`SourcePackage.SourceMetadata` against the entry, check `bootstrap()`, check the
extension-less name answers too, and check every thumbnail is a PNG. `--deep` walks
eight sources through those published bundles (feed → chapters → pages).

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

Screenshots live in `screenshots/` (generated, not part of the published site).

## Hosting on GitHub Pages

The published site is **fully static** — one HTML page, `sources.json`, the
source bundles and a folder of logos. There is no server component, no Worker and
no external request except the `sources.json` the app itself fetches.

1. **Settings → Pages → Source: GitHub Actions.**
2. Push to `main`: `.github/workflows/pages.yml` builds and publishes `docs/`.
3. Install in Suwatte with
   `https://<owner>.github.io/<repo>/sources.json`.

`docs/` is generated by `npm run build` (`docs/index.html`, `docs/sources.json`,
`docs/assets/`, `docs/404.html`, `docs/main.css`, `docs/.nojekyll`) so the page and
the list it advertises are served from the same origin — which is what Suwatte
needs. Details and the custom-domain recipe: [`docs/SETUP.md`](docs/SETUP.md).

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

### Template sources

A Madara site and a MangaThemesia site render the same markup, so they are one
implementation each, not one source each:

```
src/templates/madara/          listing, series page, chapter list, reader, filters
src/templates/mangathemesia/   same surface for MangaThemesia sites
src/sources/<slug>/index.ts    ~25 lines: id, name, baseUrl, language, rating, genres
```

Two discovery steps run before a site becomes a source:

```
npx tsx scripts/template-probe.ts <candidates.json> <out.json>   # which template fits
npx tsx scripts/verify-sources.ts [slug]                         # does it still read?
```

`template-probe` walks candidates through the shipping parsers and keeps only the
sites that returned a real chapter's page images; `verify-sources` re-walks every
source through the official emulator (feed → search → genre → content → chapters →
pages) and is the source of truth for each source's status. Sources that stop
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
src/templates/madara/        shared Madara implementation (parsers + Delegate)
src/templates/mangathemesia/ shared MangaThemesia implementation
src/sources/<name>/     one folder per source: info, constants, types, utils, parsers, index
web/                    the catalog page (html, css, js, sources.meta.json)
                        editorial light grid: paper background, hairline column
                        rules, oversized headline, tiny mono utility labels.
                        Solid fills only — no gradients anywhere
cloudflare/worker.js    the redirect worker
scripts/assemble-site.mjs   installs web/ over dist/ after `suwatte build`
scripts/smoke.ts        drives a source through the official emulator
scripts/make-thumbs.py  flat letter-mark PNGs, the fallback for app thumbnails
scripts/fetch-logos.py  harvests each site's real favicon into assets/logos/
scripts/template-probe.ts  walks a candidate site through the templates
assets/logos/<slug>.png real logo of each source site, 128px, one per source
assets/                 source thumbnails the app downloads (also served as
                        <list>/assets/<file>)
NOTICE, LICENSES/       attribution and the Apache-2.0 text for the Kagane port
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
npx tsx scripts/verify-home.ts mangadex  # feed → layout → every section, over the source's own class
npx tsx scripts/verify-jscore.ts mangadex # the same bundle with URLSearchParams/atob/… deleted
node scripts/page-check.mjs              # renders docs/index.html and reports what it built
npx tsx scripts/smoke.ts kagane solo    # expected: CloudflareError until the app solves the check
npx tsx scripts/smoke.ts chikari solo   # imported source, verified live
npx tsx scripts/smoke.ts atsumaru solo  # expected: CloudflareError from this network
```

The script installs the same globals the app provides (`HttpClient`,
`ObjectStore`, …) and walks home → list → search → content → chapters → pages, so
a failure names the exact call that broke.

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
