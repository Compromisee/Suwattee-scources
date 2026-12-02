/**
 * The few Web APIs a Suwatte client may not have.
 *
 * Sources run inside the app's JavaScriptCore, which does not promise
 * `URLSearchParams` (nor `TextDecoder`, `atob`, `structuredClone`). Using one
 * surfaces as
 *
 *   ReferenceError: Can't find variable: URLSearchParams
 *
 * the moment a search or a filter runs — the source installs, then every request
 * fails. These helpers do the same work with plain string operations, so nothing
 * here depends on the host.
 */

/** Query-string builder that does not need `URLSearchParams`. */
export class QueryBuilder {
  private pairs: string[] = [];

  set(key: string, value: string | number | undefined | null): this {
    if (value === undefined || value === null || value === "") return this;
    this.pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    return this;
  }

  /** Read back a value that was set, without a URL parser. */
  get(key: string): string | null {
    const prefix = `${encodeURIComponent(key)}=`;
    for (const pair of this.pairs) {
      if (pair.startsWith(prefix)) return decodeURIComponent(pair.slice(prefix.length));
    }
    return null;
  }

  append(key: string, value: string | number): this {
    this.pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    return this;
  }

  toString(): string {
    return this.pairs.join("&");
  }
}

/** `?a=1&b=2`, or an empty string when there is nothing to add. */
export function queryString(pairs: Record<string, string | number | undefined | null>): string {
  const query = new QueryBuilder();
  for (const [key, value] of Object.entries(pairs)) query.set(key, value);
  const value = query.toString();
  return value.length ? `?${value}` : "";
}

/** Resolve a URL against a base without `new URL`. */
export function resolveUrl(href: string, base: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(href)) return href;
  if (href.startsWith("//")) return `${base.replace(/^([a-z]+:).*/i, "$1")}${href}`;
  const origin = /^([a-z][a-z0-9+.-]*:\/\/[^/]+)/i.exec(base)?.[1] ?? base;
  if (href.startsWith("/")) return `${origin}${href}`;
  const basePath = base.replace(/[?#].*$/, "");
  const dir = basePath.endsWith("/") ? basePath : basePath.replace(/[^/]*$/, "");
  const parts = `${dir}${href}`.split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

/** The path of a URL without `new URL(...).pathname`. */
export function pathOf(href: string): string {
  return href.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, "").replace(/[?#].*$/, "");
}

/** Query parameter, read without `URLSearchParams`. */
export function queryParam(href: string, key: string): string | null {
  const query = href.split("?").slice(1).join("?").split("#")[0];
  for (const pair of query.split("&")) {
    const [rawKey, ...rest] = pair.split("=");
    if (decodeURIComponent(rawKey) !== key) continue;
    return decodeURIComponent(rest.join("=").replace(/\+/g, " "));
  }
  return null;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 encode without `btoa` (values are UTF-8 safe). */
export function base64Encode(input: string): string {
  const bytes: number[] = [];
  for (const char of input) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000)
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(chunk >> 18) & 63] + B64[(chunk >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(chunk >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64[chunk & 63] : "=";
  }
  return out;
}

/** Base64 decode without `atob`. */
export function base64Decode(input: string): string {
  const clean = input.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const chunk =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2]) & 63) << 6) |
      (B64.indexOf(clean[i + 3]) & 63);
    bytes.push((chunk >> 16) & 255);
    if (i + 2 < clean.length) bytes.push((chunk >> 8) & 255);
    if (i + 3 < clean.length) bytes.push(chunk & 255);
  }
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const byte = bytes[i++];
    if (byte < 0x80) out += String.fromCharCode(byte);
    else if (byte < 0xe0) out += String.fromCharCode(((byte & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if (byte < 0xf0)
      out += String.fromCharCode(((byte & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else
      out += String.fromCodePoint(
        ((byte & 0x07) << 18) |
          ((bytes[i++] & 0x3f) << 12) |
          ((bytes[i++] & 0x3f) << 6) |
          (bytes[i++] & 0x3f)
      );
  }
  return out;
}
