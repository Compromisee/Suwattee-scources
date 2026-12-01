"use httpclient";

/**
 * WebtoonClub — ported from Compromisee/Inkget-sources (MIT).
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
  id: "to.webtoonclub",
  name: "WebtoonClub",
  baseUrl: "https://webtoonclub.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/",
  seriesPath: "webtoon",
  genrePath: "/genre",
  pageHost: "uploads/chapters",
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
