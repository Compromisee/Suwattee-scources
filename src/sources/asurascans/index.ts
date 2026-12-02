"use httpclient";

/**
 * Asura Scans for Suwatte — API-driven port.
 *
 * The site moved to Astro + a JSON backend, so everything below reads
 * `api.asurascans.com`. Behaviour cross-checked against Mantton's Asura runner
 * (MIT, `src/runners/asurascans`) and the live endpoints; no code copied.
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

import {
  API_URL,
  BASE_URL,
  ORDERS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  TYPE_OPTIONS,
} from "./constants";
import { info } from "./info";
import { QueryBuilder } from "../../support/compat";

type ApiSeries = {
  id: number;
  slug: string;
  title: string;
  alt_titles?: string[];
  description?: string;
  cover?: string;
  status?: string;
  type?: string;
  author?: string;
  artist?: string;
  release_year?: number;
  rating?: number;
  bookmark_count?: number;
  chapter_count?: number;
  last_chapter_at?: string;
  genres?: { id: number; name: string; slug: string }[];
};

type ApiChapter = {
  id: number;
  number: number;
  title?: string;
  slug: string;
  page_count?: number;
  is_premium?: boolean;
  published_at?: string;
};

const PAGE_SIZE = 20;
const FEEDS = [
  { id: "rating", title: "Popular" },
  { id: "update", title: "Latest Updates" },
  { id: "latest", title: "Recently Added" },
];

export default class AsuraScans implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: API_URL,
    headers: {
      Accept: "application/json",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
      Origin: BASE_URL,
    },
    rateLimit: { permits: 3, period: 1 },
    timeout: 20_000,
    retries: { count: 2, delay: 600 },
  });

  private genreCache?: { id: string; title: string }[];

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

  // ============================== Item Lists ===============================

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const order = ORDERS[request.key ?? "rating"] ?? "rating";
    return this.list({ order }, page);
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORT_OPTIONS, disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    const genres = await this.genres().catch(() => []);
    const filters: SearchFilter[] = [];
    if (genres.length > 0) {
      filters.push(SearchFilter("genres", "Genres", SelectFilter(genres, false)));
    }
    filters.push(SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)));
    filters.push(SearchFilter("type", "Type", PickerFilter(TYPE_OPTIONS)));
    return filters;
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const order = ORDERS[request.sort?.key ?? "rating"] ?? "rating";
    const params: Record<string, string> = { order };

    if (request.query?.trim()) params.search = request.query.trim();

    const filters = (request.filters ?? {}) as Record<string, unknown>;
    const genres = (filters.genres ?? []) as string[];
    if (Array.isArray(genres) && genres.length > 0) {
      params.genres = genres.join(",");
    }
    const status = filters.status as string | undefined;
    if (status) params.status = status;
    const type = filters.type as string | undefined;
    if (type) params.types = type;

    return this.list(params, page);
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const slug = normaliseId(contentId);
    const payload = await this.get<{ series?: ApiSeries | null } & ApiSeries>(`/api/series/${slug}`);
    // The API answers 200 with `series: null` for a slug it has just renamed, so
    // the title is looked up by search before it is called missing.
    const series = payload.series ?? (await this.findSeriesBySlug(slug));
    if (!series?.title) throw new Error("Asura Scans did not return this title.");

    const genres: Tag[] = (series.genres ?? []).map((genre) => ({
      id: genre.slug || String(genre.id),
      title: genre.name,
    }));

    const credits = [
      series.author ? { name: series.author, role: "Story" } : undefined,
      series.artist ? { name: series.artist, role: "Art" } : undefined,
    ].filter(Boolean) as { name: string; role: string }[];

    return {
      title: series.title,
      coverImage: series.cover ?? "",
      webUrl: `${BASE_URL}/comics/${slug}`,
      rating: ContentRating.MATURE,
      status: toStatus(series.status),
      contentType: ContentType.MANGA,
      readingMode: ReadingMode.VERTICAL,
      summary: stripHtml(series.description),
      additionalTitles: series.alt_titles ?? [],
      genres,
      credits,
      statistics: {
        rating: series.rating,
        bookmarks: series.bookmark_count,
      },
      additionalDetails: {
        ...(series.type ? { Type: capitalise(series.type) } : {}),
        ...(series.release_year ? { Year: String(series.release_year) } : {}),
        ...(series.chapter_count ? { Chapters: String(series.chapter_count) } : {}),
      },
    };
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const slug = normaliseId(contentId);
    const payload = await this.get<{ data?: ApiChapter[] }>(`/api/series/${slug}/chapters`);
    const chapters = (payload.data ?? []).filter((chapter) => !chapter.is_premium);
    if (chapters.length === 0) {
      throw new ChapterUnavailableError("Asura Scans has no public chapters for this title yet.");
    }

    return chapters
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((chapter, index) => ({
        id: `${slug}/${chapter.slug}`,
        index,
        number: Number.isFinite(chapter.number) ? chapter.number : -1,
        title: chapter.title?.trim() || `Chapter ${chapter.number}`,
        date: chapter.published_at ? new Date(chapter.published_at) : undefined,
        webUrl: `${BASE_URL}/comics/${slug}/${chapter.slug}`,
      }));
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const id = chapterId.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+/, "");
    const [slug, chapterSlug] = id.split("/");
    if (!slug || !chapterSlug) {
      throw new ChapterUnavailableError("This chapter link is not an Asura Scans chapter.");
    }

    const payload = await this.get<{
      data?: { chapter?: { pages?: { url?: string }[] }; access_gate?: string };
    }>(`/api/series/${slug}/chapters/${chapterSlug}`, { Referer: `${BASE_URL}/comics/${slug}` });

    const pages = (payload.data?.chapter?.pages ?? [])
      .map((page) => page.url ?? "")
      .filter((url) => url.length > 0);

    if (pages.length === 0) {
      throw new ChapterUnavailableError(
        payload.data?.access_gate
          ? "Asura Scans gates this chapter behind an account."
          : "Asura Scans returned no pages for this chapter."
      );
    }
    return pages.map((url) => ({ url }));
  }

  // ================================ Helpers ================================

  private async list(params: Record<string, string>, page: number): Promise<PagedItemList> {
    const payload = await this.get<{
      data?: ApiSeries[];
      meta?: { total?: number; per_page?: number; has_more?: boolean };
    }>("/api/series", { ...params, page: String(page) });

    const items = (payload.data ?? []).map((series) => ({
      id: series.slug,
      title: series.title,
      coverImage: series.cover ?? "",
      webUrl: `${BASE_URL}/comics/${series.slug}`,
      rating: ContentRating.MATURE,
      subtitle: series.type ? capitalise(series.type) : undefined,
      statistics: { rating: series.rating },
    }));

    const total = payload.meta?.total;
    const perPage = payload.meta?.per_page ?? PAGE_SIZE;
    return {
      items,
      total,
      isLastPage:
        items.length === 0 ||
        (typeof total === "number" ? page * perPage >= total : payload.meta?.has_more === false),
    };
  }

  /** `/api/series/<slug>` returns null for some titles; the search index has them. */
  private async findSeriesBySlug(slug: string): Promise<ApiSeries | undefined> {
    const payload = await this.get<{ data?: ApiSeries[] }>("/api/series", {
      search: slug.replace(/-/g, " "),
    });
    const rows = payload.data ?? [];
    return rows.find((row) => row.slug === slug) ?? rows[0];
  }

  private async genres(): Promise<{ id: string; title: string }[]> {
    if (this.genreCache) return this.genreCache;
    const payload = await this.get<{ data?: { slug?: string; name?: string; id?: number }[] }>(
      "/api/genres"
    );
    this.genreCache = (payload.data ?? [])
      .map((genre) => ({ id: genre.slug ?? String(genre.id ?? ""), title: genre.name ?? "" }))
      .filter((genre) => genre.id.length > 0 && genre.title.length > 0);
    return this.genreCache;
  }

  private async get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const query = new QueryBuilder();
    for (const [key, value] of Object.entries(params)) query.set(key, value);
    const search = query.toString();
    const url = search.length > 0 ? `${path}?${search}` : path;
    const response = await this.client.get(url);
    if (!response.ok) {
      throw new Error(`Asura Scans answered ${response.status} for ${url}`);
    }
    return response.json<T>();
  }
}

function normaliseId(contentId: string): string {
  return (contentId ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^comics\//, "")
    .replace(/^\/+|\/+$/g, "")
    .split("/")[0];
}

function toStatus(value?: string): ContentStatus | undefined {
  switch ((value ?? "").toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "completed":
      return ContentStatus.COMPLETED;
    case "hiatus":
      return ContentStatus.HIATUS;
    case "dropped":
    case "cancelled":
      return ContentStatus.CANCELLED;
    default:
      return undefined;
  }
}

function stripHtml(value?: string): string {
  return (value ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function capitalise(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}
