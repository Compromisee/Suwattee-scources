"use httpclient";

/**
 * ToonX — ported from Compromisee/Inkget-sources (MIT).
 *
 * Adult webtoon reader: listing at /manga/, chapters as sibling links. The Inkget adapter's behaviour is reproduced on the shared
 * MangaThemesia template here.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.toonx",
  name: "ToonX",
  baseUrl: "https://toonx.to",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/manga/",
  seriesPath: "manga",
  genrePath: "/genre",
  pageHost: "toonx.to",
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
