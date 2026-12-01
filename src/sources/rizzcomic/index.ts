"use httpclient";

/**
 * Rizz Comic — a MangaThemesia-theme site.
 *
 * Generated from the shared MangaThemesia template: every behaviour
 * (listing, series page, chapter list, reader) comes from
 * `src/templates/mangathemesia`, so this folder only declares what is site-specific.
 * Verified live: catalogue → series → chapter list → page images.
 */
import { ContentRating, SourceInfo } from "@suwatte/toolchain";

import {
  MangaThemesiaSource,
  mangathemesiaInfo,
  type MangaThemesiaConfig,
} from "../../templates/mangathemesia";

const config: MangaThemesiaConfig = {
  id: "to.rizzcomic",
  name: "Rizz Comic",
  baseUrl: "https://rizzfables.com",
  version: 1.0,
  language: "en",
  rating: ContentRating.SUGGESTIVE,
  genres: [
      { id: "3", title: "Action" },
      { id: "5", title: "Adventure" },
      { id: "9", title: "Cheat" },
      { id: "18", title: "Dungeon" },
      { id: "20", title: "Fantasy" },
      { id: "25", title: "Hero" },
      { id: "33", title: "Magic" },
      { id: "42", title: "Monster" },
      { id: "67", title: "System" },
      { id: "74", title: "Weak To Strong" },
  ],
};

export default class Source extends MangaThemesiaSource {
  static info: SourceInfo = mangathemesiaInfo(config);

  constructor() {
    super(config);
  }
}
