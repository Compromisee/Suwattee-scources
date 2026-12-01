/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */

/** One row of a Madara listing (`div.page-item-detail` / `div.c-tabs-item__content`). */
export interface ListingEntry {
  url: string;
  title: string;
  cover?: string;
}

/** The `mdx_auth` cookie pair the theme issues over admin-ajax.php. */
export interface AuthCookies {
  fingerprint?: string;
  auth?: string;
  refreshedAt?: number;
}

export interface ChapterAjaxResponse {
  success?: boolean;
  data?: string;
}

export interface SeriesPageMeta {
  postId?: string;
  title: string;
  cover?: string;
}
