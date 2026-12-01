/**
 * ManhwaRead for Suwatte.
 *
 * The catalogue's advanced search form ships every filter option with the id the
 * site expects, including the full tag list (1600+ entries and growing). Rather
 * than freeze that list in the bundle, the options are read from the live form
 * once per session and parsed generically: whatever input, option or hidden
 * field carries one of the known query names becomes an option.
 *
 * The shipped snapshot in `constants.ts` is used when the form cannot be read.
 */
import { load } from "cheerio";

import {
  FALLBACK_ARTISTS,
  FALLBACK_AUTHORS,
  FALLBACK_GENRES,
  FALLBACK_PUBLISHERS,
  FALLBACK_TAGS,
  KEYWORD_MODES,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  TAG_MODES,
} from "./constants";
import { cleanText } from "./utils";

export type OptionList = { id: string; title: string }[];

export type LiveOptions = {
  genres: OptionList;
  tags: OptionList;
  publishers: OptionList;
  artists: OptionList;
  authors: OptionList;
  /** True when the form was parsed, false when the snapshot is in use. */
  live: boolean;
};

/** Query names the form uses, confirmed against keiyoushi's ManhwaRead source. */
const FIELDS = {
  genres: "genres[]",
  publishers: "publishers[]",
  artists: "artists[]",
  authors: "authors[]",
  tags: ["including[]", "excluding[]"],
} as const;

const resolve = (list: [string, string][]): OptionList =>
  list.map(([title, id]) => ({ id, title }));

export const fallbackOptions = (): LiveOptions => ({
  genres: resolve(FALLBACK_GENRES),
  tags: resolve(FALLBACK_TAGS),
  publishers: resolve(FALLBACK_PUBLISHERS),
  artists: resolve(FALLBACK_ARTISTS),
  authors: resolve(FALLBACK_AUTHORS),
  live: false,
});

/**
 * Pulls the option list for one query name. Cover checkboxes, `<select>` options
 * and hidden mirror inputs all end up the same way: id from `value`, label from
 * whatever text sits closest to the control.
 */
export function readField(html: string, name: string): OptionList {
  if (!html) return [];
  const $ = load(html);
  const options: OptionList = [];
  const seen = new Set<string>();

  const push = (value: string | undefined, label: string) => {
    const id = (value ?? "").trim();
    const title = cleanLabel(label);
    if (!id || !title || seen.has(id)) return;
    seen.add(id);
    options.push({ id, title });
  };

  $(`input[name="${name}"]`).each((_, element) => {
    push($(element).attr("value"), labelFor($, element));
  });

  $(`select[name="${name}"] option`).each((_, element) => {
    push($(element).attr("value"), $(element).text());
  });

  return options;
}

function labelFor($: ReturnType<typeof load>, element: any): string {
  const $element = $(element);
  const id = $element.attr("id");

  if (id) {
    const explicit = $(`label[for="${id}"]`).first().text();
    if (explicit.trim().length > 0) return explicit;
  }

  if (element.tagName === "option") return $element.text();

  const attribute = $element.attr("data-label") ?? $element.attr("title") ?? $element.attr("aria-label");
  if (attribute && attribute.trim().length > 0) return attribute;

  const own = $element.next("label, span").first().text();
  if (own.trim().length > 0) return own;

  const sibling = $element.next().first().text();
  if (sibling.trim().length > 0) return sibling;

  const previous = $element.prev().first().text();
  if (previous.trim().length > 0) return previous;

  const parent = $element.parent().text();
  return parent;
}

/** Labels sometimes arrive with a trailing item count ("Age Gap186"). */
function cleanLabel(value: string): string {
  const text = cleanText(value).replace(/^[|*·\s]+/, "");
  if (text.length === 0) return "";
  // Only strip a trailing count when the label still reads as a name afterwards.
  const stripped = text.replace(/\s*\d{1,6}$/, "");
  return stripped.length > 1 && /[A-Za-z]/.test(stripped) ? stripped : text;
}

/** Parses every filter group out of one page of the search form. */
export function readLiveOptions(html: string): LiveOptions {
  const genres = readField(html, FIELDS.genres);
  const tags = [...readField(html, FIELDS.tags[0]), ...readField(html, FIELDS.tags[1])];
  const publishers = readField(html, FIELDS.publishers);
  const artists = readField(html, FIELDS.artists);
  const authors = readField(html, FIELDS.authors);

  const live = genres.length > 0 || tags.length > 0;
  if (!live) return fallbackOptions();

  const fallback = fallbackOptions();
  const dedupe = (primary: OptionList, backup: OptionList): OptionList => {
    const seen = new Set(primary.map((option) => option.id));
    return [...primary, ...backup.filter((option) => !seen.has(option.id))];
  };

  return {
    genres: dedupe(genres, fallback.genres),
    tags: dedupe(tags, fallback.tags),
    publishers: dedupe(publishers, fallback.publishers),
    artists: dedupe(artists, fallback.artists),
    authors: dedupe(authors, fallback.authors),
    live: true,
  };
}

/** Sort, then the mode switches, then the multi-select groups. */
export function sortOptions() {
  return { options: SORT_OPTIONS, disableOrdering: false };
}

export function pickers() {
  return { keywordModes: KEYWORD_MODES, tagModes: TAG_MODES, statuses: STATUS_OPTIONS };
}
