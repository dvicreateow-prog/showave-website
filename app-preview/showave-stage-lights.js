/* SHOWAVE Stage · Lights region (stage-lights-20261126)
   ==========================================================================
   A region under the Stage's 3D view that is shown and hidden the way Blender shows and hides its regions:
   - drag its top edge to size it; Shift+L or its arrow folds it to the lights strip, Shift+L again hides it and
     leaves a small Lights tab at the bottom edge, Shift+L once more opens it. Its size, state, tab, folded panels
     and panel order last for this window session only (sessionStorage); nothing else is kept.
   - The lights strip: every light GSL5 has patched, as a tile showing its live colour and level, grouped by the
     truss, tower or deck it hangs on. Click, Shift or Ctrl+click, or drag across tiles to select. The selection is
     the Stage's own, shared with the 3D view and the Sources list.
   - Programmer: panels made from the first selected light's own channel table (its GSL5 or ACME profile): Dim,
     Colour, Position, Beam and Strobe, each only with the channels that light has. A band is set by its own name
     and range in EACH light's table (ShowaveGSL5.functionFraction), a strobe speed reads in Hz only where the table
     states Hz, and every value reads as GSL5 describes it. Values go to GSL5's programmer through the Stage link:
     GSL5 evaluates them, the Stage draws the result, and real lights follow only while output is armed in GSL5.
     While the Stage plays a preview look, the first change switches it to Live GSL5 and says so.
   - Scenes (step 3, 2026-11-27): full looks kept in GSL5 as cues of a "Stage scenes" sequence on its own playback.
     Store what is on stage snapshots every light, lets the Programmer go and shows the scene in its place; a tile
     goes to its scene with the Fade time (which becomes that scene's fade in GSL5). Each tile draws every light in
     its colour and level, marks S strobe, M movement, C colour cycle and G gobo, and can be renamed, updated from
     what is on stage, or deleted. Scenes play the same in the Show and on the real lights.
   - Looks: the Stage's preview console (looks, cues, families, tempo, colours), moved in from its floating bar.
   - Add (2026-11-28): the light library, the same one Add › Light… and the + on the Sources' Lights group open in the
     side panel. Choose a light and its mode, then place it by pointing in the 3D view; lights about to be added show
     in the strip as dashed tiles with the number and address GSL5 will give them. An empty stage says how to start.
   - Panels fold to a slim title from the arrow in their header, and can be dragged by the header into another
     order, like the panels of Blender's sidebar.
   SHOWAVE's own code. Needs ShowaveStage (showave-stage.js) and GSL5's engine; GSL5 must be open to program. */
(function installShowaveStageLights(global) {
  'use strict';
  const doc = global.document;
  if (!doc || global.ShowaveStageLights || typeof global.BroadcastChannel !== 'function') return;
  const viewport = doc.querySelector('.stage-viewport');
  if (!viewport) return;
  const Stage = () => global.ShowaveStage || null;
  const Engine = global.ShowaveGSL5 || null, Preview = global.ShowaveGSL5Preview || null;
  const LINK = 'showave-stage-link-v1', STORE = 'showave.stage.lights.v1';
  const HEAD = 31, STRIP = 50, MIN_OPEN = 160, DEFAULT_OPEN = 258, PAINT_MS = 120, SEND_MS = 40;

  /* ------------------------------------------------------------------ what the panels cover */
  const RGB = ['red', 'green', 'blue'], CMY = ['cyan', 'magenta', 'yellow'];
  const EXTRA = ['white', 'amber', 'lime', 'uv', 'cold-white', 'warm-white'];
  const PANELS = {
    dim: { title: 'Dim', keys: ['dimmer', 'intensity'] },
    colour: { title: 'Colour', keys: RGB.concat(CMY, EXTRA, ['cct', 'color-temperature', 'color-wheel', 'color-wheel-2', 'color-macro']) },
    position: { title: 'Position', keys: ['pan', 'tilt'] },
    beam: { title: 'Beam', keys: ['zoom', 'wash-zoom', 'focus', 'iris', 'frost', 'gobo', 'gobo-2', 'gobo-rotation', 'gobo-2-rotation', 'prism', 'prism-rotation', 'animation'] },
    strobe: { title: 'Strobe', keys: ['shutter'] }
  };
  const ORDER = ['dim', 'colour', 'position', 'beam', 'strobe'];
  const NAMES = {
    dimmer: 'Dimmer', intensity: 'Intensity', red: 'Red', green: 'Green', blue: 'Blue', cyan: 'Cyan', magenta: 'Magenta', yellow: 'Yellow',
    white: 'White', amber: 'Amber', lime: 'Lime', uv: 'UV', 'cold-white': 'Cold white', 'warm-white': 'Warm white', cct: 'CCT',
    'color-temperature': 'CCT', 'color-wheel': 'Wheel', 'color-wheel-2': 'Wheel 2', 'color-macro': 'Presets', pan: 'Pan', tilt: 'Tilt',
    zoom: 'Zoom', 'wash-zoom': 'Wash zoom', focus: 'Focus', iris: 'Iris', frost: 'Frost', gobo: 'Gobo', 'gobo-2': 'Gobo 2', 'gobo-rotation': 'Gobo turn',
    'gobo-2-rotation': 'Gobo 2 turn', prism: 'Prism', 'prism-rotation': 'Prism turn', animation: 'Animation', shutter: 'Shutter'
  };
  /* The Stage's six signature colours, with white and a warm white first. */
  const SWATCHES = [['#ffffff', 'White'], ['#ffd1a0', 'Warm white'], ['#d41367', 'Cranberry'], ['#e02927', 'Cardinal'], ['#f7a81b', 'Gold'], ['#00a2e0', 'Sky Blue'], ['#0067c8', 'Azure'], ['#17458f', 'Royal Blue']];

  /* ------------------------------------------------------------------ small helpers */
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const clamp01 = v => clamp(Number(v) || 0, 0, 1);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const keyOf = ch => String(ch && (ch.semantic || ch.attribute) || '').toLowerCase();
  const bandsOf = ch => {
    const seen = new Set(), out = [];
    (ch && Array.isArray(ch.functions) ? ch.functions : []).forEach(fn => {
      const name = String(fn.name || fn.id || '').trim();
      if (!name || /^(null|no function|nothing)$/i.test(name) || seen.has(name.toLowerCase())) return;
      seen.add(name.toLowerCase()); out.push(fn);
    });
    return out;
  };
  const sloped = fn => Number(fn.displayStart) !== Number(fn.displayEnd);
  const maxDmx = ch => (ch && ch.bits === 16 ? 65535 : 255);
  function bandAt(ch, fraction) {
    if (Engine && Engine.channelFunctionAt) { try { return Engine.channelFunctionAt(ch, fraction); } catch (_) { /* below */ } }
    const dmx = Math.round(clamp01(fraction) * maxDmx(ch));
    return (ch.functions || []).find(fn => dmx >= +fn.dmxStart && dmx <= +fn.dmxEnd) || null;
  }
  function bandFraction(ch, name, within) {
    const fn = (ch.functions || []).find(f => String(f.name || f.id || '').toLowerCase() === String(name).toLowerCase());
    if (!fn) return null;
    if (Engine && Engine.functionFraction) { try { return Engine.functionFraction(ch, fn, within == null ? 0.5 : within); } catch (_) { /* below */ } }
    const start = +fn.dmxStart || 0, end = Math.max(start, +fn.dmxEnd || start);
    return clamp01((start + (end - start) * (within == null ? 0.5 : within)) / maxDmx(ch));
  }
  function describe(ch, fraction) {
    if (Engine && Engine.describeChannelValue) { try { return Engine.describeChannelValue(ch, fraction); } catch (_) { /* below */ } }
    return { text: Math.round(clamp01(fraction) * 100) + '%', band: null };
  }
  const restFraction = ch => { if (Engine && Engine.shutterRestFraction) { try { return Engine.shutterRestFraction(ch); } catch (_) { /* below */ } } return 1; };
  function hsvToRgb(h, s, v) {
    const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)];
  }
  function rgbToHsv(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d > 1e-6) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [((h / 6) + 1) % 1, max ? d / max : 0, max];
  }
  const hexToRgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const rgbToHex = rgb => '#' + rgb.map(v => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  /* LED engines mix in linear light: a colour picked on screen is decoded from sRGB before it becomes emitter levels,
     and emitter levels are encoded back to sRGB to show them in the picker. */
  const toLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const toSrgb = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const valueOf = v => (v && typeof v === 'object' ? Number(v.value) : Number(v));

  /* ------------------------------------------------------------------ session-only layout state */
  function loadUi() {
    let saved = {};
    try { saved = JSON.parse(global.sessionStorage.getItem(STORE) || '{}') || {}; } catch (_) { saved = {}; }
    return {
      state: ['open', 'strip', 'hidden'].includes(saved.state) ? saved.state : 'open',
      height: Number.isFinite(saved.height) ? saved.height : DEFAULT_OPEN,
      tab: ['add', 'programmer', 'scenes', 'looks'].includes(saved.tab) ? saved.tab : 'programmer',
      fade: Number.isFinite(saved.fade) ? clamp(saved.fade, 0, 10) : 1.5,
      libKind: typeof saved.libKind === 'string' ? saved.libKind : 'all',
      libCount: Number.isFinite(saved.libCount) ? Math.round(clamp(saved.libCount, 1, 48)) : 6,
      libSpacing: Number.isFinite(saved.libSpacing) ? +clamp(saved.libSpacing, 0.1, 20).toFixed(2) : 1.5,
      hintClosed: saved.hintClosed === true,
      folded: saved.folded && typeof saved.folded === 'object' ? saved.folded : {},
      order: Array.isArray(saved.order) && saved.order.length === ORDER.length && ORDER.every(k => saved.order.includes(k)) ? saved.order : ORDER.slice()
    };
  }
  const saveUi = () => { try { global.sessionStorage.setItem(STORE, JSON.stringify(S.ui)); } catch (_) { /* private mode */ } };

  const S = {
    rig: { showId: '', rev: '', fixtures: [], byId: new Map(), profiles: new Map() },
    values: {}, armed: false, liveAt: 0, rigAsked: 0,
    sel: [], selSig: '', groups: [], kinds: new Map(),
    ui: loadUi(), pending: {}, recent: {}, handShutter: new Set(), sendTimer: 0, serial: 0, paintTimer: 0, lastPaint: 0,
    drag: null, active: null, colourDrag: false, hsv: [0, 0, 1], statusTimer: 0, built: '', el: {},
    scenes: { cues: [], active: '', programmer: [], sig: '', level: 0 }, scenesAsked: 0, sceneWaits: new Map(), menuFor: '', deleteArmed: ''
  };
  const channelMaps = new WeakMap();
  function channelMap(profile) {
    if (!profile) return new Map();
    let map = channelMaps.get(profile);
    if (!map) { map = new Map(); (profile.channels || []).forEach(ch => { const k = keyOf(ch); if (k && !map.has(k)) map.set(k, ch); }); channelMaps.set(profile, map); }
    return map;
  }
  const fixtureProfile = fid => { const f = S.rig.byId.get(fid); return f ? S.rig.profiles.get(f.profileId) || null : null; };
  /* Step 4: each ACME light's stated optics (showave-stage-optics.js), the lens or mode the Stage keeps for it, and
     the colour of its wheel or preset slot where real slot colours are known (none yet). */
  const Optics = () => global.ShowaveStageOptics || null;
  const opticsOf = fid => (Optics() ? Optics().forProfile(fixtureProfile(fid)) : null);
  const lensOf = fid => { const st = Stage(); try { return st && typeof st.lightLens === 'function' ? st.lightLens(fid) : ''; } catch (_) { return ''; } };
  const slotOf = (fid, values) => { const rec = opticsOf(fid); return rec && values ? Optics().colourFor(rec, values) : null; };
  const throughSlot = (slot, e) => (slot ? Optics().applyColour(slot, e) : [e.r || 0, e.g || 0, e.b || 0]);
  const gslLive = () => Date.now() - S.liveAt < 3000;
  const stageMode = () => { const b = doc.querySelector('[data-mode="preview"]'); return b && b.getAttribute('aria-pressed') === 'true' ? 'preview' : 'live'; };

  /* ------------------------------------------------------------------ the region */
  const ICON = {
    caret: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg>',
    fold: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg>'
  };
  function build() {
    const region = doc.createElement('section');
    region.className = 'stl'; region.id = 'stageLights'; region.setAttribute('aria-label', 'Lights');
    region.innerHTML = `
      <div class="stl-edge" role="separator" aria-orientation="horizontal" aria-label="Lights panel height" tabindex="0"><i></i></div>
      <div class="stl-head">
        <button type="button" class="stl-caret" aria-expanded="true" title="Fold to the lights strip (Shift+L)" aria-label="Fold the Lights panel">${ICON.caret}</button>
        <span class="stl-title">Lights <kbd>⇧L</kbd></span>
        <div class="stl-tabs" role="tablist" aria-label="Lights panel">
          <button type="button" role="tab" data-stl-tab="add" title="Add a light: the light library">Add</button>
          <button type="button" role="tab" data-stl-tab="programmer">Programmer</button>
          <button type="button" role="tab" data-stl-tab="scenes">Scenes</button>
          <button type="button" role="tab" data-stl-tab="looks">Looks</button>
        </div>
        <span class="stl-sel" id="stageLightsSel" aria-live="polite"></span>
        <span class="stl-grow"></span>
        <span class="stl-status" id="stageLightsStatus" role="status" aria-live="polite"></span>
        <span class="stl-armed" hidden title="GSL5's output is armed: what you program here goes to the real lights">Output armed · real lights follow</span>
        <button type="button" class="stl-btn" data-stl-act="clear" title="Take the selected lights out of GSL5's programmer">Clear</button>
        <div class="stl-seg" role="group" aria-label="What the lights show">
          <button type="button" data-stl-mode="live" title="Show what GSL5 is doing (and what you program here)">Live GSL5</button>
          <button type="button" data-stl-mode="preview" title="Preview looks in this view only">Preview</button>
        </div>
      </div>
      <div class="stl-strip" role="listbox" aria-multiselectable="true" aria-label="Lights, grouped by what they hang on"></div>
      <div class="stl-body">
        <div class="stl-addtab" role="tabpanel" data-stl-panel="add" aria-label="Add a light"></div>
        <div class="stl-panels" role="tabpanel" data-stl-panel="programmer" aria-label="Programmer"></div>
        <div class="stl-scenes" role="tabpanel" data-stl-panel="scenes" aria-label="Scenes">
          <div class="stl-scenebar">
            <button type="button" class="stl-btn stl-strong" data-scene-act="store" title="Keep what every light is doing now as a new scene in GSL5">Store what is on stage</button>
            <label class="stl-field stl-fade" title="The fade used when you go to a scene; it becomes that scene's fade in GSL5"><span>Fade</span><input type="range" min="0" max="100" step="1" data-scene-ctl="fade" aria-label="Fade when going to a scene, in seconds"><output data-scene-out="fade"></output></label>
            <button type="button" class="stl-btn" data-scene-act="release" title="Let go of the scenes: the lights go back to what else GSL5 is playing">Release</button>
            <span class="stl-grow"></span>
            <span class="stl-progchip" hidden><span></span><button type="button" class="stl-btn" data-scene-act="clear-programmer">Clear</button></span>
            <span class="stl-legend" aria-hidden="true">S strobe · M movement · C colour cycle · G gobo</span>
          </div>
          <div class="stl-tiles" role="group" aria-label="Scenes"></div>
          <div class="stl-menu" role="menu" hidden>
            <button type="button" role="menuitem" data-scene-menu-act="rename">Rename</button>
            <button type="button" role="menuitem" data-scene-menu-act="update">Update with what is on stage</button>
            <button type="button" role="menuitem" data-scene-menu-act="delete">Delete</button>
          </div>
        </div>
        <div class="stl-looks" role="tabpanel" data-stl-panel="looks" aria-label="Looks"></div>
      </div>
      <div class="stl-tip" hidden></div>`;
    const tab = doc.createElement('button');
    tab.type = 'button'; tab.className = 'stl-tab'; tab.hidden = true;
    tab.innerHTML = 'Lights <kbd>⇧L</kbd>'; tab.title = 'Show the Lights panel (Shift+L)';
    /* The empty stage's note (adding lights, 2026-11-28). */
    const hint = doc.createElement('div');
    hint.className = 'stl-hint'; hint.id = 'stageLightsHint'; hint.setAttribute('role', 'note'); hint.hidden = true;
    hint.innerHTML = '<strong>No lights yet:</strong> <button type="button" data-hint="add" title="Open the light library">Add › Light</button>, or press <button type="button" data-hint="region" title="Open the Lights region at its Add tab"><kbd>Shift+L</kbd></button><button type="button" class="stl-hint-x" data-hint="close" aria-label="Hide this note" title="Hide this note (until this window closes)">×</button>';
    viewport.appendChild(region); viewport.appendChild(tab); viewport.appendChild(hint);
    const q = sel => region.querySelector(sel);
    S.el = { region, tab, hint, addtab: q('.stl-addtab'), edge: q('.stl-edge'), caret: q('.stl-caret'), sel: q('.stl-sel'), status: q('.stl-status'), armed: q('.stl-armed'),
      strip: q('.stl-strip'), panels: q('.stl-panels'), looks: q('.stl-looks'), tip: q('.stl-tip'), clear: q('[data-stl-act="clear"]'),
      scenes: q('.stl-scenes'), tiles: q('.stl-tiles'), menu: q('.stl-menu'), fade: q('[data-scene-ctl="fade"]'), fadeOut: q('[data-scene-out="fade"]'),
      progchip: q('.stl-progchip'), store: q('[data-scene-act="store"]'), release: q('[data-scene-act="release"]') };
    S.el.fade.value = String(Math.round(S.ui.fade * 10)); S.el.fadeOut.textContent = `${S.ui.fade.toFixed(1)} s`;
    /* The preview console moves in as the Looks tab; its buttons keep the Stage's own handlers. */
    const consoleEl = viewport.querySelector('.stage-console');
    if (consoleEl) { consoleEl.classList.add('stl-console'); S.el.looks.appendChild(consoleEl); }
    else S.el.looks.innerHTML = '<p class="stl-empty">The preview console is not part of this Stage.</p>';
    viewport.classList.add('stl-on');
    /* The Stage's welcome page covers the whole view: the region steps aside while it shows. */
    const welcome = doc.getElementById('stageEmpty');
    if (welcome && global.MutationObserver) {
      const sync = () => viewport.classList.toggle('stl-welcome', !welcome.hidden);
      new MutationObserver(sync).observe(welcome, { attributes: true, attributeFilter: ['hidden'] }); sync();
    }
  }

  function applyState(quiet) {
    const { state } = S.ui, el = S.el;
    const maxH = Math.max(MIN_OPEN, Math.round(viewport.clientHeight * 0.72));
    S.ui.height = clamp(Math.round(S.ui.height), MIN_OPEN, maxH);
    const h = state === 'open' ? S.ui.height : state === 'strip' ? HEAD + STRIP : 0;
    viewport.style.setProperty('--stl-h', h + 'px');
    viewport.classList.toggle('stl-is-strip', state === 'strip');
    viewport.classList.toggle('stl-is-hidden', state === 'hidden');
    el.caret.setAttribute('aria-expanded', String(state === 'open'));
    el.caret.title = state === 'open' ? 'Fold to the lights strip (Shift+L)' : 'Open the Lights panel (Shift+L)';
    el.caret.setAttribute('aria-label', state === 'open' ? 'Fold the Lights panel' : 'Open the Lights panel');
    el.tab.hidden = state !== 'hidden';
    el.region.hidden = state === 'hidden';
    el.region.querySelectorAll('[data-stl-tab]').forEach(b => { const on = b.dataset.stlTab === S.ui.tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    el.region.querySelectorAll('[data-stl-panel]').forEach(p => { p.hidden = p.dataset.stlPanel !== S.ui.tab; });
    /* The Stage redraws on window resize; the flag stops this region's own resize listener from answering it. */
    if (!quiet) { S.dispatching = true; try { global.dispatchEvent(new Event('resize')); } finally { S.dispatching = false; } }
    hostLibrary();
  }
  function setState(state, quiet) {
    S.ui.state = state; saveUi(); applyState();
    if (!quiet) say(state === 'open' ? '' : state === 'strip' ? 'Lights folded to the strip. Shift+L hides it.' : 'Lights hidden. Shift+L or the Lights tab brings it back.');
    if (state === 'hidden' && doc.activeElement && S.el.region.contains(doc.activeElement)) S.el.tab.focus();
  }
  /* With no light patched yet, Shift+L brings the Add tab first (the empty stage's note promises it). */
  const cycle = () => {
    if (!lightCount() && S.ui.tab !== 'add' && S.ui.state !== 'strip') { S.ui.tab = 'add'; saveUi(); setState('open'); return; }
    setState(S.ui.state === 'open' ? 'strip' : S.ui.state === 'strip' ? 'hidden' : 'open');
  };
  function say(text, tone) {
    const out = S.el.status; if (!out) return;
    out.textContent = text || ''; out.dataset.tone = tone || '';
    clearTimeout(S.statusTimer);
    if (text) S.statusTimer = setTimeout(() => { if (out.textContent === text) out.textContent = ''; }, 9000);
  }

  /* ------------------------------------------------------------------ rig, groups and the strip */
  function layoutItems() {
    const st = Stage(); let layout = null;
    try { layout = st && st.layout; if (typeof layout === 'string') layout = JSON.parse(layout); } catch (_) { layout = null; }
    return layout && Array.isArray(layout.items) ? layout.items : [];
  }
  /* How far a light is from an item it could hang on, in the item's own frame (metres). */
  function distanceTo(item, p) {
    const rot = (Number(item.rotationDeg) || 0) * Math.PI / 180, c = Math.cos(rot), s = Math.sin(rot);
    const dx = p.x - (Number(item.x) || 0), dy = p.y - (Number(item.y) || 0), dz = p.z - (Number(item.z) || 0);
    const lx = dx * c + dy * s, ly = -dx * s + dy * c;
    if (item.type === 'truss') return Math.hypot(Math.max(0, Math.abs(lx) - (Number(item.w) || 0) / 2), ly, dz);
    if (item.type === 'truss-circle') return Math.hypot(Math.hypot(lx, ly) - (Number(item.w) || 0) / 2, dz);
    if (item.type === 'truss-tower') { const h = Number(item.h) || 0; return Math.hypot(lx, ly, dz < 0 ? -dz : Math.max(0, dz - h)); }
    const hw = (Number(item.w) || 1) / 2, hd = (Number(item.d) || 1) / 2;
    return Math.hypot(Math.max(0, Math.abs(lx) - hw), Math.max(0, Math.abs(ly) - hd), dz - (Number(item.h) || 0));
  }
  function regroup() {
    const hangers = layoutItems().filter(i => /^(truss|truss-circle|truss-tower|platform|booth)$/.test(i.type));
    const groups = new Map();
    S.rig.fixtures.forEach(f => {
      const p = f.position || { x: 0, y: 0, z: 0 };
      let best = null, bestD = Infinity;
      hangers.forEach(item => { const d = distanceTo(item, p); if (d < bestD) { bestD = d; best = item; } });
      const name = best && bestD < 2.5 ? (best.name || best.type) : p.z < 1.2 ? 'Floor' : 'Other lights';
      if (!groups.has(name)) groups.set(name, { name, ids: [], y: 0, n: 0 });
      const g = groups.get(name); g.ids.push(f.id); g.y += p.y; g.n++;
    });
    const byX = (a, b) => ((S.rig.byId.get(a).position || {}).x || 0) - ((S.rig.byId.get(b).position || {}).x || 0);
    S.groups = [...groups.values()].map(g => (g.ids.sort(byX), g)).sort((a, b) => a.y / a.n - b.y / b.n);
  }
  /* The kind a quick pick selects, by the same rule the Stage uses to draw the light. */
  function kindOf(profile) {
    if (!profile) return 'Other';
    const map = channelMap(profile), name = `${profile.name || ''} ${profile.source && profile.source.category || ''} ${profile.source && profile.source.subcategory || ''}`;
    if (map.has('pan') || map.has('tilt')) return /beam/i.test(name) ? 'Beam' : /wash/i.test(name) ? 'Wash' : 'Spot';
    if (/laser/i.test(name)) return 'Laser';
    if (/strobe|blinder/i.test(name)) return 'Strobe';
    const cells = new Set((profile.channels || []).map(c => c.cell && c.cell.id).filter(Boolean));
    if (cells.size >= 2) return 'Bar';
    return [...RGB, ...EXTRA, 'dimmer', 'intensity'].some(k => map.has(k)) ? 'Par' : 'Other';
  }
  function buildStrip() {
    regroup();
    S.kinds = new Map();
    S.rig.fixtures.forEach(f => { const k = kindOf(S.rig.profiles.get(f.profileId)); if (!S.kinds.has(k)) S.kinds.set(k, []); S.kinds.get(k).push(f.id); });
    const tile = id => {
      const f = S.rig.byId.get(id), p = S.rig.profiles.get(f.profileId);
      const label = `${f.name}, ${p ? `${p.manufacturer && !String(p.name || '').startsWith(p.manufacturer) ? p.manufacturer + ' ' : ''}${p.name || ''}` : ''}, ${p && p.mode || ''}, ${f.universe}.${String(f.address).padStart(3, '0')}`;
      return `<button type="button" class="stl-light" role="option" data-id="${esc(id)}" aria-selected="false" aria-label="${esc(label)}"><i></i></button>`;
    };
    const groups = S.groups.map(g => `<div class="stl-group"><span>${esc(g.name)} · ${g.ids.length}</span><div>${g.ids.map(tile).join('')}</div></div>`).join('');
    const picks = [['All', 'all'], ['None', 'none'], ...[...S.kinds.keys()].sort().map(k => [`${k} ${S.kinds.get(k).length}`, 'kind:' + k])]
      .map(([label, pick]) => `<button type="button" class="stl-btn stl-pick" data-stl-pick="${esc(pick)}">${esc(label)}</button>`).join('');
    S.el.strip.innerHTML = S.rig.fixtures.length
      ? `<div class="stl-groups">${groups}</div><div class="stl-picks" role="group" aria-label="Select"><span>Select</span>${picks}</div>`
      : `<p class="stl-empty">${gslLive() ? 'No lights yet: choose one in the Add tab, or Add › Light (Shift+A).' : 'Open GSL5 to see its lights here. The Stage draws and programs lights through GSL5.'}</p>`;
    paintSelection(); paintTiles(); paintGhosts();
  }
  function paintSelection(ids) {
    const on = new Set(ids || S.sel);
    S.el.strip.querySelectorAll('.stl-light').forEach(t => t.setAttribute('aria-selected', String(on.has(t.dataset.id))));
  }
  /* GSL5's emitter colours are linear light: shown on screen they are encoded to sRGB. */
  const lookColour = (r, g, b, w) => (w > 0 ? `rgb(${[r, g, b].map(c => Math.round(toSrgb(clamp01(c / w)) * 255)).join(',')})` : 'transparent');
  function lookOf(fid) {
    const p = fixtureProfile(fid), v = S.values[fid];
    if (!p || !v || !Preview || !Preview.evaluateLook) return null;
    const flat = {}; Object.keys(v).forEach(k => { flat[k] = valueOf(v[k]); });
    try { return Preview.evaluateLook(p, { values: flat }); } catch (_) { return null; }
  }
  function paintTiles() {
    S.el.strip.querySelectorAll('.stl-light').forEach(t => {
      const look = lookOf(t.dataset.id), slot = slotOf(t.dataset.id, S.values[t.dataset.id]); let r = 0, g = 0, b = 0, w = 0, level = 0;
      (look && look.emitters || []).forEach(e => { const l = clamp01(e.level), c = throughSlot(slot, e); r += c[0] * l; g += c[1] * l; b += c[2] * l; w += l; level = Math.max(level, l); });
      t.style.setProperty('--c', lookColour(r, g, b, w)); t.style.setProperty('--l', (level * 100).toFixed(1) + '%');
    });
    S.el.strip.classList.toggle('stl-stale', !gslLive() || stageMode() === 'preview');
  }

  /* ------------------------------------------------------------------ selection */
  function readSelection(force) {
    const st = Stage(); let list = [];
    try { list = st ? st.selection : []; } catch (_) { list = []; }
    const ids = (list || []).filter(id => typeof id === 'string' && id.startsWith('light:')).map(id => id.slice(6)).filter(id => S.rig.byId.has(id));
    const sig = ids.join('|');
    if (!force && sig === S.selSig) return false;
    S.sel = ids; S.selSig = sig;
    paintSelection(); paintHeader(); buildPanels();
    return true;
  }
  function selectIds(ids) {
    const st = Stage(); if (!st || !st.select) return;
    const list = ids.filter(id => S.rig.byId.has(id));
    if (!list.length) st.select(null);
    else { st.select('light:' + list[0]); list.slice(1).forEach(id => st.select('light:' + id, true)); }
    readSelection(true);
  }

  /* ------------------------------------------------------------------ header */
  /* The summary is a live region for screen readers: it is written only when what it says changes. */
  const setSummary = html => { if (S.summary !== html) { S.summary = html; S.el.sel.innerHTML = html; } };
  function paintHeader() {
    const el = S.el, n = S.sel.length;
    if (!n) setSummary(gslLive() ? '<span class="stl-dim">No lights selected</span>' : '<span class="stl-dim">GSL5 is not open</span>');
    else {
      const first = S.rig.byId.get(S.sel[0]), p = fixtureProfile(S.sel[0]);
      const types = new Set(S.sel.map(id => (S.rig.byId.get(id) || {}).profileId));
      const addrs = S.sel.map(id => S.rig.byId.get(id)).filter(Boolean).sort((a, b) => a.universe - b.universe || a.address - b.address);
      const fmt = f => `${f.universe}.${String(f.address).padStart(3, '0')}`;
      const range = addrs.length > 1 ? `${fmt(addrs[0])} to ${fmt(addrs[addrs.length - 1])}` : fmt(addrs[0]);
      const product = p ? `${p.manufacturer && !String(p.name || '').startsWith(p.manufacturer) ? p.manufacturer + ' ' : ''}${p.name || ''}` : first.profileId;
      setSummary(`<strong>${n} selected</strong><span class="stl-chip">${esc(product)}</span>${p && p.mode ? `<span class="stl-chip">${esc(p.mode)}</span>` : ''}${types.size > 1 ? `<span class="stl-chip stl-warn" title="The panels follow the first light. Other types take each value only where they have that control.">+${types.size - 1} other type${types.size > 2 ? 's' : ''}</span>` : ''}<span class="stl-addr">${esc(range)}</span>`);
    }
    el.clear.disabled = !n || !gslLive();
    el.armed.hidden = !(S.armed && gslLive());
    const mode = stageMode();
    el.region.querySelectorAll('[data-stl-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.stlMode === mode)));
  }

  /* ------------------------------------------------------------------ programmer panels */
  function controlKind(key, ch) {
    const bands = bandsOf(ch);
    if (bands.length <= 1) return 'slider';
    if (!bands.some(sloped)) return (key === 'cct' || key === 'color-temperature') && bands.length > 8 ? 'steps' : bands.length > 12 ? 'select' : 'chips';
    if (bands.every(sloped) && bands.length <= 2) return 'slider';
    return bands.length > 12 ? 'selectbands' : 'bands';
  }
  function control(key, ch) {
    const kind = controlKind(key, ch), label = NAMES[key] || ch.label || key, bands = bandsOf(ch);
    if (kind === 'slider') return `<label class="stl-field"><span>${esc(label)}</span><input type="range" min="0" max="1000" step="1" data-ctl="slider" data-key="${esc(key)}" aria-label="${esc(label)}"><output data-out="${esc(key)}"></output></label>`;
    if (kind === 'steps') return `<label class="stl-field"><span>${esc(label)}</span><input type="range" min="0" max="${bands.length - 1}" step="1" data-ctl="steps" data-key="${esc(key)}" aria-label="${esc(label)}"><output data-out="${esc(key)}"></output></label>`;
    const choose = `<label class="stl-field stl-choose"><span>${esc(label)}</span><select data-ctl="choose" data-key="${esc(key)}" aria-label="${esc(label)}">${bands.map(b => `<option value="${esc(b.name || b.id)}">${esc(b.name || b.id)}</option>`).join('')}</select></label>`;
    if (kind === 'select') return choose;
    if (kind === 'selectbands') return `<div class="stl-bandrow">${choose}<label class="stl-field stl-within"><span>Rate</span><input type="range" min="0" max="1000" step="1" data-ctl="within" data-key="${esc(key)}" aria-label="${esc(label)} rate within the chosen band"><output data-out="${esc(key)}"></output></label></div>`;
    return `<div class="stl-bandrow"><span>${esc(label)}</span><div class="stl-chips" role="group" aria-label="${esc(label)}">${bands.map(b => `<button type="button" data-ctl="band" data-key="${esc(key)}" data-band="${esc(b.name || b.id)}" title="${esc(b.name || b.id)}">${esc(b.name || b.id)}</button>`).join('')}</div>${kind === 'bands' ? `<label class="stl-field stl-within"><span>Rate</span><input type="range" min="0" max="1000" step="1" data-ctl="within" data-key="${esc(key)}" aria-label="${esc(label)} rate within the chosen band"><output data-out="${esc(key)}"></output></label>` : `<output class="stl-bandout" data-out="${esc(key)}"></output>`}</div>`;
  }
  function panel(key, title, body, extra) {
    const folded = !!S.ui.folded[key];
    return `<section class="stl-panel${folded ? ' folded' : ''}" data-panel="${key}" aria-label="${esc(title)}"><header><button type="button" class="stl-fold" data-fold="${key}" aria-expanded="${!folded}" title="${folded ? 'Open' : 'Fold'} ${esc(title)}">${ICON.fold}</button><span class="stl-ptitle">${esc(title)}</span>${extra ? `<em>${extra}</em>` : ''}</header><div class="stl-pbody">${body}</div></section>`;
  }
  function buildPanels() {
    const box = S.el.panels; if (!box) return;
    const fid = S.sel[0], p = fixtureProfile(fid);
    const sig = `${fid || ''}|${p ? p.id : ''}|${S.sel.length > 1}|${S.ui.order.join(',')}`;
    if (sig === S.built && box.childElementCount) { paintControls(true); return; }
    S.built = sig;
    if (!fid || !p) {
      box.innerHTML = `<p class="stl-empty">${!gslLive() ? 'Open GSL5 to program lights: the Stage programs them through GSL5.' : S.rig.fixtures.length ? 'Select lights in the strip above or in the 3D view to program them.' : 'No lights yet: choose one in the Add tab, or Add › Light (Shift+A).'}</p>`;
      return;
    }
    const map = channelMap(p), has = k => map.has(k);
    const html = S.ui.order.map(key => {
      if (key === 'dim') {
        const k = has('dimmer') ? 'dimmer' : has('intensity') ? 'intensity' : '';
        if (!k) return [...RGB, ...CMY, ...EXTRA].some(has) ? panel('dim', 'Dim', '<p class="stl-note">No dimmer channel: its colour sets its level.</p>') : '';
        return panel('dim', 'Dim', `<div class="stl-dim"><button type="button" class="stl-btn" data-act="full">Full</button><input type="range" class="stl-vfader" min="0" max="1000" step="1" data-ctl="slider" data-key="${k}" aria-label="Dim"><output data-out="${k}"></output><button type="button" class="stl-btn" data-act="off">Off</button></div>`);
      }
      if (key === 'colour') {
        const mix = RGB.every(has) ? 'rgb' : CMY.every(has) ? 'cmy' : '';
        const names = PANELS.colour.keys.filter(has).filter(k => !['color-wheel', 'color-wheel-2', 'color-macro'].includes(k)).map(k => NAMES[k] || k);
        const rows = [...EXTRA, 'cct', 'color-temperature', 'color-wheel', 'color-wheel-2', 'color-macro'].filter(has).map(k => control(k, map.get(k))).join('');
        if (!mix && !rows) return '';
        /* Where the wheel or preset slot colours come from (step 4: LEE's stated colours, ACME's printed swatches). */
        const rec = opticsOf(fid), sources = rec && Optics().colourSources ? Optics().colourSources(rec) : [];
        const fromWhere = rows && (has('color-wheel') || has('color-wheel-2') || has('color-macro')) ? `<p class="stl-note" data-out="colour-source">${sources.length ? 'Slot colours: ' + esc(sources.join(' · ')) : 'Slot colours not stated in the papers on disk: drawn as the light mixes them, or white.'}</p>` : '';
        const picker = mix ? `<div class="stl-colour"><div class="stl-sv" data-ctl="sv" role="slider" tabindex="0" aria-label="Colour: saturation and brightness"><i></i></div><div class="stl-hue" data-ctl="hue" role="slider" tabindex="0" aria-label="Colour: hue"><i></i></div><div class="stl-swatches" role="group" aria-label="Colours">${SWATCHES.map(([hex, name]) => `<button type="button" data-ctl="swatch" data-hex="${hex}" style="--s:${hex}" title="${esc(name)}" aria-label="${esc(name)}"></button>`).join('')}<output class="stl-hex" data-out="hex"></output></div></div>` : '';
        return panel('colour', 'Colour', picker + rows + fromWhere, esc(names.join(' · ') || (has('color-wheel') ? 'Colour wheel' : '')));
      }
      if (key === 'position') {
        if (!has('pan') && !has('tilt')) return '';
        const phys = p.source && p.source.physical || {}, travel = [phys.panDegrees ? `pan ${phys.panDegrees}°` : '', phys.tiltDegrees ? `tilt ${phys.tiltDegrees}°` : ''].filter(Boolean).join(' · ');
        return panel('position', 'Position', `<div class="stl-pos"><div class="stl-pad" data-ctl="pad" role="slider" tabindex="0" aria-label="Pan and tilt"><i></i></div><div class="stl-poscol">${has('pan') ? control('pan', map.get('pan')) : ''}${has('tilt') ? control('tilt', map.get('tilt')) : ''}<div class="stl-row"><button type="button" class="stl-btn" data-act="centre">Centre</button>${S.sel.length > 1 && has('pan') ? `<label class="stl-field stl-fan"><span>Fan</span><input type="range" min="0" max="1000" step="1" value="0" data-ctl="fan" aria-label="Fan the pan across the selected lights"><output data-out="fan">0°</output></label>` : ''}</div></div></div>`, travel ? esc(travel + ' travel') : '');
      }
      if (key === 'beam') {
        const present = PANELS.beam.keys.filter(has);
        const missing = ['zoom', 'focus', 'iris', 'frost', 'gobo', 'prism'].filter(k => !has(k) && !(k === 'zoom' && has('wash-zoom')));
        /* What ACME states for this product (step 4), and the lens or mode the Stage keeps for this light. */
        const rec = opticsOf(fid), choices = rec ? Optics().optionsOf(rec) : null, lens = lensOf(fid);
        const line = rec ? `<p class="stl-note stl-optics" data-out="optics">${esc(Optics().describe(rec, { lens }))}</p>` : '';
        const chooser = choices ? `<label class="stl-field stl-choose"><span>${esc(choices.label)}</span><select data-ctl="lens" aria-label="${esc(choices.label)}, ${esc(choices.why)}">${choices.names.map(n => `<option value="${esc(n)}"${n === (lens || choices.names[0]) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : '';
        const notes = present.length ? (missing.length ? `<p class="stl-note">No ${esc(missing.join(', '))} on this light.</p>` : '') : '<p class="stl-note">No beam controls on this light.</p>';
        return panel('beam', 'Beam', line + chooser + present.map(k => control(k, map.get(k))).join('') + notes);
      }
      if (key === 'strobe') {
        if (!has('shutter')) return '';
        return panel('strobe', 'Strobe', `<div class="stl-row"><button type="button" class="stl-btn" data-act="open">Open</button></div>${control('shutter', map.get('shutter'))}`, Engine && Engine.strobeFraction && Engine.strobeFraction(map.get('shutter'), 1) != null ? 'rate in Hz' : 'rates as the chart names them');
      }
      return '';
    }).join('');
    box.innerHTML = html || '<p class="stl-empty">This light has none of the channels these panels cover.</p>';
    paintControls(true);
  }

  /* Reads the first selected light's evaluated values back into the controls (never the one being dragged). */
  function paintControls() {
    const box = S.el.panels, fid = S.sel[0], p = fixtureProfile(fid);
    if (!box || !p) return;
    const map = channelMap(p), v = S.values[fid] || {};
    const val = ch => { const raw = v[ch.attribute]; return Number.isFinite(valueOf(raw)) ? clamp01(valueOf(raw)) : 0; };
    const phys = p.source && p.source.physical || {};
    /* The zoom reads in degrees where ACME states the range (the beam angle at this zoom, or the zoom angle). */
    const rec = opticsOf(fid), zoomDeg = rec ? Optics().zoomText(rec, v, { lens: lensOf(fid) }) : '';
    box.querySelectorAll('[data-key]').forEach(input => {
      const key = input.dataset.key, ch = map.get(key); if (!ch) return;
      const f = val(ch), out = box.querySelector(`output[data-out="${CSS.escape(key)}"]`);
      const d = describe(ch, f), band = d.band || bandAt(ch, f), bandName = band ? String(band.name || band.id || '') : '';
      const kind = input.dataset.ctl;
      if (input === S.active) return;
      if (kind === 'slider') input.value = String(Math.round(f * 1000));
      else if (kind === 'steps') { const i = bandsOf(ch).findIndex(b => b === band || (b.name || b.id) === bandName); if (i >= 0) input.value = String(i); }
      else if (kind === 'choose') { if (bandName) input.value = bandName; }
      else if (kind === 'band') input.setAttribute('aria-pressed', String(!!bandName && input.dataset.band.toLowerCase() === bandName.toLowerCase()));
      else if (kind === 'within') {
        const on = band && sloped(band); input.disabled = !on;
        if (on) { const start = +band.dmxStart, end = Math.max(start + 1, +band.dmxEnd); input.value = String(Math.round(clamp01((f * maxDmx(ch) - start) / (end - start)) * 1000)); }
      }
      if (out) {
        if (key === 'pan' && phys.panDegrees) out.textContent = `${Math.round(f * phys.panDegrees)}°`;
        else if (key === 'tilt' && phys.tiltDegrees) out.textContent = `${Math.round(f * phys.tiltDegrees)}°`;
        else if ((key === 'zoom' || key === 'wash-zoom') && zoomDeg) out.textContent = zoomDeg;
        else if (kind === 'slider' && bandsOf(ch).length <= 1) out.textContent = d.band && Number(d.band.displayStart) !== Number(d.band.displayEnd) && String(d.band.unit || '').toLowerCase() !== 'percent' ? d.text.replace(String(d.band.name || ''), '').trim() : `${Math.round(f * 100)}%`;
        else out.textContent = d.text;
      }
    });
    /* Colour picker: from the light's own red, green and blue (or cyan, magenta and yellow). */
    if (!S.colourDrag) {
      const rgb = RGB.every(k => map.has(k)) ? RGB.map(k => toSrgb(val(map.get(k)))) : CMY.every(k => map.has(k)) ? CMY.map(k => toSrgb(1 - val(map.get(k)))) : null;
      if (rgb) { const hsv = rgbToHsv(...rgb); if (hsv[2] > 0.001) S.hsv = hsv[1] > 0.001 ? hsv : [S.hsv[0], hsv[1], hsv[2]]; paintPicker(rgb); }
    }
    const pad = box.querySelector('.stl-pad i');
    if (pad && S.active !== 'pad') { const pan = map.get('pan'), tilt = map.get('tilt'); pad.style.left = ((pan ? val(pan) : 0.5) * 100) + '%'; pad.style.top = ((1 - (tilt ? val(tilt) : 0.5)) * 100) + '%'; }
  }
  function paintPicker(rgb) {
    const box = S.el.panels, sv = box.querySelector('.stl-sv'), hue = box.querySelector('.stl-hue'), hex = box.querySelector('[data-out="hex"]');
    if (!sv) return;
    const [h, s, v] = S.hsv;
    sv.style.setProperty('--h', String(Math.round(h * 360)));
    sv.querySelector('i').style.left = (s * 100) + '%'; sv.querySelector('i').style.top = ((1 - v) * 100) + '%';
    hue.querySelector('i').style.left = (h * 100) + '%';
    if (hex) hex.textContent = rgbToHex(rgb || hsvToRgb(h, s, v));
  }

  /* ------------------------------------------------------------------ programming through GSL5 */
  const channel = new BroadcastChannel(LINK);
  const post = message => { try { channel.postMessage(message); } catch (_) { /* closed */ } };
  function ensureLive() {
    if (!gslLive()) { say('Open GSL5 first: the Stage programs lights through it.', 'bad'); return false; }
    if (stageMode() === 'preview') {
      const st = Stage(); if (st && st.setMode) st.setMode('live');
      say('The Programmer works through GSL5, so the Stage now shows Live GSL5.');
      paintHeader();
    }
    return true;
  }
  /* A shutter reads as closed when its value sits in a flat band named closed (or at 0 with no table). */
  function shutterClosed(ch, raw) {
    const v = valueOf(raw), f = Number.isFinite(v) ? clamp01(v) : 0, band = bandAt(ch, f);
    return band ? !sloped(band) && /clos|blackout|shut/i.test(String(band.name || band.id || '')) : f <= 0.004;
  }
  /* out: { fixtureId: { attribute: fraction } }. So that what is programmed can be seen: a dark light is brought
     to full, and a light being lit gets its closed shutter opened - unless the shutter was set here by hand, and
     never while output is armed (then the panel says what is closed instead). */
  function program(out, label) {
    const ids = Object.keys(out); if (!ids.length) { say(label ? `None of the selected lights has ${label}.` : '', 'bad'); return; }
    if (!ensureLive()) return;
    let raised = 0, closed = 0;
    ids.forEach(fid => {
      const p = fixtureProfile(fid), map = channelMap(p), vals = out[fid], now = S.values[fid] || {};
      const dim = map.get('dimmer') || map.get('intensity'), shutter = map.get('shutter');
      if (shutter && shutter.attribute in vals) S.handShutter.add(fid);
      const dimNow = dim ? valueOf(now[dim.attribute]) : 1;
      if (dim && !(dim.attribute in vals) && !(dimNow > 0.004) && !S.armed) { vals[dim.attribute] = 1; raised++; }
      const lit = dim ? (dim.attribute in vals ? vals[dim.attribute] > 0.004 : dimNow > 0.004) : true;
      if (shutter && lit && !(shutter.attribute in vals) && !S.handShutter.has(fid) && shutterClosed(shutter, now[shutter.attribute])) {
        if (S.armed) closed++; else { vals[shutter.attribute] = restFraction(shutter); raised++; }
      }
      S.pending[fid] = Object.assign(S.pending[fid] || {}, vals);
      S.values[fid] = Object.assign({}, S.values[fid], vals);
      const at = Date.now(), recent = S.recent[fid] = S.recent[fid] || {};
      Object.keys(vals).forEach(attr => { recent[attr] = { v: vals[attr], at }; });
    });
    if (raised) say('Dark lights were brought up with the shutter open, so you can see them.');
    else if (closed) say(`The shutter is closed on ${closed} light${closed === 1 ? '' : 's'}: press Open under Strobe.`, 'bad');
    if (!S.sendTimer) S.sendTimer = setTimeout(flush, SEND_MS);
  }
  function flush() {
    S.sendTimer = 0;
    const ids = Object.keys(S.pending); if (!ids.length) return;
    post({ kind: 'program', requestId: `stage-lights-${++S.serial}`, fixtureIds: ids, values: S.pending, select: true });
    S.pending = {};
  }
  function forSelected(key, pick) {
    const out = {};
    S.sel.forEach((fid, index) => {
      const map = channelMap(fixtureProfile(fid)), ch = map.get(key); if (!ch) return;
      const v = pick(ch, fid, index); if (v == null || !Number.isFinite(v)) return;
      (out[fid] = out[fid] || {})[ch.attribute] = clamp01(v);
    });
    return out;
  }
  function merge(...parts) { const out = {}; parts.forEach(part => Object.entries(part).forEach(([fid, v]) => { out[fid] = Object.assign(out[fid] || {}, v); })); return out; }
  function setColour(rgb, whiteToo) {
    const out = {}, lin = rgb.map(c => toLinear(clamp01(c)));
    S.sel.forEach(fid => {
      const map = channelMap(fixtureProfile(fid)), v = {};
      if (RGB.every(k => map.has(k))) RGB.forEach((k, i) => { v[map.get(k).attribute] = clamp01(lin[i]); });
      else if (CMY.every(k => map.has(k))) CMY.forEach((k, i) => { v[map.get(k).attribute] = clamp01(1 - lin[i]); });
      else return;
      EXTRA.forEach(k => { if (map.has(k)) v[map.get(k).attribute] = whiteToo && k === 'white' ? 1 : 0; });
      out[fid] = v;
    });
    program(out, 'colour mixing');
  }
  function bandFor(key, name, within) { return forSelected(key, ch => bandFraction(ch, name, within)); }
  /* The lens or mode chosen in the Beam panel goes to every selected light of the same product, kept in the Stage's
     layout (ShowaveStage.setLightLens), so the Stage draws that option's stated angles. */
  function setLens(name) {
    const st = Stage(), rec = opticsOf(S.sel[0]);
    if (!st || typeof st.setLightLens !== 'function' || !rec) return;
    const ids = S.sel.filter(id => { const r = opticsOf(id); return r && r.slug === rec.slug; });
    const n = st.setLightLens(ids, name);
    S.built = ''; buildPanels();
    if (n) say(`${name} kept for ${n} light${n === 1 ? '' : 's'}: the Stage draws its stated angles.`);
  }

  /* ------------------------------------------------------------------ ACME products in the Stage's light list
     (step 4) Any of ACME's products can be hung from the Stage's hang panel: an "ACME library" group is added to its
     Light type list each time the panel is drawn, from GSL5's ACME index (loaded the first time it is needed). GSL5
     adds the product to its show when the lights are hung (gsl5-stage-link.js). */
  let acmeLoading = null;
  function acmeIndex() {
    if (global.ShowaveGSL5AcmeIndex) return Promise.resolve(global.ShowaveGSL5AcmeIndex);
    if (!acmeLoading) acmeLoading = new Promise((resolve, reject) => {
      const s = doc.createElement('script'); s.src = 'gsl5-acme-index.js';
      s.onload = () => resolve(global.ShowaveGSL5AcmeIndex || null);
      s.onerror = () => { acmeLoading = null; reject(new Error('The ACME index did not load.')); };
      doc.head.appendChild(s);
    });
    return acmeLoading;
  }
  function addAcmeGroup(select) {
    if (!select || select.querySelector('optgroup[data-acme]')) return;
    acmeIndex().then(index => {
      if (!index || !Array.isArray(index.modes) || !select.isConnected || select.querySelector('optgroup[data-acme]')) return;
      const own = new Set([...select.options].map(o => o.value));
      const group = doc.createElement('optgroup'); group.label = 'ACME library'; group.dataset.acme = '1';
      index.modes.forEach(m => {
        if (!m || !m.id || own.has(m.id)) return;
        const o = doc.createElement('option'); o.value = m.id;
        o.textContent = `${String(m.name || m.product).replace(/^ACME\s+/i, '')} · ${String(m.mode || '').split(' · ')[0] || m.footprint + ' ch'}`;
        group.appendChild(o);
      });
      select.appendChild(group);
    }, () => {});
  }
  const inspector = doc.getElementById('stageInspector');
  if (inspector && global.MutationObserver) {
    new MutationObserver(() => addAcmeGroup(inspector.querySelector('#stageHangType'))).observe(inspector, { childList: true, subtree: true });
    addAcmeGroup(inspector.querySelector('#stageHangType'));
  }

  /* ------------------------------------------------------------------ the light library (adding lights, 2026-11-28)
     One library of every light SHOWAVE can patch: ACME's 65 products (GSL5's ACME index, one entry per DMX mode read
     from ACME's own charts), GSL5's generic profiles and samples, and any other profile the show already uses. Search
     by name, maker or kind. The kinds are the makers' own (ACME's tags and categories, GSL5's sample categories), never
     guessed. Only facts SHOWAVE holds are shown: the mode's channel count from the chart, the angles ACME states
     (showave-stage-optics.js, with the line each was read from) and the ACME index's stated figures (pan, tilt,
     weight, power, IP, output) with their source. The mode is chosen here, before placing. It opens from
     Add › Light… (Shift+A), the + on the Sources' Lights group, this region's Add tab and the empty stage's note; it is
     ONE element, shown in the side panel or in the Add tab. Placing itself is the Stage's (ShowaveStage.beginPlacing). */
  const KINDS = [['all', 'All'], ['moving', 'Moving heads'], ['wash', 'Washes'], ['beam', 'Beams'], ['par', 'PARs'], ['strobe', 'Strobes'], ['bar', 'Bars'], ['blinder', 'Blinders'], ['laser', 'Lasers'], ['effect', 'Effects']];
  const KIND_LABEL = Object.fromEntries(KINDS);
  const LIB = { el: null, dock: null, search: null, kinds: null, list: null, facts: null, open: false, host: '', intent: 'place', target: null, q: '',
    kind: KIND_LABEL[S.ui.libKind] ? S.ui.libKind : 'all', count: S.ui.libCount, spacing: S.ui.libSpacing, pick: '', modeId: '', catalog: null, catalogSig: '', status: '', tone: '', placing: null };
  const footprintOf = p => Math.max(1, Number(p && p.footprint) || (p && Array.isArray(p.channels) ? p.channels.reduce((n, ch) => n + (Number(ch.bits) === 16 ? 2 : 1), 0) : 1));
  function modeLabel(mode, footprint) {
    const first = String(mode || '').split(' · ')[0].trim(), ch = `${footprint} ch`;
    return !first || /^\d+-?ch(annels?)?$/i.test(first.replace(/\s+/g, '')) ? ch : `${first} · ${ch}`;
  }
  /* ACME's own tags and categories (GSL5's ACME index). A hybrid (beam / spot / wash) is listed with the beams. */
  function acmeKinds(modes) {
    const tags = new Set(), cats = new Set(), k = new Set();
    modes.forEach(m => { const src = m.source || {}; (src.tags || []).forEach(t => tags.add(t)); cats.add(src.category); });
    if (tags.has('moving-head')) k.add('moving');
    if (tags.has('wash') || tags.has('led-wash')) k.add('wash');
    if (tags.has('beam') || tags.has('hybrid')) k.add('beam');
    ['par', 'strobe', 'bar', 'blinder', 'effect'].forEach(t => { if (tags.has(t)) k.add(t); });
    if (cats.has('ACME · LASER')) k.add('laser');
    return k;
  }
  /* GSL5's sample categories, with the kind the profile's own name states. */
  function sampleKinds(p) {
    const cat = String(p && p.source && p.source.category || ''), name = String(p && p.name || ''), k = new Set();
    if (/moving heads/i.test(cat)) { k.add('moving'); if (/beam|hybrid/i.test(name)) k.add('beam'); if (/wash/i.test(name)) k.add('wash'); }
    if (/par & wash/i.test(cat)) { if (/\bpar\b/i.test(name)) k.add('par'); if (/wash/i.test(name)) k.add('wash'); }
    if (/pixels & battens/i.test(cat) && /bar|tube|batten/i.test(name)) k.add('bar');
    if (/strobes & blinders/i.test(cat)) { if (/strobe/i.test(name)) k.add('strobe'); if (/blinder/i.test(name)) k.add('blinder'); }
    if (/special fx/i.test(cat)) k.add(/laser/i.test(name) ? 'laser' : 'effect');
    return k;
  }
  function catalog() {
    const acme = global.ShowaveGSL5AcmeIndex || null, samples = global.ShowaveGSL5Samples || null;
    const sig = `${acme && acme.modes ? acme.modes.length : 0}|${[...S.rig.profiles.keys()].join(',')}`;
    if (LIB.catalog && LIB.catalogSig === sig) return LIB.catalog;
    const out = [], seen = new Set();
    if (acme && Array.isArray(acme.products) && Array.isArray(acme.modes)) {
      const byProduct = new Map();
      acme.modes.forEach(m => { if (!m || !m.id) return; const k = m.product || (m.source && m.source.product); if (!byProduct.has(k)) byProduct.set(k, []); byProduct.get(k).push(m); });
      acme.products.forEach(p => {
        const modes = (byProduct.get(p.slug) || []).slice().sort((a, b) => (Number(a.source && a.source.modeIndex) || 0) - (Number(b.source && b.source.modeIndex) || 0));
        if (!modes.length) return;
        modes.forEach(m => seen.add(m.id));
        out.push({ key: 'acme:' + p.slug, group: 'acme', maker: 'ACME', name: String(p.name || p.slug), slug: p.slug, style: p.moverStyle || '', product: p, kinds: acmeKinds(modes),
          category: String(modes[0].source && modes[0].source.category || ''), origin: String(p.origin || ''),
          modes: modes.map(m => ({ id: m.id, label: modeLabel(m.mode, m.footprint), footprint: Math.max(1, Number(m.footprint) || 1) })) });
      });
    }
    const one = (p, group, maker) => {
      if (!p || !p.id || seen.has(p.id)) return;
      seen.add(p.id);
      const fp = footprintOf(p);
      out.push({ key: group + ':' + p.id, group, maker, name: String(p.name || p.id), style: '', profile: p, kinds: sampleKinds(p), category: String(p.source && p.source.category || ''),
        modes: [{ id: p.id, label: p.mode ? modeLabel(p.mode, fp) : `${fp} ch`, footprint: fp }] });
    };
    if (Engine && Engine.profiles) Object.values(Engine.profiles).forEach(p => one(p, 'generic', 'Generic'));
    if (samples && Array.isArray(samples.profiles)) samples.profiles.filter(p => !/control|test/i.test(String(p.source && p.source.category))).forEach(p => one(p, 'generic', 'Generic'));
    S.rig.profiles.forEach(p => one(p, 'show', String(p.manufacturer || 'This show')));
    LIB.catalog = out; LIB.catalogSig = sig;
    return out;
  }
  function libMatches(item) {
    if (LIB.kind !== 'all' && !item.kinds.has(LIB.kind)) return false;
    const words = LIB.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const hay = `${item.maker} ${item.name} ${item.style} ${item.category} ${[...item.kinds].map(k => KIND_LABEL[k]).join(' ')} ${item.modes.map(m => m.label).join(' ')}`.toLowerCase();
    return words.every(w => hay.includes(w));
  }
  const picked = () => (LIB.pick ? catalog().find(i => i.key === LIB.pick) || null : null);
  const modeOf = item => (item ? item.modes.find(m => m.id === LIB.modeId) || item.modes[0] : null);
  const hasBody = item => { const fm = global.ShowaveFixtureModels; try { return !!(item.slug && fm && fm.index && fm.index[item.slug]); } catch (_) { return false; } };
  function ensureAcme() {
    if (global.ShowaveGSL5AcmeIndex || LIB.acmeAsked) return;
    LIB.acmeAsked = true;
    acmeIndex().then(() => { LIB.catalog = null; renderLibrary(); }, () => { LIB.acmeAsked = false; libSay('ACME\'s products did not load; GSL5\'s own profiles are listed.', 'bad'); });
  }

  function buildLibrary() {
    const el = doc.createElement('div');
    el.className = 'stl-lib'; el.id = 'stageLightLibrary'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Light library');
    el.innerHTML = `
      <div class="stl-lib-find">
        <input type="search" data-lib="q" placeholder="Search name, maker or kind" aria-label="Search lights by name, maker or kind" autocomplete="off" spellcheck="false">
        <div class="stl-lib-kinds" role="group" aria-label="Kinds of light"></div>
      </div>
      <div class="stl-lib-list" role="listbox" aria-label="Lights"></div>
      <div class="stl-lib-facts" aria-live="polite"></div>`;
    const dock = doc.createElement('section');
    dock.className = 'stl-libdock'; dock.id = 'stageLightLibraryDock'; dock.setAttribute('aria-label', 'Add a light'); dock.hidden = true;
    dock.innerHTML = '<header><strong>Add a light</strong><span class="stl-lib-for"></span><button type="button" class="stl-lib-close" data-lib-act="close" aria-label="Close the light library" title="Close (Esc)">×</button></header>';
    dock.appendChild(el);
    const outliner = doc.getElementById('stageOutliner');
    if (outliner && outliner.parentElement) outliner.insertAdjacentElement('afterend', dock); else viewport.appendChild(dock);
    Object.assign(LIB, { el, dock, search: el.querySelector('[data-lib="q"]'), kinds: el.querySelector('.stl-lib-kinds'), list: el.querySelector('.stl-lib-list'), facts: el.querySelector('.stl-lib-facts') });
    bindLibrary();
  }
  function hostLibrary() {
    if (!LIB.el) return;
    const inRegion = S.ui.state === 'open' && S.ui.tab === 'add', want = inRegion ? S.el.addtab : LIB.dock;
    if (LIB.el.parentElement !== want) want.appendChild(LIB.el);
    LIB.host = inRegion ? 'region' : LIB.open ? 'side' : '';
    LIB.el.dataset.host = inRegion ? 'region' : 'side';
    LIB.dock.hidden = inRegion || !LIB.open;
    if (LIB.host) { ensureAcme(); renderLibrary(); }
    syncHint();
  }
  function openLibrary(opts) {
    if (!LIB.el) return false;
    const o = opts || {};
    LIB.intent = ['place', 'row', 'hang'].includes(o.intent) ? o.intent : 'place';
    LIB.target = LIB.intent === 'hang' && o.target && o.target.id ? { id: String(o.target.id), name: String(o.target.name || 'the selected truss') } : null;
    if (LIB.intent === 'hang' && !LIB.target) LIB.intent = 'row';
    if (!(S.ui.state === 'open' && S.ui.tab === 'add')) LIB.open = true;
    hostLibrary();
    libSay(LIB.intent === 'hang' ? `Choose a light to hang on ${LIB.target.name}.` : LIB.intent === 'row' ? 'Choose a light, then Row…: click a truss to hang the row along it.' : '');
    const focus = () => { try { LIB.search.focus({ preventScroll: true }); LIB.search.select(); } catch (_) { /* not shown */ } };
    focus(); requestAnimationFrame(focus);
    return true;
  }
  function closeLibrary() {
    LIB.open = false; LIB.intent = 'place'; LIB.target = null; hostLibrary();
    const canvas = doc.getElementById('stageCanvas'); if (canvas && LIB.el.contains(doc.activeElement)) canvas.focus({ preventScroll: true });
  }
  function libSay(text, tone) { LIB.status = text || ''; LIB.tone = tone || ''; paintLibStatus(); }
  function paintLibStatus() {
    const out = LIB.facts && LIB.facts.querySelector('.stl-lib-status'); if (!out) return;
    /* While placing the line follows the pointing; a refusal from GSL5 stays on it until the next placement. */
    const p = LIB.placing, refused = LIB.tone === 'bad' && LIB.status;
    const html = p ? `<span>${esc(refused ? LIB.status : p.busy ? 'Patching in GSL5…' : p.summary || (p.row ? `Click a truss for a row of ${p.count} · drag over part of it · Esc to stop` : 'Click to place one · drag along a truss for a row · Esc to stop'))}</span><button type="button" class="stl-btn" data-lib-act="stop">Stop <kbd>Esc</kbd></button>` : esc(LIB.status);
    if (out.dataset.html !== html) { out.innerHTML = html; out.dataset.html = html; }
    out.dataset.tone = refused ? 'bad' : p ? 'live' : LIB.tone;
  }
  const chip = (label, value, title) => `<span class="stl-lib-chip"${title ? ` title="${esc(title)}"` : ''}>${esc(label)} <b>${esc(value)}</b></span>`;
  const deg1 = v => String(Number(Number(v).toFixed(1)));
  const spanDeg = a => (Array.isArray(a) ? `${deg1(Math.min(a[0], a[1]))}–${deg1(Math.max(a[0], a[1]))}°` : `${deg1(a)}°`);
  /* A short form of the angles ACME states, from the same table the Stage draws with. */
  function opticsChip(e) {
    if (!e) return null;
    if (e.zoom) return ['Zoom', spanDeg(e.zoom.beam || e.zoom.range || e.zoom.field)];
    if (e.frost) { const b = Object.values(e.frost.steps || {}).map(s => s.beam).filter(Number.isFinite); return b.length ? ['Beam', `${spanDeg([Math.min(...b), Math.max(...b)])} by frost`] : null; }
    if (e.options) { const b = e.options.list.map(o => o.beam).filter(Number.isFinite); return [e.options.label, `${e.options.list.length} options${b.length ? ', ' + spanDeg([Math.min(...b), Math.max(...b)]) : ''}`]; }
    if (e.beam != null) return ['Beam', spanDeg(e.beam)];
    if (e.field != null) return ['Field', spanDeg(e.field)];
    return null;
  }
  function factsHtml(item) {
    if (!item) return '<p class="stl-lib-none">Choose a light to see what SHOWAVE knows about it, then place it on the stage.</p><p class="stl-lib-status" role="status"></p>';
    const mode = modeOf(item), chips = [], lines = [];
    chips.push(chip('Mode', `${mode.footprint} ch`, 'Channels in this mode, from the DMX chart'));
    if (item.group === 'acme') {
      const optics = global.ShowaveStageOptics, entry = optics && optics.table ? optics.table[item.slug] : null;
      const sources = entry && Array.isArray(entry.sources) ? entry.sources.map(s => `${s[0]}: ${s[1]}`).join(' · ') : '';
      const o = opticsChip(entry); if (o) chips.push(chip(o[0], o[1], sources ? `ACME ${sources}` : ''));
      const ph = item.product.physical || {}, src = String(ph.source || '');
      if (Number.isFinite(ph.panDeg)) chips.push(chip('Pan', `${ph.panDeg}°`, src));
      if (Number.isFinite(ph.tiltDeg)) chips.push(chip('Tilt', `${ph.tiltDeg}°`, src));
      const more = [Number.isFinite(ph.weightKg) ? `${ph.weightKg} kg` : '', Number.isFinite(ph.powerW) ? `${ph.powerW.toLocaleString('en-GB')} W` : '', ph.ipRating || '', Number.isFinite(ph.lumens) ? `${ph.lumens.toLocaleString('en-GB')} lm` : '', ph.lightSource || ''].filter(Boolean);
      if (entry && optics.forProfile) {
        let words = ''; try { words = optics.describe(optics.forProfile({ id: mode.id, manufacturer: 'ACME', source: { provider: 'ACME', origin: item.origin } })); } catch (_) { words = ''; }
        if (words) lines.push(`<p class="stl-lib-line" title="${esc(sources)}"><span>Optics</span>${esc(words)}</p>`);
      } else lines.push('<p class="stl-lib-line"><span>Optics</span>No angle on file for this product: the Stage draws it with its generic angle.</p>');
      if (more.length) lines.push(`<p class="stl-lib-line" title="${esc(src)}"><span>Stated</span>${esc(more.join(' · '))}</p>`);
      lines.push(`<p class="stl-lib-src">From ACME's DMX chart (mode), its leaflet (angles) and GSL5's ACME index${src ? ` (${esc(src.split(':')[0])})` : ''}.${hasBody(item) ? ' Drawn with DVI\'s 3D body of this product.' : ''}</p>`);
    } else {
      const names = (item.profile.channels || []).map(ch => String(ch.name || ch.attribute || '').trim()).filter(Boolean);
      if (names.length) lines.push(`<p class="stl-lib-line"><span>Channels</span>${esc(names.slice(0, 12).join(' · '))}${names.length > 12 ? ` · and ${names.length - 12} more` : ''}</p>`);
      lines.push(`<p class="stl-lib-src">${item.group === 'show' ? 'A profile in this GSL5 show.' : 'A GSL5 profile, not a maker\'s product.'} No maker's figures: the Stage draws it with its generic angles.</p>`);
    }
    const rowOn = LIB.intent === 'row' || LIB.intent === 'hang';
    const modes = `<label class="stl-lib-field"><span>Mode</span><select data-lib="mode" aria-label="DMX mode">${item.modes.map(m => `<option value="${esc(m.id)}"${m.id === mode.id ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>`;
    const row = `<label class="stl-lib-field stl-lib-num"${rowOn ? '' : ' hidden'}><span>Lights in the row</span><input type="number" data-lib="count" min="1" max="48" step="1" value="${LIB.count}"></label>`;
    const spacing = `<label class="stl-lib-field stl-lib-num"><span>Spacing when dragging</span><input type="number" data-lib="spacing" min="0.1" max="20" step="0.25" value="${LIB.spacing.toFixed(2)}"><i>m</i></label>`;
    const acts = LIB.intent === 'hang' && LIB.target
      ? `<button type="button" class="stl-btn stl-strong" data-lib-act="hang">Hang on ${esc(LIB.target.name)}</button><button type="button" class="stl-btn" data-lib-act="place">Place by pointing</button>`
      : `<button type="button" class="stl-btn stl-strong" data-lib-act="place">Place on the stage</button><button type="button" class="stl-btn" data-lib-act="row" title="Click a truss to hang an evenly spaced row along it">Row…</button>`;
    return `<div class="stl-lib-info"><h4>${esc(item.maker)} · ${esc(item.name)}</h4><div class="stl-lib-chips">${chips.join('')}</div>${lines.join('')}</div>`
      + `<div class="stl-lib-controls">${modes}${row}${spacing}<div class="stl-lib-acts">${acts}</div><p class="stl-lib-status" role="status"></p></div>`;
  }
  function renderLibrary() {
    if (!LIB.el || !LIB.host) return;
    const all = catalog(), shown = all.filter(libMatches);
    const kindsHtml = KINDS.map(([k, label]) => `<button type="button" class="stl-lib-kind" data-lib-kind="${k}" aria-pressed="${LIB.kind === k}">${esc(label)}</button>`).join('');
    if (LIB.kinds.dataset.html !== kindsHtml) { LIB.kinds.innerHTML = kindsHtml; LIB.kinds.dataset.html = kindsHtml; }
    const groups = [['acme', 'ACME', 'products'], ['generic', 'Generic', 'profiles'], ['show', 'In this GSL5 show', 'profiles']];
    const rowHtml = i => {
      const right = i.group === 'acme' ? (hasBody(i) ? '3D body' : '') : `${i.modes[0].footprint} ch`;
      return `<button type="button" class="stl-lib-item" role="option" data-lib-key="${esc(i.key)}" aria-selected="${i.key === LIB.pick}"><i aria-hidden="true"></i><span>${esc(i.name)}</span>${right ? `<em>${esc(right)}</em>` : ''}</button>`;
    };
    const listHtml = groups.map(([g, title, noun]) => {
      const rows = shown.filter(i => i.group === g), total = all.filter(i => i.group === g).length;
      return rows.length ? `<h5>${esc(title)} · ${rows.length === total ? total : `${rows.length} of ${total}`} ${noun}</h5>${rows.map(rowHtml).join('')}` : '';
    }).join('') || `<p class="stl-lib-none">${global.ShowaveGSL5AcmeIndex ? `No light matches “${esc(LIB.q)}”${LIB.kind !== 'all' ? ` in ${esc(KIND_LABEL[LIB.kind])}` : ''}.` : 'Loading ACME\'s products…'}</p>`;
    if (LIB.list.dataset.html !== listHtml) { LIB.list.innerHTML = listHtml; LIB.list.dataset.html = listHtml; }
    renderFacts();
    const forEl = LIB.dock.querySelector('.stl-lib-for'); if (forEl) forEl.textContent = LIB.intent === 'hang' && LIB.target ? `on ${LIB.target.name}` : LIB.intent === 'row' ? 'a row on a truss' : '';
  }
  function renderFacts() {
    const html = factsHtml(picked());
    if (LIB.facts.dataset.html !== html) {
      const had = LIB.facts.contains(doc.activeElement) ? doc.activeElement.dataset.lib || doc.activeElement.dataset.libAct : '';
      LIB.facts.innerHTML = html; LIB.facts.dataset.html = html;
      if (had) { const again = LIB.facts.querySelector(`[data-lib="${had}"], [data-lib-act="${had}"]`); if (again) again.focus({ preventScroll: true }); }
    }
    paintLibStatus();
  }
  function pick(key, focusRow) {
    const item = catalog().find(i => i.key === key); if (!item) return;
    if (LIB.pick !== key) { LIB.pick = key; LIB.modeId = item.modes[0].id; }
    LIB.list.querySelectorAll('[data-lib-key]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.libKey === key)));
    renderFacts();
    if (focusRow) { const b = LIB.list.querySelector(`[data-lib-key="${CSS.escape(key)}"]`); if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); } }
  }
  function startPlacing(row) {
    const item = picked(), mode = modeOf(item), st = Stage();
    if (!item) { libSay('Choose a light first.', 'bad'); return false; }
    if (!st || typeof st.beginPlacing !== 'function') { libSay('This Stage cannot place lights.', 'bad'); return false; }
    if (LIB.tone === 'bad') libSay('');
    if (row && LIB.intent !== 'hang') LIB.intent = 'row';
    const ok = st.beginPlacing({ profileId: mode.id, name: item.name, mode: mode.label, footprint: mode.footprint, row: !!row, count: LIB.count, spacing: LIB.spacing });
    if (!ok) libSay(gslLive() ? 'The Stage did not start placing.' : 'Open GSL5 first: lights are added through it.', 'bad');
    renderFacts();
    return ok;
  }
  function hangChosen() {
    const item = picked(), mode = modeOf(item), st = Stage();
    if (!item || !LIB.target) { libSay('Choose a light first.', 'bad'); return; }
    if (!st || typeof st.hangOn !== 'function') { libSay('This Stage cannot hang lights.', 'bad'); return; }
    libSay(`Asking GSL5 to patch ${LIB.count} × ${item.name}…`);
    st.hangOn(LIB.target.id, mode.id, LIB.count);
  }
  function bindLibrary() {
    const el = LIB.el;
    LIB.search.addEventListener('input', () => { LIB.q = LIB.search.value; renderLibrary(); });
    LIB.search.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); const first = LIB.list.querySelector('[data-lib-key]'); if (first) { pick(first.dataset.libKey); const go = LIB.facts.querySelector('.stl-strong'); if (go) go.focus(); } }
      else if (e.key === 'ArrowDown') { e.preventDefault(); const first = LIB.list.querySelector('[data-lib-key]'); if (first) pick(first.dataset.libKey, true); }
      else if (e.key === 'Escape') { e.preventDefault(); if (LIB.search.value) { LIB.search.value = ''; LIB.q = ''; renderLibrary(); } else if (LIB.host === 'side') closeLibrary(); }
    });
    el.addEventListener('keydown', e => {
      if (e.target === LIB.search) return;
      const row = e.target.closest('[data-lib-key]');
      if (row && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); e.stopPropagation();
        const rows = [...LIB.list.querySelectorAll('[data-lib-key]')], at = rows.indexOf(row), next = rows[at + (e.key === 'ArrowDown' ? 1 : -1)];
        if (next) pick(next.dataset.libKey, true); else if (e.key === 'ArrowUp') LIB.search.focus();
        return;
      }
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) e.stopPropagation();
      if (e.key === 'Escape' && LIB.host === 'side') { e.preventDefault(); closeLibrary(); }
    });
    el.addEventListener('click', e => {
      const kind = e.target.closest('[data-lib-kind]');
      if (kind) { LIB.kind = kind.dataset.libKind; S.ui.libKind = LIB.kind; saveUi(); renderLibrary(); return; }
      const row = e.target.closest('[data-lib-key]');
      if (row) { pick(row.dataset.libKey); return; }
      const act = e.target.closest('[data-lib-act]');
      if (!act) return;
      const a = act.dataset.libAct, st = Stage();
      if (a === 'place') startPlacing(false);
      else if (a === 'row') startPlacing(true);
      else if (a === 'hang') hangChosen();
      else if (a === 'stop' && st && st.stopPlacing) st.stopPlacing();
    });
    el.addEventListener('dblclick', e => { const row = e.target.closest('[data-lib-key]'); if (row) { pick(row.dataset.libKey); startPlacing(LIB.intent === 'row'); } });
    el.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.lib === 'mode') { LIB.modeId = t.value; renderFacts(); if (LIB.placing) startPlacing(LIB.placing.row); }
      else if (t.dataset.lib === 'count' || t.dataset.lib === 'spacing') {
        const v = Number(t.value);
        if (t.dataset.lib === 'count') LIB.count = Math.round(clamp(Number.isFinite(v) ? v : 6, 1, 48)); else LIB.spacing = +clamp(Number.isFinite(v) ? v : 1.5, 0.1, 20).toFixed(2);
        S.ui.libCount = LIB.count; S.ui.libSpacing = LIB.spacing; saveUi(); renderFacts();
        if (LIB.placing) startPlacing(LIB.placing.row);
      }
    });
    LIB.dock.querySelector('[data-lib-act="close"]').addEventListener('click', closeLibrary);
    /* The + on the Sources' Lights group (showave-stage.js draws it). */
    doc.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-light-add]')) { e.preventDefault(); openLibrary({ intent: 'place', from: 'plus' }); } });
    /* The Stage's pointing, and what GSL5 answered. */
    global.addEventListener('showave-stage:placing', e => { const d = e.detail || {}; LIB.placing = d.active ? d : null; paintLibStatus(); paintGhosts(); syncHint(); });
    global.addEventListener('showave-stage:placed', e => {
      const d = e.detail || {};
      libSay(d.ok ? `GSL5 patched ${d.count} light${d.count === 1 ? '' : 's'} on ${d.where}. Ctrl+Z takes ${d.count === 1 ? 'it' : 'them'} out again.` : d.message || 'GSL5 did not patch the lights.', d.ok ? 'good' : 'bad');
    });
    const fm = global.ShowaveFixtureModels; if (fm && typeof fm.onChange === 'function') fm.onChange(() => { if (LIB.host) { LIB.list.dataset.html = ''; renderLibrary(); } });
  }
  /* Lights about to be added show in the strip as dashed tiles with their number and address. */
  function paintGhosts() {
    const strip = S.el.strip; if (!strip) return;
    const ghosts = LIB.placing && Array.isArray(LIB.placing.ghosts) ? LIB.placing.ghosts : [];
    let box = strip.querySelector('.stl-ghosts');
    strip.classList.toggle('stl-has-ghosts', ghosts.length > 0);
    if (!ghosts.length) { if (box) box.remove(); return; }
    if (!box) { box = doc.createElement('div'); box.className = 'stl-group stl-ghosts'; (strip.querySelector('.stl-groups') || strip).appendChild(box); }
    const addr = g => `${g.universe}.${String(g.address).padStart(3, '0')}`;
    const html = `<span>Placing · ${ghosts.length}</span><div>${ghosts.slice(0, 48).map(g => `<i class="stl-ghost" title="${esc(LIB.placing.name)}: number ${g.number}, ${addr(g)}"><b>${g.number}</b><em>${addr(g)}</em></i>`).join('')}</div>`;
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  /* The empty stage's note: a small chip in the 3D view's lower left corner while no light is patched, out of the way
     of the start page, the Clean view, the library and placing; its × hides it until the window closes. */
  const lightCount = () => { let n = S.rig.fixtures.length; try { const st = Stage(); if (st && st.rig) n = Math.max(n, Number(st.rig.fixtures) || 0); } catch (_) { /* Stage not ready */ } return n; };
  function syncHint() {
    const hint = S.el.hint; if (!hint) return;
    const clean = !!doc.querySelector('.stage-root.is-clean');
    hint.hidden = !!S.ui.hintClosed || lightCount() > 0 || viewport.classList.contains('stl-welcome') || clean || !!LIB.placing || !!LIB.host;
  }

  /* ------------------------------------------------------------------ scenes (GSL5 cues) */
  const MARKS = { S: 'Strobe', M: 'Movement', C: 'Colour cycle', G: 'Gobo' };
  /* Every light of the strip, in strip order, as a bar in the scene's colour and level (empty when the scene does
     not hold that light). */
  function sceneBars(cue) {
    return S.groups.flatMap(g => g.ids).map(fid => {
      const v = cue.values && cue.values[fid], p = fixtureProfile(fid);
      if (!v || !p || !Preview || !Preview.evaluateLook) return '<i class="off"></i>';
      let look = null; try { look = Preview.evaluateLook(p, { values: v }); } catch (_) { look = null; }
      let r = 0, g = 0, b = 0, w = 0, level = 0;
      const slot = slotOf(fid, v);
      (look && look.emitters || []).forEach(e => { const l = clamp01(e.level), c = throughSlot(slot, e); r += c[0] * l; g += c[1] * l; b += c[2] * l; w += l; level = Math.max(level, l); });
      return `<i style="--c:${lookColour(r, g, b, w)};--h:${Math.max(6, Math.round(level * 100))}%"${level > 0.004 ? '' : ' class="dark"'}></i>`;
    }).join('');
  }
  /* What a scene does beyond still light: a strobing shutter band (S), a gobo in (G), a rotating colour wheel or a
     colour effect (C), a pan / tilt effect (M). Read from each light's own chart. */
  function sceneMarks(cue) {
    const marks = new Set();
    Object.entries(cue.values || {}).forEach(([fid, v]) => {
      const map = channelMap(fixtureProfile(fid)), name = (ch, value) => { const band = bandAt(ch, value); return band ? String(band.name || band.id || '') : ''; };
      const sh = map.get('shutter');
      if (sh && v[sh.attribute] != null && /strob|puls|random|ramp|fast open|slow open/i.test(name(sh, v[sh.attribute]))) marks.add('S');
      ['gobo', 'gobo-2'].forEach(k => {
        const ch = map.get(k); if (!ch || v[ch.attribute] == null) return;
        const band = bandAt(ch, v[ch.attribute]), label = band ? String(band.name || band.id || '') : '';
        if (band ? !/^(open|white|no gobo|clear|off|empty|gobo 0|no function)$/i.test(label.trim()) : v[ch.attribute] > 0.02) marks.add('G');
      });
      ['color-wheel', 'color-wheel-2'].forEach(k => { const ch = map.get(k); if (ch && v[ch.attribute] != null && /rotat|scroll|rainbow|spin/i.test(name(ch, v[ch.attribute]))) marks.add('C'); });
    });
    (cue.effects || []).forEach(e => { const a = String(e.attribute || '').toLowerCase(); if (/^(pan|tilt|position)/.test(a)) marks.add('M'); else if (/red|green|blue|white|amber|lime|uv|cyan|magenta|yellow|colou?r|cct|hue/.test(a)) marks.add('C'); });
    return ['S', 'M', 'C', 'G'].filter(m => marks.has(m));
  }
  function renderScenes() {
    const el = S.el, sc = S.scenes, live = gslLive();
    el.store.disabled = !live; el.release.disabled = !live || !sc.active;
    const held = sc.programmer.length;
    el.progchip.hidden = !(live && held);
    if (held) el.progchip.firstElementChild.innerHTML = `Programmer holds <b>${held}</b> light${held === 1 ? '' : 's'}`;
    if (!live) { el.tiles.innerHTML = '<p class="stl-empty">Open GSL5 to keep scenes: each scene is a GSL5 cue.</p>'; return; }
    const tiles = sc.cues.map(cue => {
      const on = cue.id === sc.active, marks = sceneMarks(cue), fade = `${((cue.fadeMs || 0) / 1000).toFixed(1)} s`;
      return `<div class="stl-tile${on ? ' on' : ''}" data-cue="${esc(cue.id)}" role="presentation">
        <button type="button" class="stl-tile-go" data-scene-go="${esc(cue.id)}" aria-pressed="${on}" title="Go to ${esc(cue.name)}">
          <span class="stl-bars" aria-hidden="true">${sceneBars(cue)}</span>
          <span class="stl-tname">${esc(cue.name)}</span>
          <span class="stl-tmeta">${marks.map(m => `<b title="${MARKS[m]}">${m}</b>`).join('')}<em title="Its fade">${fade}</em></span>
        </button>
        <button type="button" class="stl-tile-more" data-scene-menu="${esc(cue.id)}" aria-haspopup="menu" aria-label="More for ${esc(cue.name)}" title="Rename, update or delete"><svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="2.5" cy="6" r="1.1"/><circle cx="6" cy="6" r="1.1"/><circle cx="9.5" cy="6" r="1.1"/></svg></button>
      </div>`;
    }).join('');
    el.tiles.innerHTML = tiles + `<button type="button" class="stl-tile stl-tile-new" data-scene-act="store" title="Keep what every light is doing now as a new scene">+ Store what is on stage</button>`;
    if (!sc.cues.length) el.tiles.insertAdjacentHTML('afterbegin', '<p class="stl-note stl-first">No scenes yet. Set a look on stage, then store it here. Going to a scene fades to it.</p>');
  }
  /* A request to GSL5's link that reports back: done(result) runs when GSL5 answers (or says nothing in 4 s). */
  function sceneAsk(kind, payload, done) {
    if (!ensureLive()) return;
    const requestId = `stage-scenes-${++S.serial}`;
    S.sceneWaits.set(requestId, done || (() => {}));
    setTimeout(() => { const wait = S.sceneWaits.get(requestId); if (wait) { S.sceneWaits.delete(requestId); wait({ ok: false, message: 'GSL5 did not answer.' }); } }, 4000);
    post(Object.assign({ kind, requestId }, payload));
  }
  const fadeMs = () => Math.round(S.ui.fade * 1000);
  function sceneGo(cueId) {
    const cue = S.scenes.cues.find(c => c.id === cueId); if (!cue) return;
    sceneAsk('scene-go', { cueId, fadeMs: fadeMs() }, result => {
      if (!result.ok) return say(result.message || 'GSL5 did not play the scene.', 'bad');
      const held = S.scenes.programmer.filter(fid => cue.values && cue.values[fid]).length;
      say(held ? `${cue.name} · fade ${S.ui.fade.toFixed(1)} s. ${held} light${held === 1 ? '' : 's'} stay as the Programmer holds them: Clear to let the scene show on them.` : `${cue.name} · fade ${S.ui.fade.toFixed(1)} s`);
    });
  }
  function sceneStore(cueId) {
    const name = cueId ? '' : `Scene ${S.scenes.cues.length + 1}`;
    sceneAsk(cueId ? 'scene-update' : 'scene-store', { cueId: cueId || undefined, name, fadeMs: fadeMs() }, result => {
      if (!result.ok) return say(result.message || 'GSL5 did not store the scene.', 'bad');
      say(cueId ? 'Scene updated with what is on stage.' : `Stored ${result.name}. It is playing now, and the Programmer is clear.`);
    });
  }
  function openSceneMenu(cueId, anchor) {
    const menu = S.el.menu, box = S.el.scenes.getBoundingClientRect(), r = anchor.getBoundingClientRect();
    S.menuFor = cueId; S.deleteArmed = '';
    menu.querySelector('[data-scene-menu-act="delete"]').textContent = 'Delete';
    menu.hidden = false;
    menu.style.left = Math.round(Math.min(r.left - box.left, box.width - menu.offsetWidth - 6)) + 'px';
    menu.style.top = Math.round(r.bottom - box.top + 4) + 'px';
    const first = menu.querySelector('[role="menuitem"]'); if (first) first.focus();
  }
  function closeSceneMenu() { S.el.menu.hidden = true; S.menuFor = ''; S.deleteArmed = ''; }
  function renameScene(cueId) {
    const tile = S.el.tiles.querySelector(`.stl-tile[data-cue="${CSS.escape(cueId)}"]`), cue = S.scenes.cues.find(c => c.id === cueId);
    if (!tile || !cue) return;
    /* The field sits over the tile's name, beside the tile's button (a field may not live inside a button). */
    const label = tile.querySelector('.stl-tname'), input = doc.createElement('input');
    input.type = 'text'; input.maxLength = 64; input.value = cue.name; input.className = 'stl-rename'; input.setAttribute('aria-label', 'Scene name');
    if (label) label.style.visibility = 'hidden';
    tile.appendChild(input); input.focus(); input.select();
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      const name = input.value.trim();
      if (save && name && name !== cue.name) sceneAsk('scene-rename', { cueId, name }, result => { if (!result.ok) say(result.message || 'GSL5 did not rename the scene.', 'bad'); });
      else renderScenes();
    };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', e => e.stopPropagation());
  }
  function bindScenes() {
    const el = S.el;
    el.scenes.addEventListener('click', e => {
      const go = e.target.closest('[data-scene-go]');
      if (go) { closeSceneMenu(); sceneGo(go.dataset.sceneGo); return; }
      const more = e.target.closest('[data-scene-menu]');
      if (more) { e.stopPropagation(); if (S.menuFor === more.dataset.sceneMenu && !el.menu.hidden) closeSceneMenu(); else openSceneMenu(more.dataset.sceneMenu, more); return; }
      const item = e.target.closest('[data-scene-menu-act]');
      if (item) {
        const act = item.dataset.sceneMenuAct, cueId = S.menuFor;
        if (act === 'rename') { closeSceneMenu(); renameScene(cueId); }
        else if (act === 'update') { closeSceneMenu(); sceneStore(cueId); }
        else if (act === 'delete') {
          if (S.deleteArmed !== cueId) { S.deleteArmed = cueId; item.textContent = 'Click again to delete'; return; }
          closeSceneMenu();
          const cue = S.scenes.cues.find(c => c.id === cueId);
          sceneAsk('scene-delete', { cueId }, result => say(result.ok ? `Deleted ${cue ? cue.name : 'the scene'}.` : result.message || 'GSL5 did not delete the scene.', result.ok ? '' : 'bad'));
        }
        return;
      }
      const act = e.target.closest('[data-scene-act]');
      if (!act) return;
      closeSceneMenu();
      if (act.dataset.sceneAct === 'store') sceneStore('');
      else if (act.dataset.sceneAct === 'release') sceneAsk('scene-release', {}, result => say(result.ok ? 'Scenes released.' : result.message || 'GSL5 did not release the scenes.', result.ok ? '' : 'bad'));
      else if (act.dataset.sceneAct === 'clear-programmer' && S.scenes.programmer.length) {
        if (!ensureLive()) return;
        post({ kind: 'program-clear', requestId: `stage-lights-${++S.serial}`, fixtureIds: S.scenes.programmer.slice(), select: false });
        say('The Programmer let go of every light: the scene shows on all of them.');
      }
    });
    el.fade.addEventListener('input', () => { S.ui.fade = Number(el.fade.value) / 10; el.fadeOut.textContent = `${S.ui.fade.toFixed(1)} s`; saveUi(); });
    el.menu.addEventListener('keydown', e => {
      const items = [...el.menu.querySelectorAll('[role="menuitem"]')], at = items.indexOf(doc.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); const back = el.tiles.querySelector(`[data-scene-menu="${CSS.escape(S.menuFor)}"]`); closeSceneMenu(); if (back) back.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    });
    doc.addEventListener('click', e => { if (!el.menu.hidden && !el.menu.contains(e.target)) closeSceneMenu(); });
  }

  /* ------------------------------------------------------------------ events */
  function bind() {
    const el = S.el;
    el.caret.addEventListener('click', () => setState(S.ui.state === 'open' ? 'strip' : 'open'));
    el.tab.addEventListener('click', () => setState('open'));
    el.hint.addEventListener('click', e => {
      const b = e.target.closest('[data-hint]'); if (!b) return;
      if (b.dataset.hint === 'add') openLibrary({ intent: 'place', from: 'hint' });
      else if (b.dataset.hint === 'close') { S.ui.hintClosed = true; saveUi(); syncHint(); }
      else { S.ui.tab = 'add'; saveUi(); setState('open'); }
    });
    el.region.querySelectorAll('[data-stl-tab]').forEach(b => b.addEventListener('click', () => { S.ui.tab = b.dataset.stlTab; saveUi(); if (S.ui.state !== 'open') setState('open', true); applyState(); }));
    el.region.querySelector('.stl-tabs').addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const tabs = ['add', 'programmer', 'scenes', 'looks'], at = tabs.indexOf(S.ui.tab);
      e.preventDefault(); S.ui.tab = tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; saveUi(); applyState();
      const on = el.region.querySelector(`[data-stl-tab="${S.ui.tab}"]`); if (on) on.focus();
    });
    el.region.querySelectorAll('[data-stl-mode]').forEach(b => b.addEventListener('click', () => { const st = Stage(); if (st && st.setMode) st.setMode(b.dataset.stlMode); paintHeader(); paintTiles(); }));
    el.clear.addEventListener('click', () => {
      if (!S.sel.length || !gslLive()) return;
      post({ kind: 'program-clear', requestId: `stage-lights-${++S.serial}`, fixtureIds: S.sel.slice(), select: true });
      say(`Took ${S.sel.length} light${S.sel.length === 1 ? '' : 's'} out of GSL5's programmer.`);
    });

    /* The top edge sizes the region; the arrow keys do the same from the keyboard. */
    el.edge.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (S.ui.state !== 'open') setState('open', true);
      const startY = e.clientY, startH = S.ui.height;
      el.edge.setPointerCapture(e.pointerId); viewport.classList.add('stl-sizing');
      const move = ev => { S.ui.height = startH + (startY - ev.clientY); applyState(); };
      const up = () => { el.edge.removeEventListener('pointermove', move); el.edge.removeEventListener('pointerup', up); el.edge.removeEventListener('pointercancel', up); viewport.classList.remove('stl-sizing'); saveUi(); };
      el.edge.addEventListener('pointermove', move); el.edge.addEventListener('pointerup', up); el.edge.addEventListener('pointercancel', up);
    });
    el.edge.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault(); if (S.ui.state !== 'open') setState('open', true);
      S.ui.height += e.key === 'ArrowUp' ? 16 : -16; applyState(); saveUi();
    });

    /* The strip: click, Shift or Ctrl+click, drag across tiles; quick picks. */
    el.strip.addEventListener('pointerdown', e => {
      const tile = e.target.closest('.stl-light'); if (!tile || e.button !== 0) return;
      e.preventDefault();
      const id = tile.dataset.id, additive = e.shiftKey || e.ctrlKey || e.metaKey, off = additive && S.sel.includes(id);
      S.drag = { base: additive ? S.sel.filter(x => x !== id || !off) : [], add: new Set(off ? [] : [id]) };
      paintSelection(S.drag.base.concat([...S.drag.add]));
      const move = ev => { const t = doc.elementFromPoint(ev.clientX, ev.clientY); const over = t && t.closest && t.closest('.stl-light'); if (over && S.drag && !S.drag.add.has(over.dataset.id)) { S.drag.add.add(over.dataset.id); paintSelection(S.drag.base.concat([...S.drag.add])); } };
      const up = () => { global.removeEventListener('pointermove', move); global.removeEventListener('pointerup', up); const d = S.drag; S.drag = null; if (d) selectIds([...new Set(d.base.concat([...d.add]))]); };
      global.addEventListener('pointermove', move); global.addEventListener('pointerup', up);
    });
    el.strip.addEventListener('keydown', e => {
      const tile = e.target.closest('.stl-light'); if (!tile) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const id = tile.dataset.id; selectIds(e.shiftKey || e.ctrlKey ? (S.sel.includes(id) ? S.sel.filter(x => x !== id) : S.sel.concat([id])) : [id]); }
    });
    el.strip.addEventListener('click', e => {
      const pick = e.target.closest('[data-stl-pick]'); if (!pick) return;
      const v = pick.dataset.stlPick;
      selectIds(v === 'all' ? S.rig.fixtures.map(f => f.id) : v === 'none' ? [] : (S.kinds.get(v.slice(5)) || []));
    });
    el.strip.addEventListener('pointerover', e => {
      const t = e.target.closest('.stl-light'); if (!t) return;
      const f = S.rig.byId.get(t.dataset.id), p = fixtureProfile(t.dataset.id); if (!f) return;
      el.tip.innerHTML = `<b>${esc(f.name)}</b><small>${esc(p ? p.name : f.profileId)} · ${esc(p && p.mode || '')} · ${f.universe}.${String(f.address).padStart(3, '0')}</small>`;
      const r = t.getBoundingClientRect(), box = el.region.getBoundingClientRect();
      el.tip.hidden = false; el.tip.style.left = Math.round(r.left - box.left + r.width / 2) + 'px'; el.tip.style.top = Math.round(r.bottom - box.top + 6) + 'px';
    });
    el.strip.addEventListener('pointerout', e => { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest('.stl-light')) el.tip.hidden = true; });

    /* Panels: fold, drag to reorder, controls. */
    const box = el.panels;
    box.addEventListener('click', e => {
      const fold = e.target.closest('[data-fold]');
      if (fold) { const key = fold.dataset.fold; S.ui.folded[key] = !S.ui.folded[key]; if (!S.ui.folded[key]) delete S.ui.folded[key]; saveUi(); const sec = fold.closest('.stl-panel'); sec.classList.toggle('folded', !!S.ui.folded[key]); fold.setAttribute('aria-expanded', String(!S.ui.folded[key])); return; }
      if (e.target.closest('.stl-panel.folded > header')) { const sec = e.target.closest('.stl-panel'); const key = sec.dataset.panel; delete S.ui.folded[key]; saveUi(); sec.classList.remove('folded'); const b = sec.querySelector('[data-fold]'); if (b) b.setAttribute('aria-expanded', 'true'); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        const a = act.dataset.act;
        if (a === 'full' || a === 'off') program(merge(forSelected('dimmer', () => (a === 'full' ? 1 : 0)), forSelected('intensity', () => (a === 'full' ? 1 : 0))), 'a dimmer');
        else if (a === 'centre') program(merge(forSelected('pan', () => 0.5), forSelected('tilt', () => 0.5)), 'pan or tilt');
        else if (a === 'open') program(forSelected('shutter', ch => restFraction(ch)), 'a shutter');
        return;
      }
      const band = e.target.closest('[data-ctl="band"]');
      if (band) { program(bandFor(band.dataset.key, band.dataset.band, 0.5), NAMES[band.dataset.key] || band.dataset.key); return; }
      const sw = e.target.closest('[data-ctl="swatch"]');
      if (sw) { const rgb = hexToRgb(sw.dataset.hex); if (rgb) { S.hsv = rgbToHsv(...rgb); paintPicker(rgb); setColour(rgb, sw.dataset.hex.toLowerCase() === '#ffffff'); } }
    });
    box.addEventListener('pointerdown', e => {
      const input = e.target.closest('input[type="range"]'); if (input) S.active = input;
      const header = e.target.closest('.stl-panel:not(.folded) > header');
      if (header && !e.target.closest('button') && e.button === 0) startReorder(e, header.parentElement);
    });
    global.addEventListener('pointerup', () => { S.active = null; });
    box.addEventListener('input', e => {
      const t = e.target, key = t.dataset.key, ctl = t.dataset.ctl;
      if (ctl === 'slider') { const f = Number(t.value) / 1000; program(forSelected(key, () => f), NAMES[key] || key); }
      else if (ctl === 'steps') { const fid = S.sel[0], ch = channelMap(fixtureProfile(fid)).get(key), b = bandsOf(ch)[Number(t.value)]; if (b) program(bandFor(key, b.name || b.id, 0.5), NAMES[key] || key); }
      else if (ctl === 'within') {
        const fid = S.sel[0], ch = channelMap(fixtureProfile(fid)).get(key), cur = ch && bandAt(ch, valueOf((S.values[fid] || {})[ch.attribute]));
        if (cur && sloped(cur)) program(bandFor(key, cur.name || cur.id, Number(t.value) / 1000), NAMES[key] || key);
      } else if (ctl === 'fan') {
        const spread = Number(t.value) / 1000, order = S.sel.slice().sort((a, b) => ((S.rig.byId.get(a).position || {}).x || 0) - ((S.rig.byId.get(b).position || {}).x || 0));
        const firstPan = (() => { const ch = channelMap(fixtureProfile(S.sel[0])).get('pan'); return ch ? valueOf((S.values[S.sel[0]] || {})[ch.attribute]) || 0.5 : 0.5; })();
        const base = S.fanBase == null ? (S.fanBase = firstPan) : S.fanBase;
        program(forSelected('pan', (ch, fid) => { const i = order.indexOf(fid), n = order.length; return base + (n > 1 ? i / (n - 1) - 0.5 : 0) * spread * 0.5; }), 'pan');
        const phys = (fixtureProfile(S.sel[0]) || {}).source || {}, deg = phys.physical && phys.physical.panDegrees;
        const out = box.querySelector('output[data-out="fan"]'); if (out) out.textContent = deg ? `${Math.round(spread * 0.5 * deg)}°` : `${Math.round(spread * 50)}%`;
      }
    });
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.ctl === 'choose') program(bandFor(t.dataset.key, t.value, 0.5), NAMES[t.dataset.key] || t.dataset.key);
      if (t.dataset.ctl === 'lens') setLens(t.value);
      if (t.dataset.ctl === 'fan') S.fanBase = null;
      S.active = null;
    });
    /* Colour field, hue strip and pan / tilt pad: drag, or arrow keys. */
    const drag2d = (e, target) => {
      const kind = target.dataset.ctl, r = target.getBoundingClientRect();
      const apply = ev => {
        const x = clamp01((ev.clientX - r.left) / r.width), y = clamp01((ev.clientY - r.top) / r.height);
        if (kind === 'sv') { S.hsv = [S.hsv[0], x, 1 - y]; const rgb = hsvToRgb(...S.hsv); paintPicker(rgb); setColour(rgb); }
        else if (kind === 'hue') { S.hsv = [x, S.hsv[1] || 1, S.hsv[2] || 1]; const rgb = hsvToRgb(...S.hsv); paintPicker(rgb); setColour(rgb); }
        else if (kind === 'pad') { const i = target.querySelector('i'); i.style.left = (x * 100) + '%'; i.style.top = (y * 100) + '%'; program(merge(forSelected('pan', () => x), forSelected('tilt', () => 1 - y)), 'pan or tilt'); }
      };
      S.colourDrag = kind !== 'pad'; S.active = kind === 'pad' ? 'pad' : S.active;
      target.setPointerCapture(e.pointerId); apply(e);
      const move = ev => apply(ev);
      const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); S.colourDrag = false; S.active = null; };
      target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
    };
    box.addEventListener('pointerdown', e => { const t = e.target.closest('[data-ctl="sv"], [data-ctl="hue"], [data-ctl="pad"]'); if (t && e.button === 0) { e.preventDefault(); drag2d(e, t); } });
    box.addEventListener('keydown', e => {
      const t = e.target.closest('[data-ctl="sv"], [data-ctl="hue"], [data-ctl="pad"]'); if (!t) return;
      const step = e.shiftKey ? 0.1 : 0.02, dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0, dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
      if (!dx && !dy) return;
      e.preventDefault();
      if (t.dataset.ctl === 'hue') { S.hsv = [((S.hsv[0] + dx + dy) % 1 + 1) % 1, S.hsv[1] || 1, S.hsv[2] || 1]; const rgb = hsvToRgb(...S.hsv); paintPicker(rgb); setColour(rgb); }
      else if (t.dataset.ctl === 'sv') { S.hsv = [S.hsv[0], clamp01(S.hsv[1] + dx), clamp01(S.hsv[2] + dy)]; const rgb = hsvToRgb(...S.hsv); paintPicker(rgb); setColour(rgb); }
      else { const map = channelMap(fixtureProfile(S.sel[0])), v = S.values[S.sel[0]] || {}, pan = map.get('pan'), tilt = map.get('tilt'); const x = clamp01((pan ? valueOf(v[pan.attribute]) || 0.5 : 0.5) + dx), y = clamp01((tilt ? valueOf(v[tilt.attribute]) || 0.5 : 0.5) + dy); program(merge(forSelected('pan', () => x), forSelected('tilt', () => y)), 'pan or tilt'); }
    });

    /* Shift+L, caught before the Stage's own keys (plain L stays Symmetry). Typing in a field is left alone. */
    global.addEventListener('keydown', e => {
      if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || String(e.key).toLowerCase() !== 'l') return;
      const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault(); e.stopImmediatePropagation(); cycle();
    }, true);
    /* Selection made in the 3D view or the Sources list. */
    ['pointerup', 'keyup'].forEach(type => doc.addEventListener(type, () => setTimeout(() => readSelection(false), 0)));
    /* A smaller window keeps the region within 72% of the view; it never re-sends the resize it answers. */
    global.addEventListener('resize', () => {
      if (S.dispatching || S.resizing) return;
      S.resizing = true;
      requestAnimationFrame(() => { S.resizing = false; const before = S.ui.height; applyState(true); if (before !== S.ui.height) saveUi(); });
    });
  }
  function startReorder(e, section) {
    const box = S.el.panels, startX = e.clientX; let moving = false;
    const move = ev => {
      if (!moving && Math.abs(ev.clientX - startX) < 6) return;
      if (!moving) { moving = true; section.classList.add('moving'); }
      const others = [...box.querySelectorAll('.stl-panel')].filter(s => s !== section);
      const after = others.find(s => { const r = s.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
      if (after) { if (section.nextElementSibling !== after) box.insertBefore(section, after); } else if (box.lastElementChild !== section) box.appendChild(section);
    };
    const up = () => {
      global.removeEventListener('pointermove', move); global.removeEventListener('pointerup', up);
      if (!moving) return;
      section.classList.remove('moving');
      const shown = [...box.querySelectorAll('.stl-panel')].map(s => s.dataset.panel);
      S.ui.order = shown.concat(S.ui.order.filter(k => !shown.includes(k))); S.built = ''; saveUi();
    };
    global.addEventListener('pointermove', move); global.addEventListener('pointerup', up);
  }

  /* ------------------------------------------------------------------ the link */
  function adoptRig(m) {
    const fixtures = Array.isArray(m.fixtures) ? m.fixtures : [], profiles = new Map();
    (m.profiles || []).forEach(raw => {
      if (!raw || !raw.id) return;
      let p = raw;
      try { if (Engine && Engine.normaliseProfile) p = Engine.normaliseProfile(JSON.parse(JSON.stringify(raw)), raw.id); } catch (_) { p = raw; }
      profiles.set(raw.id, p);
    });
    S.rig = { showId: m.showId || '', rev: m.rev || '', fixtures, byId: new Map(fixtures.map(f => [f.id, f])), profiles };
    S.built = ''; buildStrip(); readSelection(true); paintHeader(); renderScenes();
    if (LIB.host) renderLibrary();
    syncHint();
  }
  function schedulePaint() {
    if (S.paintTimer) return;
    S.paintTimer = setTimeout(() => {
      S.paintTimer = 0; S.lastPaint = performance.now();
      readSelection(false); paintTiles(); paintHeader();
      if (S.ui.state === 'open' && S.ui.tab === 'programmer') paintControls();
    }, Math.max(0, PAINT_MS - (performance.now() - S.lastPaint)));
  }
  channel.onmessage = event => {
    const m = event.data || {};
    if (m.kind === 'frame') {
      const first = !gslLive();
      S.liveAt = Date.now(); S.armed = !!m.armed;
      const values = m.values || {};
      /* A value just sent keeps showing until GSL5 reports it back, or for 1.5 s at most (then GSL5's own value
         shows, as when a cue has taken the light over). */
      const now = Date.now();
      Object.keys(S.recent).forEach(fid => {
        const recent = S.recent[fid], keep = {}, got = values[fid] || {};
        Object.keys(recent).forEach(attr => {
          const back = valueOf(got[attr]);
          if (Number.isFinite(back) && Math.abs(back - recent[attr].v) < 0.003) delete recent[attr];
          else if (now - recent[attr].at < 1500) keep[attr] = recent[attr].v;
          else delete recent[attr];
        });
        if (Object.keys(keep).length) values[fid] = Object.assign({}, values[fid], keep);
        if (!Object.keys(recent).length) delete S.recent[fid];
      });
      S.values = values;
      if ((first || (m.rev && m.rev !== S.rig.rev)) && Date.now() - S.rigAsked > 800) { S.rigAsked = Date.now(); post({ kind: 'rig' }); }
      /* The scenes list is asked for again whenever GSL5's scenes signature changes (stored, renamed, played...). */
      if (m.scenes != null && m.scenes !== S.scenes.sig && Date.now() - S.scenesAsked > 300) { S.scenesAsked = Date.now(); post({ kind: 'scenes' }); }
      if (first) { buildStrip(); S.built = ''; buildPanels(); renderScenes(); }
      schedulePaint();
    } else if (m.kind === 'rig') adoptRig(m);
    else if (m.kind === 'scenes') {
      S.scenes = { cues: Array.isArray(m.cues) ? m.cues : [], active: m.active || '', programmer: Array.isArray(m.programmer) ? m.programmer : [], sig: m.sig || '', level: Number(m.level) || 0 };
      renderScenes();
    } else if (m.kind === 'scene-result') {
      const wait = S.sceneWaits.get(m.requestId);
      if (wait) { S.sceneWaits.delete(m.requestId); wait(m.result || { ok: false, message: 'GSL5 did not answer.' }); }
    } else if (m.kind === 'program-result' && m.result && m.result.ok === false) say(m.result.message || 'GSL5 did not take the values.', 'bad');
  };
  /* GSL5 closed or opened later: the strip and the panels say so within a second. */
  setInterval(() => {
    const live = gslLive();
    if (live !== S.wasLive) { S.wasLive = live; buildStrip(); S.built = ''; buildPanels(); paintHeader(); renderScenes(); }
    syncHint();
  }, 1000);

  build(); buildLibrary(); applyState(); bind(); bindScenes();
  post({ kind: 'rig' }); post({ kind: 'scenes' }); S.rigAsked = S.scenesAsked = Date.now();
  paintHeader(); buildStrip(); buildPanels(); renderScenes();
  global.ShowaveStageLights = Object.freeze({
    get state() { return { state: S.ui.state, height: S.ui.height, tab: S.ui.tab, folded: Object.assign({}, S.ui.folded), order: S.ui.order.slice(), selected: S.sel.slice(), lights: S.rig.fixtures.length, groups: S.groups.map(g => ({ name: g.name, count: g.ids.length })), live: gslLive(), armed: S.armed, fade: S.ui.fade,
      scenes: S.scenes.cues.map(c => ({ id: c.id, name: c.name, fadeMs: c.fadeMs, marks: sceneMarks(c) })), activeScene: S.scenes.active, programmerHeld: S.scenes.programmer.length }; },
    /* What the panel reads for one light (the first selected by default): for support and tests. */
    values(fid) { const id = fid || S.sel[0]; return id ? { id, values: Object.assign({}, S.values[id]), recent: Object.assign({}, S.recent[id]) } : null; },
    setState, cycle, select: selectIds,
    /* The light library (adding lights, 2026-11-28): openLibrary({ intent: 'place' | 'row' | 'hang', target }), and
       what it shows now, for support and tests. */
    openLibrary, closeLibrary,
    get library() {
      const item = picked(), mode = modeOf(item), all = catalog();
      return { open: LIB.open, host: LIB.host, intent: LIB.intent, target: LIB.target, q: LIB.q, kind: LIB.kind, count: LIB.count, spacing: LIB.spacing, status: LIB.status,
        shown: all.filter(libMatches).map(i => i.key), groups: { acme: all.filter(i => i.group === 'acme').length, generic: all.filter(i => i.group === 'generic').length, show: all.filter(i => i.group === 'show').length },
        picked: item ? { key: item.key, maker: item.maker, name: item.name, kinds: [...item.kinds], modes: item.modes.map(m => Object.assign({}, m)), mode: mode && mode.id } : null,
        placing: LIB.placing ? Object.assign({}, LIB.placing) : null };
    },
    pickLight(key, modeId) { pick(key); if (modeId) { LIB.modeId = String(modeId); renderFacts(); } return !!picked(); }
  });
})(window);
