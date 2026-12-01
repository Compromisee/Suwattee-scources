/** DTOs mirrored from MHExtensions `KaganeDto.kt` (Apache-2.0). */

export interface SearchBook {
  series_id: string;
  title: string;
  source_id?: string | null;
  current_books?: number;
  start_year?: number | null;
  cover_image_id?: string | null;
  alternate_titles?: string[];
}

export interface SearchResponse {
  content?: SearchBook[];
  last?: boolean;
  total_elements?: number;
  total_pages?: number;
}

export interface SeriesStaff {
  name: string;
  role: string;
}

export interface DetailsGenre {
  genre_id?: string | null;
  genre_name: string;
}

export interface DetailsTag {
  tag_id?: string | null;
  tag_name: string;
}

export interface AlternateTitle {
  title: string;
  label?: string | null;
}

export interface SeriesCover {
  image_id: string;
}

export interface DetailBook {
  book_id: string;
  series_id?: string | null;
  title: string;
  created_at?: string | null;
  page_count?: number;
  sort_no?: number;
  chapter_no?: string | null;
  volume_no?: string | null;
  groups?: { title: string }[];
}

export interface DetailsResponse {
  title: string;
  description?: string | null;
  upload_status?: string;
  format?: string | null;
  source_id?: string | null;
  series_staff?: SeriesStaff[];
  genres?: DetailsGenre[];
  tags?: DetailsTag[];
  series_alternate_titles?: AlternateTitle[];
  series_books?: DetailBook[];
  edition_info?: string | null;
  tracker_id?: string | null;
  series_covers?: SeriesCover[];
  rating?: number | null;
  average_rating?: number | null;
  content_rating?: string | null;
}

/**
 * `GET /series/{id}/books/index?fields=List` is columnar: `fields` names the
 * columns and every entry of `books` is a positional row.
 */
export interface BooksIndexResponse {
  count?: number;
  fields?: string[];
  groups?: { title: string }[];
  books?: unknown[][];
}

export interface IntegrityResponse {
  token: string;
  exp: number;
}

export interface ManifestPage {
  page_no: number;
  page_id: string;
  ext?: string | null;
}

export interface ChallengeResponse {
  access_token: string;
  cache_url: string;
  manifest?: { pages?: ManifestPage[] } | null;
}

export interface GenreEntry {
  id: string;
  genre_name: string;
}

export interface TagEntry {
  id: string;
  tag_name: string;
}
