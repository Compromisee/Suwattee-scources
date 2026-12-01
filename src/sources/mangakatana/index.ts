"use httpclient";

/**
 * MangaKatana for Suwatte.
 *
 * The site is plain PHP: `/manga/?page=N` browses, `/genre/{slug}` filters,
 * `/?search=…&search_by=m_name` searches, `/manga/{slug}.{id}` is a title and
 * `/manga/{slug}.{id}/c{n}` is a chapter. Reader images are not in the markup —
 * they are handed to the page as a JS array (`var ytaw=[…]`), which this source
 * extracts. Cross-checked against Mantton's MangaKatana runner (MIT).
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

import { BASE_URL, GENRES, STATUS_OPTIONS } from "./constants";
import { info } from "./info";

const FEEDS = [{ id: "browse", title: "Browse" }];

export default class MangaKatana implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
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

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: FEEDS.map((feed) => ({
        id: feed.id,
        title: feed.title,
        content: { list: { key: feed.id } },
      })),
    };
  }

  async getItemList(_request: ItemListRequest, page: number): Promise<PagedItemList> {
    const $ = load(await this.fetch(`/manga/?page=${page}`));
    return this.toPage($);
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: [{ id: "browse", title: "Browse" }], disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    return [
      SearchFilter(
        "genres",
        "Genres",
        SelectFilter(
          GENRES.map((genre) => ({ id: genre.id, title: genre.title })),
          false
        )
      ),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
    ];
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as Record<string, unknown>;
    const genres = (filters.genres ?? []) as string[];
    const query = request.query?.trim() ?? "";

    // The site browses one genre at a time; the first selected genre wins.
    const path =
      genres.length > 0
        ? `/genre/${encodeURIComponent(genres[0])}?page=${page}`
        : query.length > 0
          ? `/?search=${encodeURIComponent(query)}&search_by=m_name&page=${page}`
          : `/manga/?page=${page}`;

    return this.toPage(load(await this.fetch(path)));
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`/manga/${id}`));

    const title = $("#single_book h1.heading").first().text().trim();
    if (title.length === 0) throw new Error("MangaKatana did not return this title.");

    const meta = (label: string): string =>
      $("#single_book li.d-row-small")
        .filter((_, element) => $(element).find(".label").text().trim().toLowerCase().startsWith(label.toLowerCase()))
        .find(".value")
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim();

    const genres: Tag[] = $("#single_book .genres a")
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean)
      .map((genre) => ({ id: genre, title: genre }));

    const authors = $("#single_book .authors a")
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean);

    const cover = $("#single_book .cover img").first().attr("src") ?? "";
    const summary = meta("Summary") || $("#single_book .summary").text().replace(/\s+/g, " ").trim();
    const status = meta("Status");

    return {
      title,
      coverImage: cover,
      webUrl: `${BASE_URL}/manga/${id}`,
      rating: ContentRating.MATURE,
      status: toStatus(status),
      contentType: ContentType.MANGA,
      readingMode: ReadingMode.PAGED_MANGA,
      summary,
      additionalTitles: splitAltTitles(meta("Alt name")),
      genres,
      credits: authors.map((name) => ({ name, role: "Author" })),
    };
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`/manga/${id}`));

    const chapters = $("div.chapters table tr")
      .toArray()
      .map((element) => {
        const anchor = $(element).find("div.chapter a").first();
        const href = anchor.attr("href") ?? "";
        if (href.length === 0) return undefined;
        const label = anchor.text().replace(/\s+/g, " ").trim();
        const date = $(element).find("div.update_time").text().trim();
        return {
          id: href,
          index: 0,
          number: parseNumber(label),
          title: label,
          date: parseKatanaDate(date),
          webUrl: href,
        } satisfies Chapter;
      })
      .filter(Boolean) as Chapter[];

    if (chapters.length === 0) {
      throw new ChapterUnavailableError("MangaKatana has no chapters for this title yet.");
    }

    // Katana lists newest first.
    return chapters.reverse().map((chapter, index) => ({ ...chapter, index }));
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const url = chapterId.startsWith("http") ? chapterId : `${BASE_URL}${chapterId}`;
    const body = await this.fetch(url, true);

    const pages = extractPageUrls(body);
    if (pages.length === 0) {
      throw new ChapterUnavailableError("MangaKatana returned no pages for this chapter.");
    }
    return pages.map((page) => ({ url: page }));
  }

  // ================================ Helpers ================================

  private toPage($: ReturnType<typeof load>): PagedItemList {
    const items = $("#book_list div.item")
      .toArray()
      .map((element) => {
        const card = $(element);
        const href = card.find("h3.title a").first().attr("href") ?? "";
        const id = normaliseId(href);
        if (id.length === 0) return undefined;
        return {
          id,
          title: card.find("h3.title a").first().text().trim(),
          coverImage: card.find(".wrap_img img").first().attr("src") ?? "",
          webUrl: href,
          rating: ContentRating.MATURE,
          subtitle: card.find("span").first().text().replace(/^\s*-\s*/, "").trim() || undefined,
        };
      })
      .filter(Boolean) as PagedItemList["items"];

    const hasNext = $("a.next.page-numbers, .pagination a[href*='page=']").length > 0;
    return { items, isLastPage: items.length === 0 || !hasNext };
  }

  private async fetch(path: string, raw = false): Promise<string> {
    const url = path.startsWith("http") ? path : `${BASE_URL}${path}`;
    const response = await this.client.get(url);
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`MangaKatana answered ${response.status} for ${url}`);
    }
    return raw ? body : body;
  }
}

/** Ids are `{slug}.{numeric id}`; a full URL is accepted too. */
function normaliseId(value: string): string {
  return (value ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^manga\//, "")
    .replace(/\/c\d+.*$/, "")
    .replace(/^\/+|\/+$/g, "");
}

/**
 * The reader hands over its page list as `var thzq=[…]` (the full chapter) with
 * `ytaw` holding only the first image, so `thzq` is read first.
 */
function extractPageUrls(html: string): string[] {
  const match = html.match(/var\s+thzq\s*=\s*(\[[\s\S]*?\]);/) ?? html.match(/var\s+ytaw\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  const urls = [...match[1].matchAll(/['"]([^'"]+)['"]/g)]
    .map((entry) => entry[1].trim())
    .filter((url) => /^https?:\/\//.test(url));
  return urls.filter((url, index) => urls.indexOf(url) === index);
}

function parseNumber(label: string): number {
  const match = label.match(/(?:chapter|ch\.?|ep\.?)?\s*([\d.]+)/i);
  const value = Number(match?.[1]);
  return Number.isFinite(value) ? value : -1;
}

/** "Aug-03-2018" */
function parseKatanaDate(value: string): Date | undefined {
  const match = value.match(/([A-Za-z]{3})-(\d{1,2})-(\d{4})/);
  if (!match) return undefined;
  const month = new Date(`${match[1]} 1, 2000`).getMonth();
  const date = new Date(Number(match[3]), month, Number(match[2]));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function splitAltTitles(value: string): string[] {
  return value
    .split(/\s*;\s*/)
    .map((title) => title.trim())
    .filter((title) => title.length > 0);
}

function toStatus(value: string): ContentStatus | undefined {
  switch (value.toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "completed":
      return ContentStatus.COMPLETED;
    case "hiatus":
      return ContentStatus.HIATUS;
    case "cancelled":
    case "dropped":
      return ContentStatus.CANCELLED;
    default:
      return undefined;
  }
}
