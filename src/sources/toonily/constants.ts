export const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export const BASE_URL = "https://toonily.com";

/** Madara listings accept only these `m_orderby` values. */
export const ORDER_OPTIONS = [
  { id: "trending", title: "Trending" },
  { id: "latest", title: "Latest Updates" },
  { id: "new-manga", title: "New" },
  { id: "rating", title: "Rating" },
  { id: "views", title: "Most Viewed" },
  { id: "alphabet", title: "Title A–Z" },
];

export const STATUS_OPTIONS = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "Hiatus" },
  { id: "cancelled", title: "Cancelled" },
];

/** Slugs as they appear in `toonily.com/genre/{slug}/`. */
export const GENRES = [
  { id: "action", title: "Action" },
  { id: "adventure", title: "Adventure" },
  { id: "comedy", title: "Comedy" },
  { id: "crime", title: "Crime" },
  { id: "drama", title: "Drama" },
  { id: "fantasy", title: "Fantasy" },
  { id: "gossip", title: "Gossip" },
  { id: "historical", title: "Historical" },
  { id: "horror", title: "Horror" },
  { id: "isekai", title: "Isekai" },
  { id: "josei", title: "Josei" },
  { id: "magic", title: "Magic" },
  { id: "mature", title: "Mature" },
  { id: "mystery", title: "Mystery" },
  { id: "psychological", title: "Psychological" },
  { id: "romance", title: "Romance" },
  { id: "school-life", title: "School Life" },
  { id: "scifi-webtoon", title: "Sci-Fi" },
  { id: "seinen", title: "Seinen" },
  { id: "shoujo", title: "Shoujo" },
  { id: "shounen", title: "Shounen" },
  { id: "slice-of-life", title: "Slice of Life" },
  { id: "sports", title: "Sports" },
  { id: "supernatural", title: "Supernatural" },
  { id: "thriller", title: "Thriller" },
  { id: "tragedy", title: "Tragedy" },
  { id: "villainess", title: "Villainess" },
  { id: "wuxia", title: "Wuxia" },
  { id: "yaoi", title: "Yaoi" },
  { id: "yuri", title: "Yuri" },
];
