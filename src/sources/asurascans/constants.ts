/**
 * Asura Scans — the site now renders its catalogue from a JSON API
 * (`api.asurascans.com`), so this source talks to that API directly instead of
 * scraping the Astro pages. Endpoints and parameters were cross-checked against
 * Mantton/SuwatteSources' Asura runner (MIT) and the live site's own client.
 */
export const BASE_URL = "https://asurascans.com";
export const API_URL = "https://api.asurascans.com";

/** The API accepts these as `order`; the keys double as sort option ids. */
export const ORDERS: Record<string, string> = {
  rating: "rating",
  update: "update",
  latest: "latest",
  asc: "asc",
  desc: "desc",
};

export const SORT_OPTIONS = [
  { id: "rating", title: "Rating" },
  { id: "update", title: "Latest Updates" },
  { id: "latest", title: "Recently Added" },
  { id: "asc", title: "Title A–Z" },
  { id: "desc", title: "Title Z–A" },
];

export const STATUS_OPTIONS = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "Hiatus" },
  { id: "dropped", title: "Dropped" },
];

export const TYPE_OPTIONS = [
  { id: "manhwa", title: "Manhwa" },
  { id: "manga", title: "Manga" },
  { id: "manhua", title: "Manhua" },
];
