/* Pointer half of openlive-depth-polish.css. Writes --sw-tilt-x/-y (-1..1
 * about the hovered box's centre) on ONE element at a time, once per frame,
 * and marks it .sw-depth-tilt; a pressed pad gets .sw-depth-press. It never
 * reads or changes Clip, Layer or Show state; every handler is passive and
 * listens in the capture phase, so no app handler can stop it or be stopped
 * by it. Touch input and reduced motion leave the UI static. */
(function installDepthPolish(global) {
  'use strict';
  if (global.OpenLiveDepthPolish || !global.document) return;
  const doc = global.document;
  const motion = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : {matches: false};
  const TILT = '#gridTable .clip:not(.empty), #showave-start-panel .showave-start-hero';
  const PAD = '#gridTable .clip:not(.empty)';
  let host = null, rect = null, frame = 0, x = 0, y = 0, pressed = null;

  function clear(node) {
    if (!node) return;
    node.classList.remove('sw-depth-tilt');
    node.style.removeProperty('--sw-tilt-x');
    node.style.removeProperty('--sw-tilt-y');
  }
  function release() {
    if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
    clear(host); host = null; rect = null;
  }
  function unpress() {
    if (pressed) pressed.classList.remove('sw-depth-press');
    pressed = null;
  }
  function paint() {
    frame = 0;
    if (!host || !host.isConnected) { release(); return; }
    // A transformed box reports its tilted bounds; measure once per hover.
    rect = rect || host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.max(-1, Math.min(1, (x - rect.left) / rect.width * 2 - 1));
    const ny = Math.max(-1, Math.min(1, (y - rect.top) / rect.height * 2 - 1));
    host.style.setProperty('--sw-tilt-x', nx.toFixed(3));
    host.style.setProperty('--sw-tilt-y', ny.toFixed(3));
    host.classList.add('sw-depth-tilt');
  }
  function track(event) {
    if (motion.matches || event.pointerType === 'touch') { if (host) release(); return; }
    const target = event.target instanceof Element ? event.target.closest(TILT) : null;
    // Hysteresis: inside the untilted box the current host keeps the pointer
    // even where the tilted geometry no longer covers it.
    const inside = host && rect && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (target !== host && !(target === null && inside)) { release(); host = target; }
    if (!host || event.buttons) return;
    x = event.clientX; y = event.clientY;
    if (!frame) frame = global.requestAnimationFrame(paint);
  }
  function press(event) {
    unpress();
    if (motion.matches || event.button !== 0) return;
    const pad = event.target instanceof Element ? event.target.closest(PAD) : null;
    if (!pad) return;
    pressed = pad;
    pad.classList.add('sw-depth-press');
  }

  const quiet = {passive: true, capture: true};
  doc.addEventListener('pointermove', track, quiet);
  doc.addEventListener('pointerdown', press, quiet);
  doc.addEventListener('pointerup', unpress, quiet);
  doc.addEventListener('pointercancel', () => { unpress(); release(); }, quiet);
  // Leaving the window reports pointerout with no relatedTarget.
  doc.addEventListener('pointerout', event => { if (!event.relatedTarget) release(); }, quiet);
  // A native drag swallows pointer events for the whole gesture, so the pad
  // has to stand down on drag itself, as the hover bloom does.
  doc.addEventListener('dragstart', () => { unpress(); release(); }, true);
  global.addEventListener('blur', () => { unpress(); release(); });
  global.addEventListener('scroll', () => { rect = null; }, {passive: true, capture: true});
  global.addEventListener('resize', () => { rect = null; }, {passive: true});
  if (motion.addEventListener) motion.addEventListener('change', () => { if (motion.matches) { unpress(); release(); } });
  global.OpenLiveDepthPolish = Object.freeze({release});
})(window);

/* One top bar for hosted tools (2026-11-02): openlive-tool-bar.js lifts the
 * active tool's menu bar into SHOWAVE's top bar and removes the tools' old logo
 * lockups. It runs only in the main window. */
(function loadToolBar(global) {
  'use strict';
  const doc = global.document;
  if (!doc || global.parent !== global || doc.getElementById('showave-tool-bar-script')) return;
  const script = doc.createElement('script');
  script.id = 'showave-tool-bar-script';
  script.src = 'openlive-tool-bar.js?v=one-bar-1';
  script.defer = true;
  (doc.head || doc.documentElement).appendChild(script);
})(window);
