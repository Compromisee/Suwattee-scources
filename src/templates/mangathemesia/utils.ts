/**
 * Shared helpers for the MangaThemesia template.
 *
 * A Madara site is a WordPress install running the "Madara" (WP Manga) theme.
 * Almost every URL it publishes is relative to the site root, so every parser
 * takes the site's base URL explicitly instead of reading a global.
 */

export function absoluteUrl(href: string, base: string): string {
  const value = (href ?? "").trim();
  if (!value) return "";
  if (value.startsWith("//")) return `https:${value}`;
  if (/^https?:\/\//i.test(value)) return value;
  return value.startsWith("/") ? `${base}${value}` : `${base}/${value}`;
}

export function toId(href: string, base: string): string {
  const value = absoluteUrl(href, base);
  if (!value.startsWith(base)) return value;
  return value.slice(base.length).replace(/^\/+|\/+$/g, "");
}

export function parseDate(text: string): Date | undefined {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return undefined;

  const relative = value.match(/^(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i);
  if (relative) {
    const amount = Number(relative[1]);
    const date = new Date();
    switch (relative[2].toLowerCase()) {
      case "second":
        date.setSeconds(date.getSeconds() - amount);
        break;
      case "minute":
        date.setMinutes(date.getMinutes() - amount);
        break;
      case "hour":
        date.setHours(date.getHours() - amount);
        break;
      case "day":
        date.setDate(date.getDate() - amount);
        break;
      case "week":
        date.setDate(date.getDate() - amount * 7);
        break;
      case "month":
        date.setMonth(date.getMonth() - amount);
        break;
      default:
        date.setFullYear(date.getFullYear() - amount);
    }
    return date;
  }

  if (/^just now$|^now$/i.test(value)) return new Date();
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return undefined;
}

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
    .replace(/[-_]+/g, " ")
    .toLowerCase()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/** The genre vocabulary every Madara site ships with (a site may use a subset). */
export const MADARA_GENRES = [
  "action",
  "adult",
  "adventure",
  "comedy",
  "drama",
  "ecchi",
  "fantasy",
  "gender-bender",
  "harem",
  "historical",
  "horror",
  "isekai",
  "josei",
  "martial-arts",
  "mature",
  "mecha",
  "medical",
  "military",
  "music",
  "mystery",
  "psychological",
  "reincarnation",
  "romance",
  "school-life",
  "sci-fi",
  "seinen",
  "shoujo",
  "shoujo-ai",
  "shounen",
  "shounen-ai",
  "slice-of-life",
  "sports",
  "supernatural",
  "thriller",
  "tragedy",
  "vampire",
  "webtoon",
  "yuri",
];
