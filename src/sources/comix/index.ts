"use httpclient";

/**
 * ComiX for Suwatte.
 *
 * Written for this repository against ComiX's server-rendered catalogue.
 * Behaviour cross-checked against the public Tachiyomi/Mihon implementations:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/comix
 *   https://github.com/marbou92/MHExtensions/tree/main/src/all/comixto
 * No code from those projects is copied here; the token-minting and image
 * descrambling they do needs a WebView that can execute the site's own
 * JavaScript, which a Suwatte source cannot. See the README.
 */
import {
  Chapter,
  ChapterPage,
  Content,
  Delegate,
  HomePage,
  Item,
  ItemListRequest,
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

import { BASE_URL, FEEDS, FeedKey, GENRE_OPTIONS, SORT_OPTIONS, STATUS_OPTIONS, TYPE_OPTIONS, USER_AGENT } from "./constants";
import { info } from "./info";
import {
  allManga,
  chaptersUnavailable,
  latestChapterOnly,
  detailFromPage,
  feedFromHome,
  latestFromHome,
  readInitialData,
  toContent,
  toItem,
} from "./parse";
import { ComixManga } from "./types";

/** The home payload holds 50 cards per feed; pages are sliced from that. */
const LOCAL_PAGE_SIZE = 30;

export default class Comix implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 4, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 750 },
    cloudflareResolutionURL: `${BASE_URL}/`,
  });

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${BASE_URL}/`,
      cloudflareResolutionURL: `${BASE_URL}/`,
      useClientForImageRequests: true,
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
    const key = (request.key ?? "trending") as FeedKey;
    const catalog = await this.feed(key);
    return this.paginate(catalog.map(toItem), page);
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

  /**
   * ComiX has no public search endpoint: its search page is drawn from a token
   * gated API. The catalogue the home page renders is used instead, so search
   * covers the titles ComiX surfaces today.
   */
  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as {
      genres?: { include?: string[] };
      type?: string;
      status?: string;
    };
    const query = request.query?.trim().toLowerCase() ?? "";

    const catalog = await this.feed("trending");
    const follows = await this.feed("follows");
    const merged = dedupe([...catalog, ...follows]);

    const matches = merged.filter((manga) => {
      if (query) {
        const haystack = [manga.title, ...(manga.altTitles ?? [])].join(" ").toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      if (filters.type && (manga.type ?? "").toLowerCase() !== filters.type) return false;
      if (filters.status && (manga.status ?? "").toLowerCase() !== filters.status) return false;
      const genres = filters.genres?.include ?? [];
      if (genres.length > 0) {
        const slugs = (manga.genres ?? []).map((genre) => genre.slug ?? String(genre.id));
        if (!genres.some((genre) => slugs.includes(genre))) return false;
      }
      return true;
    });

    return this.paginate(matches.map(toItem), page);
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const hid = normaliseId(contentId);
    const html = await this.fetchHtml(`/title/${encodeURIComponent(hid)}`);
    const data = readInitialData(html);
    const manga = data ? detailFromPage(data, hid) : null;
    if (!manga) throw new Error(`ComiX returned no details for "${hid}".`);
    return toContent(manga);
  }

  // ================================ Chapters ===============================

  /**
   * The chapter rows are token-gated (see `chaptersUnavailable`), but the detail
   * payload still reports the latest chapter, so the tab shows that one entry
   * instead of nothing. Pages stay unavailable.
   */
  async getChapters(contentId: string): Promise<Chapter[]> {
    const hid = normaliseId(contentId);
    const html = await this.fetchHtml(`/title/${encodeURIComponent(hid)}`);
    const data = readInitialData(html);
    const manga = data ? detailFromPage(data, hid) : null;
    const chapters = manga ? latestChapterOnly(manga) : null;
    if (!chapters) chaptersUnavailable();
    return chapters;
  }

  async getChapterPages(_contentId: string, _chapterId: string): Promise<ChapterPage[]> {
    chaptersUnavailable();
  }

  // ================================ Helpers ================================

  private homeCache?: { html: string; at: number };

  private async homeHtml(): Promise<string> {
    const cached = this.homeCache;
    if (cached && Date.now() - cached.at < 60_000) return cached.html;
    const html = await this.fetchHtml("/");
    this.homeCache = { html, at: Date.now() };
    return html;
  }

  private async feed(key: FeedKey): Promise<ComixManga[]> {
    const data = readInitialData(await this.homeHtml());
    if (!data) throw new Error("ComiX did not include its catalogue payload.");
    if (key === "follows") {
      const follows = feedFromHome(data, "follows");
      if (follows.length > 0) return follows;
    }
    if (key === "latest") {
      const latest = latestFromHome(data);
      if (latest.length > 0) return latest;
    }
    const trending = feedFromHome(data, "trending");
    return trending.length > 0 ? trending : allManga(data);
  }

  private paginate(items: Item[], page: number): PagedItemList {
    const start = (page - 1) * LOCAL_PAGE_SIZE;
    const slice = items.slice(start, start + LOCAL_PAGE_SIZE);
    return {
      items: slice,
      total: items.length,
      isLastPage: start + LOCAL_PAGE_SIZE >= items.length,
    };
  }

  private async fetchHtml(path: string): Promise<string> {
    const response = await this.client.get(path);
    const body = await response.text();
    if (!response.ok) {
      if (response.status === 403 || response.status === 503) {
        throw new CloudflareError(`${BASE_URL}/`);
      }
      throw new Error(`ComiX answered ${response.status} for ${path}`);
    }
    return body;
  }
}

function dedupe(manga: ComixManga[]): ComixManga[] {
  const seen = new Set<string>();
  const out: ComixManga[] = [];
  for (const entry of manga) {
    if (!entry?.hid || seen.has(entry.hid)) continue;
    seen.add(entry.hid);
    out.push(entry);
  }
  return out;
}

/** Ids may arrive as `hid`, `/title/hid-slug` or a full URL. */
function normaliseId(contentId: string): string {
  const value = (contentId ?? "").trim();
  if (!value) return value;
  const fromUrl = value.replace(/^https?:\/\/[^/]+\//, "");
  const path = fromUrl.replace(/^(title\/)?/, "");
  return path.split("/")[0].split("-")[0] || value;
}

export { Content };
