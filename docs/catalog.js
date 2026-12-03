/* Suwatte source-list catalog. Renders the sources the build produced and
   turns every install button into a deep link into the app. */
(function () {
  "use strict";

  var data = window.CATALOG || { sources: [] };
  var allSources = data.sources || [];

  // ------------------------------ deep links ------------------------------

  /**
   * The address Suwatte wants: the *directory* that holds `sources.json`, not the
   * file. The app appends `/sources.json`, `/sources/<path>.stt` and
   * `/assets/<thumbnail>` to whatever is saved, so a list address ending in
   * `sources.json` makes every bundle resolve to `sources.json/sources/…` — which
   * answers with a 404 page, i.e. `Unexpected token '<'`, and no icons.
   */
  function listUrl() {
    var base = data.listUrl || window.location.href.split("#")[0].split("?")[0];
    base = base.replace(/index\.html$/i, "").replace(/sources\.json$/i, "");
    if (!/\/$/.test(base)) base += "/";
    return base;
  }

  /** The JSON file itself, for the footer link and for "open in a browser". */
  function listJsonUrl() {
    return listUrl() + "sources.json";
  }

  function sourceDeepLink(source) {
    return (
      "suwatte://AddSourceFromList?list=" +
      encodeURIComponent(listUrl()) +
      "&source=" +
      encodeURIComponent(source.path || source.id)
    );
  }

  function listDeepLink() {
    return "suwatte://AddSourceList?list=" + encodeURIComponent(listUrl());
  }

  /** Optional https redirect provided by the bundled Cloudflare Worker. */
  function redirectLink(source) {
    if (!data.redirectBase) return null;
    return (
      data.redirectBase.replace(/\/$/, "") + "/add?source=" + encodeURIComponent(source.path || source.id)
    );
  }

  function isApple() {
    return /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  }

  function openApp(url, label) {
    if (window.parent !== window) {
      // Sandboxed previews cannot hand off to iOS; explain instead of failing.
      toast("Open this page in Safari on your iPhone or iPad, then tap again to open Suwatte.");
      return;
    }
    var start = Date.now();
    window.location.href = url;
    setTimeout(function () {
      if (Date.now() - start < 2200 && !document.hidden) {
        toast(
          isApple()
            ? "Suwatte did not open. Make sure the app is installed."
            : label + " needs the Suwatte app on an iPhone or iPad."
        );
      }
    }, 1400);
  }

  function copy(text, message) {
    var done = function () { toast(message); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text); done(); });
      return;
    }
    legacyCopy(text);
    done();
  }

  function legacyCopy(text) {
    try {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    } catch (error) {
      /* Clipboard access can be blocked in a sandboxed frame. */
    }
  }

  // -------------------------------- toast ---------------------------------

  var toastNode = document.getElementById("toast");
  var toastTimer;

  function toast(message) {
    if (!toastNode) return;
    toastNode.textContent = message;
    toastNode.setAttribute("data-show", "true");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastNode.removeAttribute("data-show");
    }, 3200);
  }

  function upstreamShort(url) {
    return String(url || "")
      .replace(/^https?:\/\//, "")
      .replace(/^github\.com\//, "")
      // `repo/tree/main/src/…` reads better as just `repo`
      .replace(/\/tree\/.*$/, "")
      .replace(/\/$/, "");
  }

  function importedCount() {
    return sources.filter(function (source) { return source.status === "imported"; }).length;
  }

  /**
   * The page carries code from more than one project, so the provenance line is
   * explicit: how many sources are imported, from where, and under what licence.
   */

  /** Every distinct upstream project, grouped by URL, with what it contributed. */
  function renderAttributionList() {
    var list = document.getElementById("attribution-list");
    if (!list) return;

    var byUrl = {};
    var entries = [];

    sources.forEach(function (source) {
      (source.attribution || []).forEach(function (credit) {
        var entry = byUrl[credit.url];
        if (!entry) {
          entry = byUrl[credit.url] = {
            url: credit.url,
            // labels read "repo — detail"; keep the shared project name
            label: String(credit.label || "").split(" \u2014 ")[0],
            notes: [],
            sources: []
          };
          entries.push(entry);
        }
        var note = credit.note || "";
        // a label detail that just repeats the source name adds nothing
        if (note && note !== source.name && entry.notes.indexOf(note) === -1) entry.notes.push(note);
        if (entry.sources.indexOf(source.name) === -1) entry.sources.push(source.name);
      });
    });

    entries.sort(function (a, b) {
      return b.sources.length - a.sources.length || a.label.localeCompare(b.label);
    });

    entries.forEach(function (entry) {
      var item = document.createElement("li");
      var link = document.createElement("a");
      link.href = entry.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = entry.label || upstreamShort(entry.url);
      item.appendChild(link);
      if (entry.notes.length) item.appendChild(el("span", "credit-note", " \u2014 " + entry.notes.join("; ")));
      item.appendChild(el("span", "credit-note", " \u00b7 " + entry.sources.join(", ")));
      list.appendChild(item);
    });
  }

  // -------------------------------- state ---------------------------------

  var PAGE = 40;

  /** Which sources this page shows: Compromisee's, and nothing else. */
  function fromCompromisee(source) {
    return (source.attribution || []).some(function (credit) {
      return String(credit.url || "").toLowerCase().indexOf("/compromisee") !== -1 ||
        String(credit.url || "").toLowerCase().indexOf("compromisee/") !== -1;
    });
  }

  var sources = allSources.filter(fromCompromisee);

  var state = {
    query: "",
    type: "all",
    kind: "all",
    status: "all",
    language: "all",
    multi: false,
    sort: "name",
    genres: [],
    adultOnly: false,
    feature: "all",
    chapterMin: "",
    chapterMax: "",
    tagMode: "all",
    tagScope: "all",
    onlyCounted: false,
    adultOnly: false,
    shown: PAGE,
  };

  var elements = {
    grid: document.getElementById("grid"),
    empty: document.getElementById("empty"),
    search: document.getElementById("search"),
    adultToggle: document.getElementById("adult-toggle"),
    results: document.getElementById("results"),
    resultsCount: document.getElementById("results-count"),
    resetAll: document.getElementById("reset-all"),
    moreWrap: document.getElementById("more-wrap"),
    more: document.getElementById("more"),
    moreCount: document.getElementById("more-count"),
    genreChips: document.getElementById("genre-chips"),
    clearGenres: document.getElementById("clear-genres"),
    stats: document.getElementById("stats"),
    listName: document.getElementById("list-name"),
    listSub: document.getElementById("list-sub"),
    generated: document.getElementById("generated"),
    listLink: document.getElementById("list-link"),
    addAll: document.getElementById("add-all"),
    copyList: document.getElementById("copy-list"),
    redirectNote: document.getElementById("redirect-note"),
    specStatus: document.getElementById("spec-status"),
    specStamp: document.getElementById("spec-stamp"),
    asideCount: document.getElementById("aside-count"),
    asidePorted: document.getElementById("aside-ported"),
    asideImported: document.getElementById("aside-imported"),
    footerLeft: document.getElementById("footer-left"),
  };

  /** A tag on a card that is also the genre filter: click to filter by it. */
  function genreTag(genre) {
    var tag = el("button", "tag tag--button", genre);
    tag.type = "button";
    tag.title = "Show only sources tagged " + genre;
    tag.dataset.genre = genre;
    tag.addEventListener("click", function () {
      var key = String(genre).toLowerCase();
      if (state.genres.indexOf(key) === -1) state.genres.push(key);
      renderGenreChips();
      render();
      var chips = document.getElementById("genre-chips");
      if (chips && typeof chips.scrollIntoView === "function") {
        chips.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
    return tag;
  }

  function initialsOf(source) {
    var parts = String(source.name || source.id || "?")
      .replace(/[^A-Za-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  var STATUS_LABELS = {
    live: "Ready to read",
    ported: "Ported",
    imported: "Imported",
    cloudflare: "Needs verification",
    partial: "Partial",
  };

  // ------------------------------- renderers -------------------------------

  var LANGUAGE_NAMES = {
    en: "English", th: "Thai", id: "Indonesian", tr: "Turkish", es: "Spanish",
    pt: "Portuguese", "pt-br": "Portuguese (BR)", ar: "Arabic", fr: "French",
    vi: "Vietnamese", it: "Italian", ja: "Japanese", ko: "Korean", zh: "Chinese",
    ru: "Russian", de: "German", pl: "Polish", uk: "Ukrainian", cs: "Czech",
    all: "Multilingual",
  };

  function languageLabel(code) {
    var key = String(code || "").toLowerCase();
    return LANGUAGE_NAMES[key] || String(code || "").toUpperCase();
  }

  function languagesOf(source) {
    var list = source.languages && source.languages.length ? source.languages : ["en"];
    return list.map(function (code) { return String(code).toLowerCase(); });
  }

  /** "All languages" and "Multi-language" are buckets, not codes. */
  var ALL_LANGUAGES = "all";
  var MULTI_LANGUAGES = "multi";

  function isMulti(source) {
    return languagesOf(source).length > 1;
  }

  /** Every language a source speaks, in the language grouping. */
  function languageGroups() {
    var groups = [];
    allLanguages().forEach(function (entry) {
      groups.push({
        code: entry.code,
        label: entry.label,
        sources: sources.filter(function (source) {
          return languagesOf(source).indexOf(entry.code) !== -1;
        }),
      });
    });

    var multi = sources.filter(isMulti);
    if (multi.length) {
      groups.push({
        code: MULTI_LANGUAGES,
        label: "Multi-language",
        sources: multi,
        bucket: true,
      });
    }
    return groups;
  }

  /** The language a source is filed under, for its card. */
  function primaryLanguage(source) {
    var own = languagesOf(source);
    if (own.length > 1) return MULTI_LANGUAGES;
    return own[0] || "en";
  }

  function groupLabel(code) {
    if (code === ALL_LANGUAGES) return "All languages";
    if (code === MULTI_LANGUAGES) return "Multi-language";
    return languageLabel(code);
  }

  function allLanguages() {
    var counts = {};
    sources.forEach(function (source) {
      languagesOf(source).forEach(function (code) {
        counts[code] = (counts[code] || 0) + 1;
      });
    });
    return Object.keys(counts)
      .sort(function (a, b) {
        return counts[b] - counts[a] || languageLabel(a).localeCompare(languageLabel(b));
      })
      .map(function (code) { return { code: code, count: counts[code], label: languageLabel(code) }; });
  }

  /** Every tag a source carries: genres plus its feature tags, lowercased. */
  function tagsOf(source) {
    return (source.genres || [])
      .concat(source.features || [])
      .map(function (tag) { return String(tag).toLowerCase(); });
  }

  /**
   * How many chapters a source carries, from its captured home preview: the
   * longest chapter count seen in the rows the build read. 0 when the preview
   * has none — the range filter then treats it as "unknown", not as empty.
   */
  function chaptersOf(source) {
    var preview = (data.previews || {})[source.path] || source.preview;
    if (!preview || !preview.feeds) return 0;
    var most = 0;
    preview.feeds.forEach(function (feed) {
      (feed.chapterCounts || []).forEach(function (count) {
        var number = Number(count || 0);
        if (number > most) most = number;
      });
    });
    return most;
  }

  /**
   * The tags on offer. With no scope it is the union of every source's own
   * vocabulary (they are not standardised — each site names its own tags, and
   * the union is what the tag filter can match on). With a scope it is exactly
   * that one source's list, in its own words and its own order, so you can see
   * what a single site actually publishes.
   */
  function allGenres(scope) {
    if (scope && scope !== "all") {
      var only = sources.find(function (source) { return source.path === scope; });
      return only ? (only.genres || []).slice() : [];
    }
    var seen = {};
    var out = [];
    sources.forEach(function (source) {
      (source.genres || []).concat(source.features || []).forEach(function (genre) {
        var key = String(genre).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        out.push(genre);
      });
    });
    out.sort(function (a, b) { return a.localeCompare(b); });
    return out;
  }

  function allTypes() {
    var seen = {};
    var out = [];
    sources.forEach(function (source) {
      (source.types || []).forEach(function (type) {
        if (seen[type]) return;
        seen[type] = true;
        out.push(type);
      });
    });
    return out.sort();
  }

  function isNovel(source) {
    return (source.types || []).indexOf("Novel") !== -1;
  }

  var INKGET_URL = "https://github.com/Compromisee/Inkget-sources";

  /** True when a source carries a credit pointing at Compromisee's Inkget repo. */

  function matches(source) {
    var query = state.query.trim().toLowerCase();
    if (query) {
      var haystack = [source.name, source.website, source.id, source.tagline || "", (source.genres || []).join(" "), (source.types || []).join(" "), languagesOf(source).map(languageLabel).join(" "), source.summary || ""]
        .join(" ")
        .toLowerCase();
      if (haystack.indexOf(query) === -1) return false;
    }
    if (state.type !== "all" && (source.types || []).indexOf(state.type) === -1) return false;
    if (state.language !== "all" && languagesOf(source).indexOf(state.language) === -1) return false;
    if (state.multi && !isMulti(source)) return false;
    if (state.kind === "novel" && !isNovel(source)) return false;
    if (state.kind === "manga" && isNovel(source)) return false;
    if (state.adultOnly && !(source.adult || source.rating === 2)) return false;
    if (state.status !== "all" && source.status !== state.status) return false;
    if (state.feature !== "all" && (source.features || []).indexOf(state.feature) === -1) return false;
    // The chapter range is measured, never guessed: a source whose longest
    // sampled title falls inside the range matches, and so does one with no
    // measurement at all — dropping those would silently hide sources the
    // build simply could not count. `chapter-note` says how many are unmeasured.
    var chapters = chaptersOf(source);
    var min = state.chapterMin === "" ? null : Number(state.chapterMin);
    var max = state.chapterMax === "" ? null : Number(state.chapterMax);
    if (chapters > 0) {
      if (min !== null && chapters < min) return false;
      if (max !== null && chapters > max) return false;
    } else if (state.onlyCounted) {
      return false;
    }
    if (state.genres.length > 0) {
      var tags = tagsOf(source);
      var hit = state.tagMode === "any"
        ? state.genres.some(function (genre) { return tags.indexOf(genre) !== -1; })
        : state.genres.every(function (genre) { return tags.indexOf(genre) !== -1; });
      if (!hit) return false;
    }
    return true;
  }

  function sorted(list) {
    var copy = list.slice();
    if (state.sort === "version") {
      copy.sort(function (a, b) { return (b.version || 0) - (a.version || 0); });
    } else if (state.sort === "genres") {
      copy.sort(function (a, b) { return (b.genres || []).length - (a.genres || []).length; });
    } else if (state.sort === "language") {
      copy.sort(function (a, b) {
        var left = languageLabel(languagesOf(a)[0]);
        var right = languageLabel(languagesOf(b)[0]);
        return left.localeCompare(right) || a.name.localeCompare(b.name);
      });
    } else {
      copy.sort(function (a, b) { return a.name.localeCompare(b.name); });
    }
    return copy;
  }

  function hostOf(source) {
    try {
      return new URL(source.website).host;
    } catch (error) {
      return source.website || "";
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function logoNode(source) {
    var box = el("span", "card__logo");
    if (source.logoData) {
      // The real mark the site publishes, normalised to a 128px square.
      var thumb = el("img", "card__thumb");
      thumb.src = source.logoData;
      thumb.alt = source.name + " logo";
      thumb.loading = "lazy";
      thumb.decoding = "async";
      thumb.width = 40;
      thumb.height = 40;
      box.appendChild(thumb);
      return box;
    }
    // A handful of sites publish no icon at all; a monogram is honest about it.
    box.className = "card__logo card__logo--mono";
    box.textContent = initialsOf(source);
    box.title = "This site publishes no logo — showing initials";
    return box;
  }

  function card(source, index) {
    var wrapper = el("article", "card");
    wrapper.dataset.open = "false";

    var row = el("div", "card__row");
    row.appendChild(el("span", "card__index", ("0" + (index + 1)).slice(-2)));

    var identity = el("div", "card__id");
    identity.appendChild(logoNode(source));

    var headings = el("div", "card__headings");
    headings.appendChild(el("h3", "card__name", source.name));

    var site = el("a", "card__site");
    site.appendChild(document.createTextNode(hostOf(source)));
    site.appendChild(el("span", "card__version", "v" + Number(source.version).toFixed(1)));
    site.href = source.website;
    site.target = "_blank";
    site.rel = "noopener noreferrer";
    headings.appendChild(site);

    var upstream = (source.attribution || [])[0];
    if (source.status === "imported" && upstream) {
      var upstreamLink = el("a", "card__upstream");
      upstreamLink.href = upstream.url;
      upstreamLink.target = "_blank";
      upstreamLink.rel = "noopener noreferrer";
      upstreamLink.title = "Upstream repository";
      upstreamLink.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
      upstreamLink.appendChild(document.createTextNode(upstreamShort(upstream.url)));
      headings.appendChild(upstreamLink);
    }
    identity.appendChild(headings);

    // Status and rating sit on their own row so long names never push them out.
    var badges = el("div", "card__badges");
    badges.appendChild(
      el("span", "badge badge--" + (source.status || "partial"), STATUS_LABELS[source.status] || "Source")
    );
    if (source.adult || source.rating === 2) {
      var adult = el("span", "badge badge--adult", "18+");
      adult.title = "Mature content source";
      badges.appendChild(adult);
    }

    var note = el("p", "card__note", source.summary || source.statusNote || "");

    // Facts the build measured, not claims: how many chapters the source
    // answered for its top titles, and how many tags it publishes.
    var facts = el("div", "card__facts");
    var chapterCount = chaptersOf(source);
    if (chapterCount > 0) {
      facts.appendChild(el("span", "card__fact mono", chapterCount + " chapters read"));
    }
    if ((source.genres || []).length) {
      facts.appendChild(el("span", "card__fact mono", (source.genres || []).length + " tags"));
    }
    if ((source.features || []).length) {
      facts.appendChild(el("span", "card__fact mono", (source.features || []).length + " capabilities"));
    }
    if (facts.children.length) wrapper.appendChild(facts);

    var tags = el("div", "card__tags");
    if (!isNovel(source)) {
      (source.types || []).forEach(function (type) { tags.appendChild(el("span", "tag tag--type", type)); });
    }
    languagesOf(source).slice(0, 2).forEach(function (code) {
      tags.appendChild(el("span", "tag tag--lang", code === "pt-br" ? "pt-BR" : code));
    });
    if ((source.genres || []).length) {
      // Every genre is a button: tapping one filters the listing, so the tags on
      // a card double as the filter control for the vocabulary it publishes.
      var vocabulary = (source.genres || []).concat([]);
      var shown = wrapper.dataset.tags === "all" ? vocabulary.length : Math.min(4, vocabulary.length);
      vocabulary.slice(0, shown).forEach(function (genre) {
        tags.appendChild(genreTag(genre));
      });
      var rest = source.genres.length - shown;
      if (rest > 0) {
        var moreTags = el("button", "tag tag--muted tag--button", "+" + rest + " more");
        moreTags.type = "button";
        moreTags.title = "Show every genre this source publishes";
        moreTags.addEventListener("click", function () {
          wrapper.dataset.tags = "all";
          tags.innerHTML = "";
          source.genres.forEach(function (genre) { tags.appendChild(genreTag(genre)); });
        });
        tags.appendChild(moreTags);
      }
    } else if (!(source.types || []).length) {
      tags.appendChild(el("span", "tag tag--muted", source.genresNote || "Genres load with search"));
    }

    var actions = el("div", "card__actions");
    var install = el("button", "btn btn--install", "Add");
    install.type = "button";
    install.title = "Add " + source.name + " to Suwatte";
    install.addEventListener("click", function () {
      openApp(sourceDeepLink(source), "Installing " + source.name);
    });

    var detailsButton = el("button", "btn btn--icon");
    detailsButton.type = "button";
    detailsButton.title = "Details";
    detailsButton.setAttribute("aria-label", "Show details for " + source.name);
    detailsButton.setAttribute("aria-expanded", "false");
    detailsButton.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 10v6M12 7.2v.2"/></svg>';
    detailsButton.addEventListener("click", function () {
      var open = wrapper.dataset.open === "true";
      wrapper.dataset.open = open ? "false" : "true";
      detailsButton.setAttribute("aria-expanded", open ? "false" : "true");
    });

    actions.appendChild(install);
    actions.appendChild(detailsButton);

    row.appendChild(identity);
    row.appendChild(note);
    row.appendChild(tags);
    row.appendChild(badges);
    row.appendChild(actions);

    // ---- expanded panel: about + provenance, features + install, genres ----
    var details = el("div", "card__details");

    var about = el("div", "card__col");
    about.appendChild(el("h4", "", "About"));
    about.appendChild(el("p", "", source.summary || source.statusNote || ""));
    if (source.statusNote && source.summary) about.appendChild(el("p", "", source.statusNote));
    about.appendChild(el("h4", "", "Based on"));
    if ((source.attribution || []).length) {
      var creditList = el("ul", "credits");
      source.attribution.forEach(function (credit) {
        var item = document.createElement("li");
        var link = document.createElement("a");
        link.href = credit.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = credit.label;
        item.appendChild(link);
        if (credit.note) item.appendChild(el("span", "credit-note", " — " + credit.note));
        creditList.appendChild(item);
      });
      about.appendChild(creditList);
    } else {
      about.appendChild(el("p", "", "Written for this repository."));
    }
    if (source.cloudflare) {
      about.appendChild(el("h4", "", "Cloudflare"));
      about.appendChild(el("p", "", source.cloudflare));
    }
    details.appendChild(about);

    var featureCol = el("div", "card__col");
    featureCol.appendChild(el("h4", "", "Features"));
    if ((source.features || []).length) {
      var featureWrap = el("div", "card__meta");
      source.features.forEach(function (feature) { featureWrap.appendChild(el("span", "tag", feature)); });
      featureCol.appendChild(featureWrap);
    } else {
      featureCol.appendChild(el("p", "", "Search, chapters and the reader."));
    }

    featureCol.appendChild(el("h4", "", "Install link"));
    var dl = el("dl");
    dl.appendChild(el("dt", "", "id"));
    dl.appendChild(el("dd", "", source.id));
    dl.appendChild(el("dt", "", "path"));
    dl.appendChild(el("dd", "", source.path || source.id));
    if (source.bundle) {
      dl.appendChild(el("dt", "", "bundle"));
      dl.appendChild(el("dd", "", source.bundle));
    }
    dl.appendChild(el("dt", "", "languages"));
    dl.appendChild(el("dd", "", (source.languages || []).join(", ") || "—"));
    featureCol.appendChild(dl);

    var linkRow = el("div", "card__actions");
    var copyDeep = el("button", "btn btn--ghost", "Copy deep link");
    copyDeep.type = "button";
    copyDeep.style.height = "32px";
    copyDeep.style.fontSize = "11px";
    copyDeep.addEventListener("click", function () {
      copy(sourceDeepLink(source), "Install link copied.");
    });
    linkRow.appendChild(copyDeep);

    var redirect = redirectLink(source);
    if (redirect) {
      var copyRedirect = el("button", "btn btn--ghost", "Copy https");
      copyRedirect.type = "button";
      copyRedirect.style.height = "32px";
      copyRedirect.style.fontSize = "11px";
      copyRedirect.addEventListener("click", function () {
        copy(redirect, "Cloudflare redirect link copied.");
      });
      linkRow.appendChild(copyRedirect);
    }
    featureCol.appendChild(linkRow);
    details.appendChild(featureCol);

    var genreCol = el("div", "card__col card__col--genres");
    if ((source.genres || []).length) {
      genreCol.appendChild(el("h4", "", "Genres (" + source.genres.length + ")"));
      var genreWrap = el("div", "card__meta");
      source.genres.forEach(function (genre) { genreWrap.appendChild(genreTag(genre)); });
      genreCol.appendChild(genreWrap);
    } else {
      genreCol.appendChild(el("h4", "", "Genres"));
      genreCol.appendChild(
        el("p", "", source.genresNote || "This source reads its genres from the site at search time, so none are listed up front.")
      );
    }
    details.appendChild(genreCol);

    wrapper.appendChild(row);
    wrapper.appendChild(details);
    return wrapper;
  }

  /** The listing, filed by language: a heading per language, then its sources. */
  var SHELF = 12;
  var expandedShelves = {};

  function groupedBoard(visible) {
    var board = document.createDocumentFragment();
    var index = 0;
    var single = state.language !== "all" || state.multi;

    languageGroups().forEach(function (group) {
      var members = group.sources.filter(function (source) {
        return visible.indexOf(source) !== -1;
      });
      if (!members.length) return;
      var limit = single ? state.shown : expandedShelves[group.code] ? members.length : SHELF;
      var shownHere = members.slice(0, limit);

      var section = el("section", "langgroup");
      section.dataset.lang = group.code;
      section.setAttribute("aria-label", group.label + " sources");

      var head = el("div", "langgroup__head");
      head.appendChild(el("h2", "langgroup__title", group.label));
      head.appendChild(el("span", "langgroup__count mono", members.length + (members.length === 1 ? " source" : " sources")));
      if (group.bucket) head.appendChild(el("span", "langgroup__tag mono", "group"));
      head.appendChild(el("span", "langgroup__fill", ""));
      // A filter button, not just a heading: tapping a language narrows to it.
      var only = el("button", "link mono langgroup__only", "Only these");
      only.type = "button";
      only.addEventListener("click", function () {
        expandedShelves = {};
        if (group.code === MULTI_LANGUAGES) {
          state.multi = !state.multi;
                render();
          return;
        }
        var next = group.code === ALL_LANGUAGES ? "all" : group.code;
        selects.language.set(next);
        state.language = next;
                render();
      });
      head.appendChild(only);
      section.appendChild(head);

      var grid = el("div", "grid");
      shownHere.forEach(function (source) {
        grid.appendChild(card(source, index++));
      });
      section.appendChild(grid);

      // Each shelf carries its own folding, so a big language never starves the
      // ones below it. Filtering to one language hands that back to "Load more".
      var hiddenHere = members.length - shownHere.length;
      if (hiddenHere > 0 && !single) {
        var reveal = el("button", "langgroup__fold link mono", "Show " + hiddenHere + " more " + group.label + " source" + (hiddenHere === 1 ? "" : "s"));
        reveal.type = "button";
        reveal.addEventListener("click", function () {
          expandedShelves[group.code] = true;
          render(false);
        });
        section.appendChild(reveal);
      }
      board.appendChild(section);
    });
    return board;
  }

  function render(resetWindow) {
    if (resetWindow !== false) state.shown = PAGE;

    var visible = sorted(sources.filter(matches));

    elements.grid.innerHTML = "";
    elements.grid.appendChild(groupedBoard(visible));
    var shownNow = elements.grid.querySelectorAll(".card").length;

    if (elements.resultsCount) {
      var noun = visible.length === 1 ? "source" : "sources";
      var text;
      if (visible.length === sources.length) {
        text = "All " + visible.length + " " + noun + " in " + languageGroups().length + " language shelves";
      } else {
        text = "Showing " + Math.min(shownNow, visible.length) + " of " + visible.length +
          " matching " + noun + " \u00b7 " + sources.length + " total";
      }
      elements.resultsCount.innerHTML = text.replace(/(\d+)/g, "<b>$1</b>");
    }

    if (elements.resetAll) {
      elements.resetAll.hidden = !isFiltered();
    }

    if (elements.moreWrap) {
      var remaining = visible.length - shownNow;
      elements.moreWrap.hidden = remaining <= 0;
      if (remaining > 0) {
        elements.more.textContent = "Load " + Math.min(PAGE, remaining) + " more";
        elements.moreCount.textContent = remaining + " still folded away";
      }
    }
  }

  function isFiltered() {
    return Boolean(
      state.query.trim() ||
        state.type !== "all" ||
        state.kind !== "all" ||
        state.status !== "all" ||
        state.language !== "all" ||
        state.multi ||
        state.feature !== "all" ||
        state.chapterMin !== "" ||
        state.chapterMax !== "" ||
        state.genres.length ||
        state.adultOnly
    );
  }

  var showAllGenres = false;

  function renderGenreChips(filter) {
    elements.genreChips.innerHTML = "";
    var needle = String(filter || "").trim().toLowerCase();
    var genres = allGenres(state.tagScope).filter(function (genre) {
      return !needle || genre.toLowerCase().indexOf(needle) !== -1;
    });
    var visible = showAllGenres || needle || state.tagScope !== "all" ? genres : genres.slice(0, 22);
    visible.forEach(function (genre) {
      var chip = el("button", "chip", genre);
      chip.type = "button";
      chip.setAttribute("aria-pressed", state.genres.indexOf(genre.toLowerCase()) !== -1 ? "true" : "false");
      chip.addEventListener("click", function () {
        var key = genre.toLowerCase();
        var index = state.genres.indexOf(key);
        if (index === -1) state.genres.push(key);
        else state.genres.splice(index, 1);
        chip.setAttribute("aria-pressed", index === -1 ? "true" : "false");
        elements.clearGenres.hidden = state.genres.length === 0;
        render();
      });
      elements.genreChips.appendChild(chip);
    });

    if (genres.length > 22 && state.tagScope === "all") {
      var more = el(
        "button",
        "chip chip--more",
        showAllGenres ? "Show fewer" : "Show all " + genres.length
      );
      more.type = "button";
      more.addEventListener("click", function () {
        showAllGenres = !showAllGenres;
        renderGenreChips();
      });
      elements.genreChips.appendChild(more);
    }
  }


  /**
   * The coverage ribbon: one solid segment per language, sized by how many
   * sources publish in it. Clicking a segment is the same as picking that
   * language in the dropdown — the picture is also a control.
   */


  /**
   * The conformance gate (scripts/conformance.ts) writes its verdict next to the
   * catalog. The page repeats it instead of claiming compliance by hand: each
   * row of the spec list is a rule the build checks, linked to its doc.
   */
  function renderSpec() {
    var gate = data.conformance;
    var states = document.querySelectorAll(".spec__state");

    if (!gate) {
      if (elements.specStatus) elements.specStatus.textContent = "spec gate not run";
      Array.prototype.forEach.call(states, function (node) {
        node.textContent = "not run";
        node.dataset.fail = "true";
      });
      return;
    }

    var failedRules = {};
    (gate.findings || []).forEach(function (finding) {
      if (finding.level !== "error") return;
      var rule = finding.rule;
      var key = rule === "list-format" || rule === "artifact" ? "list" : rule;
      failedRules[key] = (failedRules[key] || 0) + 1;
    });

    var checks = {
      delegate: "delegate",
      directive: "directive",
      capabilities: "capabilities",
      cloudflare: "cloudflare",
      list: "list",
      badges: "badges",
      // Not a conformance rule: this one is measured here, from the previews the
      // build captured by calling each source's own home page.
      home: "home",
    };

    var homeFeeds = sources.filter(function (source) {
      var preview = previewOf(source);
      return preview && (preview.feeds || []).some(function (feed) {
        return (feed.items || []).length > 0;
      });
    }).length;

    Array.prototype.forEach.call(states, function (node) {
      if (node.dataset.check === "home") {
        node.dataset.fail = "partial";
        node.textContent = homeFeeds + " / " + sources.length + " answer now";
        return;
      }
      var key = checks[node.dataset.check] || node.dataset.check;
      var failures = failedRules[key] || 0;
      node.dataset.fail = failures > 0 ? "true" : "false";
      node.textContent = failures === 0 ? "passes · " + gate.sources : failures + " fail";
    });

    var total = (gate.errors || 0) + (gate.warnings || 0);
    if (elements.specStatus) {
      elements.specStatus.dataset.fail = total > 0 ? "true" : "false";
      elements.specStatus.textContent =
        "spec " + (gate.errors === 0 ? "\u2713 " + gate.sources + " sources" : "\u2715 " + gate.errors + " errors");
    }
    if (elements.specStamp) {
      var badges = gate.badgeTally || {};
      var badgeText = Object.keys(badges)
        .map(function (key) { return key + " " + badges[key]; })
        .join(" \u00b7 ");
      elements.specStamp.textContent =
        "checked " + String(gate.checkedAt || "").slice(0, 10) + (badgeText ? " \u00b7 " + badgeText : "");
    }
  }

  function countStatus(status) {
    return sources.filter(function (source) { return source.status === status; }).length;
  }

  // ---------------------------- custom dropdowns ---------------------------

  /**
   * A listbox the page owns: a button, a panel, roving selection and the
   * keyboard contract a native <select> gives you (arrows, Home/End, Enter,
   * Escape, Tab, type-ahead). Native selects cannot be styled to match the
   * hairline editorial type, which is why this exists.
   */
  function createSelect(mount, options) {
    var uid = "listbox-" + options.key;

    var button = el("button", "select__button");
    button.type = "button";
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", uid);

    var value = el("span", "select__value");
    button.appendChild(value);
    var chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    chevron.setAttribute("viewBox", "0 0 10 6");
    chevron.setAttribute("aria-hidden", "true");
    chevron.setAttribute("class", "select__chevron");
    chevron.innerHTML = '<path d="M1 1l4 4 4-4"/>';
    button.appendChild(chevron);

    var menu = el("ul", "select__menu");
    menu.id = uid;
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", options.label);
    menu.hidden = true;

    var wrap = el("div", "select");
    wrap.appendChild(button);

    var label = el("span", "label", options.label);
    mount.appendChild(label);
    mount.appendChild(wrap);
    wrap.appendChild(menu);

    var current = options.value;
    var activeIndex = 0;
    var items = [];

    function optionNodes() {
      return options.items.map(function (item, index) {
        var node = el("li", "select__option");
        node.setAttribute("role", "option");
        node.dataset.value = item.value;
        node.appendChild(el("span", "select__option-label", item.label));
        if (item.count !== undefined) node.appendChild(el("span", "select__count", String(item.count)));
        if (item.value === current) node.setAttribute("aria-selected", "true");
        node.addEventListener("mousedown", function (event) {
          event.preventDefault();
          choose(index);
        });
        node.addEventListener("mousemove", function () {
          setActive(index, false);
        });
        return node;
      });
    }

    function paint() {
      var item = options.items.find(function (entry) { return entry.value === current; }) ||
        options.items[0];
      value.textContent = item ? item.label : "";
      wrap.classList.toggle("select--active", current !== options.items[0].value);
      items = optionNodes();
      menu.innerHTML = "";
      items.forEach(function (node) { menu.appendChild(node); });
    }

    function setActive(index, scroll) {
      activeIndex = Math.max(0, Math.min(options.items.length - 1, index));
      items.forEach(function (node, i) {
        node.dataset.active = i === activeIndex ? "true" : "false";
      });
      button.setAttribute("aria-activedescendant", items[activeIndex].id || "");
      if (scroll && items[activeIndex].scrollIntoView) {
        items[activeIndex].scrollIntoView({ block: "nearest" });
      }
    }

    function open() {
      closeAll();
      openSelect = api;
      menu.hidden = false;
      wrap.dataset.open = "true";
      button.setAttribute("aria-expanded", "true");
      var index = options.items.findIndex(function (entry) { return entry.value === current; });
      setActive(index === -1 ? 0 : index, true);
    }

    function close() {
      menu.hidden = true;
      delete wrap.dataset.open;
      button.setAttribute("aria-expanded", "false");
      button.removeAttribute("aria-activedescendant");
      if (openSelect === api) openSelect = null;
    }

    function choose(index) {
      var item = options.items[index];
      if (!item) return;
      current = item.value;
      paint();
      close();
      button.focus();
      options.onChange(item.value);
    }

    function isOpen() {
      return menu.hidden === false;
    }

    var typeAhead = "";

    button.addEventListener("click", function () {
      if (isOpen()) close();
      else open();
    });

    button.addEventListener("keydown", function (event) {
      var key = event.key;
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " " || key === "Home" || key === "End") {
        event.preventDefault();
        if (!isOpen()) open();
        if (key === "ArrowDown") setActive(activeIndex + 1, true);
        else if (key === "ArrowUp") setActive(activeIndex - 1, true);
        else if (key === "Home") setActive(0, true);
        else if (key === "End") setActive(options.items.length - 1, true);
        else choose(activeIndex);
        return;
      }
      if (key === "Escape") {
        close();
        return;
      }
      if (key === "Tab") {
        close();
        return;
      }
      if (key.length === 1 && /\S/.test(key)) {
        typeAhead += key.toLowerCase();
        var matchIndex = options.items.findIndex(function (entry) {
          return String(entry.label).toLowerCase().indexOf(typeAhead) === 0;
        });
        if (matchIndex !== -1) {
          if (!isOpen()) open();
          setActive(matchIndex, true);
        }
        clearTimeout(typeAheadTimer);
        typeAheadTimer = setTimeout(function () { typeAhead = ""; }, 600);
      }
    });

    var typeAheadTimer;

    var api = {
      key: options.key,
      close: close,
      refresh: function (items) {
        options.items = items;
        paint();
      },
      set: function (next) {
        current = next;
        paint();
      },
    };

    paint();
    return api;
  }

  var openSelect = null;
  var selects = {};

  function closeAll() {
    if (openSelect) openSelect.close();
  }

  document.addEventListener("mousedown", function (event) {
    if (!openSelect) return;
    var root = event.target.closest ? event.target.closest(".field") : null;
    if (!root || !root.querySelector(".select")) closeAll();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeAll();
  });

  function buildSelects() {
    var statusItems = Object.keys(STATUS_LABELS).map(function (key) {
      return { value: key, label: STATUS_LABELS[key], count: countStatus(key) };
    });

    selects.status = createSelect(document.querySelector('[data-select-mount="status"]'), {
      key: "status",
      label: "Status",
      value: "all",
      items: [{ value: "all", label: "Any status", count: sources.length }].concat(statusItems),
      onChange: function (value) {
        state.status = value;
        render();
      },
    });

    selects.kind = createSelect(document.querySelector('[data-select-mount="kind"]'), {
      key: "kind",
      label: "Kind",
      value: "all",
      items: [
        { value: "all", label: "Everything", count: sources.length },
        { value: "manga", label: "Manga / comics", count: sources.filter(function (s) { return !isNovel(s); }).length },
        { value: "novel", label: "Novels", count: sources.filter(isNovel).length },
      ],
      onChange: function (value) {
        state.kind = value;
        render();
      },
    });

    var typeCounts = {};
    sources.forEach(function (source) {
      (source.types || []).forEach(function (type) {
        typeCounts[type] = (typeCounts[type] || 0) + 1;
      });
    });
    selects.type = createSelect(document.querySelector('[data-select-mount="type"]'), {
      key: "type",
      label: "Type",
      value: "all",
      items: [{ value: "all", label: "All types", count: sources.length }].concat(
        Object.keys(typeCounts).sort().map(function (type) {
          return { value: type, label: type, count: typeCounts[type] };
        })
      ),
      onChange: function (value) {
        state.type = value;
        render();
      },
    });

    var featureCounts = {};
    sources.forEach(function (source) {
      (source.features || []).forEach(function (feature) {
        featureCounts[feature] = (featureCounts[feature] || 0) + 1;
      });
    });
    selects.feature = createSelect(document.querySelector('[data-select-mount="feature"]'), {
      key: "feature",
      label: "Feature",
      value: "all",
      items: [{ value: "all", label: "Any feature", count: sources.length }].concat(
        Object.keys(featureCounts).sort().map(function (feature) {
          return { value: feature, label: feature, count: featureCounts[feature] };
        })
      ),
      onChange: function (value) {
        state.feature = value;
        render();
      },
    });

    selects.language = createSelect(document.querySelector('[data-select-mount="language"]'), {
      key: "language",
      label: "Language",
      value: "all",
      items: [{ value: "all", label: "All languages", count: sources.length }].concat(
        allLanguages().map(function (entry) {
          return { value: entry.code, label: entry.label, count: entry.count };
        })
      ),
      onChange: function (value) {
        state.language = value;
            render();
      },
    });

    selects.sort = createSelect(document.querySelector('[data-select-mount="sort"]'), {
      key: "sort",
      label: "Sort",
      value: "name",
      items: [
        { value: "name", label: "Name A–Z" },
        { value: "version", label: "Newest version" },
        { value: "genres", label: "Most genres" },
        { value: "language", label: "Language" },
      ],
      onChange: function (value) {
        state.sort = value;
        render();
      },
    });
  }

  // -------------------------------- wiring --------------------------------

  /* ── the live home screen ────────────────────────────────────────────────
     What the phone shows is not a mock-up: it is the source's own
     `getHomePage()` answer, captured at build time into
     `sources/<slug>.json` and shipped in window.CATALOG.previews. */

  var STYLES = {
    HIGHLIGHT: "highlight",
    GRID: "grid",
    DETAIL_HORIZONTAL: "detail",
    LIST: "list",
    GALLERY: "gallery",
  };

  function previewOf(source) {
    var all = data.previews || {};
    return all[source.path] || all[source.sourceId] || (source && source.preview) || null;
  }

  /** Sources worth putting in the phone: ones with real rows in a preview. */
  function stageSources() {
    return sources
      .filter(function (source) {
        var preview = previewOf(source);
        return preview && (preview.feeds || []).some(function (feed) {
          return (feed.items || []).length > 0;
        });
      })
      .sort(function (a, b) {
        // Composed pages first: those are the ones with section styles to show.
        var ranked = function (source) {
          var preview = previewOf(source) || {};
          var hasSections = (preview.feeds || []).some(function (feed) {
            return (feed.sections || []).length > 0;
          });
          var order = { live: 0, imported: 1, partial: 2, offline: 3 };
          return (hasSections ? 0 : 10) + (order[source.status] || 3);
        };
        return ranked(a) - ranked(b) || a.name.localeCompare(b.name);
      });
  }

  function stagePickRow(source) {
    var button = el("button", "stage__chip");
    button.type = "button";
    button.setAttribute("role", "tab");
    button.dataset.slug = source.path;
    button.appendChild(logoNode(source));
    button.appendChild(el("span", "stage__chip-name", source.name));
    button.addEventListener("click", function () {
      paintPhone(source);
    });
    return button;
  }

  /** Draw one source's captured home screen inside the phone. */
  function paintPhone(source) {
    var preview = previewOf(source);
    var body = document.getElementById("phone-body");
    var title = document.getElementById("phone-title");
    var caption = document.getElementById("phone-caption");
    if (!body || !preview) return;

    body.innerHTML = "";
    var feed = (preview.feeds || []).find(function (entry) {
      return (entry.items || []).length > 0;
    });
    if (!feed) {
      body.appendChild(el("p", "phone__empty mono", "This source has no home feed right now."));
      return;
    }

    if (title) title.textContent = feed.title || "Home";

    // Section titles the source declares, as the app would render them.
    var declared = (preview.feeds || []).reduce(function (list, entry) {
      return entry.sections ? list.concat(entry.sections) : list;
    }, []);
    if (declared.length) {
      var rail = el("div", "phone__rail");
      rail.appendChild(el("span", "phone__rail-head mono", "SECTIONS"));
      declared.slice(0, 4).forEach(function (name, index) {
        var chip = el("span", "phone__rail-chip mono");
        chip.appendChild(document.createTextNode(name));
        chip.dataset.style = Object.keys(STYLES)[index % 5];
        rail.appendChild(chip);
      });
      body.appendChild(rail);
    }

    // The rows. First block is the HIGHLIGHT section: one tall card, then a
    // grid, then a list — the same progression the real page uses.
    var items = feed.items || [];
    var hero = el("div", "phone__hero");
    if (items[0]) {
      hero.appendChild(el("div", "phone__hero-art"));
      var heroText = el("div", "phone__hero-text");
      heroText.appendChild(el("span", "phone__kicker mono", source.name));
      heroText.appendChild(el("strong", "phone__hero-title", items[0].title));
      hero.appendChild(heroText);
    }
    body.appendChild(hero);

    var grid = el("div", "phone__grid");
    items.slice(1, 5).forEach(function (item) {
      var tile = el("div", "phone__tile");
      tile.appendChild(el("div", "phone__tile-art"));
      tile.appendChild(el("span", "phone__tile-title", item.title));
      grid.appendChild(tile);
    });
    if (grid.children.length) body.appendChild(grid);

    var list = el("div", "phone__list");
    items.slice(5, 8).forEach(function (item, index) {
      var row = el("div", "phone__row");
      row.appendChild(el("span", "phone__row-index mono", "0" + (index + 1)));
      row.appendChild(el("span", "phone__row-title", item.title));
      list.appendChild(row);
    });
    if (list.children.length) body.appendChild(list);

    if (caption) {
      caption.innerHTML =
        "<code>getHomePage()</code> from <strong>" + source.name + "</strong> — " +
        items.length + " row(s) captured over HTTP during the build.";
    }

    Array.prototype.forEach.call(document.querySelectorAll(".stage__chip"), function (chip) {
      chip.setAttribute("aria-selected", chip.dataset.slug === source.path ? "true" : "false");
    });
    body.classList.remove("phone__body--enter");
    void body.offsetWidth;
    body.classList.add("phone__body--enter");
  }

  /** A hairline ticker of real source names under the headline. */
  function renderTicker() {
    var track = document.getElementById("hero-ticker");
    if (!track) return;
    var names = stageSources().slice(0, 24).map(function (source) {
      return source.name;
    });
    if (!names.length) {
      names = sources.slice(0, 24).map(function (source) {
        return source.name;
      });
    }
    var run = names.concat(names);
    run.forEach(function (name) {
      track.appendChild(el("span", "hero__ticker-item", name));
    });
    if (track.parentNode) track.parentNode.style.setProperty("--ticker-count", names.length);
  }

  /** The "All languages" chip behaves like a reset, not like a shelf. */
  function allLanguagesGroup() {
    return { code: ALL_LANGUAGES, label: "All languages", sources: sources.slice(), bucket: true };
  }

  /** One chip per language shelf: the fastest way to jump between groups. */

  /** The per-language lists, with the address to save for each. */

  function renderStage() {
    var pick = document.getElementById("stage-pick");
    var caption = document.getElementById("stage-caption");
    var able = stageSources();
    var withPreview = Object.keys(data.previews || {}).length;
    if (caption) {
      caption.textContent =
        able.length + "/" + sources.length + " sources answered their home feed in this build";
    }
    if (!pick) return;
    pick.innerHTML = "";
    able.slice(0, 10).forEach(function (source) {
      pick.appendChild(stagePickRow(source));
    });
    if (able.length) paintPhone(able[0]);
  }

  function init() {
    elements.listName.textContent = data.listName || "Suwatte Source List";
    document.title = (data.listName || "Suwatte Source List") + " · Suwatte";
    if (data.generatedAt) {
      var date = new Date(data.generatedAt);
      elements.generated.textContent = "BUILT " + date.toISOString().slice(0, 10);
    }
    elements.listLink.href = "./sources.json";
    elements.listLink.textContent = "sources.json";
    elements.listLink.textContent = "sources.json";
    if (data.redirectBase) elements.redirectNote.hidden = false;

    if (elements.asideCount) elements.asideCount.textContent = sources.length;
    if (elements.asidePorted) elements.asidePorted.textContent = countStatus("ported");
    if (elements.asideImported) elements.asideImported.textContent = importedCount();
    if (elements.footerLeft) {
      elements.footerLeft.textContent =
        (data.listName || "Source list") + " \u2014 static page, no tracking";
    }

    buildSelects();
    renderAttributionList();
    renderGenreChips();
    renderSpec();
    renderTicker();
    renderStage();
    render();

    elements.search.addEventListener("input", function (event) {
      state.query = event.target.value || "";
      render();
    });

    // "/" focuses search, Escape clears it: the page is a catalogue, and the
    // keyboard is the fastest filter there is.
    document.addEventListener("keydown", function (event) {
      if (event.key === "/" && document.activeElement !== elements.search) {
        var tag = document.activeElement && document.activeElement.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        event.preventDefault();
        elements.search.focus();
      }
      if (event.key === "Escape" && document.activeElement === elements.search) {
        state.query = "";
        elements.search.value = "";
        render();
      }
    });

    // Chapter range.
    var chapterMin = document.getElementById("chapter-min");
    var chapterMax = document.getElementById("chapter-max");
    var chapterNote = document.getElementById("chapter-note");
    var chapterOnly = document.getElementById("chapter-only");
    function readRange() {
      state.chapterMin = chapterMin && chapterMin.value !== "" ? chapterMin.value : "";
      state.chapterMax = chapterMax && chapterMax.value !== "" ? chapterMax.value : "";
      state.onlyCounted = Boolean(chapterOnly && chapterOnly.checked);
      if (chapterNote) {
        var measured = sources.filter(function (source) { return chaptersOf(source) > 0; });
        var known = measured.length;
        var ranged = state.chapterMin !== "" || state.chapterMax !== "";
        if (!ranged && !state.onlyCounted) {
          chapterNote.textContent = known + " of " + sources.length + " report a chapter count";
        } else {
          var low = state.chapterMin === "" ? 0 : Number(state.chapterMin);
          var high = state.chapterMax === "" ? Infinity : Number(state.chapterMax);
          var inside = measured.filter(function (source) {
            var count = chaptersOf(source);
            return count >= low && count <= high;
          }).length;
          var range =
            high === Infinity
              ? "\u2265 " + low
              : low === 0
                ? "\u2264 " + high
                : low + "\u2013" + high;
          chapterNote.textContent =
            inside +
            " of " +
            known +
            " counted sources report " +
            range +
            (state.onlyCounted ? "" : " \u00b7 " + (sources.length - known) + " uncounted stay visible");
        }
      }
      render();
    }
    if (chapterMin) chapterMin.addEventListener("input", readRange);
    if (chapterMax) chapterMax.addEventListener("input", readRange);
    if (chapterOnly) chapterOnly.addEventListener("change", readRange);
    readRange();

    // Tag match mode: all (AND) or any (OR) — the repo's own search does AND.
    var tagMode = document.getElementById("tag-mode");
    var tagModeNote = document.getElementById("tag-mode-note");
    function paintTagMode() {
      if (tagMode) tagMode.textContent = "Match: " + (state.tagMode === "any" ? "any" : "all");
      if (tagModeNote) {
        tagModeNote.textContent =
          state.genres.length > 0
            ? state.genres.length + " selected \u00b7 " + (state.tagMode === "any" ? "any of them" : "all of them")
            : "";
      }
    }
    if (tagMode) {
      tagMode.addEventListener("click", function () {
        state.tagMode = state.tagMode === "any" ? "all" : "any";
        paintTagMode();
        renderGenreChips();
        render();
      });
    }
    paintTagMode();

    // Whose tags to list. Each site names its own tags, so this switch shows one
    // source's vocabulary on its own before you pick anything from it.
    var tagScope = document.getElementById("tag-scope");
    var tagVocab = document.getElementById("tag-vocab");
    var tagSearch = document.getElementById("tag-search");
    function paintScope() {
      if (!tagScope) return;
      var known = sources
        .filter(function (source) { return (source.genres || []).length > 0; })
        .sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
      var keepValue = state.tagScope;
      tagScope.innerHTML = "";
      var every = el("option", "", "every source \u00b7 " + allGenres().length + " tags");
      every.value = "all";
      tagScope.appendChild(every);
      known.forEach(function (source) {
        var option = el("option", "", source.name + " \u00b7 " + source.genres.length);
        option.value = source.path;
        tagScope.appendChild(option);
      });
      tagScope.value = known.some(function (source) { return source.path === keepValue; }) || keepValue === "all" ? keepValue : "all";
      state.tagScope = tagScope.value;
      paintVocab();
    }
    function paintVocab() {
      if (!tagVocab) return;
      if (state.tagScope === "all") {
        var vocabularies = {};
        sources.forEach(function (source) {
          if (!(source.genres || []).length) return;
          vocabularies[source.genres.join("\u0000")] = true;
        });
        tagVocab.textContent =
          allGenres().length + " tags across " + Object.keys(vocabularies).length + " distinct vocabularies";
        return;
      }
      var only = sources.find(function (source) { return source.path === state.tagScope; });
      tagVocab.textContent = only
        ? "as " + only.name + " lists them \u2014 " + (only.genres || []).length + " tags, its own names"
        : "";
    }
    if (tagScope) {
      tagScope.addEventListener("change", function () {
        state.tagScope = tagScope.value;
        showAllGenres = false;
        paintVocab();
        renderGenreChips(tagSearch && tagSearch.value);
      });
    }

    paintScope();

    // Find a tag.
    if (tagSearch) {
      tagSearch.addEventListener("input", function () {
        showAllGenres = true;
        renderGenreChips(tagSearch.value);
      });
    }
    elements.adultToggle.addEventListener("click", function () {
      state.adultOnly = !state.adultOnly;
      elements.adultToggle.setAttribute("aria-pressed", state.adultOnly ? "true" : "false");
      render();
    });
    elements.clearGenres.addEventListener("click", function () {
      state.genres = [];
      elements.clearGenres.hidden = true;
      renderGenreChips();
      render();
    });
    if (elements.resetAll) {
      elements.resetAll.addEventListener("click", function () {
        state.query = "";
        state.type = "all";
        state.kind = "all";
        state.status = "all";
        state.language = "all";
        state.multi = false;
        state.genres = [];
        state.feature = "all";
        state.chapterMin = "";
        state.chapterMax = "";
        state.tagScope = "all";
        if (tagScope) tagScope.value = "all";
        paintVocab();
        state.adultOnly = false;
        elements.search.value = "";
        if (chapterMin) chapterMin.value = "";
        if (chapterMax) chapterMax.value = "";
        if (chapterOnly) chapterOnly.checked = false;
        state.onlyCounted = false;
        elements.adultToggle.setAttribute("aria-pressed", "false");
        elements.clearGenres.hidden = true;
        selects.status.set("all");
        selects.kind.set("all");
        selects.type.set("all");
        selects.language.set("all");
        selects.feature.set("all");
        selects.sort.set("name");
        renderGenreChips();
            render();
      });
    }
    if (elements.more) {
      elements.more.addEventListener("click", function () {
        state.shown += PAGE;
        render(false);
      });
    }
    elements.addAll.addEventListener("click", function () {
      openApp(listDeepLink(), "Adding this list");
    });
    elements.copyList.addEventListener("click", function () {
      copy(listUrl(), "List address copied — the folder, not the .json. Paste it in Suwatte under Settings → Sources → Add source list.");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.CATALOG_DEEPLINK = { source: sourceDeepLink, list: listDeepLink };
})();
