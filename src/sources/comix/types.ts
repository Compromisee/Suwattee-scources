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

export interface ComixRef {
  id: number;
  title: string;
  slug?: string;
}

export interface ComixPoster {
  medium?: string;
  large?: string;
}

/** A card from any ComiX list query. */
export interface ComixManga {
  id: number;
  hid: string;
  title: string;
  altTitles?: string[];
  type?: string;
  status?: string;
  originalLanguage?: string;
  poster?: ComixPoster;
  latestChapter?: number;
  finalChapter?: number;
  /** Whether the title has any chapters at all (from the detail payload). */
  hasChapters?: boolean;
  chapterUpdatedAtFormatted?: string;
  createdAtFormatted?: string;
  updatedAtFormatted?: string;
  year?: number;
  rank?: number;
  synopsis?: string;
  synopsisHtml?: string;
  followsTotal?: number;
  ratedAvg?: number;
  ratedCount?: number;
  contentRating?: string;
  url?: string;
  genres?: ComixRef[];
  demographics?: ComixRef[];
  formats?: ComixRef[];
  tags?: ComixRef[];
  authors?: ComixRef[];
  artists?: ComixRef[];
  publishers?: ComixRef[];
  firstChapterUrl?: string;
  latestChapterUrl?: string;
}

/** The server-rendered TanStack Query cache ComiX writes into every page. */
export interface InitialData {
  page?: string;
  queries?: Record<string, unknown>;
  routes?: Record<string, string>;
}

export interface ComixListPayload {
  items?: ComixManga[];
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    lastPage?: number;
  };
}
