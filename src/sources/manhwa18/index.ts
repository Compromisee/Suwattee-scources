"use httpclient";

/**
 * Manhwa18 — ported from Compromisee/Inkget-sources (MIT).
 *
 * The Inkget adapter for this site, rewritten against the shared MangaThemesia
 * template: same listing → series → chapter → reader walk, expressed in this
 * repository's parsers instead of Inkget's own module contract.
 * Verified live through the emulator: catalogue, search, chapters, pages.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.manhwa18",
  name: "Manhwa18",
  baseUrl: "https://manhwa18.cc",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/",
  seriesPath: "webtoon",
  genrePath: "/webtoon-genre",
  pageHost: "img03.manhwa18.cc",
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
