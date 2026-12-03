/**
 * The Madara template.
 *
 * Madara (a.k.a. WP Manga) powers a large share of the English scanlation web.
 * Every install renders the same markup, so one implementation drives a whole
 * family of sources: a source folder supplies a small config (base URL, name,
 * genre vocabulary) and this class does the rest.
 *
 * Written for this repository against the theme's public markup; behaviour
 * cross-checked against keiyoushi/extensions-source `multisrc/madara` and
 * Mantton/SuwatteSources `template/madara`. No code is copied from either.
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
import { QueryBuilder } from "../../support/compat";

import {
  hasNextPage,
  parseChapters,
  parseContent,
  parseGenreOptions,
  parseListing,
  parseListingFallback,
  parsePages,
  parsePostId,
} from "./parsers";
import { MADARA_GENRES, absoluteUrl, titleCase } from "./utils";

export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export interface MadaraConfig {
  /** Source id shown by the app, e.g. `org.example` or a bare slug. */
  id: string;
  name: string;
  baseUrl: string;
  version?: number;
  language?: string;
  rating?: ContentRating;
  /** Genres to offer in search. Defaults to the site's own genre list. */
  genres?: LabeledOption[];
  /** Path holding the whole catalogue. Madara's default is `/title/`. */
  cataloguePath?: string;
  /** Genre prefix, e.g. `/genre/`. Detected from the site when omitted. */
  genrePath?: string;
  /** `true` when the theme lazy-loads chapters over admin-ajax.php. */
  chaptersViaAjax?: boolean;
  /** Sort keys the site exposes, in display order. */
  sorts?: LabeledOption[];
}

export const TYPES: LabeledOption[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
];

export const STATUSES: LabeledOption[] = [
  { id: "on-going", title: "Ongoing" },
  { id: "end", title: "Completed" },
  { id: "on-hold", title: "On Hold" },
  { id: "canceled", title: "Cancelled" },
];

const DEFAULT_SORTS: LabeledOption[] = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest" },
  { id: "rating", title: "Rating" },
  { id: "alphabet", title: "Title" },
];

const ORDER_BY: Record<string, string> = {
  popular: "views",
  latest: "latest",
  rating: "rating",
  alphabet: "alphabet",
};

const HOME_KEY = "home";

const HOME_SECTIONS = {
  featured: "home-latest",
  popular: "home-popular",
  updated: "home-updated",
  chapters: "home-chapters",
  browse: "home-browse",
} as const;

const FEEDS = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest Updates" },
];

/** Builds the `SourceInfo` the catalog reads for a given config. */
export function madaraInfo(config: MadaraConfig): SourceInfo {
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

export class MadaraSource implements Delegate {
  client: InstanceType<typeof HttpClient>;

  constructor(protected config: MadaraConfig) {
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

  // =============================== Home Page ===============================

  /**
   * A composed home page plus the plain lists — the shape the biggest lists in
   * the ecosystem ship. `content: { page }` makes the app call `getItemPage` for
   * the layout, then `getPageSectionItems` per section, so sections resolve
   * lazily instead of blocking the first paint.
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
        { id: HOME_SECTIONS.chapters, title: "Fresh Chapters", style: PageSectionStyle.LIST },
        { id: HOME_SECTIONS.browse, title: "Browse Everything", style: PageSectionStyle.GALLERY },
      ],
      isLastPage: true,
    };
  }

  /** Resolve one home-page section. Called once per section, on demand. */
  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== HOME_KEY) throw new Error(`Unsupported page key: ${pageKey}`);
    const key =
      sectionKey === HOME_SECTIONS.popular || sectionKey === HOME_SECTIONS.browse
        ? "popular"
        : "latest";
    if (!Object.values(HOME_SECTIONS).includes(sectionKey as never)) {
      throw new Error(`Unknown page section: ${sectionKey}`);
    }
    const list = await this.getItemList({ key }, 1);
    return list.items;
  }

  // ============================== Item Lists ===============================

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const key = request.key ?? "popular";
    for (const path of await this.listingCandidates({ sort: { key } }, page, key)) {
      const html = await this.fetchHtml(path).catch((error) => {
        if (process.env.CATALOG_DEBUG) console.error("  feed fetch failed", path, String(error).slice(0, 80));
        return this.swallowUnlessChallenge(error);
      });
      if (!html) continue;
      const items = this.parseItems(html);
      if (items.length > 0) return { items, isLastPage: !hasNextPage(html, page) };
    }
    return { items: [], isLastPage: true };
  }

  async getSortOptions(): Promise<SortOptions> {
    return { options: this.config.sorts ?? DEFAULT_SORTS, disableOrdering: true };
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

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const id = this.normaliseId(contentId);
    const html = await this.fetchHtml(this.seriesUrl(id));
    return parseContent(html, id, this.config.baseUrl, this.rating);
  }

  // ================================ Chapters ===============================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = this.normaliseId(contentId);
    const html = await this.fetchHtml(this.seriesUrl(id));
    const language = this.config.language ?? "en";

    const inline = parseChapters(html, this.config.baseUrl, language);
    if (inline.length > 0) return inline;

    // Themes that lazy-load chapters answer over admin-ajax.php with a `data`
    // field holding the same markup the page would have rendered.
    const postId = this.config.chaptersViaAjax ? parsePostId(html) : null;
    if (postId) {
      const response = await this.client
        .post(
          `${this.config.baseUrl}/wp-admin/admin-ajax.php`,
          `action=manga_get_chapters&manga=${encodeURIComponent(postId)}`,
          {
            headers: {
              "X-Requested-With": "XMLHttpRequest",
              "Content-Type": "application/x-www-form-urlencoded",
            },
          }
        )
        .catch(() => null);
      const payload = response
        ? ((await response.json<{ data?: string }>().catch(() => null))?.data ?? "")
        : "";
      const chapters = parseChapters(payload, this.config.baseUrl, language);
      if (chapters.length > 0) return chapters;
    }

    // Newer builds of this theme ship the chapter list as JSON and expose the
    // endpoint on the series page (`window.getChaptersUrl`).
    const jsonChapters = await this.chaptersFromJsonIndex(html, id, language);
    if (jsonChapters.length > 0) return jsonChapters;

    throw new ChapterUnavailableError(`No chapters on ${this.config.name} yet.`);
  }

  /**
   * Reads the JSON chapter index newer theme builds publish for the reader,
   * discovering the endpoint from the page markup when it is present.
   */
  private async chaptersFromJsonIndex(
    html: string,
    id: string,
    language: string
  ): Promise<Chapter[]> {
    const declared = html.match(/getChaptersUrl\s*=\s*['"]([^'"]+)['"]/)?.[1];
    const slug = html.match(/\/api\/comics\/([^"'\s/]+)\/chapters/)?.[1];
    const endpoint =
      declared ??
      (slug
        ? `${this.config.baseUrl}/api/comics/${slug}/chapters`
        : `${this.config.baseUrl}/api/comics/${id.replace(
            /^(manga|series|comic|comics|catalogue)\//,
            ""
          )}/chapters`);
    const response = await this.client.get(endpoint).catch(() => null);
    if (!response?.ok) return [];
    const payload = await response
      .json<{
        data?: {
          chapters?: {
            chapter_num?: number;
            chapter_name?: string;
            chapter_slug?: string;
            updated_at?: string;
          }[];
        };
      }>()
      .catch(() => null);
    const entries = payload?.data?.chapters ?? [];
    return entries
      .slice()
      .sort((a, b) => (a.chapter_num ?? 0) - (b.chapter_num ?? 0))
      .map((entry, index) => {
        const number = entry.chapter_num ?? index + 1;
        const url = `${this.config.baseUrl}/${id.replace(/\/+$/, "")}/${
          entry.chapter_slug ?? `chapter-${number}`
        }`;
        return {
          id: url,
          index,
          number,
          title: entry.chapter_name ?? undefined,
          language,
          date: entry.updated_at ? new Date(entry.updated_at) : undefined,
          webUrl: url,
        } as Chapter;
      });
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const url = chapterId.startsWith("http")
      ? chapterId
      : absoluteUrl(chapterId, this.config.baseUrl);
    const html = await this.fetchHtml(url);
    const pages = parsePages(html, this.config.baseUrl);
    if (pages.length === 0) {
      throw new ChapterUnavailableError(
        `${this.config.name} did not return any page images for this chapter.`
      );
    }
    return pages.map((page) => ({ url: page }));
  }

  // ================================ Helpers ================================

  protected get rating(): ContentRating {
    return this.config.rating ?? ContentRating.MATURE;
  }

  /**
   * Theme selectors first; if a new skin defeats them, fall back to the
   * structure every one of these sites keeps (a cover link into a content path).
   */
  protected parseItems(html: string) {
    const items = parseListing(html, this.config.baseUrl, this.rating);
    if (items.length > 0) return items;
    return parseListingFallback(html, this.config.baseUrl, this.rating);
  }

  /**
   * Madara folds every filter into whichever listing shape fits best, because
   * the theme ignores query parameters it does not use.
   */
  protected async listingPath(
    request: { query?: string; sort?: { key: string }; filters?: unknown },
    page: number,
    fallbackSort = "popular",
    catalogueOverride?: string
  ): Promise<string> {
    const filters = ((request.filters ?? {}) as Filters) ?? {};
    const order = ORDER_BY[request.sort?.key ?? fallbackSort] ?? "views";
    const query = request.query?.trim();
    const genre = filters.genres?.include?.[0];
    const type = filters.type?.trim();
    const status = filters.status?.trim();

    const pagePath = page > 1 ? `page/${page}/` : "";
    const params = new QueryBuilder();
    params.set("m_orderby", order);
    if (status) params.set("status", status);
    if (query) {
      params.set("s", query);
      params.set("post_type", "wp-manga");
    }
    const suffix = `?${params.toString()}`;
    const base = this.config.baseUrl;
    const catalogue = catalogueOverride ?? this.config.cataloguePath ?? "/title/";
    // No trailing slash after the slug: `/genre/action` and `/manga-genre/action`
    // both answer, while `/genre/action/` 404s on some installs.
    const genrePrefix = this.config.genrePath ?? (await this.detectGenrePath());

    if (query) return `${base}/${pagePath}${suffix}`;
    if (genre) return `${base}${genrePrefix}${encodeURIComponent(genre)}${pagePath ? `/${pagePath}` : ""}${suffix}`;
    if (type) return `${base}/tag/${encodeURIComponent(type)}/${pagePath}${suffix}`;
    return `${base}${catalogue}${pagePath}${suffix}`;
  }

  /**
   * Madara installs put the catalogue on `/title/`, `/all/`, `/manga/` or the
   * home page; every candidate is tried until one returns items.
   */
  protected async listingCandidates(
    request: { query?: string; sort?: { key: string }; filters?: unknown },
    page: number,
    fallbackSort = "popular"
  ): Promise<string[]> {
    const paths = [
      await this.listingPath(request, page, fallbackSort),
      await this.listingPath(request, page, fallbackSort, "/"),
      await this.listingPath(request, page, fallbackSort, "/manga/"),
      await this.listingPath(request, page, fallbackSort, "/comics/"),
    ];
    return [...new Set(paths)];
  }

  private genrePathCache?: string;

  /** Madara installs differ on where genres live: `/genre/` or `/manga-genre/`. */
  protected async detectGenrePath(): Promise<string> {
    if (this.genrePathCache) return this.genrePathCache;
    this.genrePathCache = "/genre/";
    try {
      const html = await this.fetchHtml(`${this.config.baseUrl}/`);
      const match = html.match(/href="[^"]*?\/(manga-genre|genres|genre)\//i);
      if (match) this.genrePathCache = `/${match[1].toLowerCase()}/`;
    } catch {
      /* keep the default */
    }
    return this.genrePathCache;
  }


  private genreRequest?: Promise<LabeledOption[]>;

  /**
   * The site's own genre directory, read once and awaited.
   *
   * `MADARA_GENRES` is a *shared* fallback — every Madara site was previously
   * served the identical list — so it only covers a site whose pages cannot be
   * read at all. Awaited rather than filled in the background: the search screen
   * is the only caller, and a background fill raced it.
   */
  private cachedGenres(): Promise<LabeledOption[]> {
    if (this.config.genres?.length) return Promise.resolve(this.config.genres);
    if (!this.genreRequest) {
      this.genreRequest = (async () => {
        // Madara's own search page lists every genre as a checkbox, so it is
        // tried before giving up on the shared fallback.
        const bases = [`${this.config.baseUrl}/`, `${this.config.baseUrl}/?s=&post_type=wp-manga`, `${this.config.baseUrl}/manga-genre/`];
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

  /** Ids are stored as `title/<slug>`; older entries may hold a full URL. */
  protected normaliseId(contentId: string): string {
    const trimmed = (contentId ?? "").trim();
    if (!trimmed) return "";
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed
        .replace(/^https?:\/\/[^/]+\//, "")
        .replace(/^\/+|\/+$/g, "");
    }
    if (trimmed.includes("/")) return trimmed.replace(/^\/+|\/+$/g, "");
    return `title/${trimmed.replace(/^\/+|\/+$/g, "")}`;
  }

  protected seriesUrl(id: string): string {
    return `${this.config.baseUrl}/${id.replace(/^\/+/, "")}/`;
  }

  protected async fetchHtml(url: string): Promise<string> {
    const response = await this.client.get(url);
    const body = await response.text();

    if (this.looksLikeChallenge(body)) {
      throw new CloudflareError(`${this.config.baseUrl}/`);
    }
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

export { absoluteUrl };
