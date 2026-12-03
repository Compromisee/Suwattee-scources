"use httpclient";

/**
 * Manga District — a Madara-theme site with a custom home skin.
 *
 * Listing, series page, chapter list and reader all come from the shared Madara
 * template; this folder adds what the site does differently:
 *
 *  - the home screen is the site's own: a "Must Read" slider, "Weekly Picks",
 *    "New Releases" and "Today's Trends" widgets, not the theme's generic boxes;
 *  - search offers the site's full vocabulary — genres, type, status, the
 *    published year and the release-year browse (2020…2026);
 *  - cards use the theme's `reco-card` / `slider__item` / `popular-item-wrap`
 *    markup, which the template's listing parser does not read.
 *
 * Verified live: home sections → series → chapter list → page images.
 */
import {
  ContentRating,
  HomePage,
  Item,
  ItemPageResponse,
  LabeledOption,
  PageSectionStyle,
  PickerFilter,
  SearchFilter,
  SelectFilter,
  SourceInfo,
} from "@suwatte/toolchain";
import { load } from "cheerio";

import { MadaraSource, madaraInfo, type MadaraConfig } from "../../templates/madara";
import { absoluteUrl } from "../../templates/madara/utils";

const BASE = "https://mangadistrict.com";

const config: MadaraConfig = {
  id: "to.mangadistrict",
  name: "Manga District",
  baseUrl: BASE,
  version: 1.1,
  language: "en",
  rating: ContentRating.MATURE,
};

/** The `BROWSE PUBLICATIONS BY` year widget on the home page. */
const YEARS: LabeledOption[] = Array.from({ length: 7 }, (__, index) => {
  const year = 2026 - index;
  return { id: String(year), title: String(year) };
});

const STATUS_LABELS: LabeledOption[] = [
  { id: "on-going", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "On Hiatus" },
];

interface HomeSection {
  id: string;
  title: string;
  style: PageSectionStyle;
  /** Widget heading on the home page, when the section comes from one. */
  heading?: string;
  /** `reco-block` aria-label, when the section is one of those blocks. */
  block?: string;
}

const SECTIONS: HomeSection[] = [
  { id: "must-read", title: "Must Read", style: PageSectionStyle.HIGHLIGHT, block: "MUST READ" },
  { id: "weekly-picks", title: "Weekly Picks", style: PageSectionStyle.GRID, block: "WEEKLY PICKS" },
  { id: "new-releases", title: "New Releases", style: PageSectionStyle.DETAIL_HORIZONTAL, heading: "NEW RELEASES" },
  { id: "trends", title: "Today's Trends", style: PageSectionStyle.LIST, heading: "TODAY'S TRENDS" },
  { id: "popular", title: "Most Popular", style: PageSectionStyle.GALLERY },
];

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }

  // =============================== Home Page ===============================

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        { id: "home", title: "Home", content: { page: "home" } },
        { id: "popular", title: "Popular", content: { list: { key: "popular" } } },
        { id: "latest", title: "Latest Releases", content: { list: { key: "latest" } } },
      ],
    };
  }

  async getItemPage(key: string): Promise<ItemPageResponse> {
    if (key !== "home") throw new Error(`Unknown page: ${key}`);
    return {
      sections: SECTIONS.map((section) => ({
        id: section.id,
        title: section.title,
        style: section.style,
      })),
      isLastPage: true,
    };
  }

  async getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]> {
    if (pageKey !== "home") throw new Error(`Unsupported page key: ${pageKey}`);
    const section = SECTIONS.find((entry) => entry.id === sectionKey);
    if (!section) throw new Error(`Unknown page section: ${sectionKey}`);

    if (!section.heading && !section.block && section.id === "popular") {
      const list = await this.getItemList({ key: "popular" }, 1);
      return list.items;
    }

    const $ = load(await this.fetchHtml(`${BASE}/`));
    if (section.block) return this.parseBlock($, section.block);
    if (section.heading) return this.parseWidget($, section.heading);
    return [];
  }

  /** `MUST READ` / `WEEKLY PICKS`: `reco-block` sliders and card grids. */
  private parseBlock($: any, label: string): Item[] {
    const block = $(`[aria-label="${label}"]`).first();
    if (!block.length) return [];

    // `MUST READ` is a hero slider: one full-bleed panel per title.
    const slides = block.find(".reco-slide");
    if (slides.length) {
      return slides
        .map((_: number, node: any) => {
          const slide = $(node);
          const href = slide.find("a[href*='/series/']").first().attr("href") ?? "";
          const id = this.contentId(href);
          if (!id) return undefined;
          const title = clean(slide.find(".reco-slide-title").first().text()) || id;
          return {
            id,
            title,
            coverImage: poster(slide),
            webUrl: absoluteUrl(href, BASE),
            rating: ContentRating.MATURE,
          } as Item;
        })
        .get()
        .filter(Boolean) as Item[];
    }

    const seen = new Map<string, Item>();
    block.find("a.reco-card-link, a[href*='/series/']").each((_: number, node: any) => {
      const href = $(node).attr("href") ?? "";
      const id = this.contentId(href);
      if (!id || seen.has(id)) return;

      const card = $(node).closest(".reco-card");
      const image = card.find("img.cover, img").first();
      const title =
        clean(card.find(".reco-card-title").first().text()) ||
        clean($(node).attr("aria-label")) ||
        clean(image.attr("alt")) ||
        id;
      const cover =
        firstImage(image) ??
        firstImage(block.find(`a[href="${href}"] img`).first()) ??
        undefined;

      seen.set(id, {
        id,
        title,
        coverImage: cover,
        webUrl: absoluteUrl(href, BASE),
        rating: ContentRating.MATURE,
      } as Item);
    });
    return [...seen.values()];
  }

  /** `NEW RELEASES` (slider) and `TODAY'S TRENDS` (popular list) widgets. */
  private parseWidget($: any, heading: string): Item[] {
    const headingNode = $(".widget-heading")
      .filter((_: number, node: any) => clean($(node).text()).toUpperCase() === heading.toUpperCase())
      .first();
    if (!headingNode.length) return [];

    // The heading sits inside a widget wrapper that also holds its rows; take the
    // nearest ancestor that actually contains series links.
    const widget = headingNode
      .parents()
      .filter((_: number, node: any) => $(node).find("a[href*='/series/']").length > 1)
      .first();
    if (!widget.length) return [];

    const seen = new Map<string, Item>();
    widget.find("a[href*='/series/']").each((_: number, node: any) => {
      const href = $(node).attr("href") ?? "";
      // Chapter links live under the series path too; only take the series link.
      if (/\/series\/[^/]+\/chapter-/.test(href)) return;
      const id = this.contentId(href);
      if (!id || seen.has(id)) return;

      const row = $(node).closest(".slider__item, .popular-item-wrap, li, .item__wrap");
      const image = row.find("img").first();
      const title =
        clean(row.find(".post-title, .widget-title, h3, h4").first().text()) ||
        clean($(node).attr("title")) ||
        clean(image.attr("alt")) ||
        id;
      seen.set(id, {
        id,
        title,
        coverImage: firstImage(image),
        webUrl: absoluteUrl(href, BASE),
        rating: ContentRating.MATURE,
      } as Item);
    });
    return [...seen.values()];
  }

  private contentId(href: string): string | undefined {
    const match = /\/series\/([^/?#]+)\/?/i.exec(href);
    return match ? `series/${match[1]}` : undefined;
  }

  // ================================ Filters ================================

  async getSearchFilters(): Promise<SearchFilter[]> {
    // The template reads the site's own genre list; awaiting it is what keeps
    // this filter from handing the app an empty picker.
    const genres = await (this as any).cachedGenres();
    return [
      SearchFilter("genres", "Genres", SelectFilter(genres, false)),
      SearchFilter("type", "Type", PickerFilter(TYPES)),
      SearchFilter("status", "Status", PickerFilter(STATUS_LABELS)),
      SearchFilter("year", "Release year", SelectFilter(YEARS, false)),
    ];
  }
}

const TYPES: LabeledOption[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
];

function titleCase(value: string): string {
  return value.replace(/(^|[\s-])\w/g, (letter) => letter.toUpperCase()).replace(/-/g, " ");
}

/** Hero slides carry a wide art panel instead of a cover image. */
function poster(slide: any): string | undefined {
  const thumb = slide.find("img").first();
  const fromImage = firstImage(thumb);
  if (fromImage) return fromImage;
  const bg = slide.find(".reco-slide-bg").first();
  for (const attr of ["data-bg-md", "data-bg", "data-bg-sm"]) {
    const value = bg.attr(attr);
    if (value) return absoluteUrl(value, BASE);
  }
  return undefined;
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function firstImage(node: any): string | undefined {
  const candidates = [node.attr("data-default-src"), node.attr("data-src"), node.attr("src")];
  for (const candidate of candidates) {
    if (candidate && !candidate.startsWith("data:")) return absoluteUrl(candidate, BASE);
  }
  return undefined;
}
