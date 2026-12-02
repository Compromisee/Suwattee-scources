"use httpclient";

/**
 * HentaiEnvy — a hand-written source, in the shape of the Inkget sources.
 *
 * The site is a gallery catalogue, not a chapter reader:
 *
 *   /                         the front page, 264 cards, `?page=N` to page back
 *   /category/<name>/         Doujinshi, Manga, Artist CG, Image Set, Western
 *   /tag/<tag>/               one tag, ranked by rating
 *   /language/<lang>/         one language
 *   /?q=<query>               search
 *   /tags/?page=N             147 tags per page, 113 pages
 *   /gallery/<id>/            one gallery: cover, tags, artist, characters
 *   /g/                                       the reader, one image per page
 *
 * A gallery is one *chapter* whose pages are `m<server>.hentaienvy.com/<dir>/
 * <id>/<n>.jpg`; only the thumbnail form (`<n>t.jpg`) is published in the
 * markup, so the reader rewrites `1t.jpg` to `1.jpg` — the CDN serves it and
 * rejects anything else with a 404.
 *
 * Written against the live markup; no Inkget code is copied.
 */
import {
  Chapter,
  Content,
  ContentRating,
  ContentStatus,
  ContentType,
  Delegate,
  HomePage,
  Item,
  ItemListRequest,
  ItemPageResponse,
  PageSectionStyle,
  PagedItemList,
  SearchFilter,
  SearchRequest,
  SelectFilter,
  SortOptions,
  SourceInfo,
} from "@suwatte/toolchain";
import { load } from "cheerio";
import type * as cheerio from "cheerio";

import type { SuwatteConfiguration } from "../../support/config";
import { QueryBuilder, resolveUrl } from "../../support/compat";

const BASE_URL = "https://hentaienvy.com";

const HEADERS = { Referer: `${BASE_URL}/`, Accept: "text/html,application/xhtml+xml" };

/** The advanced-search checkboxes, in the site's own order. */
const CATEGORIES = [
  { id: "manga", title: "Manga" },
  { id: "doujinshi", title: "Doujinshi" },
  { id: "western", title: "Western" },
  { id: "image-set", title: "Image Set" },
  { id: "artist-cg", title: "Artist CG" },
];

const LANGUAGES = [
  { id: "english", title: "English" },
  { id: "japanese", title: "Japanese" },
  { id: "spanish", title: "Spanish" },
  { id: "french", title: "French" },
  { id: "korean", title: "Korean" },
  { id: "german", title: "German" },
  { id: "russian", title: "Russian" },
];

const SORTS = [
  { id: "new", title: "Newest" },
  { id: "popular", title: "Most popular" },
];

/** The tags the front page and the tag directory agree on; refreshed by the build. */
const TAGS = [
  "big-breasts",
  "uncensored",
  "sole-female",
  "sole-male",
  "nakadashi",
  "sole-girl",
  "stockings",
  "glasses",
  "school-uniform",
  "femdom",
  "group",
  "anal",
  "yuri",
  "yaoi",
  "monster",
  "tentacles",
  "milf",
  "loli",
  "shotacon",
  "netorare",
  "cheating",
  "harem",
  "defloration",
  "impregnation",
  "bondage",
  "mind-break",
  "sweat",
  "full-color",
  "heart-pupils",
  "beautiful-girl",
  "tomgirl",
  "females-only",
  "males-only",
  "exhibitionism",
  "rimjob",
  "bikini",
  "kemonomimi",
  "elf",
  "sister",
  "aunt",
];

// ============================== Utilities ===============================

const clean = (value: string | undefined | null) => (value ?? "").replace(/\s+/g, " ").trim();

/** `/gallery/1661477/` and `https://…/g/1661477/1/` both carry the id. */
function galleryId(value: string | undefined): string | null {
  const match = /(?:g|gallery)\/(\d+)/i.exec(String(value ?? ""));
  return match ? match[1] : null;
}

/** The site ranks by an integer score, not a decimal rating. */
function scoreOf(card: unknown): number {
  const text = clean(String(card ?? ""));
  const percent = /(\d+)\s*%/.exec(text);
  return percent ? Number(percent[1]) / 10 : 0;
}

/** `<n>t.jpg` → `<n>.jpg`: the reader serves the full image under that name. */
function fullImage(thumbnail: string): string {
  return thumbnail.replace(/\/(\d+)t\.(jpg|jpeg|png|webp)$/i, "/$1.$2");
}

export default class HentaiEnvy implements Delegate {
  static info: SourceInfo = {
    id: "to.hentaienvy",
    name: "HentaiEnvy",
    version: 1.0,
    website: BASE_URL,
    // Site languages; the app needs one code per runner, and galleries are
    // published in all of these, so the list carries the primary set (Suwatte
    // groups by the first code it recognises).
    languages: ["en", "ja", "es", "ko", "ru"],
    rating: ContentRating.MATURE,
    minSupportedAppVersion: "7.0.0",
  };

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: HEADERS,
    rateLimit: { permits: 2, period: 1 },
    timeout: 25_000,
    retries: { count: 2, delay: 800 },
  });

  getConfiguration(): SuwatteConfiguration {
    return {
      imageReferer: `${BASE_URL}/`,
      cloudflareResolutionURL: `${BASE_URL}/`,
    };
  }

  /** One GET, with the two failures the app should hear about named plainly. */
  private async fetchHtml(path: string): Promise<string> {
    const response = await this.client.get(path);
    const body = await response.text();
    if (/just a moment|checking your browser|cf-challenge/i.test(body) && body.length < 20_000) {
      // A global declared by the runtime, not an import: the app answers it by
      // handing the check to the reader.
      throw new CloudflareError(`${BASE_URL}/`);
    }
    if (!response.ok && response.status >= 400) {
      throw new Error(`HentaiEnvy answered ${response.status} for ${path}`);
    }
    return body;
  }

  // ================================ Home =================================

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: "home", title: "Home", content: { page: "home" } },
        { id: "new", title: "Newest", content: { list: { key: "new" } } },
        { id: "popular", title: "Popular", content: { list: { key: "popular" } } },
        { id: "doujinshi", title: "Doujinshi", content: { list: { key: "doujinshi" } } },
        { id: "manga", title: "Manga", content: { list: { key: "manga" } } },
        { id: "artist-cg", title: "Artist CG", content: { list: { key: "artist-cg" } } },
        { id: "image-set", title: "Image Sets", content: { list: { key: "image-set" } } },
      ],
    };
  }

  async getItemPage(key: string): Promise<ItemPageResponse> {
    if (key !== "home") throw new Error(`Unknown page: ${key}`);
    return {
      sections: [
        { id: "home-new", title: "Just Added", style: PageSectionStyle.HIGHLIGHT },
        { id: "home-popular", title: "Most Popular", style: PageSectionStyle.GRID },
        { id: "home-doujinshi", title: "Doujinshi", style: PageSectionStyle.DETAIL_HORIZONTAL },
        { id: "home-manga", title: "Manga", style: PageSectionStyle.GALLERY },
        { id: "home-tags", title: "By Tag", style: PageSectionStyle.TAG_GRID },
      ],
      isLastPage: true,
    };
  }

  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== "home") throw new Error(`Unsupported page key: ${pageKey}`);
    switch (sectionKey) {
      case "home-new":
        return (await this.listing("/", 1)).items;
      case "home-popular":
        return (await this.listing("/", 1)).items.slice().reverse();
      case "home-doujinshi":
        return (await this.listing("/category/doujinshi/", 1)).items;
      case "home-manga":
        return (await this.listing("/category/manga/", 1)).items;
      case "home-tags":
        // The tag shelf is the filter vocabulary, offered as browse shortcuts.
        return TAGS.slice(0, 20).map((tag) => ({
          id: `tag:${tag}`,
          title: tag.replace(/-/g, " "),
          cover: "",
          rating: 0,
          additionalTitles: [],
        })) as unknown as Item[];
      default:
        throw new Error(`Unknown page section: ${sectionKey}`);
    }
  }

  // ============================== Listings ===============================

  private urlFor(key: string, page: number, query = ""): string {
    const params = new QueryBuilder();
    if (page > 1) params.set("page", String(page));

    if (query) {
      params.set("q", query);
      const tail = params.toString();
      return tail ? `/?${tail}` : "/";
    }
    if (key === "new" || key === "popular" || key === "home") return page > 1 ? `/?page=${page}` : "/";
    if (key.startsWith("tag:")) {
      const tag = key.slice(4);
      return page > 1 ? `/tag/${tag}/?page=${page}` : `/tag/${tag}/`;
    }
    if (key.startsWith("language:")) {
      const language = key.slice(9);
      return page > 1 ? `/language/${language}/?page=${page}` : `/language/${language}/`;
    }
    if (CATEGORIES.some((category) => category.id === key)) {
      return page > 1 ? `/category/${key}/?page=${page}` : `/category/${key}/`;
    }
    return page > 1 ? `/?page=${page}` : "/";
  }

  /** Every path that lists galleries uses the same card markup. */
  private async listing(path: string, page: number): Promise<PagedItemList> {
    return this.parseListing(await this.fetchHtml(path), page);
  }

  private parseListing(html: string, page: number): PagedItemList {
    const $ = load(html);
    const items: Item[] = [];
    const seen = new Set<string>();

    $("article.hnv-gallery-card").each((_, element) => {
      const card = $(element);
      const link = card.find("a.hnv-gallery-card__cover").attr("href") ?? card.find("h2 a").attr("href");
      const id = galleryId(link);
      if (!id || seen.has(id)) return;
      seen.add(id);

      const title = clean(card.find(".hnv-gallery-card__title").text()) || clean(card.find("img").attr("alt"));
      const cover = card.find("img").attr("src") ?? "";
      const flags = card
        .find(".hnv-gallery-card__meta a")
        .map((__, node) => clean($(node).text()))
        .get()
        .filter(Boolean);

      items.push({
        id,
        title,
        cover: cover.startsWith("http") ? cover : resolveUrl(cover, BASE_URL),
        additionalTitles: flags,
        // The rating rail is the site's own score, 0–100.
        rating: scoreOf(card.find(".hnv-gallery-card__rating").attr("aria-label")),
        status: ContentStatus.UNKNOWN,
        contentType: ContentType.MANGA,
      } as unknown as Item);
    });

    // A page is full when the markup offers a "next" link; the site pages to
    // 56,000, so its own links are the only honest signal.
    const hasNext = $('a[rel="next"], .pagination a').toArray().some((node) => {
      const href = $(node).attr("href") ?? "";
      return /\?page=(\d+)/.test(href) && Number(/\?page=(\d+)/.exec(href)![1]) > page;
    });

    return { items, isLastPage: !hasNext };
  }

  async getItemList(request: ItemListRequest, page: number): Promise<PagedItemList> {
    const key = request.key ?? "new";
    return this.listing(this.urlFor(key, page), page);
  }

  // =============================== Search ================================

  async getSortOptions(): Promise<SortOptions> {
    return { options: SORTS, disableOrdering: true };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    return [
      SearchFilter("category", "Category", SelectFilter(CATEGORIES, true)),
      SearchFilter("language", "Language", SelectFilter(LANGUAGES, true)),
      SearchFilter(
        "tag",
        "Tags",
        SelectFilter(
          TAGS.map((tag) => ({ id: tag, title: tag.replace(/-/g, " ") })),
          true
        )
      ),
    ];
  }

  /**
   * The site's own search. It has two endpoints and they are picky:
   *
   *   /search/?key=<text>[&page=N]          plain text search
   *   /advanced-search/?filter=yes&sort=…&m=1&…&key=<text>
   *                                        categories (m/d/w/i/a/g) and
   *                                        languages (en/jp/es/fr/kr/de/ru)
   *
   * The advanced form only answers when `filter=yes` and `sort` come *before*
   * `key` — the other order redirects and loses the query. A tag is its own path
   * and cannot be combined with either, so a tag selection takes the tag page.
   */
  async getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList> {
    const filters = (request.filters ?? {}) as {
      category?: { included?: string[] };
      language?: { included?: string[] };
      tag?: { included?: string[] };
    };

    const query = clean(request.query);
    const categories = filters.category?.included ?? [];
    const languages = filters.language?.included ?? [];
    const tag = filters.tag?.included?.[0];
    const sort = (request.sort?.key as string) === "popular" ? "popular" : "latest";

    if (tag) return this.listing(this.urlFor(`tag:${tag}`, page), page);

    const parts: string[] = [];
    if (categories.length || languages.length) {
      parts.push("filter=yes", `sort=${sort}`);
      const flags: Record<string, string> = { manga: "m", doujinshi: "d", western: "w", "image-set": "i", "artist-cg": "a" };
      for (const category of categories) if (flags[category]) parts.push(`${flags[category]}=1`);
      const langs: Record<string, string> = { english: "en", japanese: "jp", spanish: "es", french: "fr", korean: "kr", russian: "ru" };
      for (const language of languages) if (langs[language]) parts.push(`${langs[language]}=1`);
    } else {
      parts.push(`sort=${sort}`);
    }
    if (query) parts.push(`key=${encodeURIComponent(query)}`);
    if (page > 1) parts.push(`page=${page}`);

    const advanced = categories.length > 0 || languages.length > 0;
    const path = advanced
      ? `/advanced-search/?${parts.join("&")}`
      : `/search/?${parts.join("&")}`;
    return this.listing(path, page);
  }

  // =============================== Content ===============================

  async getContent(contentId: string): Promise<Content> {
    const id = galleryId(contentId) ?? contentId;
    const $ = load(await this.fetchHtml(`/gallery/${id}/`));

    const title = clean($("h1").first().text()) || clean($("title").text()).replace(/ - HentaiEnvy$/, "");
    const cover =
      $('meta[property="og:image"]').attr("content") ??
      $(".hnv-gallery-thumb img").first().attr("src") ??
      "";

    /** Nav links carry a count ("image set 149,883"); the label is the first token. */
    const labelOf = (node: cheerio.Cheerio<any>) => {
      const raw = clean(node.text()) || clean(node.attr("title"));
      return raw.replace(/[\s]+[\d,.]+$/, "").trim();
    };

    const tags = $('a[href^="/tag/"]')
      .map((__, node) => labelOf($(node)))
      .get()
      .filter(Boolean);
    const artists = $('a[href^="/artist/"]')
      .map((__, node) => labelOf($(node)))
      .get()
      .filter(Boolean);
    const characters = $('a[href^="/character/"]')
      .map((__, node) => labelOf($(node)))
      .get()
      .filter(Boolean);
    const category = labelOf($('a[href^="/category/"]').first());
    const language = labelOf($('a[href^="/language/"]').first());
    const pages = Number($("#js-thumbs-grid").attr("data-total-pages") ?? 0);

    const summary = [
      category && `Category: ${category}`,
      language && `Language: ${language}`,
      pages && `${pages} page${pages === 1 ? "" : "s"}`,
      artists.length && `Artist: ${[...new Set(artists)].join(", ")}`,
      characters.length && `Characters: ${[...new Set(characters)].join(", ")}`,
    ]
      .filter(Boolean)
      .join(" · ");

    return {
      id,
      title,
      cover: cover.startsWith("http") ? cover : resolveUrl(cover, BASE_URL),
      // A gallery has exactly one "chapter": the gallery itself.
      chapters: [
        {
          id: `${id}#gallery`,
          title: "Gallery",
          index: 0,
          number: 1,
          language: (language || "en").toLowerCase(),
        },
      ],
      number: 1,
      status: ContentStatus.COMPLETED,
      contentType: ContentType.MANGA,
      rating: ContentRating.MATURE,
      summary: summary || undefined,
      webUrl: `${BASE_URL}/gallery/${id}/`,
      properties: [
        { id: "category", title: "Category", value: category || "—" },
        { id: "language", title: "Language", value: language || "—" },
        { id: "pages", title: "Pages", value: String(pages || "—") },
      ],
      tags: [...new Set([...tags, ...(category ? [category] : []), ...(language ? [language] : [])])],
      additionalTitles: [...new Set([...artists, ...characters])],
    } as unknown as Content;
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = galleryId(contentId) ?? contentId;
    return [
      {
        id: `${id}#gallery`,
        title: "Gallery",
        index: 0,
        number: 1,
        language: "en",
      } as unknown as Chapter,
    ];
  }

  async getChapterPages(contentId: string, chapterId: string) {
    const id = galleryId(chapterId) ?? galleryId(contentId) ?? contentId;
    const $ = load(await this.fetchHtml(`/gallery/${id}/`));

    const total = Number($("#js-thumbs-grid").attr("data-total-pages") ?? 0);
    const thumbs = $(".hnv-gallery-thumb img")
      .map((__, node) => $(node).attr("src") ?? "")
      .get();
    const template = $("#js-thumbs-grid").attr("data-thumb-template") ?? "";

    // The grid only publishes `<n>t.jpg` thumbnails, at most 12 of them, and the
    // full image is not always the same file. The reader page for page 1 carries
    // the real URL, including its extension (galleries ship as .webp or .jpg),
    // so take the pattern from there and rebuild every page from it.
    let anchor = "";
    try {
      const reader = load(await this.fetchHtml(`/g/${id}/1/`));
      anchor =
        reader("img[src*='hentaienvy.com']")
          .map((__, node) => reader(node).attr("src") ?? reader(node).attr("data-src") ?? "")
          .get()
          .find((src) => /\/\d+\.(jpg|jpeg|png|webp)$/i.test(src)) ?? "";
    } catch {
      anchor = "";
    }

    const real = /(https:\/\/m\d+\.hentaienvy\.com\/[^/]+\/[^/]+\/)\d+\.(jpg|jpeg|png|webp)$/i.exec(anchor);
    const marked = /(https:\/\/m\d+\.hentaienvy\.com\/[^/]+\/[^/]+\/)\d+t\.(jpg|jpeg|png|webp)$/i.exec(
      thumbs[thumbs.length - 1] ?? ""
    );
    // Exactly one pattern wins; `data-thumb-template` only fills in the gaps.
    const base =
      real?.[1] ??
      marked?.[1] ??
      template.replace("{server}", "1").replace("{img_dir}", "").replace("{gallery_id}", id).replace(/\/\{page\}t\.jpg$/, "/");
    const ext = real?.[2] ?? marked?.[2] ?? "jpg";

    const count = total || thumbs.length;
    if (!count || !/^https:\/\/m\d+\.hentaienvy\.com\//.test(base)) {
      throw new Error("HentaiEnvy published no usable page pattern for this gallery");
    }

    const pages = Array.from({ length: count }, (__, index) => ({
      url: `${base}${index + 1}.${ext}`,
      page: index + 1,
    }));
    return pages;
  }



  // ============================== Misc ===================================

}

