/* SHOWAVE Stage · monitor view (kit lighting-panel-20261126, the lighting view, steps A and B, 2026-11-28).
   stage.html?view=monitor is the Stage's own 3D view and nothing else. The Show lays it over its Preview Monitor while a
   Lighting Clip is previewed; stage.html?view=monitor&pop=1 is the same view in its own window (⧉).
   - Preview draws the Clip's look, not the live output. The Show sends the values GSL5 evaluates for that Clip alone
     (channel showave-lighting-view-v1, 'look') and they reach the Stage as its usual GSL5 frames; GSL5's live frames
     are not drawn.
   - Live (the window only, step B) draws what GSL5 is putting out now: its live frames go through and the Stage asks
     for them as it does in its own workspace. The screens then show the Show's output. The words say whether that
     output is armed (on the lights) or not.
   - It changes nothing. The shared hub's writes are withheld (the Stage keeps its settings and receipts in the hub, and
     a hub command can reach Resolume). On the GSL5 link only 'rig' goes out, and 'watch' in Live; nothing that moves,
     patches or programs a light. The pointer and the keys never reach the Stage's editing: a drag turns the view, a
     right-drag moves it, the wheel zooms, a double-click goes back to front of house, 1-6 choose a view.
   - It draws only while it is shown: the Show says when it hides the view, and the Stage's own pause holds the frames.
   Without ?view=monitor this file does nothing. */
(function stageMonitor(global) {
  'use strict';
  let params = null;
  try { params = new URLSearchParams(global.location.search); } catch (_) { return; }
  if (params.get('view') !== 'monitor' || global.ShowaveStageMonitor) return;
  const LINK = 'showave-stage-link-v1', VIEW = 'showave-lighting-view-v1', POP = params.get('pop') === '1', MODE_KEY = 'showave-lighting-view-mode';
  const doc = global.document, root = doc.documentElement, Native = global.BroadcastChannel;
  root.classList.add('stage-monitor');
  if (POP) root.classList.add('stage-monitor-pop');
  /* In its own window the Stage finds the Show as its opener; it looks for its host (for the Show's output on its
     screens, and the tempo) as its parent, which is the Show when it runs inside SHOWAVE. */
  if (POP) { try { if (global.opener && global.parent === global) global.parent = global.opener; } catch (_) { /* kept */ } }
  const stats = { blockedWrites: 0, blockedPosts: 0, looks: 0, frames: 0, liveFrames: 0, liveDropped: 0, rigs: 0, rigAsks: 0, watches: 0, inputs: 0 };
  let saved = ''; try { saved = global.sessionStorage.getItem(MODE_KEY) || ''; } catch (_) { saved = ''; }
  const state = {
    mode: POP && (params.get('mode') === 'live' || saved === 'live') ? 'live' : 'preview',
    values: {}, clipId: '', name: '', at: 0, rigRev: '', showId: '', rigKey: '', ready: false, failed: '', shown: true,
    moved: false, view: 'foh', liveAt: 0, armed: false, screensBefore: '', lights: []
  };

  /* ---------------------------------------------------------------- 1. the shared hub: reads as usual, no writes */
  const hub = global.OpenLiveHub;
  if (hub && typeof hub === 'object') {
    const WRITES = new Set(['set', 'patch', 'transaction', 'upsert', 'remove', 'emit', 'command', 'activity']), quiet = {};
    Object.keys(hub).forEach(key => {
      const value = hub[key];
      if (typeof value !== 'function') { quiet[key] = value; return; }
      quiet[key] = WRITES.has(key) ? function withheld() { stats.blockedWrites++; return key === 'set' || key === 'patch' ? false : undefined; } : value.bind(hub);
    });
    try { global.OpenLiveHub = Object.freeze(quiet); } catch (_) { /* a page that pinned the hub keeps it; the Stage reads the global */ }
  }

  /* ---------------------------------------------------------------- 2. the GSL5 link: a stand-in for the Stage */
  const standIns = new Set();
  let real = null;
  function deliver(target, message) {
    const event = { data: message, type: 'message', target };
    try { if (typeof target.onmessage === 'function') target.onmessage(event); } catch (error) { console.error(error); }
    target.listeners.forEach(listener => { try { listener(event); } catch (error) { console.error(error); } });
  }
  const relay = message => standIns.forEach(target => deliver(target, message));
  function askRig() { stats.rigAsks++; try { openReal().postMessage({ kind: 'rig' }); } catch (_) { /* closed */ } }
  function watch() { stats.watches++; try { openReal().postMessage({ kind: 'watch' }); } catch (_) { /* closed */ } }
  function openReal() {
    if (real) return real;
    real = new Native(LINK);
    real.onmessage = event => {
      const message = event.data || {};
      if (message.kind === 'rig') {
        stats.rigs++; state.rigRev = String(message.rev || ''); state.showId = String(message.showId || '');
        state.lights = (Array.isArray(message.fixtures) ? message.fixtures : []).filter(x => x && x.position && x.enabled !== false)
          .map(x => ({ x: Number(x.position.x) || 0, y: Number(x.position.y) || 0, z: Number(x.position.z) || 0 }));
        relay(message);
        if (state.mode === 'preview' && state.at) inject();
      } else if (message.kind === 'frame') {
        state.liveAt = Date.now(); state.armed = !!message.armed;
        if (state.mode === 'live') { stats.liveFrames++; relay(message); }
        else stats.liveDropped++;                                    // the live output: not the Preview's picture
      }
    };
    return real;
  }
  if (typeof Native === 'function') {
    const Channel = function BroadcastChannel(name) {
      if (String(name) !== LINK) return new Native(name);
      openReal();
      const standIn = {
        name: LINK, onmessage: null, onmessageerror: null, listeners: new Set(),
        postMessage(message) {
          const kind = message && message.kind;
          if (kind === 'rig') askRig();
          else if (kind === 'watch' && state.mode === 'live') watch();
          else stats.blockedPosts++;
        },
        addEventListener(type, listener) { if (type === 'message' && typeof listener === 'function') this.listeners.add(listener); },
        removeEventListener(type, listener) { this.listeners.delete(listener); },
        dispatchEvent() { return true; },
        close() { standIns.delete(this); }
      };
      standIns.add(standIn);
      return standIn;
    };
    Channel.prototype = Native.prototype;
    global.BroadcastChannel = Channel;
  }
  function inject() {
    stats.frames++;
    relay({ kind: 'frame', source: 'show-preview', showId: state.showId, rev: state.rigRev, at: Date.now(), values: state.values, armed: false, scenes: 'monitor' });
  }

  /* ---------------------------------------------------------------- 3. the Show's looks */
  const view = typeof Native === 'function' ? new Native(VIEW) : null;
  const say = message => { try { if (view) view.postMessage(Object.assign({ pop: POP, mode: state.mode, at: Date.now() }, message)); } catch (_) { /* closed */ } };
  if (view) view.onmessage = event => {
    const message = event.data || {};
    if (message.kind !== 'look') return;
    stats.looks++;
    if (message.rigKey && message.rigKey !== state.rigKey) { const changed = !!state.rigKey; state.rigKey = message.rigKey; if (changed) askRig(); }
    state.values = message.values && typeof message.values === 'object' ? message.values : {};
    state.clipId = String(message.clipId || ''); state.name = String(message.name || ''); state.at = Date.now();
    if (state.mode === 'preview') inject();
    caption();
  };

  /* ---------------------------------------------------------------- 4. Preview and Live (the window) */
  function screens(mode) {
    const s = stage(); if (!s || typeof s.setScreenMode !== 'function') return;
    try {
      const now = s.stats && s.stats.screenContent;
      if (mode === 'live') { if (now !== 'show') { state.screensBefore = now || 'test'; s.setScreenMode('show', false); } }
      else if (state.screensBefore) { s.setScreenMode(state.screensBefore, false); state.screensBefore = ''; }
    } catch (_) { /* older Stage */ }
  }
  function setMode(mode) {
    const next = POP && mode === 'live' ? 'live' : 'preview';
    if (next === state.mode) { caption(); return; }
    state.mode = next;
    try { global.sessionStorage.setItem(MODE_KEY, next); } catch (_) { /* private */ }
    if (state.ready) screens(next);
    if (next === 'live') watch(); else if (state.at) inject();
    say({ kind: 'hello' });
    caption();
  }

  /* ---------------------------------------------------------------- 5. the view: camera, pointer, keys */
  const stage = () => global.ShowaveStage || null;
  function camera() { try { return stage() ? stage().camera : null; } catch (_) { return null; } }
  function setCamera(next) { try { if (stage()) stage().setCamera(next); } catch (_) { /* not ready */ } }
  /* Front of house, a little higher and nearer than the Stage's own (it stands at the back of the hall), so the picture
     looks over the audience onto the deck and the lights. */
  function frontOfHouse() {
    state.moved = false; state.view = 'foh';
    try {
      if (!stage()) return;
      stage().fohView();
      const c = camera(); if (c && !c.ortho) setCamera({ pitch: Math.max(c.pitch, 10), dist: Math.min(c.dist, 22) });
    } catch (_) { /* not ready */ }
    marks();
  }
  /* Close on the lights that are hung: the middle of them, halfway down to the deck, from the front, so the beams show
     whole. With no lights yet, the Stage's own close view. */
  function lightsView() {
    const lights = state.lights;
    if (!lights.length) { stage().setAnglePreset('dj-close'); return; }
    const avg = list => list.reduce((a, b) => a + b, 0) / list.length, xs = lights.map(l => l.x), ys = lights.map(l => l.y), zs = lights.map(l => l.z);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 4);
    setCamera({ target: [avg(xs), avg(ys), Math.max(1.5, avg(zs) * 0.55)], yaw: 0, pitch: 8, dist: Math.max(8, span * 1.6), ortho: false });
  }
  /* The views: the Stage's own camera angles, and the lights close up. */
  const VIEWS = [
    { key: 'foh', label: 'Front', title: 'Front of house', go: frontOfHouse },
    { key: 'left', label: 'Left', title: 'From stage left', go: () => stage().setAnglePreset('stage-left') },
    { key: 'right', label: 'Right', title: 'From stage right', go: () => stage().setAnglePreset('stage-right') },
    { key: 'high', label: 'High', title: 'From high up, over the audience', go: () => stage().setAnglePreset('roof-catwalk') },
    { key: 'top', label: 'Top', title: 'Straight down: where every light hangs', go: () => stage().setView('top') },
    { key: 'lights', label: 'Lights', title: 'Close on the lights, with their beams', go: lightsView }
  ];
  function goView(key) {
    const v = VIEWS.find(item => item.key === key); if (!v || !stage()) return;
    try { if (key !== 'top') setCamera({ ortho: false }); v.go(); } catch (_) { /* older Stage */ }
    state.view = key; state.moved = key !== 'foh'; marks();
  }
  const mine = event => !!(event.target && event.target.closest && event.target.closest('.stage-monitor-ui button'));
  let drag = null;
  function onPointer(event) {
    if (mine(event)) return;
    event.stopImmediatePropagation(); stats.inputs++;
    if (event.type === 'pointerdown') {
      if (event.cancelable) event.preventDefault();
      const c = camera(); if (!c) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: event.button === 1 || event.button === 2 || event.shiftKey, c };
      root.classList.add('stage-monitor-dragging');
      try { event.target.setPointerCapture(event.pointerId); } catch (_) { /* a synthetic pointer */ }
    } else if (event.type === 'pointermove' && drag && event.pointerId === drag.id) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y, c = drag.c;
      if (Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!state.moved || state.view) { state.moved = true; state.view = ''; marks(); }
      if (drag.pan) {
        const k = Math.max(0.002, c.dist * 0.0016), yaw = c.yaw * Math.PI / 180, pitch = c.pitch * Math.PI / 180;
        const right = [Math.cos(yaw), Math.sin(yaw), 0], up = [-Math.sin(pitch) * Math.sin(yaw), Math.sin(pitch) * Math.cos(yaw), Math.cos(pitch)];
        setCamera({ target: c.target.map((v, i) => v - right[i] * dx * k + up[i] * dy * k) });
      } else setCamera({ yaw: c.yaw - dx * 0.3, pitch: Math.max(-5, Math.min(89, c.pitch + dy * 0.25)), ortho: false });
    } else if ((event.type === 'pointerup' || event.type === 'pointercancel') && drag && event.pointerId === drag.id) {
      drag = null; root.classList.remove('stage-monitor-dragging');
    }
  }
  ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach(type => global.addEventListener(type, onPointer, { capture: true }));
  ['mousedown', 'mouseup', 'mousemove', 'click', 'auxclick', 'touchstart', 'touchmove', 'touchend', 'dragstart', 'drop'].forEach(type => global.addEventListener(type, event => {
    if (mine(event)) return; event.stopImmediatePropagation();
  }, { capture: true }));
  global.addEventListener('contextmenu', event => { if (mine(event)) return; event.stopImmediatePropagation(); event.preventDefault(); }, { capture: true });
  global.addEventListener('dblclick', event => { if (mine(event)) return; event.stopImmediatePropagation(); event.preventDefault(); frontOfHouse(); }, { capture: true });
  global.addEventListener('wheel', event => {
    if (mine(event)) return;
    event.stopImmediatePropagation(); if (event.cancelable) event.preventDefault();
    const c = camera(); if (!c) return;
    state.moved = true; if (state.view) { state.view = ''; marks(); }
    const f = Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.0025);
    setCamera(c.ortho ? { orthoHeight: Math.max(2, Math.min(200, c.orthoHeight * f)) } : { dist: Math.max(2, Math.min(160, c.dist * f)) });
  }, { capture: true, passive: false });
  ['keydown', 'keyup', 'keypress'].forEach(type => global.addEventListener(type, event => {
    if (mine(event) && (event.key === 'Enter' || event.key === ' ')) return;     // the window's own buttons
    event.stopImmediatePropagation();
    if (type !== 'keydown' || event.ctrlKey || event.metaKey || event.altKey) return;
    const k = event.key;
    if (k === 'Home') { event.preventDefault(); frontOfHouse(); }
    else if (/^[1-6]$/.test(k)) { event.preventDefault(); goView(VIEWS[Number(k) - 1].key); }
    else if (POP && (k === 'f' || k === 'F')) { event.preventDefault(); toggleFull(); }
    else if (POP && (k === 'l' || k === 'L')) { event.preventDefault(); setMode('live'); }
    else if (POP && (k === 'p' || k === 'P')) { event.preventDefault(); setMode('preview'); }
  }, { capture: true }));
  function toggleFull() {
    try { if (doc.fullscreenElement) doc.exitFullscreen(); else root.requestFullscreen(); } catch (_) { /* refused */ }
  }

  /* ---------------------------------------------------------------- 6. the words and buttons on the view */
  let ui = null;
  function build() {
    if (ui || !doc.body) return ui;
    ui = doc.createElement('div');
    ui.className = 'stage-monitor-ui';
    ui.innerHTML = '<div class="smu-cap"><div class="smu-mode" role="radiogroup" aria-label="What the view shows">' +
        '<button type="button" role="radio" data-smu-mode="preview" title="The Lighting Clip selected in the Show, before it is played (P)">Preview</button>' +
        '<button type="button" role="radio" data-smu-mode="live" title="What GSL5 is putting out now, with the Show\'s output on the screens (L)">Live</button></div>' +
        '<span data-smu-text></span></div>' +
      '<div class="smu-tools"><div class="smu-views" role="group" aria-label="Camera">' +
        VIEWS.map((v, i) => `<button type="button" data-smu-view="${v.key}" aria-pressed="false" title="${v.title} (${i + 1})">${v.label}</button>`).join('') +
        '</div><button type="button" data-smu="full" title="Full screen (F); Esc leaves it">Full screen</button></div>' +
      '<p class="smu-note" data-smu-note hidden></p>' +
      '<p class="smu-hint">Drag to turn · right-drag to move · wheel to zoom · double-click: front of house · 1–6 views · P / L</p>';
    ui.addEventListener('click', event => {
      const mode = event.target.closest('button[data-smu-mode]'); if (mode) { setMode(mode.dataset.smuMode); if (event.detail > 0) mode.blur(); return; }
      const v = event.target.closest('button[data-smu-view]'); if (v) { goView(v.dataset.smuView); if (event.detail > 0) v.blur(); return; }
      if (event.target.closest('button[data-smu="full"]')) toggleFull();
    });
    doc.body.appendChild(ui);
    return ui;
  }
  function marks() {
    const el = build(); if (!el) return;
    el.querySelectorAll('button[data-smu-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.smuView === state.view)));
  }
  function liveText() {
    if (Date.now() - state.liveAt > 2600) return { text: 'GSL5 is not sending. Start the Show\'s lighting or open GSL5.', tone: 'off' };
    return state.armed ? { text: 'On the lights now', tone: 'armed' } : { text: 'GSL5\'s output now · not sent to the lights (output not armed)', tone: 'safe' };
  }
  function caption() {
    const el = build(); if (!el) return;
    el.querySelectorAll('button[data-smu-mode]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.smuMode === state.mode)));
    const cap = el.querySelector('.smu-cap'), out = el.querySelector('[data-smu-text]'), note = el.querySelector('[data-smu-note]');
    let text = '', tone = '', middle = state.failed || (!state.ready ? 'Starting the stage…' : '');
    if (state.mode === 'live') { const live = liveText(); text = live.text; tone = live.tone; }
    else {
      text = state.clipId ? state.name : '';
      if (!middle) middle = !state.at ? 'Waiting for the Show…' : !state.clipId ? 'Select a lighting clip in the Show to preview it here, or choose Live.' : '';
    }
    out.textContent = text; cap.dataset.tone = tone; root.dataset.smuMode = state.mode;
    note.hidden = !middle; note.textContent = middle;
  }
  if (POP) doc.title = 'SHOWAVE · Lighting view';

  /* ---------------------------------------------------------------- 7. start, pause, report */
  function setShown(on) {
    state.shown = !!on;
    global.__showaveWorkspaceActive = state.shown;          // the Stage's own pause: no frames while hidden
    if (state.shown) try { if (stage()) stage().render(); } catch (_) { /* not ready */ }
  }
  /* The Show view: the lights, haze and night. The Stage's Build view (even grey light for placing things) draws no
     beams at all, and the Stage puts its saved view back whenever the stage changes, so the Show view is kept here. */
  function showView() { try { const s = stage(); if (s && s.shading !== 'show') s.setShading('show', true); } catch (_) { /* older Stage */ } }
  function start() {
    let tries = 0;
    (function wait() {
      let ready = null; try { ready = stage() && stage().stats; } catch (_) { ready = null; }
      if (ready) {
        try { stage().setCleanView(true); } catch (_) { /* older Stage */ }
        showView(); setInterval(showView, 1000);
        frontOfHouse();
        /* The venue and the lights arrive a moment after the first frame; front of house is set again then. */
        [700, 2000].forEach(ms => setTimeout(() => { if (!state.moved) frontOfHouse(); }, ms));
        if (state.mode === 'live') { screens('live'); watch(); }
        state.ready = true; caption(); say({ kind: 'ready' });
        return;
      }
      if (++tries > 150) { state.failed = 'The 3D view could not start on this computer.'; caption(); say({ kind: 'failed', message: state.failed }); return; }
      setTimeout(wait, 100);
    })();
  }
  if (POP) setInterval(() => { say({ kind: 'hello' }); if (state.mode === 'live') caption(); }, 1000);   // the Show feeds a Preview window it hears from
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => { caption(); marks(); start(); }, { once: true });
  else { caption(); marks(); start(); }

  global.ShowaveStageMonitor = Object.freeze({
    pop: POP, setShown, setMode, frontOfHouse, goView,
    get stats() { return Object.assign({}, stats); },
    get state() { return { mode: state.mode, view: state.view, clipId: state.clipId, name: state.name, ready: state.ready, failed: state.failed, shown: state.shown, rigRev: state.rigRev, fixtures: Object.keys(state.values).length, live: Date.now() - state.liveAt < 2600, armed: state.armed }; }
  });
})(window);
