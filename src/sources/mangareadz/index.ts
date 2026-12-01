"use httpclient";

/**
 * Manga Read Z — ported from Compromisee/Inkget-sources (MIT).
 *
 * Madara install served from the site root; read with the theme selectors. The Inkget adapter's behaviour is reproduced on the shared
 * MangaThemesia template here.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.mangareadz",
  name: "Manga Read Z",
  baseUrl: "https://www.mangareadz.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/",
  seriesPath: "manga",
  genrePath: "/manga-genre",
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
