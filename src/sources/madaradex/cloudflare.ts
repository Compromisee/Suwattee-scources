/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */

import type { Cookie, HttpClient, STTStore } from "@suwatte/toolchain";

import { AJAX_URL, AUTH_COOKIE, FINGERPRINT_COOKIE, FINGERPRINT_TTL_SECONDS } from "./constants";
import { AuthCookies } from "./types";
import { randomHex } from "./utils";

const STORE_KEY = "madaradex.auth";

/**
 * The theme sits behind Cloudflare and also runs its own bot filter: it wants an
 * `mdx_fp` fingerprint cookie, and exchanges that for `mdx_auth` through
 * admin-ajax.php. Requests without both are answered with a 403, and the image
 * CDN treats a missing `mdx_auth` the same way.
 *
 * `cloudflareResolutionURL` on the client covers the Cloudflare interstitial
 * itself: Suwatte opens the site in a WebView, the reader clears the challenge,
 * and the cookies from that session are attached to this source's requests. This
 * module only has to keep the theme's own pair fresh.
 */
export class MadaraAuth {
  private cookies: AuthCookies = {};

  constructor(
    private readonly client: HttpClient,
    private readonly store: STTStore = ObjectStore
  ) {}

  async load(): Promise<void> {
    const stored = await this.store.object(STORE_KEY).catch(() => null);
    if (stored && typeof stored === "object") {
      this.cookies = stored as AuthCookies;
    }
  }

  jar(): Cookie[] {
    const jar: Cookie[] = [];
    if (this.cookies.fingerprint) {
      jar.push({ name: FINGERPRINT_COOKIE, value: this.cookies.fingerprint });
    }
    if (this.cookies.auth) {
      jar.push({ name: AUTH_COOKIE, value: this.cookies.auth });
    }
    return jar;
  }

  /** True while the fingerprint is missing or the pair is older than an hour. */
  needsRefresh(): boolean {
    if (!this.cookies.fingerprint || !this.cookies.auth) return true;
    const refreshedAt = this.cookies.refreshedAt ?? 0;
    return Date.now() - refreshedAt > FINGERPRINT_TTL_SECONDS * 1000;
  }

  /**
   * Asks the theme to mint a fresh pair. The endpoint answers with `set-cookie`
   * headers rather than a body, so the response headers are the payload.
   */
  async refresh(): Promise<void> {
    const fingerprint = this.cookies.fingerprint ?? randomHex(16);

    const response = await this.client.post(
      AJAX_URL,
      "action=mdx_auth_refresh",
      {
        headers: {
          "X-Mdx-Auth-Refresh": "1",
          "X-Requested-With": "XMLHttpRequest",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        cookies: [{ name: FINGERPRINT_COOKIE, value: fingerprint }],
        context: { madaradexAuthRefresh: true },
      }
    );

    const issued = parseSetCookies(response.headers.get("set-cookie") ?? "");
    this.cookies = {
      fingerprint: issued[FINGERPRINT_COOKIE] ?? fingerprint,
      auth: issued[AUTH_COOKIE] ?? this.cookies.auth,
      refreshedAt: Date.now(),
    };
    await this.store.set(STORE_KEY, this.cookies).catch(() => undefined);
  }

  async clear(): Promise<void> {
    this.cookies = {};
    await this.store.remove(STORE_KEY).catch(() => undefined);
  }
}

/** `set-cookie` can arrive folded into one comma separated string. */
export function parseSetCookies(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  const parts = header.split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
  for (const part of parts) {
    const match = part.trim().match(/^([^=;\s]+)=([^;]*)/);
    if (match) out[match[1]] = match[2];
  }
  return out;
}

/** A Cloudflare interstitial is HTML with a challenge and no series markup. */
export function looksLikeChallenge(html: string): boolean {
  if (!html) return false;
  const sample = html.slice(0, 4000).toLowerCase();
  return (
    sample.includes("just a moment") ||
    sample.includes("cf-chl") ||
    sample.includes("checking your browser") ||
    sample.includes("enable javascript and cookies to continue")
  );
}
