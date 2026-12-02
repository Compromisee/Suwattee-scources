/**
 * Renders docs/index.html the way a browser would and reports what the page
 * built: the phone's home screen, the ticker, the grid, the filters.
 *
 *   node scripts/page-check.mjs
 *
 * jsdom is a dev-only convenience: `npm i --no-save jsdom` before running.
 */
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const html = readFileSync("docs/index.html", "utf8");
const errors = [];
const dom = new JSDOM(html, {
  runScripts: "dangerously",
  pretendToBeVisual: true,
  url: "https://example.github.io/repo/",
});
dom.virtualConsole.on("jsdomError", (error) => errors.push(String(error.message)));

await new Promise((resolve) => setTimeout(resolve, 800));
const { document } = dom.window;

const text = (selector) => document.querySelector(selector)?.textContent?.trim() ?? "";
const count = (selector) => document.querySelectorAll(selector).length;

const report = {
  title: text("#list-name"),
  ticker: count(".hero__ticker-item"),
  stageCaption: text("#stage-caption"),
  chips: count(".stage__chip"),
  phoneTitle: text("#phone-title"),
  phoneHero: text(".phone__hero-title"),
  phoneTiles: count(".phone__tile"),
  phoneRows: count(".phone__row"),
  phoneSections: count(".phone__rail-chip"),
  cards: count(".card"),
  languageShelves: count(".langgroup"),
  filterSelects: count(".select__button"),
  chapterInputs: count("#chapter-min, #chapter-max"),
  cardsTotal: document.querySelectorAll(".card").length,
  stats: count(".stats > *"),
  specRows: count(".spec__list > li"),
  genres: count(".chips .chip"),
  errors,
};

console.log(JSON.stringify(report, null, 2));
const broken =
  errors.length ||
  report.cards === 0 ||
  report.phoneTiles === 0 ||
  report.ticker === 0 ||
  report.languageShelves === 0 ||
  report.filterSelects < 5 ||
  report.chapterInputs !== 2 ||
  report.cardsTotal === 0;
process.exit(broken ? 1 : 0);
