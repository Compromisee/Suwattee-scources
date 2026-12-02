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
    const genres = this.config.genres ?? this.cachedGenres();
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
    return parseContent(html, id, this.config.baseUrl, this.rating);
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

    const inline = parseChapters(html, this.config.baseUrl, language);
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

  private genreCache?: LabeledOption[];

  private cachedGenres(): LabeledOption[] {
    if (this.genreCache) return this.genreCache;
    this.genreCache = MADARA_GENRES.map((id) => ({ id, title: titleCase(id) }));
    void this.fetchHtml(`${this.config.baseUrl}/`)
      .then((html) => {
        const found = parseGenreOptions(html, this.config.baseUrl);
        if (found.length >= 8) this.genreCache = found;
      })
      .catch(() => undefined);
    return this.genreCache;
  }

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
