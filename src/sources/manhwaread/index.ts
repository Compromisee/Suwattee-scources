"use httpclient";

/**
 * ManhwaRead for Suwatte.
 *
 * Everything the site exposes is wired up: the twelve sort orders, keyword
 * matching modes, AND/OR tag logic, status, publish-year and chapter-count
 * ranges, and the full multi-select groups (genres, publishers, tags — including
 * and excluding — plus the artists/authors pickers the form serves).
 *
 * The whole catalogue sits behind a Cloudflare challenge, so requests go through
 * a cookie jar that remembers what the reader earns when Suwatte opens the
 * resolution URL, and every call falls back to the second mirror
 * (`manhwaread.org`) before giving up.
 *
 * Markup and query names cross-checked against keiyoushi/extensions-source
 * `en/manhwaread` (Apache-2.0); the implementation here is independent.
 */
import {
  Chapter,
  ChapterUnavailableError,
  Content,
  Delegate,
  HomePage,
  ItemListRequest,
  PagedItemList,
  PickerFilter,
  SearchFilter,
  SearchRequest,
  SelectFilter,
  SortOptions,
  SourceConfiguration,
  SourceInfo,
  TextFilter,
  UIPicker,
  UIStepper,
  UIForm,
} from "@suwatte/toolchain";

import type { SuwatteConfiguration } from "../../support/config";
import { load } from "cheerio";

import {
  BASE_URL,
  DEFAULT_CHAPTER_RANGE,
  DEFAULT_YEAR_RANGE,
  FEEDS,
  KEYWORD_MODES,
  MIRRORS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  STORE_KEY,
  TAG_MODES,
  USER_AGENT,
} from "./constants";
import { LiveOptions, fallbackOptions, readLiveOptions } from "./filters";
import { info } from "./info";
import {
  hasNextPage,
  parseChapterPages,
  parseChapters,
  parseContent,
  parseListing,
  toChapters,
} from "./parsers";
import { normaliseSlug } from "./utils";
import { QueryBuilder } from "../../support/compat";

/** The advanced-search form ships every option, so it is read once per session. */
const FILTER_TTL_MS = 30 * 60 * 1000;

type Filters = Record<string, unknown>;

const selectValues = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string");
  const wrapped = value as { include?: string[]; exclude?: string[] };
  return [...(wrapped.include ?? []), ...(wrapped.exclude ?? [])];
};

const includeValues = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string");
  return (value as { include?: string[] }).include ?? [];
};

const excludeValues = (value: unknown): string[] => {
  if (!value || Array.isArray(value)) return [];
  return (value as { exclude?: string[] }).exclude ?? [];
};

export default class ManhwaRead implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 2, period: 1 },
    timeout: 30_000,
    retries: { count: 1, delay: 800 },
    // Suwatte opens this when Cloudflare answers with a challenge; the cookies
    // the reader earns there are replayed on every request below.
    cloudflareResolutionURL: `${BASE_URL}/`,
  });

  private base = BASE_URL;
  private timeoutSeconds = 30;
  private cookies: Record<string, string> = {};
  private cookiesLoaded = false;
  private options?: { at: number; value: LiveOptions };

  constructor() {
    this.client.interceptors.request.use(async (request) => {
      const jar = await this.jar();
      const names = Object.keys(jar);
      if (names.length > 0) {
        const domain = hostOf(this.base);
        const merged = (request.cookies ?? []).filter((cookie) => !names.includes(cookie.name));
        merged.push(...names.map((name) => ({ name, value: jar[name], domain })));
        request.cookies = merged;
      }
      return request;
    });

    this.client.interceptors.response.use(async (response) => {
      this.remember(response.headers.get("set-cookie") ?? "");
      return response;
    });
  }

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${this.base}/`,
      cloudflareResolutionURL: `${BASE_URL}/`,
      // Covers and pages sit on separate CDNs that also check the challenge
      // cookies, so image requests borrow this client.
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

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    return this.search({ sortby: request.key ?? "release", order: "desc" }, page);
  }

  // ================================ Search =================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORT_OPTIONS, disableOrdering: false };
  }

  /**
   * Filter order mirrors the site's own form: keyword behaviour, tag logic,
   * status, then the multi-select groups, then the numeric ranges.
   */
  async getSearchFilters(): Promise<SearchFilter[]> {
    const options = await this.liveOptions().catch(() => fallbackOptions());
    const list = (entries: { id: string; title: string }[], field: string, title: string) =>
      entries.length > 0 ? SearchFilter(field, title, SelectFilter(entries, false)) : undefined;

    const filters: (SearchFilter | undefined)[] = [
      SearchFilter("keywordMode", "Keyword Mode", PickerFilter(KEYWORD_MODES)),
      SearchFilter("tagMode", "Tags Search Mode", PickerFilter(TAG_MODES)),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
      list(options.genres, "genres", `Genres (${options.genres.length})`),
      options.tags.length > 0
        ? SearchFilter(
            "tags",
            `Tags (${options.tags.length})`,
            // `exclude` turns this into an include/exclude picker, which is how
            // the site treats tags (`including[]` / `excluding[]`).
            SelectFilter(options.tags, true),
            "Include or exclude; AND/OR is set above"
          )
        : undefined,
      list(options.publishers, "publishers", `Publishers (${options.publishers.length})`),
      list(options.artists, "artists", `Artists (${options.artists.length})`),
      list(options.authors, "authors", `Authors (${options.authors.length})`),
      SearchFilter("yearRange", "Publish Year", TextFilter(), DEFAULT_YEAR_RANGE),
      SearchFilter("chapterRange", "Number of Chapters", TextFilter(), DEFAULT_CHAPTER_RANGE),
    ];

    return filters.filter((filter): filter is SearchFilter => filter !== undefined);
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as Filters;
    const params: Record<string, string | string[]> = {};

    const sortKey = request.sort?.key && SORT_OPTIONS.some((option) => option.id === request.sort?.key)
      ? request.sort.key
      : "release";
    params.sortby = sortKey;
    params.order = request.sort?.ascending ? "asc" : "desc";

    const query = request.query?.trim();
    if (query) params.s = query;

    const keywordMode = filters.keywordMode as string | undefined;
    if (keywordMode && keywordMode !== KEYWORD_MODES[0].id) params.keyword_mode = keywordMode;

    const tagMode = filters.tagMode as string | undefined;
    if (tagMode) params.s_mode = tagMode;

    const status = filters.status as string | undefined;
    if (status && status !== "all") params.status = status;

    const addMany = (field: string, name: string, values: string[]) => {
      if (values.length > 0) params[name] = values;
    };
    addMany("genres", "genres[]", selectValues(filters.genres));
    addMany("publishers", "publishers[]", selectValues(filters.publishers));
    addMany("artists", "artists[]", selectValues(filters.artists));
    addMany("authors", "authors[]", selectValues(filters.authors));
    addMany("tags", "including[]", includeValues(filters.tags));
    addMany("tags", "excluding[]", excludeValues(filters.tags));

    const yearRange = (filters.yearRange as string | undefined)?.trim();
    if (yearRange) params.year_range = yearRange;
    const chapterRange = (filters.chapterRange as string | undefined)?.trim();
    if (chapterRange) params.chapter_range = chapterRange;

    return this.search(params, page);
  }

  // ================================ Content ================================

  async getContent(contentId: string): Promise<Content> {
    const slug = normaliseSlug(contentId);
    const html = await this.fetch(`/manhwa/${slug}/`);
    return parseContent(html, slug, this.base);
  }

  // ================================ Chapters ================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    const slug = normaliseSlug(contentId);
    const html = await this.fetch(`/manhwa/${slug}/`);
    const seeds = parseChapters(html, slug, this.base);
    if (seeds.length === 0) {
      throw new ChapterUnavailableError("ManhwaRead has no chapters for this title yet.");
    }
    return toChapters(seeds);
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const url = chapterId.startsWith("http") ? chapterId : `${this.base}${chapterId}`;
    // The reader answers XHR requests with the page payload; a plain document
    // request returns the same markup, but the header keeps both paths working.
    const html = await this.fetch(url, true);
    const pages = parseChapterPages(html);
    if (pages.length === 0) {
      throw new ChapterUnavailableError(
        "ManhwaRead did not return page images for this chapter. Clear the verification in the app and retry."
      );
    }
    return pages.map((page) => ({ url: page }));
  }

  // ================================ Settings ===============================

  getSettingsPage(): Promise<UIForm> {
    // Populated once the stored mirror has been read.
    return Promise.resolve({
      sections: [
        {
          header: "Connection",
          footer:
            "Both hosts serve the same catalogue. If one starts failing, switch here — the choice and any saved verification cookies are kept for next launch.",
          views: [
            UIPicker({
              id: "mirror",
              title: "Mirror",
              options: MIRRORS.map((mirror) => ({ id: mirror, title: hostOf(mirror) })),
              currentValue: this.base,
              defaultValue: BASE_URL,
            }),
            UIStepper({
              id: "timeout",
              title: "Request timeout (seconds)",
              lowerBound: 10,
              upperBound: 60,
              step: 5,
              currentValue: this.timeoutSeconds,
              defaultValue: 30,
            }),
          ],
        },
      ],
    });
  }

  async onFormSubmitted(id: string, data: Record<string, unknown>): Promise<void> {
    if (id !== "settings") return;
    const mirror = data.mirror as string | undefined;
    if (mirror && MIRRORS.includes(mirror) && mirror !== this.base) {
      this.base = mirror;
      await ObjectStore.set(STORE_KEY, { ...this.cookies, __mirror: mirror }).catch(() => undefined);
    }
    const timeout = Number(data.timeout);
    if (Number.isFinite(timeout) && timeout >= 10 && timeout <= 60) {
      this.timeoutSeconds = timeout;
    }
  }

  // ================================ Helpers ================================

  private async search(
    params: Record<string, string | string[]>,
    page: number
  ): Promise<PagedItemList> {
    const query = new QueryBuilder();
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) {
        value.forEach((entry) => query.append(key, entry));
      } else if (value !== undefined && value !== null && `${value}`.length > 0) {
        query.set(key, `${value}`);
      }
    }

    const path = page > 1 ? `/page/${page}/?${query.toString()}` : `/?${query.toString()}`;
    const html = await this.fetch(path);
    const items = parseListing(html, this.base);
    return {
      items,
      isLastPage: items.length === 0 || !hasNextPage(html, page),
    };
  }

  private async liveOptions(): Promise<LiveOptions> {
    if (this.options && Date.now() - this.options.at < FILTER_TTL_MS) {
      return this.options.value;
    }
    // Any page renders the advanced search form; an empty search is the
    // cheapest one that keeps the form on the page.
    const html = await this.fetch("/?s=").catch(async () => this.fetch("/"));
    const value = readLiveOptions(html);
    this.options = { at: Date.now(), value };
    return value;
  }

  /**
   * One request with mirror fallback and challenge detection. A Cloudflare page
   * is turned into `CloudflareError`, which is what tells Suwatte to open the
   * resolution URL and retry once the reader has cleared it.
   */
  private async fetch(path: string, xhr = false): Promise<string> {
    await this.jar();
    const tried: string[] = [];
    let lastError: unknown;

    for (const base of this.mirrorOrder()) {
      const url = path.startsWith("http") ? path : `${base}${path}`;
      tried.push(url);
      try {
        const response = await this.client.get(url, {
          timeout: this.timeoutSeconds * 1000,
          headers: xhr
            ? {
                "X-Requested-With": "XMLHttpRequest",
                Accept: "application/json, text/javascript, text/html, */*; q=0.01",
                Referer: `${base}/`,
              }
            : { Referer: `${base}/` },
        });
        const body = await response.text();

        if (looksLikeChallenge(body)) {
          throw new CloudflareError(`${base}/`);
        }
        if (!response.ok) {
          throw new Error(`ManhwaRead answered ${response.status} for ${url}`);
        }

        this.base = base;
        return body;
      } catch (error) {
        lastError = error;
        // A challenge needs the reader, not the other mirror.
        if (error instanceof CloudflareError) throw error;
      }
    }

    throw lastError ?? new Error(`ManhwaRead could not reach ${tried.join(" or ")}`);
  }

  private mirrorOrder(): string[] {
    return [this.base, ...MIRRORS.filter((mirror) => mirror !== this.base)];
  }

  private async jar(): Promise<Record<string, string>> {
    if (this.cookiesLoaded) return this.cookies;
    this.cookiesLoaded = true;
    const stored = await ObjectStore.object(STORE_KEY).catch(() => null);
    if (stored && typeof stored === "object") {
      this.cookies = stored as Record<string, string>;
      const preferred = this.cookies["__mirror"];
      if (preferred && MIRRORS.includes(preferred)) {
        this.base = preferred;
        delete this.cookies["__mirror"];
      }
    }
    return this.cookies;
  }

  /** Keeps every cookie the site issues, so one verification covers the session. */
  private remember(setCookie: string): void {
    if (!setCookie) return;
    for (const part of setCookie.split(/,(?=\s*[A-Za-z0-9_\-]+=)/)) {
      const match = part.trim().match(/^([^=;\s]+)=([^;]*)/);
      if (!match) continue;
      const [, name, value] = match;
      if (name.length === 0 || value === "deleted") continue;
      this.cookies[name] = value;
    }
    this.cookies["__mirror"] = this.base;
    void ObjectStore.set(STORE_KEY, this.cookies).catch(() => undefined);
  }
}

function hostOf(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

/** A Cloudflare interstitial is a challenge page with no catalogue markup. */
function looksLikeChallenge(html: string): boolean {
  if (!html || html.length > 200_000) return false;
  const sample = html.slice(0, 6000).toLowerCase();
  return (
    sample.includes("just a moment") ||
    sample.includes("cf-mitigated") ||
    sample.includes("cf-chl") ||
    sample.includes("checking your browser") ||
    sample.includes("enable javascript and cookies to continue") ||
    (sample.includes("challenges.cloudflare.com") && !sample.includes("manga-item"))
  );
}

/** Keeps `load` referenced for parsers that accept a Cheerio instance. */
export const __internal = { load };
