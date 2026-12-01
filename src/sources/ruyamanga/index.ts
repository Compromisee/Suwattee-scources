"use httpclient";

/**
 * Rüya Manga — a Madara-theme site.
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
  id: "to.ruyamanga",
  name: "R\u00fcya Manga",
  baseUrl: "https://www.ruyamanga2.com",
  version: 1.0,
  language: "tr",
  rating: ContentRating.SUGGESTIVE,
};

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }
}
