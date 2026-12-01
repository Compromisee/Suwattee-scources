import { ContentRating, SourceInfo } from "@suwatte/toolchain";
import { BASE_URL } from "./constants";

export const info: SourceInfo = {
  id: "to.mangapill",
  name: "MangaPill",
  version: 1,
  website: BASE_URL,
  languages: ["en"],
  rating: ContentRating.EVERYONE,
  thumbnail: "mangapill.png",
};
