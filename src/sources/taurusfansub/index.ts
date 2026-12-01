"use httpclient";

/**
 * Taurus Fansub — a Madara-theme site.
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
  id: "to.taurusfansub",
  name: "Taurus Fansub",
  baseUrl: "https://lectortaurus.com",
  version: 1.0,
  language: "es",
  rating: ContentRating.SUGGESTIVE,
};

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }
}
