export const BASE_URL = "https://weebcentral.com";

export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** `/search/data?sort=…` accepts these. */
export const SORT_OPTIONS = [
  { id: "Popularity", title: "Popularity" },
  { id: "Latest Updates", title: "Latest Updates" },
  { id: "Recently Added", title: "Recently Added" },
  { id: "Alphabet", title: "Title A–Z" },
  { id: "Subscribers", title: "Subscribers" },
];

export const STATUS_OPTIONS = [
  { id: "Ongoing", title: "Ongoing" },
  { id: "Complete", title: "Complete" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Cancelled", title: "Cancelled" },
];
