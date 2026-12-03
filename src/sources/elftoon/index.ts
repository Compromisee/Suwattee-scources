"use httpclient";

/**
 * ElfToon — ported from Compromisee/Inkget-sources (MIT).
 *
 * The Inkget adapter for this site, rewritten against the shared MangaThemesia
 * template: same listing → series → chapter → reader walk, expressed in this
 * repository's parsers instead of Inkget's own module contract.
 *
 * Two things here are ElfToon's own, and both are why this file is not just a
 * config object:
 *
 *  - **Chapters.** The site paginates chapter rows (`?page=N`, 100 a page) and
 *    renders the rows of page 2 without describing them in the flight payload,
 *    so `paginatedChapters` makes the template walk every page and read the
 *    `chapterCount` it publishes. A 148-chapter title now returns 148.
 *  - **Home.** The stock listing does not exist as a page this site serves, but
 *    it does publish `/api/series?page&limit&sort&q&genre&status&type`. The home
 *    tab is composed from it: trending, most popular, latest updates, plus a
 *    browse grid — each section a request the API already answers.
 */
import {
  ContentRating,
  HomePage,
  Item,
  ItemListRequest,
  ItemPageResponse,
  PageSectionStyle,
  PagedItemList,
  SourceInfo,
} from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.elftoon",
  name: "ElfToon",
  baseUrl: "https://elftoon.net",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/series",
  seriesPath: "series/comic",
  genrePath: "/genre",
  pageHost: "uploads/series",
  paginatedChapters: true,
  contentDepth: 3,
};

/** The composed home page; the sort feeds carry their own ids. */
const HOME_KEY = "home";

/** One card as `/api/series` returns it. */
interface ApiSeries {
  slug?: string;
  title?: string;
  coverImage?: string;
  type?: string;
}

const SORTS = [
  { id: "trending", title: "Trending Now" },
  { id: "popular", title: "Most Popular" },
  { id: "latest", title: "Latest Updates" },
  { id: "rating", title: "Top Rated" },
];

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }

  // ================================== Home ==================================

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: HOME_KEY, title: "Home", content: { page: HOME_KEY } },
        ...SORTS.map((sort) => ({
          id: sort.id,
          title: sort.title,
          content: { list: { key: sort.id } },
        })),
      ],
    };
  }

  async getItemPage(key: string): Promise<ItemPageResponse> {
    if (key !== HOME_KEY) throw new Error(`Unknown page: ${key}`);
    return {
      sections: [
        { id: "home-trending", title: "Trending Now", style: PageSectionStyle.HIGHLIGHT },
        { id: "home-popular", title: "Most Popular", style: PageSectionStyle.DETAIL_HORIZONTAL },
        { id: "home-latest", title: "Latest Updates", style: PageSectionStyle.DETAIL_HORIZONTAL },
        { id: "home-rating", title: "Top Rated", style: PageSectionStyle.GRID },
      ],
      isLastPage: true,
    };
  }

  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== HOME_KEY) throw new Error(`Unsupported page key: ${pageKey}`);
    const sort = sectionKey.replace(/^home-/, "");
    const known = SORTS.find((option) => option.id === sort);
    if (!known) throw new Error(`Unknown page section: ${sectionKey}`);
    return (await this.series(sort, 1)).items;
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const sort = SORTS.find((option) => option.id === request.key)?.id ?? "popular";
    return this.series(sort, page);
  }

  /** One page of `/api/series`, mapped to the app's item shape. */
  private async series(sort: string, page: number): Promise<PagedItemList> {
    const url =
      `${config.baseUrl}/api/series?page=${page}&limit=24&sort=${encodeURIComponent(sort)}`;
    const response = await this.client.get(url);
    if (!response.ok) throw new Error(`ElfToon answered ${response.status} for ${url}`);
    const body = (await response.json()) as {
      data?: ApiSeries[];
      meta?: { hasMore?: boolean };
    };
    const items: Item[] = (body.data ?? [])
      .filter((entry) => entry.slug)
      .map((entry) => {
        const slug = String(entry.slug);
        return {
          id: slug,
          title: String(entry.title ?? slug),
          coverImage: entry.coverImage ? new URL(entry.coverImage, `${config.baseUrl}/`).toString() : undefined,
          webUrl: `${config.baseUrl}/series/comic/${slug}/`,
          rating: config.rating,
        } as Item;
      });
    return { items, isLastPage: !body.meta?.hasMore };
  }
}
