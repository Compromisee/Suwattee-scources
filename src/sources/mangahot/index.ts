"use httpclient";

/**
 * MangaHot — a Madara-theme site.
 *
 * Generated from the shared Madara template: every behaviour
 * (listing, series page, chapter list, reader) comes from
 * `src/templates/madara`, so this folder only declares what is site-specific.
 * Verified live: catalogue → series → chapter list → page images.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MadaraSource,
  madaraInfo,
  type MadaraConfig,
} from "../../templates/madara";

const config: MadaraConfig = {
  id: "to.mangahot",
  name: "MangaHot",
  baseUrl: "https://mangahot.org",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  genres: [
      { id: "action", title: "Action" },
      { id: "comedy", title: "Comedy" },
      { id: "drama", title: "Drama" },
      { id: "ecchi", title: "Ecchi" },
      { id: "fantasy", title: "Fantasy" },
      { id: "romance", title: "Romance" },
      { id: "slice-of-life", title: "Slice of Life" },
      { id: "supernatural", title: "Supernatural" },
  ],
};

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }
}
