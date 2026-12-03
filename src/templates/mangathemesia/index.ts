/**
 * The MangaThemesia template.
 *
 * Series at `/manga/<slug>/`, chapters at `/manga/<slug>/chapter-<n>/`, genres
 * under `/manga-genre/<genre>/`, and one reader that can ship its pages either
 * as markup or as a `ts_reader` blob. The same config-driven shape as the
 * Madara template: a source folder only supplies a base URL, a name and a
 * genre vocabulary.
 *
 * Written for this repository against the theme's public markup; behaviour
 * cross-checked against keiyoushi/extensions-source `multisrc/mangathemesia`
 * and Mantton/SuwatteSources `template/mangathemesia`. No code is copied.
 */
import {
  Chapter,
  ChapterUnavailableError,
  Content,
  ContentRating,
  Delegate,
  HomePage,
  ItemPageResponse,
  ItemListRequest,
  LabeledOption,
  Item,
  PageSectionStyle,
  PagedItemList,
  PickerFilter,
  SearchFilter,
  SearchRequest,
  SelectFilter,
  SortOptions,
  SourceConfiguration,
  SourceInfo,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";
import { pathOf, QueryBuilder } from "../../support/compat";

import {
  hasNextPage,
  parseChapters,
  parseContent,
  parseGenreOptions,
  parseListing,
  parseListingFallback,
  parsePages,
} from "./parsers";
import { MADARA_GENRES, absoluteUrl, parseChapterNumber, titleCase } from "./utils";

const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export interface MangaThemesiaConfig {
  id: string;
  name: string;
  baseUrl: string;
  version?: number;
  language?: string;
  rating?: ContentRating;
  genres?: LabeledOption[];
  /** Path holding the whole catalogue. MangaThemesia's default is `/manga/`. */
  cataloguePath?: string;
  seriesPath?: string;
  genrePath?: string;
  /** Path the search query is appended to (`/`, `/search/`, `/browse`). */
  searchPath?: string;
  /** Where the search form posts its query (`s`, `q`, `/search?q=`). */
  searchParam?: string;
  /** Sites without a CHAPTER_SELECTOR list: any anchor under the series path. */
  chapterLinkPattern?: RegExp;
  /** Page-image hosts that mark the reader (used when no reader container exists). */
  pageHost?: string;
  /** Content-path test used when reading cards from their `title` attributes. */
  contentPath?: RegExp;
  /** Cards carry no `<img>` (CSS background covers); trust their `title`. */
  allowImagelessCards?: boolean;
  /** Content ids carry this many path segments (`series/comic/<slug>` = 3). */
  contentDepth?: number;
  /** Page images live in `src`/`data-src` only — no size suffixes to strip. */
  pageImageAttribute?: "src" | "data-src";
  /**
   * The site is a Next.js app: the series page ships its whole chapter list as
   * React data, not as a chapter list, and the theme's own `C. 153` label would
   * be read as chapter 153 if the payload is skipped.
   */
  nextData?: boolean;
  /**
   * Next.js installs also serve their whole chapter list as JSON at
   * `/api/comics/<numeric comic id>/chapters`. The series page's payload only
   * carries `first`/`latest` references, so this endpoint is the full list.
   */
  chapterApi?: boolean;
  /**
   * `true` when the title page paginates its chapter rows (`?page=2`, 100 rows a
   * page) so the rest is only reachable by following those links. The newer
   * Next.js builds do; the older themed builds render every row at once.
   */
  paginatedChapters?: boolean;
}

export const TYPES: LabeledOption[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "comic", title: "Comic" },
];

export const STATUSES: LabeledOption[] = [
  { id: "on-going", title: "Ongoing" },
  { id: "end", title: "Completed" },
  { id: "on-hold", title: "On Hold" },
  { id: "canceled", title: "Cancelled" },
];

const SORTS: LabeledOption[] = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest" },
  { id: "title", title: "Title" },
];

/** The composed home page and its sections. */
const HOME_KEY = "home";

const HOME_SECTIONS = {
  featured: "home-latest",
  popular: "home-popular",
  updated: "home-updated",
  continue: "home-chapters",
  browse: "home-browse",
} as const;

const FEEDS = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest Updates" },
];

export function mangathemesiaInfo(config: MangaThemesiaConfig): SourceInfo {
  return {
    id: config.id,
    name: config.name,
    version: config.version ?? 1.0,
    website: config.baseUrl,
    languages: [config.language ?? "en"],
    rating: config.rating ?? ContentRating.MATURE,
    minSupportedAppVersion: "7.0.0",
  };
}

interface Filters {
  genres?: { include?: string[]; exclude?: string[] };
  type?: string;
  status?: string;
}

export class MangaThemesiaSource implements Delegate {
  client: InstanceType<typeof HttpClient>;

  constructor(protected config: MangaThemesiaConfig) {
    this.client = new HttpClient({
      baseUrl: config.baseUrl,
      headers: {
        "User-Agent": USER_AGENT,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      rateLimit: { permits: 4, period: 1 },
      timeout: 25_000,
      retries: { count: 2, delay: 700 },
      cloudflareResolutionURL: `${config.baseUrl}/`,
    });
  }

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${this.config.baseUrl}/`,
      cloudflareResolutionURL: `${this.config.baseUrl}/`,
      useClientForImageRequests: true,
    };
  }

  /**
   * The home page is a *page feed* plus the plain lists, the shape the biggest
   * lists in the ecosystem use: the app opens on a composed page of sections and
   * still offers Popular and Latest as ordinary feeds.
   *
   * `content: { page: HOME_KEY }` tells the app to call `getItemPage` for the
   * layout and then `getPageSectionItems` for each section, so the sections can
   * resolve lazily and in parallel rather than blocking the first paint.
   */
  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: HOME_KEY, title: "Home", content: { page: HOME_KEY } },
        ...FEEDS.map((feed) => ({
          id: feed.id,
          title: feed.title,
          content: { list: { key: feed.id } },
        })),
      ],
    };
  }

  async getItemPage(key: string): Promise<ItemPageResponse> {
    if (key !== HOME_KEY) throw new Error(`Unknown page: ${key}`);
    return {
      sections: [
        { id: HOME_SECTIONS.featured, title: "Latest Releases", style: PageSectionStyle.HIGHLIGHT },
        { id: HOME_SECTIONS.popular, title: "Most Popular", style: PageSectionStyle.GRID },
        {
          id: HOME_SECTIONS.updated,
          title: "Recently Updated",
          style: PageSectionStyle.DETAIL_HORIZONTAL,
        },
        { id: HOME_SECTIONS.continue, title: "Fresh Chapters", style: PageSectionStyle.LIST },
        { id: HOME_SECTIONS.browse, title: "Browse Everything", style: PageSectionStyle.GALLERY },
      ],
      isLastPage: true,
    };
  }

  /** Resolve one section of the home page. Called once per section, on demand. */
  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== HOME_KEY) throw new Error(`Unsupported page key: ${pageKey}`);
    const request: ItemListRequest & { sort?: { key: string } } = { key: "latest" };
    switch (sectionKey) {
      case HOME_SECTIONS.featured:
        request.key = "latest";
        break;
      case HOME_SECTIONS.popular:
        request.key = "popular";
        break;
      case HOME_SECTIONS.updated:
      case HOME_SECTIONS.continue:
        request.key = "latest";
        break;
      case HOME_SECTIONS.browse:
        request.key = "popular";
        break;
      default:
        throw new Error(`Unknown page section: ${sectionKey}`);
    }
    // One page each: the home page should not page through a catalogue.
    const list = await this.getItemList(request, 1);
    return list.items;
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const key = request.key ?? "popular";
    let items: Item[] = [];
    for (const path of await this.listingCandidates({ sort: { key } }, page, key)) {
      const html = await this.fetchHtml(path).catch((error) => this.swallowUnlessChallenge(error));
      items = html ? this.parseItems(html) : [];
      if (items.length > 0) {
        return { items, isLastPage: !hasNextPage(html, page) };
      }
    }
    return { items, isLastPage: true };
  }

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORTS, disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    const genres = await this.cachedGenres();
    return [
      SearchFilter("genres", "Genres", SelectFilter(genres, false)),
      SearchFilter("type", "Type", PickerFilter(TYPES)),
      SearchFilter("status", "Status", PickerFilter(STATUSES)),
    ];
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    for (const path of await this.listingCandidates(request, page)) {
      const html = await this.fetchHtml(path).catch((error) => this.swallowUnlessChallenge(error));
      if (!html) continue;
      const items = this.parseItems(html);
      if (items.length > 0) return { items, isLastPage: !hasNextPage(html, page) };
    }
    return { items: [], isLastPage: true };
  }

  async getContent(contentId: string): Promise<Content> {
    const id = this.normaliseId(contentId);
    const html = await this.fetchHtml(this.seriesUrl(id));
    const content = parseContent(html, id, this.config.baseUrl, this.rating);
    if (!this.config.nextData) return content;

    // The series page carries no `itemprop="description"`; its synopsis lives in
    // the React payload. Without this every title opened with an empty summary.
    const data = nextSeriesData(html);
    return {
      ...content,
      title: content.title || data.title || id,
      summary: content.summary || data.description || undefined,
      coverImage: content.coverImage || data.cover || "",
    };
  }

  /**
   * Fallback chapter discovery for sites whose chapter list never reaches the
   * markup: every anchor that sits under the series' own path (or carries a
   * `chapter`/`bolum` segment) is a chapter, oldest first.
   */
  protected siblingChapterLinks(html: string, id: string, language: string): Chapter[] {
    const seriesPath = pathOf(this.seriesUrl(id)).replace(/\/+$/, "");
    const found = new Map<string, Chapter>();
    for (const match of html.matchAll(/href="([^"#?]+)"/g)) {
      const href = match[1];
      if (!href.includes(seriesPath + "/") && !/(chapter|chap|bolum|episode)[-\/]?\d/i.test(href)) continue;
      const url = absoluteUrl(href, this.config.baseUrl);
      if (found.has(url)) continue;
      const number = parseChapterNumber(url) ?? found.size + 1;
      found.set(url, {
        id: url,
        index: found.size,
        number,
        language,
        webUrl: url,
      });
    }
    return [...found.values()];
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = this.normaliseId(contentId);
    const html = await this.fetchHtml(this.seriesUrl(id));
    const language = this.config.language ?? "en";

    // A Next.js site ships its chapters in the page payload. Where the title
    // paginates the rendered rows (`?page=2`, 100 at a time), the payload only
    // describes the page that was fetched, so the pages are walked and merged.
    if (this.config.nextData || this.config.paginatedChapters) {
      const fromData = chaptersFromNextData(html, language, this.config.baseUrl);
      const walked = this.config.paginatedChapters
        ? await this.paginatedChapters(id, html, language).catch(() => fromData)
        : fromData;
      // A paginated title's first page is only the first 100 rows: the walk is
      // the complete answer whenever it found more than the page showed.
      if (walked.length > fromData.length) return walked;
      if (fromData.length > 0) return fromData;
    }

    if (this.config.chapterApi) {
      // `/api/comics/1086947/chapters` → every chapter, any language of markup.
      const comicId = nextComicId(html) ?? (/(\d{5,})/.exec(id)?.[1] ?? "");
      if (comicId) {
        const response = await this.client
          .get(`${this.config.baseUrl}/api/comics/${comicId}/chapters`)
          .catch(() => null);
        if (response?.ok) {
          const payload = await response
            .json<{ chapters?: { chapterNumber?: string | number; title?: string | null; slug?: string; date?: string; pageCount?: number }[] }>()
            .catch(() => null);
          const list = payload?.chapters ?? [];
          if (list.length > 0) {
            return list
              .map((entry) => {
                const number = Number(entry.chapterNumber ?? 0);
                const slug = entry.slug ?? `chapter-${number}`;
                const url = `${this.config.baseUrl}/${id.replace(/^\/+|\/+$/g, "")}/${slug}`;
                return {
                  id: url,
                  index: 0,
                  number,
                  title: entry.title?.trim() || (number ? `Chapter ${number}` : undefined),
                  language,
                  date: entry.date ? new Date(entry.date) : undefined,
                  webUrl: url,
                } as Chapter;
              })
              .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
              .map((chapter, index) => ({ ...chapter, index }));
          }
        }
      }
    }

    const inline = parseChapters(html, this.config.baseUrl, language, id);
    if (inline.length > 0) return inline;

    // Several installs of this theme keep the list empty on the page and load it
    // over admin-ajax.php with the same `manga_get_chapters` action Madara uses.
    const postId =
      html.match(/rating-post-id"\s+value="(\d+)"/)?.[1] ??
      html.match(/data-post-id="(\d+)"/)?.[1] ??
      html.match(/"manga_id"\s*:\s*"?(\d+)/)?.[1];
    if (postId) {
      const response = await this.client
        .post(
          `${this.config.baseUrl}/wp-admin/admin-ajax.php`,
          `action=manga_get_chapters&manga=${encodeURIComponent(postId)}`,
          {
            headers: {
              "X-Requested-With": "XMLHttpRequest",
              "Content-Type": "application/x-www-form-urlencoded",
              Referer: this.seriesUrl(id),
            },
          }
        )
        .catch(() => null);
      if (response) {
        const payload =
          (await response.json<{ data?: string }>().catch(() => null))?.data ?? "";
        const chapters = parseChapters(payload, this.config.baseUrl, language);
        if (chapters.length > 0) return chapters;
      }
    }

    // This family of skins also publishes a JSON chapter index next to the page.
    const slugOnly = (html.match(/\/api\/comics\/([^"'\/]+)\/chapters/)?.[1] ??
      id.replace(/^(manga|series|comic|comics|catalogue)\//, "")).replace(/\/+$/, "");
    const json = await this.client
      .get(`${this.config.baseUrl}/api/comics/${slugOnly}/chapters`)
      .catch(() => null);
    if (json?.ok) {
      const payload = await json
        .json<{ data?: { chapters?: { chapter_num?: number; chapter_name?: string; chapter_slug?: string; updated_at?: string }[] } }>()
        .catch(() => null);
      const list = payload?.data?.chapters ?? [];
      if (list.length > 0) {
        const chapters: Chapter[] = list
          .slice()
          .sort((a, b) => (a.chapter_num ?? 0) - (b.chapter_num ?? 0))
          .map((entry, index) => {
            const slug = entry.chapter_slug ?? `chapter-${entry.chapter_num ?? index + 1}`;
            const url = `${this.config.baseUrl}/${id.replace(/\/+$/, "")}/${slug}`;
            return {
              id: url,
              index,
              number: entry.chapter_num ?? index + 1,
              title: entry.chapter_name ?? undefined,
              language,
              date: entry.updated_at ? new Date(entry.updated_at) : undefined,
              webUrl: url,
            };
          });
        return chapters;
      }
    }

    const siblings = this.siblingChapterLinks(html, id, language);
    if (siblings.length > 0) return siblings;


    throw new ChapterUnavailableError(`No chapters on ${this.config.name} yet.`);
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const url = chapterId.startsWith("http")
      ? chapterId
      : absoluteUrl(chapterId, this.config.baseUrl);
    const html = await this.fetchHtml(url);
    const themed = parsePages(html, this.config.baseUrl);
    const fromHost = this.config.pageHost ? this.pagesFromHost(html) : [];
    // Whichever route finds more pages wins: a lone site logo is not a chapter.
    const pages = fromHost.length > themed.length ? fromHost : themed;
    if (pages.length === 0) {
      throw new ChapterUnavailableError(
        `${this.config.name} did not return any page images for this chapter.`
      );
    }
    return pages.map((page) => ({ url: page }));
  }

  /**
   * Chapters parsed straight from a page's rendered rows (`/chapter/<n>` anchors).
   * Used where the payload does not describe the rows a page shows: Next.js
   * installs that paginate the list render page 2's rows without describing them
   * in their flight payload.
   */
  private chapterAnchors(html: string, base: string, language: string): Chapter[] {
    const byNumber = new Map<number, Chapter>();
    for (const match of html.matchAll(/(?:href="([^"]*\/chapter\/(\d+(?:\.\d+)?)[^"]*)")/g)) {
      const number = Number(match[2]);
      if (!Number.isFinite(number) || byNumber.has(number)) continue;
      const url = match[1].startsWith("http")
        ? match[1]
        : `${base.replace(/\/+$/, "")}${match[1].startsWith("/") ? "" : "/"}${match[1]}`;
      byNumber.set(number, {
        id: url,
        index: 0,
        number,
        title: `Chapter ${match[2]}`,
        language,
        webUrl: url,
      });
    }
    return [...byNumber.values()].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  }

  /**
   * Walks `?page=1…N` on a title and merges the chapter rows each page renders.
   *
   * The first page also carries `chapterCount` in its payload, which says when to
   * stop — the last page is often a single row that is *not* the first chapter,
   * so "a page with no new numbers" is the stop signal, not the row count.
   */
  private async paginatedChapters(
    id: string,
    firstHtml: string,
    language: string
  ): Promise<Chapter[]> {
    const seen = new Map<number, Chapter>();

    const absorb = (html: string): void => {
      // The payload first (it carries titles and dates), then the rendered rows,
      // which is the only description of later pages on some installs.
      const rows = [
        ...chaptersFromNextData(html, language, this.config.baseUrl),
        ...this.chapterAnchors(html, this.config.baseUrl, language),
      ];
      for (const chapter of rows) {
        const number = chapter.number ?? -1;
        if (number < 0 || seen.has(number)) continue;
        seen.set(number, chapter);
      }
    };

    absorb(firstHtml);

    const total = Number(
      /"chapterCount"\s*:\s*(\d+)/.exec(nextFlight(firstHtml))?.[1] ??
        /chapterCount\\?":\s*(\d+)/.exec(firstHtml)?.[1] ??
        0
    );
    const perPage = Math.max(seen.size, 1);
    const maxPages = total > 0 ? Math.min(Math.ceil(total / perPage) + 1, 25) : 25;

    const base = this.seriesUrl(id).replace(/\?.*$/, "");
    for (let page = 2; page <= maxPages; page += 1) {
      if (total > 0 && seen.size >= total) break;
      const html = await this.fetchHtml(`${base}?page=${page}`).catch(() => "");
      if (!html) break;
      const before = seen.size;
      absorb(html);
      if (seen.size === before) break;
    }

    return [...seen.values()]
      .sort((left, right) => (left.number ?? 0) - (right.number ?? 0))
      .map((chapter, index) => ({ ...chapter, index }));
  }

  // ================================ Helpers ================================

  /**
   * Sites whose catalogue is the home page with CSS-background covers: read the
   * cards' own `title` attributes instead of looking for `<img>` tags.
   */
  protected itemsFromCardTitles(html: string): Item[] {
    const base = this.config.baseUrl;
    const items: Item[] = [];
    const seen = new Set<string>();
    for (const match of html.matchAll(/<a[^>]+href="([^"#?]+)"[^>]*>/g)) {
      const tag = match[0];
      const href = match[1];
      const title = tag.match(/title="([^"]{2,120})"/)?.[1] ?? tag.match(/alt="([^"]{2,120})"/)?.[1];
      if (!title) continue;
      if (!this.config.contentPath || !this.config.contentPath.test(href)) continue;
      const id = href.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+|\/+$/g, "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      items.push({
        id,
        title: title.replace(/\s+/g, " ").trim(),
        webUrl: absoluteUrl(href, base),
        rating: this.rating,
      } as Item);
    }
    return items;
  }

  /**
   * Theme selectors first, then the label-free fallback: skins rename their card
   * class often, but a cover image inside a link into a content path does not.
   */
  protected parseItems(html: string): Item[] {
    if (this.config.contentPath) {
      const cards = this.itemsFromCardTitles(html);
      if (cards.length > 0) return cards;
    }
    const themed = parseListing(html, this.config.baseUrl, this.rating);
    return themed.length > 0
      ? themed
      : parseListingFallback(
          html,
          this.config.baseUrl,
          this.rating,
          this.config.contentDepth ?? 2,
          !this.config.allowImagelessCards
        );
  }

  protected get rating(): ContentRating {
    return this.config.rating ?? ContentRating.MATURE;
  }

  protected async listingPath(
    request: { query?: string; sort?: { key: string }; filters?: unknown },
    page: number,
    fallbackSort = "popular",
    catalogueOverride?: string
  ): Promise<string> {
    const filters = ((request.filters ?? {}) as Filters) ?? {};
    const base = this.config.baseUrl;
    const catalogue = catalogueOverride ?? this.config.cataloguePath ?? "/manga/";
    const genrePath = this.config.genrePath ?? (await this.detectGenrePath());
    const query = request.query?.trim();
    const genre = filters.genres?.include?.[0];
    const status = filters.status?.trim();
    const type = filters.type?.trim();
    const pagePath = page > 1 ? `page/${page}/` : "";
    const params = new QueryBuilder();
    const sort = request.sort?.key ?? fallbackSort;
    if (sort === "latest") params.set("order", "update");
    else if (sort === "title") params.set("order", "title");
    else params.set("order", "popular");
    if (status) params.set("status", status);
    if (type) params.set("type", type);
    const suffix = `?${params.toString()}`;

    if (query) {
      const queryParams = new QueryBuilder();
      queryParams.set(this.config.searchParam ?? "s", query);
      if (status) queryParams.set("status", status);
      const searchBase = this.config.searchPath ?? "/";
      return `${base}${searchBase}${searchBase.endsWith("/") ? "" : "/"}${pagePath}?${queryParams.toString()}`;
    }
    if (genre) {
      const path = genrePath.endsWith("/") ? genrePath : `${genrePath}/`;
      return `${base}${path}${encodeURIComponent(genre)}${pagePath ? `/${pagePath}` : ""}${suffix}`;
    }
    return `${base}${catalogue}${pagePath}${suffix}`;
  }

  /**
   * Themes differ on where the catalogue lives — `/manga/`, `/series/`,
   * `/comics/`, `/catalogue/` — and some sites only list titles on the home
   * page. Every plausible path is tried in turn until one returns items.
   */
  protected async listingCandidates(
    request: { query?: string; sort?: { key: string }; filters?: unknown },
    page: number,
    fallbackSort = "popular"
  ): Promise<string[]> {
    const paths = [
      await this.listingPath(request, page, fallbackSort),
      // A configured catalogue wins; the rest are discovery fallbacks so a site
      // that moved its listing still resolves instead of showing an empty feed.
      ...(this.config.cataloguePath ? [] : [await this.listingPath(request, page, fallbackSort, "/")]),
      await this.listingPath(request, page, fallbackSort, "/series/"),
      await this.listingPath(request, page, fallbackSort, "/comics/"),
      await this.listingPath(request, page, fallbackSort, "/comic/"),
    ];
    return [...new Set(paths)];
  }

  private genrePathCache?: string;


  /**
   * Sites disagree on where their genre listings live — `/manga-genre/`,
   * `/genre/` and `/genres/` all ship in the wild — so the path is read from
   * the site's own home page once and reused.
   */
  protected async detectGenrePath(): Promise<string> {
    if (this.genrePathCache) return this.genrePathCache;
    this.genrePathCache = "/manga-genre/";
    try {
      const html = await this.fetchHtml(`${this.config.baseUrl}/`);
      const match = html.match(/href="[^"]*?\/(manga-genre|genres|genre)\//i);
      if (match) this.genrePathCache = `/${match[1].toLowerCase()}/`;
    } catch {
      /* keep the default */
    }
    return this.genrePathCache;
  }

  /**
   * The site's own genre vocabulary, read once and awaited.
   *
   * `MADARA_GENRES` is a *shared* fallback, and these sites were previously all
   * served exactly it — the same 38 labels everywhere, whether or not the site
   * uses them. It now only covers a site whose home page cannot be read at all.
   * The read is awaited rather than kicked off in the background: the search
   * screen is the only caller, and a background fill raced it, handing back the
   * shared list the first time it was asked.
   */
  private cachedGenres(): Promise<LabeledOption[]> {
    if (this.config.genres?.length) return Promise.resolve(this.config.genres);
    if (!this.genreRequest) {
      this.genreRequest = (async () => {
        // The directory may hang off its own page rather than the home page.
        const bases = [`${this.config.baseUrl}/`, `${this.config.baseUrl}/genres`, `${this.config.baseUrl}/genre`];
        for (const path of bases) {
          const html = await this.fetchHtml(path).catch(() => "");
          if (!html) continue;
          const found = parseGenreOptions(html, this.config.baseUrl);
          if (found.length >= 4) return found;
        }
        return MADARA_GENRES.map((id) => ({ id, title: titleCase(id) }));
      })();
    }
    return this.genreRequest;
  }

  private genreRequest?: Promise<LabeledOption[]>;

  protected normaliseId(contentId: string): string {
    const trimmed = (contentId ?? "").trim();
    if (!trimmed) return "";
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+|\/+$/g, "");
    }
    return trimmed.replace(/^\/+|\/+$/g, "");
  }

  /**
   * Readers that render page images from a dedicated CDN: every URL on that host
   * is a page, in document order.
   */
  protected pagesFromHost(html: string): string[] {
    const host = this.config.pageHost ?? "";
    const escaped = host.replace(/\./g, "\\.");
    const pattern = new RegExp(
      `https?://[^"'\\s]*${escaped}[^"'\\s]*?\\.(?:jpg|jpeg|png|webp)`,
      "gi"
    );
    const seen = new Set<string>();
    const pages: string[] = [];
    for (const match of html.matchAll(pattern)) {
      const url = match[0];
      if (seen.has(url) || /\/covers?\/|\/cover\/|logo|banner|avatar|favicon/i.test(url)) continue;
      seen.add(url);
      pages.push(url);
    }
    return pages;
  }

  protected seriesUrl(id: string): string {
    const cleaned = id.replace(/^\/+|\/+$/g, "");
    // Listings already hand back a section-qualified id (`catalogue/x`,
    // `manga/x`, `series/x`); only a bare slug needs the configured prefix.
    if (cleaned.includes("/")) return `${this.config.baseUrl}/${cleaned}/`;
    const seriesPath = this.config.seriesPath ?? "manga";
    return `${this.config.baseUrl}/${seriesPath}/${cleaned}/`;
  }

  protected async fetchHtml(url: string): Promise<string> {
    const response = await this.client.get(url);
    const body = await response.text();
    if (this.looksLikeChallenge(body)) throw new CloudflareError(`${this.config.baseUrl}/`);
    if (!response.ok && response.status >= 400) {
      throw new Error(`${this.config.name} answered ${response.status} for ${url}`);
    }
    return body;
  }

  /**
   * A Cloudflare challenge is a defined outcome, not a parse failure: it has to
   * reach the app so it can open `cloudflareResolutionURL` (docs → capabilities).
   */
  protected swallowUnlessChallenge(error: unknown): "" {
    if (/cloudflare/i.test(String((error as any)?.name ?? "")) || /cloudflare/i.test(String(error))) {
      throw error;
    }
    return "";
  }

  protected looksLikeChallenge(body: string): boolean {
    // A challenge page is a small interstitial document (~5 kB); full pages are
    // content, and scanning them for challenge strings only creates false hits.
    if (body.length > 20_000) return false;
    return /just a moment|cf-browser-verification|challenge-platform|checking your browser|cf_chl_opt|cf-mitigated/i.test(
      body
    );
  }
}

// ============================ Next.js payloads ============================

/**
 * The React flight payload a Next.js page embeds as `self.__next_f.push([1,"…"])`
 * chunks, concatenated and unescaped. This is the same data the browser hydrates
 * from, so it is complete where the rendered page is paginated.
 */
function nextFlight(html: string): string {
  const chunks: string[] = [];
  const pattern = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  for (const match of html.matchAll(pattern)) {
    try {
      chunks.push(JSON.parse(match[1]) as string);
    } catch {
      // A truncated chunk is not worth failing the whole page over.
    }
  }
  return chunks.join("");
}

/** The numeric `comicId` the payload attaches to the chapter widget. */
function nextComicId(html: string): string | undefined {
  return /"comicId"\s*:\s*(\d+)/.exec(nextFlight(html))?.[1];
}

interface NextSeries {
  title?: string;
  description?: string;
  cover?: string;
  chapters: {
    id?: string | number;
    /** `153` on one install, `"3.00"` on another. */
    number?: string | number;
    /** The other spelling of the same field. */
    chapterNumber?: string | number;
    title?: string | null;
    /** Full path (`/chapter-detail/6b0a…`) or a bare slug (`chapter-3`). */
    href?: string;
    slug?: string;
    datetime?: string;
    date?: string;
    pagesCount?: number;
    sourceName?: string;
  }[];
}

/** Reads the series object (title, synopsis, cover, chapters) out of the payload. */
function nextSeriesData(html: string): NextSeries {
  const flight = nextFlight(html);
  const out: NextSeries = { chapters: [] };
  if (!flight) return out;

  const str = (key: string) => {
    const match = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(flight);
    return match ? match[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\") : undefined;
  };
  const cover = (() => {
    const match = /"(?:cover|coverImage|image|thumbnail)"\s*:\s*"((?:[^"\\]|\\.)*\.(?:webp|jpe?g|png)[^"]*)"/i.exec(flight);
    return match ? match[1].replace(/\\\//g, "/") : undefined;
  })();

  out.title = str("title");
  out.description = str("description") ?? str("synopsis");

  // Some installs publish no synopsis in the payload at all — their series page
  // only carries the SEO description. A one-line summary beats an empty one.
  if (!out.description) {
    const meta = /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']{20,})["']/i.exec(html);
    if (meta) out.description = meta[1].replace(/\\u0026/g, "&").replace(/\s+/g, " ").trim();
  }
  out.cover = cover;
  if (cover && !/^https?:/i.test(cover)) out.cover = `https://${cover.replace(/^\/+/, "")}`;

  const start = flight.indexOf('"chapters":[');
  if (start === -1) return out;

  // Walk the array at brace depth so nested `sources` entries stay with their
  // parent chapter instead of becoming chapters of their own.
  let depth = 0;
  let entryStart = -1;
  for (let index = start + 11; index < flight.length; index += 1) {
    const char = flight[index];
    if (char === "{") {
      if (depth === 0) entryStart = index;
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0 && entryStart !== -1) {
        const raw = flight.slice(entryStart, index + 1);
        try {
          out.chapters.push(JSON.parse(raw));
        } catch {
          // Skip a malformed entry; the rest of the list still counts.
        }
        entryStart = -1;
      }
    } else if (char === "]" && depth === 0) {
      break;
    }
  }
  return out;
}

/** One chapter per chapter number: the payload lists every source that hosts it. */
function chaptersFromNextData(html: string, language: string, base: string): Chapter[] {
  const data = nextSeriesData(html);
  if (data.chapters.length === 0) return [];

  const byNumber = new Map<number, Chapter>();
  for (const entry of data.chapters) {
    // Four installs, four shapes: a full path, an id, or a bare slug that hangs
    // off the series' own URL.
    const href =
      entry.href ??
      entry.slug ??
      (entry.id !== undefined && entry.id !== null && !/^\d+$/.test(String(entry.id))
        ? `/chapter-detail/${entry.id}`
        : entry.slug);
    if (!href) continue;
    const number =
      Number(entry.number ?? entry.chapterNumber) ||
      Number(/(?:chapter|chap\.?|ch\.?|c\.?|episode|ep\.?|#)\s*(\d+(?:\.\d+)?)/i.exec(entry.title ?? "")?.[1]) ||
      Number(/(\d+(?:\.\d+)?)/.exec(String(entry.slug ?? ""))?.[1]) ||
      0;
    const url = href.startsWith("http")
      ? href
      : href.startsWith("/")
        ? `${base.replace(/\/+$/, "")}${href}`
        : `${base.replace(/\/+$/, "")}/${href.replace(/^\/+/, "")}`;
    const previous = byNumber.get(number);
    if (previous) continue;
    byNumber.set(number, {
      id: url,
      index: 0,
      number,
      title: entry.title?.trim() || (number ? `Chapter ${number}` : undefined),
      language: entry.sourceName ? `${language}` : language,
      date: entry.datetime || entry.date ? new Date(entry.datetime ?? entry.date ?? "") : undefined,
      webUrl: url,
    });
  }

  return [...byNumber.values()]
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
    .map((chapter, index) => ({ ...chapter, index }));
}
