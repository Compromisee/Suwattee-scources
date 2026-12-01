export const BASE_URL = "https://flamecomics.xyz";
export const CDN_URL = "https://cdn.flamecomics.xyz";

export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** `/browse` embeds the whole catalogue, so pages are sliced locally. */
export const PAGE_SIZE = 24;

export const SORT_OPTIONS = [
  { id: "popular", title: "Popular" },
  { id: "latest", title: "Latest Updates" },
  { id: "title", title: "Title A–Z" },
];

export const STATUS_OPTIONS = [
  { id: "Ongoing", title: "Ongoing" },
  { id: "Completed", title: "Completed" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Dropped", title: "Dropped" },
];

/** Tag vocabulary as used by the catalogue payload. */
export const GENRES = [
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Fantasy",
  "Harem",
  "Historical",
  "Horror",
  "Isekai",
  "Josei",
  "Martial Arts",
  "Mature",
  "Mecha",
  "Mystery",
  "Psychological",
  "Regression",
  "Reincarnation",
  "Revenge",
  "Romance",
  "School Life",
  "Sci-Fi",
  "Seinen",
  "Shoujo",
  "Shounen",
  "Slice of Life",
  "Sports",
  "Supernatural",
  "Thriller",
  "Tragedy",
];
