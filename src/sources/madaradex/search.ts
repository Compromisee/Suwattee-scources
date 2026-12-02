/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */

import { SearchRequest } from "@suwatte/toolchain";

import { BASE_URL, ORDERS } from "./constants";
import { absoluteUrl } from "./utils";
import { QueryBuilder } from "../../support/compat";

interface Filters {
  genres?: { include?: string[]; exclude?: string[] };
  type?: string;
  status?: string;
}

function filtersOf(request: SearchRequest): Filters {
  return ((request.filters ?? {}) as Filters) ?? {};
}

function orderOf(request: SearchRequest, fallback = "popular"): string {
  const key = request.sort?.key ?? fallback;
  return ORDERS[key] ?? ORDERS.popular;
}

/**
 * Madara exposes four listing shapes: the keyword search, a genre directory, a
 * type tag directory, and the plain catalog. Filters are folded into whichever
 * one fits best because the theme ignores query parameters it does not use.
 */
export function buildListingPath(
  request: SearchRequest,
  page: number,
  fallbackSort = "popular"
): string {
  const filters = filtersOf(request);
  const order = orderOf(request, fallbackSort);
  const query = request.query?.trim();
  const genre = filters.genres?.include?.[0];
  const type = filters.type?.trim();
  const status = filters.status?.trim();

  const pagePath = page > 1 ? `page/${page}/` : "";
  const params = new QueryBuilder();
  params.set("m_orderby", order);
  if (status) params.set("status", status);
  if (query) {
    params.set("s", query);
    params.set("post_type", "wp-manga");
  }
  const suffix = `?${params.toString()}`;

  if (query) {
    return `${BASE_URL}/${pagePath}${suffix}`;
  }

  if (genre) {
    return `${BASE_URL}/genre/${encodeURIComponent(genre)}/${pagePath}${suffix}`;
  }

  if (type) {
    return `${BASE_URL}/tag/${encodeURIComponent(type)}/${pagePath}${suffix}`;
  }

  return `${BASE_URL}/title/${pagePath}${suffix}`;
}

/** A Madara search result links either to `title/<slug>` or a full URL. */
export function normaliseResultId(href: string): string {
  return absoluteUrl(href)
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/^\/+|\/+$/g, "");
}
