// ── Career route trail and its crow ──
// Draws a wandering, dotted trail through each waypoint in the
// "How I got here" list, like a walking track on a map. Each leg bulges
// to alternate sides so the line meanders without ever leaving its
// gutter. Decorative only: the list reads the same without it, and
// CSS shows a straight dotted line until .has-trail is added.
//
// The same path is the route crow's flight line: CSS perches the crow on
// the first waypoint and, where scroll timelines exist, flies it along
// the trail as the page scrolls (index.css, "The route crow").
(() => {
  const list = document.querySelector(".route-list");
  if (!list || !("ResizeObserver" in window)) return;

  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "route-line");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  // The trail takes the plumage sheen, top to bottom.
  svg.innerHTML =
    '<defs><linearGradient id="route-sheen" gradientUnits="userSpaceOnUse" x1="0" x2="0">' +
    ["--sheen-1", "--sheen-2", "--sheen-3", "--sheen-1"]
      .map((token, i) => `<stop offset="${i / 3}" style="stop-color: var(${token})"/>`)
      .join("") +
    "</linearGradient></defs><path/>";
  const gradient = svg.querySelector("linearGradient");
  const path = svg.querySelector("path");

  const SPRITE = "/resources/icons/crows.svg";
  const crow = document.createElement("div");
  crow.className = "route-crow";
  crow.setAttribute("aria-hidden", "true");
  crow.innerHTML =
    `<svg class="route-crow-perch" viewBox="0 0 64 64"><use href="${SPRITE}#perch"/></svg>` +
    `<div class="route-crow-flyer"><svg viewBox="0 0 64 44"><use href="${SPRITE}#fly"/></svg></div>` +
    `<svg class="route-crow-land" viewBox="0 0 64 64"><use href="${SPRITE}#perch"/></svg>` +
    `<svg class="route-crow-handoff" viewBox="0 0 64 64"><use href="${SPRITE}#perch"/></svg>`;
  const flyer = crow.querySelector(".route-crow-flyer");
  list.prepend(svg, crow);

  // Fixed, hand-picked wobble so the trail looks walked, not generated.
  const WOBBLE = [1, 0.65, 1.2, 0.8, 1.05, 0.7];

  const draw = () => {
    const stops = list.querySelectorAll(".route-stop");
    if (stops.length < 2) return;
    const box = list.getBoundingClientRect();
    // Waypoint centres come from each stop's ::before dot, so CSS stays
    // the single source of truth for where the dots sit.
    const pts = Array.from(stops, (stop) => {
      const dot = getComputedStyle(stop, "::before");
      const r = stop.getBoundingClientRect();
      return {
        id: stop.id || "",
        x: r.left - box.left + parseFloat(dot.left) + parseFloat(dot.width) / 2,
        y: r.top - box.top + parseFloat(dot.top) + parseFloat(dot.height) / 2,
      };
    });
    if (pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return;

    // Max sideways swing (px) comes from CSS so it tracks the gutter width.
    const reach = parseFloat(getComputedStyle(list).getPropertyValue("--trail-reach")) || 16;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dy = b.y - a.y;
      const side = i % 2 === 0 ? 1 : -1;
      const s = side * Math.min(reach * WOBBLE[i % WOBBLE.length], dy * 0.14);
      d +=
        ` C ${(a.x + s).toFixed(1)} ${(a.y + dy * 0.32).toFixed(1)},` +
        ` ${(b.x + s).toFixed(1)} ${(b.y - dy * 0.32).toFixed(1)},` +
        ` ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    }
    path.setAttribute("d", d);

    const first = pts[0];
    const last = pts[pts.length - 1];
    gradient.setAttribute("y1", first.y.toFixed(1));
    gradient.setAttribute("y2", last.y.toFixed(1));
    list.style.setProperty("--crow-x0", `${first.x.toFixed(1)}px`);
    list.style.setProperty("--crow-y0", `${first.y.toFixed(1)}px`);
    list.style.setProperty("--crow-x1", `${last.x.toFixed(1)}px`);
    list.style.setProperty("--crow-y1", `${last.y.toFixed(1)}px`);

    const handoffId = list.dataset.handoffStop;
    const handoffPt = handoffId ? pts.find((p) => p.id === handoffId) : null;
    if (handoffPt) {
      list.style.setProperty("--crow-xh", `${handoffPt.x.toFixed(1)}px`);
      list.style.setProperty("--crow-yh", `${handoffPt.y.toFixed(1)}px`);
    }

    flyer.style.offsetPath = `path("${d}")`;
    list.classList.add("has-trail");
  };

  window.BenRouteTrailDraw = draw;
  draw();
  new ResizeObserver(draw).observe(list);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
})();
