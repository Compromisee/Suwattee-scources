"use httpclient";

/**
 * Toonily for Suwatte — Madara-based site.
 *
 * Listings live under `/webtoons/`, titles under `/serie/{slug}-{hash}/`,
 * chapters under `/serie/…/chapter-{n}/`, and search answers on `/search/{q}`.
 * Structuring follows Mantton's Madara template (MIT) and Mantton's Toonily
 * runner (MIT); selectors verified against the live markup.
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

import { BASE_URL, GENRES, ORDER_OPTIONS, STATUS_OPTIONS, USER_AGENT } from "./constants";
import { info } from "./info";

/** Madara lists ~24 titles per page. */
const PAGE_SIZE = 24;
const FEEDS = [
  { id: "trending", title: "Trending" },
  { id: "new-manga", title: "New" },
  { id: "latest", title: "Latest Updates" },
];

const MATURE_COOKIES = [
  { name: "wpmanga-adault", value: "1", domain: ".toonily.com" },
  { name: "toonily-mature", value: "1", domain: ".toonily.com" },
];

export default class Toonily implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 3, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 600 },
    // Toonily answers unknown clients with a Cloudflare interstitial; the app
    // opens this URL so the reader can clear it once, and the cookies it earns
    // there are reused for every request afterwards.
    cloudflareResolutionURL: `${BASE_URL}/`,
  });

  /**
   * Toonily hides 18+ titles from readers who have not accepted the age gate,
   * so the cookies below are set on every request.
   */
  constructor() {
    this.client.interceptors.request.use(async (request) => {
      const existing = request.cookies ?? [];
      MATURE_COOKIES.forEach((cookie) => {
        if (!existing.some((entry) => entry.name === cookie.name)) existing.push(cookie);
      });
      request.cookies = existing;
      return request;
    });
  }

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${BASE_URL}/`,
      // The site answers unknown clients with a challenge interstitial; the app
      // opens this page once and reuses the cookies it earns.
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
    const order = ORDER_OPTIONS.some((option) => option.id === request.key)
      ? (request.key as string)
      : "trending";
    const path = page <= 1 ? `/webtoons/?m_orderby=${order}` : `/webtoons/page/${page}/?m_orderby=${order}`;
    const $ = load(await this.fetch(path));
    const items = this.parseListing($);
    return { items, isLastPage: items.length === 0 || $("a.next.page-numbers").length === 0 };
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: ORDER_OPTIONS, disableOrdering: true };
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
    const status = (filters.status as string | undefined) ?? "";
    const query = request.query?.trim() ?? "";
    const order = ORDER_OPTIONS.some((option) => option.id === request.sort?.key)
      ? (request.sort?.key as string)
      : "trending";

    if (genres.length > 0 || status.length > 0) {
      // Facet browsing reuses the Madara listing endpoint, which accepts
      // `genres`/`status` query parameters alongside the ordering.
      const params: string[] = [`m_orderby=${status.length > 0 ? "latest" : order}`];
      if (query.length > 0) params.push(`s=${encodeURIComponent(query)}`);
      genres.forEach((genre) => params.push(`genre=${encodeURIComponent(genre)}`));
      if (status.length > 0) params.push(`status=${encodeURIComponent(status)}`);
      const base = page <= 1 ? "/webtoons/" : `/webtoons/page/${page}/`;
      const $ = load(await this.fetch(`${base}?${params.join("&")}`));
      const items = this.parseListing($);
      return { items, isLastPage: items.length === 0 || $("a.next.page-numbers").length === 0 };
    }

    if (query.length > 0) {
      const $ = load(await this.fetch(`/search/${encodeURIComponent(query)}`));
      const items = this.parseListing($);
      return { items, isLastPage: true };
    }

    return this.getItemList({ key: order }, page);
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`/serie/${id}/`));

    const title = $("div.post-title h1").first().text().trim();
    if (title.length === 0) throw new Error("Toonily did not return this title.");

    const cover = $("div.summary_image img").first().attr("src") ?? "";
    const summary = $("div.summary_content div.description-summary div.summary > p")
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean)
      .join("\n\n");

    const metadata = (heading: string): string =>
      $(`div.post-content_item:has(h5:contains("${heading}")) div.summary-content`)
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim();

    const genres: Tag[] = $('div.genres-content a[rel="tag"]')
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean)
      .map((genre) => ({ id: genre, title: genre }));

    const authors = $('div.author-content a[rel="tag"]')
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean);
    const artists = $('div.artist-content a[rel="tag"]')
      .toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean);

    const status = metadata("Status");
    const releaseYear = metadata("Release");

    return {
      title,
      coverImage: cover,
      webUrl: `${BASE_URL}/serie/${id}/`,
      rating: ContentRating.MATURE,
      status: toStatus(status),
      contentType: ContentType.MANGA,
      readingMode: ReadingMode.VERTICAL,
      summary,
      genres,
      credits: [
        ...authors.map((name) => ({ name, role: "Story" })),
        ...artists.map((name) => ({ name, role: "Art" })),
      ],
      additionalDetails: {
        ...(releaseYear ? { Year: releaseYear } : {}),
        ...(metadata("Publisher") ? { Publisher: metadata("Publisher") } : {}),
      },
    };
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = normaliseId(contentId);
    const $ = load(await this.fetch(`/serie/${id}/`));

    const chapters = $("li.wp-manga-chapter").toArray().map((element) => {
      const anchor = $(element).find("a").first();
      const href = anchor.attr("href") ?? "";
      const raw = anchor.text().replace(/\s+/g, " ").trim();
      const dateText = $(element).find("span.chapter-release-date").text().trim();
      return {
        id: href,
        index: 0,
        number: parseNumber(raw),
        title: raw,
        date: parseDate(dateText),
        webUrl: href,
      } satisfies Chapter;
    });

    if (chapters.length === 0) {
      throw new ChapterUnavailableError("Toonily has no chapters for this title yet.");
    }

    // Madara lists newest first.
    return chapters.reverse().map((chapter, index) => ({ ...chapter, index }));
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const url = chapterId.startsWith("http") ? chapterId : `${BASE_URL}${chapterId}`;
    const $ = load(await this.fetch(url));

    const pages = $("div.reading-content img.wp-manga-chapter-img, div.page-break img")
      .toArray()
      .map((element) => ($(element).attr("src") ?? $(element).attr("data-src") ?? "").trim())
      .filter((src) => src.startsWith("http"));

    if (pages.length === 0) {
      throw new ChapterUnavailableError("Toonily returned no pages for this chapter.");
    }
    return pages.map((src) => ({ url: src }));
  }

  // ================================ Helpers ================================

  private parseListing($: ReturnType<typeof load>): PagedItemList["items"] {
    const seen = new Set<string>();
    const items: PagedItemList["items"] = [];

    $("div.page-item-detail").each((_, element) => {
      const card = $(element);
      const anchor = card.find("div.item-summary div.post-title a, div.item-thumb a").first();
      const href = anchor.attr("href") ?? "";
      if (!/\/serie\/[^/]+\/?$/.test(href)) return;
      const id = normaliseId(href);
      if (id.length === 0 || seen.has(id)) return;
      seen.add(id);
      const title =
        card.find("div.post-title a").first().text().trim() ||
        card.find("img").first().attr("alt")?.trim() ||
        id;
      items.push({
        id,
        title,
        coverImage: card.find("img").first().attr("src") ?? "",
        webUrl: `${BASE_URL}/serie/${id}/`,
        rating: ContentRating.MATURE,
        subtitle: card.find("div.chapter-item div.chapter a").first().text().trim() || undefined,
      });
    });

    return items;
  }

  private async fetch(path: string): Promise<string> {
    const url = path.startsWith("http") ? path : `${BASE_URL}${path}`;
    const response = await this.client.get(url);
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`Toonily answered ${response.status} for ${url}`);
    }
    if (body.includes("Just a moment") && body.includes("challenge-platform")) {
      throw new CloudflareError(`${BASE_URL}/`);
    }
    return body;
  }
}

function normaliseId(value: string): string {
  return (value ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^serie\//, "")
    .replace(/^\/+|\/+$/g, "");
}

/** Madara chapter labels look like "Chapter 12 - Title". */
function parseNumber(label: string): number {
  const match = label.match(/(?:chapter|ch\.?|ep\.?)\s*([\d.]+)/i) ?? label.match(/([\d.]+)/);
  const value = Number(match?.[1]);
  return Number.isFinite(value) ? value : -1;
}

/** "Mar 18, 26" — two-digit years are 2000-based on Toonily. */
function parseDate(value: string): Date | undefined {
  const match = value.match(/([A-Za-z]{3})\w*\s+(\d{1,2}),?\s*(\d{2,4})/);
  if (!match) return undefined;
  const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
  const month = new Date(`${match[1]} 1, ${year}`).getMonth();
  const date = new Date(year, month, Number(match[2]));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function toStatus(value: string): ContentStatus | undefined {
  switch (value.toLowerCase()) {
    case "ongoing":
    case "publishing":
      return ContentStatus.ONGOING;
    case "completed":
    case "finished":
      return ContentStatus.COMPLETED;
    case "hiatus":
    case "on hold":
      return ContentStatus.HIATUS;
    case "cancelled":
    case "dropped":
      return ContentStatus.CANCELLED;
    default:
      return undefined;
  }
}
