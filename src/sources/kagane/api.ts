/**
 * Kagane's API client.
 *
 * Ported from the Kagane extension for Mihon by marbou92 (MHExtensions),
 * `src/en/kagane/Kagane.kt`, Apache-2.0 — https://github.com/marbou92/MHExtensions
 * The endpoints, the integrity-token handshake and the token-carrying page
 * image URLs follow that implementation; the transport is Suwatte's HttpClient.
 *
 * Three moving parts:
 *   1. `POST /api/integrity` mints a short lived integrity token, sent as
 *      `x-integrity-token` on the calls that need it.
 *   2. `POST /api/v2/books/{chapterId}` trades that token for an access token
 *      plus the chapter manifest (page ids and extensions).
 *   3. Page images are `{cache_url}/api/v2/books/page/{chapterId}/{pageId}.{ext}?token=…`,
 *      so an expired token is a 401/403/507 on an otherwise valid URL.
 */
import type { HttpClient, STTStore } from "@suwatte/toolchain";

import {
  API_PREFIX,
  PAGE_SIZE,
  STORE_ACCESS,
  STORE_INTEGRITY,
} from "./constants";
import {
  BooksIndexResponse,
  ChallengeResponse,
  DetailsResponse,
  GenreEntry,
  IntegrityResponse,
  SearchResponse,
  TagEntry,
} from "./types";
import { QueryBuilder } from "../../support/compat";

export interface SearchBody {
  title?: string;
  source_type?: string[];
  content_rating?: string[];
  format?: string[];
  upload_status?: string[];
  genres?: { values: string[]; match_all?: boolean };
  tags?: { values: string[]; match_all?: boolean };
  content_lang?: string[];
}

const TOKEN_ERRORS = [401, 403, 507];

export class KaganeApi {
  private integrity?: { token: string; exp: number };
  private accessToken = "";

  constructor(
    private readonly client: HttpClient,
    private mirror: string,
    private readonly store: STTStore = ObjectStore
  ) {}

  get base(): string {
    return `${this.mirror}${API_PREFIX}`;
  }

  setMirror(mirror: string): void {
    this.mirror = mirror.replace(/\/+$/, "");
  }

  get host(): string {
    return this.mirror;
  }

  async loadCachedTokens(): Promise<void> {
    const integrity = await this.store.object(STORE_INTEGRITY).catch(() => null);
    if (integrity && typeof integrity === "object") {
      this.integrity = integrity as { token: string; exp: number };
    }
  }

  // ================================ Search =================================

  async search(body: SearchBody, page: number, sort?: string): Promise<SearchResponse> {
    const params = new QueryBuilder();
    params.set("page", String(page - 1));
    params.set("size", String(PAGE_SIZE));
    if (sort) params.set("sort", sort);

    const response = await this.client.post(`${this.base}/search/series?${params}`, {
      ...body,
      content_lang: body.content_lang ?? ["en"],
      source_type: body.source_type ?? ["Official", "Unofficial", "Mixed"],
    });
    await this.throwIfChallenged(response.status, await response.text());
    return response.json<SearchResponse>();
  }

  // ================================ Series =================================

  async series(seriesId: string): Promise<DetailsResponse> {
    const response = await this.client.get(`${this.base}/series/${encodeURIComponent(seriesId)}`);
    const body = await response.text();
    await this.throwIfChallenged(response.status, body);
    if (!response.ok) {
      throw new Error(`Kagane answered ${response.status} for series ${seriesId}`);
    }
    return JSON.parse(body) as DetailsResponse;
  }

  /** Every book of a series in one request; the plain /books route caps at 100. */
  async booksIndex(seriesId: string): Promise<BooksIndexResponse> {
    const response = await this.client.get(
      `${this.base}/series/${encodeURIComponent(seriesId)}/books/index?fields=List`
    );
    const body = await response.text();
    await this.throwIfChallenged(response.status, body);
    if (!response.ok) {
      throw new Error(`Kagane answered ${response.status} for the chapter list of ${seriesId}`);
    }
    return JSON.parse(body) as BooksIndexResponse;
  }

  // ========================== Filtering metadata ===========================

  async genres(): Promise<GenreEntry[]> {
    const response = await this.client.get(`${this.base}/genres/list`);
    if (!response.ok) return [];
    return response.json<GenreEntry[]>().catch(() => []);
  }

  async tags(): Promise<TagEntry[]> {
    const response = await this.client.get(`${this.base}/tags/list`);
    if (!response.ok) return [];
    return response.json<TagEntry[]>().catch(() => []);
  }

  // ============================== Integrity ================================

  /**
   * The integrity token is short lived; upstream refreshes it on demand and
   * primes the mirror root first so a Cloudflare challenge is met by a plain
   * GET (a GET is what the app's resolution WebView can navigate to).
   */
  private async integrityToken(): Promise<string> {
    if (this.integrity && this.integrity.exp * 1000 > Date.now()) {
      return this.integrity.token;
    }

    await this.client.get(`${this.mirror}/`).catch(() => undefined);

    const response = await this.client.post(`${this.mirror}/api/integrity`, {});
    await this.throwIfChallenged(response.status, await response.text());
    if (!response.ok) {
      throw new CloudflareError(`${this.mirror}/`);
    }
    const payload = await response.json<IntegrityResponse>();
    this.integrity = { token: payload.token, exp: payload.exp };
    await this.store
      .set(STORE_INTEGRITY, this.integrity)
      .catch(() => undefined);
    return payload.token;
  }

  // =============================== Chapter =================================

  /** Trades the integrity token for an access token plus the page manifest. */
  async challenge(chapterId: string): Promise<ChallengeResponse> {
    const token = await this.integrityToken();
    const response = await this.client.post(
      `${this.base}/books/${encodeURIComponent(chapterId)}?is_datasaver=false`,
      {},
      { headers: { "x-integrity-token": token } }
    );
    await this.throwIfChallenged(response.status, await response.text());
    if (!response.ok) {
      throw new Error(
        `Kagane would not hand out a page manifest (${response.status}). Open the chapter on the site once, then retry.`
      );
    }
    const payload = await response.json<ChallengeResponse>();
    this.accessToken = payload.access_token;
    await this.store
      .set(STORE_ACCESS, { token: payload.access_token, at: Date.now() })
      .catch(() => undefined);
    return payload;
  }

  get token(): string {
    return this.accessToken;
  }

  /**
   * A token-bearing page URL is rejected with 401/403/507 once the token
   * expires; the chapter id is in the path, so the token can be re-minted.
   */
  async refreshTokenFor(url: string): Promise<string | null> {
    const chapterId = chapterIdFromPageUrl(url);
    if (!chapterId) return null;
    const payload = await this.challenge(chapterId);
    return payload.access_token;
  }

  private async throwIfChallenged(status: number, body: string): Promise<void> {
    if (status === 403 || status === 503) {
      if (looksLikeChallenge(body)) throw new CloudflareError(`${this.mirror}/`);
    }
  }
}

/** `/{...}/books/page/{chapterId}/{pageId}.{ext}` → chapterId */
export function chapterIdFromPageUrl(url: string): string | null {
  const match = url.match(/\/books\/(?:page|datasaver)\/([^/?#]+)\//);
  return match ? decodeURIComponent(match[1]) : null;
}

export function looksLikeChallenge(body: string): boolean {
  if (!body) return false;
  const sample = body.slice(0, 4000).toLowerCase();
  return (
    sample.includes("<html") &&
    (sample.includes("just a moment") ||
      sample.includes("cf-chl") ||
      sample.includes("challenge-platform") ||
      sample.includes("checking your browser"))
  );
}

export function withToken(url: string, token: string): string {
  if (!token) return url;
  return url.replace(/([?&])token=[^&]*/, `$1token=${encodeURIComponent(token)}`);
}

export { TOKEN_ERRORS };
