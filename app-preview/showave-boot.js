/* SHOWAVE start (2026-11-17, second version: one start screen).
   Loaded first in the Show page's head. It keeps one honest record of the start, window.__showaveBoot, and keeps the
   page out of sight until it is ready, so SHOWAVE never opens half built. Ready means, in this order:
     scripts  every start script has run or failed (the count is real: scripts loaded of scripts listed)
     load     the page's load event (styles and pictures the page asked for)
     fonts    fonts settled
     home     what the page started at once (Home's recent Shows and its globe) has finished
     settle   the top-level layout has stopped changing (no resize for QUIET_MS)
     ready
   There is one start screen, never two:
   - Desktop app, first load ("plain"): the shell's small start window is the start screen, so this page draws none.
     Its body stays hidden, nothing is painted, until it is ready. A shell that takes the start record
     (OpenLiveDesktop.startProgress) keeps the window hidden until then and shows the progress in its start window.
     An older shell shows the window at its first layout whatever the page does (measured: Electron's ready-to-show
     cannot be delayed by a page), so there the window is plain dark until the page is ready and then fades in.
   - Browser app, and a reload inside the desktop app where no start window exists ("card"): this page shows the
     SHOWAVE start card, for at least MIN_MS; its bar never runs ahead of the real progress or of that time.
   A window that loads hidden keeps laying out and drawing (measured: 60 frames a second, ResizeObserver firing), so
   the page is settled when it appears. A start that is still getting somewhere is never cut short, however slow the
   PC: every single wait has a cap, and the page gives up (shows itself as it is, and says so in its record) only when
   nothing has progressed for IDLE_LIMIT or after HARD_LIMIT; a CSS rule shows the page even if this script stops.
   It reads and writes no files and no storage. */
(function (global) {
  'use strict';
  if (global.__showaveBoot) return;
  const doc = global.document, root = doc.documentElement;
  const desktop = !!global.OpenLiveDesktop;
  // A shell that takes the start record holds the window hidden until "ready" and shows the progress itself.
  const report = desktop && typeof global.OpenLiveDesktop.startProgress === 'function' ? global.OpenLiveDesktop.startProgress : null;
  let firstLoad = true;
  try {
    const nav = global.performance.getEntriesByType('navigation')[0];
    firstLoad = (!nav || nav.type === 'navigate') && global.history.length <= 1;
  } catch (error) { /* treated as a first load */ }
  const mode = desktop && firstLoad ? 'plain' : 'card';
  // A start that is still getting somewhere is never cut short: the page gives up only when nothing has progressed for
  // IDLE_LIMIT (every single wait below is capped well under that), or after HARD_LIMIT whatever happens.
  const MIN_MS = 3000, IDLE_LIMIT = 12000, HARD_LIMIT = 60000, FAILSAFE_S = 65, FONTS_CAP = 4000, SCRIPTS_CAP = 5000,
    HOME_GRACE = 1200, QUIET_MS = 300, QUIET_CAP = 2000, PAINT_CAP = 400, UNCOVER_CAP = 2500;
  const ATTR = 'data-showave-boot'; // on <html>: plain | card | card-on (an attribute survives a className rewrite)
  const now = () => (global.performance && performance.now ? performance.now() : Date.now());
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const capped = (promise, ms) => Promise.race([Promise.resolve(promise).catch(() => {}), wait(ms)]);
  // A frame, or 50 ms when the page is too busy to draw one, so settling never waits on drawing.
  // boot.frames counts which of the two answered.
  const frame = () => new Promise(resolve => {
    let done = false;
    const end = real => { if (done) return; done = true; if (real) boot.frames.drawn++; else boot.frames.timed++; resolve(); };
    try { requestAnimationFrame(() => end(true)); } catch (error) { /* no frames */ }
    setTimeout(() => end(false), 50);
  });
  // Real frames only, bounded by capMs.
  const realFrames = (count, capMs) => new Promise(resolve => {
    let left = count, done = false;
    const end = () => { if (!done) { done = true; resolve(left <= 0); } };
    const step = () => { boot.frames.drawn++; if (--left <= 0) end(); else requestAnimationFrame(step); };
    try { requestAnimationFrame(step); } catch (error) { end(); }
    setTimeout(end, capMs);
  });

  const holds = [];
  let homeSeen = false, cover = null, textNode = null, countNode = null, barNode = null, painted = false, ticker = 0;
  let lastProgress = now(); // a start script loaded, a stage reached or a held piece of work finished
  const progressed = () => { lastProgress = now(); };
  const boot = {
    v: 2, mode, stage: 'page', total: 0, done: 0, failed: 0, waiting: '', ready: false, timedOut: false, uncovered: false,
    startedAt: now(), readyAt: 0, times: {}, frames: { drawn: 0, timed: 0 }, resizes: 0,
    // index.html's loader hands over each start script before it is added to the page.
    add(script) {
      if (!script || typeof script.addEventListener !== 'function' || boot.ready) return;
      boot.total++;
      let counted = false;
      const count = failed => { if (counted) return; counted = true; boot.done++; if (failed) boot.failed++; progressed(); changed(); };
      script.addEventListener('load', () => count(false), { once: true });
      script.addEventListener('error', () => count(true), { once: true });
      paint();
    },
    // Work the page started at once and must finish before the page is shown (label: 'home', ...). capMs bounds it.
    hold(label, promise, capMs) {
      if (boot.ready || boot.timedOut) return;
      const name = String(label || 'work').slice(0, 24);
      if (name === 'home') homeSeen = true;
      const entry = { name, settled: false };
      entry.promise = capped(promise, Math.max(0, Math.min(Number(capMs) || 5000, 10000))).then(() => { entry.settled = true; progressed(); changed(); });
      holds.push(entry);
      progressed();
      changed();
    }
  };
  Object.defineProperty(global, '__showaveBoot', { value: boot, configurable: false, writable: false, enumerable: false });

  // Out of sight from the first moment. The failsafe animation shows the body after FAILSAFE_S even if this script dies.
  root.setAttribute(ATTR, mode);
  const style = doc.createElement('style');
  style.id = 'showave-boot-style';
  style.textContent = `
html[${ATTR}="plain"]{background:#151519}
html[${ATTR}^="card"]{background:#0c0f15}
html[${ATTR}="plain"] body,html[${ATTR}="card"] body{visibility:hidden;animation:showave-boot-failsafe 1ms step-end ${FAILSAFE_S}s forwards}
@keyframes showave-boot-failsafe{to{visibility:visible}}
#showave-boot{position:fixed;inset:0;z-index:2147483647;width:auto;height:auto;max-width:none;max-height:none;margin:0;padding:0;border:0;
  overflow:hidden;display:block;color:#e9edf5;font-family:'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;cursor:progress;
  background:radial-gradient(120% 150% at 30% 35%,#1b2535 0%,#121823 46%,#0c0f15 100%);opacity:1;transition:opacity .18s ease}
#showave-boot.sb-plain{background:#151519;cursor:default}
#showave-boot::backdrop{display:none}
#showave-boot.out{opacity:0}
#showave-boot .sb-card{position:absolute;left:50%;top:46%;width:560px;height:220px;transform:translate(-50%,-50%)}
#showave-boot .sb-glow{position:absolute;left:-120px;top:-110px;width:440px;height:440px;border-radius:50%;
  background:radial-gradient(circle,rgba(156,77,255,.20),rgba(156,77,255,0) 62%);pointer-events:none}
#showave-boot .sb-mark{position:absolute;left:0;top:10px;width:196px;height:199px;filter:drop-shadow(0 8px 18px rgba(0,0,0,.45))}
#showave-boot .sb-rule{position:absolute;left:206px;top:72px;width:3px;height:76px;border-radius:2px;
  background:linear-gradient(180deg,#3fe28e,#22c9ff,#4a6bff,#9c4dff,#ff3d7f,#ff8a2a,#ffd33d)}
#showave-boot .sb-brand{position:absolute;left:226px;top:72px;font-family:Bahnschrift,'Segoe UI',system-ui,sans-serif}
#showave-boot .sb-word{font-size:50px;font-weight:600;letter-spacing:.16em;line-height:1}
#showave-boot .sb-sub{margin-top:13px;font-size:11px;letter-spacing:.26em;color:#9aa6ba;text-transform:uppercase}
#showave-boot .sb-foot{position:absolute;left:50%;top:calc(46% + 140px);width:560px;transform:translateX(-50%)}
#showave-boot .sb-line{display:flex;justify-content:space-between;gap:16px;font-size:12px;color:#c3cbd8;
  font-variant-numeric:tabular-nums;white-space:nowrap}
#showave-boot .sb-line span:first-child{overflow:hidden;text-overflow:ellipsis}
#showave-boot .sb-line span:last-child{color:#7d889b}
#showave-boot .sb-bar{position:relative;margin-top:10px;height:3px;border-radius:2px;background:rgba(255,255,255,.08);overflow:hidden}
#showave-boot .sb-bar i{position:absolute;left:0;top:0;bottom:0;width:100%;transform-origin:0 50%;transform:scaleX(0);
  background:linear-gradient(90deg,#22c9ff,#9c4dff,#ff3d7f,#ffd33d);transition:transform .25s linear}
@media (max-width:640px){#showave-boot .sb-card,#showave-boot .sb-foot{width:calc(100% - 32px)}
  #showave-boot .sb-card{transform:translate(-50%,-50%) scale(.72);transform-origin:center}}
@media (prefers-reduced-motion:reduce){#showave-boot,#showave-boot .sb-bar i{transition:none}}
`;
  (doc.head || root).appendChild(style);
  // The card's wolf is fetched now, before the page queues its start scripts (which would make it wait behind them).
  const WOLF = 'assets/brand/showave-prism-wolf.svg';
  if (mode === 'card') { try { const early = new Image(); early.fetchPriority = 'high'; early.src = WOLF; } catch (error) { /* drawn when it arrives */ } }

  // While the body is hidden nothing in it can take the keyboard focus. What the page asked to focus meanwhile (Home's
  // first button) is remembered and focused when the page appears; the browser's own focus() is put back then.
  let focusWanted = null, focusWrapper = null;
  const nativeFocus = global.HTMLElement && global.HTMLElement.prototype.focus;
  if (mode === 'plain' && typeof nativeFocus === 'function') {
    focusWrapper = function focus(options) {
      const result = nativeFocus.call(this, options);
      focusWanted = doc.activeElement === this ? null : this;
      return result;
    };
    try { global.HTMLElement.prototype.focus = focusWrapper; } catch (error) { focusWrapper = null; }
  }
  function restoreFocus() {
    if (!focusWrapper) return;
    try { if (global.HTMLElement.prototype.focus === focusWrapper) global.HTMLElement.prototype.focus = nativeFocus; } catch (error) { /* left as is */ }
    focusWrapper = null;
    const target = focusWanted; focusWanted = null;
    if (target && target.isConnected && (!doc.activeElement || doc.activeElement === doc.body)) {
      try { nativeFocus.call(target, { preventScroll: true }); } catch (error) { /* focus stays where it is */ }
    }
  }

  // The first frame with content that was really drawn (in "plain" that is the first frame after the body is shown).
  const firstPaint = new Promise(resolve => {
    try {
      const observer = new PerformanceObserver(list => {
        if (list.getEntries().some(entry => entry.name === 'first-contentful-paint')) { observer.disconnect(); resolve(true); }
      });
      observer.observe({ type: 'paint', buffered: true });
    } catch (error) { resolve(false); }
  });

  const STAGE_TEXT = { page: 'Starting\u2026', scripts: 'Loading the interface', load: 'Loading styles and pictures',
    fonts: 'Applying fonts and your design', home: 'Preparing Home', settle: 'Settling the interface', ready: 'Ready' };
  function progress() {
    switch (boot.stage) {
      case 'page': return 0.04;
      case 'scripts': return 0.06 + 0.76 * (boot.total ? boot.done / boot.total : 0);
      case 'load': return 0.84;
      case 'fonts': return 0.88;
      case 'home': return 0.93;
      case 'settle': return 0.97;
      default: return 1;
    }
  }
  // The record changed: tell the shell (only what differs from the last report) and redraw the card.
  let lastReport = '';
  function changed() {
    if (report && mode === 'plain') {
      const pending = holds.find(entry => !entry.settled);
      const state = { stage: boot.stage, total: boot.total, done: boot.done, failed: boot.failed,
        waiting: boot.stage === 'home' && pending ? pending.name : '', ready: boot.ready, timedOut: boot.timedOut };
      const key = JSON.stringify(state);
      if (key !== lastReport) { lastReport = key; try { report(state); } catch (error) { /* the start window keeps its last line */ } }
    }
    paint();
  }
  let paintQueued = false;
  function paint() {
    if (!cover || !barNode || paintQueued) return;
    paintQueued = true;
    const run = () => {
      if (!paintQueued) return;
      paintQueued = false;
      if (!cover || !barNode) return;
      const pending = holds.find(entry => !entry.settled);
      boot.waiting = boot.stage === 'home' && pending ? pending.name : '';
      let text = STAGE_TEXT[boot.stage] || STAGE_TEXT.page;
      if (boot.stage === 'home' && pending && pending.name !== 'home') text = 'Finishing';
      let count = '';
      if (boot.stage === 'scripts' && boot.total) count = boot.done + ' of ' + boot.total;
      if (boot.failed) count = (count ? count + ' \u00b7 ' : '') + boot.failed + (boot.failed === 1 ? ' part' : ' parts') + ' did not load';
      textNode.textContent = text;
      countNode.textContent = count;
      // Never ahead of the real progress, and never ahead of the MIN_MS the card stays for.
      const shown = boot.ready ? 1 : Math.min(progress(), (now() - boot.startedAt) / MIN_MS);
      barNode.style.transform = 'scaleX(' + Math.max(0, Math.min(1, shown)).toFixed(3) + ')';
    };
    if (painted) { try { requestAnimationFrame(run); } catch (error) { run(); } setTimeout(run, 60); }
    else { painted = true; run(); }
  }

  // The start card (card mode), or a plain cover of the window's own colour that only fades away (plain mode under
  // an older shell).
  function mountCover(plain) {
    if (cover || boot.uncovered || !doc.body) return;
    cover = doc.createElement('div');
    cover.id = 'showave-boot';
    if (plain) { cover.className = 'sb-plain'; cover.setAttribute('aria-hidden', 'true'); }
    else {
      cover.setAttribute('role', 'status');
      cover.setAttribute('aria-live', 'polite');
      cover.setAttribute('aria-label', 'SHOWAVE is starting');
      cover.innerHTML = '<div class="sb-card"><div class="sb-glow"></div>' +
        '<img class="sb-mark" src="' + WOLF + '" alt="" width="196" height="199" fetchpriority="high">' +
        '<div class="sb-rule"></div><div class="sb-brand"><div class="sb-word">SHOWAVE</div>' +
        '<div class="sb-sub">Live Preview &middot; Afro Unity Group</div></div></div>' +
        '<div class="sb-foot"><div class="sb-line"><span id="showave-boot-text">Starting&hellip;</span><span id="showave-boot-count"></span></div>' +
        '<div class="sb-bar" aria-hidden="true"><i></i></div></div>';
      textNode = cover.querySelector('#showave-boot-text');
      countNode = cover.querySelector('#showave-boot-count');
      barNode = cover.querySelector('.sb-bar i');
    }
    doc.body.appendChild(cover);
    // The top layer keeps the cover above anything the start scripts add; without popovers the z-index does it.
    if (typeof cover.showPopover === 'function') {
      try { cover.setAttribute('popover', 'manual'); cover.showPopover(); } catch (error) { cover.removeAttribute('popover'); }
    }
    if (!plain) {
      root.setAttribute(ATTR, 'card-on'); // the body is drawn again, under the card
      ticker = setInterval(paint, 100);   // the bar keeps its pace between the real steps
      paint();
    }
  }

  function removeCover(fade) {
    const node = cover; cover = null; textNode = countNode = barNode = null;
    if (ticker) { clearInterval(ticker); ticker = 0; }
    if (!node) return Promise.resolve();
    const drop = () => { try { if (node.matches(':popover-open')) node.hidePopover(); } catch (error) { /* not a popover */ } node.remove(); };
    if (!fade || (global.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { drop(); return Promise.resolve(); }
    node.classList.add('out');
    return wait(190).then(drop);
  }

  // The start is over: nothing of it stays on the page (undocked windows copy this page's styles and attributes).
  function finish() {
    if (boot.uncovered) return;
    boot.uncovered = true; boot.times.uncovered = Math.round(now() - boot.startedAt);
    root.removeAttribute(ATTR);
    restoreFocus();
    style.remove();
  }

  const domReady = doc.readyState === 'loading' ?
    new Promise(resolve => doc.addEventListener('DOMContentLoaded', resolve, { once: true })) : Promise.resolve();
  const windowLoad = doc.readyState === 'complete' ?
    Promise.resolve() : new Promise(resolve => global.addEventListener('load', resolve, { once: true }));

  async function settleHolds() {
    // Desktop: the shell asks for Home right after the page loads; give that request a moment to arrive.
    if (desktop && !homeSeen && typeof global.OpenLiveDesktop.onShowHome === 'function') {
      const until = now() + HOME_GRACE;
      while (!homeSeen && now() < until && !boot.timedOut) await wait(40);
    }
    for (;;) {
      const pending = holds.filter(entry => !entry.settled);
      if (pending.length) { await Promise.all(pending.map(entry => entry.promise)); continue; }
      await frame(); await frame();
      if (!holds.some(entry => !entry.settled)) return;
    }
  }

  // The top-level layout has stopped changing: no resize of the page, the body or its direct children for QUIET_MS
  // (capped at QUIET_CAP).
  function quiet() {
    if (typeof global.ResizeObserver !== 'function' || !doc.body) return wait(QUIET_MS);
    return new Promise(resolve => {
      const began = now(); let last = began, timer = 0;
      const observer = new ResizeObserver(() => { last = now(); boot.resizes++; });
      try { observer.observe(root); observer.observe(doc.body); [...doc.body.children].slice(0, 60).forEach(node => observer.observe(node)); }
      catch (error) { /* quiet by time alone */ }
      timer = setInterval(() => {
        const t = now();
        if (t - last < QUIET_MS && t - began < QUIET_CAP && !boot.timedOut) return;
        clearInterval(timer); observer.disconnect(); resolve();
      }, 50);
    });
  }

  const enter = stage => { boot.stage = stage; boot.times[stage] = Math.round(now() - boot.startedAt); progressed(); changed(); };
  async function start() {
    await domReady;
    if (mode === 'card') mountCover(false);
    enter('scripts');
    await windowLoad;
    if (boot.done < boot.total) {
      const until = now() + SCRIPTS_CAP;
      while (boot.done < boot.total && now() < until) await wait(40);
    }
    enter('load');
    await frame();
    enter('fonts');
    await capped(doc.fonts && doc.fonts.ready, FONTS_CAP);
    enter('home');
    await settleHolds();
    if (boot.timedOut) return;
    enter('settle');
    await quiet();
    if (mode === 'card') { // the card is the start screen here: it stays for at least MIN_MS
      const left = MIN_MS - (now() - boot.startedAt);
      if (left > 0) await wait(left);
    }
    if (boot.timedOut) return;
    if (mode === 'plain') {
      // An older shell already has the window on screen, plain dark: the finished page fades in from that colour.
      // A shell that takes the start record still holds the window hidden and shows it on "ready".
      if (!report) mountCover(true);
      root.removeAttribute(ATTR);
      boot.times.unhidden = Math.round(now() - boot.startedAt);
      restoreFocus();
      await frame(); await frame();
      // On screen (an older shell): wait until the finished page has really been drawn once. A window that is still
      // hidden reports no paint (measured), so there two frames are the whole wait.
      if (!report) await capped(firstPaint, PAINT_CAP);
      if (boot.timedOut) return;
    }
    boot.ready = true; boot.readyAt = now(); enter('ready');
    try { global.dispatchEvent(new CustomEvent('showave:start-ready', { detail: { ms: Math.round(boot.readyAt - boot.startedAt), failed: boot.failed } })); }
    catch (error) { /* an old browser without CustomEvent */ }
    // The card comes off once the page under it is really drawing (a tab in the background is not): two real frames.
    if (mode === 'card') await realFrames(2, UNCOVER_CAP);
    if (boot.uncovered) return;
    await removeCover(true);
    finish();
  }

  // Nothing stays hidden when the start has stopped getting anywhere (IDLE_LIMIT without progress), or past HARD_LIMIT.
  const watchdog = setInterval(() => {
    if (boot.ready || boot.uncovered) { clearInterval(watchdog); return; }
    const t = now();
    if (t - lastProgress < IDLE_LIMIT && t - boot.startedAt < HARD_LIMIT) return;
    clearInterval(watchdog);
    boot.timedOut = true; boot.stage = 'ready'; boot.waiting = ''; boot.times.gaveUp = Math.round(t - boot.startedAt);
    root.removeAttribute(ATTR);
    restoreFocus();
    changed();
    removeCover(true).then(finish);
  }, 500);
  changed(); // the shell hears from the page at once
  start().catch(() => { boot.stage = 'ready'; boot.ready = true; boot.readyAt = now(); removeCover(false); finish(); });
})(window);
