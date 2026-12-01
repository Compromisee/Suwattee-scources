"use httpclient";

/**
 * MangaPill for Suwatte.
 *
 * Plain server-rendered HTML: `/search` for the directory, `/manga/{id}/{slug}`
 * for details and chapters, `/chapters/...` for the reader. Selectors were
 * cross-checked against Mantton's MangaPill runner (MIT) and the live markup.
 */
import {
  Chapter,
  ChapterUnavailableError,
  Content,
  ContentRating,
  ContentStatus,
  ContentType,
  Delegate,
  HomePage,
  ItemListRequest,
  PagedItemList,
  PickerFilter,
  ReadingMode,
  SearchFilter,
  SearchRequest,
  SelectFilter,
  SortOptions,
  SourceConfiguration,
  SourceInfo,
  Tag,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";
import { load } from "cheerio";

import { BASE_URL, GENRES, STATUS_OPTIONS, TYPE_OPTIONS } from "./constants";
import { info } from "./info";

const PAGE_SIZE = 50;
/**
 * MangaPill has no paged "browse everything" listing — `/search` only answers
 * when at least one facet is set — so the feeds read the homepage's own
 * "New Chapters" and "Trending" rails, and discovery happens through search.
 */
const FEEDS = [
  { id: "new-chapters", title: "New Chapters" },
  { id: "trending", title: "Trending" },
];

export default class MangaPill implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 4, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 500 },
  });

  /**
   * Cloudflare: the app opens this page to clear a challenge, then reuses the
   * cookies it earns for every request this source makes.
   */
  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${BASE_URL}/`,
      cloudflareResolutionURL: `${BASE_URL}/`,
    };
  }

  // =============================== Home Page ===============================

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: FEEDS.map((feed) => ({
        id: feed.id,
        title: feed.title,
        content: { list: { key: feed.id } },
      })),
    };
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const home = load(await this.fetch(`${BASE_URL}/`));
    const items = this.homeRail(home, request.key === "trending" ? "Trending" : "New Chapters");
    return { items, isLastPage: true };
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return {
      options: [
        { id: "new-chapters", title: "New Chapters" },
        { id: "trending", title: "Trending" },
      ],
      disableOrdering: true,
    };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    return [
      SearchFilter(
        "genres",
        "Genres",
        SelectFilter(
          GENRES.map((genre) => ({ id: genre, title: genre })),
          false
        )
      ),
      SearchFilter("type", "Type", PickerFilter(TYPE_OPTIONS)),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
    ];
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as Record<string, unknown>;
    return this.directory(
      {
        query: request.query?.trim() ?? "",
        genres: (filters.genres ?? []) as string[],
        type: (filters.type as string | undefined) ?? "",
        status: (filters.status as string | undefined) ?? "",
      },
      page
    );
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`${BASE_URL}/manga/${id}`));

    const title = $("h1").first().text().trim();
    if (title.length === 0) throw new Error("MangaPill did not return this title.");

    const cover =
      $("img[data-src]").first().attr("data-src") ??
      $("img[data-src]").first().attr("src") ??
      "";

    const additionalTitles = $("h1 + div.text-sm, h1 + div").first().text().trim();
    const summary = $("p.text--secondary, p.text-secondary").first().text().trim();

    const label = (name: string) =>
      $(`label:contains("${name}")`).first().next().text().trim() || undefined;
    const type = label("Type");
    const status = label("Status");
    const year = label("Year");

    const genres: Tag[] = $('a[href*="genre="]')
      .toArray()
      .map((element) => $(element).text().trim())
      .filter((genre) => genre.length > 0)
      .map((genre) => ({ id: genre, title: genre }));

    return {
      title,
      coverImage: cover,
      webUrl: `${BASE_URL}/manga/${id}`,
      rating: ContentRating.EVERYONE,
      status: toStatus(status),
      contentType: ContentType.MANGA,
      readingMode: type?.toLowerCase() === "manhwa" ? ReadingMode.VERTICAL : ReadingMode.PAGED_MANGA,
      summary,
      additionalTitles: additionalTitles && additionalTitles !== title ? [additionalTitles] : [],
      genres,
      additionalDetails: {
        ...(type ? { Type: capitalise(type) } : {}),
        ...(year ? { Year: year } : {}),
        ...(status ? { Status: capitalise(status) } : {}),
      },
    };
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`${BASE_URL}/manga/${id}`));

    const anchors = $('#chapters a[href^="/chapters/"]').toArray();
    if (anchors.length === 0) {
      throw new ChapterUnavailableError("MangaPill has no chapters for this title yet.");
    }

    // The site lists newest first; chapters are re-indexed oldest-first below.
    return anchors
      .map((element) => {
        const href = $(element).attr("href") ?? "";
        const text = $(element).text().trim();
        const number = Number(text.match(/(\d+(?:\.\d+)?)\s*$/)?.[1] ?? NaN);
        return {
          id: href,
          index: 0,
          number: Number.isFinite(number) ? number : -1,
          title: text,
          webUrl: `${BASE_URL}${href}`,
        } satisfies Chapter;
      })
      .reverse()
      .map((chapter, index) => ({ ...chapter, index }));
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const path = chapterId.startsWith("http") ? chapterId : `${BASE_URL}${chapterId}`;
    const $ = load(await this.fetch(path));

    const pages = $("img.js-page, picture img, #chapter-container img")
      .toArray()
      .map((element) => $(element).attr("data-src") ?? $(element).attr("src") ?? "")
      .filter((url) => url.startsWith("http"));

    const unique = pages.filter((url, index) => pages.indexOf(url) === index);
    if (unique.length === 0) {
      throw new ChapterUnavailableError("MangaPill returned no pages for this chapter.");
    }
    return unique.map((url) => ({ url }));
  }

  // ================================ Helpers ================================

  private async directory(
    options: { query?: string; genres?: string[]; type?: string; status?: string },
    page: number
  ): Promise<PagedItemList> {
    const query: string[] = [];
    const search = options.query ?? "";
    if (search.length > 0) query.push(`q=${encodeURIComponent(search)}`);

    const genres = (options.genres ?? []).filter((genre) => genre.length > 0);
    if (genres.length > 0) {
      query.push(...genres.map((genre) => `genre=${encodeURIComponent(genre)}`));
    } else if (search.length === 0 && !options.type && !options.status) {
      // `/search` answers nothing with every facet empty; "publishing" is the
      // widest facet the site accepts on its own.
      query.push("status=publishing");
    }

    if (options.type) query.push(`type=${encodeURIComponent(options.type)}`);
    if (options.status) query.push(`status=${encodeURIComponent(options.status)}`);
    query.push(`page=${page}`);

    const $ = load(await this.fetch(`${BASE_URL}/search?${query.join("&")}`));

    const items = $('a[href^="/manga/"]')
      .toArray()
      .map((element) => ({ element, href: $(element).attr("href") ?? "" }))
      .filter(({ href }) => /^\/manga\/\d+\/[^/]+$/.test(href))
      .filter(({ href }, index, all) => all.findIndex((other) => other.href === href) === index)
      .map(({ element, href }) => {
        const card = $(element).closest("div");
        const title =
          card.find("div.font-black").first().text().trim() || $(element).find("img").attr("alt")?.trim() || "";
        const cover = card.find("img").first().attr("data-src") ?? card.find("img").first().attr("src") ?? "";
        return {
          id: href.replace(/^\/manga\//, ""),
          title,
          coverImage: cover,
          webUrl: `${BASE_URL}${href}`,
          rating: ContentRating.EVERYONE,
        };
      })
      .filter((item) => item.title.length > 0);

    return { items, isLastPage: items.length < PAGE_SIZE };
  }

  /** Reads one of the homepage rails (`h2` heading followed by a card grid). */
  private homeRail($: ReturnType<typeof load>, heading: string): PagedItemList["items"] {
    const section = $("h2")
      .filter((_, element) => $(element).text().trim().toLowerCase().includes(heading.toLowerCase()))
      .first()
      .closest("section, div");

    const scope = section.length > 0 ? section : $("body");
    const seen = new Set<string>();
    const items: PagedItemList["items"] = [];

    scope.find('a[href^="/manga/"]').toArray().forEach((element) => {
      const href = $(element).attr("href") ?? "";
      if (!/^\/manga\/\d+\/[^/]+$/.test(href) || seen.has(href)) return;
      seen.add(href);
      const img = $(element).find("img").first();
      const title =
        (img.attr("alt") ?? "").trim() ||
        $(element).text().trim() ||
        href.split("/").pop() ||
        "";
      if (title.length === 0) return;
      items.push({
        id: href.replace(/^\/manga\//, ""),
        title: title.replace(/\s+/g, " "),
        coverImage: img.attr("data-src") || img.attr("src") || "",
        webUrl: `${BASE_URL}${href}`,
        rating: ContentRating.EVERYONE,
      });
    });

    return items;
  }

  private async fetch(url: string): Promise<string> {
    const response = await this.client.get(url);
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`MangaPill answered ${response.status} for ${url}`);
    }
    return body;
  }
}

function normaliseId(contentId: string): string {
  return (contentId ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^manga\//, "")
    .replace(/^\/+|\/+$/g, "");
}

function toStatus(value?: string): ContentStatus | undefined {
  switch ((value ?? "").toLowerCase()) {
    case "publishing":
    case "ongoing":
      return ContentStatus.ONGOING;
    case "finished":
    case "completed":
      return ContentStatus.COMPLETED;
    case "on hiatus":
    case "hiatus":
      return ContentStatus.HIATUS;
    case "discontinued":
    case "cancelled":
      return ContentStatus.CANCELLED;
    default:
      return undefined;
  }
}

function capitalise(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}
