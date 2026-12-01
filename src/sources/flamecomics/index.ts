"use httpclient";

/**
 * Flame Comics for Suwatte.
 *
 * A Next.js site: `/browse` embeds the whole catalogue in `__NEXT_DATA__`,
 * `/series/{id}` embeds the title plus every chapter, and
 * `/series/{id}/{token}` embeds the chapter's page manifest. Images live on
 * `cdn.flamecomics.xyz`. Approach cross-checked against Mantton's Flame Comics
 * runner (MIT); parsing is done on the embedded JSON rather than on markup.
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

import { BASE_URL, CDN_URL, GENRES, PAGE_SIZE, SORT_OPTIONS, STATUS_OPTIONS, USER_AGENT } from "./constants";
import { info } from "./info";

type FlameSeries = {
  series_id: number;
  title: string;
  altTitles?: string[] | null;
  description?: string;
  type?: string;
  status?: string;
  tags?: string[] | null;
  author?: string | string[] | null;
  artist?: string | string[] | null;
  country?: string;
  likes?: number;
  chapters?: { chapter: string }[];
};

type FlameChapter = {
  chapter_id: number;
  chapter: string;
  title?: string;
  token: string;
  release_date?: number;
  notice?: number;
};

/** The catalogue changes slowly; one fetch backs every browse page. */
const BROWSE_TTL_MS = 10 * 60 * 1000;

export default class FlameComics implements Delegate {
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

  private browseCache?: { at: number; series: FlameSeries[] };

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
      feeds: [
        { id: "popular", title: "Popular", content: { list: { key: "popular" } } },
        { id: "latest", title: "Latest Updates", content: { list: { key: "latest" } } },
      ],
    };
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const series = await this.browse();
    const sorted =
      request.key === "latest"
        ? [...series].sort((a, b) => score(b) - score(a))
        : [...series].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
    return paginate(sorted, page);
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORT_OPTIONS, disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    return [
      SearchFilter(
        "genres",
        "Tags",
        SelectFilter(
          GENRES.map((genre) => ({ id: genre, title: genre })),
          false
        )
      ),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
    ];
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as Record<string, unknown>;
    const genres = (filters.genres ?? []) as string[];
    const status = ((filters.status as string | undefined) ?? "").toLowerCase();
    const query = (request.query ?? "").trim().toLowerCase();

    const series = await this.browse();
    const matched = series.filter((entry) => {
      if (query.length > 0 && !entry.title.toLowerCase().includes(query)) return false;
      if (status.length > 0 && (entry.status ?? "").toLowerCase() !== status) return false;
      if (genres.length > 0) {
        const tags = (entry.tags ?? []).map((tag) => tag.toLowerCase());
        if (!genres.every((genre) => tags.includes(genre.toLowerCase()))) return false;
      }
      return true;
    });

    const sorted =
      request.sort?.key === "title"
        ? matched.sort((a, b) => a.title.localeCompare(b.title))
        : matched.sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
    return paginate(sorted, page);
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const { series } = await this.seriesPayload(contentId);

    const genres: Tag[] = (series.tags ?? []).map((tag) => ({ id: tag, title: tag }));
    const authors = toArray(series.author);
    const artists = toArray(series.artist);

    return {
      title: series.title,
      coverImage: `${CDN_URL}/uploads/images/series/${series.series_id}/thumbnail.webp`,
      webUrl: `${BASE_URL}/series/${series.series_id}`,
      rating: ContentRating.MATURE,
      status: toStatus(series.status),
      contentType: ContentType.MANGA,
      readingMode: ReadingMode.VERTICAL,
      summary: stripHtml(series.description),
      additionalTitles: series.altTitles ?? [],
      genres,
      credits: [
        ...authors.map((name) => ({ name, role: "Story" })),
        ...artists.map((name) => ({ name, role: "Art" })),
      ],
      additionalDetails: {
        ...(series.type ? { Type: series.type } : {}),
        ...(series.country ? { Country: series.country } : {}),
      },
      statistics: series.likes ? { favorites: series.likes } : undefined,
    };
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const { chapters } = await this.seriesPayload(contentId);
    const list = (chapters ?? []).filter((chapter) => chapter.notice !== 1);
    if (list.length === 0) {
      throw new ChapterUnavailableError("Flame Comics has no chapters for this title yet.");
    }

    return list
      .slice()
      .sort((a, b) => Number(a.chapter) - Number(b.chapter))
      .map((chapter, index) => ({
        id: chapter.token,
        index,
        number: Number.isFinite(Number(chapter.chapter)) ? Number(chapter.chapter) : -1,
        title: chapter.title?.trim() || `Chapter ${Number(chapter.chapter)}`,
        date: chapter.release_date ? new Date(chapter.release_date * 1000) : undefined,
        webUrl: `${BASE_URL}/series/${normaliseId(contentId)}/${chapter.token}`,
      }));
  }

  async getChapterPages(contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const seriesId = normaliseId(contentId);
    const token = chapterId.replace(/^https?:\/\/[^/]+\//, "").split("/").pop() ?? "";
    const data = await this.nextData(`/series/${seriesId}/${token}`);
    const chapter = data.props?.pageProps?.chapter as
      | { images?: Record<string, { name?: string }> | { name?: string }[]; release_date?: number }
      | undefined;

    const images = chapter?.images ?? {};
    const names = Array.isArray(images)
      ? images.map((entry) => entry?.name ?? "")
      : Object.keys(images)
          .sort((a, b) => Number(a) - Number(b))
          .map((key) => images[key]?.name ?? "");

    const pages = names
      .filter((name) => name.length > 0)
      .map((name) => `${CDN_URL}/uploads/images/series/${seriesId}/${token}/${name}`);

    if (pages.length === 0) {
      throw new ChapterUnavailableError("Flame Comics returned no pages for this chapter.");
    }
    return pages.map((url) => ({ url }));
  }

  // ================================ Helpers ================================

  private async browse(): Promise<FlameSeries[]> {
    if (this.browseCache && Date.now() - this.browseCache.at < BROWSE_TTL_MS) {
      return this.browseCache.series;
    }
    const data = await this.nextData("/browse");
    const series = (data.props?.pageProps?.series ?? []) as FlameSeries[];
    this.browseCache = { at: Date.now(), series };
    return series;
  }

  private async seriesPayload(
    contentId: string
  ): Promise<{ series: FlameSeries; chapters?: FlameChapter[] }> {
    const data = await this.nextData(`/series/${normaliseId(contentId)}`);
    const props = data.props?.pageProps ?? {};
    const series = props.series as FlameSeries | undefined;
    if (!series?.title) throw new Error("Flame Comics did not return this title.");
    return { series, chapters: props.chapters as FlameChapter[] | undefined };
  }

  private async nextData(path: string): Promise<any> {
    const html = await this.fetch(path);
    const $ = load(html);
    const raw = $("script#__NEXT_DATA__").text();
    if (raw.length === 0) throw new Error(`Flame Comics returned no page data for ${path}`);
    return JSON.parse(raw);
  }

  private async fetch(path: string): Promise<string> {
    const url = path.startsWith("http") ? path : `${BASE_URL}${path}`;
    const response = await this.client.get(url);
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`Flame Comics answered ${response.status} for ${url}`);
    }
    return body;
  }
}

function paginate(series: FlameSeries[], page: number): PagedItemList {
  const start = (page - 1) * PAGE_SIZE;
  const slice = series.slice(start, start + PAGE_SIZE);
  return {
    items: slice.map((entry) => ({
      id: String(entry.series_id),
      title: entry.title,
      coverImage: `${CDN_URL}/uploads/images/series/${entry.series_id}/thumbnail.webp`,
      webUrl: `${BASE_URL}/series/${entry.series_id}`,
      rating: ContentRating.MATURE,
      subtitle: entry.type ?? undefined,
    })),
    total: series.length,
    isLastPage: start + PAGE_SIZE >= series.length,
  };
}

/** Deep links may hand back `series/166` or a full URL. */
function normaliseId(contentId: string): string {
  return (contentId ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^series\//, "")
    .replace(/^\/+|\/+$/g, "")
    .split("/")[0];
}

function score(series: FlameSeries): number {
  return series.chapters?.length ?? 0;
}

function toArray(value?: string | string[] | null): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value.filter(Boolean) : [value];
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

function toStatus(value?: string): ContentStatus | undefined {
  switch ((value ?? "").toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "completed":
    case "complete":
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
