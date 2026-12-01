import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import { WEB_URL } from "./constants";

export const info: SourceInfo = {
  id: "to.kagane",
  name: "Kagane",
  version: 1.0,
  website: WEB_URL,
  languages: ["en"],
  rating: ContentRating.MATURE,
  thumbnail: "kagane.png",
  minSupportedAppVersion: "7.0.0",
};
