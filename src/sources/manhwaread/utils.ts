/**
 * ManhwaRead for Suwatte.
 *
 * Small helpers: URL normalisation, a base64/UTF-8 decoder for the chapter
 * payload the reader ships, and the site's `d/M/yyyy` date parser. The runtime
 * has no `atob`, so decoding is done by hand.
 */

/** Deep links and stored ids may be a full URL, a bare slug, or `manhwa/<slug>`. */
export function normaliseSlug(contentId: string): string {
  return (contentId ?? "")
    .trim()
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/^manhwa\//i, "")
    .replace(/^\/+|\/+$/g, "")
    .split("/")[0];
}

export function absoluteUrl(base: string, href: string): string {
  if (!href) return "";
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith("//")) return `https:${href}`;
  return `${base}${href.startsWith("/") ? "" : "/"}${href}`;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Decodes standard (or URL-safe) base64 into bytes. */
export function base64ToBytes(input: string): Uint8Array {
  const cleaned = (input ?? "").replace(/[^A-Za-z0-9+/_-]/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;

  for (let index = 0; index < cleaned.length; index += 1) {
    const value = BASE64_ALPHABET.indexOf(cleaned[index]);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }

  return new Uint8Array(out);
}

/** Decodes base64 into a UTF-8 string. */
export function decodeBase64(input: string): string {
  const bytes = base64ToBytes(input);
  let result = "";
  let index = 0;

  while (index < bytes.length) {
    const first = bytes[index];
    index += 1;
    if (first < 0x80) {
      result += String.fromCharCode(first);
      continue;
    }
    if (first < 0xe0 && index < bytes.length) {
      result += String.fromCharCode(((first & 0x1f) << 6) | (bytes[index] & 0x3f));
      index += 1;
      continue;
    }
    if (first < 0xf0 && index + 1 < bytes.length) {
      result += String.fromCharCode(
        ((first & 0x0f) << 12) | ((bytes[index] & 0x3f) << 6) | (bytes[index + 1] & 0x3f)
      );
      index += 2;
      continue;
    }
    if (index + 2 < bytes.length) {
      const codePoint =
        ((first & 0x07) << 18) |
        ((bytes[index] & 0x3f) << 12) |
        ((bytes[index + 1] & 0x3f) << 6) |
        (bytes[index + 2] & 0x3f);
      index += 3;
      const adjusted = codePoint - 0x10000;
      result += String.fromCharCode(0xd800 + (adjusted >> 10), 0xdc00 + (adjusted & 0x3ff));
      continue;
    }
    // Truncated tail: nothing sensible left to decode.
    break;
  }

  return result;
}

/** Chapter dates look like `22/07/2024`; relative labels ("3w") parse to null. */
export function parseDate(value: string): Date | undefined {
  const match = (value ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return undefined;
  const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** `Chapter 147 - The End` → 147, `Chapter 156x5` → 156. */
export function parseChapterNumber(label: string): number {
  const match = (label ?? "").match(/chapter\s*([\d.]+)/i) ?? (label ?? "").match(/([\d.]+)/);
  const value = Number(match?.[1]);
  return Number.isFinite(value) ? value : -1;
}

/** Collapses whitespace and strips the stray markup the theme leaves in labels. */
export function cleanText(value: string): string {
  return (value ?? "")
    .replace(/\\+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripHtml(value: string): string {
  return (value ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
