"use httpclient";

/**
 * ManhuaThai — a Madara-theme site.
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
  id: "to.manhuathai",
  name: "ManhuaThai",
  baseUrl: "https://www.manhuathai.com",
  version: 1.0,
  language: "th",
  rating: ContentRating.SUGGESTIVE,
};

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }
}
