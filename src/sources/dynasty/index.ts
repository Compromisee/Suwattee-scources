"use httpclient";

/**
 * Dynasty Reader — ported from Compromisee/Inkget-sources (MIT).
 *
 * Server-rendered catalogue: `/search?classes[]=Series` lists series,
 * `/series/<id>` holds its chapters as `dl.chapter-list dd`, and a chapter page
 * carries its pages in a `var pages = [...]` script. NSFW entries are filtered
 * out so the source stays inside the public catalogue.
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
import { load } from "cheerio";

import type { SuwatteConfiguration } from "../../support/config";
import { QueryBuilder, resolveUrl } from "../../support/compat";

const BASE_URL = "https://dynasty-scans.com";
const UNSAFE = /^(nsfw|hentai|pornographic|smut)$/i;

const info: SourceInfo = {
  id: "to.dynasty",
  name: "Dynasty Reader",
  version: 1.0,
  website: BASE_URL,
  languages: ["en"],
  rating: ContentRating.SUGGESTIVE,
  minSupportedAppVersion: "7.0.0",
};

export default class DynastyReader implements Delegate {
  static info: SourceInfo = info;

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: { Referer: `${BASE_URL}/`, Accept: "text/html,application/xhtml+xml" },
    rateLimit: { permits: 3, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 700 },
  });

  getConfiguration(): SuwatteConfiguration {
    return { imageReferer: `${BASE_URL}/`, cloudflareResolutionURL: `${BASE_URL}/` };
  }

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: "recent", title: "Recently Added", content: { list: { key: "recent" } } },
        { id: "popular", title: "Popular Series", content: { list: { key: "popular" } } },
      ],
    };
  }

  async getSortOptions(): Promise<SortOptions> {
    return {
      options: [
        { id: "recent", title: "Recently Added" },
        { id: "popular", title: "Popular" },
      ],
      disableOrdering: true,
    };
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    return this.search("", page, request.key === "popular" ? "popular" : "recent");
  }

  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    return this.search(request.query ?? "", page, "recent");
  }

  private async search(query: string, page: number, sort: string): Promise<PagedItemList> {
    const params = new QueryBuilder();
    params.set("q", query);
    params.set("page", String(page));
    params.append("classes[]", "Series");
    params.append("without[]", "nsfw");
    if (sort === "popular") params.append("sort", "popular");
    const response = await this.client.get(`${BASE_URL}/search?${params.toString()}`);
    const $ = load(await response.text());
    const items: Item[] = [];
    const seen = new Set<string>();

    $("dl.chapter-list dd").each((_: number, element: any) => {
      const row = $(element);
      const tags = row.find("a[href^='/tags/']").map((__: number, tag: any) => $(tag).text().trim()).get();
      if (tags.some((tag: string) => UNSAFE.test(tag.trim()))) return;
      const link = row.find("a.name[href^='/series/']").first();
      const href = link.attr("href") ?? "";
      const id = href.match(/\/series\/([a-z0-9_-]+)/i)?.[1];
      if (!id || seen.has(id)) return;
      seen.add(id);
      const image = row.find("img").first().attr("src") ?? row.find("img").first().attr("data-src");
      items.push({
        id,
        title: link.text().replace(/\s+/g, " ").trim() || id,
        coverImage: image ? resolveUrl(image, BASE_URL) : undefined,
        webUrl: `${BASE_URL}/series/${id}`,
        rating: ContentRating.SUGGESTIVE,
      } as Item);
    });

    const next = $("a[rel='next'], .pagination a.next_page").length > 0;
    return { items, isLastPage: !next || items.length === 0 };
  }

  async getContent(contentId: string): Promise<Content> {
    const id = contentId.match(/([a-z0-9_-]+)\/?$/i)?.[1] ?? contentId;
    const response = await this.client.get(`${BASE_URL}/series/${id}`);
    const html = await response.text();
    const $ = load(html);
    const title = $("h2.tag-title b").first().text().trim() || id;
    const labels = $(".tag-tags a[href^='/tags/']").map((_: number, tag: any) => $(tag).text().trim()).get();
    const cover = $("img").first().attr("src");
    const summary = $(".tag-description, .description").first().text().replace(/\s+/g, " ").trim();

    return {
      title,
      coverImage: cover ? resolveUrl(cover, BASE_URL) : "",
      summary: summary || undefined,
      webUrl: `${BASE_URL}/series/${id}`,
      status: ContentStatus.ONGOING,
      contentType: ContentType.MANGA,
      readingMode: ReadingMode.PAGED_MANGA,
      rating: ContentRating.SUGGESTIVE,
      genres: labels
        .filter((label: string) => !UNSAFE.test(label.trim()))
        .map((label: string) => ({ id: label.toLowerCase().replace(/\s+/g, "-"), title: label })),
    };
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = contentId.match(/([a-z0-9_-]+)\/?$/i)?.[1] ?? contentId;
    const response = await this.client.get(`${BASE_URL}/series/${id}`);
    const $ = load(await response.text());
    const chapters: Chapter[] = [];

    $("dl.chapter-list dd").each((_: number, element: any) => {
      const row = $(element);
      const tags = row.find("a[href^='/tags/']").map((__: number, tag: any) => $(tag).text().trim()).get();
      if (tags.some((tag: string) => UNSAFE.test(tag.trim()))) return;
      const link = row.find("a.name[href^='/chapters/']").first();
      const href = link.attr("href");
      if (!href) return;
      const slug = href.match(/\/chapters\/([a-z0-9_-]+)/i)?.[1] ?? href;
      const label = link.text().replace(/\s+/g, " ").trim();
      const number = Number(label.replace(/[^\d.]/g, ""));
      chapters.push({
        id: slug,
        index: chapters.length,
        number: Number.isFinite(number) && number > 0 ? number : chapters.length + 1,
        title: label || undefined,
        language: "en",
        webUrl: `${BASE_URL}/chapters/${slug}`,
      } as Chapter);
    });

    if (chapters.length === 0) {
      throw new ChapterUnavailableError("Dynasty Reader lists no chapters for this series.");
    }
    return chapters;
  }

  async getChapterPages(_contentId: string, chapterId: string): Promise<{ url: string }[]> {
    const slug = chapterId.match(/([a-z0-9_-]+)\/?$/i)?.[1] ?? chapterId;
    const response = await this.client.get(`${BASE_URL}/chapters/${slug}`);
    const text = await response.text();
    const $ = load(text);
    const labels = $("#main a[href^='/tags/']").map((_: number, tag: any) => $(tag).text().trim()).get();
    if (labels.some((label: string) => UNSAFE.test(label.trim()))) {
      throw new ChapterUnavailableError("This chapter is outside the public catalogue.");
    }
    const script = text.match(/\bvar\s+pages\s*=\s*(\[[\s\S]*?\]);/);
    if (!script) throw new ChapterUnavailableError("Dynasty Reader did not publish page images for this chapter.");
    const pages = JSON.parse(script[1]) as { image?: string }[];
    const urls = pages
      .map((page) => page.image)
      .filter((image): image is string => Boolean(image))
      .map((image) => resolveUrl(image, BASE_URL));
    if (urls.length === 0) throw new ChapterUnavailableError("This chapter has no readable pages.");
    return urls.map((url) => ({ url }));
  }
}
