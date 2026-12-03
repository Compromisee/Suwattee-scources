/**
 * MangaThemesia parsers.
 *
 * MangaThemesia is the other big WordPress manga theme: series live under
 * `/manga/<slug>/`, chapters under `/manga/<slug>/chapter-<n>/`, and the reader
 * ships its page list either as `<img>` tags inside `#readerarea` or inside a
 * `ts_reader.run({...})` call.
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

import { pathOf } from "../../support/compat";
import { absoluteUrl, nonEmpty, parseChapterNumber, parseDate, parseVolume, titleCase, toId } from "./utils";

const LISTING_SELECTOR =
  ".listupd .bs, .listupd .bsx, .utao .uta, .listupd .bixbox, .page-item-detail, article.mdxr-card, .mdxr-card, .item-thumb";

const CHAPTER_SELECTOR =
  "#chapterlist li, .eplister li, .cl li, li[data-num], .epsleft li, .bxcl li";

const PAGE_SELECTOR = "#readerarea img, .entry-content img, .reader-area img, .container img[src*='chapter']";

function imageFrom($: any, element: any, base: string): string | undefined {
  const candidates = [
    element.attr("data-src"),
    element.attr("data-lazy-src"),
    element.attr("srcset")?.split(/\s+/)[0],
    element.attr("src"),
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith("data:")) continue;
    const url = absoluteUrl(candidate, base);
    if (url) return url;
  }
  return undefined;
}

// ================================= Items =================================

export function parseListing(html: string, base: string, rating: ContentRating): Item[] {
  const $ = load(html);
  const seen = new Set<string>();
  const items: Item[] = [];

  $(LISTING_SELECTOR).each((_: number, element: any) => {
    const node = $(element);
    const link = node.find("a[href*='/manga/'], a[href*='/series/'], a[href]").first();
    const href = link.attr("href") ?? "";
    const id = toId(href, base);
    if (!id || seen.has(id)) return;
    // "Latest" cards sometimes point at a chapter, not the series.
    if (/\/(chapter|chap|ch)[-_\/]|\/\d+(-|$)/i.test(id)) return;

    const title =
      node.find(".tt, .ttl, h4, h3").first().text().replace(/\s+/g, " ").trim() ||
      node.find("img").attr("alt") ||
      id;
    if (!title) return;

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
const CONTENT_PATH =
  /\/(title|title-detail|manga|manhwa|manhua|series|comic|comics|komik|book|novel|webtoon|catalogue)\//i;
const CHAPTER_PATH = /\/(chapter|chap|ch|episode|ep)[-_\/]|\/\d+(?:-|\/|$)/i;

export function parseListingFallback(
  html: string,
  base: string,
  rating: ContentRating,
  maxDepth = 2,
  requireCover = true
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
    if (id.split("/").length > maxDepth) return;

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
    // Navigation and "read latest" links sit on cards; skip them by requiring a
    // cover, unless the site renders covers as CSS backgrounds (then the card's
    // own `title` attribute is the evidence that it is content).
    if (!cover && (requireCover || !node.attr("title"))) return;

    seen.add(id);
    items.push({
      id,
      title,
      coverImage: cover ? absoluteUrl(cover, base) : undefined,
      webUrl: absoluteUrl(href, base),
      rating,
    });
  });

  return items;
}

// =============================== Series page ==============================

function infoValue($: any, label: string): string {
  let value = "";
  $(".tsinfo .imptdt, .tsinfo .type").each((_: number, element: any) => {
    const node = $(element);
    const text = node.text().replace(/\s+/g, " ").trim();
    if (text.toLowerCase().startsWith(label.toLowerCase())) {
      value = node.find("i").text().replace(/\s+/g, " ").trim() || text.slice(label.length).trim();
    }
  });
  return value;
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

  const title =
    $("h1.entry-title, .entry-title h1, h1").first().text().trim() ||
    $("meta[property='og:title']").attr("content")?.trim() ||
    id;

  const genres: { id: string; title: string }[] = [];
  const seen = new Set<string>();
  $(".seriestugenre a, .mgen a, .genxed a, .seriestucont .seriestugenre a").each(
    (_: number, element: any) => {
      const node = $(element);
      const text = node.text().replace(/\s+/g, " ").trim();
      if (!text) return;
      const genreId = text.toLowerCase().replace(/\s+/g, "-");
      if (seen.has(genreId)) return;
      seen.add(genreId);
      genres.push({ id: genreId, title: text });
    }
  );

  const summary = $("div[itemprop='description'], .entry-content[itemprop='description'], .desc")
    .first()
    .text()
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const typeText = infoValue($, "Type");
  const contentType = /manhwa/i.test(typeText)
    ? ContentType.MANHWA
    : /manhua/i.test(typeText)
      ? ContentType.MANHUA
      : ContentType.MANGA;

  const cover =
    imageFrom($, $(".thumb img, .seriestucontl .thumb img, div[itemprop='image'] img").first(), base) ??
    $("meta[property='og:image']").attr("content") ??
    "";

  const authors = $(".tsinfo .imptdt a, .seriestucontl .seriestucontent a")
    .toArray()
    .map((element: any) => $(element).text().replace(/\s+/g, " ").trim())
    .filter(Boolean);

  return {
    title: title || id,
    coverImage: absoluteUrl(cover, base),
    webUrl: `${base}/${id.replace(/^\/+|\/+$/g, "")}/`,
    rating,
    status: statusFrom(infoValue($, "Status")),
    contentType,
    readingMode:
      contentType === ContentType.MANGA ? ReadingMode.PAGED_MANGA : ReadingMode.PAGED_VERTICAL,
    summary: summary || undefined,
    genres: nonEmpty(genres),
    credits: nonEmpty(authors.slice(0, 3).map((name: string) => ({ name, role: "Author" }))),
  };
}

// ================================ Chapters ================================

export function parseChapters(
  html: string,
  base: string,
  language: string,
  /** The series being read: keeps unrelated titles' chapter links out. */
  seriesId?: string
): Chapter[] {
  const $ = load(html);
  const chapters: Chapter[] = [];

  $(CHAPTER_SELECTOR).each((_: number, element: any) => {
    const node = $(element);
    const link = node.find("a").first();
    const href = link.attr("href") ?? "";
    if (!href) return;

    const title =
      link.find(".chapternum, .chapter-name, .epl-title").first().text().replace(/\s+/g, " ").trim() ||
      link.text().replace(/\s+/g, " ").trim();
    const dateText =
      link.find(".chapterdate, .epl-date").first().text().trim() ||
      node.find(".dt, .chapterdate").first().text().trim();

    chapters.push({
      id: absoluteUrl(href, base),
      index: 0,
      number: parseChapterNumber(title) ?? parseChapterNumber(href) ?? -1,
      volume: parseVolume(title),
      title: title || undefined,
      language,
      date: parseDate(dateText),
      webUrl: absoluteUrl(href, base),
    });
  });

  // Some skins ship the list as loose links with no list container at all.
  if (chapters.length === 0) {
    const seen = new Set<string>();
    // `mangadass` renders chapter links for *other* titles in the same page
    // ("Chapter 325" of a different manga), which is how a 6-chapter series came
    // back with 18 chapters ending at 325. Keep the walk on this series' path.
    const seriesPath = seriesId ? pathOf(seriesId).replace(/\/+$/, "") : "";
    // `/chapter-12`, `-chapter-12`, `/chap-3` and the Turkish `/bolum-4`.
    $("a[href*='-chapter-'], a[href*='/chapter-'], a[href*='/chap-'], a[href*='/bolum-']").each(
      (_: number, element: any) => {
        const node = $(element);
        const href = absoluteUrl(node.attr("href") ?? "", base);
        if (!href || seen.has(href)) return;
        if (seriesPath && !href.includes(seriesPath)) return;
        const text = node.text().replace(/\s+/g, " ").trim();
        const number = parseChapterNumber(text) ?? parseChapterNumber(href) ?? -1;
        seen.add(href);
        chapters.push({
          id: href,
          index: 0,
          number,
          title: text || undefined,
          language,
          webUrl: href,
        });
      }
    );
  }

  // Last resort: scan the page body for any chapter-shaped link. Newer builds of
  // this theme render the list with client-side markup, so the container
  // selectors above can miss while the anchors are still in the document.
  if (chapters.length === 0) {
    const seen = new Set<string>();
    // Sibling links under the series path (`/manhwa/x/chapter-2/`) or a shared
    // `chapter`/`bolum` path segment — any anchor that is not the series itself.
    const slugPath = pathOf(base).replace(/\/+$/, "");
    void slugPath;
    $("a[href]").each((_: number, element: any) => {
      const node = $(element);
      const href = absoluteUrl(node.attr("href") ?? "", base);
      if (!href || seen.has(href)) return;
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

  // Order, not assumption. `li.wp-manga-chapter` lists newest-first on most
  // installs, but the loose-anchor fallback above walks the page's own links,
  // which two installs (elftoon, mangadass) render oldest-first — reversing those
  // produced a chapter list that ran 90 → 1. And those pages also carry "Read
  // First" / "Read Last" buttons ahead of the list, so a first-vs-last comparison
  // is not a direction either: sort when the numbers are real, otherwise fall
  // back to the page order.
  const numbered = chapters.filter((chapter) => chapter.number > 0).length;
  if (chapters.length > 1 && numbered > chapters.length / 2) {
    chapters.sort((a, b) => a.number - b.number);
  } else {
    const valid = chapters.map((chapter) => chapter.number).filter((number) => number >= 0);
    if (valid.length > 1 && valid[0] > valid[valid.length - 1]) chapters.reverse();
  }
  chapters.forEach((chapter, index) => {
    chapter.index = index;
    if (chapter.number < 0 && chapters.length > 1) chapter.number = index + 1;
  });
  return chapters;
}

// ================================= Pages =================================

export function parsePages(html: string, base: string): string[] {
  const $ = load(html);
  const pages: string[] = [];
  const seen = new Set<string>();

  // The reader usually ships `ts_reader.run({ "sources": [{ "images": [...] }] })`.
  // Some builds load that script through a lazy-load replacement (Rocket Loader),
  // so the raw document is scanned as well as the parsed script text.
  const script =
    $("script")
      .toArray()
      .map((element: any) => $(element).text())
      .find((text: string) => text.includes("ts_reader")) ??
    (html.includes("ts_reader") ? html : undefined);
  if (script) {
    const match = script.match(/"images"\s*:\s*\[([\s\S]*?)\]/);
    if (match) {
      for (const raw of match[1].match(/"(https?:[^"]+)"/g) ?? []) {
        const url = raw.slice(1, -1).replace(/\\\//g, "/");
        if (!seen.has(url)) {
          seen.add(url);
          pages.push(url);
        }
      }
    }
  }

  if (pages.length === 0) {
    $(PAGE_SELECTOR).each((_: number, element: any) => {
      const url = imageFrom($, $(element), base);
      if (!url || seen.has(url)) return;
      if (/logo|avatar|banner|placeholder|discord/i.test(url)) return;
      seen.add(url);
      pages.push(url);
    });
  }

  if (pages.length === 0) {
    // Last resort: every lazy-loaded image on the page that looks like a page.
    $("img[data-src], img[data-lazy-src], img[src]").each((_: number, element: any) => {
      const url = imageFrom($, $(element), base);
      if (!url || seen.has(url)) return;
      if (!/\.(jpe?g|png|webp|avif)(\?|$)/i.test(url)) return;
      if (/logo|avatar|banner|placeholder|discord|favicon|thumb|cover/i.test(url)) return;
      seen.add(url);
      pages.push(url);
    });
  }


  return pages;
}

export function hasNextPage(html: string, page: number): boolean {
  const $ = load(html);
  return (
    $(`a[href*="page/${page + 1}"]`).length > 0 ||
    $("a.next.page-numbers, a.r").length > 0 ||
    $("link[rel='next']").length > 0
  );
}

export function parseGenreOptions(
  html: string,
  _base: string
): { id: string; title: string }[] {
  const seen = new Set<string>();
  const out: { id: string; title: string }[] = [];

  const add = (id: string, title: string): void => {
    const key = id.toLowerCase();
    const label = title.replace(/\s+/g, " ").trim();
    if (!label || label.length > 30 || seen.has(key)) return;
    seen.add(key);
    out.push({ id: key, title: label });
  };

  /**
   * These menus print the count inside the link (`Action2443`, or a `2443`
   * element after the label). The slug is the real name, so it wins whenever the
   * link text cannot be trusted to be just the name.
   */
  const cleanCountBadge = (text: string, href: string): string => {
    const slug = (href.match(/(?:genres?|latest)\/([^/?#]+)/)?.[1] ?? "").replace(/[-_]/g, " ");
    const label = text.replace(/\s+/g, " ").replace(/\d[\d.,kKmM\s]*$/, "").trim();
    const fromSlug = titleCase(slug);
    if (!label) return fromSlug;
    // A label with no letters left (or one that is mostly digits) is a badge.
    if (!/[A-Za-z]{2}/.test(label) || label.length < slug.length - 2) return fromSlug;
    return label;
  };

  // 1. The theme's own genre links. This family spells the path four ways:
  //    `/genre/action`, `/manga-genre/action`, `/webtoon-genre/action` and
  //    `/genres/action`, so the match is on `genre/<slug>` anywhere in the href.
  const $ = load(html);
  $("a[href*='genre']").each((_: number, element: any) => {
    const node = $(element);
    const href = node.attr("href") ?? "";
    const match = href.match(/genres?\/([^/?#]+)\/?/);
    if (!match) return;
    add(decodeURIComponent(match[1]), cleanCountBadge(node.text(), href));
  });

  // 2. Next.js installs render no genre menu; they ship the genre objects in the
  //    page payload instead — `{"name":"Action","slug":"action","color":"#…"}`.
  const plain = html.replace(/\\+/g, "");
  for (const match of plain.matchAll(/"name":"([^"]{2,30})","slug":"([a-z0-9-]{2,40})"/g)) {
    add(match[2], match[1]);
  }
  //    …and their catalogue API tags every card with `{"genre":{"slug":"action"}}`.
  for (const match of plain.matchAll(/"genre":\{"slug":"([a-z0-9-]{2,40})"/g)) {
    add(match[1], titleCase(match[1]));
  }

  // 3. One install files its whole tag directory under `/latest/<tag>` — the
  //    links sit in the title cards, not in a menu (`/latest/action`, …).
  $("a[href*='/latest/']").each((_: number, element: any) => {
    const node = $(element);
    const href = node.attr("href") ?? "";
    const match = href.match(/\/latest\/([a-z0-9_-]{2,40})\/?$/);
    if (!match) return;
    add(match[1].replace(/_/g, "-"), cleanCountBadge(node.text(), href));
  });

  const sorted = out.sort((a, b) => a.title.localeCompare(b.title));
  return sorted;
}
