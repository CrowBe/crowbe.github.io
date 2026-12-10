// The Night Route — 4K Multi-Plane 2.5D Scroll Controller
// Pure reversible state f(p) for scroll progress p in [0, 1], with deterministic QA hooks.

const params = new URLSearchParams(window.location.search);
const isScreenshot = params.get('screenshot') === '1';
const forcedP = params.has('p') ? clamp01(Number(params.get('p'))) : null;
const forcedReducedMotion = params.get('reducedMotion') === '1';

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const coarsePointerQuery = window.matchMedia('(pointer: coarse)');

function isReducedMotion() {
  return forcedReducedMotion || reducedMotionQuery.matches;
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function rangeT(p, start, end) {
  return clamp01((p - start) / (end - start));
}

// ── Scene & Layer References ──
const loader = document.getElementById('stage-loader');
const cornerHeader = document.getElementById('corner-header');
const brandHomeBtn = document.getElementById('brand-home');
const progressFill = document.getElementById('progress-fill');
const scrollTrack = document.getElementById('scroll-track');
const scrollCue = document.getElementById('scroll-cue');
const copyLayer = document.getElementById('copy-layer');
const frame169 = document.getElementById('frame-169');

const scenes = {
  1: document.getElementById('scene-1'),
  2: document.getElementById('scene-2'),
  3: document.getElementById('scene-3'),
  4: document.getElementById('scene-4'),
  5: document.getElementById('scene-5'),
};

const layers = {
  s1Scene: document.getElementById('s1-scene'),
  s1Mid: document.getElementById('s1-mid'),
  s1Near: document.getElementById('s1-near'),
  coverPlane: document.getElementById('cover-title-plane'),
  coverTitle: document.getElementById('cover-title'),
  coverSubtitle: document.getElementById('cover-subtitle'),

  s2Scene: document.getElementById('s2-scene'),
  s2Mid: document.getElementById('s2-mid'),
  s2Near: document.getElementById('s2-near'),

  s3Scene: document.getElementById('s3-scene'),
  s3Mid: document.getElementById('s3-mid'),
  s3Near: document.getElementById('s3-near'),

  s4Scene: document.getElementById('s4-scene'),
  s4Mid: document.getElementById('s4-mid'),
  s4Near: document.getElementById('s4-near'),

  s5Scene: document.getElementById('s5-scene'),
  s5Mid: document.getElementById('s5-mid'),
  s5Near: document.getElementById('s5-near'),

  w12: document.getElementById('w12-trunk'),
  w23: document.getElementById('w23-beam'),
  w34: document.getElementById('w34-column'),
  w45L: document.getElementById('w45-left'),
  w45R: document.getElementById('w45-right'),
};

const copies = {
  2: document.getElementById('copy-2'),
  3: document.getElementById('copy-3'),
  4: document.getElementById('copy-4'),
  5: document.getElementById('copy-5'),
};

// Transition windows (strict boundaries, zero pre-activation padding)
const T12 = { start: 0.16, end: 0.22 };
const T23 = { start: 0.38, end: 0.44 };
const T34 = { start: 0.60, end: 0.66 };
const T45 = { start: 0.82, end: 0.88, mid: 0.85 };

// Pointer parallax state
let ptrX = 0;
let ptrY = 0;
let targetPtrX = 0;
let targetPtrY = 0;

let currentP = forcedP ?? 0;
let targetP = currentP;
let rafId = null;

// Aspect-aware portrait factor: 0 on desktop 16:9 / 16:10, smoothly rises to 1 on tall mobile portrait
let portraitMix = 0;

function updatePortraitMix() {
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const overscan = 1.08;
  const frameW = Math.max(vw * overscan, (vh * 16 / 9) * overscan);
  const cropSide = Math.max(0, (frameW - vw) / (2 * frameW));
  portraitMix = clamp01((cropSide - 0.12) / (0.38 - 0.12));
}

updatePortraitMix();

// Progressive per-scene pre-warming so initial load only fetches Scene 1
const warmedScenes = new Set([1]);
const scenePrewarmGroups = {
  2: [layers.w12, layers.s2Scene, layers.s2Mid, layers.s2Near],
  3: [layers.w23, layers.s3Scene, layers.s3Mid, layers.s3Near],
  4: [layers.w34, layers.s4Scene, layers.s4Mid, layers.s4Near],
  5: [layers.w45L, layers.w45R, layers.s5Scene, layers.s5Mid, layers.s5Near],
};

function prewarmScene(num) {
  if (warmedScenes.has(num)) return;
  warmedScenes.add(num);
  const imgs = scenePrewarmGroups[num] || [];
  for (const img of imgs) {
    if (!img) continue;
    img.loading = 'eager';
    img.removeAttribute('fetchpriority');
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {});
    }
  }
}

function setSceneVisible(num, visible, clipPath = 'none') {
  const el = scenes[num];
  if (visible) {
    el.classList.add('is-active');
    el.removeAttribute('aria-hidden');
    el.style.clipPath = clipPath;
  } else {
    el.classList.remove('is-active');
    el.setAttribute('aria-hidden', 'true');
    el.style.clipPath = 'none';
  }
}

function setWipe(el, visible, transform = '') {
  if (!visible) {
    el.style.display = 'none';
    el.style.willChange = 'auto';
    el.style.transform = '';
    return;
  }
  el.style.display = 'block';
  el.style.willChange = 'transform';
  el.style.transform = transform;
}

function setCopyState(el, opacity, yOffsetPx = 0) {
  if (opacity <= 0.01) {
    el.classList.remove('is-visible');
    el.style.opacity = '0';
    el.style.transform = `translate3d(0, ${yOffsetPx}px, 0)`;
    return;
  }
  el.classList.add('is-visible');
  el.style.opacity = opacity.toFixed(3);
  el.style.transform = `translate3d(0, ${yOffsetPx}px, 0)`;
}

function render(p) {
  const reduced = isReducedMotion();
  const px = reduced ? 0 : ptrX;
  const py = reduced ? 0 : ptrY;
  const pm = portraitMix;

  progressFill.style.transform = `scaleX(${p.toFixed(4)})`;

  // Progressively warm upcoming scenes ahead of transitions
  if (!isScreenshot) {
    if (p > 0.02) prewarmScene(2);
    if (p > 0.22) prewarmScene(3);
    if (p > 0.44) prewarmScene(4);
    if (p > 0.66) prewarmScene(5);
  }

  // Subtle opening scroll cue fades out immediately once scrolling begins
  if (scrollCue) {
    const cueOp = 1 - smoothstep(0.005, 0.03, p);
    scrollCue.style.opacity = cueOp.toFixed(3);
    scrollCue.style.visibility = cueOp > 0.01 ? 'visible' : 'hidden';
  }

  // Top corner header: completely hidden at p = 0, revealed once scrolling starts
  const showHeader = p > 0.035;
  if (showHeader) {
    cornerHeader.classList.add('is-visible');
    cornerHeader.removeAttribute('inert');
  } else {
    cornerHeader.classList.remove('is-visible');
    cornerHeader.setAttribute('inert', '');
  }

  // ── Determine active scenes & strict clip boundaries ──
  // Scene 1: active [0, T12.end)
  const s1Active = p < T12.end;
  // Scene 2: active [T12.start, T23.end)
  const s2Active = p >= T12.start && p < T23.end;
  // Scene 3: active [T23.start, T34.end)
  const s3Active = p >= T23.start && p < T34.end;
  // Scene 4: active [T34.start, T45.mid)
  const s4Active = p >= T34.start && p < T45.mid;
  // Scene 5: active [T45.mid, 1]
  const s5Active = p >= T45.mid;

  // Narrow horizontal wipe travel slightly in portrait so wipes stay active across the narrow viewport
  const horizWipeSpan = lerp(72, 42, pm);

  // ── Transition 1 -> 2: Vertical Eucalyptus Trunk (Right -> Left) ──
  let s2Clip = 'none';
  if (p >= T12.start && p < T12.end) {
    const t = rangeT(p, T12.start, T12.end);
    const tx = lerp(horizWipeSpan, -horizWipeSpan, t);
    const seamPct = clamp01((50.8 + tx) / 100) * 100;
    setWipe(layers.w12, true, `translate3d(${tx.toFixed(2)}%, 0, 0) scale(1.06)`);
    s2Clip = `inset(0 0 0 ${seamPct.toFixed(2)}%)`;
  } else {
    setWipe(layers.w12, false);
  }

  // ── Transition 2 -> 3: Horizontal Cedar Beam (Bottom -> Top) ──
  let s3Clip = 'none';
  if (p >= T23.start && p < T23.end) {
    const t = rangeT(p, T23.start, T23.end);
    const ty = lerp(68, -68, t);
    const seamPct = clamp01((50.16 + ty) / 100) * 100;
    setWipe(layers.w23, true, `translate3d(0, ${ty.toFixed(2)}%, 0) scale(1.06)`);
    s3Clip = `inset(${seamPct.toFixed(2)}% 0 0 0)`;
  } else {
    setWipe(layers.w23, false);
  }

  // ── Transition 3 -> 4: Vertical Studio Column (Right -> Left) ──
  let s4Clip = 'none';
  if (p >= T34.start && p < T34.end) {
    const t = rangeT(p, T34.start, T34.end);
    const tx = lerp(horizWipeSpan, -horizWipeSpan, t);
    const seamPct = clamp01((50.0 + tx) / 100) * 100;
    setWipe(layers.w34, true, `translate3d(${tx.toFixed(2)}%, 0, 0) scale(1.06)`);
    s4Clip = `inset(0 0 0 ${seamPct.toFixed(2)}%)`;
  } else {
    setWipe(layers.w34, false);
  }

  // ── Transition 4 -> 5: Symmetrical Parting Studio Shutters ──
  if (p >= T45.start && p < T45.end) {
    const closeT = p < T45.mid
      ? smoothstep(T45.start, T45.mid, p)
      : 1 - smoothstep(T45.mid, T45.end, p);
    const doorOpenSpan = lerp(85, 52, pm);
    const leftTx = lerp(-doorOpenSpan, -17, closeT);
    const rightTx = lerp(doorOpenSpan, 17, closeT);
    setWipe(layers.w45L, true, `translate3d(${leftTx.toFixed(2)}%, 0, 0) scaleX(2.95)`);
    setWipe(layers.w45R, true, `translate3d(${rightTx.toFixed(2)}%, 0, 0) scaleX(2.95)`);
    layers.w45L.style.transformOrigin = 'left center';
    layers.w45R.style.transformOrigin = 'right center';
  } else {
    setWipe(layers.w45L, false);
    setWipe(layers.w45R, false);
  }

  // Apply scene visibility and clips
  setSceneVisible(1, s1Active);
  setSceneVisible(2, s2Active, s2Clip);
  setSceneVisible(3, s3Active, s3Clip);
  setSceneVisible(4, s4Active, s4Clip);
  setSceneVisible(5, s5Active);

  let anyCopyVisible = false;

  // ── Scene 1 Parallax & Monumental Z-Sandwiched Title ──
  if (s1Active) {
    const t = reduced ? 0 : rangeT(p, 0, T12.end);
    const scScale = lerp(1.04, 1.13, t);
    const scX = lerp(0, -1.6, t) + px * 0.7 + pm * 4.0;
    const scY = lerp(0, -1.2, t) + py * 0.5;
    layers.s1Scene.style.transform = `translate3d(${scX.toFixed(2)}%, ${scY.toFixed(2)}%, 0) scale(${scScale.toFixed(4)})`;

    // Midground crow & eucalyptus bough (pulled inward on portrait so crow sits prominently bottom-right)
    const midX = lerp(1.5, 9.5, t) - px * 1.4 - pm * 25.5;
    const midY = lerp(1.0, 5.5, t) - py * 1.0 + pm * 4.5;
    const midScale = lerp(1.02, 1.12, t);
    layers.s1Mid.style.transform = `translate3d(${midX.toFixed(2)}%, ${midY.toFixed(2)}%, 0) scale(${midScale.toFixed(4)})`;

    // Near-lens top-left foliage (tucked gently into top-left corner on portrait, clear of cover title)
    const nearX = lerp(-1.5, -14.0, t) - px * 2.4 + pm * 14.0;
    const nearY = lerp(-1.0, -9.0, t) - py * 1.6 - pm * 6.0;
    const nearScale = lerp(1.04, 1.18, t);
    layers.s1Near.style.transform = `translate3d(${nearX.toFixed(2)}%, ${nearY.toFixed(2)}%, 0) scale(${nearScale.toFixed(4)})`;

    // Cover title drifts upward & fades out cleanly as scroll begins
    const titleFade = 1 - smoothstep(0.02, 0.065, p);
    const titleY = reduced ? 0 : lerp(0, -7, rangeT(p, 0, 0.08));
    const titleScale = reduced ? 1 : lerp(1, 0.94, rangeT(p, 0, 0.08));
    layers.coverPlane.style.opacity = titleFade.toFixed(3);
    layers.coverPlane.style.visibility = titleFade > 0.01 ? 'visible' : 'hidden';
    layers.coverPlane.style.transform = `translate3d(${(-px * 0.45).toFixed(2)}%, ${(titleY - py * 0.35).toFixed(2)}%, 0) scale(${titleScale.toFixed(4)})`;
  }

  // ── Scene 2 Parallax & Copy (The Field) ──
  if (s2Active) {
    const t = reduced ? 0.5 : rangeT(p, T12.start, T23.end);
    // Pan scene left in portrait to frame the illuminated Blue Mountains escarpment & glowing camp lantern
    layers.s2Scene.style.transform = `translate3d(${(lerp(1.5, -1.8, t) + px * 0.6 - pm * 18.0).toFixed(2)}%, ${(lerp(0.8, -1.2, t) + py * 0.45).toFixed(2)}%, 0) scale(${lerp(1.04, 1.12, t).toFixed(4)})`;
    // Bottom-left sandstone ledge, backpack & rope: pull inward in portrait
    layers.s2Mid.style.transform = `translate3d(${(lerp(-1.5, -9.5, t) - px * 1.3 + pm * 25.0).toFixed(2)}%, ${(lerp(3.5, 9.0, t) - py * 0.9 + pm * 2.0).toFixed(2)}%, 0) scale(${lerp(1.03, 1.1, t).toFixed(4)})`;
    // Top-right eucalyptus bough: pull inward in portrait
    layers.s2Near.style.transform = `translate3d(${(lerp(2.0, 12.5, t) - px * 2.3 - pm * 22.0).toFixed(2)}%, ${(lerp(-2.0, -9.5, t) - py * 1.5).toFixed(2)}%, 0) scale(${lerp(1.04, 1.16, t).toFixed(4)})`;

    const c2Op = smoothstep(0.205, 0.245, p) * (1 - smoothstep(0.345, 0.382, p));
    const c2Y = reduced ? 0 : lerp(16, -12, rangeT(p, 0.21, 0.38));
    setCopyState(copies[2], c2Op, c2Y);
    if (c2Op > 0.05) anyCopyVisible = true;
  } else {
    setCopyState(copies[2], 0, 16);
  }

  // ── Scene 3 Parallax & Copy (The Turn — Japan) ──
  if (s3Active) {
    const t = reduced ? 0.5 : rangeT(p, T23.start, T34.end);
    // Pan scene right in portrait to center the lantern-lit Japanese alleyway
    layers.s3Scene.style.transform = `translate3d(${(lerp(-1.4, 1.6, t) + px * 0.6 + pm * 17.0).toFixed(2)}%, ${(lerp(1.2, -1.5, t) + py * 0.45).toFixed(2)}%, 0) scale(${lerp(1.04, 1.12, t).toFixed(4)})`;
    // Bottom-right cedar sill & laptop: pull inward in portrait
    layers.s3Mid.style.transform = `translate3d(${(lerp(2.0, 10.0, t) - px * 1.4 - pm * 26.5).toFixed(2)}%, ${(lerp(3.5, 9.5, t) - py * 0.9 + pm * 2.0).toFixed(2)}%, 0) scale(${lerp(1.03, 1.1, t).toFixed(4)})`;
    // Far-left cedar shoji window frame: pull inward in portrait
    layers.s3Near.style.transform = `translate3d(${(lerp(-1.5, -10.5, t) - px * 2.2 + pm * 24.0).toFixed(2)}%, ${(lerp(0, -3.5, t) - py * 1.4).toFixed(2)}%, 0) scale(${lerp(1.04, 1.14, t).toFixed(4)})`;

    const c3Op = smoothstep(0.425, 0.465, p) * (1 - smoothstep(0.565, 0.602, p));
    const c3Y = reduced ? 0 : lerp(16, -12, rangeT(p, 0.43, 0.60));
    setCopyState(copies[3], c3Op, c3Y);
    if (c3Op > 0.05) anyCopyVisible = true;
  } else {
    setCopyState(copies[3], 0, 16);
  }

  // ── Scene 4 Parallax & Copy (The Harness — Sydney Studio) ──
  if (s4Active) {
    const t = reduced ? 0.5 : rangeT(p, T34.start, T45.mid);
    // Pan scene left in portrait so the 3D floorplan monitor, blueprints & coral desk lamp take center stage
    layers.s4Scene.style.transform = `translate3d(${(lerp(1.5, -1.5, t) + px * 0.6 - pm * 27.0).toFixed(2)}%, ${(lerp(0.8, -1.0, t) + py * 0.45).toFixed(2)}%, 0) scale(${lerp(1.04, 1.12, t).toFixed(4)})`;
    // Bottom-left drafting table & mechanical keyboard: tuck neatly bottom-left in portrait
    layers.s4Mid.style.transform = `translate3d(${(lerp(-1.5, -8.5, t) - px * 1.3 + pm * 19.0).toFixed(2)}%, ${(lerp(3.0, 8.5, t) - py * 0.9 + pm * 6.0).toFixed(2)}%, 0) scale(${lerp(1.03, 1.1, t).toFixed(4)})`;
    // Top-right hanging pendant lamp: pull slightly inward in portrait
    layers.s4Near.style.transform = `translate3d(${(lerp(1.5, 9.5, t) - px * 2.2 - pm * 18.0).toFixed(2)}%, ${(lerp(-1.5, -8.5, t) - py * 1.4).toFixed(2)}%, 0) scale(${lerp(1.03, 1.13, t).toFixed(4)})`;

    const c4Op = smoothstep(0.645, 0.685, p) * (1 - smoothstep(0.79, 0.822, p));
    const c4Y = reduced ? 0 : lerp(16, -12, rangeT(p, 0.65, 0.82));
    setCopyState(copies[4], c4Op, c4Y);
    if (c4Op > 0.05) anyCopyVisible = true;
  } else {
    setCopyState(copies[4], 0, 16);
  }

  // ── Scene 5 Parallax & Finale Copy (Pre-Dawn Headland) ──
  if (s5Active) {
    const t = reduced ? 0.5 : rangeT(p, T45.mid, 1.0);
    layers.s5Scene.style.transform = `translate3d(${(lerp(0, 0, t) + px * 0.55 - pm * 8.0).toFixed(2)}%, ${(lerp(1.2, -1.2, t) + py * 0.4).toFixed(2)}%, 0) scale(${lerp(1.05, 1.12, t).toFixed(4)})`;
    // Bottom-left coastal headland rock: pull inward in portrait
    layers.s5Mid.style.transform = `translate3d(${(lerp(-1.0, -7.5, t) - px * 1.3 + pm * 25.0).toFixed(2)}%, ${(lerp(2.5, 7.5, t) - py * 0.85).toFixed(2)}%, 0) scale(${lerp(1.03, 1.1, t).toFixed(4)})`;
    // Far-right coastal crow silhouette: pull inward in portrait so crow overlooks the horizon
    layers.s5Near.style.transform = `translate3d(${(lerp(1.0, 7.5, t) - px * 2.1 - pm * 33.5).toFixed(2)}%, ${(lerp(1.5, 5.5, t) - py * 1.3).toFixed(2)}%, 0) scale(${lerp(1.03, 1.12, t).toFixed(4)})`;

    const c5Op = smoothstep(0.875, 0.915, p);
    const c5Y = reduced ? 0 : lerp(14, 0, smoothstep(0.875, 0.94, p));
    setCopyState(copies[5], c5Op, c5Y);
    if (c5Op > 0.05) anyCopyVisible = true;
  } else {
    setCopyState(copies[5], 0, 14);
  }

  if (copyLayer) {
    copyLayer.classList.toggle('has-copy', anyCopyVisible);
  }
}

// ── Scroll & Pointer Loops ──
function computeScrollP() {
  const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
  return clamp01(window.scrollY / maxScroll);
}

function tick() {
  if (forcedP !== null) {
    currentP = forcedP;
  } else if (isReducedMotion() || isScreenshot) {
    currentP = targetP;
  } else {
    currentP += (targetP - currentP) * 0.14;
    if (Math.abs(targetP - currentP) < 0.0001) currentP = targetP;
  }

  ptrX += (targetPtrX - ptrX) * 0.1;
  ptrY += (targetPtrY - ptrY) * 0.1;

  render(currentP);

  const settled =
    Math.abs(targetP - currentP) < 0.00015 &&
    Math.abs(targetPtrX - ptrX) < 0.001 &&
    Math.abs(targetPtrY - ptrY) < 0.001;

  if (!settled && !isScreenshot) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = null;
  }
}

function scheduleTick() {
  if (rafId === null) {
    rafId = requestAnimationFrame(tick);
  }
}

window.addEventListener('scroll', () => {
  if (forcedP !== null) return;
  targetP = computeScrollP();
  scheduleTick();
}, { passive: true });

window.addEventListener('resize', () => {
  updatePortraitMix();
  if (forcedP === null) targetP = computeScrollP();
  scheduleTick();
}, { passive: true });

if (!coarsePointerQuery.matches && !isScreenshot) {
  window.addEventListener('pointermove', (e) => {
    if (isReducedMotion()) return;
    targetPtrX = ((e.clientX / window.innerWidth) - 0.5) * 2;
    targetPtrY = ((e.clientY / window.innerHeight) - 0.5) * 2;
    scheduleTick();
  }, { passive: true });
}

// ── Interactive Controls (Wordmark + Native Dialogs) ──
brandHomeBtn?.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: isReducedMotion() ? 'auto' : 'smooth' });
});

document.querySelectorAll('[data-open-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-open-dialog');
    const dlg = document.getElementById(id);
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
  });
});

document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dlg = btn.closest('dialog');
    if (dlg) dlg.close();
  });
});

document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
});

// ── Boot Loader & Offscreen 4K Warm-Decode ──
function waitForImages(imgs, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let remaining = imgs.length;
    if (remaining === 0) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    const onOne = () => {
      remaining -= 1;
      if (remaining <= 0) {
        clearTimeout(timer);
        finish();
      }
    };
    for (const img of imgs) {
      if (img.complete && img.naturalWidth > 0) {
        onOne();
      } else {
        img.addEventListener('load', onOne, { once: true });
        img.addEventListener('error', onOne, { once: true });
      }
    }
  });
}

async function boot() {
  updatePortraitMix();
  if (forcedP !== null) {
    currentP = forcedP;
    targetP = forcedP;
  } else {
    targetP = computeScrollP();
    currentP = targetP;
  }
  render(currentP);

  // Determine which images are needed right now
  const activeImgs = isScreenshot
    ? Array.from(document.querySelectorAll('.scene.is-active img.layer, img.z-wipe')).filter(
        (img) => getComputedStyle(img).display !== 'none'
      )
    : [layers.s1Scene, layers.s1Mid, layers.s1Near];

  for (const img of activeImgs) {
    if (img) img.loading = 'eager';
  }

  await waitForImages(activeImgs, 12000);
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  if (isScreenshot) {
    loader.style.display = 'none';
    render(currentP);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.body.id = 'screenshot-ready';
      });
    });
  } else {
    loader.classList.add('is-ready');
  }
}

boot();
