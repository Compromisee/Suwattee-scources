"use httpclient";

/**
 * WebtoonClub — ported from Compromisee/Inkget-sources (MIT).
 *
 * The Inkget adapter for this site, rewritten against the shared MangaThemesia
 * template: same listing → series → chapter → reader walk, expressed in this
 * repository's parsers instead of Inkget's own module contract.
 * This install is a Next.js app: the series page renders a handful of chapter
 * chips ("Latest · Ch. 5", "Start reading", "Ch. 397p") next to a React payload
 * that holds the real list (`chapterNumber` + `slug`). Reading the chips made the
 * numbers come out as 1, 2107, 397, 4103, so the payload is read instead.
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
  nextData: true,
  chapterApi: true,
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
