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
  ChapterUnavailableError,
  Content,
  ContentRating,
  ContentStatus,
  ContentType,
  Item,
  ReadingMode,
} from "@suwatte/toolchain";
import { load } from "cheerio";

import { BASE_URL } from "./constants";
import { ComixListPayload, ComixManga, InitialData } from "./types";

/**
 * ComiX is a client-rendered app that still serialises its first render into a
 * `<script id="initial-data">` block: `{ page, queries, routes }`, where each
 * query key is the stringified TanStack Query key. Reading that block gives the
 * source the same catalogue the browser shows, with no API token involved.
 */
export function readInitialData(html: string): InitialData | null {
  const $ = load(html);
  const raw = $("script#initial-data").text().trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as InitialData;
  } catch {
    return null;
  }
}

function queryEntries(data: InitialData): [string, unknown][] {
  return Object.entries(data.queries ?? {});
}

/** Finds a query whose key starts with the given JSON fragments. */
export function findQuery(data: InitialData, fragments: string[]): unknown {
  for (const [key, value] of queryEntries(data)) {
    if (fragments.every((fragment) => key.includes(fragment))) return value;
  }
  return null;
}

function asList(value: unknown): ComixManga[] {
  if (Array.isArray(value)) return value as ComixManga[];
  const payload = value as ComixListPayload | null;
  if (payload && Array.isArray(payload.items)) return payload.items;
  return [];
}

/** Every manga card in the payload, for lists and for local search. */
export function allManga(data: InitialData): ComixManga[] {
  const seen = new Set<string>();
  const out: ComixManga[] = [];
  for (const [, value] of queryEntries(data)) {
    for (const manga of asList(value)) {
      if (!manga?.hid || seen.has(manga.hid)) continue;
      seen.add(manga.hid);
      out.push(manga);
    }
  }
  return out;
}

/** Pulls a feed by the type flag ComiX uses in its query key. */
export function feedFromHome(data: InitialData, type: "trending" | "follows"): ComixManga[] {
  return asList(findQuery(data, ['"manga","top"', `"type":"${type}"`]));
}

/** The home page's "hot" list is ordered by the last chapter upload. */
export function latestFromHome(data: InitialData): ComixManga[] {
  const hot = asList(findQuery(data, ['"manga","list"', '"scope":"hot"']));
  if (hot.length > 0) {
    return hot.sort(
      (a, b) => (b.latestChapter ?? 0) - (a.latestChapter ?? 0)
    );
  }
  return allManga(data).sort((a, b) => (b.latestChapter ?? 0) - (a.latestChapter ?? 0));
}

export function detailFromPage(data: InitialData, hid: string): ComixManga | null {
  const direct = findQuery(data, ['"manga","detail"', `"${hid}"`]);
  if (direct && typeof direct === "object" && "hid" in (direct as object)) {
    return direct as ComixManga;
  }
  return allManga(data).find((manga) => manga.hid === hid) ?? null;
}

// ================================= Mapping ================================

export function coverUrl(manga: ComixManga): string | undefined {
  const path = manga.poster?.large ?? manga.poster?.medium;
  if (!path) return undefined;
  return path.startsWith("http") ? path : `${BASE_URL}${path}`;
}

function ratingFor(manga: ComixManga): ContentRating {
  switch ((manga.contentRating ?? "").toLowerCase()) {
    case "safe":
      return ContentRating.EVERYONE;
    case "suggestive":
      return ContentRating.SUGGESTIVE;
    case "erotica":
    case "pornographic":
    case "mature":
      return ContentRating.MATURE;
    default:
      return ContentRating.UNKNOWN;
  }
}

function statusFor(manga: ComixManga): ContentStatus {
  switch ((manga.status ?? "").toLowerCase()) {
    case "releasing":
    case "ongoing":
      return ContentStatus.ONGOING;
    case "finished":
    case "completed":
      return ContentStatus.COMPLETED;
    case "on_hiatus":
    case "hiatus":
      return ContentStatus.HIATUS;
    case "cancelled":
      return ContentStatus.CANCELLED;
    default:
      return ContentStatus.UNKNOWN;
  }
}

function contentTypeFor(manga: ComixManga): ContentType {
  switch ((manga.type ?? "").toLowerCase()) {
    case "manhwa":
      return ContentType.MANHWA;
    case "manhua":
      return ContentType.MANHUA;
    case "comic":
      return ContentType.COMIC;
    case "novel":
      return ContentType.NOVEL;
    default:
      return ContentType.MANGA;
  }
}

export function toItem(manga: ComixManga): Item {
  return {
    id: manga.hid,
    title: manga.title,
    subtitle: manga.latestChapter ? `Ch. ${manga.latestChapter}` : undefined,
    coverImage: coverUrl(manga),
    webUrl: `${BASE_URL}${manga.url ?? `/title/${manga.hid}`}`,
    rating: ratingFor(manga),
    statistics: {
      rating: manga.ratedAvg,
      bookmarks: manga.followsTotal,
    },
  };
}

export function toContent(manga: ComixManga): Content {
  const genreTags = [...(manga.genres ?? []), ...(manga.demographics ?? [])];
  const contentType = contentTypeFor(manga);

  return {
    title: manga.title,
    coverImage: coverUrl(manga) ?? "",
    webUrl: `${BASE_URL}${manga.url ?? `/title/${manga.hid}`}`,
    rating: ratingFor(manga),
    status: statusFor(manga),
    contentType,
    readingMode:
      contentType === ContentType.COMIC ? ReadingMode.PAGED_COMIC : ReadingMode.PAGED_VERTICAL,
    summary: manga.synopsis?.trim() || undefined,
    additionalTitles: manga.altTitles?.length ? manga.altTitles : undefined,
    genres: genreTags.map((genre) => ({ id: genre.slug ?? String(genre.id), title: genre.title })),
    credits: [
      ...(manga.authors ?? []).map((author) => ({ name: author.title, role: "Author" })),
      ...(manga.artists ?? []).map((artist) => ({ name: artist.title, role: "Artist" })),
    ],
    statistics: {
      rating: manga.ratedAvg,
      bookmarks: manga.followsTotal,
    },
    additionalDetails: {
      ...(manga.year ? { Year: String(manga.year) } : {}),
      ...(manga.publishers?.length
        ? { Publisher: manga.publishers.map((publisher) => publisher.title).join(", ") }
        : {}),
      ...(manga.tags?.length
        ? { Tags: manga.tags.map((tag) => tag.title).join(", ") }
        : {}),
      ...(manga.formats?.length
        ? { Format: manga.formats.map((format) => format.title).join(", ") }
        : {}),
    },
  };
}

/**
 * ComiX builds its chapter pages inside the reader, behind a per-request token
 * minted by its own obfuscated client script, so neither the list nor the pages
 * are reachable from a source.
 */
export function chaptersUnavailable(): never {
  throw new ChapterUnavailableError(
    "ComiX serves chapter lists and pages only inside its own reader session. Open the title on comix.to with the app's WebView to read it there."
  );
}

/**
 * The detail payload names the latest chapter even when the rows themselves are
 * gated. One honest entry — "Latest: Chapter N" — is better than an empty tab:
 * it tracks the site, and tapping it explains where the chapters live.
 */
export function latestChapterOnly(manga: ComixManga): Chapter[] | null {
  const latest = Number(manga.latestChapter ?? 0);
  if (!manga.hasChapters || !Number.isFinite(latest) || latest <= 0) return null;

  return [
    {
      id: `latest-${latest}`,
      index: 0,
      number: latest,
      title: `Latest: Chapter ${latest}`,
      language: "en",
      webUrl: `${BASE_URL}${manga.url ?? `/title/${manga.hid}`}`,
    },
  ];
}
