"use httpclient";

/**
 * Rùa Hấp Chanh Dây — a Madara-theme site.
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
  id: "to.ruahapchanhday",
  name: "R\u00f9a H\u1ea5p Chanh D\u00e2y",
  baseUrl: "https://ruahapchanhday2.com",
  version: 1.0,
  language: "vi",
  rating: ContentRating.MATURE,
};

export default class Source extends MadaraSource {
  static info: SourceInfo = madaraInfo(config);

  constructor() {
    super(config);
  }
}
