/**
 * MadaraDex for Suwatte.
 *
 * Written for this repository against the site's own markup and admin-ajax
 * endpoints. Behaviour cross-checked against:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/madaradex
 *   https://github.com/Mantton/SuwatteSources (Madara / TachiDara templates)
 * No code from those projects is copied here.
 */

import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import { BASE_URL } from "./constants";

export const info: SourceInfo = {
  id: "org.madaradex",
  name: "MadaraDex",
  version: 1.0,
  website: BASE_URL,
  languages: ["en"],
  rating: ContentRating.MATURE,
  thumbnail: "madaradex.png",
  minSupportedAppVersion: "7.0.0",
};
