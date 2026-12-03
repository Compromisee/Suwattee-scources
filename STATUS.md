# Workspace status

Last updated by an agent run on 2026-11-08. This file is for whoever picks the
project up next; `README.md` is the public documentation.

## Size / budget

| path | size | files | tracked? |
| --- | --- | --- | --- |
| whole project (no `node_modules`) | **27 MB** | 1,067 | — |
| `docs/` | 16 MB | 656 | shell + published bundles (git-ignored) |
| `docs/sources/` (generated) | 10 MB | 27 `.stt` + 27 `.json` — exactly the published set | no — `npm run build` rewrites it |
| `docs/assets/` | 1.8 MB | 176 | yes |
| `node_modules/` | — | — | no |
| `screenshots/` | 15 PNGs | — | no |

Budget is 128 MB / 10,000 files. The only large thing is the generated bundle
folder; `dist/` is deleted after a build (CI rebuilds it) so it never counts twice.

## Scope: Compromisee's sources only

The published list, the page and the bundles are **27 sources** — the ones whose
cards credit a Compromisee repo (two of them, HentaiEnvy and Manga District, are
listed in Compromisee's `hidden-sources.json`). The other 137 stay in `src/`
(buildable, not published). Enforced in `scripts/assemble-site.mjs`, `scripts/publish-bundles.mjs`
and `web/catalog.js`.

## Where things stand

- **27 published sources**, all with a 256px RGB icon.
- **Filters (top of the page):** search, status, kind, type, language, feature,
  chapter `min`/`max` range, a searchable tag directory with **match all/any**, 18+.
  Tag vocabulary comes from each source's own `getSearchFilters()`
  (`scripts/fetch-tags.ts`); chapter counts from the build's `getChapters` walk.
- **Icons:** `scripts/make-icons.py` — real logo where it reads at 40pt, else the
  letter mark; always 256px 8-bit RGB, cropped and filled.
- **Conformance:** the gate now runs over the **published** set
  (`tsx scripts/conformance.ts --published`): `27 of 165`, `0 error(s),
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
