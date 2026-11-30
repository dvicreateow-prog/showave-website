/* SHOWAVE wolf: wake motion (showave-wolf-eyes-2026-11-18)
   -----------------------------------------------------------------------------------------------------------------
   The wolf in the menu bars, title bars, the Home header and the Home welcome page rests with the open eyes of the
   official mark (the two Prism Wolf images carry them). At times it wakes for about 2.6 seconds: the eyes light up
   and, on Home, a light crosses the facets. Then it is still again.

     - Home (the header and the welcome page): once when it comes into view, then about once a minute while it is
       in view.
     - Menu bars and title bars: every few minutes, eyes only.
     - Pointing at, or tabbing to, the Home control or a lockup that opens About wakes that wolf at once.
     - Never while a stream is on air, connecting or unconfirmed (OpenLiveStream.streaming, the state the ON AIR
       lamps read), never when Windows asks for reduced motion, never in a window or frame that is not showing.

   Cost: nothing runs between wakes. One timer per window fires about once a minute on Home and every few minutes
   elsewhere; a wake adds a class for 2.8 seconds and the style sheet fades two small layers. No per-frame script.

   Pace: <html data-showave-logo-motion="off | calm | lively">; anything else is calm. Nothing sets it yet: it is
   the hook for a Preferences setting. The Windows icon, the browser tab icon, the presenter view and everything
   sent to output screens never move. */
(function installShowaveWolfMotion(global) {
  'use strict';
  const doc = global.document;
  if (!doc || global.ShowaveWolfMotion) return;
  const VERSION = 'wolf-eyes-1';
  const WAKE_MS = 2600;      // the style sheet's animation length
  const AGAIN_MS = 20000;    // a wolf that comes back into view within this time stays still
  const POINT_MS = 4000;     // pointing at the same wolf again within this time does nothing
  const PACE = { calm: { home: [55, 75], bar: [180, 300] }, lively: { home: [20, 30], bar: [60, 90] } };   // seconds
  const HOME = '.home-brand .showave-mark, .showave-start-mark';
  const BAR = '#showaveHomeButton .showave-mark, .showave-brand-lockup:not(.showave-about-lockup) .showave-mark';
  const POINT = '.home-brand, #showaveHomeButton, .showave-brand-lockup[role="button"]';
  const still = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const now = () => global.performance.now();

  if (!doc.querySelector('link[data-showave-wolf-motion]')) {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'showave-wolf-motion.css?v=' + VERSION;
    link.setAttribute('data-showave-wolf-motion', '');
    (doc.head || doc.documentElement).appendChild(link);
  }

  function mode() {
    const value = doc.documentElement.getAttribute('data-showave-logo-motion');
    return value === 'off' || value === 'lively' ? value : 'calm';
  }

  /* Every SHOWAVE window this one can reach: itself, the windows it sits in, the window that opened it, and their
     frames. A stream started in SHOWAVE Broadcast keeps the wolf still in the Show window too, and the other way. */
  function reachable() {
    const list = [];
    const add = w => { try { if (w && !list.includes(w) && w.location.origin === global.location.origin) list.push(w); } catch (_) { /* another origin */ } };
    add(global);
    try { add(global.parent); add(global.top); } catch (_) { /* another origin */ }
    try { if (global.opener) { add(global.opener); add(global.opener.top); } } catch (_) { /* another origin */ }
    for (let i = 0; i < list.length && list.length < 24; i++) {
      try { const frames = list[i].frames; for (let k = 0; k < frames.length && list.length < 24; k++) add(frames[k]); } catch (_) { /* gone */ }
    }
    return list;
  }
  function onAir() {
    return reachable().some(w => {
      try {
        const state = w.OpenLiveStream && w.OpenLiveStream.streaming && w.OpenLiveStream.streaming.getState();
        return !!(state && (state.onAir || state.connecting || state.uncertain));
      } catch (_) { return false; }
    });
  }

  const shows = node => node.getClientRects().length > 0 &&
    (typeof node.checkVisibility !== 'function' || node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  function seen(el) {
    if (doc.visibilityState !== 'visible' || !el.isConnected || !shows(el)) return false;
    try {
      for (let w = global; w.parent && w.parent !== w; w = w.parent) {
        const frame = w.frameElement;
        if (!frame) break;
        if (!shows(frame)) return false;
      }
    } catch (_) { /* a frame of another origin: its own page decides */ }
    return true;
  }

  const awake = new WeakMap(), lastWake = new WeakMap();
  const since = el => now() - (lastWake.has(el) ? lastWake.get(el) : -Infinity);
  function wake(el) {
    if (awake.has(el)) return false;
    el.classList.add('is-awake');
    lastWake.set(el, now());
    awake.set(el, global.setTimeout(() => { awake.delete(el); el.classList.remove('is-awake'); }, WAKE_MS + 200));
    return true;
  }
  const may = () => mode() !== 'off' && !still.matches && !onAir();
  function round(selector, gap) {
    if (!may()) return 0;
    let count = 0;
    doc.querySelectorAll(selector).forEach(el => { if (since(el) >= gap && seen(el) && wake(el)) count++; });
    return count;
  }

  let timer = 0;
  const pace = () => PACE[mode() === 'lively' ? 'lively' : 'calm'];
  function plan() {
    if (timer) return;
    const home = Array.prototype.some.call(doc.querySelectorAll(HOME), seen);
    const span = home ? pace().home : pace().bar;
    timer = global.setTimeout(tick, (span[0] + Math.random() * (span[1] - span[0])) * 1000);
  }
  function tick() {
    timer = 0;
    watch();
    round(HOME, 0);
    round(BAR, pace().bar[0] * 1000);
    plan();
  }

  /* Home wolves wake when they come into view: the Home page opening, the welcome page being shown again. */
  const watched = new WeakSet(), wired = new WeakSet();
  const observer = typeof global.IntersectionObserver === 'function' ? new global.IntersectionObserver(entries => {
    let any = false;
    entries.forEach(entry => {
      const el = entry.target;
      if (!entry.isIntersecting || since(el) < AGAIN_MS) return;
      any = true;
      global.setTimeout(() => { if (may() && seen(el)) wake(el); }, 350);
    });
    if (any) { global.clearTimeout(timer); timer = 0; global.setTimeout(plan, 400); }
  }) : null;
  function pointed(event) {
    const el = event.currentTarget.querySelector('.showave-mark');
    if (el && since(el) >= POINT_MS && may() && seen(el)) wake(el);
  }
  function watch() {
    doc.querySelectorAll(HOME).forEach(el => { if (!watched.has(el)) { watched.add(el); if (observer) observer.observe(el); } });
    doc.querySelectorAll(POINT).forEach(host => {
      if (wired.has(host)) return;
      wired.add(host);
      host.addEventListener('pointerenter', pointed);
      host.addEventListener('focus', pointed);
    });
  }

  function start() {
    watch();
    if (!observer) round(HOME, 0);
    plan();
  }
  global.ShowaveWolfMotion = Object.freeze({
    version: VERSION,
    mode,
    onAir,
    /* Wake every wolf showing in this window now, if the rules above allow it. Returns how many woke. */
    wake() { watch(); return round(HOME + ', ' + BAR, 0); }
  });
  if (doc.readyState === 'complete') start();
  else global.addEventListener('load', start, { once: true });
})(window);
