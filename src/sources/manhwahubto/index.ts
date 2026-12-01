"use httpclient";

/**
 * ManhwaHub.to — a Madara-theme site.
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
  id: "to.manhwahubto",
  name: "ManhwaHub.to",
  baseUrl: "https://manhwahub.to",
  version: 1.0,
  language: "en",
  rating: ContentRating.MATURE,
  genres: [
      { id: "drama", title: "Drama" },
      { id: "josei", title: "Josei" },
      { id: "mature", title: "Mature" },
      { id: "mystery", title: "Mystery" },
      { id: "romance", title: "Romance" },
      { id: "smut", title: "Smut" },
      { id: "uncensored", title: "Uncensored" },
  ],
};

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }
}
