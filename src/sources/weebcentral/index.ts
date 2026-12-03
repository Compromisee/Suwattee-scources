"use httpclient";

/**
 * Weeb Central for Suwatte.
 *
 * Weeb Central is a server-rendered HTMX site: `/search/data` returns card
 * markup for the directory, `/series/{id}/{Slug}` is a title, `/chapters/{id}`
 * the reader and `/chapters/{id}/images?reading_style=long_strip` the page
 * list. Structure follows Mantton's Weeb Central runner (MIT).
 *
 * The home tab is a composed page rather than a list of sort feeds: a hero
 * rail (the site's weekly Hot list, which it renders title-only so the covers
 * are fetched from the title pages), a latest-updates rail, and a browse grid.
 * `/series/{ulid}/full-chapter-list` returns the complete list (371 chapters
 * for Blue Lock) but `/series/{ulid}/{Slug}/full-chapter-list` — the form the
 * title pages link to — answers `307 → /404`, so getChapters calls the
 * slug-less endpoint first and falls back to the title page.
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
  Item,
  ItemListRequest,
  ItemPageResponse,
  PagedItemList,
  PageSectionStyle,
  PickerFilter,
  ReadingMode,
  SearchFilter,
  SearchRequest,
  SortOptions,
  SourceConfiguration,
  SourceInfo,
  Tag,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";
import { load } from "cheerio";

import { BASE_URL, SORT_OPTIONS, STATUS_OPTIONS, USER_AGENT } from "./constants";
import { info } from "./info";
import { QueryBuilder } from "../../support/compat";

const PAGE_SIZE = 24;

/** Key of the composed home page; the sort feeds carry their own ids. */
const HOME_KEY = "home";

export default class WeebCentral implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 3, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 600 },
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

  /**
   * Home is a composed page (a hero rail, a latest rail and a browse grid), then
   * the sort feeds as their own tabs so nothing the site offers is lost.
   */
  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: HOME_KEY, title: "Home", content: { page: HOME_KEY } },
        ...SORT_OPTIONS.map((option) => ({
          id: option.id,
          title: option.title,
          content: { list: { key: option.id } },
        })),
      ],
    };
  }

  async getItemPage(key: string): Promise<ItemPageResponse> {
    if (key !== HOME_KEY) throw new Error(`Unknown page: ${key}`);
    return {
      sections: [
        { id: "home-hot", title: "Hot This Week", style: PageSectionStyle.HIGHLIGHT },
        { id: "home-latest", title: "Latest Updates", style: PageSectionStyle.DETAIL_HORIZONTAL },
        { id: "home-browse", title: "Browse Everything", style: PageSectionStyle.GRID },
      ],
      isLastPage: true,
    };
  }

  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== HOME_KEY) throw new Error(`Unsupported page key: ${pageKey}`);
    switch (sectionKey) {
      case "home-hot":
        return this.hotSeries();
      case "home-latest":
        return (await this.latestUpdates(1)).items;
      case "home-browse":
        return (await this.search({ sort: "Popularity" }, 1)).items;
      default:
        throw new Error(`Unknown page section: ${sectionKey}`);
    }
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const sort = SORT_OPTIONS.find((option) => option.id === request.key)?.id ?? "Popularity";
    return this.search({ sort }, page);
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORT_OPTIONS, disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    return [SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS))];
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as Record<string, unknown>;
    const status = (filters.status as string | undefined) ?? "";
    const sort = SORT_OPTIONS.some((option) => option.id === request.sort?.key)
      ? (request.sort?.key as string)
      : "Best Match";
    return this.search(
      {
        text: request.query?.trim() ?? "",
        sort,
        status,
      },
      page
    );
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`/series/${id}`));

    const title = $("h1").first().text().trim();
    if (title.length === 0) throw new Error("Weeb Central did not return this title.");

    const summary = $("li:has(strong:contains('Description')) p").first().text().trim();
    const cover =
      $("img[alt$='cover']").first().attr("src") ?? $("picture img").first().attr("src") ?? "";

    const value = (label: string): string =>
      $(`li:has(strong:contains('${label}')) a, li:has(strong:contains('${label}'))`)
        .first()
        .text()
        .replace(new RegExp(`^\\s*${label}[^:]*:\\s*`, "i"), "")
        .replace(/\s+/g, " ")
        .trim();

    const genres: Tag[] = $("li:has(strong:contains('Tag')) a")
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean)
      .map((genre) => ({ id: genre, title: genre }));

    const authors = $("li:has(strong:contains('Author')) a")
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean);

    const status = value("Status");
    const type = value("Type");

    // The site carries both licensed shounen and adult titles, so the source is
    // rated for the whole catalogue rather than per title.
    return {
      title,
      coverImage: cover,
      webUrl: `${BASE_URL}/series/${id}`,
      rating: ContentRating.MATURE,
      status: toStatus(status),
      contentType: toType(type),
      readingMode: ReadingMode.PAGED_MANGA,
      summary,
      genres,
      credits: authors.map((name) => ({ name, role: "Author" })),
      additionalDetails: type ? { Type: type } : {},
    };
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = normaliseId(contentId);

    // The slug-less endpoint is the one that answers with the whole list; the
    // `{ulid}/{Slug}` form linked from the title page 307s to /404. Fall back to
    // the title page's own (recent-only) list if both are refused.
    const ulid = id.split("/")[0];
    let $ = load(
      await this.fetch(`/series/${ulid}/full-chapter-list`, {
        "HX-Request": "true",
        Referer: `${BASE_URL}/series/${id}`,
      }).catch(() => "")
    );
    let anchors = $('a[href^="/chapters/"]').toArray();

    if (anchors.length === 0) {
      $ = load(await this.fetch(`/series/${id}`));
      anchors = $('a[href^="/chapters/"]').toArray();
    }

    const chapters = anchors
      .map((element) => {
        const card = $(element);
        const href = card.attr("href") ?? "";
        if (href.length === 0) return undefined;
        const label = (card.text().replace(/\s+/g, " ").match(/Chapter\s*[\d.]+/i)?.[0] ?? "").trim();
        const datetime = card.find("time").attr("datetime");
        return {
          id: href.replace(/^\/chapters\//, ""),
          index: 0,
          number: parseNumber(label),
          title: label || "Chapter",
          date: datetime ? new Date(datetime) : undefined,
          webUrl: `${BASE_URL}${href}`,
        } satisfies Chapter;
      })
      .filter(Boolean) as Chapter[];

    if (chapters.length === 0) {
      throw new ChapterUnavailableError("Weeb Central has no chapters listed for this title.");
    }

    // The site lists newest first.
    return chapters.reverse().map((chapter, index) => ({ ...chapter, index }));
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const id = chapterId.replace(/^https?:\/\/[^/]+\//, "").replace(/^chapters\//, "").split("/")[0];
    const $ = load(
      await this.fetch(`/chapters/${id}/images?is_prev=False&reading_style=long_strip`, {
        Referer: `${BASE_URL}/chapters/${id}`,
      })
    );

    const pages = $("img")
      .toArray()
      .map((element) => $(element).attr("src") ?? "")
      .filter((src) => src.startsWith("http") && !src.includes("broken_image"));

    if (pages.length === 0) {
      throw new ChapterUnavailableError("Weeb Central returned no pages for this chapter.");
    }
    return pages.map((url) => ({ url }));
  }

  // ================================ Helpers ================================

  /**
   * The Hot list (`/hot-series`) is rendered title-only — ten anchors and no
   * cover — so each entry's cover is lifted from its title page. Ten requests on
   * a home load, so they run as one batch with a short timeout each.
   */
  private async hotSeries(): Promise<Item[]> {
    const $ = load(
      await this.fetch("/hot-series?sort=weekly_views", { "HX-Request": "true" }).catch(() => "")
    );
    const entries = $('a[href^="/series/"]')
      .toArray()
      .map((element) => {
        const href = $(element).attr("href") ?? "";
        const match = href.match(/\/series\/([^/]+)\/([^/?#]+)/);
        if (!match) return undefined;
        return {
          id: `${match[1]}/${match[2]}`,
          title: $(element).text().replace(/\s+/g, " ").trim(),
        };
      })
      .filter(Boolean) as { id: string; title: string }[];

    const covers = await Promise.all(
      entries.map((entry) =>
        this.coverOf(entry.id).catch(() => "")
      )
    );

    return entries.map((entry, index) => ({
      id: entry.id,
      title: entry.title,
      coverImage: covers[index] || undefined,
      webUrl: `${BASE_URL}/series/${entry.id}`,
      rating: ContentRating.MATURE,
    }));
  }

  private async coverOf(id: string): Promise<string> {
    const $ = load(await this.fetch(`/series/${id}`));
    return $("img[alt$='cover']").first().attr("src") ?? $("picture img").first().attr("src") ?? "";
  }

  private latestUpdates(page: number): Promise<PagedItemList> {
    return this.listing(`/latest-updates/${page}`, page);
  }

  /** Latest Updates cards carry their own chapter rows, so this reads `article`s. */
  private async listing(path: string, page: number): Promise<PagedItemList> {
    const $ = load(await this.fetch(path, { "HX-Request": "true" }));
    const seen = new Set<string>();
    const items: PagedItemList["items"] = [];
    $("article").each((_, element) => {
      const card = $(element);
      const match = (card.find("a").first().attr("href") ?? "").match(/\/series\/([^/]+)\/([^/?#]+)/);
      if (!match) return;
      const id = `${match[1]}/${match[2]}`;
      if (seen.has(id)) return;
      seen.add(id);
      const title =
        card.find("div.text-lg, div[class*='text-ellipsis']").first().text().trim() ||
        decodeURIComponent(match[2]).replace(/-/g, " ");
      items.push({
        id,
        title,
        coverImage:
          card.find("source").first().attr("srcset") ?? card.find("img").first().attr("src") ?? "",
        webUrl: `${BASE_URL}/series/${id}`,
        rating: ContentRating.MATURE,
      });
    });
    return { items, isLastPage: items.length < PAGE_SIZE };
  }

  private async search(
    options: { text?: string; sort?: string; status?: string },
    page: number
  ): Promise<PagedItemList> {
    const params = new QueryBuilder()
      .set("limit", PAGE_SIZE)
      .set("offset", (page - 1) * PAGE_SIZE)
      .set("display_mode", "Full Display")
      .set("sort", options.sort ?? "Popularity")
      .set("order", "Descending");
    if (options.text) params.set("text", options.text.replace(/[!#:()]/g, " ").trim());
    if (options.status) params.set("included_status", options.status);

    const $ = load(await this.fetch(`/search/data?${params.toString()}`));

    const seen = new Set<string>();
    const items: PagedItemList["items"] = [];
    $("article").each((_, element) => {
      const card = $(element);
      const anchor = card.find("a").first();
      const href = anchor.attr("href") ?? "";
      const match = href.match(/\/series\/([^/]+)\/([^/?#]+)/);
      if (!match) return;
      const id = `${match[1]}/${match[2]}`;
      if (seen.has(id)) return;
      seen.add(id);
      const title =
        card.find("div.text-lg, div[class*='text-ellipsis']").first().text().trim() ||
        decodeURIComponent(match[2]).replace(/-/g, " ");
      const cover =
        card.find("source").first().attr("srcset") ?? card.find("img").first().attr("src") ?? "";
      items.push({
        id,
        title,
        coverImage: cover,
        webUrl: `${BASE_URL}/series/${id}`,
        rating: ContentRating.MATURE,
      });
    });

    return { items, isLastPage: items.length < PAGE_SIZE };
  }

  private async fetch(path: string, headers: Record<string, string> = {}): Promise<string> {
    const url = path.startsWith("http") ? path : `${BASE_URL}${path}`;
    const response = await this.client.get(url, { headers });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`Weeb Central answered ${response.status} for ${url}`);
    }
    return body;
  }
}

/** Ids are `{ulid}/{Slug}`; a full URL or a bare ULID is accepted too. */
function normaliseId(value: string): string {
  const trimmed = (value ?? "").trim().replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+|\/+$/g, "");
  if (trimmed.startsWith("series/")) return trimmed.slice("series/".length);
  return trimmed;
}

function parseNumber(label: string): number {
  const match = label.match(/([\d.]+)/);
  const value = Number(match?.[1]);
  return Number.isFinite(value) ? value : -1;
}

function toType(value: string): ContentType {
  switch (value.toLowerCase()) {
    case "manhwa":
      return ContentType.MANHWA;
    case "manhua":
      return ContentType.MANHUA;
    case "comic":
    case "western":
      return ContentType.COMIC;
    default:
      return ContentType.MANGA;
  }
}

function toStatus(value: string): ContentStatus | undefined {
  switch (value.toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "complete":
    case "completed":
      return ContentStatus.COMPLETED;
    case "hiatus":
      return ContentStatus.HIATUS;
    case "cancelled":
      return ContentStatus.CANCELLED;
    default:
      return undefined;
  }
}
