/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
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

import { BASE_URL, MATURE_GENRES, SUGGESTIVE_GENRES } from "./constants";
import { ListingEntry, SeriesPageMeta } from "./types";
import {
  absoluteUrl,
  nonEmpty,
  parseChapterNumber,
  parseDate,
  parseVolume,
  titleCase,
  toId,
} from "./utils";

const LISTING_SELECTOR =
  "div.page-item-detail, div.c-tabs-item__content, article.mdxr-card, .mdxr-card";
const CHAPTER_SELECTOR = "li.wp-manga-chapter";
const PAGE_SELECTOR =
  "div.reading-content img, li.blocks-gallery-item img, div.page-break img, img.wp-manga-chapter-img";

const IMAGE_SIZE_SUFFIX = /-\d+x\d+(?=\.[a-z]{3,4}$)/i;

/** Madara themes put the real file in data-src and a placeholder in src. */
function imageFrom($: any, element: any, base: string): string | undefined {
  const candidates = [
    // this skin hides the CDN address in a "protected" attribute behind a claim
    element.attr("data-mdx-protected-src"),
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

function ownText($: any, element: any): string {
  return element
    .clone()
    .children()
    .remove()
    .end()
    .text()
    .replace(/\s+/g, " ")
    .trim();
}

// ================================= Items =================================

/** Normalises whitespace. */
function cleanLabel(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** The card's real title, from its own labelled link or heading. */
function cardTitle(node: any): string {
  const labelled = node.find("a[title]").filter((_: number, el: any) => {
    const title = String(node.find(el).attr?.("title") ?? "");
    return title.length > 2 && !/^(next|previous|start reading|rating)/i.test(title);
  }).first();
  const value = cleanLabel(node.find(labelled).attr("title"));
  if (value && !/^\d+\+?$/.test(value)) return value;
  return cleanLabel(node.find("h3 a[title], h4 a[title]").first().attr("title"));
}

/** `alt="Secret Class (Uncensored) Manhwa cover"` → the title. */
function coverAlt(node: any): string {
  return cleanLabel(node.find("img").first().attr("alt")).replace(/\s+(manhwa|manhua|manga|comic)\s+cover$/i, "");
}

/** Drops the age/uncensored badges a card link carries alongside its text. */
function stripBadges(text: string): string {
  return cleanLabel(text)
    .replace(/^(?:\d+\+|nsfw|uncensored|new|hot|adult|\s)+/i, "")
    .replace(/\b(nsfw|uncensored|18\+)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseListing(html: string, base: string = BASE_URL): Item[] {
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

    // This skin's card link wraps the `18+` age badge and the NSFW mask, so the
    // anchor's text string is "18+NSFW" for every title. Prefer, in order, the
    // card's own labelled title link, the cover's alt text, and only then text.
    const title =
      cardTitle(node) ||
      cleanLabel($( "#mdxr-series-title" ).text()) ||
      cleanLabel(node.find(".mdxr-popular-title, .mdxr-card-title, h3 a, h4 a").first().text()) ||
      coverAlt(node) ||
      cleanLabel(link.attr("title")) ||
      stripBadges(link.text()) ||
      id;
    seen.add(id);
    items.push({
      id,
      title,
      coverImage: imageFrom($, node.find("img").first(), base),
      webUrl: absoluteUrl(href, base),
      rating: ContentRating.MATURE,
    });
  });

  return items;
}

/**
 * Label-free fallback for this theme's newer skins: a cover link into a content
 * path, chapter links skipped.
 */
export function parseListingFallback(html: string, base: string = BASE_URL): Item[] {
  const $ = load(html);
  const seen = new Set<string>();
  const items: Item[] = [];

  $("a[href]").each((_: number, element: any) => {
    const node = $(element);
    const href = node.attr("href") ?? "";
    if (!/\/(title|manga|series|catalogue)\//i.test(href)) return;
    if (/\/(chapter|chap|ch)[-_\/]|\/\d+(?:-|\/|$)/i.test(href)) return;

    const id = toId(href, base);
    if (!id || !id.includes("/") || seen.has(id) || id.split("/").length > 2) return;

    const image = node.find("img").first();
    const cover = image.attr("data-src") || image.attr("data-lazy-src") || image.attr("src");
    if (!cover) return;
    const title =
      image.attr("alt")?.trim() ||
      node.attr("title")?.trim() ||
      node.find("h3, h4").first().text().replace(/\s+/g, " ").trim();
    if (!title || title.length < 2) return;

    seen.add(id);
    items.push({
      id,
      title,
      coverImage: absoluteUrl(cover, base),
      webUrl: absoluteUrl(href, base),
      rating: ContentRating.MATURE,
    });
  });

  return items;
}

export function parseListingEntries(html: string, base: string = BASE_URL): ListingEntry[] {
  return parseListing(html, base).map((item) => ({
    url: item.id,
    title: item.title,
    cover: item.coverImage,
  }));
}

// =============================== Series page ===============================

/** Reads a `post-content_item` block by its heading label. */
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
  const selector = $("div.genres-content a").length > 0 ? "div.genres-content a" : ".genres-content a";
  $(selector).each((_: number, element: any) => {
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

export function parseSeriesMeta(html: string): SeriesPageMeta {
  const $ = load(html);
  const title =
    cleanLabel($("#mdxr-series-title").text()) ||
    cleanLabel($("div.post-title h1").first().text()) ||
    cleanLabel($("div.post-title h3").first().text()) ||
    cleanLabel($("h1.entry-title").first().text()) ||
    cleanLabel($("meta[property='og:title']").attr("content"));

  // The skin's page rail holds the real cover; `og:image` is the site logo, so it
  // is deliberately not a candidate — it is what put a placeholder on every
  // opened title.
  const cover =
    imageFrom($, $(".mdxr-series-cover img, .mdxr-cover-link img, .mdxr-cover").first(), BASE_URL) ??
    imageFrom($, $("div.summary_image img, .summary_image img").first(), BASE_URL) ??
    imageFrom($, $("div.post-content_item img").first(), BASE_URL);

  const postId =
    $("input.rating-post-id").attr("value") ||
    $("input[name='rating-post-id']").attr("value") ||
    $("div[id^='manga-chapters-holder']").attr("data-id") ||
    $("#manga-chapters-holder").attr("data-id");

  return {
    title: title ?? "",
    cover,
    postId: postId ? String(postId).trim() : undefined,
  };
}

function statusFrom(text: string): ContentStatus {
  const value = text.toLowerCase();
  if (/complet|end/.test(value)) return ContentStatus.COMPLETED;
  if (/on hold|hiatus|paused/.test(value)) return ContentStatus.HIATUS;
  if (/cancel|dropped/.test(value)) return ContentStatus.CANCELLED;
  if (/ongoing|on going|releasing|publishing/.test(value)) return ContentStatus.ONGOING;
  return ContentStatus.UNKNOWN;
}

export function parseContent(html: string, id: string): Content {
  const $ = load(html);
  const meta = parseSeriesMeta(html);
  const genres = genreList($);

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

  const rating = $("div.summary-content span[property='ratingValue']").first().text().trim() ||
    $("meta[itemprop='ratingValue']").attr("content") ||
    "";

  // The theme files "manhwa"/"manhua" under its tag list, not its genre list.
  const tags = $("a[href*='/tag/'], .wp-manga-tags-list a")
    .toArray()
    .map((element: any) => $(element).text().replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);

  const contentType = tags.includes("manhwa") || genres.some((g) => /manhwa/i.test(g.title))
    ? ContentType.MANHWA
    : tags.includes("manhua") || genres.some((g) => /manhua/i.test(g.title))
      ? ContentType.MANHUA
      : ContentType.MANGA;

  // `og:image` on this skin is `cropped-logo.png`, which is why every opened
  // title showed a placeholder: the real cover is in the page rail.
  const cover =
    meta.cover ??
    $("div.summary_image img").first().attr("src") ??
    "";

  return {
    title: meta.title || id,
    coverImage: absoluteUrl(cover),
    webUrl: `${BASE_URL}/${id.replace(/^\/+/, "")}/`,
    rating: ContentRating.MATURE,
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
      ...(rating ? { Rating: rating } : {}),
      ...(summaryValue($, "Release") ? { Released: summaryValue($, "Release") } : {}),
      ...(summaryValue($, "Serialization")
        ? { Serialization: summaryValue($, "Serialization") }
        : {}),
    },
  };
}

// ================================ Chapters ================================

export function parseChapters(html: string, id: string): Chapter[] {
  const $ = load(html);
  const chapters: Chapter[] = [];

  $(CHAPTER_SELECTOR).each((index: number, element: any) => {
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
      id: absoluteUrl(href),
      index,
      number: number ?? (chapters.length > 0 ? -1 : -1),
      volume: parseVolume(title),
      title: title || undefined,
      language: "en",
      date: parseDate(dateText),
      webUrl: absoluteUrl(href),
    });
  });

  // The theme lists the newest chapter first; the app wants oldest first.
  chapters.reverse();
  chapters.forEach((chapter, index) => {
    chapter.index = index;
    if (chapter.number < 0 && chapters.length > 1) {
      chapter.number = index + 1;
    }
  });

  return chapters;
}

/** The same chapter list can arrive over admin-ajax for themes that lazy-load it. */
export function parseChapterAjax(payload: string, id: string): Chapter[] {
  return parseChapters(payload, id);
}

// ================================= Pages =================================

export function parsePages(html: string): string[] {
  const $ = load(html);
  const pages: string[] = [];
  const seen = new Set<string>();

  $(PAGE_SELECTOR).each((_: number, element: any) => {
    const url = imageFrom($, $(element), BASE_URL);
    if (!url || seen.has(url)) return;
    if (/logo|avatar|banner|placeholder/i.test(url)) return;
    seen.add(url);
    pages.push(url);
  });

  if (pages.length > 0) return pages;

  // Some chapters keep every page inside a data attribute.
  $("div.page-break, div.reading-content").each((_: number, element: any) => {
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

export function parseGenreTitles(html: string): { id: string; title: string }[] {
  return genreList(load(html));
}

export { titleCase };
