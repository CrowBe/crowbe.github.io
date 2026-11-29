// ── Guide crow: shows you where to look ─────────────────────────
// When site-focus.js highlights something, a crow flies out of the chat
// launcher (or in from the right edge), lands on top of the highlighted
// thing, waits a beat and flies off. A follow-up highlight while it is
// out makes it hop from wherever it is, so a multi-part answer reads as
// one trip. It also makes the two one-off "guide-visit" moments the page
// asks for (websitescripts.js): perching on the first project, and
// landing on the mail icon, which seals the envelope.
//
// DOM and the Web Animations API only: the flyer follows a curved
// offset-path and the perched crow is the same sprite the page uses.
// Decorative; the highlight and the live region carry the meaning. Off
// under reduced motion and where motion paths are unsupported.
(() => {
  "use strict";

  if (!window.CSS || !CSS.supports("offset-path", 'path("M 0 0")')) return;

  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const SPRITE = "/resources/icons/crows.svg";
  const SIZE = 46; // perched crow, px (matches .guide-crow-perch)
  const HOP_MS = 950; // one flight between two points
  const LEAVE_MS = 1000; // flying off
  const STAY_MS = 2200; // perched before it leaves
  const IDLE_MS = 80; // short wait when target is already in view
  const SETTLE_MS = 140; // fallback quiet scroll time when scrollend is absent
  const MAX_WAIT_MS = 1400; // never wait longer than this for the page to settle

  // The sprite's feet sit at 57% across and 91% down its box; its body
  // centre sits about 41% of a box above the feet.
  const FEET_X = 0.567;
  const FEET_Y = 0.91;
  const BODY_LIFT = 0.41;

  const layer = document.createElement("div");
  layer.className = "guide-crow";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML =
    `<div class="guide-crow-flyer"><svg viewBox="0 0 64 44"><use href="${SPRITE}#fly"/></svg></div>` +
    `<svg class="guide-crow-perch" viewBox="0 0 64 64"><use href="${SPRITE}#perch"/></svg>`;
  const flyer = layer.firstElementChild;
  const perch = layer.lastElementChild;

  // One trip at a time. Every hop bumps `trip`, so callbacks from a hop
  // that has been overtaken see a stale id and do nothing.
  let trip = 0;
  let busy = false; // out of its roost: flying, perched or leaving
  let ambient = false; // the current trip is a page visit, not a focus
  let flight = null; // the running Animation
  let perchedOn = null; // { element, anchor } while perched
  let leaveTimer = 0;
  let cancelScrollWait = null;

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const fmt = (n) => n.toFixed(1);

  // Where the crow's feet go, in viewport px: on top of the target, near
  // the right end of wide things (cards, headings) and centred on small
  // ones (a chip, an icon). A section is reached by its title, and a
  // heading is measured by its text rather than its full-width box.
  const footing = (element, anchor) => {
    const target = anchor || element.querySelector(".section-title") || element;
    let rect = target.getBoundingClientRect();
    if (/^H[1-4]$/.test(target.tagName)) {
      const range = document.createRange();
      range.selectNodeContents(target);
      rect = range.getBoundingClientRect();
    }
    if (!rect.width && !rect.height) return null;
    const x = rect.width > SIZE * 3 ? rect.right - SIZE * 0.9 : rect.left + rect.width / 2;
    return { x: clamp(x, SIZE, window.innerWidth - SIZE), y: clamp(rect.top, SIZE, window.innerHeight - 8) };
  };
  const bodyAt = (feet) => ({ x: feet.x, y: feet.y - SIZE * BODY_LIFT });

  // Where a new hop leaves from: the crow itself if it's out, otherwise
  // the chat launcher (the assistant reaching onto the page), otherwise
  // in from the right edge.
  const startPoint = () => {
    if (perchedOn) {
      const feet = footing(perchedOn.element, perchedOn.anchor);
      if (feet) return bodyAt(feet);
    }
    if (flight && flight.playState === "running") {
      const rect = flyer.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    const launcher = document.querySelector(".ask-ben-fab");
    const rect = launcher && launcher.getBoundingClientRect();
    if (rect && rect.width) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    return { x: window.innerWidth + 40, y: window.innerHeight * 0.3 };
  };

  // A rising arc: the control point sits above both ends, so the crow
  // climbs, glides and drops onto its perch.
  const fly = (from, to, duration, keyframes) => {
    const lift = Math.min(Math.hypot(to.x - from.x, to.y - from.y) * 0.35, 180);
    const cx = (from.x + to.x) / 2;
    const cy = Math.min(from.y, to.y) - lift;
    flyer.style.offsetPath = `path("M ${fmt(from.x)} ${fmt(from.y)} Q ${fmt(cx)} ${fmt(cy)} ${fmt(to.x)} ${fmt(to.y)}")`;
    if (flight) flight.cancel();
    layer.classList.add("is-flying");
    flight = flyer.animate(keyframes, { duration, easing: "cubic-bezier(0.35, 0.1, 0.25, 1)", fill: "forwards" });
    return flight;
  };

  const placePerch = (feet) => {
    perch.style.transform = `translate(${fmt(feet.x - SIZE * FEET_X)}px, ${fmt(feet.y - SIZE * FEET_Y + 1)}px)`;
  };

  const settle = (id) => {
    if (id !== trip) return;
    if (cancelScrollWait) {
      cancelScrollWait();
      cancelScrollWait = null;
    }
    busy = false;
    ambient = false;
    perchedOn = null;
    layer.classList.remove("is-flying");
    perch.classList.remove("is-perched");
    if (flight) flight.cancel();
    flight = null;
  };

  const leave = (id) => {
    if (id !== trip) return;
    const from = startPoint();
    perchedOn = null;
    perch.classList.remove("is-perched");
    const to = { x: window.innerWidth + 60, y: Math.max(-60, from.y - 260) };
    fly(from, to, LEAVE_MS, [
      { offsetDistance: "0%", opacity: 1, scale: 1 },
      { offsetDistance: "100%", opacity: 0, scale: 0.65 },
    ]).onfinish = () => settle(id);
  };

  const land = (id, element, options) => {
    if (id !== trip) return;
    const feet = footing(element, options.anchor);
    if (!feet) return settle(id);
    perchedOn = { element, anchor: options.anchor };
    placePerch(feet);
    perch.classList.add("is-perched");
    perch.animate(
      [
        { translate: "0 -10px", opacity: 0.3 },
        { translate: "0 1px", opacity: 1, offset: 0.7 },
        { translate: "0 0" },
      ],
      { duration: 320, easing: "ease-out" }
    );
    layer.classList.remove("is-flying");
    if (flight) flight.cancel();
    if (options.onArrive) {
      try {
        options.onArrive();
      } catch (e) {}
    }
    leaveTimer = setTimeout(() => leave(id), STAY_MS);
  };

  // Sets off once the page has stopped scrolling: site-focus.js starts a
  // smooth scroll to the target just before it tells us about it. Uses
  // native scrollend when available (with a short idle timeout in case
  // the target was already in view and no scroll occurs), falling back
  // to a debounced scroll listener otherwise.
  const hasScrollEnd = "onscrollend" in window;
  const afterScroll = (run) => {
    if (cancelScrollWait) cancelScrollWait();
    let quiet = 0;
    let finished = false;
    const cleanup = () => {
      clearTimeout(quiet);
      clearTimeout(cap);
      window.removeEventListener("scroll", onScroll, true);
      if (hasScrollEnd) window.removeEventListener("scrollend", done, true);
      if (cancelScrollWait === cleanup) cancelScrollWait = null;
    };
    const done = () => {
      if (finished) return;
      finished = true;
      cleanup();
      run();
    };
    const onScroll = () => {
      clearTimeout(quiet);
      if (!hasScrollEnd) quiet = setTimeout(done, SETTLE_MS);
    };
    const cap = setTimeout(done, MAX_WAIT_MS);
    quiet = setTimeout(done, hasScrollEnd ? IDLE_MS : SETTLE_MS);
    cancelScrollWait = cleanup;
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    if (hasScrollEnd) window.addEventListener("scrollend", done, { capture: true, passive: true });
  };

  const hop = (element, options = {}) => {
    if (reduceMotionQuery.matches) return;
    const id = ++trip;
    clearTimeout(leaveTimer);
    if (cancelScrollWait) cancelScrollWait();
    busy = true;
    ambient = Boolean(options.ambient);
    if (!layer.isConnected) document.body.append(layer);
    afterScroll(() => {
      if (id !== trip || reduceMotionQuery.matches) return;
      const feet = footing(element, options.anchor);
      if (!feet) return settle(id);
      const from = startPoint();
      perchedOn = null;
      perch.classList.remove("is-perched");
      fly(from, bodyAt(feet), HOP_MS, [
        { offsetDistance: "0%", opacity: 0, scale: 0.6 },
        { opacity: 1, scale: 1, offset: 0.14 },
        { offsetDistance: "100%", opacity: 1, scale: 0.92 },
      ]).onfinish = () => land(id, element, options);
    });
  };

  // Keep a perched crow on its perch if the visitor scrolls.
  let trackFrame = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (!perchedOn || trackFrame) return;
      trackFrame = requestAnimationFrame(() => {
        trackFrame = 0;
        const feet = perchedOn && footing(perchedOn.element, perchedOn.anchor);
        if (feet) placePerch(feet);
      });
    },
    { capture: true, passive: true }
  );

  document.addEventListener("site-focus", (event) => {
    const element = event.detail && event.detail.element;
    if (element) hop(element);
  });

  // One-off visits the page asks for. They never cut into a trip the
  // chat or an agent started.
  document.addEventListener("guide-visit", (event) => {
    const detail = event.detail || {};
    if (!detail.element || (busy && !ambient)) return;
    hop(detail.element, { anchor: detail.anchor, onArrive: detail.onArrive, ambient: true });
  });

  reduceMotionQuery.addEventListener("change", () => {
    if (!reduceMotionQuery.matches) return;
    clearTimeout(leaveTimer);
    settle(++trip);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    clearTimeout(leaveTimer);
    settle(++trip);
  });
})();
