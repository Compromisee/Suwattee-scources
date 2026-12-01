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

import { LabeledOption } from "@suwatte/toolchain";

export const BASE_URL = "https://comix.to";

export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** Feeds the home page server-renders into its hydration payload. */
export type FeedKey = "trending" | "follows" | "latest";

export const FEEDS: { id: FeedKey; title: string }[] = [
  { id: "trending", title: "Trending Today" },
  { id: "follows", title: "Most Followed" },
  { id: "latest", title: "Latest Updates" },
];

export const SORT_OPTIONS: LabeledOption[] = [
  { id: "trending", title: "Trending" },
  { id: "follows", title: "Follows" },
  { id: "latest", title: "Latest Updates" },
];

export const TYPE_OPTIONS: LabeledOption[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "comic", title: "Comic" },
];

export const STATUS_OPTIONS: LabeledOption[] = [
  { id: "releasing", title: "Releasing" },
  { id: "finished", title: "Finished" },
  { id: "on_hiatus", title: "On Hiatus" },
  { id: "cancelled", title: "Cancelled" },
];

export const CONTENT_OPTIONS: LabeledOption[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "erotica", title: "Erotica" },
];

/** Genres the detail payload exposes; used when the site's own list is absent. */
export const GENRE_OPTIONS: LabeledOption[] = [
  "action", "adventure", "comedy", "drama", "fantasy", "horror", "isekai",
  "josei", "martial-arts", "mystery", "psychological", "romance", "school-life",
  "sci-fi", "seinen", "shoujo", "shounen", "slice-of-life", "sports",
  "supernatural", "thriller", "tragedy",
].map((id) => ({ id, title: id.replace(/-/g, " ").replace(/\b\p{L}/gu, (c) => c.toUpperCase()) }));
