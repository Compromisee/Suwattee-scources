/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */

import { BASE_URL } from "./constants";

/** Resolves a possibly relative href against the site origin. */
export function absoluteUrl(href: string, base: string = BASE_URL): string {
  const value = (href ?? "").trim();
  if (!value) return "";
  if (value.startsWith("//")) return `https:${value}`;
  if (/^https?:\/\//i.test(value)) return value;
  return value.startsWith("/") ? `${base}${value}` : `${base}/${value}`;
}

/** Turns an absolute series URL into the id the app stores. */
export function toId(href: string, base: string = BASE_URL): string {
  const value = absoluteUrl(href, base);
  if (!value.startsWith(base)) return value;
  return value.slice(base.length).replace(/^\/+|\/+$/g, "");
}

export function slugFromId(id: string): string {
  return id.replace(/^title\//, "").replace(/\/+$/, "");
}

export function seriesUrl(id: string, base: string = BASE_URL): string {
  return `${base}/${id.replace(/^\/+/, "")}/`;
}

/** Madara writes dates as "September 6, 2026", or as a relative phrase. */
export function parseDate(text: string): Date | undefined {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return undefined;

  const relative = value.match(/^(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    const date = new Date();
    if (unit === "second") date.setSeconds(date.getSeconds() - amount);
    else if (unit === "minute") date.setMinutes(date.getMinutes() - amount);
    else if (unit === "hour") date.setHours(date.getHours() - amount);
    else if (unit === "day") date.setDate(date.getDate() - amount);
    else if (unit === "week") date.setDate(date.getDate() - amount * 7);
    else if (unit === "month") date.setMonth(date.getMonth() - amount);
    else date.setFullYear(date.getFullYear() - amount);
    return date;
  }

  if (/^just now$|^now$/i.test(value)) return new Date();

  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return parsed;

  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  return undefined;
}

/** `Chapter 12.5`, `Vol. 2 Ch. 7` and `Extra` all become a number where possible. */
export function parseChapterNumber(text: string): number | undefined {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  const numbered = value.match(/(?:chapter|chap|ch\.?|episode|ep\.?)\s*(\d+(?:\.\d+)?)/i);
  if (numbered) return Number(numbered[1]);
  const bare = value.match(/(\d+(?:\.\d+)?)/);
  return bare ? Number(bare[1]) : undefined;
}

export function parseVolume(text: string): number | undefined {
  const match = (text ?? "").match(/vol(?:ume)?\.?\s*(\d+(?:\.\d+)?)/i);
  return match ? Number(match[1]) : undefined;
}

export function nonEmpty<T>(values: T[]): T[] | undefined {
  return values.length > 0 ? values : undefined;
}

export function titleCase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

export function randomHex(bytes = 16): string {
  let out = "";
  for (let i = 0; i < bytes * 2; i += 1) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function buildQueryString(params: Record<string, string | number | undefined | null>): string {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
}
