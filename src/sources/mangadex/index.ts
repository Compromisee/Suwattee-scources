"use httpclient";

/**
 * MangaDex — ported from Compromisee/Inkget-sources (MIT).
 *
 * Pure JSON: `api.mangadex.org` serves the catalogue, chapters and the
 * `at-home/server` page manifests. The Inkget adapter's calls become the
 * delegate methods here, with the same NSFW filter and the same language list.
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
  ItemPageResponse,
  Item,
  ItemListRequest,
  LabeledOption,
  PageSectionStyle,
  PagedItemList,
  ReadingMode,
  SearchRequest,
  SortOptions,
  SourceInfo,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";

/** The composed home page the app opens on. */
const HOME_KEY = "home";

const API_URL = "https://api.mangadex.org";
const SITE_URL = "https://mangadex.org";
const PAGE_SIZE = 24;

/** Only safe ratings by default: the app's adult switch is not exposed here. */
const RATINGS = ["safe", "suggestive"];

interface MdRelationship {
  id: string;
  type: string;
  attributes?: Record<string, any>;
}

interface MdManga {
  id: string;
  attributes: {
    title: Record<string, string>;
    altTitles?: Record<string, string>[];
    description?: Record<string, string>;
    status?: string;
    year?: number;
    contentRating?: string;
    tags?: { attributes?: { name?: Record<string, string> } }[];
  };
  relationships?: MdRelationship[];
}

interface MdChapter {
  id: string;
  attributes: {
    chapter?: string;
    title?: string;
    volume?: string;
    translatedLanguage?: string;
    publishAt?: string;
    pages?: number;
  };
}

const LANGS: LabeledOption[] = [
  { id: "en", title: "English" },
  { id: "es", title: "Spanish" },
  { id: "fr", title: "French" },
  { id: "pt-br", title: "Portuguese (BR)" },
  { id: "ru", title: "Russian" },
  { id: "id", title: "Indonesian" },
  { id: "ar", title: "Arabic" },
  { id: "it", title: "Italian" },
  { id: "de", title: "German" },
  { id: "ja", title: "Japanese" },
];

const info: SourceInfo = {
  id: "to.mangadex",
  name: "MangaDex",
  version: 1.0,
  website: SITE_URL,
  languages: ["en"],
  rating: ContentRating.SUGGESTIVE,
  minSupportedAppVersion: "7.0.0",
};

const pick = (record: Record<string, string> | undefined, fallback = "") =>
  record?.en ?? record?.[Object.keys(record ?? {})[0]] ?? fallback;

export default class MangaDex implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    headers: { Accept: "application/json", "User-Agent": "SuwatteSourceList/1.0" },
    rateLimit: { permits: 4, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 600 },
  });

  private language = "en";

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${SITE_URL}/`,
      cloudflareResolutionURL: `${SITE_URL}/`,
    };
  }

  /**
   * A composed home page, the shape the biggest lists in the ecosystem ship: the
   * app opens on sections, each resolved on demand from a different MangaDex
   * ordering, and Popular / Latest stay available as ordinary feeds.
   */
  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: HOME_KEY, title: "Home", content: { page: HOME_KEY } },
        { id: "popular", title: "Popular", content: { list: { key: "popular" } } },
        { id: "latest", title: "Latest Updates", content: { list: { key: "latest" } } },
        { id: "rating", title: "Top Rated", content: { list: { key: "rating" } } },
        { id: "new", title: "New Titles", content: { list: { key: "new" } } },
      ],
    };
  }

  async getItemPage(key: string): Promise<ItemPageResponse> {
    if (key !== HOME_KEY) throw new Error(`Unknown page: ${key}`);
    return {
      sections: [
        { id: "home-popular", title: "Most Followed", style: PageSectionStyle.HIGHLIGHT },
        { id: "home-updated", title: "Recently Updated", style: PageSectionStyle.DETAIL_HORIZONTAL },
        { id: "home-rating", title: "Highest Rated", style: PageSectionStyle.GRID },
        { id: "home-new", title: "Just Added", style: PageSectionStyle.LIST },
        { id: "home-latest", title: "Latest Uploads", style: PageSectionStyle.GALLERY },
      ],
      isLastPage: true,
    };
  }

  /** One home-page section, resolved on demand. */
  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== HOME_KEY) throw new Error(`Unsupported page key: ${pageKey}`);
    const key =
      sectionKey === "home-popular"
        ? "popular"
        : sectionKey === "home-rating"
          ? "rating"
          : sectionKey === "home-new"
            ? "new"
            : "latest";
    const list = await this.getItemList({ key }, 1);
    return list.items;
  }

  async getSortOptions(): Promise<SortOptions> {
    return {
      options: [
        { id: "popular", title: "Most followed" },
        { id: "latest", title: "Latest uploads" },
        { id: "rating", title: "Highest rated" },
        { id: "new", title: "Newly added" },
      ],
      disableOrdering: true,
    };
  }

  async getSearchFilters() {
    return [
      SearchFilter("languages", "Translated language", SelectFilter(LANGS, false)),
    ];
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const params = new QueryBuilder();
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
    params.append("includes[]", "cover_art");
    RATINGS.forEach((rating) => params.append("contentRating[]", rating));
    switch (request.key) {
      case "latest":
        params.set("order[latestUploadedChapter]", "desc");
        break;
      case "rating":
        params.set("order[rating]", "desc");
        break;
      case "new":
        params.set("order[createdAt]", "desc");
        break;
      default:
        params.set("order[followedCount]", "desc");
    }
    return this.fetchManga(params);
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as { languages?: string | string[] };
    const requested = filters.languages;
    if (typeof requested === "string" && requested) this.language = requested;
    const params = new QueryBuilder();
    params.set("title", request.query ?? "");
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
    params.append("includes[]", "cover_art");
    RATINGS.forEach((rating) => params.append("contentRating[]", rating));
    return this.fetchManga(params);
  }

  private async fetchManga(params: QueryBuilder): Promise<PagedItemList> {
    const response = await this.client.get(`${API_URL}/manga?${params.toString()}`);
    const payload = await response.json<{ data?: MdManga[]; total?: number }>();
    const items: Item[] = (payload.data ?? []).map((manga) => {
      const cover = manga.relationships?.find((rel) => rel.type === "cover_art");
      const fileName = cover?.attributes?.fileName;
      return {
        id: manga.id,
        title: pick(manga.attributes.title, manga.id),
        coverImage: fileName
          ? `https://uploads.mangadex.org/covers/${manga.id}/${fileName}.256.jpg`
          : undefined,
        webUrl: `${SITE_URL}/title/${manga.id}`,
        rating: ContentRating.SUGGESTIVE,
      } as Item;
    });
    const offset = Number(params.get("offset") ?? 0);
    return { items, isLastPage: offset + PAGE_SIZE >= Number(payload.total ?? 0) };
  }

  async getContent(contentId: string): Promise<Content> {
    const response = await this.client.get(
      `${API_URL}/manga/${contentId}?includes[]=cover_art&includes[]=author&includes[]=artist`
    );
    const { data } = await response.json<{ data: MdManga }>();
    const attributes = data.attributes;
    const cover = data.relationships?.find((rel) => rel.type === "cover_art")?.attributes?.fileName;
    const authors = (data.relationships ?? [])
      .filter((rel) => rel.type === "author")
      .map((rel) => rel.attributes?.name)
      .filter(Boolean);

    return {
      title: pick(attributes.title, data.id),
      coverImage: cover ? `https://uploads.mangadex.org/covers/${data.id}/${cover}.512.jpg` : "",
      summary: pick(attributes.description) || undefined,
      webUrl: `${SITE_URL}/title/${data.id}`,
      status: this.status(attributes.status),
      contentType: ContentType.MANGA,
      readingMode: ReadingMode.PAGED_MANGA,
      rating: attributes.contentRating === "suggestive" ? ContentRating.SUGGESTIVE : ContentRating.EVERYONE,
      additionalTitles: (attributes.altTitles ?? []).map((entry) => pick(entry)).filter(Boolean),
      genres: (attributes.tags ?? [])
        .map((tag) => pick(tag.attributes?.name))
        .filter(Boolean)
        .map((name) => ({ id: name.toLowerCase().replace(/\s+/g, "-"), title: name })),
      credits: authors.map((name) => ({ name: String(name) })),
      additionalDetails: attributes.year ? { Year: String(attributes.year) } : undefined,
    };
  }

  private status(value?: string): ContentStatus {
    switch (value) {
      case "completed":
        return ContentStatus.COMPLETED;
      case "hiatus":
        return ContentStatus.HIATUS;
      case "cancelled":
        return ContentStatus.CANCELLED;
      default:
        return ContentStatus.ONGOING;
    }
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const params = new QueryBuilder();
    params.set("limit", "500");
    params.set("translatedLanguage[]", this.language);
    params.append("contentRating[]", RATINGS[0]);
    params.append("contentRating[]", RATINGS[1]);
    params.append("order[chapter]", "asc");
    const response = await this.client.get(`${API_URL}/manga/${contentId}/feed?${params.toString()}`);
    const payload = await response.json<{ data?: MdChapter[] }>();
    const chapters = (payload.data ?? []).map((entry, index) => {
      const attributes = entry.attributes;
      return {
        id: entry.id,
        index,
        number: Number(attributes.chapter) || index + 1,
        // Kept only to break ties while sorting, then dropped below.
        _at: attributes.publishAt ?? "",
        volume: attributes.volume ? Number(attributes.volume) : undefined,
        title: attributes.title || undefined,
        language: attributes.translatedLanguage ?? this.language,
        date: attributes.publishAt ? new Date(attributes.publishAt) : undefined,
        webUrl: `${SITE_URL}/chapter/${entry.id}`,
      } as Chapter;
    });
    if (chapters.length === 0) {
      throw new ChapterUnavailableError(`MangaDex has no ${this.language} chapters for this title.`);
    }
    // `order[chapter]=asc` is a request, not a guarantee: several scanlators
    // publish the same chapter number, and the feed interleaves them out of
    // order (1, 2, 3, 1, 1, 1, 2, 2, …). Sort here, oldest release first per
    // number, so the list reads 1, 1, 1, 2, 2, 2, 3, …
    return chapters
      .sort((a: any, b: any) => a.number - b.number || String(a._at).localeCompare(String(b._at)))
      .map((chapter: any, index: number) => {
        const { _at, ...rest } = chapter;
        return { ...rest, index };
      });
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const response = await this.client.get(`${API_URL}/at-home/server/${chapterId}`);
    const payload = await response.json<{
      baseUrl?: string;
      chapter?: { hash?: string; data?: string[] };
    }>();
    const base = payload.baseUrl;
    const hash = payload.chapter?.hash;
    const files = payload.chapter?.data ?? [];
    if (!base || !hash || files.length === 0) {
      throw new ChapterUnavailableError("MangaDex did not publish page images for this chapter.");
    }
    return files.map((file) => ({ url: `${base}/data/${hash}/${file}` }));
  }
}

import { SearchFilter, SelectFilter } from "@suwatte/toolchain";
import { QueryBuilder } from "../../support/compat";
