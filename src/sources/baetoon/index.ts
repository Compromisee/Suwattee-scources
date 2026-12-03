"use httpclient";

/**
 * BaeToon — ported from Compromisee/Inkget-sources (MIT).
 *
 * The Inkget adapter for this site, rewritten against the shared MangaThemesia
 * template: same listing → series → chapter → reader walk, expressed in this
 * repository's parsers instead of Inkget's own module contract.
 * This install is a Next.js app, not the theme's PHP front end: its chapter list
 * is a 20-item page of a much longer list, rendered from a React payload, with
 * one row per *source* rather than per chapter ("C. 153" on comix, the same
 * chapter on kingofshojo). Reading the rendered rows is what produced a random,
 * partial chapter list, so the payload is read instead (`nextData`).
 * Verified live through the emulator: catalogue, search, chapters, pages.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.baetoon",
  name: "BaeToon",
  baseUrl: "https://baetoon.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/",
  seriesPath: "title-detail",
  genrePath: "/genre",
  pageHost: "chikorita.red-and-blue.net",
  nextData: true,
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
