/* SHOWAVE Stage · scene templates (kit stage-templates-20261130, 2026-11-30)
   ==========================================================================
   The Lights region's Scenes tab gets a switch, Templates | Your scenes. Templates are SHOWAVE's ready-made looks
   (showave-light-templates.js), drawn as tiles like your scenes: every light in the colour and level the template
   gives it, and S strobe, M movement, C colour cycle, G gobo where these lights really do that. A tile goes to its
   template with the Scenes tab's Fade time: the template is worked out for the lights GSL5 has patched and GSL5 plays
   it as its own cue (gsl5-stage-templates.js), so the Stage, the Show and, while output is armed, the real lights
   follow. Store what is on stage keeps a template's look as one of your scenes. Families filter the tiles; Release
   template lets go of it.
   Loaded on stage.html by the loader at the end of gsl5-preview.js; the region itself stays the Stage kits' own.
   Needs the Lights region (showave-stage-lights.js), GSL5's engine and the Stage link. */
(function installStageTemplates(global) {
  'use strict';
  const doc = global.document;
  if (!doc || global.ShowaveStageTemplates || typeof global.BroadcastChannel !== 'function') return;
  if (/[?&]view=monitor(&|$)/.test(global.location && global.location.search || '')) return;
  const LINK = 'showave-stage-link-v1', STORE = 'showave.stage.templates.v1';
  const MARKS = { S: 'Strobe', M: 'Movement', C: 'Colour cycle', G: 'Gobo' };
  const SHORT = { basics: 'Basics', conference: 'Conference', gala: 'Gala', concert: 'Concert', party: 'Party' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const Lib = () => global.ShowaveLightTemplates || null;

  function loadUi() {
    let saved = {};
    try { saved = JSON.parse(global.sessionStorage.getItem(STORE) || '{}') || {}; } catch (_) { saved = {}; }
    return { view: ['scenes', 'templates', 'positions'].includes(saved.view) ? saved.view : '', family: typeof saved.family === 'string' ? saved.family : 'all' };
  }
  const T = {
    ui: loadUi(), el: {}, channel: null, rig: { rev: '', fixtures: [], profiles: [] }, compiled: new Map(), active: null, armed: false,
    posCompiled: new Map(), posActive: null, liveAt: 0, programmer: [], scenes: 0, waits: new Map(), serial: 0, renderTimer: 0
  };
  const saveUi = () => { try { global.sessionStorage.setItem(STORE, JSON.stringify(T.ui)); } catch (_) { /* private mode */ } };
  const post = message => { try { T.channel.postMessage(message); } catch (_) { /* channel closed */ } };
  const live = () => Date.now() - T.liveAt < 6000;
  function say(text, tone) {
    const s = T.el.status; if (!s) return;
    s.textContent = text || ''; s.dataset.tone = tone || '';
    clearTimeout(say.timer); if (text) say.timer = setTimeout(() => { s.textContent = ''; s.dataset.tone = ''; }, 9000);
  }

  /* ------------------------------------------------------------------ the template for these lights */
  /* How the Stage hangs and turns each light (its light settings: hung or standing, turn), so aims are worked out
     the way the Stage draws the beams. Read at most once a second; a change works the templates out again. */
  function mounts() {
    const now = Date.now();
    if (T.mounts && now - T.mounts.at < 1000) return T.mounts;
    let layout = {};
    try { layout = (global.ShowaveStage && global.ShowaveStage.layout) || {}; } catch (_) { layout = {}; }
    const prefs = layout.lights || {}, pick = {};
    T.rig.fixtures.forEach(f => { const p = prefs[f.id]; if (p && (p.mount || Number(p.yawDeg))) pick[f.id] = { mount: p.mount || '', yawDeg: Number(p.yawDeg) || 0 }; });
    /* The Stage's deck, as the Stage builds it (showave-stage-venue.js centres it; 1.4 m high unless set): centre stage
       is its middle, on its top, and positions aim at its parts. */
    const lib = Lib(), stage = lib && lib.stageFromVenue ? lib.stageFromVenue(layout.venue) : null;
    const centre = stage ? { x: 0, y: 0, z: stage.z } : null;
    const key = JSON.stringify([pick, stage]);
    if (!T.mounts || T.mounts.key !== key) { T.compiled.clear(); T.posCompiled.clear(); }
    T.mounts = { at: now, key, pick, centre, stage };
    return T.mounts;
  }
  /* A position for these lights (pan and tilt on the moving heads, and its plan picture). */
  function compiledPosition(position) {
    const lib = Lib(), engine = global.ShowaveGSL5;
    if (!lib || !lib.compilePosition || !engine || !T.rig.fixtures.length) return null;
    const m = mounts(), key = position.id;
    if (T.posCompiled.has(key)) return T.posCompiled.get(key);
    let result = null;
    const fixtures = T.rig.fixtures.map(f => (m.pick[f.id] ? Object.assign({}, f, m.pick[f.id]) : f));
    try { result = lib.compilePosition(position, { fixtures, profiles: T.rig.profiles, centre: m.centre, stage: m.stage }, { engine, optics: global.ShowaveStageOptics || null }); }
    catch (error) { result = { error: error && error.message || 'This position could not be worked out for these lights.' }; }
    T.posCompiled.set(key, result);
    return result;
  }
  function compiled(template) {
    const lib = Lib(), engine = global.ShowaveGSL5;
    if (!lib || !engine || !T.rig.fixtures.length) return null;
    const m = mounts(), key = template.id;
    if (T.compiled.has(key)) return T.compiled.get(key);
    let result = null;
    const fixtures = T.rig.fixtures.map(f => (m.pick[f.id] ? Object.assign({}, f, m.pick[f.id]) : f));
    try { result = lib.compile(template, { fixtures, profiles: T.rig.profiles, centre: m.centre }, { engine, optics: global.ShowaveStageOptics || null }); }
    catch (error) { result = { error: error && error.message || 'This template could not be worked out for these lights.' }; }
    T.compiled.set(key, result);
    return result;
  }
  /* The strip's order (grouped by what the lights hang on), as your scenes' bars use it. */
  function stripOrder() {
    const ids = [...doc.querySelectorAll('#stageLights .stl-strip .stl-light[data-id]')].map(b => b.dataset.id);
    return ids.length ? ids : T.rig.fixtures.map(f => f.id);
  }
  function bars(result) {
    return stripOrder().map(fid => {
      const d = result && result.display && result.display[fid];
      if (!d) return '<i class="off"></i>';
      const level = Math.max(0, Math.min(1, Number(d.level) || 0));
      return level > 0.004 ? `<i style="--c:${esc(d.colour)};--h:${Math.max(6, Math.round(level * 100))}%"></i>` : '<i class="dark"></i>';
    }).join('');
  }

  /* ------------------------------------------------------------------ drawing */
  const viewNow = () => T.ui.view || (T.scenes > 0 ? 'scenes' : 'templates');
  function applyView() {
    const scenes = T.el.scenes; if (!scenes) return;
    const view = viewNow();
    /* Templates and positions both use the tiles below the head; stt-positions tells them apart. */
    scenes.classList.toggle('stt-templates', view === 'templates' || view === 'positions');
    scenes.classList.toggle('stt-positions', view === 'positions');
    T.el.grid.setAttribute('aria-label', view === 'positions' ? 'Positions' : 'Templates');
    T.el.head.querySelectorAll('[data-stt-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sttView === view)));
    T.el.fams.querySelectorAll('[data-stt-fam]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sttFam === T.ui.family)));
    T.el.release.disabled = !(live() && T.active);
    T.el.releasePos.disabled = !(live() && T.posActive);
  }
  function renderPositions(lib, grid) {
    if (!lib.positions) { grid.innerHTML = '<p class="stl-empty">The positions did not load in this Stage.</p>'; return; }
    const probe = compiledPosition(lib.positions[0]);
    if (probe && !probe.error && !probe.movers) { grid.innerHTML = '<p class="stl-empty">No moving heads in GSL5 yet. Positions point moving heads: add some, and every position aims them all.</p>'; return; }
    grid.innerHTML = lib.positions.map(p => {
      const r = compiledPosition(p), on = !!(T.posActive && T.posActive.id === p.id), marks = r && r.marks || [];
      return `<div class="stt-tile stt-pos${on ? ' on' : ''}" data-position="${esc(p.id)}" role="presentation">
        <button type="button" class="stl-tile-go" data-position-go="${esc(p.id)}" aria-pressed="${on}" title="${esc(p.name)}: ${esc(p.about)} Points the moving heads there with the Fade time and holds them over any look until you release it.">
          <span class="stt-plan" aria-hidden="true">${r && !r.error && lib.planSvg ? lib.planSvg(r.display, { w: 100, h: 34 }) : ''}</span>
          <span class="stl-tname">${esc(p.name)}</span>
          <span class="stl-tmeta">${marks.map(m => `<b title="${MARKS[m]}">${m}</b>`).join('')}<em>Position</em></span>
        </button>
      </div>`;
    }).join('');
  }
  function render() {
    T.renderTimer = 0;
    const lib = Lib(), grid = T.el.grid; if (!grid) return;
    applyView();
    const positions = viewNow() === 'positions';
    if (!lib) { grid.innerHTML = '<p class="stl-empty">The templates did not load in this Stage.</p>'; return; }
    if (!live()) { grid.innerHTML = `<p class="stl-empty">Open GSL5 to play ${positions ? 'positions' : 'templates'}: each one plays as a GSL5 cue.</p>`; return; }
    if (!T.rig.fixtures.length) { grid.innerHTML = `<p class="stl-empty">No lights in GSL5 yet. Add lights, and a ${positions ? 'position' : 'template'} uses them all.</p>`; return; }
    if (positions) { renderPositions(lib, grid); return; }
    const list = lib.list.filter(t => T.ui.family === 'all' || t.family === T.ui.family);
    grid.innerHTML = list.map(t => {
      const r = compiled(t), on = !!(T.active && T.active.id === t.id), marks = r && r.marks || [];
      return `<div class="stt-tile${on ? ' on' : ''}" data-template="${esc(t.id)}" role="presentation">
        <button type="button" class="stl-tile-go" data-template-go="${esc(t.id)}" aria-pressed="${on}" title="${esc(t.name)}: ${esc(t.about)} Goes to it with the Fade time.">
          <span class="stl-bars" aria-hidden="true">${r && !r.error ? bars(r) : ''}</span>
          <span class="stl-tname">${esc(t.name)}</span>
          <span class="stl-tmeta">${marks.map(m => `<b title="${MARKS[m]}">${m}</b>`).join('')}<em>${esc(SHORT[t.family] || '')}</em></span>
        </button>
      </div>`;
    }).join('');
  }
  const soon = () => { if (!T.renderTimer) T.renderTimer = setTimeout(render, 60); };

  /* ------------------------------------------------------------------ playing */
  function ask(kind, payload, done) {
    const requestId = `stage-templates-${++T.serial}`;
    T.waits.set(requestId, done || (() => {}));
    setTimeout(() => { const wait = T.waits.get(requestId); if (wait) { T.waits.delete(requestId); wait({ ok: false, message: 'GSL5 did not answer.' }); } }, 4000);
    post(Object.assign({ kind, requestId }, payload));
  }
  const fadeSeconds = () => { const f = doc.querySelector('#stageLights [data-scene-ctl="fade"]'); const v = f ? Number(f.value) / 10 : 1.5; return Number.isFinite(v) ? v : 1.5; };
  /* A preview look in the Stage is the Stage's own: templates and positions play in GSL5, so the Stage shows Live GSL5. */
  function toLive() {
    const preview = doc.querySelector('[data-mode="preview"]');
    if (preview && preview.getAttribute('aria-pressed') === 'true') { const liveBtn = doc.querySelector('#stageLights [data-stl-mode="live"]'); if (liveBtn) { liveBtn.click(); return true; } }
    return false;
  }
  function goPosition(id) {
    const lib = Lib(), position = lib && lib.getPosition && lib.getPosition(id);
    if (!position) return;
    if (!live()) return say('Open GSL5 to play positions.', 'bad');
    const r = compiledPosition(position);
    if (!r || r.error) return say(r && r.error || 'This position could not be worked out for these lights.', 'bad');
    if (!r.movers) return say('No moving heads in GSL5 yet.', 'bad');
    const switched = toLive(), fade = fadeSeconds();
    ask('position-go', { positionId: position.id, name: position.name, fadeMs: Math.round(fade * 1000), values: r.values, effects: r.effects }, result => {
      if (!result.ok) return say(result.message || 'GSL5 did not play the position.', 'bad');
      const held = T.programmer.filter(fid => r.values[fid]).length;
      say(`${position.name} · the moving heads hold there over any look until you release it${switched ? ' · the Stage now shows Live GSL5' : ''}${held ? `. ${held} light${held === 1 ? '' : 's'} stay as the Programmer holds them.` : ''}`);
    });
  }
  function go(id) {
    const lib = Lib(), template = lib && lib.get(id);
    if (!template) return;
    if (!live()) return say('Open GSL5 to play templates.', 'bad');
    if (!T.rig.fixtures.length) return say('No lights in GSL5 yet.', 'bad');
    const r = compiled(template);
    if (!r || r.error) return say(r && r.error || 'This template could not be worked out for these lights.', 'bad');
    const switched = toLive(), fade = fadeSeconds();
    ask('template-go', { templateId: template.id, name: template.name, fadeMs: Math.round(fade * 1000), values: r.values, effects: r.effects }, result => {
      if (!result.ok) return say(result.message || 'GSL5 did not play the template.', 'bad');
      const held = T.programmer.filter(fid => r.values[fid]).length;
      say(`${template.name} · fade ${fade.toFixed(1)} s${switched ? ' · the Stage now shows Live GSL5' : ''}${held ? `. ${held} light${held === 1 ? '' : 's'} stay as the Programmer holds them: Clear to let the template show on them.` : ''}`);
    });
  }

  /* ------------------------------------------------------------------ messages from GSL5 */
  function listen() {
    T.channel = new BroadcastChannel(LINK);
    T.channel.onmessage = event => {
      const m = event.data || {};
      if (m.source === 'gsl5') T.liveAt = Date.now();
      if (m.kind === 'rig' && m.source === 'gsl5') {
        const rev = String(m.rev || '');
        if (rev !== T.rig.rev || !T.rig.fixtures.length) { T.rig = { rev, fixtures: Array.isArray(m.fixtures) ? m.fixtures : [], profiles: Array.isArray(m.profiles) ? m.profiles : [] }; T.compiled.clear(); T.posCompiled.clear(); }
        T.rig.received = true;
        soon();
      } else if (m.kind === 'templates' && m.source === 'gsl5') {
        const before = JSON.stringify(T.active);
        T.active = m.active || null; T.armed = !!m.armed;
        if (JSON.stringify(T.active) !== before || !T.el.grid.firstElementChild || T.el.grid.querySelector('.stl-empty')) soon(); else applyView();
      } else if (m.kind === 'positions' && m.source === 'gsl5') {
        const before = JSON.stringify(T.posActive);
        T.posActive = m.active || null;
        if (JSON.stringify(T.posActive) !== before && viewNow() === 'positions') soon(); else applyView();
      } else if (m.kind === 'scenes' && m.source === 'gsl5') {
        T.programmer = Array.isArray(m.programmer) ? m.programmer : [];
        const count = Array.isArray(m.cues) ? m.cues.length : 0;
        if (count !== T.scenes) { T.scenes = count; applyView(); }
      } else if (m.kind === 'frame' && m.source === 'gsl5') {
        /* The Stage's own link asks GSL5 for the rig when it changes, and the answer reaches here too. Each answer makes
           the Stage rebuild its lights, so this asks only when nobody has for five seconds. */
        if (m.rev && m.rev !== T.rig.rev) {
          const now = Date.now();
          if (!T.revSeen || T.revSeen.rev !== m.rev) T.revSeen = { rev: m.rev, at: now };
          else if (now - T.revSeen.at > 5000 && now - (T.rigAsked || 0) > 5000) { T.rigAsked = now; post({ kind: 'rig' }); }
        }
      } else if (m.kind === 'template-result' || m.kind === 'position-result') {
        const wait = T.waits.get(m.requestId);
        if (wait) { T.waits.delete(m.requestId); wait(m.result || { ok: false }); }
      }
    };
  }
  /* Ask GSL5 now and then while the Scenes tab is in view: which template plays, and the rig when it changes. */
  function heartbeat() {
    const scenes = T.el.scenes;
    const shown = scenes && !scenes.hidden && scenes.offsetParent !== null;
    /* The rig only until GSL5 has answered once (an empty rig is an answer too). */
    if (shown) { post({ kind: 'templates' }); post({ kind: 'positions' }); if (!T.rig.received) post({ kind: 'rig' }); }
    if (shown && !live() && T.el.grid && !T.el.grid.querySelector('.stl-empty')) soon();
  }

  /* ------------------------------------------------------------------ into the Scenes tab */
  function build(scenes) {
    const bar = scenes.querySelector('.stl-scenebar'), lib = Lib();
    const head = doc.createElement('div');
    head.className = 'stt-head';
    head.innerHTML = `
      <div class="stt-seg" role="group" aria-label="Show in the Scenes tab">
        <button type="button" data-stt-view="templates" aria-pressed="false" title="SHOWAVE's ready-made looks for the lights you have">Templates</button>
        <button type="button" data-stt-view="positions" aria-pressed="false" title="Where the moving heads point: a position holds them there over any look until you release it">Positions</button>
        <button type="button" data-stt-view="scenes" aria-pressed="false" title="The scenes you stored">Your scenes</button>
      </div>
      <div class="stt-fams" role="group" aria-label="Template families">
        <button type="button" data-stt-fam="all" aria-pressed="false">All</button>
        ${(lib ? lib.families : []).map(([id, label]) => `<button type="button" data-stt-fam="${esc(id)}" aria-pressed="false">${esc(label)}</button>`).join('')}
      </div>
      <span class="stt-grow"></span>
      <span class="stt-status" role="status" aria-live="polite"></span>
      <button type="button" class="stl-btn" data-stt-act="release" disabled title="Let go of the template: the lights go back to what else GSL5 is playing">Release template</button>
      <button type="button" class="stl-btn" data-stt-act="release-position" disabled title="Let go of the position: the moving heads point as the look on stage says">Release position</button>`;
    const grid = doc.createElement('div');
    grid.className = 'stt-tiles'; grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', 'Templates');
    if (bar) bar.after(head); else scenes.prepend(head);
    head.after(grid);
    T.el = { scenes, head, grid, fams: head.querySelector('.stt-fams'), status: head.querySelector('.stt-status'), release: head.querySelector('[data-stt-act="release"]'),
      releasePos: head.querySelector('[data-stt-act="release-position"]') };
    head.addEventListener('click', e => {
      const view = e.target.closest('[data-stt-view]');
      if (view) { T.ui.view = view.dataset.sttView; saveUi(); if (T.ui.view === 'positions') post({ kind: 'positions' }); render(); return; }
      const fam = e.target.closest('[data-stt-fam]');
      if (fam) { T.ui.family = fam.dataset.sttFam; saveUi(); render(); return; }
      if (e.target.closest('[data-stt-act="release"]')) ask('template-release', {}, result => say(result.ok ? 'Template released.' : result.message || 'GSL5 did not release the template.', result.ok ? '' : 'bad'));
      if (e.target.closest('[data-stt-act="release-position"]')) ask('position-release', {}, result => say(result.ok ? 'Position released: the moving heads point as the look says.' : result.message || 'GSL5 did not release the position.', result.ok ? '' : 'bad'));
    });
    grid.addEventListener('click', e => {
      const tile = e.target.closest('[data-template-go]'); if (tile) { go(tile.dataset.templateGo); return; }
      const pos = e.target.closest('[data-position-go]'); if (pos) goPosition(pos.dataset.positionGo);
    });
    /* Storing what is on stage keeps the template's look as one of your scenes: show them. */
    scenes.addEventListener('click', e => { if (e.target.closest('[data-scene-act="store"]') && T.ui.view !== 'scenes') { T.ui.view = 'scenes'; saveUi(); setTimeout(render, 400); } });
    listen();
    post({ kind: 'rig' }); post({ kind: 'templates' }); post({ kind: 'positions' }); post({ kind: 'scenes' });
    setInterval(heartbeat, 4000);
    render();
  }
  function start() {
    const find = () => doc.querySelector('#stageLights .stl-scenes');
    const scenes = find();
    if (scenes) return build(scenes);
    if (!global.MutationObserver) return;
    const watch = new MutationObserver(() => { const s = find(); if (s) { watch.disconnect(); build(s); } });
    watch.observe(doc.documentElement, { childList: true, subtree: true });
    setTimeout(() => watch.disconnect(), 30000);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
  global.ShowaveStageTemplates = Object.freeze({ version: 1, get active() { return T.active; }, get count() { return Lib() ? Lib().list.length : 0; },
    get position() { return T.posActive; }, get view() { return viewNow(); } });
})(window);
