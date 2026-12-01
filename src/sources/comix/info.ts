/**
 * ComiX for Suwatte.
 *
 * Written for this repository against ComiX's server-rendered catalogue.
 * Behaviour cross-checked against the public Tachiyomi/Mihon implementations:
 *   https://github.com/keiyoushi/extensions-source/tree/main/src/en/comix
 *   https://github.com/marbou92/MHExtensions/tree/main/src/all/comixto
 * No code from those projects is copied here; the token-minting and image
 * descrambling they do needs a WebView that can execute the site's own
 * JavaScript, which a Suwatte source cannot. See the README.
 */

import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import { BASE_URL } from "./constants";

export const info: SourceInfo = {
  id: "to.comix",
  name: "ComiX",
  version: 1.0,
  website: BASE_URL,
  languages: ["en"],
  rating: ContentRating.MATURE,
  thumbnail: "comix.png",
  minSupportedAppVersion: "7.0.0",
};
