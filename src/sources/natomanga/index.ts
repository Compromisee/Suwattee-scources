"use httpclient";

/**
 * Natomanga — ported from Compromisee/Inkget-sources (MIT).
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
  id: "to.natomanga",
  name: "Natomanga",
  baseUrl: "https://www.natomanga.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/",
  seriesPath: "manga",
  genrePath: "/genre",
  searchPath: "/search",
  searchParam: "q",
  pageHost: "2xstorage.com",
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
