/* Dunham Site Polish. Runs after the site's own script and only adds to it. */
(function () {
  "use strict";
  document.documentElement.classList.remove("dsp-wait"); // the site's own script has run by now
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 1. Transitions that keep up with any scroll speed.
     Slow: a block fades in as it comes into view, as before. Fast: it is brought in ahead of time and quicker, so nobody lands on empty space. */
  var wait = reduce ? [] : [].slice.call(document.querySelectorAll(".reveal:not(.in)"));
  if (wait.length) {
    var lastY = window.pageYOffset, lastT = performance.now(), v = 0, queued = false;
    var bring = function (el, ms) {
      el.style.setProperty("--rv", ms + "ms");
      if (ms < 300) el.style.transitionDelay = "0s";
      el.classList.add("in");
    };
    var step = function () {
      queued = false;
      var now = performance.now(), y = window.pageYOffset, dt = Math.max(8, now - lastT), jump = Math.abs(y - lastY), h = window.innerHeight;
      var raw = jump / (dt > 120 ? 32 : dt); // px per ms; after a pause, the move happened in the last frame or two
      v = raw > v ? raw : v * 0.8 + raw * 0.2;
      var down = y >= lastY; lastY = y; lastT = now;
      var ahead = Math.min(h * 2, Math.max(0, v - 0.8) * 130), ms = Math.round(Math.max(120, 550 - Math.max(0, v - 0.6) * 110)), left = [], i, el, b, t;
      // read first, write after, so a long page never stutters
      for (i = 0; i < wait.length; i++) { el = wait[i]; if (el.classList.contains("in")) continue; b = el.getBoundingClientRect(); left.push([el, b.top, b.bottom]); }
      wait = [];
      for (i = 0; i < left.length; i++) {
        el = left[i][0]; t = left[i][1]; b = left[i][2];
        var edge = down ? h * (v > 0.8 ? 1 : 0.94) + ahead : h, top = down ? 0 : -ahead;
        if (b < top) bring(el, 0);                                   // already passed
        else if (t < edge) bring(el, ms);
        else wait.push(el);
      }
      if (!wait.length) window.removeEventListener("scroll", ask);
    };
    var ask = function () { if (!queued) { queued = true; requestAnimationFrame(step); } };
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask, { passive: true });
    ask();
  }

  /* The row of service buttons opens with the current page's button in view */
  var row = document.querySelector(".subnav"), cur = row && row.querySelector(".pill.active");
  if (cur && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, cur.offsetLeft - row.offsetLeft - (row.clientWidth - cur.offsetWidth) / 2);

  /* 2. The Call and Get a Quote bar steps aside while the same two buttons are already on the screen. */
  if ("IntersectionObserver" in window && document.querySelector(".sticky-call")) {
    var pairs = [].slice.call(document.querySelectorAll('main a.btn[href^="tel:"], section a.btn[href^="tel:"], div a.btn[href^="tel:"]')).filter(function (a) {
      return !a.closest(".sticky-call,.hero,header,.topbar") && a.parentNode.querySelector('a.btn[href*="quote.html"]');
    }), on = [];
    var see = new IntersectionObserver(function (es) {
      es.forEach(function (e) { var k = on.indexOf(e.target); if (e.isIntersecting && k < 0) on.push(e.target); if (!e.isIntersecting && k > -1) on.splice(k, 1); });
      document.body.classList.toggle("dsp-has-buttons", on.length > 0);
    });
    pairs.forEach(function (a) { see.observe(a); });
  }
})();
