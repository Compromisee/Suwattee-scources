/* Motion layer for the catalog page.

   Three jobs, all of them cosmetic and all of them optional:
     1. draw the line art in the masthead (stroke-dashoffset, already in CSS —
        this only starts it and measures the paths),
     2. move the parallax layers toward the pointer, capped and eased,
     3. reveal sections, cards and hairlines as they scroll into view, and
        track reading progress down the left gutter.

   It never touches the data the page renders. If scripting is off, or the
   reader asks for reduced motion, the page is complete and still. */
(function () {
  "use strict";

  // Older WebKit and non-browser hosts can lack matchMedia; the page must still
  // run its motion layer (or quietly not) rather than throw and stop.
  var reduce =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var art = document.querySelector(".art");
  var layers = Array.prototype.slice.call(document.querySelectorAll(".art__layer"));

  // ------------------------------- line art -------------------------------

  function measureArt() {
    if (!art) return;
    var shapes = art.querySelectorAll("path, circle, line, rect, polyline");
    Array.prototype.forEach.call(shapes, function (shape) {
      var len = 1200;
      try {
        if (typeof shape.getTotalLength === "function") {
          len = shape.getTotalLength();
        } else if (shape.tagName.toLowerCase() === "circle") {
          len = 2 * Math.PI * Number(shape.getAttribute("r") || 1);
        } else if (shape.tagName.toLowerCase() === "line") {
          len = Math.hypot(
            Number(shape.getAttribute("x2") || 0) - Number(shape.getAttribute("x1") || 0),
            Number(shape.getAttribute("y2") || 0) - Number(shape.getAttribute("y1") || 0)
          );
        }
      } catch (error) {
        len = 1200;
      }
      if (!isFinite(len) || len <= 0) len = 1200;
      shape.style.setProperty("--len", Math.ceil(len));
    });
  }

  function startArt() {
    if (!art) return;
    measureArt();
    // next frame, so the paused animation runs from a measured start
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        art.classList.add("is-drawing");
      });
    });
  }

  // ------------------------------- parallax -------------------------------

  var DEPTH = { far: 8, mid: 16, near: 30 };
  var target = { x: 0, y: 0 };
  var current = { x: 0, y: 0 };
  var scrollY = window.scrollY || 0;
  var raf = null;

  function onPointer(event) {
    var w = window.innerWidth || 1;
    var h = window.innerHeight || 1;
    target.x = (event.clientX / w - 0.5) * 2;
    target.y = (event.clientY / h - 0.5) * 2;
    kick();
  }

  function onScroll() {
    scrollY = window.scrollY || 0;
    updateProgress();
    kick();
  }

  function updateProgress() {
    var doc = document.documentElement;
    var max = Math.max(1, doc.scrollHeight - window.innerHeight);
    var value = Math.min(1, Math.max(0, scrollY / max));
    var line = document.querySelector(".scroll-line");
    if (line) line.style.setProperty("--progress", value.toFixed(4));
  }

  function tick() {
    raf = null;
    current.x += (target.x - current.x) * 0.08;
    current.y += (target.y - current.y) * 0.08;

    // the art drifts a little as the page is read, on top of the pointer
    var scrollOffset = Math.min(120, scrollY * 0.08);

    layers.forEach(function (layer) {
      var depth = DEPTH[layer.dataset.depth] || 12;
      var x = current.x * depth;
      var y = current.y * depth - scrollOffset * (depth / 30);
      layer.style.transform = "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0)";
    });

    if (Math.abs(target.x - current.x) > 0.001 || Math.abs(target.y - current.y) > 0.001) {
      kick();
    }
  }

  function kick() {
    if (raf) return;
    raf = requestAnimationFrame(tick);
  }

  // ------------------------------- reveals --------------------------------

  var observer = null;

  function markInView(node) {
    node.classList.add("is-in");
  }

  function observe(node) {
    if (!("IntersectionObserver" in window)) {
      markInView(node);
      return;
    }
    if (!observer) {
      observer = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            markInView(entry.target);
            observer.unobserve(entry.target);
          });
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
      );
    }
    observer.observe(node);
  }

  function revealAll() {
    var nodes = document.querySelectorAll(
      ".masthead, .spec, .owner, .ribbon, .figures, .provenance, .toolbar, .genres, .results, .panel, .footer, .topline"
    );
    Array.prototype.forEach.call(nodes, function (node) {
      if (!node.classList.contains("reveal") && !node.classList.contains("topline")) {
        node.classList.add("reveal");
      }
      observe(node);
    });
  }

  /* Cards are rendered by catalog.js, forty at a time and again after every
     filter change, so they are picked up by a mutation observer rather than
     once at load.

     The listing is filed into language shelves, so cards are NOT direct
     children of #grid — querying `grid.children` found only the shelf
     wrappers, and every card stayed at `opacity: 0` forever. Look for cards
     anywhere below the board, and watch the whole subtree so a new shelf or a
     re-render is picked up too. */
  function watchCards() {
    var grid = document.getElementById("grid");
    if (!grid) return;

    function decorate() {
      Array.prototype.forEach.call(grid.querySelectorAll(".card"), function (card) {
        if (card.dataset.motion === "1") return;
        card.dataset.motion = "1";
        observe(card);
      });
    }

    decorate();

    if ("MutationObserver" in window) {
      new MutationObserver(decorate).observe(grid, { childList: true, subtree: true });
    }
  }

  function drawRules() {
    var rules = document.querySelector(".rules");
    if (!rules) return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        rules.classList.add("is-drawn");
      });
    });
  }

  // --------------------------------- boot ---------------------------------

  function boot() {
    var line = document.createElement("div");
    line.className = "scroll-line";
    line.setAttribute("aria-hidden", "true");
    line.innerHTML = '<span class="scroll-line__head"></span><span class="scroll-line__dot"></span>';
    document.body.appendChild(line);

    updateProgress();
    drawRules();
    startArt();
    revealAll();
    watchCards();

    if (reduce) {
      document.querySelectorAll(".reveal, .card").forEach(markInView);
      var ribbon = document.querySelector(".ribbon");
      if (ribbon) ribbon.classList.add("is-in");
      return;
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
