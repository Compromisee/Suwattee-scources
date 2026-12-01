"use httpclient";

/**
 * Omega Scans — ported from Compromisee/Inkget-sources (MIT).
 *
 * The site is a Next.js front end over a JSON API: `/query` lists and searches
 * series, `/chapter/query` lists a series' chapters (by numeric series id, read
 * from the series page) and `/chapter/<series>/<chapter>` returns the pages.
 * Rewritten here for the Suwatte delegate contract.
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
  PagedItemList,
  ReadingMode,
  SearchRequest,
  SortOptions,
  SourceInfo,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";

const BASE_URL = "https://omegascans.org";
const API_URL = "https://api.omegascans.org";

interface ApiSeries {
  id: number;
  title: string;
  series_slug: string;
  thumbnail?: string;
  description?: string;
  status?: string;
  series_type?: string;
  total_views?: number;
  chapters_count?: string;
  created_at?: string;
  series_genres?: { name: string }[];
}

interface ApiChapter {
  id: number;
  chapter_name?: string;
  chapter_slug: string;
  index?: string;
  price?: number;
  created_at?: string;
  series?: { series_slug?: string };
}

const info: SourceInfo = {
  id: "to.omegascans",
  name: "Omega Scans",
  version: 1.0,
  website: BASE_URL,
  languages: ["en"],
  rating: ContentRating.MATURE,
  minSupportedAppVersion: "7.0.0",
};

export default class OmegaScans implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    headers: {
      Accept: "application/json, text/plain, */*",
      Referer: `${BASE_URL}/`,
      Origin: BASE_URL,
    },
    rateLimit: { permits: 4, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 600 },
  });

  getConfiguration(): SuwatteConfiguration {
    return { imageReferer: `${BASE_URL}/`, cloudflareResolutionURL: `${BASE_URL}/` };
  }

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: "popular", title: "Popular", content: { list: { key: "popular" } } },
        { id: "latest", title: "Latest", content: { list: { key: "latest" } } },
      ],
    };
  }

  async getSortOptions(): Promise<SortOptions> {
    return {
      options: [
        { id: "popular", title: "Popular" },
        { id: "latest", title: "Latest" },
      ],
      disableOrdering: true,
    };
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    return this.query({
      page,
      orderBy: request.key === "latest" ? "created_at" : "total_views",
      order: "desc",
    });
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    return this.query({ page, query_string: request.query ?? "" });
  }

  private async query(params: Record<string, string | number>): Promise<PagedItemList> {
    const url = new URL("/query", API_URL);
    const defaults: Record<string, string | number> = {
      adult: "true",
      page: 1,
      perPage: 30,
      series_type: "Comic",
      status: "All",
      light: "true",
      ...params,
    };
    for (const [key, value] of Object.entries(defaults)) {
      url.searchParams.set(key, String(value));
    }
    const response = await this.client.get(url.toString());
    const payload = await response.json<{ data?: ApiSeries[]; meta?: { last_page?: number } }>();
    const items: Item[] = (payload.data ?? []).map((series) => ({
      id: series.series_slug,
      title: series.title,
      coverImage: series.thumbnail,
      webUrl: `${BASE_URL}/series/${series.series_slug}`,
      rating: ContentRating.MATURE,
    }));
    const current = Number(defaults.page);
    return { items, isLastPage: current >= Number(payload.meta?.last_page ?? current) };
  }

  private async seriesPage(slug: string): Promise<{ html: string; id?: string }> {
    const response = await this.client.get(`${BASE_URL}/series/${slug}`);
    const html = await response.text();
    const id =
      html.match(/series_id\\*":\s*"?(\d+)/)?.[1] ??
      html.match(/"series\\*":\s*(\d+)/)?.[1] ??
      html.match(/"id\\*":(\d+)/)?.[1];
    return { html, id };
  }

  async getContent(contentId: string): Promise<Content> {
    const slug = contentId.split("/")[0];
    const [{ html, id }, chapters] = await Promise.all([
      this.seriesPage(slug),
      this.fetchChapters(slug, undefined),
    ]);
    const title = html.match(/<title[^>]*>([^<]*)/)?.[1]?.replace(/\s*-\s*Omega Scans.*$/i, "").trim();
    const cover = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    const tags = [...html.matchAll(/"name":"([^"]{2,30})","slug"/g)].map((m) => m[1]);
    const seen = new Set<string>();
    const tagList = tags
      .filter((tag) => (seen.has(tag) ? false : (seen.add(tag), true)))
      .slice(0, 25)
      .map((tag) => ({ id: tag.toLowerCase().replace(/\s+/g, "-"), title: tag }));

    void id;
    return {
      title: title ?? slug,
      coverImage: cover ?? "",
      summary: description,
      webUrl: `${BASE_URL}/series/${slug}`,
      status: ContentStatus.ONGOING,
      contentType: ContentType.MANGA,
      rating: ContentRating.MATURE,
      genres: tagList,
      chapters,
      readingMode: ReadingMode.VERTICAL,
    };
  }

  private async fetchChapters(slug: string, knownId?: string): Promise<Chapter[]> {
    const id = knownId ?? (await this.seriesPage(slug)).id;
    if (!id) throw new ChapterUnavailableError(`Omega Scans did not expose a series id for ${slug}.`);
    const url = new URL("/chapter/query", API_URL);
    url.searchParams.set("page", "1");
    url.searchParams.set("perPage", "10000");
    url.searchParams.set("series_id", id);
    const response = await this.client.get(url.toString());
    const payload = await response.json<{ data?: ApiChapter[] }>();
    return (payload.data ?? [])
      .map((entry, index) => {
        const chapterSlug = entry.chapter_slug;
        const number = Number(entry.index ?? entry.chapter_name?.replace(/[^\d.]/g, "")) || index + 1;
        const webUrl = `${BASE_URL}/series/${entry.series?.series_slug ?? slug}/${chapterSlug}`;
        return {
          id: webUrl,
          index,
          number,
          title: entry.chapter_name,
          language: "en",
          date: entry.created_at ? new Date(entry.created_at) : undefined,
          webUrl,
        } as Chapter;
      })
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
      .map((chapter, index) => ({ ...chapter, index }));
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const slug = contentId.split("/")[0];
    return this.fetchChapters(slug);
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const match = chapterId.match(/\/series\/([a-z0-9-]+)\/(chapter-[\w.-]+)/i);
    if (!match) throw new ChapterUnavailableError("That is not an Omega Scans chapter link.");
    const response = await this.client.get(`${API_URL}/chapter/${match[1]}/${match[2]}`);
    const payload = await response.json<{
      paywall?: boolean;
      chapter?: { chapter_data?: { images?: string[] } };
    }>();
    const images = payload.chapter?.chapter_data?.images ?? [];
    if (payload.paywall || images.length === 0) {
      throw new ChapterUnavailableError("That chapter is behind Omega Scans coins.");
    }
    return images.map((url) => ({ url }));
  }
}
