/**
 * ManhwaRead for Suwatte.
 *
 * Page parsing. The site is a themed WordPress install: listings are
 * `.manga-item` cards, titles are `#mangaSummary` blocks with an
 * `#chaptersList`, and the reader ships its page list as a `chapterData`
 * object (base64 JSON) inside the chapter document.
 *
 * Markup cross-checked against keiyoushi/extensions-source `en/manhwaread`
 * (Apache-2.0) and the live pages; no code copied.
 */
import {
  Chapter,
  ContentRating,
  ContentStatus,
  ContentType,
  ReadingMode,
  Tag,
} from "@suwatte/toolchain";
import { load } from "cheerio";

import {
  absoluteUrl,
  cleanText,
  decodeBase64,
  parseChapterNumber,
  parseDate,
  stripHtml,
} from "./utils";

type Cheerio = ReturnType<typeof load>;

export type ChapterSeed = {
  id: string;
  number: number;
  title: string;
  date?: Date;
};

/** Listings: `.main-container .manga-item`, one card per title. */
export function parseListing(html: string, baseUrl: string) {
  const $ = load(html);
  const items: { id: string; title: string; coverImage: string; webUrl: string; rating: ContentRating }[] = [];
  const seen = new Set<string>();

  $(".main-container .manga-item, .manga-item").each((_, element) => {
    const card = $(element);
    const link = card.find("a.manga-item__link, a[href*='/manhwa/']").first();
    const href = link.attr("href") ?? "";
    const slug = href.match(/\/manhwa\/([^/?#]+)/)?.[1] ?? "";
    if (!slug || seen.has(slug)) return;
    seen.add(slug);

    const title = cleanText(link.attr("title") ?? link.text()) || slug;
    const cover = card.find(".manga-item__img img, img").first();
    const coverImage = absoluteUrl(
      baseUrl,
      cover.attr("data-src") ?? cover.attr("src") ?? ""
    );

    items.push({
      id: slug,
      title,
      coverImage,
      webUrl: absoluteUrl(baseUrl, href),
      rating: ContentRating.MATURE,
    });
  });

  return items;
}

/** True while the pager still has a later page than the one fetched. */
export function hasNextPage(html: string, page: number): boolean {
  const $ = load(html);
  const last = $(".wp-pagenavi a.last, .pagination a.last").first();
  if (last.length > 0) {
    const target = Number((last.text() ?? "").replace(/\D/g, ""));
    if (Number.isFinite(target) && target > 0) return page < target;
    return true;
  }
  const numbers = $(".wp-pagenavi .current, .wp-pagenavi a.page-numbers")
    .toArray()
    .map((element) => Number(cleanText($(element).text())))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (numbers.length === 0) return false;
  return page < Math.max(...numbers) || $(".wp-pagenavi a.next, .nextpostslink").length > 0;
}

/** Title details from `/manhwa/{slug}/`. */
export function parseContent(html: string, slug: string, baseUrl: string) {
  const $ = load(html);
  const summary = $("#mangaSummary");

  const title =
    cleanText(summary.find(".manga-titles h1").first().text()) ||
    cleanText($("h1").first().text()) ||
    slug;

  const altTitles = summary
    .find(".manga-titles h2")
    .first()
    .text()
    .split("|")
    .map((value) => cleanText(value))
    .filter((value) => value.length > 0 && value !== title);

  const metaLink = (label: string) => {
    const names = summary
      .find(`.text-primary:contains("${label}")`)
      .first()
      .next(".flex")
      .find("a")
      .toArray()
      // The site nests the label in `<a><span>Name</span></a>`.
      .map((element) => cleanText($(element).find("span").first().text() || $(element).text()))
      .filter((value) => value.length > 0);
    return names.filter((value, index) => names.indexOf(value) === index);
  };

  const authors = metaLink("Author:");
  const artists = metaLink("Artist:");
  const publishers = metaLink("Publisher:");
  const tagNames = metaLink("Tags:");

  const genres: Tag[] = summary
    .find(".manga-genres a")
    .toArray()
    .map((element) => cleanText($(element).text()))
    .filter(Boolean)
    .map((genre) => ({ id: genre, title: genre }));

  const extraTags: Tag[] = tagNames
    .filter((tag) => !genres.some((genre) => genre.title.toLowerCase() === tag.toLowerCase()))
    .map((tag) => ({ id: tag, title: tag }));

  const rating = Number(cleanText(summary.find("#mangaRating .rating__current").first().text())) || undefined;
  const ratingCount = Number(
    cleanText(summary.find("#mangaRating .rating__count").first().text()).replace(/\D/g, "")
  );

  const metrics: Record<string, string> = {};
  const views = cleanText($(".fa-eye").first().next("span").text());
  if (views) metrics["Views"] = views;
  const comments = cleanText($(".fa-comments").first().next("span").text());
  if (comments) metrics["Comments"] = comments;

  const summaryText = stripHtml($("#mangaDesc > .manga-desc__content").first().html() ?? "");

  const descriptionParts: string[] = [];
  if (rating) {
    descriptionParts.push(`Rating: ${rating.toFixed(1)}/5${ratingCount ? ` (${ratingCount})` : ""}`);
  }
  if (metrics["Views"]) descriptionParts.push(`Views: ${metrics["Views"]}`);
  if (metrics["Comments"]) descriptionParts.push(`Comments: ${metrics["Comments"]}`);
  if (publishers.length > 0) descriptionParts.push(`Publisher${publishers.length > 1 ? "s" : ""}: ${publishers.join(", ")}`);

  const coverImage = absoluteUrl(
    baseUrl,
    $('head meta[property="og:image"]').attr("content") ?? summary.find("img").first().attr("src") ?? ""
  );

  return {
    title,
    coverImage,
    webUrl: `${baseUrl}/manhwa/${slug}/`,
    rating: ContentRating.MATURE,
    status: toStatus(summary.find(".manga-status").first().attr("data-status") ?? ""),
    contentType: ContentType.MANGA,
    readingMode: ReadingMode.VERTICAL,
    summary: [descriptionParts.join("\n"), summaryText].filter(Boolean).join("\n\n"),
    additionalTitles: altTitles,
    genres: [...genres, ...extraTags],
    credits: [
      ...authors.map((name) => ({ name, role: "Story" })),
      ...artists.map((name) => ({ name, role: "Art" })),
    ],
    statistics: {
      ...(rating ? { rating } : {}),
      ...(comments ? { comments: undefined } : {}),
    } as { rating?: number },
  };
}

/** `#chaptersList > a.chapter-item`, newest first on the page. */
export function parseChapters(html: string, slug: string, baseUrl: string): ChapterSeed[] {
  const $ = load(html);
  const seeds: ChapterSeed[] = [];

  $("#chaptersList > a.chapter-item, #chaptersList a.chapter-item").each((_, element) => {
    const anchor = $(element);
    const href = anchor.attr("href") ?? "";
    if (href.length === 0) return;
    const title = cleanText(anchor.find("span.chapter-item__name").first().text()) || cleanText(anchor.text());
    seeds.push({
      id: absoluteUrl(baseUrl, href),
      number: parseChapterNumber(title),
      title: title || `Chapter ${parseChapterNumber(title)}`,
      date: parseDate(cleanText(anchor.find("span.chapter-item__date").first().text())),
    });
  });

  if (seeds.length > 0) return seeds;

  // Fallback for a theme change: any chapter link inside the summary block.
  $("#mangaSummary a[href*='/chapter'], .chapters a[href*='/chapter']").each((_, element) => {
    const anchor = $(element);
    const href = anchor.attr("href") ?? "";
    if (!href) return;
    const title = cleanText(anchor.text());
    seeds.push({
      id: absoluteUrl(baseUrl, href),
      number: parseChapterNumber(title),
      title: title || "Chapter",
    });
  });

  return seeds;
}

export function toChapters(seeds: ChapterSeed[]): Chapter[] {
  return seeds
    .slice()
    .reverse()
    .map((seed, index) => ({
      id: seed.id,
      index,
      number: seed.number,
      title: seed.title,
      date: seed.date,
      webUrl: seed.id,
    }));
}

/**
 * The reader page ships `var chapterData = {"data": "<base64>", "base": "…"}`;
 * the payload decodes to `[{ src: "…" }]`. The object is located by scanning
 * braces rather than with a regex, so braces inside the payload cannot cut the
 * match short.
 */
export function parseChapterPages(html: string): string[] {
  const raw = extractChapterData(html);
  if (!raw) return [];

  let payload: { data?: string; base?: string };
  try {
    payload = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!payload?.data) return [];

  let entries: unknown;
  try {
    entries = JSON.parse(decodeBase64(payload.data));
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];

  const base = (payload.base ?? "").replace(/\/+$/, "");
  const pages: string[] = [];
  for (const entry of entries as { src?: unknown }[]) {
    const src = typeof entry?.src === "string" ? entry.src : "";
    if (src.length === 0) continue;
    pages.push(src.startsWith("http") ? src : `${base}/${src.replace(/^\/+/, "")}`);
  }
  return pages;
}

/** Returns the JSON text assigned to `chapterData`, balanced to its closing brace. */
function extractChapterData(html: string): string | null {
  const source = html ?? "";
  const marker = source.search(/var\s+chapterData\s*=\s*\{/);
  if (marker < 0) return null;

  const start = source.indexOf("{", marker);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }

  return null;
}


function toStatus(value: string): ContentStatus | undefined {
  switch ((value ?? "").toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "completed":
      return ContentStatus.COMPLETED;
    case "canceled":
    case "cancelled":
      return ContentStatus.CANCELLED;
    case "on-hold":
    case "hiatus":
      return ContentStatus.HIATUS;
    default:
      return undefined;
  }
}

export type { Cheerio };
