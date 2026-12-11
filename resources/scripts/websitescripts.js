// ── Ben Crow — homepage scripts ──
// Theme toggle (<meta name="color-scheme">), popover-nav fallback,
// FAB fallback, ambient motion pause control, and the WebGL2 shader hero.
// Everything degrades gracefully.

// ── Theme cycle: light → dark → system ("light dark") ──
// Initial state is set by an inline head script; "light dark" follows
// prefers-color-scheme live and stores nothing.
const themeToggle = document.querySelector(".theme-toggle");
const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

const normalizeScheme = (value) => (value === "light" || value === "dark" ? value : "light dark");
const isDarkResolved = () => {
  const scheme = normalizeScheme(colorSchemeMeta?.content);
  return scheme === "dark" || (scheme === "light dark" && systemDark.matches);
};

const applyColorScheme = (scheme) => {
  const next = normalizeScheme(scheme);
  if (colorSchemeMeta) colorSchemeMeta.content = next;
  const resolved = next === "light dark" ? (systemDark.matches ? "dark" : "light") : next;
  const label = next === "light dark" ? `system (currently ${resolved})` : next;
  themeToggle.setAttribute("aria-label", `Theme: ${label} — activate to change`);
  document.dispatchEvent(new CustomEvent("colorschemechange", { detail: { scheme: next, resolved } }));
};

themeToggle.addEventListener("click", () => {
  const order = ["light", "dark", "light dark"];
  const current = normalizeScheme(colorSchemeMeta?.content);
  const next = order[(order.indexOf(current) + 1) % order.length];
  applyColorScheme(next);
  try {
    localStorage.removeItem("theme");
    if (next === "light dark") localStorage.removeItem("color-scheme");
    else localStorage.setItem("color-scheme", next);
  } catch (e) {}
});

systemDark.addEventListener("change", () => {
  if (normalizeScheme(colorSchemeMeta?.content) === "light dark") applyColorScheme("light dark");
});

window.addEventListener("storage", (event) => {
  if (event.key === "color-scheme") applyColorScheme(event.newValue);
});

applyColorScheme(colorSchemeMeta?.content);

// ── Mobile nav: native Popover API where supported ──
const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.getElementById("nav-links");

if (HTMLElement.prototype.hasOwnProperty("popover")) {
  // Browser drives open/close via popovertarget; keep aria in sync.
  navLinks.addEventListener("toggle", (e) => {
    navToggle.setAttribute("aria-expanded", e.newState === "open");
  });
  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      if (navLinks.matches(":popover-open")) navLinks.hidePopover();
    });
  });
} else {
  // Fallback: classic class toggle.
  navLinks.removeAttribute("popover");
  const setOpen = (open) => {
    navLinks.classList.toggle("open", open);
    navToggle.setAttribute("aria-expanded", String(open));
  };
  navToggle.addEventListener("click", () => setOpen(!navLinks.classList.contains("open")));
  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setOpen(false));
  });
}

// ── Back-to-top FAB (scroll-driven animation where supported) ──
const fabTop = document.querySelector(".fab-top");
fabTop.addEventListener("click", () => window.scrollTo({ top: 0 }));

// ── Focus domains: auto-rearranging grid with View Transitions ──
// Clicking a domain card expands it to full width while the remaining
// cards pack into a 3-up row; View Transitions animate every card into
// its new slot where supported, and degrade to an instant update elsewhere.
(() => {
  const grid = document.querySelector("[data-domain-grid]");
  if (!grid) return;

  const cards = Array.from(grid.querySelectorAll(".tech-category"));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let activeCard = null;

  const applyExpanded = (nextCard) => {
    activeCard = nextCard;
    grid.classList.toggle("has-expanded", Boolean(nextCard));
    for (const card of cards) {
      const open = card === nextCard;
      const trigger = card.querySelector(".domain-trigger");
      const detail = card.querySelector(".domain-detail");
      card.classList.toggle("is-expanded", open);
      if (trigger) trigger.setAttribute("aria-expanded", String(open));
      if (detail) {
        if (open) detail.removeAttribute("hidden");
        else detail.setAttribute("hidden", "until-found");
      }
    }
  };

  const setExpanded = (nextCard, { animate = true } = {}) => {
    if (nextCard === activeCard) return;
    if (animate && typeof document.startViewTransition === "function" && !reduceMotion.matches) {
      document.documentElement.classList.add("is-domain-vt");
      grid.classList.add("is-rearranging");
      const transition = document.startViewTransition(() => applyExpanded(nextCard));
      transition.finished.finally(() => {
        grid.classList.remove("is-rearranging");
        document.documentElement.classList.remove("is-domain-vt");
      });
    } else {
      applyExpanded(nextCard);
    }
  };

  for (const card of cards) {
    const trigger = card.querySelector(".domain-trigger");
    const detail = card.querySelector(".domain-detail");
    if (trigger) {
      trigger.addEventListener("click", () => {
        setExpanded(activeCard === card ? null : card);
      });
    }
    if (detail) {
      detail.addEventListener("beforematch", () => {
        setExpanded(card, { animate: false });
      });
    }
  }

  grid.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && activeCard) {
      const trigger = activeCard.querySelector(".domain-trigger");
      setExpanded(null);
      if (trigger) trigger.focus();
    }
  });

  // Expose a small hook so site-focus.js can reveal a domain card before
  // scrolling to and highlighting a technology inside it.
  window.BenDomainGrid = {
    expand: (card, options) => {
      if (cards.includes(card)) setExpanded(card, options);
    },
    collapse: (options) => setExpanded(null, options),
  };
})();

// ── Writing series: responsive collapsible disclosures ──
// Starts collapsed on mobile (< 900px) so the writing section stays
// scannable without five screens of vertical scrolling, and open on
// desktop (>= 900px). Uses hidden="until-found" + beforematch so
// browser Find-in-Page and deep links reveal collapsed articles.
(() => {
  const items = Array.from(document.querySelectorAll("[data-series-accordion]"));
  if (!items.length) return;

  const mobileMql = window.matchMedia("(max-width: 899px)");
  const toggleAllBtn = document.querySelector(".series-toggle-all");
  const touched = new WeakSet();

  const getParts = (item) => ({
    trigger: item.querySelector(".series-trigger"),
    panel: item.querySelector(".series-panel"),
  });

  const isExpanded = (item) => {
    const { trigger } = getParts(item);
    return trigger?.getAttribute("aria-expanded") === "true";
  };

  const syncToggleAll = () => {
    if (!toggleAllBtn) return;
    const allOpen = items.every(isExpanded);
    toggleAllBtn.setAttribute("aria-expanded", String(allOpen));
  };

  const setItemExpanded = (item, open) => {
    const { trigger, panel } = getParts(item);
    if (!trigger || !panel) return;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) panel.removeAttribute("hidden");
    else panel.setAttribute("hidden", "until-found");
  };

  const applyDefaults = () => {
    const defaultOpen = !mobileMql.matches;
    for (const item of items) {
      if (!touched.has(item)) setItemExpanded(item, defaultOpen);
    }
    syncToggleAll();
  };

  for (const item of items) {
    const { trigger, panel } = getParts(item);
    if (trigger) {
      trigger.addEventListener("click", () => {
        touched.add(item);
        setItemExpanded(item, !isExpanded(item));
        syncToggleAll();
      });
    }
    if (panel) {
      panel.addEventListener("beforematch", () => {
        touched.add(item);
        setItemExpanded(item, true);
        syncToggleAll();
      });
    }
  }

  if (toggleAllBtn) {
    toggleAllBtn.hidden = false;
    toggleAllBtn.addEventListener("click", () => {
      const expand = toggleAllBtn.getAttribute("aria-expanded") !== "true";
      for (const item of items) {
        touched.add(item);
        setItemExpanded(item, expand);
      }
      syncToggleAll();
    });
  }

  mobileMql.addEventListener("change", applyDefaults);
  applyDefaults();

  window.BenWritingSeries = {
    expand: (item) => {
      if (!items.includes(item)) return;
      touched.add(item);
      setItemExpanded(item, true);
      syncToggleAll();
    },
  };
})();

const fabScrollDriven =
  window.CSS &&
  CSS.supports("animation-timeline: scroll()") &&
  CSS.supports("animation-range: 0% 100%") &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!fabScrollDriven) {
  document.documentElement.classList.add("no-scroll-timeline");
  const handleFabVisibility = () => {
    fabTop.classList.toggle("visible", window.scrollY > window.innerHeight * 0.5);
  };
  window.addEventListener("scroll", handleFabVisibility, { passive: true });
  handleFabVisibility();
}

// ── Two small moments with the guide crow ──
// The crow normally only flies when the chat or an agent points at
// something. It also makes two one-off visits per browsing session:
//   1. the first time the projects come into view, it perches on the
//      first project (the one you can try live);
//   2. when someone reaches the bottom of the page, it lands on the
//      mail icon and the envelope seals.
// guide-sprite.js does the flying and skips both under reduced motion.
(() => {
  if (!("IntersectionObserver" in window)) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const firstTime = (key) => {
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, "1");
    } catch (e) {}
    return true;
  };
  const visit = (detail) => {
    if (reduced.matches) return;
    document.dispatchEvent(new CustomEvent("guide-visit", { detail }));
  };
  const whenSeen = (target, options, run) => {
    if (!target) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      run();
    }, options);
    observer.observe(target);
  };

  // 1. Projects: wait until the title sits comfortably in view.
  const firstProject = document.querySelector(".project-card");
  const projectTitle = firstProject && firstProject.querySelector(".card-header h3");
  whenSeen(projectTitle, { threshold: 1, rootMargin: "0px 0px -30% 0px" }, () => {
    if (firstTime("guide-visit-projects")) setTimeout(() => visit({ element: firstProject }), 350);
  });

  // 2. The bottom: the footer only shows once you've read everything.
  const mail = document.querySelector(".icon-bar .mail");
  whenSeen(document.querySelector("body > footer"), { threshold: 0.6 }, () => {
    if (!mail || !firstTime("guide-visit-mail")) return;
    setTimeout(
      () =>
        visit({
          element: mail,
          anchor: mail,
          onArrive: () => {
            mail.classList.remove("is-sealed");
            void mail.offsetWidth; // restart the animation if it ran before
            mail.classList.add("is-sealed");
          },
        }),
      250
    );
  });
})();

// ── Ambient hero animation pause/play (WCAG 2.2.2) ──
// Pauses the CSS gradient drift, blinking prompt caret, and WebGL2 shader.
const heroEl = document.getElementById("top");
const heroMotionToggle = heroEl && heroEl.querySelector(".hero-motion-toggle");
let heroMotionPaused = false;
if (heroEl && heroMotionToggle) {
  const toggleLabel = heroMotionToggle.querySelector(".hero-motion-label");
  heroMotionToggle.addEventListener("click", () => {
    heroMotionPaused = !heroMotionPaused;
    heroEl.classList.toggle("is-paused", heroMotionPaused);
    heroMotionToggle.setAttribute(
      "aria-label",
      heroMotionPaused ? "Play background animation" : "Pause background animation"
    );
    if (toggleLabel) toggleLabel.textContent = heroMotionPaused ? "Play" : "Pause";
    document.dispatchEvent(new CustomEvent("heromotionchange", { detail: { paused: heroMotionPaused } }));
  });
}

// ── WebGL2 shader hero ────────────────────────────────────────
// Layered simplex/FBM flow field in the brand palette, with eased
// pointer parallax. Pauses offscreen, on tab blur, and when paused by the
// visitor; renders one static frame under prefers-reduced-motion. The
// animated CSS gradient fallback stays in place until the first frame
// paints, and returns if WebGL2 is unavailable, the shader fails, or the
// GPU context is lost.
(() => {
  const hero = heroEl;
  const canvas = hero && hero.querySelector(".hero-canvas");
  if (!canvas) return;

  let gl = null;
  try {
    gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    });
  } catch (e) {}
  if (!gl) return;

  // Bail out to the smooth CSS gradient fallback on software rasterizers (e.g. SwiftShader/llvmpipe).
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = String(
    (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || ""
  );
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) return;

  const VERT = `#version 300 es
  void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    gl_Position = vec4(p, 0.0, 1.0);
  }`;

  const FRAG = `#version 300 es
  precision highp float;
  uniform vec2 u_res;
  uniform float u_time;
  uniform vec2 u_mouse;
  uniform float u_light;
  out vec4 outColor;

  vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * snoise(p);
      p = p * 2.03 + vec2(13.7, 7.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
    vec2 m = u_mouse * 0.1;
    float t = u_time * 0.02;
    vec2 p = uv * 0.85;

    // slow, softly domain-warped flow field
    vec2 q = vec2(fbm(p + t), fbm(p - t * 0.8 + 2.7));
    vec2 r = vec2(fbm(p * 1.15 + q * 0.9 + m + t * 0.5), fbm(p * 1.15 + q * 0.8 - m * 0.7 + 5.2));
    float f = fbm(p * 1.25 + r * 1.1);

    // brand palette (linear-ish; gamma applied on output);
    // each stop blends to its light-theme counterpart via u_light
    vec3 ink = mix(vec3(0.016, 0.003, 0.05), vec3(0.90, 0.885, 0.85), u_light);   // near-black #0d0221 → warm paper
    vec3 indigo = mix(vec3(0.026, 0.1, 0.32), vec3(0.50, 0.60, 0.85), u_light);   // deep indigo #0a2463 → indigo wash
    vec3 glow = mix(vec3(0.09, 0.2, 0.55), vec3(0.70, 0.78, 0.96), u_light);      // lifted indigo → pale glow
    vec3 coral = vec3(0.996, 0.373, 0.333);   // coral #fe5f55

    vec3 col = mix(ink, indigo, smoothstep(-0.7, 0.9, f) * mix(0.85, 0.55, u_light));
    col = mix(col, glow, smoothstep(0.3, 1.0, q.y) * mix(0.18, 0.3, u_light));

    // sparse coral glints along flow ridges
    float glint = smoothstep(0.62, 0.95, r.x) * smoothstep(0.5, 0.9, f);
    col = mix(col, coral, glint * mix(0.16, 0.1, u_light));

    // vignette for text legibility (gentler on light paper)
    col *= 1.0 - mix(0.34, 0.1, u_light) * dot(uv, uv);

    // gamma
    col = pow(max(col, 0.0), vec3(0.4545));
    outColor = vec4(col, 1.0);
  }`;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error("Hero shader compile error:", gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error("Hero shader link error:", gl.getProgramInfoLog(prog));
    return;
  }
  gl.useProgram(prog);

  const uRes = gl.getUniformLocation(prog, "u_res");
  const uTime = gl.getUniformLocation(prog, "u_time");
  const uMouse = gl.getUniformLocation(prog, "u_mouse");
  const uLight = gl.getUniformLocation(prog, "u_light");

  // Theme drives the shader palette; eased so toggling cross-fades.
  const themeLight = () => (isDarkResolved() ? 0 : 1);
  let lightTarget = themeLight();
  let lightNow = lightTarget;

  // Reveal the shader canvas only once it has painted its first real frame,
  // so the animated CSS gradient fallback stays visible until then — no black
  // flash while the shader spins up ("hasn't loaded yet").
  let revealed = false;
  const reveal = () => {
    if (revealed || contextLost) return;
    revealed = true;
    hero.classList.add("webgl");
  };

  // If the GPU context is lost (backgrounding, driver reset, too many
  // contexts), fall back to the CSS gradient rather than leaving a frozen or
  // blank canvas. Decorative background — no need to rebuild the context.
  let rafId = 0;
  let contextLost = false;
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      contextLost = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      hero.classList.remove("webgl");
    },
    false
  );

  // Atmospheric FBM flow is low-frequency; 1x CSS resolution avoids 4x pixel fill cost on HiDPI/mobile GPUs.
  const dpr = () => Math.min(window.devicePixelRatio || 1, 1);
  const applySize = (cssW, cssH) => {
    const w = Math.max(1, Math.round(cssW * dpr()));
    const h = Math.max(1, Math.round(cssH * dpr()));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };
  const resize = () => applySize(hero.clientWidth, hero.clientHeight);

  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let mouseX = 0, mouseY = 0, targetX = 0, targetY = 0;

  const draw = (timeSec) => {
    mouseX += (targetX - mouseX) * 0.045;
    mouseY += (targetY - mouseY) * 0.045;
    lightNow += (lightTarget - lightNow) * 0.08;
    if (Math.abs(lightTarget - lightNow) < 0.002) lightNow = lightTarget;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, timeSec);
    gl.uniform2f(uMouse, mouseX, mouseY);
    gl.uniform1f(uLight, lightNow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const watchTheme = (onChange) => {
    const sync = () => {
      lightTarget = themeLight();
      if (onChange) onChange();
    };
    document.addEventListener("colorschemechange", sync);
    systemDark.addEventListener("change", sync);
  };

  let pausedTimeSec = 37.0;
  let lastFrameSec = 37.0;
  let visible = true;

  const isStatic = () => heroMotionPaused || reduceMotionQuery.matches;
  const shouldRun = () => visible && !document.hidden && !isStatic();

  let slowFrames = 0;
  let lastDrawMs = 0;
  const loop = (now) => {
    if (contextLost) return;
    if (now - lastDrawMs < 30) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    lastDrawMs = now;
    const t0 = performance.now();
    lastFrameSec = now / 1000;
    draw(lastFrameSec);
    reveal();
    if (performance.now() - t0 > 50) {
      slowFrames += 1;
      if (slowFrames >= 2) {
        rafId = 0;
        hero.classList.remove("webgl");
        return;
      }
    } else {
      slowFrames = 0;
    }
    rafId = requestAnimationFrame(loop);
  };
  const setRunning = (run) => {
    if (run && !rafId && !contextLost) {
      rafId = requestAnimationFrame(loop);
    } else if (!run && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  if ("ResizeObserver" in window) {
    new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) applySize(box.width, box.height);
      if (isStatic()) draw(pausedTimeSec);
    }).observe(hero);
  } else {
    resize();
    window.addEventListener("resize", () => {
      resize();
      if (isStatic()) draw(pausedTimeSec);
    });
  }
  hero.addEventListener("pointermove", (e) => {
    if (isStatic()) return;
    const rect = hero.getBoundingClientRect();
    targetX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    targetY = 1 - ((e.clientY - rect.top) / rect.height) * 2;
  });

  watchTheme(() => {
    if (isStatic()) {
      lightNow = lightTarget;
      draw(pausedTimeSec);
    }
  });

  document.addEventListener("heromotionchange", () => {
    if (heroMotionPaused) pausedTimeSec = lastFrameSec || 37.0;
    setRunning(shouldRun());
  });

  reduceMotionQuery.addEventListener("change", () => {
    if (reduceMotionQuery.matches) {
      pausedTimeSec = lastFrameSec || 37.0;
      setRunning(false);
      draw(pausedTimeSec);
      reveal();
    } else {
      setRunning(shouldRun());
    }
  });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        hero.classList.toggle("is-offscreen", !visible);
        setRunning(shouldRun());
      },
      { threshold: 0.01 }
    ).observe(hero);
  }
  document.addEventListener("visibilitychange", () => {
    setRunning(shouldRun());
  });

  if (reduceMotionQuery.matches) {
    draw(pausedTimeSec);
    reveal();
  } else {
    setRunning(shouldRun());
  }
})();
