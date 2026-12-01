/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */

import { LabeledOption } from "@suwatte/toolchain";

export const BASE_URL = "https://madaradex.org";
export const AJAX_URL = `${BASE_URL}/wp-admin/admin-ajax.php`;

export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export const PAGE_SIZE = 22;

/** Cookies the theme's bot filter expects. */
export const FINGERPRINT_COOKIE = "mdx_fp";
export const AUTH_COOKIE = "mdx_auth";
export const FINGERPRINT_TTL_SECONDS = 60 * 60 * 24 * 30;

export type OrderKey = "views" | "latest" | "rating" | "alphabet";

export const ORDERS: Record<string, OrderKey> = {
  popular: "views",
  latest: "latest",
  rating: "rating",
  alphabet: "alphabet",
};

export const SORT_OPTIONS: LabeledOption[] = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest" },
  { id: "rating", title: "Rating" },
  { id: "alphabet", title: "Title" },
];

/** Genres the site publishes, taken from its own genre directory. */
export const GENRE_OPTIONS: LabeledOption[] = [
  "action", "adult", "adventure", "comedy", "drama", "ecchi", "fantasy", "harem",
  "historical", "horror", "isekai", "josei", "martial-arts", "mature", "mecha",
  "military", "mystery", "office", "psychological", "romance", "school-life",
  "sci-fi", "seinen", "shoujo", "shounen", "slice-of-life", "sports",
  "supernatural", "thriller", "tragedy", "yuri",
].map((id) => ({ id, title: id.replace(/-/g, " ").replace(/\b\p{L}/gu, (c) => c.toUpperCase()) }));

export const TYPE_OPTIONS: LabeledOption[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
];

export const STATUS_OPTIONS: LabeledOption[] = [
  { id: "on-going", title: "Ongoing" },
  { id: "end", title: "Completed" },
  { id: "on-hold", title: "On Hold" },
  { id: "canceled", title: "Cancelled" },
];

export const MATURE_GENRES = ["adult", "mature", "smut", "hentai"];
export const SUGGESTIVE_GENRES = ["ecchi", "romance"];
