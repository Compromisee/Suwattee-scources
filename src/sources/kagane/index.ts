"use httpclient";

/**
 * Kagane for Suwatte.
 *
 * Ported from the Kagane extension for Mihon by marbou92 (MHExtensions),
 * `src/en/kagane/Kagane.kt` + `KaganeDto.kt`, Apache-2.0.
 *   https://github.com/marbou92/MHExtensions
 * which in turn follows the keiyoushi extension conventions.
 * See "Attribution" in the repository README.
 */
import {
  Chapter,
  ChapterPage,
  ChapterUnavailableError,
  Content,
  Delegate,
  HomePage,
  Item,
  ItemListRequest,
  PagedItemList,
  PickerFilter,
  SearchFilter,
  SearchRequest,
  SelectFilter,
  SortOptions,
  SourceConfiguration,
  SourceInfo,
  UIForm,
  UIPicker,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";

import { KaganeApi, SearchBody, chapterIdFromPageUrl, withToken } from "./api";
import {
  CONTENT_RATINGS,
  FORMAT_OPTIONS,
  MIRRORS,
  MIRROR_STATUS_URL,
  PAGE_SIZE,
  SORTS,
  SOURCE_TYPES,
  STATUS_OPTIONS,
  STORE_MIRROR,
  USER_AGENT,
  WEB_URL,
} from "./constants";
import { info } from "./info";
import { toChapters, toContent, toItem, toPages } from "./parsers";

const FEED_SORTS: Record<string, string> = {
  popular: "total_views,desc",
  latest: "updated_at,desc",
};

export default class Kagane implements Delegate {
  static info: SourceInfo = info;

  private mirror = MIRRORS[0];

  client = new HttpClient({
    baseUrl: WEB_URL,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${WEB_URL}/`,
      // A browser never sends Origin on a document GET; a stray Origin is a
      // bot signal for Cloudflare, so upstream strips it too.
      "X-Requested-With": "XMLHttpRequest",
    },
    rateLimit: { permits: 3, period: 1 },
    timeout: 20_000,
    retries: { count: 1, delay: 600 },
    // The site sits behind a managed Cloudflare challenge. Suwatte opens this
    // page in a WebView, the reader clears it once, and the clearance cookie
    // (a long lived one) is reused for every request below.
    cloudflareResolutionURL: `${MIRRORS[0]}/`,
  });

  private api = new KaganeApi(this.client, MIRRORS[0]);

  constructor() {
    this.client.interceptors.request.use(async (request) => {
      if (request.headers.get("Origin")) request.headers.delete("Origin");
      return request;
    });
  }

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${this.mirror}/`,
      cloudflareResolutionURL: `${this.mirror}/`,
      // Page images are signed per chapter and served from a cache host, so the
      // loader has to borrow this client.
      useClientForImageRequests: true,
    };
  }

  // ================================ Settings ===============================

  async getSettingsPage(): Promise<UIForm> {
    const stored = await ObjectStore.string(STORE_MIRROR).catch(() => null);
    const current = stored ?? this.mirror;
    return {
      sections: [
        {
          header: "Mirror",
          footer:
            "All Kagane mirrors share one backend and one id space, so switching never breaks saved titles. If one stops answering, pick another — the site lists the current ones at " +
            MIRROR_STATUS_URL,
          views: [
            UIPicker({
              id: "mirror",
              title: "Mirror",
              options: MIRRORS.map((mirror) => ({ id: mirror, title: mirror.replace("https://", "") })),
              currentValue: current,
              defaultValue: MIRRORS[0],
            }),
          ],
        },
      ],
    };
  }

  async onFormSubmitted(_id: string, data: Record<string, unknown>): Promise<void> {
    const chosen = typeof data.mirror === "string" ? data.mirror : undefined;
    if (!chosen || !MIRRORS.includes(chosen)) return;
    this.mirror = chosen;
    this.api.setMirror(chosen);
    await ObjectStore.set(STORE_MIRROR, chosen).catch(() => undefined);
  }

  // =============================== Home Page ===============================

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: "popular", title: "Popular", content: { list: { key: "popular" } } },
        { id: "latest", title: "Latest Updates", content: { list: { key: "latest" } } },
      ],
    };
  }

  // ============================== Item Lists ===============================

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    await this.ensureMirror();
    const sort = FEED_SORTS[request.key ?? "popular"] ?? FEED_SORTS.popular;
    return this.runSearch({}, page, sort);
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return {
      options: SORTS.map((sort) => ({ id: sort.id, title: sort.title })),
      disableOrdering: true,
    };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    const [genres, tags] = await Promise.all([this.api.genres(), this.api.tags()]);

    const filters: SearchFilter[] = [
      SearchFilter(
        "format",
        "Format",
        SelectFilter(FORMAT_OPTIONS.map((format) => ({ id: format, title: format })))
      ),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
      SearchFilter(
        "content",
        "Content Rating",
        SelectFilter(CONTENT_RATINGS.map((rating) => ({ id: rating, title: capitalise(rating) })))
      ),
      SearchFilter(
        "source",
        "Source",
        PickerFilter(SOURCE_TYPES.map((type) => ({ id: type, title: type })))
      ),
    ];

    if (genres.length > 0) {
      filters.push(
        SearchFilter(
          "genres",
          "Genres",
          SelectFilter(
            genres.map((genre) => ({ id: genre.id, title: genre.genre_name })),
            true
          )
        )
      );
    }
    if (tags.length > 0) {
      filters.push(
        SearchFilter(
          "tags",
          "Tags",
          SelectFilter(
            tags
              .slice()
              .sort((a, b) => a.tag_name.localeCompare(b.tag_name))
              .map((tag) => ({ id: tag.id, title: tag.tag_name })),
            true
          )
        )
      );
    }

    return filters;
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    await this.ensureMirror();
    const filters = (request.filters ?? {}) as Record<string, any>;
    const body: SearchBody = {};

    if (request.query?.trim()) body.title = request.query.trim();

    const include = (key: string): string[] => (filters[key]?.include ?? []) as string[];
    const exclude = (key: string): string[] => (filters[key]?.exclude ?? []) as string[];

    if (include("genres").length) body.genres = { values: include("genres") };
    if (include("tags").length) body.tags = { values: include("tags") };
    if (include("format").length) body.format = include("format");
    if (include("status").length) body.upload_status = include("status");
    if (include("content").length) body.content_rating = include("content");
    if (include("source").length) body.source_type = include("source");

    // The API has no exclude parameter for genres, so an excluded genre is
    // filtered out of the page it appears on instead.
    const sort = SORTS.find((option) => option.id === request.sort?.key);
    const sortValue = sort?.value ? `${sort.value},desc` : undefined;

    const result = await this.runSearch(body, page, sortValue);

    const excludedGenres = exclude("genres");
    if (excludedGenres.length === 0) return result;

    return {
      ...result,
      items: result.items.filter((item) => {
        const genres = (item.context?.genres as string[] | undefined) ?? [];
        return !excludedGenres.some((genre) => genres.includes(genre));
      }),
    };
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    await this.ensureMirror();
    const seriesId = normaliseId(contentId);
    const details = await this.api.series(seriesId);
    return toContent(this.api.base, seriesId, details);
  }

  // ================================ Chapters ===============================

  async getChapters(contentId: string): Promise<Chapter[]> {
    await this.ensureMirror();
    const seriesId = normaliseId(contentId);
    const index = await this.api.booksIndex(seriesId);
    const chapters = toChapters(seriesId, index);
    if (chapters.length === 0) {
      throw new ChapterUnavailableError("Kagane lists no books for this title yet.");
    }
    return chapters;
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<ChapterPage[]> {
    await this.ensureMirror();
    const bookId = normaliseId(chapterId);
    const payload = await this.api.challenge(bookId);
    const pages = toPages(payload, bookId);
    if (pages.length === 0) {
      throw new ChapterUnavailableError(
        "Kagane returned an empty manifest. Clear the site's verification once in the app's browser, then retry."
      );
    }
    return pages;
  }

  // =============================== Images ==================================

  /**
   * Signed page URLs expire; a stale `token` query is swapped for the current
   * one before the image request goes out.
   */
  async willRequestImage(request: { url: string; headers?: Record<string, unknown> }) {
    const chapterId = chapterIdFromPageUrl(request.url);
    let url = request.url;
    if (chapterId && this.api.token) {
      url = withToken(url, this.api.token);
    }
    return {
      ...request,
      url,
      headers: {
        ...(request.headers as Record<string, string> | undefined),
        Referer: `${this.mirror}/`,
      },
    };
  }

  // ================================ Helpers ================================

  private async runSearch(
    body: SearchBody,
    page: number,
    sort?: string
  ): Promise<PagedItemList> {
    const response = await this.api.search(body, page, sort);
    const items = (response.content ?? []).map((book) => ({
      ...toItem(this.api.base, book),
      context: { seriesId: book.series_id },
    }));

    const totalPages = response.total_pages ?? 0;
    return {
      items,
      total: response.total_elements,
      isLastPage:
        response.last === true ||
        items.length < PAGE_SIZE ||
        (totalPages > 0 && page >= totalPages),
    };
  }

  /**
   * Mirror failover, once per session: the first host that answers at all is
   * used. A Cloudflare challenge counts as an answer, because the app can solve
   * it; a dead host (timeout, DNS) does not and the next mirror is tried.
   */
  private mirrorResolved = false;

  private async ensureMirror(): Promise<string> {
    if (this.mirrorResolved) return this.mirror;

    const stored = await ObjectStore.string(STORE_MIRROR).catch(() => null);
    const candidates = stored && MIRRORS.includes(stored) ? [stored, ...MIRRORS] : MIRRORS;

    for (const mirror of candidates) {
      try {
        const response = await this.client.get(`${mirror}/`, {
          timeout: 8_000,
          retries: 0,
          validateStatus: () => true,
        });
        // 200 is a live site, 403/503 is Cloudflare asking for verification —
        // both mean the host is there and the app can work with it.
        if (response.status < 500 || response.status === 503) {
          this.mirror = mirror;
          this.api.setMirror(mirror);
          this.mirrorResolved = true;
          return mirror;
        }
      } catch {
        // Dead host: try the next mirror.
      }
    }

    this.mirrorResolved = true;
    return this.mirror;
  }
}

function normaliseId(value: string): string {
  return (value ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^series\//, "")
    .replace(/\/reader\//, "/")
    .split(/[/?#]/)
    .filter(Boolean)
    .pop() ?? "";
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
