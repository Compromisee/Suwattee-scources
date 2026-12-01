"use httpclient";

/**
 * Doujin69 — a MangaThemesia-theme site.
 *
 * Generated from the shared MangaThemesia template: every behaviour
 * (listing, series page, chapter list, reader) comes from
 * `src/templates/mangathemesia`, so this folder only declares what is site-specific.
 * Verified live: catalogue → series → chapter list → page images.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.doujin69",
  name: "Doujin69",
  baseUrl: "https://doujin69.com",
  version: 1.0,
  language: "th",
  rating: ContentRating.MATURE,
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
