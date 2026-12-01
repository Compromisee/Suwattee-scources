"use httpclient";

/**
 * Writers' Scans — ported from Compromisee/Inkget-sources (MIT).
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
  id: "to.writerscans",
  name: "Writers' Scans",
  baseUrl: "https://writerscans.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.SUGGESTIVE,
  cataloguePath: "/series",
  seriesPath: "series",
  genrePath: "/genre",
  allowImagelessCards: true,
  contentPath: /\/series\/[0-9a-f]+\//,
  pageHost: "writerscans.com",
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
