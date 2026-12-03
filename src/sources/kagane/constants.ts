/**
 * Ported from the Kagane extension for Mihon by marbou92 (MHExtensions),
 * `src/en/kagane/Kagane.kt`, Apache-2.0.
 * https://github.com/marbou92/MHExtensions
 *
 * Kagane runs a Komga-style JSON API under /api/v2 and keeps several mirror
 * hosts on one shared backend and id space, so switching mirrors never
 * invalidates a saved title.
 */

/**
 * Mirror order matters: the first host that answers wins. `kagane.si` no longer
 * resolves (as of this build), `.cx` and `.net` 301 to `.moe`, and `.moe` is the
 * canonical host named by the site's own Organization JSON-LD — it answers with a
 * Cloudflare challenge, which the app resolves in-app (`cloudflareResolutionURL`).
 */
export const MIRRORS = [
  "https://kagane.cx",
  "https://kagane.net",
  "https://kagane.moe",
  "https://kagane.si",
];

/** The site's own mirror-status page, linked from every mirror. */
export const MIRROR_STATUS_URL = "https://kagane.org/";
export const WEB_URL = "https://kagane.si";

export const API_PREFIX = "/api/v2";

export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export const PAGE_SIZE = 35;

/** Store keys, mirroring the upstream preference keys. */
export const STORE_MIRROR = "kagane_mirror";
export const STORE_INTEGRITY = "kagane_integrity";
export const STORE_ACCESS = "kagane_access_tokens";

/** Sort values the API accepts, from upstream `getSortFilter()`. */
export const SORTS: { id: string; title: string; value: string }[] = [
  { id: "relevance", title: "Relevance", value: "" },
  { id: "total_views", title: "Popular (Total Views)", value: "total_views" },
  { id: "avg_views", title: "Popular (Average Views)", value: "avg_views" },
  { id: "avg_views_today", title: "Popular (Today)", value: "avg_views_today" },
  { id: "avg_views_week", title: "Popular (Week)", value: "avg_views_week" },
  { id: "avg_views_month", title: "Popular (Month)", value: "avg_views_month" },
  { id: "updated_at", title: "Latest", value: "updated_at" },
  { id: "series_name", title: "By Name", value: "series_name" },
  { id: "books_count", title: "Books Count", value: "books_count" },
  { id: "created_at", title: "Created At", value: "created_at" },
];

export const CONTENT_RATINGS = ["safe", "suggestive", "erotica", "pornographic"];

export const FORMAT_OPTIONS = ["Manga", "Manhwa", "Manhua", "Comic", "Other"];

export const STATUS_OPTIONS: { id: string; title: string }[] = [
  { id: "Ongoing", title: "Ongoing" },
  { id: "Completed", title: "Completed" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Abandoned", title: "Cancelled" },
];

/** Source types the search endpoint accepts. */
export const SOURCE_TYPES = ["Official", "Unofficial", "Mixed"];
