/* The website's complete V6 globe engine and visual layers, hosted in Home.
   Local modules only; no providers, devices, outputs or private state. */
import { r as createWebsiteGlobe } from './assets/home-globe/africa-globe.js?v=home-website-engine-v6';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const FRAME_MS = 1000 / 20;
let panel = null, scene = null, stage = null, canvas = null, globe = null;
let requested = false, inView = true, sizing = null, visibility = null, listenersBound = false;
let frameRequest = 0, frameTimer = 0, lastTime = 0, elapsed = 0;
let updates = 0, created = 0, disposed = 0, lastError = null, rendererAttached = false;
const paused = () => reducedMotion.matches || document.body.classList.contains('motion-paused');
function panelVisible() {
  return !!(requested && panel?.isConnected && scene?.isConnected && !scene.hidden &&
    !panel.closest('[hidden]') && panel.offsetWidth && panel.offsetHeight && inView);
}
function drawable() { return panelVisible() && !document.hidden; }
function stopFrame() {
  if (frameRequest) cancelAnimationFrame(frameRequest);
  if (frameTimer) clearTimeout(frameTimer);
  frameRequest = frameTimer = 0;
  lastTime = 0;
  scene?.classList.add('is-motion-idle');
}
function schedule() {
  if (frameRequest || frameTimer || !globe || !drawable() || paused()) return;
  frameTimer = setTimeout(() => {
    frameTimer = 0;
    if (drawable() && !paused()) frameRequest = requestAnimationFrame(draw);
  }, FRAME_MS);
}
function draw(time = performance.now(), forceDraw = false) {
  frameRequest = 0;
  if (!globe || !drawable()) return;
  const moving = !paused();
  const delta = moving && lastTime ? Math.min(100, Math.max(0, time - lastTime)) : 0;
  lastTime = time;
  elapsed += delta;
  scene.classList.toggle('is-motion-idle', !moving);
  globe.update({ deltaTime: delta, forceDraw });
  updates += 1;
  schedule();
}
// Keep the large square in Home's bottom-right corner; the card clips its outer rim.
function homeGlobeFrame(width, height) {
  if (!(Number.isFinite(width) && Number.isFinite(height) && width >= 2 && height >= 2)) return null;
  const inset = Math.min(12, Math.min(width, height) * 0.025);
  const size = Math.max(1, Math.floor(Math.min(width, height) - 2 * inset));
  const sphereRadius = size * 0.42;
  const bottomCrop = Math.min(20, size * 0.042);
  return { left: width * 0.88 - size / 2, top: height - sphereRadius + bottomCrop - size / 2, size };
}
function resize() {
  if (!globe || !drawable()) return;
  const bounds = panel.getBoundingClientRect();
  const frame = homeGlobeFrame(bounds.width, bounds.height);
  if (!frame) return;
  Object.assign(stage.style, { left: frame.left + 'px', right: 'auto', top: frame.top + 'px',
    bottom: 'auto', width: frame.size + 'px', height: frame.size + 'px' });
  stage.style.setProperty('--showave-globe-unit', frame.size * 0.01635 + 'px');
  globe.resize(frame.size, frame.size);
  stopFrame();
  draw(performance.now(), true);
}
function attachRenderer() {
  if (!globe || rendererAttached) return;
  if (canvas.parentElement !== stage) stage.append(canvas);
  canvas = globe.attach(canvas) || canvas;
  canvas.tabIndex = -1; canvas.setAttribute('aria-hidden', 'true');
  rendererAttached = true;
}
function detachRenderer() { if (globe && rendererAttached) { globe.detach(); rendererAttached = false; } }
function visibilityChanged() { if (!drawable()) { stopFrame(); detachRenderer(); } else { attachRenderer(); resize(); } }
function motionChanged() { stopFrame(); if (drawable()) draw(performance.now(), true); }
function appearanceChanged() { if (drawable()) draw(performance.now(), true); }
function bindListeners() {
  if (listenersBound) return;
  listenersBound = true;
  document.addEventListener('visibilitychange', visibilityChanged);
  reducedMotion.addEventListener('change', motionChanged);
  document.addEventListener('showave:motion', motionChanged);
  window.addEventListener('openlive:appearancechange', appearanceChanged);
  window.addEventListener('pagehide', hide);
}
function unbindListeners() {
  if (!listenersBound) return;
  listenersBound = false;
  document.removeEventListener('visibilitychange', visibilityChanged);
  reducedMotion.removeEventListener('change', motionChanged);
  document.removeEventListener('showave:motion', motionChanged);
  window.removeEventListener('openlive:appearancechange', appearanceChanged);
  window.removeEventListener('pagehide', hide);
}
function mount(nextPanel) {
  panel = nextPanel;
  scene = document.createElement('div');
  scene.className = 'showave-home-globe-scene showave-home-electric-globe showave-home-globe-contained showave-home-website-globe';
  scene.setAttribute('aria-hidden', 'true');
  scene.setAttribute('inert', '');
  stage = document.createElement('div');
  stage.className = 'showave-home-globe-stage';
  stage.innerHTML = '<div class="home-hero-globe-shadow-grp"><div class="home-hero-globe-shadow orange"></div><div class="home-hero-globe-shadow blue"></div><div class="home-hero-globe-shadow blue-plus"></div><div class="home-hero-globe-shadow orange-plus"></div><div class="home-hero-globe-blur"><img src="assets/home-globe/start-blur.avif" alt="" decoding="async"></div></div>';
  canvas = document.createElement('canvas');
  canvas.className = 'home-hero-canvas';
  canvas.tabIndex = -1;
  canvas.setAttribute('aria-hidden', 'true');
  stage.append(canvas);
  scene.append(stage);
  panel.prepend(scene);
  // The website's minimum2.7 camera with1.08 scale preserves Home's enlarged sphere.
  // A 1.5 pixel-ratio floor supersamples the 0.6-degree dots so the upper limb does not moire at DPR 1.
  globe = createWebsiteGlobe(canvas, { cameraZ: 2.7, globeScale: 1.08, enableControls: false, keepOriginInView: true, minPixelRatio: 1.5 });
  rendererAttached = true;
  globe.setLabelsVisible(false);
  canvas.tabIndex = -1; canvas.setAttribute('aria-hidden', 'true');
  created += 1;
  sizing = new ResizeObserver(resize);
  sizing.observe(panel);
  if ('IntersectionObserver' in window) {
    visibility = new IntersectionObserver(entries => { inView = !!entries[0]?.isIntersecting; visibilityChanged(); });
    visibility.observe(stage);
  }
  bindListeners();
}
export async function show(nextPanel) {
  if (!(nextPanel instanceof HTMLElement) || nextPanel.id !== 'showave-start-panel') return state();
  if (panel && panel !== nextPanel) destroy();
  requested = true;
  try { if (!scene) mount(nextPanel); scene.hidden = false; lastError = null; attachRenderer(); resize(); }
  catch (error) { lastError = error?.message || String(error); stopFrame(); }
  return state();
}
export function hide() { requested = false; stopFrame(); detachRenderer(); if (scene) scene.hidden = true; return state(); }
export function destroy() {
  hide(); sizing?.disconnect(); visibility?.disconnect(); sizing = visibility = null;
  unbindListeners(); if (globe) { globe.destroy(); disposed += 1; }
  scene?.remove(); panel = scene = stage = canvas = globe = null; inView = true; elapsed = 0; rendererAttached = false;
  return state();
}
export function state() {
  return Object.freeze({ requested, visible: panelVisible(), documentHidden: document.hidden,
    activeFrameRequest: !!(frameRequest || frameTimer), reducedMotion: reducedMotion.matches,
    warming: false, pendingImport: false, pendingStaticRefresh: false, settled: !!globe,
    imported: true, renderer: canvas?.dataset.showaveRenderer || null,
    canvasCount: scene?.querySelectorAll('canvas').length || 0, labelCount: scene?.querySelectorAll('.globe-label-text').length || 0,
    updates, created, disposed, connected: !!scene?.isConnected, error: lastError,
    maxFramesPerSecond: 20, minPixelRatio: 1.5, maxPixelRatio: 1.5, worldPoints: Number(canvas?.dataset.showaveWorldPoints) || 0,
    logoPoints: Number(canvas?.dataset.showaveAfricaPoints) || 0, routeEffect: canvas?.dataset.showaveRouteEffect || null,
    routeEffectPoints: Number(canvas?.dataset.showaveRouteEffectPoints) || 0 });
}
window.ShowaveHomeGlobe = Object.freeze({ show, hide, destroy, state });
