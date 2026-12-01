"use httpclient";

/**
 * ManhwaTop — ported from Compromisee/Inkget-sources (MIT).
 *
 * Inkget reads this site with a WP-Manga/Madara adapter; here it runs on the
 * MangaThemesia template, whose label-free listing fallback also covers the
 * skins that render covers as CSS backgrounds.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.manhwatop",
  name: "ManhwaTop",
  baseUrl: "https://manhwatop.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  cataloguePath: "/manga/",
  seriesPath: "manga",
  genrePath: "/manga-genre",
  allowImagelessCards: true,
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
