"use httpclient";

/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */
import {
  Chapter,
  ChapterUnavailableError,
  Content,
  ContentRating,
  Delegate,
  HomePage,
  Item,
  ItemPageResponse,
  ItemListRequest,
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

import { MadaraAuth, looksLikeChallenge } from "./cloudflare";
import {
  BASE_URL,
  GENRE_OPTIONS,
  ORDERS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  TYPE_OPTIONS,
  USER_AGENT,
} from "./constants";
import { info } from "./info";
import {
  hasNextPage,
  parseChapterAjax,
  parseChapters,
  parseContent,
  parseListing,
  parseListingFallback,
  parsePages,
  parseSeriesMeta,
} from "./parsers";
import { buildListingPath } from "./search";
import { absoluteUrl, seriesUrl, slugFromId } from "./utils";

const HOME_KEY = "home";

const FEEDS = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest Updates" },
];

export default class MadaraDex implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      "User-Agent": USER_AGENT,
      Accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 3, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 750 },
    // Suwatte opens this page when Cloudflare answers with a challenge, then
    // reuses the cookies the reader earns there for every request below.
    cloudflareResolutionURL: `${BASE_URL}/`,
  });

  private auth = new MadaraAuth(this.client);

  constructor() {
    this.client.interceptors.request.use(async (request) => {
      const cookies = this.auth.jar();
      if (cookies.length > 0) {
        request.cookies.splice(0, request.cookies.length, ...cookies);
      }
      return request;
    });
  }

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${BASE_URL}/`,
      cloudflareResolutionURL: `${BASE_URL}/`,
      // Chapter images sit behind the same bot filter as the pages, so the
      // loader has to borrow this source's client for them.
      useClientForImageRequests: true,
    };
  }

  // =============================== Home Page ===============================

  /** Composed home page, plus the plain list feeds (see templates/madara). */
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
        { id: "home-latest", title: "Latest Releases", style: PageSectionStyle.HIGHLIGHT },
        { id: "home-popular", title: "Most Popular", style: PageSectionStyle.GRID },
        { id: "home-updated", title: "Recently Updated", style: PageSectionStyle.DETAIL_HORIZONTAL },
        { id: "home-browse", title: "Browse Everything", style: PageSectionStyle.GALLERY },
      ],
      isLastPage: true,
    };
  }

  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== HOME_KEY) throw new Error(`Unsupported page key: ${pageKey}`);
    if (!sectionKey.startsWith("home-")) throw new Error(`Unknown page section: ${sectionKey}`);
    const key = sectionKey === "home-popular" || sectionKey === "home-browse" ? "popular" : "latest";
    const list = await this.getItemList({ key }, 1);
    return list.items;
  }

  // ============================== Item Lists ===============================

  /**
   * Feeds fall back through the catalogue paths this theme uses (`/title/`,
   * `/all/`, the home page) and then through the label-free listing parser, so a
   * skin change cannot empty the home tab.
   */
  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const key = request.key ?? "popular";

    for (const path of await this.listingCandidates({ sort: { key } }, page, key)) {
      const html = await this.fetchHtml(path).catch(() => "");
      if (!html) continue;
      const items = this.parseItems(html);
      if (items.length > 0) return { items, isLastPage: !hasNextPage(html, page) };
    }
    return { items: [], isLastPage: true };
  }

  private parseItems(html: string) {
    const items = parseListing(html, BASE_URL);
    return items.length > 0 ? items : parseListingFallback(html, BASE_URL);
  }

  private listingCandidates(
    request: { query?: string; sort?: { key: string } },
    page: number,
    fallbackSort = "popular"
  ): Promise<string[]> | string[] {
    const paths = [
      buildListingPath(request, page, fallbackSort),
      `${BASE_URL}/${page > 1 ? `page/${page}/` : ""}?m_orderby=views`,
      `${BASE_URL}/all/${page > 1 ? `page/${page}/` : ""}?m_orderby=views`,
      `${BASE_URL}/manga/${page > 1 ? `page/${page}/` : ""}?m_orderby=views`,
    ];
    return [...new Set(paths)];
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORT_OPTIONS, disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    return [
      SearchFilter("genres", "Genres", SelectFilter(GENRE_OPTIONS, false)),
      SearchFilter("type", "Type", PickerFilter(TYPE_OPTIONS)),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
    ];
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    for (const path of await this.listingCandidates(request, page)) {
      const html = await this.fetchHtml(path).catch(() => "");
      if (!html) continue;
      const items = this.parseItems(html);
      if (items.length > 0) return { items, isLastPage: !hasNextPage(html, page) };
    }
    return { items: [], isLastPage: true };
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const id = normaliseId(contentId);
    const html = await this.fetchHtml(seriesUrl(id));
    return parseContent(html, id);
  }

  // ================================ Chapters ===============================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = normaliseId(contentId);
    const html = await this.fetchHtml(seriesUrl(id));

    const inline = parseChapters(html, id);
    if (inline.length > 0) {
      // The skin paginates the chapter list server-side, 80 to a page, and says
      // so ("Page 1 of 3 (171 chapters)"). Reading only what the first page
      // renders is what capped every title at 80 chapters.
      return this.allChapterPages(id, html);
    }

    // Themes that lazy-load the chapter list answer over admin-ajax.php with a
    // `data` field holding the markup.
    const meta = parseSeriesMeta(html);
    if (!meta.postId) {
      throw new ChapterUnavailableError("This title has no chapters on MadaraDex yet.");
    }

    const response = await this.client.post(
      `${BASE_URL}/wp-admin/admin-ajax.php`,
      `action=manga_get_chapters&manga=${encodeURIComponent(meta.postId)}`,
      {
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );
    const payload = (await response.json<{ data?: string }>().catch(() => null))?.data ?? "";
    const chapters = parseChapterAjax(payload, id);
    if (chapters.length === 0) {
      throw new ChapterUnavailableError("This title has no chapters on MadaraDex yet.");
    }
    return chapters;
  }

  /**
   * Walks `?mdxr_chapter_page=N` until the skin's own counter says it is done.
   *
   * The pager prints `Page 1 of 3 (171 chapters)` and links the next page, but
   * a link is only a hint: the loop is bounded by that printed total as well, so
   * a theme change cannot turn this into an unbounded crawl.
   */
  private async allChapterPages(id: string, first: string): Promise<Chapter[]> {
    const total = Number(/Page\s+\d+\s+of\s+(\d+)/i.exec(first)?.[1] ?? 0);

    /**
     * One order for every page. The default (newest-first) page 1 holds chapters
     * 171–92 and its page 2 holds 91–12, so mixing the default order for the
     * first page with an explicit order for the rest makes the offsets overlap —
     * which is how a 171-chapter title still came back with 91.
     */
    const pageUrl = (page: number) =>
      `${seriesUrl(id)}?mdxr_chapter_page=${page}&mdxr_chapter_order=number-asc`;

    const merged: Chapter[] = [];
    const seen = new Set<string>();
    const pages = total > 0 ? total : 1;

    for (let page = 1; page <= pages; page += 1) {
      const html = page === 1 ? await this.fetchHtml(pageUrl(1)).catch(() => "") : await this.fetchHtml(pageUrl(page)).catch(() => "");
      if (!html) break;
      const rows = parseChapters(html, id).filter((chapter) => !seen.has(chapter.id));
      if (rows.length === 0) break;
      rows.forEach((chapter) => seen.add(chapter.id));
      merged.push(...rows);
    }

    // Ascending by number, with the reader's own index rebuilt over the result.
    return merged
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
      .map((chapter, index) => ({ ...chapter, index }));
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const url = chapterId.startsWith("http") ? chapterId : absoluteUrl(chapterId);
    const html = await this.fetchHtml(url, { retryOnAuth: true });
    const pages = parsePages(html);
    if (pages.length === 0) {
      throw new ChapterUnavailableError(
        "MadaraDex did not return any page images. Refresh the chapter list and try again."
      );
    }
    return pages.map((page) => ({ url: page }));
  }

  // ================================ Helpers ================================

  private async fetchHtml(
    url: string,
    options: { cache?: string; retryOnAuth?: boolean } = {}
  ): Promise<string> {
    if (this.auth.needsRefresh()) {
      await this.auth.refresh().catch(() => undefined);
    }

    const response = await this.client.get(url);
    const body = await response.text();

    if (looksLikeChallenge(body)) {
      // Hand the challenge to the app: it opens the resolution URL and re-runs
      // the request once the reader has passed it.
      throw new CloudflareError(`${BASE_URL}/`);
    }

    if (response.status === 403 && options.retryOnAuth) {
      await this.auth.refresh();
      const retried = await this.client.get(url);
      const retriedBody = await retried.text();
      if (looksLikeChallenge(retriedBody)) throw new CloudflareError(`${BASE_URL}/`);
      return retriedBody;
    }

    if (!response.ok && response.status >= 400) {
      await this.auth.refresh().catch(() => undefined);
      throw new Error(`MadaraDex answered ${response.status} for ${url}`);
    }

    return body;
  }
}

/**
 * Ids are stored as `title/<slug>`. Old entries may hold a full URL, a bare
 * slug, or a slug with a trailing slash, so every read normalises first.
 */
function normaliseId(contentId: string): string {
  const trimmed = (contentId ?? "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+|\/+$/g, "");
  }
  if (trimmed.startsWith("title/")) return trimmed.replace(/\/+$/, "");
  return `title/${slugFromId(trimmed)}`;
}

export { ORDERS, ContentRating };
