/**
 * DTO → Suwatte mapping for Kagane.
 *
 * Ported from the Kagane extension for Mihon by marbou92 (MHExtensions),
 * `src/en/kagane/KaganeDto.kt`, Apache-2.0 — https://github.com/marbou92/MHExtensions
 * The chapter-title modes, the status names and the columnar books index
 * mapping are the same rules that implementation uses.
 */
import {
  Chapter,
  ChapterPage,
  Content,
  ContentRating,
  ContentStatus,
  ContentType,
  Item,
  ReadingMode,
} from "@suwatte/toolchain";

import {
  BooksIndexResponse,
  ChallengeResponse,
  DetailBook,
  DetailsResponse,
  SearchBook,
} from "./types";

/** `content_rating` the API returns, mapped to the app's scale. */
export function ratingFor(value?: string | null): ContentRating {
  switch ((value ?? "").toLowerCase()) {
    case "safe":
      return ContentRating.EVERYONE;
    case "suggestive":
      return ContentRating.SUGGESTIVE;
    case "erotica":
    case "pornographic":
      return ContentRating.MATURE;
    default:
      return ContentRating.UNKNOWN;
  }
}

export function statusFor(value?: string | null): ContentStatus {
  switch ((value ?? "").toUpperCase()) {
    case "ONGOING":
      return ContentStatus.ONGOING;
    case "COMPLETED":
      return ContentStatus.COMPLETED;
    case "HIATUS":
      return ContentStatus.HIATUS;
    case "ABANDONED":
      return ContentStatus.CANCELLED;
    default:
      return ContentStatus.UNKNOWN;
  }
}

export function contentTypeFor(format?: string | null): ContentType {
  switch ((format ?? "").toLowerCase()) {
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

/** Covers live at `{api}/image/{image_id}`. */
export function coverUrl(apiBase: string, imageId?: string | null): string | undefined {
  if (!imageId) return undefined;
  return `${apiBase}/image/${encodeURIComponent(imageId)}`;
}

export function toItem(apiBase: string, book: SearchBook): Item {
  return {
    id: book.series_id,
    title: book.title.trim(),
    coverImage: coverUrl(apiBase, book.cover_image_id),
    subtitle: book.current_books ? `${book.current_books} books` : undefined,
    webUrl: `${apiBase.replace(/\/api\/v2$/, "")}/series/${book.series_id}`,
    rating: ContentRating.UNKNOWN,
  };
}

export function toContent(
  apiBase: string,
  seriesId: string,
  details: DetailsResponse
): Content {
  const authors = (details.series_staff ?? [])
    .filter((staff) => /author|story/i.test(staff.role))
    .map((staff) => ({ name: staff.name, role: "Author" }));
  const artists = (details.series_staff ?? [])
    .filter((staff) => /artist|art/i.test(staff.role))
    .map((staff) => ({ name: staff.name, role: "Artist" }));

  const genres = (details.genres ?? []).map((genre) => ({
    id: genre.genre_id ?? genre.genre_name,
    title: genre.genre_name,
  }));

  // The API's rating is a 0–100 percentile unless it plausibly is 0–5.
  const rawRating = details.rating ?? details.average_rating ?? undefined;
  const rating =
    rawRating && rawRating > 0 ? (rawRating <= 5 ? rawRating : rawRating / 20) : undefined;

  const contentType = contentTypeFor(details.format);
  const genreIds = (details.genres ?? [])
    .map((genre) => genre.genre_id)
    .filter((id): id is string => typeof id === "string");
  const tagIds = (details.tags ?? [])
    .map((tag) => tag.tag_id)
    .filter((id): id is string => typeof id === "string");

  return {
    title: details.title.trim(),
    coverImage: coverUrl(apiBase, details.series_covers?.[0]?.image_id) ?? "",
    webUrl: `${apiBase.replace(/\/api\/v2$/, "")}/series/${seriesId}`,
    rating: ratingFor(details.content_rating),
    status: statusFor(details.upload_status),
    contentType,
    readingMode:
      contentType === ContentType.MANGA ? ReadingMode.PAGED_MANGA : ReadingMode.PAGED_VERTICAL,
    summary: stripHtml(details.description),
    additionalTitles: (details.series_alternate_titles ?? []).map((title) => title.title),
    genres,
    credits: [...authors, ...artists],
    statistics: rating ? { rating } : undefined,
    additionalDetails: {
      ...(details.format ? { Format: details.format } : {}),
      ...(details.upload_status ? { Status: capitalise(details.upload_status) } : {}),
      ...(details.edition_info ? { Edition: details.edition_info } : {}),
      ...(details.tags?.length
        ? { Tags: details.tags.map((tag) => tag.tag_name).join(", ") }
        : {}),
    },
    // The app links titles across sources with these; genre/tag ids make that
    // work for Kagane without any extra request.
    endpoints: {
      ...(details.tracker_id ? { tracker: details.tracker_id } : {}),
      ...(genreIds.length ? { genres: genreIds.join(",") } : {}),
      ...(tagIds.length ? { tags: tagIds.join(",") } : {}),
    },
  };
}

type TitleMode = "title" | "always" | "vol" | "vol_title";

/**
 * Reads the columnar books index: `fields` names the columns, each `books`
 * row is positional, and `groups` resolves the `group_ix` scanlator indices.
 */
export function toChapters(
  seriesId: string,
  index: BooksIndexResponse,
  mode: TitleMode = "title"
): Chapter[] {
  const fields = index.fields ?? [];
  const groups = (index.groups ?? []).map((group) => group.title);
  const column = (name: string) => fields.indexOf(name);

  const cell = (row: unknown[], name: string): unknown => {
    const at = column(name);
    return at === -1 ? undefined : row[at];
  };
  const text = (value: unknown): string | undefined => {
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
    return undefined;
  };
  const numeric = (value: unknown): number | undefined => {
    const parsed = typeof value === "number" ? value : parseFloat(String(value ?? ""));
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const chapters: Chapter[] = [];

  for (const row of index.books ?? []) {
    const bookId = text(cell(row, "book_id"));
    if (!bookId) continue;

    const chapterNo = text(cell(row, "chapter_no"));
    const volumeNo = text(cell(row, "volume_no"));
    const title = text(cell(row, "title")) ?? "";
    const sortNo = numeric(cell(row, "sort_no")) ?? 0;
    const releasedAt = numeric(cell(row, "released_at"));

    const groupIx = cell(row, "group_ix");
    const scanlators = Array.isArray(groupIx)
      ? groupIx
          .map((entry) => numeric(entry))
          .filter((entry): entry is number => entry !== undefined)
          .map((entry) => groups[entry])
          .filter((entry): entry is string => Boolean(entry))
      : [];

    chapters.push({
      id: bookId,
      index: 0,
      number: sortNo,
      volume: numeric(volumeNo),
      title: chapterTitle(title, chapterNo, volumeNo, mode),
      language: "en",
      date: releasedAt ? new Date(releasedAt * 1000) : undefined,
      webUrl: `${seriesId}/reader/${bookId}`,
      data: scanlators.length ? { scanlators: scanlators.join(", ") } : undefined,
    });
  }

  // The index lists newest first; the app wants oldest first.
  chapters.reverse();
  chapters.forEach((chapter, position) => {
    chapter.index = position;
  });
  return chapters;
}

function chapterTitle(
  title: string,
  chapterNo: string | undefined,
  volumeNo: string | undefined,
  mode: TitleMode
): string | undefined {
  const trimmed = title.trim();
  const volume = volumeNo && volumeNo.trim() ? `Vol.${volumeNo.trim()}` : "";
  const chapter = chapterNo && chapterNo.trim() ? `Ch.${chapterNo.trim()}` : "";
  const numbered = [volume, chapter].filter(Boolean).join(" ");

  if (mode === "title") {
    if (!trimmed && !chapter && volume) return volume;
    if (!trimmed && chapter) return chapter;
    return trimmed || undefined;
  }
  if (mode === "always") {
    if (trimmed) return chapter ? `${chapter} ${trimmed}` : trimmed;
    return numbered || undefined;
  }
  if (mode === "vol") return numbered || trimmed || undefined;
  return [numbered, trimmed].filter(Boolean).join(" ") || undefined;
}

/** Builds the signed page URLs from a chapter manifest. */
export function toPages(payload: ChallengeResponse, chapterId: string): ChapterPage[] {
  const pages = payload.manifest?.pages ?? [];
  const cacheUrl = payload.cache_url.replace(/\/+$/, "");

  return pages
    .slice()
    .sort((a, b) => a.page_no - b.page_no)
    .map((page) => ({
      url: `${cacheUrl}/api/v2/books/page/${encodeURIComponent(chapterId)}/${encodeURIComponent(
        page.page_id
      )}.${page.ext ?? "jxl"}?token=${encodeURIComponent(payload.access_token)}`,
    }));
}

export function stripHtml(value?: string | null): string | undefined {
  if (!value) return undefined;
  const text = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
  return text || undefined;
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}
