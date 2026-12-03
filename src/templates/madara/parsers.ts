/**
 * Madara (WP Manga) parsers.
 *
 * One grammar, many sites: every Madara install renders the same listing rows,
 * the same `post-content_item` summary blocks and the same chapter list, so the
 * selectors below are written to survive the small differences between themes
 * (wrapper class names, lazy-load attributes, ajax chapter lists).
 */
import {
  Chapter,
  Content,
  ContentRating,
  ContentStatus,
  ContentType,
  Item,
  ReadingMode,
} from "@suwatte/toolchain";
import { load } from "cheerio";

import {
  absoluteUrl,
  nonEmpty,
  parseChapterNumber,
  parseDate,
  parseVolume,
  toId,
} from "./utils";

const LISTING_SELECTOR =
  "div.page-item-detail, div.c-tabs-item__content, div.manga__item, div.page-listing-item, article.mdxr-card, .mdxr-card, .item-thumb, .c-image-hover";

const CHAPTER_SELECTOR =
  "li.wp-manga-chapter, #chapterlist li, .chapter-list li, ul.main.version-chap li";

const PAGE_SELECTOR =
  "div.reading-content img, li.blocks-gallery-item img, div.page-break img, #chapter-content img, .entry-content img";

const IMAGE_SIZE_SUFFIX = /-\d+x\d+(?=\.[a-z]{3,4}$)/i;

function imageFrom($: any, element: any, base: string): string | undefined {
  const candidates = [
    element.attr("data-src"),
    element.attr("data-lazy-src"),
    element.attr("data-original"),
    element.attr("srcset")?.split(/\s+/)[0],
    element.attr("src"),
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith("data:")) continue;
    const url = absoluteUrl(candidate, base).replace(IMAGE_SIZE_SUFFIX, "");
    if (url) return url;
  }
  return undefined;
}

/** Reads a `post-content_item` summary block by its heading label. */
function summaryValue($: any, label: string): string {
  let value = "";
  $("div.post-content_item").each((_: number, element: any) => {
    const node = $(element);
    const heading = node.find("div.summary-heading").text().replace(/\s+/g, " ").trim();
    if (heading.toLowerCase().startsWith(label.toLowerCase())) {
      value = node.find("div.summary-content").text().replace(/\s+/g, " ").trim();
    }
  });
  return value;
}

function genreList($: any): { id: string; title: string }[] {
  const seen = new Set<string>();
  const out: { id: string; title: string }[] = [];
  $("div.genres-content a, .genres-content a").each((_: number, element: any) => {
    const node = $(element);
    const title = node.text().replace(/\s+/g, " ").trim();
    if (!title) return;
    const id = title.toLowerCase().replace(/\s+/g, "-");
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, title });
  });
  return out;
}

// ================================= Items =================================

export function parseListing(html: string, base: string, rating: ContentRating): Item[] {
  const $ = load(html);
  const seen = new Set<string>();
  const items: Item[] = [];

  $(LISTING_SELECTOR).each((_: number, element: any) => {
    const node = $(element);
    const link = node.find("div.post-title a").first().length
      ? node.find("div.post-title a").first()
      : node.find("h3 a, h4 a, a[href]").first();

    const href = link.attr("href") ?? "";
    const id = toId(href, base);
    if (!id || !id.includes("/") || seen.has(id)) return;
    // Search and "latest" cards sometimes point at a chapter, not the series.
    if (/\/(chapter|chap|ch)[-_\/]|\/\d+(-|$)/i.test(id)) return;

    const title =
      link.text().replace(/\s+/g, " ").trim() || node.find("img").attr("alt") || id;
    seen.add(id);
    items.push({
      id,
      title,
      coverImage: imageFrom($, node.find("img").first(), base),
      webUrl: absoluteUrl(href, base),
      rating,
    });
  });

  return items;
}

/**
 * A label-free fallback that finds titles the theme-specific selectors miss.
 *
 * Newer skins keep changing the card wrapper class while the thing that matters
 * stays the same: an anchor into a content path, holding a cover image and the
 * title text. Chapter anchors are skipped, and ids are deduplicated.
 */
const CONTENT_PATH = /\/(title|manga|manhwa|manhua|series|comic|comics|komik|book|novel|webtoon|catalogue)\//i;
const CHAPTER_PATH = /\/(chapter|chap|ch|episode|ep)[-_\/]|\/\d+(?:-|\/|$)/i;

export function parseListingFallback(
  html: string,
  base: string,
  rating: ContentRating
): Item[] {
  const $ = load(html);
  const seen = new Set<string>();
  const items: Item[] = [];

  $("a[href]").each((_: number, element: any) => {
    const node = $(element);
    const href = node.attr("href") ?? "";
    if (!CONTENT_PATH.test(href) || CHAPTER_PATH.test(href)) return;

    const id = toId(href, base);
    if (!id || !id.includes("/") || seen.has(id)) return;
    if (id.split("/").length > 2) return;

    const image = node.find("img").first();
    const cover = image.length
      ? (image.attr("data-src") || image.attr("data-lazy-src") || image.attr("src")) ?? undefined
      : undefined;
    const title =
      image.attr("alt")?.trim() ||
      node.attr("title")?.trim() ||
      node.find("h3, h4, .tt, .ttl").first().text().replace(/\s+/g, " ").trim() ||
      node.text().replace(/\s+/g, " ").trim();
    if (!title || title.length < 2 || title.length > 180) return;
    // Navigation and "read latest" links sit on cards; skip them by requiring a cover.
    if (!cover) return;

    seen.add(id);
    items.push({
      id,
      title,
      coverImage: absoluteUrl(cover, base),
      webUrl: absoluteUrl(href, base),
      rating,
    });
  });

  return items;
}

// =============================== Series page ==============================

export function parsePostId(html: string): string | undefined {
  const $ = load(html);
  const postId =
    $("input.rating-post-id").attr("value") ||
    $("input[name='rating-post-id']").attr("value") ||
    $("div[id^='manga-chapters-holder']").attr("data-id") ||
    $("#manga-chapters-holder").attr("data-id");
  return postId ? String(postId).trim() : undefined;
}

function statusFrom(text: string): ContentStatus {
  const value = text.toLowerCase();
  if (/complet|end/.test(value)) return ContentStatus.COMPLETED;
  if (/on hold|hiatus|paused/.test(value)) return ContentStatus.HIATUS;
  if (/cancel|dropped/.test(value)) return ContentStatus.CANCELLED;
  if (/ongoing|on going|releasing|publishing/.test(value)) return ContentStatus.ONGOING;
  return ContentStatus.UNKNOWN;
}

export function parseContent(
  html: string,
  id: string,
  base: string,
  rating: ContentRating
): Content {
  const $ = load(html);
  const genres = genreList($);

  const title =
    $("div.post-title h1").first().text().trim() ||
    $("div.post-title h3").first().text().trim() ||
    $("meta[property='og:title']").attr("content")?.trim() ||
    $("h1.entry-title").first().text().trim() ||
    id;

  const authors = $("div.author-content a, div.artist-content a")
    .toArray()
    .map((element: any) => $(element).text().replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const description = $("div.description-summary div.summary__content, div.description-summary")
    .first()
    .text()
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const ratingValue =
    $("div.summary-content span[property='ratingValue']").first().text().trim() ||
    $("meta[itemprop='ratingValue']").attr("content") ||
    "";

  // The theme files "manhwa"/"manhua" under its tag list, not its genre list.
  const tags = $("a[href*='/tag/'], .wp-manga-tags-list a")
    .toArray()
    .map((element: any) => $(element).text().replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);

  const contentType =
    tags.includes("manhwa") || genres.some((g) => /manhwa/i.test(g.title))
      ? ContentType.MANHWA
      : tags.includes("manhua") || genres.some((g) => /manhua/i.test(g.title))
        ? ContentType.MANHUA
        : ContentType.MANGA;

  const cover =
    imageFrom($, $("div.summary_image img").first(), base) ??
    $("meta[property='og:image']").attr("content") ??
    "";

  return {
    title: title || id,
    coverImage: absoluteUrl(cover, base),
    webUrl: `${base}/${id.replace(/^\/+/, "")}/`,
    rating,
    status: statusFrom(summaryValue($, "Status")),
    contentType,
    readingMode:
      contentType === ContentType.MANGA ? ReadingMode.PAGED_MANGA : ReadingMode.PAGED_VERTICAL,
    summary: description || undefined,
    genres: nonEmpty(genres),
    credits: nonEmpty(authors.map((name: string) => ({ name, role: "Author" }))),
    additionalTitles: nonEmpty(
      summaryValue($, "Alternative")
        .split(/[,|]/)
        .map((value) => value.trim())
        .filter(Boolean)
    ),
    additionalDetails: {
      ...(ratingValue ? { Rating: ratingValue } : {}),
      ...(summaryValue($, "Release") ? { Released: summaryValue($, "Release") } : {}),
    },
  };
}

// ================================ Chapters ================================

export function parseChapters(html: string, base: string, language: string): Chapter[] {
  const $ = load(html);
  const chapters: Chapter[] = [];

  $(CHAPTER_SELECTOR).each((_: number, element: any) => {
    const node = $(element);
    const link = node.find("a").first();
    const href = link.attr("href") ?? "";
    if (!href) return;

    const title = link.text().replace(/\s+/g, " ").trim();
    const dateText =
      node.find("span.chapter-release-date").text().trim() ||
      node.find(".chapter-release-date i").text().trim();
    const number = parseChapterNumber(title);

    chapters.push({
      id: absoluteUrl(href, base),
      index: 0,
      number: number ?? -1,
      volume: parseVolume(title),
      title: title || undefined,
      language,
      date: parseDate(dateText),
      webUrl: absoluteUrl(href, base),
    });
  });

  // Last resort: newer builds of the theme render the list client-side, so the
  // container selectors can come up empty while chapter anchors are still there.
  if (chapters.length === 0) {
    const seen = new Set<string>();
    $("a[href]").each((_: number, element: any) => {
      const node = $(element);
      const href = absoluteUrl(node.attr("href") ?? "", base);
      if (!href || seen.has(href)) return;
      // `/chapter-12`, `-chapter-12`, `/chap-3`, Turkish `/bolum-4`.
      if (!/(?:^|[-\/])(?:chapter|chap|bolum|episode|ep)[-\/]?\d/i.test(href)) return;
      const text = node.text().replace(/\s+/g, " ").trim();
      seen.add(href);
      chapters.push({
        id: href,
        index: 0,
        number: parseChapterNumber(text) ?? parseChapterNumber(href) ?? -1,
        title: text || undefined,
        language,
        webUrl: href,
      });
    });
  }

  // The theme lists newest first; the app wants oldest first.
  chapters.reverse();
  chapters.forEach((chapter, index) => {
    chapter.index = index;
    if (chapter.number < 0 && chapters.length > 1 && chapter.title) {
      chapter.number = index + 1;
    }
  });

  return chapters;
}

// ================================= Pages =================================

export function parsePages(html: string, base: string): string[] {
  const $ = load(html);
  const pages: string[] = [];
  const seen = new Set<string>();

  $(PAGE_SELECTOR).each((_: number, element: any) => {
    const url = imageFrom($, $(element), base);
    if (!url || seen.has(url)) return;
    if (/logo|avatar|banner|placeholder|discord/i.test(url)) return;
    seen.add(url);
    pages.push(url);
  });

  if (pages.length > 0) return pages;

  // Some chapters keep every page inside a script or data attribute.
  $("div.reading-content, div.page-break").each((_: number, element: any) => {
    const raw = $(element).text();
    const match = raw.match(/https?:\/\/[^\s"']+\.(?:jpg|jpeg|png|webp)/gi);
    if (!match) return;
    for (const url of match) {
      if (!seen.has(url)) {
        seen.add(url);
        pages.push(url);
      }
    }
  });

  if (pages.length > 0) return pages;

  // Finally: client-rendered readers still emit their pages as preload/prefetch
  // links or inline JSON, so the document order of image URLs is the page order.
  const inline = html.match(/https?:\/\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp)/gi) ?? [];
  const background = /logo|avatar|banner|placeholder|discord|favicon|sprite|\/covers?\//i;
  for (const url of inline) {
    if (seen.has(url) || background.test(url)) continue;
    seen.add(url);
    pages.push(url);
  }

  return pages;
}

/** True when the listing offers a link to the page after `page`. */
export function hasNextPage(html: string, page: number): boolean {
  const $ = load(html);
  const next = `page/${page + 1}/`;
  return (
    $(`a[href*="${next}"]`).length > 0 ||
    $("a.nextpostslink").length > 0 ||
    $("div.nav-previous a").length > 0 ||
    $("link[rel='next']").length > 0
  );
}

/** Genres a site actually exposes, read from its own search page. */
export function parseGenreOptions(
  html: string,
  base: string
): { id: string; title: string }[] {
  const $ = load(html);
  const seen = new Set<string>();
  const out: { id: string; title: string }[] = [];

  const add = (id: string, title: string): void => {
    const label = title.replace(/\s+/g, " ").trim();
    if (!label || label.length > 30 || seen.has(id)) return;
    seen.add(id);
    out.push({ id, title: label });
  };

  // 1. The theme's own genre links (`/manga-genre/…`, `/genre/…`).
  $("a[href*='/genre/']").each((_: number, element: any) => {
    const node = $(element);
    const href = node.attr("href") ?? "";
    const match = href.match(/\/(?:manga-)?genre\/([^/]+)\/?/);
    if (!match) return;
    add(decodeURIComponent(match[1]).toLowerCase(), node.text());
  });

  // 2. Madara's search form carries its whole genre list as checkboxes even when
  //    the menu only shows a few, which is what the search screen should offer.
  $("input[name='genre[]']").each((_: number, element: any) => {
    const node = $(element);
    const value = node.attr("value");
    if (!value) return;
    const label = node.parent().text().replace(/\s+/g, " ").trim();
    add(value.toLowerCase(), label || value);
  });
  $("option[value^='genre'], li.genre a").each((_: number, element: any) => {
    const node = $(element);
    const text = node.text().replace(/\s+/g, " ").trim();
    if (text.length > 1 && text.length < 30) add(text.toLowerCase().replace(/\s+/g, "-"), text);
  });

  return out.sort((a, b) => a.title.localeCompare(b.title));
}
