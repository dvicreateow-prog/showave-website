/* SHOWAVE Sign: the Scenes strip and the Programme monitor (scenes module, STUDIO-API.md).

   Regions
     scenes     the take block (PVW name, PVW monitor, TAKE, previous/next PVW, Cut | Fade and fade time), then one
                horizontally scrolling strip of scene cards (unlimited, live thumbnails, PGM/PVW tallies, drag to
                reorder, inline rename, context menu), the Add card and the "On screens through SHOWAVE" card.
     programme  the live output exactly as the audience sees it (SS.Programme follow:'live'), the PGM foot with
                the output resolution, Celebrate now / Stop celebration and the SHOWAVE source hint.

   PVW is per operator (sessionStorage per project and channel) and never written to the record (DESIGN §12.2).
   Take writes settings.scene and a fresh cue with require = the PGM this operator saw (DESIGN §12.3).
   Commands: show.take, show.fadeToBlack, show.pvwNext, show.pvwPrev, show.pvwIndex, insert.scene, scenes.reveal,
   plus show.takeNext and show.stopCelebration (module additions, listed in STUDIO-API notes for the integrator). */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;            // engine missing: the core already shows the error
  const SS = window.ShowaveSigning;
  const U = SS.util, M = SS.model, C = SS.compose, OPS = SS.ops;

  const TYPE_ICON = { signing: 'edit', showcase: 'frame', media: 'image', title: 'lower-third', black: 'invisible', composed: 'layers' };
  const THUMB = { w: 142, h: 80 };                   // card thumbnail well (DESIGN §12.1)
  const TAKE_DEBOUNCE_MS = 400, USER_SCROLL_HOLD_MS = 3000, THUMB_THROTTLE_MS = 250, INK_MS = 250, PVW_FRAME_MS = 66;
  const DRAG_START_PX = 5, AUTOSCROLL_EDGE = 36;
  const HINT_KEY = 'showave.signing.scenes.hint';
  const CONFLICT_TAKE = 'Programme changed on another screen. Check it, then take again.';
  const CONFLICT_EDIT = 'The scenes changed on another screen. The strip shows the latest version.';

  let ctx = null, ui = null;
  const S = {
    store: null, cards: new Map(), pvw: null, pvwIndex: -1, prevPgm: undefined, pendingArm: null,
    lastTake: 0, userScrollAt: 0, fadeT0: 0, fadeDur: 0, raf: 0, rafWin: null, pvwAt: 0,
    thumbTimer: 0, thumbLast: 0, inkTimer: 0, celebTimer: 0, io: null, ro: null, press: null, suppressClick: false,
    pgmP: null, pvwP: null, hintHidden: null, subs: [], sizes: { pgm: '', pvw: '' }
  };

  /* ================================================================ helpers */
  const pad2 = n => String(n).padStart(2, '0');
  const state = () => (ctx && ctx.state) || null;
  const store = () => (ctx && ctx.store) || null;
  const online = () => !!(store() && store().status && store().status.ok);
  function docOf() { return (S.strip && S.strip.ownerDocument) || document; }
  function winOf(node) { const d = (node && node.ownerDocument) || docOf(); return d.defaultView || window; }
  function idxOf(st, id) { return st && id ? st.scenes.findIndex(s => s.id === id) : -1; }
  function labelOf(st, sc) { return sc ? ui.sceneLabel(st, sc) : ''; }
  function nameOf(sc) { return (sc && (sc.name || (SS.SCENE_TYPES[sc.type] || {}).label)) || 'Scene'; }
  function fmtDur(s) { s = Math.max(0, Math.round(+s || 0)); return Math.floor(s / 60) + ':' + pad2(s % 60); }
  /* The compose module (openlive-signing-compose.js): a composed scene is a SHOWAVE Broadcast scene. In a composed show
     Broadcast is the one switcher, so Take goes through it. Without the module, or in a project with ready-made
     scenes only, everything here works as before. */
  function composeApi() { return Studio.module('compose'); }
  function composeShow(st) { const cm = composeApi(); try { return !!(st && cm && cm.isShow && cm.take && cm.isShow(st)); } catch (e) { return false; } }
  function composePicture(st) { const cm = composeApi(); try { return !!(st && cm && cm.programmeMonitor && cm.pictureIsBroadcast(st)); } catch (e) { return false; } }
  /* The scene, once it is in the record (a scene pushed a moment ago arrives with the service's echo). */
  function sceneSoon(id) {
    return new Promise(resolve => {
      const t0 = Date.now();
      (function look() { const st = state(), sc = st && M.scene(st, id); if (sc || Date.now() - t0 > 2000) resolve(sc || null); else setTimeout(look, 30); })();
    });
  }
  function fmtSec(s) { return (Math.round((+s || 0) * 10) / 10).toFixed(1) + ' s'; }
  function iconFor(st, sc) {
    if (sc.type === 'media') { const m = M.media(st, sc.mediaId); return m && m.kind === 'video' ? 'video' : 'image'; }
    return TYPE_ICON[sc.type] || 'frame';
  }
  function typeLabel(st, sc) {
    if (sc.type === 'media') { const m = M.media(st, sc.mediaId); return m ? (m.kind === 'video' ? 'Video' : 'Image') : 'Image or video'; }
    return (SS.SCENE_TYPES[sc.type] || {}).label || 'Scene';
  }
  // The document page a scene shows on the output (signing and showcase, or a title card's book).
  function shownPage(sc) {
    if (!sc) return null;
    if (sc.type === 'signing' || sc.type === 'showcase') return sc.page || null;
    if (sc.type === 'title' && sc.card && sc.card.mockup !== false) return sc.card.page || null;
    return null;
  }
  function transitionText(sc) { return sc.transition === 'cut' ? 'Cut' : 'Fade ' + fmtSec(sc.fade == null ? 0.8 : sc.fade); }
  function uniqueName(st, base) {
    const names = new Set(st.scenes.map(s => (s.name || '').trim().toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let n = 2; n < 10000; n++) { const t = base + ' ' + n; if (!names.has(t.toLowerCase())) return t; }
    return base;
  }
  // Geometry is laid out natively at the drawing size (as SS.Programme does), so a thumbnail is the output in small.
  function sized(st, w, h) {
    const s = Object.assign({}, st);
    s.settings = Object.assign({}, st.settings, { output: Object.assign({}, st.settings.output, { w, h }) });
    return s;
  }
  function contain(cw, ch, aspect) {
    let w = cw, h = cw / aspect;
    if (h > ch) { h = ch; w = ch * aspect; }
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  }
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    return c;
  }
  function svg(paths, viewBox, cls) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const v = viewBox || '0 0 16 16', side = v.split(' ')[2];
    [['viewBox', v], ['width', side], ['height', side], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.5'],
      ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false'], ['class', 'sg-icon' + (cls ? ' ' + cls : '')]]
      .forEach(a => s.setAttribute(a[0], a[1]));
    s.innerHTML = paths;
    return s;
  }
  // Module glyphs where OpenLiveControlIcons has none: a celebration burst and the 12 px warning triangle.
  const burstIcon = () => svg('<path d="M8 1.75v2.5M8 11.75v2.5M1.75 8h2.5M11.75 8h2.5M3.6 3.6l1.6 1.6M10.8 10.8l1.6 1.6M3.6 12.4l1.6-1.6M10.8 5.2l1.6-1.6"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/>');
  const warnIcon = () => svg('<path d="M6 1.4 11.1 10.4H.9Z" fill="rgba(0,0,0,.6)" stroke-width="1.2"/><path d="M6 4.6v2.5M6 8.7v.05" stroke-width="1.3"/>', '0 0 12 12', 'sg-sc-warn-icon');

  /* ================================================================ PVW (per operator) */
  function pvwKey() { const s = store(); return s ? 'showave.signing.pvw.' + s.project + '.' + s.channel : ''; }
  function loadPvw() { try { return sessionStorage.getItem(pvwKey()) || null; } catch (e) { return null; } }
  function savePvw(id) { try { if (id) sessionStorage.setItem(pvwKey(), id); else sessionStorage.removeItem(pvwKey()); } catch (e) { /* private */ } }
  function initialPvw(st) {
    const kept = loadPvw();
    if (kept && M.scene(st, kept)) return kept;
    if (!st.scenes.length) return null;
    const i = idxOf(st, st.settings.scene);
    if (i < 0) return st.scenes[0].id;
    return (st.scenes[i + 1] || st.scenes[i]).id;
  }
  /* Keeps PVW valid: a deleted PVW scene hands PVW to the scene that took its place (DESIGN §12.2). */
  function repairPvw(st) {
    if (S.pvw && M.scene(st, S.pvw)) { S.pvwIndex = idxOf(st, S.pvw); return false; }
    let next = null;
    if (S.pvw && S.pvwIndex >= 0 && st.scenes.length) next = st.scenes[Math.min(S.pvwIndex, st.scenes.length - 1)].id;
    else if (!S.pvw) next = initialPvw(st);
    if (next === S.pvw) return false;
    S.pvw = next; S.pvwIndex = idxOf(st, next); savePvw(next);
    return true;
  }
  function armPvw(id, o) {
    o = o || {};
    const st = state();
    if (!st || (id && !M.scene(st, id))) return false;
    const changed = id !== S.pvw;
    if (changed) {
      S.pvw = id || null; S.pvwIndex = idxOf(st, S.pvw); savePvw(S.pvw);
      rebuildPvwProgramme();
      paintCards(); paintTake();
      ctx.emit('pvw', { sceneId: S.pvw });
    }
    if (o.select && id) selectScene(id);
    if (o.reveal && id) revealCard(id, { flash: false });
    return changed;
  }
  function selectScene(id) {
    Studio.select({ kind: 'scene', id }, { source: 'scenes' });
    if (Studio.has('inspector.reveal')) Studio.run('inspector.reveal', { tab: 'show', section: 'scene' });
  }
  function stepPvw(d) {
    const st = state(); if (!st || !st.scenes.length) return;
    const i = idxOf(st, S.pvw);
    const n = i < 0 ? (d > 0 ? 0 : st.scenes.length - 1) : U.clamp(i + d, 0, st.scenes.length - 1);
    armPvw(st.scenes[n].id, { reveal: true });
  }

  /* ================================================================ Take, fade to black */
  function takeState() {
    const st = state();
    if (!st) return { ok: false, reason: 'Open or create a project first.', short: 'Pick a scene' };
    if (!online()) return { ok: false, reason: 'Offline', short: 'Offline' };
    const pvw = S.pvw && M.scene(st, S.pvw);
    if (!pvw) return { ok: false, reason: st.scenes.length ? 'Pick a scene' : 'Add a scene first', short: 'Pick a scene' };
    if (pvw.id === st.settings.scene) {
      const last = idxOf(st, pvw.id) === st.scenes.length - 1;
      const r = last && Studio.prefs.get('autoAdvance') ? 'No next scene' : 'PVW is on air';
      return { ok: false, reason: r, short: r };
    }
    return { ok: true, scene: pvw };
  }
  function deviceName(client, fallback) {
    if (client && store() && client === store().client) return 'this PC';
    const d = Studio.devices().find(x => x.client === client);
    if (d) return d.name;
    const p = (store() && store().presence || []).find(x => x.client === client);
    if (p) return p.role === 'studio' ? 'another Sign workspace' : p.role === 'source' ? 'a SHOWAVE source' : (p.label || fallback || 'another screen');
    return fallback || 'another screen';
  }
  /* Session guard (DESIGN §12.3 step 2): someone is signing on the page PGM shows live, and the take would hide that
     ink. Only a Signing scene of the same page keeps live ink on screen (SS.Programme draws ink for Signing scenes
     only), so a Showcase or Title card of that page, another page, media or black all ask first. target null = black. */
  function sessionGuard(st, target, o) {
    const sess = st.session, signer = sess && st.signers[sess.signerId];
    if (!signer || !signer.marker || signer.signature) return Promise.resolve(true);
    const page = signer.marker.page, pgm = M.liveScene(st);
    if (!pgm || pgm.type !== 'signing' || pgm.page !== page) return Promise.resolve(true);
    if (target && target.type === 'signing' && target.page === page) return Promise.resolve(true);
    const who = M.displayName(st, signer);
    const where = deviceName(sess.client, sess.device === 'tablet' ? 'a tablet' : sess.device === 'kiosk' ? 'the guest screen' : 'this computer');
    const verb = o && o.black ? 'fade to black' : 'take ' + (target ? labelOf(st, target) : 'this scene');
    return ui.confirm({ title: who + ' is still signing', danger: true, ok: o && o.black ? 'Fade anyway' : 'Take anyway', cancel: 'Wait',
      body: who + ' is signing on ' + where + '. If you ' + verb + ' now, the ink leaves the screen until the signature is confirmed.' });
  }
  async function take(sceneId, o) {
    o = o || {};
    const st = state(), s = store();
    if (!st || !s) return { ok: false };
    const sc = M.scene(st, sceneId || S.pvw);
    if (!sc) { ctx.toast('Pick a scene', { kind: 'warn' }); return { ok: false }; }
    const now = Date.now();
    if (now - S.lastTake < TAKE_DEBOUNCE_MS) return { ok: false, debounced: true };
    S.lastTake = now;
    const pgmShown = st.settings.scene || null;
    if (pgmShown === sc.id) return { ok: false };
    if (o.guard !== false && !(await sessionGuard(st, sc))) return { ok: false, waited: true };
    if (store() !== s) return { ok: false };
    // A composed show has one switcher: SHOWAVE Broadcast takes the scene with this scene's Cut or Fade, and the Linked
    // Take records it in the project. A project with ready-made scenes only takes here, as before.
    const r = composeShow(st) ? (await composeApi().take(sc, { from: pgmShown })) || { ok: false } : await ctx.commit('Take: ' + nameOf(sc), [
      OPS.set(['settings', 'scene'], sc.id),
      OPS.set(['cue'], { id: U.uid('q'), scene: sc.id, at: s.now() })
    ], { require: [{ path: ['settings', 'scene'], eq: pgmShown }], live: true, undo: false, key: 'take', conflictText: CONFLICT_TAKE });
    if (!r.ok) { ui.shake(S.takeBtn); return r; }
    const now2 = state() || st;
    Studio.announce('On air: ' + labelOf(now2, M.scene(now2, sc.id) || sc));
    if (o.advance !== false && Studio.prefs.get('autoAdvance')) {
      const i = idxOf(now2, sc.id), next = i >= 0 ? now2.scenes[i + 1] : null;
      armPvw(next ? next.id : sc.id);
    }
    revealOnAir(true);
    return r;
  }
  function takeNext() {
    const st = state(); if (!st) return;
    const i = idxOf(st, st.settings.scene), next = st.scenes[i + 1];
    if (!next) return;
    armPvw(next.id);
    return take(next.id);
  }
  async function fadeToBlack() {
    const st = state(), s = store();
    if (!st || !s) return;
    const pgmShown = st.settings.scene || null;
    const black = st.scenes.find(x => x.type === 'black');
    if (black && black.id === pgmShown) { ctx.toast('Black is already on air.'); return; }
    if (!(await sessionGuard(st, null, { black: true }))) return;
    // Another screen may have taken while the question was open: the commit's precondition (settings.scene = what this
    // operator saw) then refuses with the same "Programme changed on another screen" notice as Take.
    if (store() !== s) return;
    const ops = [];
    let id = black && black.id;
    if (!black) { const b = SS.newScene('black', { name: uniqueName(st, 'Black') }); ops.push(OPS.push(['scenes'], b)); id = b.id; }
    let r;
    if (composeShow(st)) {
      // Broadcast is the switcher: the Black scene is added first when the project has none, then taken through Broadcast.
      if (ops.length) { const added = await ctx.commit('Add scene: Black', ops, { live: true, undo: false, key: 'fade-to-black-scene' }); if (!added.ok) return added; }
      const made = await sceneSoon(id);
      r = made && state() ? (await composeApi().take(made, { from: pgmShown, black: true })) || { ok: false } : { ok: false };
    } else {
      ops.push(OPS.set(['settings', 'scene'], id), OPS.set(['cue'], { id: U.uid('q'), scene: id, at: s.now() }));
      r = await ctx.commit('Fade to black', ops, { require: [{ path: ['settings', 'scene'], eq: pgmShown }], live: true, undo: false, key: 'fade-to-black', conflictText: CONFLICT_TAKE });
    }
    if (!r.ok) return r;
    Studio.announce('Faded to black.');
    const back = pgmShown && M.scene(st, pgmShown) ? pgmShown : null;
    ctx.toast('Faded to black.', back ? { action: { label: 'Take back', run: () => { S.lastTake = 0; armPvw(back); take(back, { guard: false }); } } } : {});
    revealOnAir(true);
    return r;
  }

  /* ================================================================ scene edits (design ops, undoable) */
  function sceneOp(id, sub, value, label) {
    const st = state(), i = idxOf(st, id);
    if (i < 0) return Promise.resolve({ ok: false });
    return ctx.commit(label, [OPS.set(['scenes', i].concat(sub), value)], { require: [{ path: ['scenes', i, 'id'], eq: id }], conflictText: CONFLICT_EDIT });
  }
  function writeScenes(label, list, after) {
    const st = state();
    return ctx.commit(label, [OPS.set(['scenes'], list)], { require: [{ path: ['scenes'], eq: st.scenes }], conflictText: CONFLICT_EDIT })
      .then(r => { if (!r.ok) paintCards(); else if (after) after(r); return r; });
  }
  function makeScene(st, type, o) {
    o = o || {};
    const page = Studio.page && M.page(st, Studio.page) ? Studio.page : (st.content.pages[0] || {}).id || null;
    const opts = {};
    if (type === 'signing' || type === 'showcase') { opts.page = o.page || page; opts.name = uniqueName(st, SS.SCENE_TYPES[type].label); }
    else if (type === 'title') {
      Object.assign(opts, { name: uniqueName(st, 'Title card'), headline: st.event.kind === 'launch' ? 'Official Launch' : 'Signing Ceremony', title: st.event.title || '', page: o.page || page });
    } else if (type === 'media') {
      // A just-uploaded record may reach the state after its upload resolves, so it can be passed in directly.
      const m = o.media || (o.mediaId && M.media(st, o.mediaId));
      opts.mediaId = m ? m.id : null;
      opts.name = uniqueName(st, m ? String(m.name || 'Media').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 48) || 'Media' : 'Media');
    } else opts.name = uniqueName(st, (SS.SCENE_TYPES[type] || {}).label || 'Scene');
    return SS.newScene(type, opts);
  }
  /* insert.scene: a new scene goes after PVW (DESIGN §12.1), or at a drop position. */
  function insertScenes(scenes, at, label) {
    const st = state();
    if (!st || !scenes.length) return Promise.resolve({ ok: false });
    const list = st.scenes.slice();
    const pos = at == null ? (S.pvw ? idxOf(st, S.pvw) + 1 : list.length) : U.clamp(at, 0, list.length);
    list.splice(pos, 0, ...scenes);
    return writeScenes(label || (scenes.length === 1 ? 'Add scene: ' + scenes[0].name : 'Add ' + scenes.length + ' scenes'), list, () => {
      queueArm(scenes[0].id, { select: true, reveal: true, flash: true });
    });
  }
  function insertScene(type, o) {
    o = o || {};
    const st = state();
    if (!st || !SS.SCENE_TYPES[type]) return;
    if (type === 'composed') {
      // A composed scene is made by the compose module (it also starts the project's source table).
      const cm = composeApi();
      if (!cm || !cm.createScene) { ctx.toast('Composed scenes are not available in this build.', { kind: 'warn' }); return; }
      return cm.createScene({ at: o.at == null ? (S.pvw ? idxOf(st, S.pvw) + 1 : st.scenes.length) : o.at, arm: id => queueArm(id, { select: true, reveal: true, flash: true }) });
    }
    return insertScenes([makeScene(st, type, o)], o.at);
  }
  function duplicateScene(id) {
    const st = state(), i = idxOf(st, id);
    if (i < 0) return;
    const copy = U.clone(st.scenes[i]);
    copy.id = U.uid('c');
    copy.name = uniqueName(st, nameOf(st.scenes[i]) + ' copy');
    const list = st.scenes.slice();
    list.splice(i + 1, 0, copy);
    return writeScenes('Duplicate scene: ' + nameOf(st.scenes[i]), list, () => queueArm(copy.id, { select: true, reveal: true, flash: true }));
  }
  function moveScene(id, to) {
    const st = state(), from = idxOf(st, id);
    if (from < 0) return;
    const list = st.scenes.slice(), sc = list.splice(from, 1)[0];
    to = U.clamp(to, 0, list.length);
    if (to === from) return;
    list.splice(to, 0, sc);
    // Optimistic order, so the card does not jump back while the op travels.
    const rec = S.cards.get(id), ref = list[to + 1] && S.cards.get(list[to + 1].id);
    if (rec) S.list.insertBefore(rec.el, ref ? ref.el : null);
    return writeScenes('Move scene: ' + nameOf(sc), list);
  }
  function deleteScene(id) {
    const st = state(), i = idxOf(st, id);
    if (i < 0) return;
    const rec = S.cards.get(id);
    if (id === st.settings.scene) { ctx.toast('Take another scene first.', { kind: 'warn' }); if (rec) ui.shake(rec.el); return; }
    const sc = st.scenes[i], shown = labelOf(st, sc), label = 'Delete scene: ' + nameOf(sc);
    // Keyboard focus moves to the card that takes the deleted one's place (applied when the card leaves the strip).
    if (rec && rec.el.contains(docOf().activeElement)) S.focusAfter = { index: i, gone: id };
    return ctx.commit(label, [OPS.del(['scenes', i])], { require: [{ path: ['scenes', i, 'id'], eq: id }], conflictText: CONFLICT_EDIT }).then(r => {
      if (!r.ok) { S.focusAfter = null; return r; }
      Studio.announce('Deleted ' + shown + '.');
      ctx.toast('Deleted ' + shown + '.', { action: { label: 'Undo', run: () => { if (Studio.undoState.undoLabel === label) Studio.undo(); else ctx.toast("Can't undo: something else changed since.", { kind: 'warn' }); } } });
      return r;
    });
  }
  function renameScene(id, value) {
    const st = state(), sc = M.scene(st, id), v = String(value || '').trim().slice(0, 80);
    if (!sc || !v || v === sc.name) return;
    return sceneOp(id, ['name'], v, 'Rename scene: ' + v);
  }
  function setScenePage(id, pageId) {
    const st = state(), sc = M.scene(st, id), p = M.page(st, pageId);
    if (!sc || !p) return;
    const page = M.pageIndex(st, pageId) + 1;
    if (sc.type === 'title') return sceneOp(id, ['card', 'page'], pageId, 'Set scene page: Page ' + page);
    return sceneOp(id, ['page'], pageId, 'Set scene page: Page ' + page);
  }
  function queueArm(id, o) { S.pendingArm = Object.assign({ id }, o || {}); applyPendingArm(); }
  function applyPendingArm() {
    const p = S.pendingArm, st = state();
    if (!p || !st || !M.scene(st, p.id)) return;
    S.pendingArm = null;
    armPvw(p.id, { select: p.select });
    if (p.reveal) revealCard(p.id, { flash: p.flash, force: true });
  }

  /* ================================================================ DOM: strip */
  function buildStrip(host) {
    host.replaceChildren();
    const strip = S.strip = ui.el('div', 'sg-sc-strip');
    // Take block (fixed, never scrolls).
    const block = ui.el('div', 'sg-sc-take', { role: 'group', 'aria-label': 'Preview and take' });
    S.pvwPlate = ui.plate('pvw'); S.pvwPlate.classList.add('is-small');
    S.pvwName = ui.el('span', 'sg-sc-take-name', { text: '—' });
    const head = ui.el('div', 'sg-sc-take-head', null, [S.pvwPlate, S.pvwName]);
    S.pvwMon = ui.el('div', 'sg-thumb sg-sc-pvw-mon', { 'data-preserve-typography': '', role: 'img', 'aria-label': 'Preview monitor', title: 'PVW: what TAKE puts on air. Click to edit it in Inspector › Show.' });
    S.pvwEmpty = ui.el('span', 'sg-sc-mon-empty', { text: 'Pick a scene' });
    S.pvwMon.append(S.pvwEmpty);
    S.pvwMon.addEventListener('click', () => { if (S.pvw) selectScene(S.pvw); });
    // data-sg-onair: the core's F6 never lands here (one key after F6 must not take a scene).
    const btn = S.takeBtn = ui.el('button', 'btn sg-sc-take-btn', { type: 'button', 'data-sg-onair': '' }, [
      ui.el('span', 'sg-sc-take-sweep', { 'aria-hidden': 'true' }),
      ui.el('span', 'sg-sc-take-label', { text: 'TAKE' }),
      S.takeSub = ui.el('span', 'sg-sc-take-sub', { text: 'Ctrl+Enter' })]);
    btn.addEventListener('click', () => { if (!btn.disabled && !btn.classList.contains('is-idle')) take(S.pvw); });
    btn.addEventListener('contextmenu', e => {
      e.preventDefault();
      openMenu({ x: e.clientX, y: e.clientY, doc: btn.ownerDocument }, [
        { label: 'Take', cmd: 'show.take', kbd: 'Ctrl+Enter' },
        { label: 'Take next scene', cmd: 'show.takeNext' },
        { label: 'Fade to black', cmd: 'show.fadeToBlack', kbd: 'Ctrl+Shift+B' }]);
    });
    const main = ui.el('div', 'sg-sc-take-main', null, [S.pvwMon, btn]);
    S.prevBtn = ui.button({ icon: 'previous', label: 'Previous PVW', sq: true, kbd: '[', className: 'sg-sc-nav-btn', onClick: () => stepPvw(-1) });
    S.nextBtn = ui.button({ icon: 'next', label: 'Next PVW', sq: true, kbd: ']', className: 'sg-sc-nav-btn', onClick: () => stepPvw(1) });
    const nav = ui.el('div', 'sg-sc-nav', { role: 'group', 'aria-label': 'Move PVW' }, [S.prevBtn, S.nextBtn]);
    S.transSeg = ui.seg({ className: 'sg-sc-trans-seg', ariaLabel: 'PVW transition', value: 'fade', options: [
      { value: 'cut', label: 'Cut', title: 'Cut: the scene appears at once' },
      { value: 'fade', label: 'Fade', title: 'Fade: the scene crossfades in' }],
    onChange: v => { if (S.pvw) sceneOp(S.pvw, ['transition'], v, 'Set transition: ' + (v === 'cut' ? 'Cut' : 'Fade')); } });
    S.fadeNum = ui.number({ value: 0.8, unit: 's', min: 0, max: 10, step: 0.1, decimals: 1, className: 'sg-sc-fade-unit', ariaLabel: 'Fade time in seconds',
      onCommit: v => { if (S.pvw) sceneOp(S.pvw, ['fade'], v, 'Set fade: ' + fmtSec(v)); } });
    S.fadeNum.title = 'Fade time';
    const ctrl = ui.el('div', 'sg-sc-take-ctrl', null, [nav, S.transSeg, S.fadeNum]);
    block.append(head, main, ctrl);

    const divider = ui.el('div', 'sg-sc-divider', { 'aria-hidden': 'true' });
    // The strip of cards.
    const wrap = S.wrap = ui.el('div', 'sg-sc-wrap');
    const scroller = S.scroller = ui.el('div', 'sg-sc-scroller');
    const track = S.track = ui.el('div', 'sg-sc-track');
    const list = S.list = ui.el('div', 'sg-sc-list', { role: 'listbox', 'aria-label': 'Scenes', 'aria-orientation': 'horizontal' });
    S.add = ui.el('button', 'sg-sc-add', { type: 'button', title: 'Add a scene', 'aria-haspopup': 'menu', 'data-sg-menu-anchor': '' }, [ui.icon('plus'), ui.el('span', '', { text: 'Scene' })]);
    S.add.addEventListener('click', () => openAddMenu(S.add));
    S.empty = ui.el('div', 'sg-sc-empty', { text: 'Add a scene to put something on screen.', hidden: true });
    S.hint = buildHintCard();
    S.insertBar = ui.el('div', 'sg-sc-insert', { hidden: true, 'aria-hidden': 'true' });
    track.append(list, S.add, S.empty, S.hint);
    scroller.append(track, S.insertBar);
    S.fadeL = ui.el('div', 'sg-sc-fade is-left', { 'aria-hidden': 'true' });
    S.fadeR = ui.el('div', 'sg-sc-fade is-right', { 'aria-hidden': 'true' });
    wrap.append(scroller, S.fadeL, S.fadeR);
    strip.append(block, divider, wrap);
    host.append(strip);

    // A vertical wheel scrolls the strip sideways; any manual scroll holds the auto-reveal for 3 s.
    scroller.addEventListener('wheel', e => {
      if (e.ctrlKey || scroller.scrollWidth <= scroller.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); scroller.scrollLeft += e.deltaY; }
      S.userScrollAt = Date.now();
    }, { passive: false });
    scroller.addEventListener('pointerdown', e => { if (e.target === scroller) S.userScrollAt = Date.now(); });
    scroller.addEventListener('scroll', () => { if (S.scrollerHeld) S.userScrollAt = Date.now(); paintFades(); }, { passive: true });
    scroller.addEventListener('pointerdown', () => { S.scrollerHeld = true; });
    docOf().addEventListener('pointerup', S.releaseHeld = () => { S.scrollerHeld = false; });
    list.addEventListener('keydown', onListKey);
    list.addEventListener('focusin', e => { const c = e.target.closest && e.target.closest('.sg-sc-card'); if (c) setRoving(c.dataset.id); });
    S.dropOff = ui.dropZone(wrap, { accept: acceptDrop, label: dropLabel, onDrop });
  }
  function buildHintCard() {
    const card = ui.el('div', 'sg-sc-hint', { role: 'note', 'aria-label': 'On screens through SHOWAVE', hidden: true });
    const close = ui.el('button', 'sg-sc-hint-close', { type: 'button', title: 'Hide this tip. It stays in the Programme panel (?).', 'aria-label': 'Hide this tip' }, ui.icon('close'));
    close.addEventListener('click', () => { S.hintHidden = true; U.store.set(HINT_KEY, { hidden: true }); paintHint(); });
    S.hintText = ui.el('p', 'sg-sc-hint-text');
    const copy = ui.button({ label: 'Copy source settings', small: true, onClick: () => Studio.run('show.sourceSettings') });
    const out = ui.el('button', 'sg-sc-link', { type: 'button', text: 'Audience screen', title: 'Open the audience screen: the clean programme in its own window' });
    out.addEventListener('click', () => Studio.run('show.output'));
    card.append(ui.el('div', 'sg-sc-hint-title', null, [ui.icon('screen'), ui.el('strong', '', { text: 'On screens through SHOWAVE' }), close]), S.hintText,
      ui.el('div', 'sg-sc-hint-actions', null, [copy, out]));
    return card;
  }
  function hintSentence(st) {
    const title = (st && st.event.title) || 'this project', ch = ctx.channel === 'rehearsal' ? 'Rehearsal' : 'Live event';
    return 'In Show Grid or Broadcast: Add source › Graphics › Sign · live autograph, then choose ' + title + ' · ' + ch + ' · Follow the live scene.';
  }
  function paintHint() {
    const st = state();
    // INTEGRATION: the full card lives in Inspector › Show › On screens through SHOWAVE (DESIGN §13.2). The strip copy is
    // opt-in (Programme foot (?) › Show this tip in the Scenes strip), so the strip shows only scenes by default.
    if (S.hintHidden == null && st) { const v = U.store.get(HINT_KEY, null); S.hintHidden = v ? !!v.hidden : true; }
    S.hint.hidden = !st || !!S.hintHidden;
    if (st) S.hintText.textContent = hintSentence(st);
  }
  function openHintPopover(anchor) {
    const st = state();
    const body = [
      ui.el('div', 'sg-sc-pop-title', { text: 'On screens through SHOWAVE' }),
      ui.el('p', 'sg-sc-pop-text', { text: 'Recommended for audiences. ' + hintSentence(st) }),
      ui.el('p', 'sg-sc-pop-text is-dim', { text: 'Map, projectors, streams and recordings then come from SHOWAVE. Changing the scene here changes every screen that follows the live scene.' }),
      ui.el('div', 'sg-sc-pop-actions', null, [
        ui.button({ label: 'Copy source settings', small: true, onClick: () => Studio.run('show.sourceSettings') }),
        ui.button({ label: 'Copy URL for OBS', small: true, onClick: () => Studio.run('show.outputUrl') })]),
      ui.el('button', 'sg-sc-link', { type: 'button', text: 'Audience screen (its own window)', on: { click: () => Studio.run('show.output') } })
    ];
    if (Studio.has('inspector.reveal')) body.push(ui.el('button', 'sg-sc-link', { type: 'button', text: 'Open in Inspector › Show',
      on: { click: () => { pop.close(); Studio.run('inspector.reveal', { tab: 'show', section: 'showave', flash: true }); } } }));
    if (S.hintHidden) body.push(ui.el('button', 'sg-sc-link', { type: 'button', text: 'Show this tip in the Scenes strip', on: { click: () => { S.hintHidden = false; U.store.set(HINT_KEY, { hidden: false }); paintHint(); pop.close(); revealEnd(); } } }));
    // role=group: a non-modal tip. SHOWAVE's window theme repaints every button inside [role=dialog].
    const pop = ui.popover(anchor, ui.el('div', 'sg-sc-pop', null, body), { width: 300, align: 'right', role: 'group', label: 'On screens through SHOWAVE', className: 'sg-sc-hint-pop' });
    return pop;
  }
  function revealEnd() { if (S.scroller) S.scroller.scrollTo({ left: S.scroller.scrollWidth, behavior: ui.reducedMotion() ? 'auto' : 'smooth' }); }

  /* ---- cards ---- */
  function makeCard(id) {
    const el = ui.el('div', 'sg-sc-card', { role: 'option', tabindex: '-1', 'aria-selected': 'false', dataset: { id } });
    const canvas = ui.el('canvas', 'sg-sc-thumb-canvas', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
    const plate = ui.plate('pvw'); plate.classList.add('is-small', 'sg-sc-tally'); plate.hidden = true;
    const warn = ui.el('span', 'sg-sc-warn', { hidden: true, role: 'img' }, warnIcon());
    const chipIcon = ui.el('span', 'sg-sc-chip-icon');
    const chipText = ui.el('span', 'sg-sc-chip-text');
    const chip = ui.el('span', 'sg-sc-chip', null, [chipIcon, chipText]);
    const thumb = ui.el('div', 'sg-thumb sg-sc-thumb', { 'data-preserve-typography': '' }, [canvas, plate, warn, chip]);
    const index = ui.el('span', 'sg-sc-index');
    const name = ui.el('span', 'sg-sc-name');
    const trans = ui.el('span', 'sg-sc-trans');
    const more = ui.el('button', 'sg-sc-more', { type: 'button', tabindex: '-1', title: 'Scene options', 'aria-label': 'Scene options', 'data-sg-menu-anchor': '' }, ui.icon('options'));
    const row = ui.el('div', 'sg-sc-namerow', null, [index, name, trans, more]);
    el.append(thumb, row);
    const rec = { id, el, canvas, ink: null, plate, warn, chipIcon, chipText, chip, thumb, index, name, trans, more, key: '', iconName: '', visible: false, token: null, sig: '' };
    el.addEventListener('click', e => {
      if (S.suppressClick || e.target.closest('.sg-sc-more,input')) return;
      el.focus({ preventScroll: true });
      armPvw(id, { select: true });
    });
    el.addEventListener('dblclick', e => { if (!e.target.closest('.sg-sc-more,input')) startRename(id); });
    el.addEventListener('contextmenu', e => { if (e.target.closest('input')) return; e.preventDefault(); openCardMenu(id, { x: e.clientX, y: e.clientY, doc: el.ownerDocument }); });
    more.addEventListener('click', e => { e.stopPropagation(); openCardMenu(id, more); });
    el.addEventListener('pointerdown', onCardPointerDown);
    return rec;
  }
  function pageCounts(st) {
    const out = {};
    M.list(st).forEach(s => {
      const p = s.marker && s.marker.page; if (!p) return;
      const c = out[p] || (out[p] = { signed: 0, total: 0 });
      c.total++; if (s.signature) c.signed++;
    });
    return out;
  }
  let videoProbe = null;
  function videoSupported(mime) {
    if (!mime) return true;
    try { videoProbe = videoProbe || document.createElement('video'); return videoProbe.canPlayType(mime) !== ''; } catch (e) { return true; }
  }
  function sceneProblem(st, sc) {
    if (sc.type === 'composed') { const cm = composeApi(); try { return cm && cm.problem ? cm.problem(st, sc) || '' : 'Composed scenes are not available in this build'; } catch (e) { return ''; } }
    if (sc.type === 'signing' || sc.type === 'showcase') {
      if (!sc.page) return 'No page chosen';
      if (!M.page(st, sc.page)) return 'Page removed';
      if ((sc.type === 'signing' || sc.type === 'showcase') && sc.side && sc.side.kind === 'media' && sc.side.mediaId && !M.media(st, sc.side.mediaId)) return 'Media missing';
      return '';
    }
    if (sc.type === 'title') return sc.card && sc.card.page && !M.page(st, sc.card.page) ? 'Page removed' : '';
    if (sc.type === 'media') {
      if (!sc.mediaId) return 'No media chosen';
      const m = M.media(st, sc.mediaId);
      if (!m) return 'Media missing';
      if (m.kind === 'video' && !videoSupported(m.mime)) return 'Video format not supported';
    }
    return '';
  }
  function fillCard(rec, st, sc, i, pgm, pvw, counts) {
    const isPgm = sc.id === pgm, isPvw = sc.id === pvw && !isPgm;
    const label = labelOf(st, sc), icon = iconFor(st, sc);
    let chip = '';
    if (sc.type === 'signing' || sc.type === 'showcase') { const c = counts[sc.page]; if (c && c.total) chip = c.signed + '/' + c.total; }
    else if (sc.type === 'media') { const m = M.media(st, sc.mediaId); if (m && m.kind === 'video' && m.duration > 0) chip = fmtDur(m.duration); }
    const problem = sceneProblem(st, sc);
    const sig = [i, sc.name, sc.type, icon, chip, problem, isPgm, isPvw, sc.transition, sc.fade].join('\u0001');
    if (sig === rec.sig) return;
    rec.sig = sig;
    rec.el.classList.toggle('is-pgm', isPgm);
    rec.el.classList.toggle('is-pvw', isPvw);
    rec.el.setAttribute('aria-selected', String(sc.id === pvw));
    rec.plate.hidden = !isPgm && !isPvw;
    if (isPgm || isPvw) { rec.plate.className = 'sg-plate is-small sg-sc-tally is-' + (isPgm ? 'pgm' : 'pvw'); rec.plate.textContent = isPgm ? 'PGM' : 'PVW'; }
    rec.index.textContent = pad2(i + 1);
    rec.name.textContent = nameOf(sc);
    rec.trans.textContent = sc.transition === 'cut' ? 'Cut' : fmtSec(sc.fade == null ? 0.8 : sc.fade);
    rec.trans.title = 'Transition: ' + transitionText(sc);
    if (rec.iconName !== icon) { rec.iconName = icon; rec.chipIcon.replaceChildren(ui.icon(icon)); }
    rec.chipText.replaceChildren();
    if (chip) {
      if (sc.type !== 'media') { const ck = ui.icon('check'); ck.classList.add('sg-sc-chip-check'); rec.chipText.append(ck); }
      rec.chipText.append(chip);
    }
    rec.chip.classList.toggle('has-text', !!chip);
    rec.chip.title = typeLabel(st, sc) + (chip ? (sc.type === 'media' ? ' · ' + chip : ' · signed ' + chip.replace('/', ' of ') + ' on its page') : '');
    rec.warn.hidden = !problem;
    rec.warn.title = problem;
    rec.warn.setAttribute('aria-label', problem || '');
    const state2 = isPgm ? ' On air (PGM).' : sc.id === pvw ? ' In preview (PVW).' : '';
    rec.el.setAttribute('aria-label', label + ', ' + typeLabel(st, sc) + ', ' + transitionText(sc) + '.' + state2 + (problem ? ' ' + problem + '.' : ''));
    rec.el.title = label + ' · ' + typeLabel(st, sc) + (problem ? ' · ' + problem : '') + '\nClick to preview · double-click to rename · drag to reorder';
  }
  function paintCards() {
    const st = state();
    if (!S.list) return;
    if (!st) { S.cards.forEach(rec => { if (S.io) S.io.unobserve(rec.el); rec.el.remove(); }); S.cards.clear(); S.empty.hidden = true; return; }
    const pgm = st.settings.scene || null, pvw = S.pvw, counts = pageCounts(st), seen = new Set();
    let prev = null;
    st.scenes.forEach((sc, i) => {
      let rec = S.cards.get(sc.id);
      if (!rec) { rec = makeCard(sc.id); S.cards.set(sc.id, rec); if (S.io) S.io.observe(rec.el); }
      seen.add(sc.id);
      fillCard(rec, st, sc, i, pgm, pvw, counts);
      const want = prev ? prev.nextSibling : S.list.firstChild;
      if (want !== rec.el) S.list.insertBefore(rec.el, want);
      prev = rec.el;
    });
    S.cards.forEach((rec, id) => { if (!seen.has(id)) { if (S.io) S.io.unobserve(rec.el); rec.el.remove(); S.cards.delete(id); } });
    S.empty.hidden = st.scenes.length > 0;
    const canEdit = Studio.canEdit();
    ui.setDisabled(S.add, canEdit === true ? false : canEdit);
    if (!S.roving || !S.cards.has(S.roving)) setRoving(S.pvw && S.cards.has(S.pvw) ? S.pvw : st.scenes[0] && st.scenes[0].id);
    if (S.focusAfter && !S.cards.has(S.focusAfter.gone)) {
      const n = st.scenes[Math.min(S.focusAfter.index, st.scenes.length - 1)];
      S.focusAfter = null;
      if (n && S.cards.get(n.id)) S.cards.get(n.id).el.focus({ preventScroll: false });
      else if (S.add) S.add.focus({ preventScroll: true });
    }
    paintFades();
  }
  function setRoving(id) {
    S.roving = id || null;
    // The roving card is where F6 lands in the Scenes area (data-sg-focus): never TAKE.
    S.cards.forEach((rec, k) => { rec.el.tabIndex = k === S.roving ? 0 : -1; rec.el.toggleAttribute('data-sg-focus', k === S.roving); });
  }
  function paintFades() {
    const s = S.scroller; if (!s) return;
    const max = s.scrollWidth - s.clientWidth;
    S.fadeL.classList.toggle('is-on', s.scrollLeft > 1);
    S.fadeR.classList.toggle('is-on', max > 1 && s.scrollLeft < max - 1);
  }
  function revealCard(id, o) {
    o = o || {};
    const rec = S.cards.get(id);
    if (!rec || !S.scroller) return;
    if (!o.force && Date.now() - S.userScrollAt < USER_SCROLL_HOLD_MS) { if (o.flash) ui.flash(rec.el); return; }
    scrollIntoStrip([rec.el]);
    if (o.flash) ui.flash(rec.el);
  }
  // Smallest scroll that shows every given card (or the first when they do not all fit).
  function scrollIntoStrip(els) {
    const s = S.scroller, sr = s.getBoundingClientRect(), pad = 8;
    let lo = Infinity, hi = -Infinity;
    els.forEach(n => { const r = n.getBoundingClientRect(); lo = Math.min(lo, r.left - sr.left + s.scrollLeft); hi = Math.max(hi, r.right - sr.left + s.scrollLeft); });
    if (!isFinite(lo)) return;
    if (hi - lo > s.clientWidth - pad * 2) hi = lo + s.clientWidth - pad * 2;
    let left = s.scrollLeft;
    if (lo - pad < left) left = lo - pad;
    else if (hi + pad > left + s.clientWidth) left = hi + pad - s.clientWidth;
    if (Math.abs(left - s.scrollLeft) > 0.5) s.scrollTo({ left: Math.max(0, left), behavior: ui.reducedMotion() ? 'auto' : 'smooth' });
  }
  /* After a Take the strip shows PGM and PVW, unless the operator scrolled it in the last 3 s (DESIGN §12.1). */
  function revealOnAir(own) {
    const st = state(); if (!st || !S.scroller) return;
    if (Date.now() - S.userScrollAt < USER_SCROLL_HOLD_MS) return;
    const els = [st.settings.scene, S.pvw].map(id => id && S.cards.get(id)).filter(Boolean).map(r => r.el);
    if (els.length) (winOf(S.scroller).requestAnimationFrame || setTimeout)(() => scrollIntoStrip(els));
  }

  /* ---- keyboard (list scope: the strip has focus) ---- */
  function onListKey(e) {
    const card = e.target.closest && e.target.closest('.sg-sc-card');
    if (!card || e.target.closest('input')) return;
    const st = state(); if (!st) return;
    const id = card.dataset.id, i = idxOf(st, id), k = e.key, plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const focusAt = n => { const sc = st.scenes[U.clamp(n, 0, st.scenes.length - 1)]; const r = sc && S.cards.get(sc.id); if (r) { r.el.focus(); revealCard(sc.id, { force: true }); } };
    if ((k === 'ArrowRight' || k === 'ArrowLeft') && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (e.altKey) { moveScene(id, i + (k === 'ArrowRight' ? 1 : -1)); setTimeout(() => { const r = S.cards.get(id); if (r) { r.el.focus(); revealCard(id, { force: true }); } }, 0); }
      else focusAt(i + (k === 'ArrowRight' ? 1 : -1));
    } else if ((k === 'Home' || k === 'End') && plain) { e.preventDefault(); focusAt(k === 'Home' ? 0 : st.scenes.length - 1); }
    else if ((k === 'Enter' || k === ' ') && plain && !e.shiftKey) { e.preventDefault(); armPvw(id, { select: true }); }
    else if (k === 'F2' && plain) { e.preventDefault(); startRename(id); }
    else if ((k === 'Delete' || k === 'Backspace') && plain) { e.preventDefault(); deleteScene(id); }
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === 'd' || k === 'D')) { e.preventDefault(); duplicateScene(id); }
    else if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) { e.preventDefault(); const r = card.getBoundingClientRect(); openCardMenu(id, { x: r.left + 8, y: r.top + 24, doc: card.ownerDocument }, true); }
  }

  /* ---- inline rename (double-click, F2) ---- */
  function startRename(id) {
    const rec = S.cards.get(id), st = state(), sc = M.scene(st, id);
    if (!rec || !sc || rec.el.querySelector('.sg-sc-rename')) return;
    const ok = Studio.canEdit();
    if (ok !== true) { ctx.toast(ok, { kind: 'warn' }); return; }
    let done = false;
    const input = ui.text({ value: nameOf(sc), ariaLabel: 'Scene name', maxLength: 80 });
    input.classList.add('sg-sc-rename');
    const finish = commitIt => {
      if (done) return; done = true;
      const v = input.value;
      input.remove(); rec.name.hidden = false; rec.el.classList.remove('is-renaming');
      if (commitIt) renameScene(id, v);
      rec.el.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', e => e.stopPropagation());
    rec.name.hidden = true; rec.el.classList.add('is-renaming');
    rec.name.after(input);
    input.focus(); input.select();
  }

  /* ---- menus ---- */
  /* ui.menu reads keys only while focus is inside the menu, and a mouse-opened menu is not focused. This keeps Esc
     (close) and ↓ (enter the menu) working for the strip's mouse-opened menus. */
  function openMenu(anchor, items, o) {
    o = o || {};
    const d = anchor.nodeType ? anchor.ownerDocument : (anchor.doc || document);
    let off = null;
    const m = ui.menu(anchor, items, Object.assign({}, o, { onClose: () => { if (off) off(); } }));
    if (m && m.el && !o.focusFirst) {
      const keys = e => {
        if (!m.el.isConnected) { off(); return; }
        if (m.el.contains(d.activeElement)) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ui.closeMenus(d); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const rows = [...m.el.querySelectorAll('.dd-item:not(.disabled)')];
          const f = e.key === 'ArrowDown' ? rows[0] : rows[rows.length - 1];
          if (f) { e.preventDefault(); e.stopPropagation(); f.focus(); }
        }
      };
      d.addEventListener('keydown', keys, true);
      off = () => { d.removeEventListener('keydown', keys, true); off = null; };
    }
    return m;
  }
  function openCardMenu(id, anchor, focusFirst) {
    const st = state(), sc = M.scene(st, id);
    if (!sc) return;
    const i = idxOf(st, id), isPgm = id === st.settings.scene, can = Studio.canEdit(), dis = can === true ? false : can;
    const pages = st.content.pages;
    const pageable = sc.type === 'signing' || sc.type === 'showcase' || sc.type === 'title';
    const cur = sc.type === 'title' ? sc.card && sc.card.page : sc.page;
    openMenu(anchor, [
      { label: 'Arm to PVW', icon: 'visible', disabled: id === S.pvw ? 'This scene is in PVW' : false, run: () => armPvw(id, { select: true }) },
      { label: 'Rename', kbd: 'F2', icon: 'edit', disabled: dis, run: () => startRename(id) },
      { label: 'Duplicate', kbd: 'Ctrl+D', icon: 'duplicate', disabled: dis, run: () => duplicateScene(id) },
      { label: 'Page', icon: 'file', disabled: !pageable ? 'This scene does not show a page' : !pages.length ? 'Add a page first' : dis,
        sub: () => pages.map((p, n) => ({ label: 'Page ' + (n + 1) + (p.name && p.name !== 'Page ' + (n + 1) ? ' · ' + p.name : ''), checked: p.id === cur, run: () => setScenePage(id, p.id) })) },
      { sep: true },
      { label: 'Move left', kbd: 'Alt+←', disabled: i <= 0 ? 'This is the first scene' : dis, run: () => moveScene(id, i - 1) },
      { label: 'Move right', kbd: 'Alt+→', disabled: i >= st.scenes.length - 1 ? 'This is the last scene' : dis, run: () => moveScene(id, i + 1) },
      { sep: true },
      { label: 'Delete', kbd: 'Del', icon: 'remove', disabled: isPgm ? 'Take another scene first.' : dis, run: () => deleteScene(id) }
    ], { focusFirst: !!focusFirst });
  }
  function addMenuItems(at) {
    const st = state(), can = Studio.canEdit(), dis = can === true ? false : can;
    return Object.keys(SS.SCENE_TYPES).map(type => {
      const t = SS.SCENE_TYPES[type];
      const item = { label: t.label, detail: t.detail, icon: TYPE_ICON[type], disabled: dis };
      if (type === 'media' && st && st.content.media.length) {
        item.sub = () => st.content.media.filter(m => m.kind === 'image' || m.kind === 'video').map(m => ({
          label: m.name || m.file, icon: m.kind === 'video' ? 'video' : 'image',
          detail: m.kind === 'video' ? 'Video' + (m.duration > 0 ? ' · ' + fmtDur(m.duration) : '') : 'Image' + (m.w ? ' · ' + m.w + ' × ' + m.h : ''),
          run: () => insertScene('media', { at, mediaId: m.id }) })).concat([{ sep: true }, { label: 'Choose the media later', run: () => insertScene('media', { at }) }]);
      } else item.run = () => insertScene(type, { at });
      return item;
    // Templates (openlive-signing-gallery.js) can add a design as a new page with a scene that shows it.
    }).concat(Studio.has && Studio.has('gallery.scene') ? [{ sep: true }, { label: 'From a template…', detail: 'A template becomes a new page and a scene that shows it',
      icon: 'file', disabled: dis, run: () => Studio.run('gallery.scene') }] : []);
  }
  function openAddMenu(anchor) { openMenu(anchor, addMenuItems(null), { className: 'sg-sc-add-menu' }); }

  /* ---- drag to reorder (pointer; 2 px accent insert bar, lifted card, edge auto-scroll) ---- */
  function onCardPointerDown(e) {
    if (e.button !== 0 || e.target.closest('.sg-sc-more,input')) return;
    const card = e.currentTarget, d = card.ownerDocument, w = d.defaultView || window;
    const p = S.press = { id: card.dataset.id, card, x0: e.clientX, y0: e.clientY, x: e.clientX, scroll0: S.scroller.scrollLeft, dragging: false, to: -1, raf: 0 };
    const move = ev => {
      p.x = ev.clientX;
      if (!p.dragging) {
        if (Math.hypot(ev.clientX - p.x0, ev.clientY - p.y0) < DRAG_START_PX) return;
        if (Studio.canEdit() !== true) return;
        p.dragging = true;
        card.classList.add('is-dragging');
        S.track.classList.add('is-reordering');
        try { card.setPointerCapture(ev.pointerId); } catch (err) { /* released */ }
        const tick = () => { if (!p.dragging) return; autoScroll(p); dragPaint(p); p.raf = w.requestAnimationFrame(tick); };
        p.raf = w.requestAnimationFrame(tick);
      }
      ev.preventDefault();
    };
    const end = ev => {
      d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', end); d.removeEventListener('pointercancel', end); d.removeEventListener('keydown', esc, true);
      if (!p.dragging) { S.press = null; return; }
      w.cancelAnimationFrame(p.raf);
      p.dragging = false;
      card.classList.remove('is-dragging'); card.style.transform = '';
      S.track.classList.remove('is-reordering');
      S.insertBar.hidden = true;
      S.suppressClick = true; setTimeout(() => { S.suppressClick = false; }, 0);
      S.press = null;
      if (ev && ev.type === 'pointerup' && p.to >= 0) moveScene(p.id, p.to);
    };
    const esc = ev => { if (ev.key === 'Escape' && p.dragging) { ev.preventDefault(); ev.stopPropagation(); p.to = -1; end(null); } };
    d.addEventListener('pointermove', move); d.addEventListener('pointerup', end); d.addEventListener('pointercancel', end); d.addEventListener('keydown', esc, true);
  }
  function autoScroll(p) {
    const s = S.scroller, r = s.getBoundingClientRect();
    let v = 0;
    if (p.x < r.left + AUTOSCROLL_EDGE) v = -Math.ceil((r.left + AUTOSCROLL_EDGE - p.x) / 3);
    else if (p.x > r.right - AUTOSCROLL_EDGE) v = Math.ceil((p.x - (r.right - AUTOSCROLL_EDGE)) / 3);
    if (v) { s.scrollLeft += U.clamp(v, -18, 18); S.userScrollAt = Date.now(); }
  }
  // Insert position among the other cards (index in the list without the dragged card).
  function insertIndexAt(clientX, skipId) {
    const others = [...S.list.children].filter(n => n.dataset.id !== skipId);
    let to = others.length;
    for (let n = 0; n < others.length; n++) { const r = others[n].getBoundingClientRect(); if (clientX < r.left + r.width / 2) { to = n; break; } }
    return { to, others };
  }
  function placeBar(to, others) {
    const s = S.scroller, sr = s.getBoundingClientRect();
    let x;
    if (!others.length) x = 8;
    else if (to >= others.length) { const r = others[others.length - 1].getBoundingClientRect(); x = r.right + 3; }
    else { const r = others[to].getBoundingClientRect(); x = r.left - 3; }
    S.insertBar.style.left = Math.round(x - sr.left + s.scrollLeft) + 'px';
    S.insertBar.hidden = false;
  }
  function dragPaint(p) {
    const dx = p.x - p.x0 + (S.scroller.scrollLeft - p.scroll0);
    p.card.style.transform = 'translate(' + Math.round(dx) + 'px,-3px)';
    const st = state(); if (!st) return;
    const { to, others } = insertIndexAt(p.x, p.id);
    const from = idxOf(st, p.id);
    p.to = to;
    if (to === from) { S.insertBar.hidden = true; return; }
    placeBar(to, others);
  }

  /* ---- drops on the strip: media from the Library, pages, or image and video files ---- */
  function dropItem(info) {
    const it = info.item;
    if (!it) return null;
    if (it.type === 'media') return { kind: 'media', id: it.mediaId || it.id };
    if (it.type === 'page') return { kind: 'page', id: it.pageId || it.id };
    return null;
  }
  function acceptDrop(info) {
    const can = Studio.canEdit();
    if (can !== true) return can;
    if (info.hasFiles) return true;
    const it = dropItem(info);
    if (!it) return info.item ? 'Scenes take images, video and pages.' : false;
    return true;
  }
  function dropLabel(info) {
    const it = dropItem(info);
    if (it && it.kind === 'page') return 'Drop to add a Signing scene for this page';
    return 'Drop to add a scene';
  }
  function dropIndex(ev) {
    const st = state();
    if (!ev || !st) return null;
    const { to, others } = insertIndexAt(ev.clientX, null);
    return others.length ? to : st.scenes.length;
  }
  async function onDrop(info, ev) {
    const st = state(); if (!st) return;
    const at = dropIndex(ev);
    const it = dropItem(info);
    if (it && it.kind === 'media') {
      if (!M.media(st, it.id)) { ctx.toast('That media item is no longer in the library.', { kind: 'warn' }); return; }
      return insertScene('media', { at, mediaId: it.id });
    }
    if (it && it.kind === 'page') {
      if (!M.page(st, it.id)) return;
      return insertScene('signing', { at, page: it.id });
    }
    const files = (info.files || []).filter(f => /^(image|video)\//.test(f.type));
    const other = (info.files || []).length - files.length;
    if (other) ctx.toast(other === 1 && !files.length ? 'Scenes take images and video. Import PDFs and PowerPoint in Library › Content.' : other + ' files were skipped. Scenes take images and video.', { kind: 'warn' });
    if (!files.length) return;
    const t = ctx.toast('Adding ' + (files.length === 1 ? files[0].name : files.length + ' files') + '…', { timeout: 60000 });
    const made = [];
    for (const f of files) {
      try {
        const rec = await Studio.uploadMedia(f, { name: f.name, kind: /^video\//.test(f.type) ? 'video' : 'image' });
        const now = state(); if (!now) break;
        made.push(makeScene(now, 'media', { mediaId: rec.id, media: rec }));
        // Keep generated names unique within this batch too.
        made[made.length - 1].name = uniqueName({ scenes: now.scenes.concat(made.slice(0, -1)) }, made[made.length - 1].name);
      } catch (err) { ctx.toast(err.message || String(err), { kind: 'error' }); }
    }
    t.close();
    if (made.length) insertScenes(made, at);
  }

  /* ================================================================ DOM: take block paint */
  function paintTake() {
    if (!S.takeBtn) return;
    const st = state(), pvw = st && S.pvw ? M.scene(st, S.pvw) : null, ts = takeState();
    S.pvwName.textContent = pvw ? labelOf(st, pvw) : 'No scene';
    S.pvwName.classList.toggle('is-empty', !pvw);
    S.pvwName.title = pvw ? labelOf(st, pvw) + ' · ' + typeLabel(st, pvw) : '';
    S.pvwMon.classList.toggle('is-empty', !pvw);
    S.pvwEmpty.hidden = !!pvw;
    S.pvwMon.setAttribute('aria-label', pvw ? 'Preview monitor: ' + labelOf(st, pvw) : 'Preview monitor: no scene');
    const fading = isFading();
    S.takeBtn.classList.toggle('on', ts.ok && !fading);
    S.takeBtn.classList.toggle('is-idle', !ts.ok && !fading);
    S.takeBtn.classList.toggle('is-fading', fading);
    // Never natively disabled: an unavailable TAKE stays focusable and says why in its label (DESIGN §19); is-idle
    // blocks the click (the click handler).
    S.takeBtn.disabled = false;
    S.takeBtn.setAttribute('aria-disabled', String(!ts.ok));
    if (!fading) S.takeSub.textContent = ts.ok ? 'Ctrl+Enter' : ts.short;
    S.takeBtn.title = ts.ok ? 'Put ' + labelOf(st, ts.scene) + ' on air (Ctrl+Enter)' : 'Take: ' + ts.reason;
    S.takeBtn.setAttribute('aria-label', ts.ok ? 'Take ' + labelOf(st, ts.scene) + ' on air' : 'Take, unavailable: ' + ts.reason);
    const n = st ? st.scenes.length : 0, i = idxOf(st, S.pvw);
    S.prevBtn.setDisabled(!n ? 'No scenes yet' : i === 0 ? 'PVW is the first scene' : false);
    S.nextBtn.setDisabled(!n ? 'No scenes yet' : i === n - 1 ? 'PVW is the last scene' : false);
    const can = Studio.canEdit();
    const editReason = !pvw ? 'Pick a scene first' : can === true ? false : can;
    S.transSeg.setValue(pvw ? (pvw.transition === 'cut' ? 'cut' : 'fade') : 'fade');
    S.transSeg.setDisabled(editReason);
    S.fadeNum.setValue(pvw ? (pvw.fade == null ? 0.8 : +pvw.fade) : 0.8);
    S.fadeNum.setDisabled(editReason || (pvw && pvw.transition === 'cut' ? 'Cut has no fade time' : false));
  }
  /* TAKE's fading state follows the programme's crossfade (DESIGN §12.3). */
  function startFading(sc) {
    const dur = sc && sc.transition !== 'cut' ? Math.max(0, +sc.fade || 0) : 0;
    if (!(dur > 0.05) || !S.takeBtn) { S.fadeDur = 0; paintTake(); return; }
    S.fadeT0 = performance.now(); S.fadeDur = dur;
    S.takeBtn.style.setProperty('--sg-sc-fade', dur + 's');
    const sweep = S.takeBtn.querySelector('.sg-sc-take-sweep');
    sweep.style.animation = 'none'; void sweep.offsetWidth; sweep.style.animation = '';
    paintTake();
    kickLoop();
  }
  function isFading() { return S.fadeDur > 0 && performance.now() - S.fadeT0 < S.fadeDur * 1000; }
  function paintFading() {
    if (!S.fadeDur) return;
    const left = S.fadeDur - (performance.now() - S.fadeT0) / 1000;
    if (left <= 0) { S.fadeDur = 0; paintTake(); return; }
    S.takeSub.textContent = fmtSec(Math.max(0.1, Math.ceil(left * 10) / 10));
  }

  /* ================================================================ DOM: programme area */
  function buildProgramme(host) {
    host.replaceChildren();
    const root = S.pgmRoot = ui.el('div', 'sg-sc-pgm is-standby');
    // The monitor is where F6 lands in the Programme area (data-sg-focus, focusable by script only), never Celebrate now.
    S.mon = ui.el('div', 'sg-sc-monitor', { 'data-preserve-typography': '', role: 'img', tabindex: '-1', 'data-sg-focus': '', 'aria-label': 'Programme output: standby', title: 'Programme: what the audience sees. Click to show its scene in the strip.' });
    S.standby = ui.el('div', 'sg-sc-standby', { text: 'Standby: take a scene to go on air.' });
    S.mon.append(S.standby);
    S.mon.addEventListener('click', () => { const st = state(); if (st && st.settings.scene) Studio.run('scenes.reveal', { scene: st.settings.scene }); });
    S.pgmPlate = ui.plate('pgm'); S.pgmPlate.classList.add('sg-sc-foot-plate');
    S.pgmName = ui.el('span', 'sg-sc-foot-name');
    S.pgmState = ui.el('span', 'sg-sc-foot-state', { hidden: true }, [ui.el('span', 'sg-sc-foot-dot'), ui.el('span', '', { text: 'Offline' })]);
    S.celebrateBtn = footButton(burstIcon(), 'Celebrate now', () => Studio.run('show.celebrate'));
    S.stopBtn = footButton(ui.icon('stop'), 'Stop celebration', () => stopCelebration());
    S.celebrateBtn.setAttribute('data-sg-onair', ''); S.stopBtn.setAttribute('data-sg-onair', '');
    S.hintBtn = footButton(ui.icon('help'), 'On screens through SHOWAVE', () => openHintPopover(S.hintBtn));
    S.hintBtn.setAttribute('aria-haspopup', 'dialog');
    S.res = ui.el('span', 'sg-sc-foot-res');
    const foot = ui.el('div', 'sg-sc-foot', null, [S.pgmPlate, S.pgmName, S.pgmState, ui.el('span', 'sg-sc-foot-spacer'),
      ui.el('span', 'sg-sc-foot-tools', { role: 'group', 'aria-label': 'Programme tools' }, [S.celebrateBtn, S.stopBtn, S.hintBtn]), S.res]);
    root.append(S.mon, foot);
    host.append(root);
  }
  function footButton(iconNode, label, onClick) {
    const b = ui.el('button', 'sg-sc-foot-btn', { type: 'button', title: label, 'aria-label': label }, iconNode);
    b.addEventListener('click', () => { if (!ui.isOff(b)) onClick(); });
    // Programme tools stay focusable while unavailable, with their reason (Celebrate now: "Take a scene first").
    b.setDisabled = r => ui.setSoftDisabled(b, r);
    return b;
  }
  function celebrationLeft(st) {
    const c = st && st.celebration, s = store();
    if (!c || !s || c.style === 'none') return 0;
    const secs = U.clamp(+((st.settings.celebration || {}).seconds) || 6, 1, 60);
    const left = (+c.at || 0) + secs * 1000 - s.now();
    return left > 0 && left <= secs * 1000 + 500 ? left : 0;
  }
  function celebrateReason(st) {
    if (!st) return 'Open or create a project first.';
    if (!online()) return 'Offline';
    const sc = M.liveScene(st);
    if (!sc) return 'Take a scene first';
    if (sc.type === 'black') return 'Black is on air. Celebrations do not show on black.';
    // A composed scene shows a celebration inside a Sign scene layer; without one there is nothing to play it.
    if (sc.type === 'composed') { const cm = composeApi(); if (!(cm && cm.showsCelebration && cm.showsCelebration(st, sc))) return 'This composed scene has no Sign scene layer to show a celebration.'; }
    if (sc.celebrate === false) return 'Celebrations are off for ' + labelOf(st, sc) + '. Turn them on in Inspector › Show › Scene.';
    if ((st.settings.celebration || {}).style === 'none') return 'The celebration style is None. Choose one in Inspector › Show › Celebration.';
    return true;
  }
  function paintPgm() {
    if (!S.pgmRoot) return;
    const st = state(), sc = st ? M.liveScene(st) : null, ok = online();
    S.pgmRoot.classList.toggle('is-standby', !sc);
    S.standby.hidden = !!sc || !st;
    S.pgmPlate.hidden = !sc;
    S.pgmPlate.textContent = 'PGM';
    S.pgmName.textContent = !st ? 'No project' : sc ? labelOf(st, sc) + (ctx.channel === 'rehearsal' ? ' · Rehearsal' : '') : 'Nothing on air' + (ctx.channel === 'rehearsal' ? ' · Rehearsal' : '');
    S.pgmName.classList.toggle('is-empty', !sc);
    S.pgmName.title = sc ? labelOf(st, sc) + ' · ' + typeLabel(st, sc) : '';
    S.pgmState.hidden = !st || ok;
    S.mon.setAttribute('aria-label', 'Programme output: ' + (sc ? labelOf(st, sc) : 'standby'));
    const o = st && st.settings.output;
    S.res.textContent = o ? o.w + ' × ' + o.h : '—';
    S.res.title = o ? 'Output resolution ' + o.w + ' × ' + o.h + ' px' : '';
    const cr = celebrateReason(st), left = celebrationLeft(st);
    S.celebrateBtn.setDisabled(cr === true ? false : cr);
    if (cr === true) S.celebrateBtn.title = 'Celebrate now: plays the ' + ((SS.CELEBRATIONS[(st.settings.celebration || {}).style] || {}).label || 'celebration').toLowerCase() + ' on the live output';
    S.stopBtn.setDisabled(!st ? 'Open or create a project first.' : !ok ? 'Offline' : left ? false : 'No celebration is playing');
    S.stopBtn.classList.toggle('is-live', !!left);
    S.celebrateBtn.classList.toggle('is-playing', !!left);
    if (left && !S.celebTimer) S.celebTimer = setInterval(() => { if (!celebrationLeft(state())) { clearInterval(S.celebTimer); S.celebTimer = 0; } paintPgm(); }, 500);
  }
  /* Stop celebration: clears the record and stops this workspace's monitors. SS.Programme does not react to
     celebration = null yet, so other outputs finish the animation that is playing; the toast says so. */
  async function stopCelebration() {
    const st = state(); if (!st) return;
    const secs = U.clamp(+((st.settings.celebration || {}).seconds) || 6, 1, 60);
    const r = await ctx.commit('Stop celebration', [OPS.set(['celebration'], null)], { live: true, undo: false, key: 'stop-celebration' });
    [S.pgmP, S.pvwP].forEach(stopProgrammeCelebration);
    if (!r.ok) return r;
    Studio.announce('Celebration stopped.');
    if (!(SS.Programme && SS.Programme.stopsCelebration === true)) ctx.toast('Celebration stopped here. Other outputs end it within ' + secs + ' s.');
    paintPgm();
    return r;
  }
  function stopProgrammeCelebration(p) {
    if (!p) return;
    if (typeof p.stopCelebration === 'function') { p.stopCelebration(); return; }
    // [scenes module shim] until SS.Programme offers stopCelebration(): end its running celebration directly.
    if (p.celeb && p.celeb.run && typeof p.celeb.run.stop === 'function') { p.celeb.run.stop(); p.celeb = null; p.dirty = true; }
  }

  /* ================================================================ programmes (SS.Programme, else a compose fallback) */
  /* [scenes module fallback] used only when openlive-signing-programme.js is not loaded: renders the base scene with
     SS.compose (no film, crossfade or celebration) so the monitors still show the right picture. */
  function MiniProgramme(opts) {
    this.store = opts.store; this.follow = opts.follow; this.sceneId = opts.scene || null;
    this.el = makeCanvas(opts.width || 320, opts.height || 180);
    this.el.setAttribute('data-preserve-typography', '');
    this.dirty = true; this.gen = 0;
    this.on = () => { this.dirty = true; };
    this.store.on('state', this.on).on('live', this.on);
  }
  MiniProgramme.prototype.setSize = function (w, h) { if (this.el.width !== w || this.el.height !== h) { this.el.width = w; this.el.height = h; this.dirty = true; } };
  MiniProgramme.prototype.render = function () {
    const st = this.store.state;
    if (!this.dirty || !st || this.busy) return false;
    this.dirty = false;
    const sc = this.follow === 'live' ? M.liveScene(st) : M.scene(st, this.sceneId), gen = ++this.gen, W = this.el.width, H = this.el.height;
    if (!sc) { const c = this.el.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); return true; }
    this.busy = true;
    sceneAssets(this.store, st, sc).then(a => {
      this.busy = false;
      if (gen !== this.gen || this.disposed) return;
      const g = drawScene(this.el, st, sc, a, W, H);
      if (st.session && sc.type === 'signing') {
        const ink = makeCanvas(W, H);
        C.renderSceneInk(ink.getContext('2d'), sized(st, W, H), sc, g, this.store.liveStrokes);
        this.el.getContext('2d').drawImage(ink, 0, 0);
      }
    });
    return true;
  };
  MiniProgramme.prototype.dispose = function () { this.disposed = true; this.store.off('state', this.on).off('live', this.on); };

  /* The share QR card exactly as the audience output draws it, scaled into a monitor or thumbnail. SS.Programme sizes
     the card in canvas pixels (128 px floor, and "beside the page" only with 128 px free), so on a 315 x 177 PGM
     monitor, a 108 x 61 PVW or a 142 x 80 card it covered the certificate while the 4K output placed it clear beside
     the page. Here the card is laid out at settings.output and drawn through a scale, so every monitor and thumbnail
     is a true miniature of the output (STUDIO.md: "a confidence monitor showing exactly what the audience sees"). */
  const SHADOW_KEYS = { shadowBlur: 1, shadowOffsetX: 1, shadowOffsetY: 1 };
  function scaledShadows(ctx, k) {
    // Canvas shadows ignore the transform; scale them with the card so its drop shadow stays in proportion.
    return new Proxy(ctx, {
      get(t, p) { const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; },
      set(t, p, v) { t[p] = SHADOW_KEYS[p] && typeof v === 'number' ? v * k : v; return true; }
    });
  }
  function drawQrAtOutput(ctx, g, sc, url, out) {
    const proto = SS.Programme && SS.Programme.prototype, draw = proto && proto.drawQr;
    if (typeof draw !== 'function' || !g) return;
    const ow = out && out.w > 0 ? out.w : g.w, k = g.w / ow;
    if (!(k > 0) || Math.abs(k - 1) < 1e-3) { draw.call(proto, ctx, g, sc, url); return; }
    const s = v => v / k, p = g.page;
    const gg = Object.assign({}, g, { w: ow, h: g.h / k, page: p ? Object.assign({}, p, { x: s(p.x), y: s(p.y), w: s(p.w), h: s(p.h) }) : p });
    ctx.save();
    ctx.scale(k, k);
    try { draw.call(proto, scaledShadows(ctx, k), gg, sc, url); } finally { ctx.restore(); }
  }
  function makeProgramme(opts) {
    if (SS.Programme) {
      const p = new SS.Programme(opts);
      // Monitors draw the card at the output's size (see drawQrAtOutput), never at the monitor's own pixel size.
      if (typeof p.drawQr === 'function') p.drawQr = (c2, g, sc, url) => { const st = state(); drawQrAtOutput(c2, g, sc, url, st && st.settings.output); };
      return p;
    }
    return new MiniProgramme(opts);
  }
  function programmeSize(box, st, dpr) {
    const o = st ? st.settings.output : { w: 1920, h: 1080 };
    const fit = contain(Math.max(1, box.w), Math.max(1, box.h), o.w / o.h);
    let W = Math.round(fit.w * dpr), H = Math.round(fit.h * dpr);
    if (W > o.w || H > o.h) { W = o.w; H = o.h; }
    return { css: fit, W: Math.max(1, W), H: Math.max(1, H) };
  }
  function placeCanvas(canvas, box, css) {
    canvas.style.width = css.w + 'px';
    canvas.style.height = css.h + 'px';
    canvas.style.left = Math.round((box.w - css.w) / 2) + 'px';
    canvas.style.top = Math.round((box.h - css.h) / 2) + 'px';
  }
  function sizeMonitors() {
    const st = state(), dpr = Math.min(3, winOf(S.mon).devicePixelRatio || 1);
    [[S.pgmP, S.mon, 'pgm'], [S.pvwP, S.pvwMon, 'pvw']].forEach(([p, box, k]) => {
      if (!p || !box) return;
      const b = { w: box.clientWidth, h: box.clientHeight };
      if (!b.w || !b.h) return;
      const sz = programmeSize(b, st, dpr), key = [b.w, b.h, sz.W, sz.H].join('x');
      placeCanvas(p.el, b, sz.css);
      if (S.sizes[k] !== key) { S.sizes[k] = key; p.setSize(sz.W, sz.H); }
    });
  }
  function rebuildPgmProgramme() {
    if (S.pgmP) { S.pgmP.dispose(); S.pgmP.el.remove(); S.pgmP = null; }
    S.sizes.pgm = '';
    const s = store();
    if (!s || !S.mon) return;
    const dpr = Math.min(3, winOf(S.mon).devicePixelRatio || 1);
    const sz = programmeSize({ w: S.mon.clientWidth || 320, h: S.mon.clientHeight || 180 }, s.state, dpr);
    // While SHOWAVE Broadcast runs the picture (a composed show, after its first take), this monitor is a copy of
    // Broadcast's Programme canvas, the audience picture. Otherwise Sign's own programme, as before.
    S.pgmKind = composePicture(s.state) ? 'broadcast' : 'sign';
    S.pgmP = S.pgmKind === 'broadcast' ? composeApi().programmeMonitor({ store: s, width: sz.W, height: sz.H })
      : makeProgramme({ store: s, follow: 'live', audio: false, advance: true, width: sz.W, height: sz.H });
    if (S.pgmP.overlay) S.mon.append(S.pgmP.overlay);
    S.pgmP.el.classList.add('sg-sc-mon-canvas');
    S.pgmP.el.setAttribute('aria-hidden', 'true');
    S.mon.prepend(S.pgmP.el);
    sizeMonitors();
    kickLoop();
  }
  function rebuildPvwProgramme() {
    if (S.pvwP) { S.pvwP.dispose(); S.pvwP.el.remove(); S.pvwP = null; }
    S.sizes.pvw = '';
    const s = store();
    if (!s || !S.pvwMon || !S.pvw) return;
    const dpr = Math.min(3, winOf(S.pvwMon).devicePixelRatio || 1);
    const sz = programmeSize({ w: S.pvwMon.clientWidth || 110, h: S.pvwMon.clientHeight || 61 }, s.state, dpr);
    // A composed scene in Preview is painted by SHOWAVE Broadcast through the bridge, only while this monitor shows.
    const pv = s.state && M.scene(s.state, S.pvw), cm = composeApi();
    S.pvwP = pv && pv.type === 'composed' && cm && cm.previewMonitor ? cm.previewMonitor({ store: s, scene: S.pvw, width: sz.W, height: sz.H, plain: true })
      : makeProgramme({ store: s, follow: 'scene', scene: S.pvw, audio: false, advance: false, width: sz.W, height: sz.H });
    S.pvwP.el.classList.add('sg-sc-mon-canvas');
    S.pvwP.el.setAttribute('aria-hidden', 'true');
    S.pvwMon.prepend(S.pvwP.el);
    S.pvwAt = 0;
    sizeMonitors();
    kickLoop();
  }

  /* ---- render loop: PGM at display rate, PVW at <= 15 fps, TAKE countdown ---- */
  function running() { return !!(ctx && Studio.active !== false && store()); }
  function kickLoop() {
    if (S.raf || !running()) return;
    const w = S.rafWin = winOf(S.mon);
    S.raf = w.requestAnimationFrame(frame);
  }
  function frame(t) {
    S.raf = 0;
    if (!running()) return;
    try {
      if (S.pgmP) S.pgmP.render(t);
      if (S.pvwP && t - S.pvwAt >= PVW_FRAME_MS) { S.pvwAt = t; S.pvwP.render(t); }
    } catch (e) { console.error('[Signing] programme monitor failed', e); }
    paintFading();
    kickLoop();
  }
  function stopLoop() { if (S.raf && S.rafWin) S.rafWin.cancelAnimationFrame(S.raf); S.raf = 0; }

  /* ================================================================ thumbnails */
  function mediaSig(st, id) { const m = id && M.media(st, id); return m ? m.id + ':' + m.file + ':' + m.kind + ':' + (m.thumb || '') : ''; }
  function pageSig(st, pageId, memo) {
    if (memo && pageId in memo) return memo[pageId];
    const s = st.settings;
    const signers = M.onPage(st, pageId).map(x => {
      const m = x.marker, g = x.signature;
      return [x.id, x.name, x.title, x.org, x.placeholder ? 1 : 0, m.cx, m.cy, m.h, m.aspect, x.ink || '', g ?(g.signedAt || 1) + ':' + (g.strokes || []).length + ':' + g.aspect : 0].join(',');
    }).join(';');
    const v = [JSON.stringify(M.page(st, pageId)), signers, s.darkness, s.ink, s.ownInk, s.captions, s.captionFont, s.fieldStyle].join('|');
    if (memo) memo[pageId] = v;
    return v;
  }
  function thumbKey(st, sc, W, H, memo) {
    // A composed scene's picture is Broadcast's: its key follows the compose module's stamp (about once a second).
    if (sc.type === 'composed') { const cm = composeApi(); let stamp = ''; try { stamp = cm && cm.thumbStamp ? cm.thumbStamp(st, sc) : ''; } catch (e) { stamp = ''; } return ['composed', W, H, sc.id, stamp].join('|'); }
    const s = st.settings, parts = [W, H, JSON.stringify(sc), JSON.stringify(st.doc)];
    if (sc.type === 'signing' || sc.type === 'showcase') { parts.push(pageSig(st, sc.page, memo)); if (sc.side) parts.push(mediaSig(st, sc.side.mediaId)); }
    if (sc.type === 'title') { parts.push(JSON.stringify(st.event), M.signedCount(st) + '/' + st.order.length); if (sc.card && sc.card.page) parts.push(pageSig(st, sc.card.page, memo)); }
    if (sc.type === 'media') parts.push(mediaSig(st, sc.mediaId));
    if (sc.type !== 'media' && sc.type !== 'black') parts.push(s.showQr ? 1 : 0, s.shareUrl || '');
    return parts.join('|');
  }
  function stillOf(s, mediaId) {
    const m = M.media(s.state, mediaId);
    if (!m) return Promise.resolve(null);
    if (m.kind === 'image') return SS.mediaImage(s, mediaId, true);
    if (m.thumb) return SS.image(SS.mediaSrc(s, mediaId, true)).catch(() => null);
    return Promise.resolve(null);
  }
  // Thumbnail assets (media thumbs are plenty at this size): {page, side, media, cover}.
  function sceneAssets(s, st, sc) {
    const out = { page: {}, side: null, media: null, cover: {}, layers: {} }, jobs = [];
    // Scene layers: their thumbnails are plenty at this size.
    C.sceneLayerMedia(sc).forEach(id => { if (!(id in out.layers)) { out.layers[id] = null; jobs.push(stillOf(s, id).then(i => { out.layers[id] = i; })); } });
    if (sc.type === 'signing' || sc.type === 'showcase') {
      if (sc.page) jobs.push(SS.pageAssets(s, sc.page, true).then(a => { out.page = a; }));
      if (sc.side && sc.side.kind !== 'none' && sc.side.mediaId) jobs.push(stillOf(s, sc.side.mediaId).then(i => { out.side = i; }));
    } else if (sc.type === 'title' && sc.card && sc.card.page) jobs.push(SS.pageAssets(s, sc.card.page, true).then(a => { out.cover = a; }));
    else if (sc.type === 'media' && sc.mediaId) jobs.push(stillOf(s, sc.mediaId).then(i => { out.media = i; }));
    return Promise.all(jobs).then(() => out, () => out);
  }
  /* One scene on a canvas of W x H, the same way SS.Programme composes its base (page canvas for the blur backdrop,
     the title card's book, the still's dim and the share QR). Returns the geometry. */
  function drawScene(canvas, st, sc, assets, W, H) {
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const c2 = canvas.getContext('2d'), sst = sized(st, W, H), g = C.sceneGeometry(sst, sc);
    c2.setTransform(1, 0, 0, 1, 0, 0);
    if (sc.type === 'composed') {
      // Painted by SHOWAVE Broadcast through the bridge; black until Broadcast holds the scene.
      const cm = composeApi();
      let done = false;
      try { done = !!(cm && cm.paintThumb && cm.paintThumb(canvas, st, sc)); } catch (e) { done = false; }
      if (!done) { c2.fillStyle = '#000'; c2.fillRect(0, 0, W, H); }
      return g;
    }
    let pageCanvas = null, cover = null;
    if ((sc.type === 'signing' || sc.type === 'showcase') && g.page) {
      pageCanvas = makeCanvas(g.page.w, g.page.h);
      C.renderSigned(pageCanvas.getContext('2d'), st, sc.page, { x: 0, y: 0, w: pageCanvas.width, h: pageCanvas.height }, assets.page || {});
    }
    if (sc.type === 'title' && sc.card && sc.card.page && M.page(st, sc.card.page)) {
      const a = M.docAspect(st, sc.card.page), long = Math.max(160, Math.round(Math.max(W, H) * 0.9));   // its own shape (sign-page-sizes)
      cover = makeCanvas(a >= 1 ? long : long * a, a >= 1 ? long / a : long);
      C.renderSigned(cover.getContext('2d'), st, sc.card.page, { x: 0, y: 0, w: cover.width, h: cover.height }, assets.cover || {});
    }
    C.renderScene(c2, sst, sc, g, { page: assets.page || {}, side: assets.side, media: assets.media, cover, layers: assets.layers || {} }, { pageCanvas, dimMedia: true });
    if (sc.type !== 'media' && sc.type !== 'black' && st.settings.showQr && st.settings.shareUrl && SS.Programme && typeof SS.Programme.prototype.drawQr === 'function') {
      try { drawQrAtOutput(c2, g, sc, st.settings.shareUrl, st.settings.output); } catch (e) { /* the QR is decoration in a thumbnail */ }
    }
    return g;
  }
  function thumbSize(st) {
    const o = st.settings.output, dpr = Math.min(2, winOf(S.list).devicePixelRatio || 1);
    const css = contain(THUMB.w, THUMB.h, o.w / o.h);
    return { css, W: Math.round(css.w * dpr), H: Math.round(css.h * dpr) };
  }
  function scheduleThumbs(now) {
    if (S.thumbTimer) return;
    const wait = now ? 0 : Math.max(0, THUMB_THROTTLE_MS - (Date.now() - S.thumbLast));
    S.thumbTimer = setTimeout(runThumbs, wait);
  }
  function runThumbs() {
    S.thumbTimer = 0; S.thumbLast = Date.now();
    const st = state(), s = store();
    if (!st || !s || !running()) return;
    const size = thumbSize(st), memo = {};
    st.scenes.forEach(sc => {
      const rec = S.cards.get(sc.id);
      if (!rec || !rec.visible) return;
      const key = thumbKey(st, sc, size.W, size.H, memo);
      if (key === rec.key) return;
      const token = rec.token = {};
      sceneAssets(s, st, sc).then(a => {
        if (rec.token !== token || store() !== s) return;
        const now = state();
        const live = now && M.scene(now, sc.id);
        if (!live) return;
        placeCanvas(rec.canvas, THUMB, size.css);
        try { rec.g = drawScene(rec.canvas, now, live, a, size.W, size.H); rec.key = key; rec.size = size; }
        catch (e) { console.error('[Signing] scene thumbnail failed', e); }
        if (rec.ink) paintInk(rec, now);
      });
    });
  }
  /* Live ink on the PGM and PVW cards while someone signs (4 fps, DESIGN §12.1). */
  function inkTargets(st) {
    if (!st || !st.session) return [];
    return [st.settings.scene, S.pvw].filter((id, n, a) => id && a.indexOf(id) === n).map(id => {
      const sc = M.scene(st, id), rec = S.cards.get(id);
      return sc && rec && sc.type === 'signing' && rec.visible && rec.size ? { sc, rec } : null;
    }).filter(Boolean);
  }
  function paintInk(rec, st) {
    const sc = M.scene(st, rec.id);
    if (!sc || !rec.size || !st.session || sc.type !== 'signing') { if (rec.ink) { rec.ink.remove(); rec.ink = null; } return; }
    if (!rec.ink) { rec.ink = ui.el('canvas', 'sg-sc-thumb-ink', { 'data-preserve-typography': '', 'aria-hidden': 'true' }); rec.canvas.after(rec.ink); }
    const { W, H, css } = rec.size;
    if (rec.ink.width !== W || rec.ink.height !== H) { rec.ink.width = W; rec.ink.height = H; }
    placeCanvas(rec.ink, THUMB, css);
    const sst = sized(st, W, H);
    C.renderSceneInk(rec.ink.getContext('2d'), sst, sc, C.sceneGeometry(sst, sc), store().liveStrokes);
  }
  function inkTick() {
    const st = state();
    const targets = inkTargets(st), want = new Set(targets.map(t => t.rec.id));
    targets.forEach(t => paintInk(t.rec, st));
    S.cards.forEach(rec => { if (rec.ink && !want.has(rec.id)) { rec.ink.remove(); rec.ink = null; } });
    if (!targets.length && !(st && st.session)) { clearInterval(S.inkTimer); S.inkTimer = 0; }
  }
  function syncInkTimer() {
    const st = state();
    if (st && st.session && running()) { if (!S.inkTimer) S.inkTimer = setInterval(inkTick, INK_MS); }
    else if (S.inkTimer) { clearInterval(S.inkTimer); S.inkTimer = 0; inkTick(); }
  }

  /* ================================================================ store binding */
  function bindStore() {
    const s = store();
    if (s === S.store) return;
    S.store = s;
    S.pvw = null; S.pvwIndex = -1; S.prevPgm = undefined; S.pendingArm = null; S.fadeDur = 0; S.roving = null;
    S.cards.forEach(rec => { rec.key = ''; rec.sig = ''; });
    rebuildPvwProgramme();
    rebuildPgmProgramme();
  }
  function onPgmChange(st, meta) {
    const pgm = st.settings.scene || null;
    if (S.prevPgm === undefined || meta.hello || meta.resync || meta.mount) {
      const first = S.prevPgm === undefined;
      S.prevPgm = pgm;
      if (first) revealOnAir(false);          // opening a project shows what is on air
      return;
    }
    if (pgm === S.prevPgm) return;
    S.prevPgm = pgm;
    const sc = pgm && M.scene(st, pgm);
    startFading(sc);
    if (!meta.own && !meta.full) {
      const who = deviceName(meta.client);
      const label = String(meta.label || '');
      if (/^Film ended/.test(label)) ctx.toast('Film ended. On air: ' + (sc ? labelOf(st, sc) : 'nothing'));
      else if (sc) ctx.toast('Taken on ' + who + ': ' + labelOf(st, sc));
      else ctx.toast('Programme cleared on ' + who + '.');
      if (sc) Studio.announce('On air: ' + labelOf(st, sc));
    }
    revealOnAir(false);
  }

  /* ================================================================ module lifecycle */
  function mount(c) {
    ctx = c; ui = c.ui;
    buildStrip(c.region('scenes'));
    buildProgramme(c.region('programme'));
    const w = winOf(S.strip);
    if (w.IntersectionObserver) {
      S.io = new w.IntersectionObserver(entries => {
        let any = false;
        entries.forEach(en => { const rec = S.cards.get(en.target.dataset.id); if (rec) { rec.visible = en.isIntersecting; any = any || en.isIntersecting; } });
        if (any) scheduleThumbs(true);
      }, { root: S.scroller, rootMargin: '0px 160px 0px 160px' });
    }
    if (w.ResizeObserver) {
      S.ro = new w.ResizeObserver(() => { sizeMonitors(); paintFades(); });
      [S.mon, S.pvwMon, S.scroller].forEach(n => S.ro.observe(n));
    }
    c.on('project', () => { bindStore(); paintAll(); });
    c.on('channel', () => { bindStore(); paintAll(); });
    c.on('status', () => { paintTake(); paintPgm(); paintCards(); });
    c.on('prefs', () => paintTake());
    c.on('presence', () => paintTake());
    c.on('live', () => { if (!S.inkTimer) syncInkTimer(); });
    c.on('resize', () => { sizeMonitors(); paintFades(); });
    // The compose module says when Broadcast's pictures or its link changed: thumbnails, TAKE and the monitors follow.
    c.on('compose', d => {
      const st = state();
      if (d && d.thumbs) { scheduleThumbs(); return; }
      if (st && S.pgmP && (composePicture(st) ? 'broadcast' : 'sign') !== S.pgmKind) rebuildPgmProgramme();
      paintCards(); paintTake(); paintPgm(); scheduleThumbs();
    });
    c.on('refused', info => {
      const st = state(); if (!st || !info || !info.ops) return;
      info.ops.forEach(op => {
        if (!op.path || op.path[0] !== 'scenes') return;
        const sc = op.path.length > 1 ? st.scenes[+op.path[1]] : M.liveScene(st), rec = sc && S.cards.get(sc.id);
        if (rec) ui.shake(rec.el);
        if (sc && sc.id === S.pvw) ui.shake(S.transSeg.parentElement);
      });
    });

    // Commands (STUDIO-API §9). Menus, the toolbar band and the global keys reach the scenes through these.
    c.command('show.take', { label: 'Take', run: () => take(S.pvw), enabled: () => { const t = takeState(); return t.ok ? true : t.reason; } });
    c.command('show.takeNext', { label: 'Take next scene', run: () => takeNext(), enabled: () => {
      const st = state(); if (!online()) return 'Offline';
      const i = idxOf(st, st.settings.scene); return st.scenes[i + 1] ? true : st.scenes.length ? 'No next scene' : 'Add a scene first';
    } });
    c.command('show.fadeToBlack', { label: 'Fade to black', run: () => fadeToBlack(), enabled: () => online() ? true : 'Offline' });
    c.command('show.pvwNext', { label: 'Next PVW', run: () => stepPvw(1), enabled: () => { const st = state(), i = idxOf(st, S.pvw); return !st.scenes.length ? 'No scenes yet' : i >= st.scenes.length - 1 ? 'PVW is the last scene' : true; } });
    c.command('show.pvwPrev', { label: 'Previous PVW', run: () => stepPvw(-1), enabled: () => { const st = state(), i = idxOf(st, S.pvw); return !st.scenes.length ? 'No scenes yet' : i === 0 ? 'PVW is the first scene' : true; } });
    c.command('show.pvwIndex', { label: 'Arm scene into PVW', run: n => { const sc = state().scenes[(+n || 1) - 1]; if (sc) armPvw(sc.id, { reveal: true }); },
      enabled: n => state().scenes.length >= (+n || 1) ? true : 'There is no scene ' + (+n || 1) });
    c.command('insert.scene', { label: 'Scene', run: type => insertScene(SS.SCENE_TYPES[type] ? type : 'signing'), enabled: () => Studio.canEdit() });
    c.command('scenes.reveal', { run: a => { const id = (a && (a.scene || a.id)) || (state() && state().settings.scene); if (id) revealCard(id, { flash: true, force: true }); } });
    c.command('show.stopCelebration', { label: 'Stop celebration', run: () => stopCelebration(), enabled: () => {
      const st = state(); return !online() ? 'Offline' : celebrationLeft(st) ? true : 'No celebration is playing';
    } });

    bindStore();
    kickLoop();
  }
  function paintAll() {
    paintHint(); paintCards(); paintTake(); paintPgm(); sizeMonitors();
  }
  function update(st, meta) {
    meta = meta || {};
    if (!ctx) return;
    bindStore();
    if (!st) { paintAll(); syncInkTimer(); return; }
    const root = meta.ops && meta.ops.some(op => !op.path || !op.path.length);
    const full = meta.full || root;
    // Ink strokes and live-only changes skip the card and thumbnail work (STUDIO-API §1).
    const onlyLive = !full && meta.ops && meta.ops.every(op => op.path && (op.path[0] === 'session' || op.path[0] === 'celebration' || op.path[0] === 'cue'));
    const pvwFixed = repairPvw(st);
    if (S.pgmP && (composePicture(st) ? 'broadcast' : 'sign') !== S.pgmKind) rebuildPgmProgramme();
    if (pvwFixed || meta.mount || meta.hello) { rebuildPvwProgramme(); ctx.emit('pvw', { sceneId: S.pvw }); }
    if (!onlyLive) { paintHint(); paintCards(); scheduleThumbs(); if (meta.ops && meta.ops.some(op => op.path && op.path[0] === 'settings' && op.path[1] === 'output')) { S.sizes.pgm = S.sizes.pvw = ''; sizeMonitors(); } }
    onPgmChange(st, Object.assign({}, meta, { full }));
    applyPendingArm();
    paintTake(); paintPgm();
    if (full) sizeMonitors();
    syncInkTimer();
    kickLoop();
  }
  function select(sel, source) {
    if (!sel || source === 'scenes' || sel.kind !== 'scene' || !sel.id || sel.id === S.pvw) return;
    armPvw(sel.id, { reveal: true });
  }
  function visibility(active) {
    if (active) { kickLoop(); syncInkTimer(); scheduleThumbs(true); } else { stopLoop(); if (S.inkTimer) { clearInterval(S.inkTimer); S.inkTimer = 0; } }
  }
  function dispose() {
    stopLoop();
    clearTimeout(S.thumbTimer); clearInterval(S.inkTimer); clearInterval(S.celebTimer);
    S.thumbTimer = S.inkTimer = S.celebTimer = 0;
    if (S.io) S.io.disconnect();
    if (S.ro) S.ro.disconnect();
    if (S.dropOff) S.dropOff();
    if (S.releaseHeld) docOf().removeEventListener('pointerup', S.releaseHeld);
    [S.pgmP, S.pvwP].forEach(p => { if (p) { p.dispose(); p.el.remove(); } });
    S.pgmP = S.pvwP = null; S.store = null;
    S.cards.clear();
    ctx = null;
  }

  Studio.register('scenes', {
    mount, update, select, visibility, dispose,
    /* [scenes module addition] per-operator PVW for other modules: Studio.module('scenes').pvw() -> scene id | null,
       Studio.module('scenes').armPvw(id). The 'pvw' event ({sceneId}) announces every change. */
    pvw: () => S.pvw,
    armPvw: id => armPvw(id, { reveal: true }),
    /* [Show layout addition] the monitors' compositor for openlive-signing-live.js (Preview and the Scenes list):
       makeProgramme(opts) -> SS.Programme (or the fallback) with the QR drawn at the output's size,
       programmeSize(box, state, dpr) -> {css, W, H}, thumb.draw / thumb.assets / thumb.key as the strip's cards use them. */
    makeProgramme: opts => makeProgramme(opts),
    programmeSize: (box, st, dpr) => programmeSize(box, st, dpr),
    thumb: { draw: drawScene, assets: sceneAssets, key: thumbKey },
    // What a scene needs before it can show properly ('' when ready): the same check as the strip's warning triangle.
    problem: (st, sc) => (st && sc ? sceneProblem(st, sc) : '')
  });
})();
