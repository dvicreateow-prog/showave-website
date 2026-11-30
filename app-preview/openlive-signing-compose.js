/* SHOWAVE Sign: composed scenes (compose module, STUDIO-API.md module contract; design in COMPOSE.md).

   A composed scene is a real SHOWAVE Broadcast scene: layers of Broadcast sources (camera, film, image, text, colour,
   the Sign scene), painted by Broadcast's compositor. This module is Sign's side of it and holds no compositor:

     record        scenes[i].type 'composed' with compose {v, rev, scene, bind}, and settings.compose {v, mode, sources}.
                   compose.scene is exactly Broadcast's scene-settings export; compose.bind names the project source of
                   each placement; settings.compose.sources is the project's source table.
     materialise   Broadcast forgets its scenes when the app closes; they are rebuilt from the record through the bridge
                   (openlive-signing-bridge.js, in Broadcast's frame). Never changes Programme.
     write-back    every Broadcast save reaches this frame as a storage event; changed scenes are written into the record
                   (rev + 1, with the old rev as the precondition), never on the design undo stack.
     take          in a composed show Broadcast is the one switcher: TAKE runs Broadcast's own take with the scene's Cut or
                   Fade, and the Linked Take records Broadcast's Programme in the record (settings.scene and a cue marked
                   via: 'broadcast'). A ready-made scene is taken through a wrapper: a Broadcast scene that holds it as one
                   full-frame Sign scene layer. A take made in Broadcast is recorded the same way.
     pictures      Preview is Broadcast's own paint of the scene (renderSceneMonitor) into a Sign canvas, only while it is
                   on screen; the Programme monitor is a copy of Broadcast's Programme canvas, made on a new frame only.

   A project is a composed show while it holds a composed scene. A project with ready-made scenes only never reaches
   Broadcast through this file. Nothing here rasterises the DOM or reads pixels back, and every loop stops while the
   workspace is hidden. */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;            // engine missing: the core already shows the error
  const SS = window.ShowaveSigning;
  const U = SS.util, M = SS.model, OPS = SS.ops;

  const STUDIO_KEY = 'openlive.studio.v1';
  const WRITEBACK_MS = 400, PVW_POLL_MS = 250, THUMB_MS = 1000, WATCH_MS = 1000, MAX_FADE_MS = 5000;
  const MAX_COMPOSE_BYTES = 256 * 1024;
  const RASTER = { w: 1920, h: 1080 };
  const CONFLICT_TAKE = 'Programme changed on another screen. Check it, then take again.';
  const TEXT = {
    off: "Sign’s Studio isn't open yet.",
    starting: 'Preparing the picture…',
    alone: 'Composed scenes need Sign’s Studio. Open Sign inside SHOWAVE.',
    failed: 'Sign’s Studio could not start its compose controls. Choose Sign scenes, then Studio again.'
  };

  let ctx = null, ui = null;
  const X = {
    synced: {},          // scene key -> compose.rev this window last built from or wrote
    inflight: {},        // scene key -> the rev a write-back in flight was made from (the record still shows it)
    prints: {},          // scene key -> the bridge's fingerprint of the version the record holds (absent: ask for a whole export)
    names: {},           // scene key -> the name last known to be the same in Sign and in Broadcast
    notes: {},           // scene key -> what its sources still need (from the last build)
    health: {},          // scene key -> {at, issues} read from Broadcast at most once a second
    painted: {},         // scene key -> Broadcast painted its last thumbnail
    defs: {},            // source key -> a definition added here that the record does not hold yet
    building: null, buildAgain: false,
    wbTimer: 0, wbBusy: false, wbAgain: false, tooBig: {},
    watchTimer: 0, pvwTimer: 0, thumbTimer: 0, pvwPush: 0, stamp: 0,
    linkState: 'none', subscribed: null, onProgramme: null, onTransition: null,
    programme: null, transition: 'idle',
    bcPvwSeen: undefined, bcPvwSet: undefined,
    taking: false, linking: null, linkAgain: false, starting: null,
    monitors: new Set(), toldFade: false, toldSession: {},
    mirrored: {}         // scene key -> a wrapper made only to list the scene in the Broadcast Studio view
  };

  /* ================================================================ helpers */
  const state = () => (ctx && ctx.state) || null;
  const store = () => (ctx && ctx.store) || null;
  const online = () => !!(store() && store().status && store().status.ok);
  const scenesApi = () => Studio.module('scenes');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const local = v => (v == null || typeof v !== 'object') ? v : JSON.parse(JSON.stringify(v));   // a copy made in this frame
  const isComposed = sc => !!sc && sc.type === 'composed';
  function nameOf(sc) { return (sc && (sc.name || (SS.SCENE_TYPES[sc.type] || {}).label)) || 'Scene'; }
  function labelOf(st, sc) { return sc ? ui.sceneLabel(st, sc) : ''; }
  function prefix() { return ctx && ctx.project ? ctx.project.id + '|' + ctx.channel + '|' : ''; }
  function keyOf(sceneId) { return prefix() + sceneId; }
  function sceneIdOf(key) { const p = prefix(); return key && p && key.indexOf(p) === 0 ? key.slice(p.length) : null; }
  function uniqueName(st, base) {
    const names = new Set(st.scenes.map(s => (s.name || '').trim().toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let n = 2; n < 10000; n++) { const t = base + ' ' + n; if (!names.has(t.toLowerCase())) return t; }
    return base;
  }
  /* The operator runs Show from the Broadcast Studio view (openlive-signing-bcstudio.js): the view they chose ... */
  function studioView() { const m = Studio.module('bcstudio'); try { return !!(m && typeof m.view === 'function' && m.view() === 'broadcast'); } catch (e) { return false; } }
  /* ... and whether the Studio is on screen now, in place of Sign's own Show panels. */
  const covered = () => !!(Studio.root && Studio.root.dataset.sgStudio);
  /* A composed show: the project holds a composed scene, or the operator runs Show from the Broadcast Studio view.
     Broadcast is then the one switcher. In that view every scene of the project is listed in Broadcast (build), and a
     take made there is recorded here as the scene on air (Linked Take), as in any composed show. */
  function isShow(st) { return !!(st && Array.isArray(st.scenes) && (st.scenes.some(isComposed) || (st.scenes.length > 0 && studioView()))); }
  /* The audience picture is Broadcast's Programme: the live scene was taken through Broadcast (the Linked Take marks its
     cue). Until the first such take the audience keeps Sign's own picture, so adding a composed scene changes nothing
     on air. */
  function pictureIsBroadcast(st) {
    const c = st && st.cue;
    return !!(st && isShow(st) && c && c.via === 'broadcast' && (c.scene || null) === (st.settings.scene || null));
  }
  function tableOf(st) { const c = st && st.settings && st.settings.compose; return c && c.sources && typeof c.sources === 'object' ? c.sources : {}; }
  function revOf(sc) { const r = sc && sc.compose && sc.compose.rev; return typeof r === 'number' ? r : null; }

  /* ================================================================ the bridge (SHOWAVE Broadcast's frame) */
  // Sign's own Studio answers for 'broadcast' (openlive-signing-ownstudio.js, sign-own-studio-2026-11-22); the rest is the SHOWAVE window's.
  function hostOf() { try { const own = window.ShowaveSigning && window.ShowaveSigning.ownStudio ? window.ShowaveSigning.ownStudio.host() : null; if (own) return own; return window.parent && window.parent !== window ? window.parent.OpenLiveWorkspaceHost || null : null; } catch (e) { return null; } }
  function broadcastWindow() {
    try { const h = hostOf(), f = h && h.getFrame ? h.getFrame('broadcast') : null; return f && f.contentWindow ? f.contentWindow : null; } catch (e) { return null; }
  }
  /* -> {state: 'ready' | 'starting' | 'off' | 'failed' | 'alone', text, bridge?} */
  function link() {
    const h = hostOf();
    if (!h || typeof h.getFrame !== 'function') return { state: 'alone', text: TEXT.alone };
    const w = broadcastWindow();
    // Not made yet: where SHOWAVE can start it in the background, Sign does so by itself (watch), so the picture is
    // being prepared; Start Broadcast is offered only where it cannot, or when that start did not work.
    if (!w) return typeof h.preload === 'function' && X.autoFailedFor !== prefix() ? { state: 'off', auto: true, text: TEXT.starting } : { state: 'off', text: TEXT.off };
    let b = null, s = null;
    try { b = w.OpenLiveSignBridge; if (b && b.version !== 1) b = null; } catch (e) { b = null; }
    if (!b) {
      // Broadcast is up but offers no bridge: another SHOWAVE version.
      let up = false; try { up = !!(w.OpenLiveStudio && w.OpenLiveStudio.running); } catch (e) { up = false; }
      return up ? { state: 'failed', text: TEXT.failed } : { state: 'starting', text: TEXT.starting };
    }
    try { s = b.status(); } catch (e) { s = null; }
    if (s && s.ready) return { state: 'ready', text: '', bridge: b };
    if (s && s.failed) return { state: 'failed', text: s.message || TEXT.failed };
    return { state: 'starting', text: TEXT.starting };
  }
  function bridge() { const l = link(); return l.state === 'ready' ? l.bridge : null; }
  /* For the paint loops: the link is looked up at most four times a second. */
  let linkAt = 0, linkKept = null;
  function linkSoon() {
    const now = performance.now();
    if (!linkKept || now - linkAt > 250) { linkKept = link(); linkAt = now; }
    return linkKept;
  }
  /* Starts Broadcast when it has not been opened in this app session. With the host's preload it starts in the
     background (its frame stays hidden, nothing switches); an older host makes a workspace only when it is shown, so
     then this switches to Broadcast and comes back once its Studio is up. o.quiet: started by Sign itself (no toasts). */
  function startBroadcast(o) {
    o = o || {};
    const h = hostOf();
    if (!h || typeof h.activate !== 'function') { if (!o.quiet) ctx.toast(TEXT.alone, { kind: 'warn' }); return Promise.resolve(false); }
    if (X.starting) return X.starting;
    const quietly = typeof h.preload === 'function';
    if (!o.quiet) Studio.announce('Opening Sign’s Studio.');
    X.starting = (async () => {
      let ok = false;
      try {
        if (quietly) await h.preload('broadcast'); else await h.activate('broadcast');
        for (let t0 = Date.now(); Date.now() - t0 < 45000;) {
          const l = link();
          if (l.state === 'ready') { ok = true; break; }
          if (l.state === 'failed' || l.state === 'alone') break;
          await sleep(150);
        }
      } catch (e) { if (!o.quiet) ctx.toast(e && e.message ? e.message : String(e), { kind: 'error' }); }
      if (!quietly) { try { await h.activate('signing'); } catch (e) { /* the operator stays in Broadcast */ } }
      X.starting = null;
      const l = link();
      if (!ok && !o.quiet) ctx.toast(l.state === 'failed' ? l.text : 'Sign’s Studio did not open. Choose Sign scenes, then Studio again.', { kind: 'warn' });
      if (!ok && o.quiet) X.autoFailedFor = prefix();      // the note then offers Start Broadcast
      watch();
      return ok;
    })();
    return X.starting;
  }
  /* The operator is told what Broadcast needs, with the one action that helps. */
  function tellLink(l) {
    l = l || link();
    if (l.state === 'ready') return;
    const action = l.state === 'off' ? { label: 'Open Studio', run: () => startBroadcast() } : null;
    ctx.toast(l.text, action ? { kind: 'warn', action } : { kind: 'warn' });
  }

  /* ================================================================ definitions for the bridge */
  function fileNameOf(m) {
    const n = String(m.name || ''), f = String(m.file || '');
    return /\.[A-Za-z0-9]{2,5}$/.test(n) ? n : (n ? n + (f.match(/\.[A-Za-z0-9]{2,5}$/) || [''])[0] : f) || 'media';
  }
  /* A project source as the bridge needs it: @self and @current become this project and the channel being run, and
     project media gets the address of its copy in the Sign service on this computer. */
  function resolveSource(st, src) {
    const out = { type: src.type, label: src.label, config: U.clone(src.config || {}) };
    if (src.type === 'signing') {
      if (!out.config.project || out.config.project === '@self') out.config.project = ctx.project.id;
      if (!out.config.channel || out.config.channel === '@current') out.config.channel = ctx.channel;
    }
    if (src.media) {
      const m = M.media(st, src.media);
      if (m) out.file = { url: SS.mediaUrl(ctx.project.id, m.file), name: fileNameOf(m), mime: m.mime || '' };
    }
    if (src.match) out.match = U.clone(src.match);
    return out;
  }
  /* A definition that came from Broadcast, as the record keeps it (this project and channel become tokens). */
  function tokenise(def) {
    const out = U.clone(def);
    if (out && out.type === 'signing' && out.config) {
      if (out.config.project === ctx.project.id) out.config.project = '@self';
      if (out.config.channel === ctx.channel) out.config.channel = '@current';
    }
    return out;
  }
  function sceneDef(st, sc) {
    const c = sc.compose || {}, scene = U.clone(c.scene && typeof c.scene === 'object' ? c.scene : { layout: 'free', sourceWorkflow: 'obs', slots: [] });
    scene.name = String(sc.name || 'Scene').slice(0, 80);
    const bind = Array.isArray(c.bind) ? c.bind.slice() : [], table = tableOf(st), sources = {};
    bind.forEach(k => {
      if (!k || sources[k]) return;
      const src = table[k] || X.defs[k];
      if (src) sources[k] = resolveSource(st, src);
    });
    return { scene, bind, sources };
  }
  /* A ready-made scene in a composed show: one full-frame Sign scene layer that shows that scene (a black scene needs
     no layer at all). The layer names the scene, never "follow the live scene": a composed show cannot contain itself. */
  function wrapperDef(st, sc) {
    const name = String(nameOf(sc)).slice(0, 80);
    if (sc.type === 'black') return { scene: { name, layout: 'free', sourceWorkflow: 'obs', slots: [] }, bind: [], sources: {} };
    const k = 'w.' + sc.id, label = ('Sign · ' + name).slice(0, 120);
    return { scene: { name, layout: 'free', sourceWorkflow: 'obs', slots: [{ transform: { x: 0, y: 0, w: 1, h: 1, rotation: 0 }, label }], freeOrder: ['source:0'] },
      bind: [k], sources: { [k]: { type: 'signing', label, config: { project: ctx.project.id, channel: ctx.channel, follow: 'scene', scene: sc.id } } } };
  }
  /* The Broadcast scenes of this project and channel that exist now: {scene key: Broadcast scene id}. */
  function linkedScenes(b) { const r = local(b.links(prefix())); return r && r.ok ? r.links.scenes : {}; }
  function linkedId(b, key) { return linkedScenes(b)[key] || null; }
  /* The record's layers and Broadcast's are the same version (a write-back in flight counts: its echo is on the way). */
  function inSync(key, sc) {
    const r = revOf(sc);
    return X.synced[key] !== undefined && (X.synced[key] === r || (X.inflight[key] !== undefined && X.inflight[key] === r));
  }
  function noteFrom(r) { return (r.slots || []).filter(s => s.key && !s.ok).map(s => s.why).filter(Boolean); }
  /* The Broadcast scene of a Sign scene, made when this session has none: -> {ok, key, message}. */
  async function ensure(st, sc) {
    const l = link();
    if (l.state !== 'ready') return { ok: false, message: l.text, link: l.state };
    const b = l.bridge, key = keyOf(sc.id), have = linkedId(b, key), composed = isComposed(sc);
    if (have && (!composed || X.synced[key] === undefined || inSync(key, sc))) {
      // First sight in this window: Broadcast's copy is this session's working copy, and a whole write-back brings the
      // record level with it.
      if (composed && X.synced[key] === undefined) {
        // Pictures kept with the project that Broadcast's own copy lost (a restart) come back from the project's copy first,
        // so the write-back below keeps them (sign-keep-pictures-2026-11-30).
        try { await restoreKept(b, key, st, sc); } catch (e) { /* the next look tries again */ }
        X.synced[key] = revOf(sc); X.names[key] = sc.name; delete X.prints[key]; queueWriteBack(50);
      }
      return { ok: true, key };
    }
    const r = local(await b.materialise(key, composed ? sceneDef(st, sc) : wrapperDef(st, sc), { replace: !!have }));
    if (!r || !r.ok) return { ok: false, message: (r && r.message) || 'Broadcast could not build this scene.' };
    X.names[key] = sc.name;
    if (composed) { X.synced[key] = revOf(sc); X.notes[key] = noteFrom(r); delete X.health[key]; delete X.prints[key]; }
    return { ok: true, key, created: !!r.created };
  }

  /* ================================================================ materialise: the open project's composed scenes */
  function build() {
    if (X.building) { X.buildAgain = true; return X.building; }
    X.building = (async () => {
      await null;   // one turn later, so X.building is set before this body can end (see linkProgramme too)
      try {
        do {
          X.buildAgain = false;
          const st = state(), b = bridge();
          if (!st || !b || !isShow(st)) break;
          // In the Broadcast Studio view every scene of the project is listed in Broadcast, in the project's order: a
          // ready-made scene as its wrapper (one full-frame Sign scene layer), made once and then left as it is.
          const all = studioView();
          for (const sc of st.scenes.filter(x => all || isComposed(x))) {
            const now = state(), cur = now && M.scene(now, sc.id);
            if (!cur || !bridge()) continue;
            const key = keyOf(cur.id), composed = isComposed(cur);
            if (linkedId(b, key) && (!composed || inSync(key, cur))) continue;
            const e = await ensure(now, cur);
            if (!e.ok) X.notes[key] = [e.message];
            else if (!composed && e.created) X.mirrored[key] = true;
          }
          await adoptUnlinked(b);
          retire();
          const nowSt = state(), nowB = bridge();
          if (nowSt && nowB) {
            const p = local(nowB.programme());
            if (p && p.ok) {
              X.programme = p;
              if (p.key && !nowSt.settings.scene && studioView()) linkProgramme('build');
            }
          }
        } while (X.buildAgain);
      } catch (e) { console.error('[Signing] composed scenes could not be built', e); }
      X.building = null;
      changed();
      pushPreview();
    })();
    return X.building;
  }
  /* Broadcast scenes of this project whose Sign scene is gone (deleted here): released, unless Programme shows one. */
  function retire() {
    const st = state(), b = bridge();
    if (!st || !b) return;
    Object.keys(linkedScenes(b)).forEach(key => {
      const id = sceneIdOf(key);
      if (id && !M.scene(st, id)) { b.release(key); delete X.synced[key]; delete X.inflight[key]; delete X.prints[key]; delete X.names[key]; delete X.notes[key]; delete X.health[key]; }
    });
  }
  /* Renames made in Sign reach Broadcast (a rename made in Broadcast reaches the record through write-back). */
  function syncNames(st, b) {
    let have = null;
    st.scenes.forEach(sc => {
      const key = keyOf(sc.id);
      if (X.names[key] === undefined || X.names[key] === sc.name) return;
      have = have || linkedScenes(b);
      if (!have[key]) { delete X.names[key]; return; }
      const r = local(b.update(key, { name: String(sc.name || 'Scene').slice(0, 80) }));
      if (r && r.ok) X.names[key] = sc.name;
    });
  }

  /* ================================================================ write-back: Broadcast -> the Sign record */
  async function adoptUnlinked(b) {
    if (!b || !online() || typeof b.adoptable !== 'function' || typeof b.linkScene !== 'function') return false;
    const st = state();
    if (!st || !isShow(st)) return false;
    const found = local(b.adoptable(prefix()));
    if (!found || !found.ok || !Array.isArray(found.scenes) || !found.scenes.length) return false;
    const list = st.scenes.slice(), addSources = {};
    let changedScenes = false;
    for (const item of found.scenes) {
      if (!item || !item.id) continue;
      const existing = list.find(s => isComposed(s) && !linkedId(b, keyOf(s.id)) && String(s.name || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase());
      if (existing) {
        const key = keyOf(existing.id);
        const x = local(b.linkScene(key, item.id));
        if (x && x.ok) {
          X.synced[key] = revOf(existing);
          X.names[key] = existing.name;
          delete X.prints[key];
          queueWriteBack(50);
        }
        continue;
      }
      const sc = SS.newScene('composed', { name: uniqueName({ scenes: list }, String(item.name || 'Scene').slice(0, 80)) });
      const key = keyOf(sc.id);
      const x = local(b.linkScene(key, item.id));
      if (!x || !x.ok) continue;
      const table = tableOf(st);
      (x.bind || []).forEach(k => {
        if (k && !table[k] && !addSources[k]) {
          const def = X.defs[k] || (x.sources && x.sources[k] ? tokenise(x.sources[k]) : null);
          if (def) addSources[k] = def;
        }
      });
      sc.compose = { v: 1, rev: 1, scene: x.scene, bind: x.bind };
      if (JSON.stringify(sc.compose).length > MAX_COMPOSE_BYTES) continue;
      X.synced[key] = 1;
      X.prints[key] = x.print;
      X.names[key] = sc.name;
      list.push(sc);
      changedScenes = true;
    }
    if (!changedScenes) return false;
    const ops = [OPS.set(['scenes'], list)];
    const comp = st.settings.compose;
    if (!comp || typeof comp !== 'object') ops.push(OPS.set(['settings', 'compose'], { v: 1, mode: 'broadcast', sources: addSources }));
    else if (!comp.sources || typeof comp.sources !== 'object') ops.push(OPS.set(['settings', 'compose', 'sources'], addSources));
    else Object.keys(addSources).forEach(k => ops.push(OPS.set(['settings', 'compose', 'sources', k], addSources[k])));
    const r = await ctx.commit('Add Broadcast scene', ops, { require: [{ path: ['scenes'], eq: st.scenes }], undo: false, live: true, quiet: true });
    return !!(r && r.ok);
  }
  function queueWriteBack(ms) {
    clearTimeout(X.wbTimer);
    X.wbTimer = setTimeout(writeBack, ms == null ? WRITEBACK_MS : ms);
  }
  async function writeBack() {
    if (X.wbBusy) { X.wbAgain = true; return; }
    let st = state(), b = bridge();
    if (!st || !b || !isShow(st)) return;
    if (!online()) return;                                   // ops are never queued: it runs again when the service is back
    // Not during a transition (Broadcast saves on every take) and not while a pen is down.
    const p = local(b.programme());
    if ((p && p.ok && p.state !== 'idle') || penDown()) { queueWriteBack(300); return; }
    X.wbBusy = true;
    try {
      await adoptUnlinked(b);
      st = state();
      if (!st) return;
      for (const sc of st.scenes.filter(isComposed)) {
        const key = keyOf(sc.id);
        if (X.synced[key] === undefined) continue;           // not built in this session yet
        // The bridge answers "unchanged" when its fingerprint is the one of the version the record already holds; after
        // a refused write and at first sight no fingerprint is kept, so the whole scene is exported and compared.
        const x = local(b.exportScene(key, { since: X.prints[key] }));
        if (!x || !x.ok || x.unchanged) continue;
        await writeOne(sc.id, key, x);
        await sleep(0);                                      // one scene per task: input and paints come first
      }
    } catch (e) { console.error('[Signing] composed scene write-back failed', e); }
    X.wbBusy = false;
    if (X.wbAgain) { X.wbAgain = false; queueWriteBack(60); }
  }
  function penDown() {
    const s = store();
    if (!s || !s.state || !s.state.session) return false;
    const live = s.liveStrokes || {};
    return Object.keys(live).length > 0;
  }
  async function writeOne(sceneId, key, x) {
    const st = state();
    const i = st ? st.scenes.findIndex(s => s.id === sceneId) : -1;
    if (i < 0) return;
    const cur = st.scenes[i], c = cur.compose || {}, rev = typeof c.rev === 'number' ? c.rev : 0;
    const same = JSON.stringify([c.scene, c.bind]) === JSON.stringify([x.scene, x.bind]);
    const table = tableOf(st), ops = [], add = {};
    (x.bind || []).forEach(k => { if (k && !table[k] && !add[k]) { const def = X.defs[k] || (x.sources && x.sources[k] ? tokenise(x.sources[k]) : null); if (def) add[k] = def; } });
    // A rename made in Broadcast (the Sign name was not changed here meanwhile). A scene Broadcast brought back from its
    // saved studio after a restart may be an older copy (sign-scene-links-2026-11-22): its name is not taken; it takes the
    // record's name, once, and later renames made in Broadcast count again.
    const b0 = bridge(), restored = !!(b0 && typeof b0.restoredLink === 'function' && local(b0.restoredLink(key)) === true);
    if (restored) {
      if (typeof x.name === 'string' && x.name !== cur.name) { try { local(b0.update(key, { name: String(cur.name || 'Scene').slice(0, 80) })); } catch (e) { /* named at the next look */ } }
      try { b0.restoredLink(key, true); } catch (e) { /* asked again next time */ }
      X.names[key] = cur.name;
    }
    const renamed = !restored && typeof x.name === 'string' && x.name && x.name !== cur.name && X.names[key] === cur.name;
    if (same && !Object.keys(add).length && !renamed) { X.synced[key] = revOf(cur); X.prints[key] = x.print; return; }
    const next = { v: 1, rev: rev + 1, scene: x.scene, bind: x.bind };
    if (JSON.stringify(next).length > MAX_COMPOSE_BYTES) {
      if (!X.tooBig[key]) { X.tooBig[key] = true; ctx.toast(labelOf(st, cur) + ' is too large to keep in the project (256 KB at most). Its last saved version is kept; remove artwork pieces in Broadcast.', { kind: 'warn' }); }
      return;
    }
    X.tooBig[key] = false;
    const comp = st.settings.compose;
    if (!comp || typeof comp !== 'object') ops.push(OPS.set(['settings', 'compose'], { v: 1, mode: 'broadcast', sources: add }));
    else if (!comp.sources || typeof comp.sources !== 'object') ops.push(OPS.set(['settings', 'compose', 'sources'], add));
    else Object.keys(add).forEach(k => ops.push(OPS.set(['settings', 'compose', 'sources', k], add[k])));
    // A source this scene no longer places, and no other composed scene places, leaves the table in the same commit.
    const still = new Set(x.bind || []);
    st.scenes.forEach(s => { if (isComposed(s) && s.id !== sceneId) ((s.compose || {}).bind || []).forEach(k => still.add(k)); });
    (Array.isArray(c.bind) ? c.bind : []).forEach(k => { if (k && !still.has(k) && table[k]) ops.push(OPS.del(['settings', 'compose', 'sources', k])); });
    if (!same) ops.push(OPS.set(['scenes', i, 'compose'], next));
    if (renamed) ops.push(OPS.set(['scenes', i, 'name'], x.name.slice(0, 80)));
    const before = X.synced[key], wasName = X.names[key];
    // Set before the commit leaves: the record's echo can arrive before the service's answer.
    X.inflight[key] = revOf(cur);
    X.synced[key] = same ? revOf(cur) : rev + 1;
    if (renamed) X.names[key] = x.name.slice(0, 80);
    // live: the on-air lock is about the picture, and a composed scene's saved layers are not the picture (Programme
    // holds its own snapshot until the next take). undo false: never a design-undo step.
    const r = await ctx.commit('Save layers: ' + nameOf(cur), ops, { require: [{ path: ['scenes', i, 'id'], eq: sceneId }, { path: ['scenes', i, 'compose', 'rev'], eq: revOf(cur) }],
      undo: false, live: true, quiet: true, key: 'compose-save-' + sceneId + '-' + (rev + 1) });
    delete X.inflight[key];
    if (r && r.ok) { Object.keys(add).forEach(k => { delete X.defs[k]; }); X.prints[key] = x.print; delete X.health[key]; return; }
    // Refused: the record moved on (another screen), or the service is away. Broadcast keeps the newer layers and the
    // next write-back takes a whole export again; nothing is dropped.
    X.synced[key] = before; X.names[key] = wasName; delete X.prints[key];
    if (r && r.conflict) queueWriteBack(900);
  }

  /* ================================================================ pictures kept with the project
     (sign-keep-pictures-2026-11-30). The user, 2026-11-30, chose "Keep scene pictures with the project": a picture chosen
     in Sign's Studio through Broadcast's own Add Source belonged to the browser session (the record kept only its file
     name, `local`), so a reload or a restart kept its place in the scene and lost the picture ("... is missing from the
     project"). Now Sign keeps a copy in the project's media (Studio.uploadMedia, as Library › Media does; identical bytes
     are stored once) and the record's source points at it (`media`), as for a picture placed from the Library. After a
     restart Broadcast builds the source from that copy; a scene Broadcast brought back from its own storage without the
     picture gets it back from the copy (the bridge's reconnect), before the first write-back. A picture lost before this
     (from an earlier session) is kept as soon as it is chosen again. Videos stay as they were (their size). */
  const KEEP = { busy: false, tried: {}, at: 0, prefix: '' };
  const keptPicture = d => !!(d && d.type === 'image' && d.media);
  function keepTick() {
    const p = prefix(), now = Date.now();
    if (KEEP.prefix !== p) { KEEP.prefix = p; KEEP.tried = {}; KEEP.at = 0; }
    if (KEEP.busy || now - KEEP.at < 3000) return;
    KEEP.at = now; KEEP.busy = true;
    (async () => {
      const b = bridge();
      for (const sc of (state() || { scenes: [] }).scenes.filter(isComposed)) {
        const st = state(), key = keyOf(sc.id);
        if (!st || !b || X.synced[key] === undefined || !linkedId(b, key)) continue;
        await restoreKept(b, key, st, M.scene(st, sc.id) || sc);
      }
      await keepPictures();
    })().catch(e => console.warn('[Signing] keeping Studio pictures with the project failed', e)).finally(() => { KEEP.busy = false; });
  }
  async function keepPictures() {
    const st = state(), b = bridge();
    if (!st || !b || typeof b.sourceFile !== 'function' || !online() || !isShow(st)) return;
    const table = tableOf(st), keys = Object.keys(table).filter(k => { const d = table[k]; return !!(d && d.type === 'image' && d.local === true && !d.media); });
    const sc = st.scenes.find(s => isComposed(s) && X.synced[keyOf(s.id)] !== undefined);
    if (!keys.length || !sc) return;
    const kept = [];
    for (const k of keys) {
      if (KEEP.tried[k] && Date.now() - KEEP.tried[k] < 20000) continue;
      let got = null;
      try { got = await b.sourceFile(keyOf(sc.id), k); } catch (e) { got = null; }     // not copied: it holds a Blob
      // Not shown in this session (a picture lost earlier): kept as soon as it is chosen again.
      if (!got || got.ok !== true || !got.blob) { KEEP.tried[k] = Date.now(); continue; }
      let rec = null;
      try { rec = await Studio.uploadMedia(got.blob, { name: got.name, kind: 'image', from: 'studio' }); }
      catch (e) { KEEP.tried[k] = Date.now(); console.warn('[Signing] a Studio picture could not be kept with the project', e); continue; }
      const now = state(), cur = now && tableOf(now)[k];
      if (!rec || !rec.id || !cur || cur.media || cur.local !== true) continue;
      const next = U.clone(cur);
      delete next.local; next.media = rec.id;
      const r = await ctx.commit('Keep ' + (cur.label || 'a picture') + ' with the project', [OPS.set(['settings', 'compose', 'sources', k], next)],
        { require: [{ path: ['settings', 'compose', 'sources', k, 'local'], eq: true }], undo: false, live: true, quiet: true });
      if (r && r.ok) kept.push(String(rec.name || cur.label || 'A picture')); else KEEP.tried[k] = Date.now();
    }
    if (kept.length) ctx.toast(kept.length === 1 ? kept[0] + ' is kept with the project now.' : kept.length + ' pictures are kept with the project now.');
  }
  // Layers of a linked scene whose record source is a kept picture and whose Broadcast source is not showing it.
  async function restoreKept(b, key, st, sc) {
    const bind = ((sc && sc.compose) || {}).bind || [], table = tableOf(st);
    if (!bind.some(k => keptPicture(table[k]))) return false;
    const info = local(b.layers(key));
    if (!info || !info.ok || !Array.isArray(info.layers)) return false;
    let done = false;
    for (const la of info.layers) {
      const k = bind[la.index], d = k && table[k];
      if (!keptPicture(d) || la.type !== 'image' || (la.status && la.status.ok)) continue;
      try {
        const r = local(await b.reconnect(key, la.id, Object.assign(resolveSource(st, d), { sourceKey: k })));
        if (r && r.ok) done = true;
      } catch (e) { /* tried again at the next look */ }
    }
    if (done) { delete X.health[key]; changed(); }
    return done;
  }

  /* ================================================================ Linked Take: Broadcast's Programme -> the record */
  function linkProgramme(why) {
    if (X.linking) { X.linkAgain = true; return X.linking; }
    X.linking = (async () => {
      let out = { ok: false };
      await null;   // one turn later, so X.linking is set before this body can end with nothing to record
      try {
        do {
          X.linkAgain = false;
          let st = state(), s = store(), b = bridge();
          if (!st || !s || !b || !isShow(st) || !online()) break;
          let p = local(b.programme());
          if (!p || !p.ok) break;
          if (!p.key && p.sceneId) {
            await adoptUnlinked(b);
            st = state();
            p = local(b.programme());
            if (!st || !p || !p.ok) break;
          }
          X.programme = p;
          let target = sceneIdOf(p.key);
          if (target && !M.scene(st, target)) target = null;
          const cur = st.settings.scene || null, cue = st.cue;
          if (cur === target && cue && cue.via === 'broadcast' && (cue.scene || null) === target) { out = { ok: true, rev: s.rev, same: true }; continue; }
          // The same scene, now carried by Broadcast: its cue keeps its id and time (a film keeps playing).
          const nextCue = cur === target && cue && (cue.scene || null) === target ? Object.assign({}, cue, { via: 'broadcast' })
            : { id: U.uid('q'), scene: target, at: s.now(), via: 'broadcast' };
          const sc = target ? M.scene(st, target) : null;
          const r = await ctx.commit(sc ? 'Take: ' + nameOf(sc) : 'Take in Broadcast: another scene', [OPS.set(['settings', 'scene'], target), OPS.set(['cue'], nextCue)],
            { require: [{ path: ['settings', 'scene'], eq: cur }], live: true, undo: false, quiet: true, key: 'compose-linked-take-' + nextCue.id });
          out = r || { ok: false };
          if (r && r.ok && why === 'event') {
            Studio.announce(sc ? 'On air: ' + labelOf(st, sc) : 'Broadcast took a scene that is not in this project.');
            if (!sc && !covered()) ctx.toast('Broadcast took a scene that is not in this project. Nothing of this project is on air.', { kind: 'warn' });
          }
          if (r && !r.ok && r.conflict) { await sleep(250); X.linkAgain = true; }
        } while (X.linkAgain);
      } catch (e) { console.error('[Signing] linked take failed', e); }
      X.linking = null;
      changed();
      return out;
    })();
    return X.linking;
  }
  /* Programme has the pictures of its Sign layers (a layer made for Programme draws black until its page is loaded). */
  async function settled(b, ms) {
    for (let t0 = Date.now(); Date.now() - t0 < (ms || 1500);) {
      const p = local(b.programme());
      if (!p || !p.ok || p.settled !== false) return;
      await sleep(40);
    }
  }
  /* TAKE in a composed show: Broadcast's own take with this scene's Cut or Fade, then the Linked Take. -> {ok, rev} */
  async function take(sc, o) {
    o = o || {};
    const st = state(), s = store();
    if (!st || !s || !sc) return { ok: false };
    const l = link();
    if (l.state !== 'ready') { tellLink(l); return { ok: false, link: l.state }; }
    if (X.taking) return { ok: false, busy: true };
    X.taking = true;
    try {
      const b = l.bridge;
      const e = await ensure(st, sc);
      if (!e.ok) { ctx.toast(e.message, { kind: 'warn' }); return { ok: false, error: e.message }; }
      // The audience still sees Sign's own picture (no take went through Broadcast yet): Broadcast's Programme is first
      // cut to the scene on air, so the fade starts from what the audience sees.
      await handOver(st, b, sc);
      if (store() !== s) return { ok: false };
      const cut = sc.transition === 'cut';
      let ms = cut ? 0 : Math.round(Math.max(0, +(sc.fade == null ? 0.8 : sc.fade) || 0) * 1000);
      if (ms > MAX_FADE_MS) {
        ms = MAX_FADE_MS;
        if (!X.toldFade) { X.toldFade = true; ctx.toast('Broadcast fades take up to 5 seconds. ' + labelOf(st, sc) + ' fades in 5 s.'); }
      }
      const r = local(await b.take(e.key, { mode: cut || ms < 20 ? 'cut' : 'fade', ms }));
      if (!r || !r.ok) { const msg = (r && r.message) || 'Broadcast did not take the scene. Programme is unchanged.'; ctx.toast(msg, { kind: 'warn' }); return { ok: false, error: msg }; }
      const done = await linkProgramme('take');
      if (!done || !done.ok) { ctx.toast(CONFLICT_TAKE, { kind: 'warn' }); return { ok: false, conflict: true }; }
      return done;
    } catch (e) {
      console.error('[Signing] take through Broadcast failed', e);
      ctx.toast('Broadcast did not take the scene: ' + (e && e.message ? e.message : e), { kind: 'error' });
      return { ok: false };
    } finally { X.taking = false; settlePreview(); }
  }
  async function handOver(st, b, target) {
    const liveId = st.settings.scene || null, live = liveId && M.scene(st, liveId);
    if (!live || (target && live.id === target.id) || pictureIsBroadcast(st)) return;
    const p = local(b.programme());
    if (!(p && p.ok && p.key === keyOf(live.id))) {
      const e = await ensure(st, live);
      if (!e.ok) return;
      const r = local(await b.take(e.key, { mode: 'cut', ms: 0 }));
      if (!r || !r.ok) return;
      await settled(b);
    }
    await linkProgramme('match');
  }
  /* A take made without Broadcast in a composed show (a guest screen starting a signature, a film's "after", a Sign
     window outside SHOWAVE): Broadcast follows with a cut, so its Programme, stream and recording show the same scene. */
  async function follow() {
    const st = state(), b = bridge();
    if (!st || !b || !isShow(st) || X.taking) return;
    const cue = st.cue, liveId = st.settings.scene || null, live = liveId && M.scene(st, liveId);
    if (!live || (cue && cue.via === 'broadcast')) return;
    X.taking = true;
    try {
      const p = local(b.programme());
      if (!(p && p.ok && p.key === keyOf(live.id))) {
        const e = await ensure(st, live);
        if (!e.ok) return;
        const r = local(await b.take(e.key, { mode: 'cut', ms: 0 }));
        if (!r || !r.ok) return;
        await settled(b);
      }
    } catch (e) { console.error('[Signing] Broadcast could not follow the record', e); return; }
    finally { X.taking = false; settlePreview(); }
    await linkProgramme('follow');
  }
  /* "Match": Broadcast's Programme and the record say different things (after the app was restarted). The record's scene
     is cut into Broadcast; with nothing on air in the record, the record takes what Broadcast shows. */
  async function match() {
    const st = state(), l = link();
    if (!st) return;
    if (l.state !== 'ready') { tellLink(l); return; }
    const live = st.settings.scene && M.scene(st, st.settings.scene);
    if (!live) { await linkProgramme('match'); return; }
    if (X.taking) return;
    X.taking = true;
    try {
      const e = await ensure(st, live);
      if (!e.ok) { ctx.toast(e.message, { kind: 'warn' }); return; }
      const r = local(await l.bridge.take(e.key, { mode: 'cut', ms: 0 }));
      if (!r || !r.ok) { ctx.toast((r && r.message) || 'Broadcast did not take the scene.', { kind: 'warn' }); return; }
    } finally { X.taking = false; settlePreview(); }
    await linkProgramme('match');
  }
  /* What the Programme monitor says when Broadcast and the record disagree: {text, action} or null. */
  function mismatch() {
    const st = state();
    if (!st || !isShow(st)) return null;
    const l = link();
    if (l.state !== 'ready') return pictureIsBroadcast(st) ? { text: l.text, start: l.state === 'off' && !l.auto } : null;
    if (!pictureIsBroadcast(st) || X.taking || X.linking) return null;
    const p = X.programme || local(l.bridge.programme());
    if (!p || !p.ok || p.state !== 'idle') return null;
    const want = st.settings.scene ? keyOf(st.settings.scene) : null;
    if ((p.key || null) === want) return null;
    const sc = st.settings.scene && M.scene(st, st.settings.scene);
    return { text: 'The Studio shows ' + (p.name || 'another scene') + '; Sign says ' + (sc ? labelOf(st, sc) : 'nothing is on air') + '.', match: true };
  }

  /* ================================================================ Preview: Sign and Broadcast preview the same scene */
  function pushPreview() {
    clearTimeout(X.pvwPush);
    X.pvwPush = setTimeout(async () => {
      const st = state(), a = scenesApi();
      if (!st || !a || !isShow(st) || !bridge()) return;
      // A take in progress owns Broadcast's Preview (its take driver takes the Preview): this waits for it.
      if (X.taking) { pushPreview(); return; }
      // While the Broadcast Studio is on screen the Preview is chosen there: Sign follows it and never replaces it.
      // ... except a scene put into Preview in Sign itself (sign-guest-onair-2026-11-22): a template added as a scene, a
      // pick in Sign's own scene list or console. Broadcast's Preview shows it too, so what the operator picked is what
      // they see; a Preview that came from Broadcast (bcPvwSet, bcPvwSeen) is only followed.
      if (covered()) {
        const own = a.pvw();
        if (!own || !M.scene(st, own) || keyOf(own) === X.bcPvwSet || keyOf(own) === X.bcPvwSeen) { pollPreview(); changed(); return; }
      }
      /* A Preview chosen in Broadcast since this window last looked wins: Sign follows it instead of putting its own
         back. Sign reads Broadcast's Preview only while it is on screen (pollPreview), so without this a push made
         while the operator works in Broadcast (after a Linked Take, say) replaced their choice, and Broadcast's own
         Take then took Sign's scene (measured 2026-11-13, tests\m1.cjs B23). */
      const seen = X.bcPvwSeen === undefined ? null : local(bridge().preview());
      if (seen && seen.ok && (seen.key || null) !== X.bcPvwSeen && (seen.key || null) !== X.bcPvwSet) {
        const key = seen.key || null, cid = sceneIdOf(key);
        X.bcPvwSeen = key;
        if (cid && M.scene(st, cid) && a.pvw() !== cid) { X.bcPvwSet = key; a.armPvw(cid); }
        changed();
        return;
      }
      const id = a.pvw(), sc = id && M.scene(st, id);
      if (!sc) return;
      const e = await ensure(st, sc);
      const b = bridge();
      if (!e.ok || !b || a.pvw() !== id) return;
      if (X.taking) { pushPreview(); return; }
      const r = local(b.setPreview(e.key));
      if (r && r.ok) { X.bcPvwSet = e.key; X.bcPvwSeen = e.key; }
      changed();
    }, 120);
  }
  /* After a take made from here: Broadcast's Preview is the scene that was taken, by this window's own doing. It is not
     read as a choice made in Broadcast, and Broadcast's Preview goes back to Sign's. */
  function settlePreview() {
    const b = bridge();
    if (b) { const p = local(b.preview()); if (p && p.ok) { X.bcPvwSeen = p.key || null; X.bcPvwSet = p.key || null; } }
    pushPreview();
  }
  /* A Preview chosen in Broadcast shows in Sign (4 times a second, only while Sign is on screen). */
  function pollPreview() {
    const st = state(), a = scenesApi(), b = bridge();
    if (!st || !a || !b || !isShow(st) || Studio.active === false || X.taking || X.linking) return;
    const p = local(b.preview());
    if (!p || !p.ok) return;
    if (!p.key && p.sceneId && studioView()) { queueWriteBack(50); return; }
    const key = p.key || null;
    if (key === X.bcPvwSeen) return;
    X.bcPvwSeen = key;
    if (key === X.bcPvwSet) return;
    const id = sceneIdOf(key);
    if (id && M.scene(st, id) && a.pvw() !== id) { X.bcPvwSet = key; a.armPvw(id); }
  }

  /* ================================================================ pictures */
  function visibleNow(el) { return !!(el && el.isConnected && el.offsetParent !== null && el.clientWidth > 0); }
  function contain(cw, ch, aspect) {
    let w = cw, h = cw / aspect;
    if (h > ch) { h = ch; w = ch * aspect; }
    return { x: Math.round((cw - w) / 2), y: Math.round((ch - h) / 2), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  }
  let scratch = null;
  /* Broadcast's paint of a scene into a Sign canvas. Broadcast paints its 16:9 raster; a canvas of another shape gets it
     letterboxed through one scratch canvas. -> painted */
  function paintScene(canvas, key, b) {
    const W = canvas.width, H = canvas.height;
    if (!(W > 0 && H > 0)) return false;
    if (Math.abs(W / H - RASTER.w / RASTER.h) < 0.01) return b.paintPreview(canvas, key) === true;
    const r = contain(W, H, RASTER.w / RASTER.h);
    scratch = scratch || document.createElement('canvas');
    if (scratch.width !== r.w || scratch.height !== r.h) { scratch.width = r.w; scratch.height = r.h; }
    if (b.paintPreview(scratch, key) !== true) return false;
    const g = canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.drawImage(scratch, r.x, r.y);
    return true;
  }
  /* Thumbnails of composed scenes (Scenes list, strip): Broadcast's paint, refreshed about once a second while shown. */
  function paintThumb(canvas, st, sc) {
    const l = linkSoon(), key = keyOf(sc.id);
    const ok = !!(l.state === 'ready' && paintScene(canvas, key, l.bridge));
    X.painted[key] = ok;
    return ok;
  }
  function thumbStamp(st, sc) { return X.stamp + ':' + X.linkState + ':' + (revOf(sc) || 0); }
  function monitorNote(host) {
    const text = ui.el('span', 'sg-cp-note-text');
    const act = ui.button({ label: 'Open Studio', small: true, primary: true, onClick: () => { const k = act.dataset.act; if (k === 'match') match(); else startBroadcast(); } });
    const el = ui.el('div', 'sg-cp-note', { role: 'status', hidden: true }, [text, act]);
    let sig = '';
    return { el, set(msg, action) {
      const s = (msg || '') + '|' + (action || '');
      if (s === sig) return;
      sig = s;
      el.hidden = !msg; text.textContent = msg || '';
      act.hidden = !action; act.dataset.act = action || '';
      if (action) act.setLabel(action === 'match' ? 'Match' : 'Open Studio');
    } };
  }
  /* The Preview of a composed scene: the same shape as SS.Programme for the monitors that hold it ({el, render, setSize,
     dispose, store}), painted by Broadcast through the bridge and only while it is on screen. opts.plain: no notice
     (the strip's small monitor). */
  function previewMonitor(opts) {
    const el = document.createElement('canvas');
    el.width = Math.max(1, opts.width || 320); el.height = Math.max(1, opts.height || 180);
    el.setAttribute('data-preserve-typography', '');
    const g = el.getContext('2d', { alpha: false });
    const overlay = opts.plain ? null : ui.el('div', 'sg-cp-over sg-root', { 'data-preserve-typography': '' });
    const note = overlay ? monitorNote() : null;
    if (overlay) overlay.append(note.el);
    let disposed = false, blank = false, seenAt = 0, shown = true, askedAt = 0;
    const mon = { el, overlay, store: opts.store, scene: opts.scene, compose: true,
      setSize(w, h) { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); if (el.width !== w || el.height !== h) { el.width = w; el.height = h; blank = false; } },
      render(t) {
        if (disposed) return false;
        if (t - seenAt > 400 || !seenAt) { seenAt = t || 1; shown = Studio.active !== false && visibleNow(el); }
        if (!shown) return false;
        // The editor's view of the scene in Preview follows Broadcast (edits made there too), at most every 0.7 s.
        if (overlay && (!E.stamp || t - E.stamp > 700)) { E.stamp = t || 1; editRefresh(false); }
        const st = state(), sc = st && M.scene(st, opts.scene), l = linkSoon();
        let painted = false, msg = '', action = '';
        if (sc && l.state === 'ready') {
          const key = keyOf(sc.id);
          painted = paintScene(el, key, l.bridge);
          if (!painted) {
            // Broadcast does not hold the scene (not built yet in this session, or removed there): it is built from the record.
            msg = (X.notes[key] && X.notes[key][0] && !X.building) ? X.notes[key][0] : 'Preparing this scene in Broadcast…';
            if (!X.building && (!askedAt || t - askedAt > 1500)) { askedAt = t || 1; build(); }
          }
        } else if (sc) { msg = l.text; action = l.state === 'off' && !l.auto ? 'start' : l.state === 'failed' ? 'open' : ''; }
        if (note) note.set(painted ? '' : msg, painted ? '' : action);
        if (painted) { blank = false; return true; }
        if (!blank) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#05070B'; g.fillRect(0, 0, el.width, el.height); blank = true; return true; }
        return false;
      },
      dispose() { disposed = true; X.monitors.delete(mon); if (mon.stage) mon.stage.dispose(); if (overlay) overlay.remove(); }
    };
    X.monitors.add(mon);
    if (overlay) mon.stage = stageFor(mon);
    return mon;
  }
  /* The Programme monitor while Broadcast runs the picture: a copy of Broadcast's Programme canvas, made when its frame
     revision changes and only while the monitor is on screen. A copy, never a second paint of the scene. */
  function programmeMonitor(opts) {
    const el = document.createElement('canvas');
    el.width = Math.max(1, opts.width || 320); el.height = Math.max(1, opts.height || 180);
    el.setAttribute('data-preserve-typography', '');
    const g = el.getContext('2d', { alpha: false });
    const overlay = ui.el('div', 'sg-cp-over sg-cp-over-pgm sg-root', { 'data-preserve-typography': '' });
    const note = monitorNote();
    overlay.append(note.el);
    let disposed = false, stamp = -1, blank = false, seenAt = 0, shown = true, noteAt = 0;
    const black = () => { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, el.width, el.height); };
    const mon = { el, overlay, store: opts.store, compose: true,
      setSize(w, h) { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); if (el.width !== w || el.height !== h) { el.width = w; el.height = h; stamp = -1; blank = false; } },
      render(t) {
        if (disposed) return false;
        if (t - seenAt > 400 || !seenAt) { seenAt = t || 1; shown = Studio.active !== false && visibleNow(el); }
        if (!shown) return false;
        if (t - noteAt > 500 || !noteAt) { noteAt = t || 1; const m = mismatch(); note.set(m ? m.text : '', m ? (m.match ? 'match' : m.start ? 'start' : '') : ''); }
        const l = linkSoon(), b = l.state === 'ready' ? l.bridge : null;
        let info = null;
        try { info = b ? b.frameInfo() : null; } catch (e) { info = null; }
        if (!info || !info.canvas) { if (!blank) { black(); blank = true; stamp = -1; return true; } return false; }
        if (info.stamp === stamp) return false;
        stamp = info.stamp; blank = false;
        const r = contain(el.width, el.height, info.width / info.height);
        if (r.w !== el.width || r.h !== el.height) black();
        g.drawImage(info.canvas, r.x, r.y, r.w, r.h);
        return true;
      },
      dispose() { disposed = true; X.monitors.delete(mon); overlay.remove(); }
    };
    X.monitors.add(mon);
    return mon;
  }

  /* ================================================================ what the lists show */
  function sourceCount(sc) { const c = sc.compose || {}; return Array.isArray(c.scene && c.scene.slots) ? c.scene.slots.length : 0; }
  function meta(st, sc) {
    const n = sourceCount(sc);
    return 'Composed · ' + (n === 1 ? '1 source' : n + ' sources');
  }
  /* What a composed scene needs before it can show ('' when ready): the row's "needs setup" line and TAKE's hint. */
  function problem(st, sc) {
    if (!isComposed(sc)) return '';
    const l = linkSoon();
    if (l.state === 'off') return l.auto ? 'Preparing the picture…' : 'Open the Studio to show it';
    if (l.state !== 'ready') return l.state === 'starting' ? 'Preparing the picture…' : 'Needs SHOWAVE Broadcast';
    if (!sourceCount(sc)) return 'No sources yet';
    const issues = healthOf(l.bridge, keyOf(sc.id));
    return issues.length ? (issues.length === 1 ? issues[0] : issues.length + ' sources need attention') : '';
  }
  /* What the scene's sources need now (a camera to reconnect, a file that is missing), read from Broadcast at most once
     a second per scene; before Broadcast holds the scene, what its last build reported. */
  function healthOf(b, key) {
    const now = performance.now(), kept = X.health[key];
    if (kept && now - kept.at < 1000) return kept.issues;
    let issues = X.notes[key] || [];
    const r = local(b.layers(key));
    if (r && r.ok) issues = r.layers.filter(la => !la.hidden && la.type !== 'empty' && !la.status.ok).map(la => la.status.why || la.label + ' needs attention');
    X.health[key] = { at: now, issues };
    return issues;
  }
  function showsCelebration(st, sc) {
    const table = tableOf(st);
    return ((sc.compose || {}).bind || []).some(k => k && table[k] && table[k].type === 'signing');
  }

  /* ================================================================ scenes */
  /* + Scene › Composed scene: an empty composed scene (a blank Broadcast scene). The project's source table starts in
     the same commit. o.at: its place in the list; o.arm(id): puts it in Preview once it is in the record. */
  function createScene(o) {
    o = o || {};
    const st = state();
    if (!st) return Promise.resolve({ ok: false });
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(can, { kind: 'warn' }); return Promise.resolve({ ok: false }); }
    const sc = SS.newScene('composed', { name: uniqueName(st, String(o.name || 'Scene ' + (st.scenes.length + 1)).slice(0, 80)) });
    // Made from a ready-made scene (signing-add-source-2026-11-17): its id is kept, so later sources from that scene come here.
    if (typeof o.base === 'string' && o.base) sc.base = o.base;
    const list = st.scenes.slice(), pos = U.clamp(o.at == null ? list.length : o.at, 0, list.length);
    list.splice(pos, 0, sc);
    const ops = [OPS.set(['scenes'], list)];
    if (!st.settings.compose || typeof st.settings.compose !== 'object') ops.push(OPS.set(['settings', 'compose'], { v: 1, mode: 'broadcast', sources: {} }));
    return ctx.commit('Add scene: ' + sc.name, ops, { require: [{ path: ['scenes'], eq: st.scenes }], conflictText: 'The scenes changed on another screen. The list shows the latest version.' }).then(r => {
      if (!r.ok) return r;
      Studio.announce('Added ' + sc.name + ', a composed scene.');
      const arm = () => { const now = state(); if (!now || !M.scene(now, sc.id)) return false; if (o.arm) o.arm(sc.id); else { const a = scenesApi(); if (a && a.armPvw) a.armPvw(sc.id); } return true; };
      if (!arm()) { let n = 0; const t = setInterval(() => { if (arm() || ++n > 60) clearInterval(t); }, 30); }
      const l = link();
      if (l.state !== 'ready') tellLink(l);
      return Object.assign({ id: sc.id }, r);
    });
  }
  /* ---- sources of a composed scene ---- */
  function newSourceKey(st) {
    const table = tableOf(st);
    for (;;) { const k = 'k' + U.uid('').slice(0, 9); if (!table[k] && !X.defs[k]) return k; }
  }
  /* One source, many placements (as in Broadcast and OBS): the same project media, the same Sign scene and the same
     camera reuse the project's key. Colour and text are new sources each time, so each can be edited on its own. */
  function sharedKey(st, def) {
    const all = Object.assign({}, tableOf(st), X.defs);
    return Object.keys(all).find(k => {
      const s = all[k];
      if (!s || s.type !== def.type) return false;
      if (def.media) return s.media === def.media;
      if (def.type === 'signing') return JSON.stringify(s.config) === JSON.stringify(def.config);
      if (def.type === 'camera') return !!(def.match && def.match.deviceLabel) && !!s.match && s.match.deviceLabel === def.match.deviceLabel;
      return false;
    }) || null;
  }
  /* addSource(sceneId, def, o) -> {ok, id, sourceKey, layer, message}
     def is the record's shape: {type, label, config, media?, match?}; a Sign source may say @self and @current. Broadcast
     makes the source the way its own Add Source does; the write-back then brings the placement and the definition into
     the record. o: {sourceKey, id, settings, order} put a removed layer back (undo). */
  async function addSource(sceneId, def, o) {
    o = o || {};
    const st = state(), sc = st && M.scene(st, sceneId);
    if (!isComposed(sc)) return { ok: false, message: 'Pick a composed scene first.' };
    const can = Studio.canEdit();
    if (can !== true) return { ok: false, message: can };
    const l = link();
    if (l.state !== 'ready') { tellLink(l); return { ok: false, message: l.text, link: l.state }; }
    const e = await ensure(st, sc);
    if (!e.ok) return { ok: false, message: e.message };
    const table = tableOf(st);
    const key = o.sourceKey || sharedKey(st, def) || newSourceKey(st);
    const known = table[key] || X.defs[key];
    if (!known) X.defs[key] = U.clone(def);
    const r = local(await l.bridge.addLayer(e.key, { sourceKey: key, source: resolveSource(st, known || def), id: o.id, settings: o.settings, order: o.order }));
    if (!r || !r.ok) { if (!known) delete X.defs[key]; return { ok: false, message: (r && r.message) || 'Broadcast could not add this source.', limit: !!(r && r.limit) }; }
    // A camera added without a name (the browser had not listed cameras yet) is kept by the name Broadcast found.
    if (!known && def.type === 'camera' && !(def.match && def.match.deviceLabel)) {
      const x = local(l.bridge.exportScene(e.key)), found = x && x.ok && x.sources && x.sources[key];
      if (found && found.match && found.match.deviceLabel && X.defs[key]) X.defs[key].match = { deviceLabel: found.match.deviceLabel };
    }
    delete X.health[e.key];
    queueWriteBack(60);
    changed();
    return { ok: true, id: r.id, sourceKey: key, layer: r.layer };
  }

  /* Open in Broadcast: Broadcast's full editor on the same scene (it becomes Broadcast's Preview). */
  async function openInBroadcast(sceneId, panel) {
    const st = state(), sc = st && M.scene(st, sceneId), h = hostOf();
    if (!sc || !h) { if (!h) ctx.toast(TEXT.alone, { kind: 'warn' }); return false; }
    const l = link();
    if (l.state !== 'ready') { tellLink(l); return false; }
    const e = await ensure(st, sc);
    if (!e.ok) { ctx.toast(e.message, { kind: 'warn' }); return false; }
    const r = local(l.bridge.openEditor(e.key, { panel: 'sources' }));
    if (!r || !r.ok) { ctx.toast((r && r.message) || 'Broadcast could not open this scene.', { kind: 'warn' }); return false; }
    X.bcPvwSet = e.key; X.bcPvwSeen = e.key;
    try { await h.activate('broadcast'); } catch (err) { ctx.toast(err && err.message ? err.message : String(err), { kind: 'error' }); return false; }
    if (panel === 'add') { const b = bridge(); if (b) b.openEditor(e.key, { panel: 'add' }); }
    return true;
  }

  /* ================================================================ following the bridge and the record */
  function changed(detail) { if (ctx) ctx.emit('compose', detail || {}); }
  function subscribe(b) {
    if (X.subscribed === b) return;
    if (X.subscribed) { try { X.subscribed.off('programme', X.onProgramme); X.subscribed.off('transition', X.onTransition); } catch (e) { /* that frame is gone */ } }
    X.subscribed = b;
    if (!b) return;
    X.onProgramme = p => { X.programme = local(p); if (!X.taking) linkProgramme('event'); else changed(); };
    X.onTransition = t => { const s = t && t.state; if (s !== X.transition) { X.transition = s; if (s === 'idle') queueWriteBack(); } };
    b.on('programme', X.onProgramme); b.on('transition', X.onTransition);
    try { X.programme = local(b.programme()); } catch (e) { X.programme = null; }
  }
  /* Once a second while the workspace shows: Broadcast was started, reloaded or closed. */
  function watch() {
    if (!ctx) return;
    const l = link();
    // A project with a composed scene needs Broadcast's compositor: Sign starts it in the background by itself, once per
    // project opened (the note offers Start Broadcast only where SHOWAVE cannot do that, or when it did not start).
    if (l.state === 'off' && !X.starting && X.autoFor !== prefix() && isShow(state())) {
      const h = hostOf();
      if (h && typeof h.preload === 'function') { X.autoFor = prefix(); startBroadcast({ quiet: true }); }
    }
    if (l.state === 'ready') subscribe(l.bridge); else if (X.subscribed) subscribe(null);
    // The Studio copy of a Sign scene deleted at a moment it could not go (on Programme, in a take or a fade) goes as soon
    // as it can (sign-studio-retire-2026-11-23): until now it was tried once, at the change, and then stayed in the
    // Studio's Scenes list for the rest of the session. retire() takes away only copies whose Sign scene is gone.
    if (l.state === 'ready' && !X.building && isShow(state())) retire();
    if (l.state === 'ready' && !X.building && isShow(state())) keepTick();    // sign-keep-pictures-2026-11-30
    if (l.state === X.linkState) return;
    X.linkState = l.state;
    if (l.state === 'ready') { X.bcPvwSeen = undefined; if (isShow(state())) { build(); queueWriteBack(1200); } }
    changed();
  }
  function onStorage(e) { if (e && typeof e.key === 'string' && e.key.indexOf(STUDIO_KEY) === 0 && isShow(state())) queueWriteBack(); }
  function timers(on) {
    clearInterval(X.watchTimer); clearInterval(X.pvwTimer); clearInterval(X.thumbTimer);
    X.watchTimer = X.pvwTimer = X.thumbTimer = 0;
    clearInterval(BD.timer); BD.timer = 0;                    // Broadcast's own docks (signing-broadcast-docks-2026-11-17)
    if (!on) return;
    BD.timer = setInterval(bdTick, 200);
    X.watchTimer = setInterval(watch, WATCH_MS);
    X.pvwTimer = setInterval(pollPreview, PVW_POLL_MS);
    X.thumbTimer = setInterval(() => { if (Studio.active !== false && !covered() && isShow(state()) && bridge()) { X.stamp++; changed({ thumbs: true }); } }, THUMB_MS);
  }

  /* ================================================================ module lifecycle */
  function mount(c) {
    ctx = c; ui = c.ui;
    setTimeout(() => { if (ctx) ctInit(); }, 0);                // the editing strip (signing-ctools-2026-11-17)
    window.addEventListener('storage', onStorage);
    c.on('pvw', () => { if (isShow(state())) pushPreview(); E.sel = null; editRefresh(true); });
    // The composer: Inspector › Show › Layers edits the composed scene in Preview (with the frame on the Preview).
    if (typeof c.contribute === 'function') c.contribute('inspector.section', layersSection());
    c.on('project', () => reset());
    c.on('channel', () => reset());
    c.on('status', s => { if (s && s.ok && isShow(state())) queueWriteBack(600); });
    // The Broadcast Studio view was chosen or left (openlive-signing-bcstudio.js). Chosen: every scene of the project is
    // listed in Broadcast as soon as Broadcast is up (watch builds when the link becomes ready).
    c.on('studioview', () => {
      linkKept = null;
      if (bridge() && isShow(state())) { build(); queueWriteBack(1200); }
      changed();
    });
    timers(Studio.active !== false);
    watch();
  }
  function reset() {
    // The wrappers the Broadcast Studio view made for the project that was open leave Broadcast's list (Broadcast keeps
    // one that is on Programme). Composed scenes stay, as before.
    const keys = Object.keys(X.mirrored);
    if (keys.length) { const b = bridge(); if (b) keys.forEach(key => { try { b.release(key); } catch (e) { /* that frame is gone */ } }); }
    X.mirrored = {};
    X.synced = {}; X.inflight = {}; X.prints = {}; X.names = {}; X.notes = {}; X.health = {}; X.painted = {}; X.defs = {}; X.tooBig = {}; X.toldSession = {};
    X.bcPvwSeen = undefined; X.bcPvwSet = undefined; X.programme = null;
    clearTimeout(X.wbTimer);
  }
  function update(st, m) {
    if (!ctx) return;
    m = m || {};
    if (!st || !isShow(st)) return;
    const b = bridge();
    if (!b) return;
    const ops = m.ops || [];
    const full = m.full || ops.some(op => !op.path || !op.path.length);
    const sceneOps = full || ops.some(op => op.path && op.path[0] === 'scenes');
    if (sceneOps) {
      syncNames(st, b);
      // A composed scene this session has not built or not seen yet, or one whose record moved on without this window
      // (a restore): it is built again from the record.
      const have = linkedScenes(b);
      const all = studioView();
      const need = st.scenes.some(sc => { const key = keyOf(sc.id); return isComposed(sc) ? (!have[key] || !inSync(key, sc)) : (all && !have[key]); });
      if (need) build(); else retire();
    }
    // A take made without Broadcast: Broadcast follows it.
    if (!full && !X.taking && ops.some(op => op.path && op.path[0] === 'settings' && op.path[1] === 'scene') && !(st.cue && st.cue.via === 'broadcast')) follow();
  }
  function visibility(active) {
    timers(!!active);
    if (active) { X.bcPvwSeen = undefined; watch(); changed(); }
  }
  function dispose() {
    timers(false);
    clearTimeout(X.wbTimer); clearTimeout(X.pvwPush);
    window.removeEventListener('storage', onStorage);
    subscribe(null);
    X.monitors.forEach(mo => { try { mo.dispose(); } catch (e) { /* closing */ } });
    bdDrop(); clearTimeout(BD.soon); BD.soon = 0; clearInterval(BD.timer); BD.timer = 0;
    tfStop();                                                   // the T-fader (signing-tfader-2026-11-17)
    ctDrop();                                                   // the editing strip (signing-ctools-2026-11-17)
    ctx = null;
  }

  /* ================================================================ the composer (COMPOSE §3.2, phase 2b)
     The composed scene in Sign's Preview is the one being edited. Inspector › Show › Layers lists its layers (front
     first) with + Add and the selected layer's settings; the Preview monitor carries the selection frame. Every gesture
     is one Broadcast item operation through the bridge, so Broadcast's own rules apply (a locked layer refuses a move)
     and the write-back keeps the record. Editing never changes the audience picture: Take does. The composer keeps its
     own undo (Ctrl+Z in the Layers section or on the Preview); edits made in Broadcast's editor are undone there. */
  const FITS = [['contain', 'Fit'], ['cover', 'Fill'], ['stretch', 'Stretch'], ['off', 'Original size']];
  const SIGN_KINDS = { programme: 'Sign scene', signature: 'Live signature', page: 'Page', plate: 'Signer plate', celebration: 'Celebration' };
  const SIGN_HOLDS = [[0, 'Until the next signer'], [5, '5 seconds'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute'], [300, '5 minutes']];
  const SIGN_INKS = [['', 'The project’s ink'], ['#FFFFFF', 'White'], ['#F2C14E', 'Gold'], ['#0B0C10', 'Black']];
  const E = { key: null, sceneId: null, data: null, sig: '', sel: null, undo: [], busy: false, stamp: 0, sections: new Set(), stages: new Set(), catalog: null, cams: null, chain: Promise.resolve() };

  function editScene() {
    const st = state(), a = scenesApi();
    if (!st || !a || typeof a.pvw !== 'function') return null;
    const sc = M.scene(st, a.pvw());
    return isComposed(sc) ? sc : null;
  }
  function editRefresh(force) {
    const sc = editScene(), l = link(), b = l.state === 'ready' ? l.bridge : null, key = sc ? keyOf(sc.id) : null;
    let data = null;
    if (sc && b) { try { const r = local(b.layers(key)); if (r && r.ok) data = r; } catch (e) { data = null; } }
    const sig = JSON.stringify(data);
    if (!force && key === E.key && sig === E.sig) { if (bdSync()) { E.sections.forEach(s => s.paint()); E.stages.forEach(s => s.paint()); } return; }
    if (key !== E.key) E.sel = null;
    E.key = key; E.sceneId = sc ? sc.id : null; E.data = data; E.sig = sig;
    if (E.sel && !(data && data.layers.some(x => x.id === E.sel))) E.sel = null;
    bdSync();                                                   // Broadcast's own docks (signing-broadcast-docks-2026-11-17)
    E.sections.forEach(s => s.paint()); E.stages.forEach(s => s.paint());
  }
  const layerOf = id => (E.data && id && E.data.layers.find(x => x.id === id)) || null;
  /* Layer ids front first (Broadcast's order is bottom to top and may hold artwork pieces made in Broadcast). */
  const frontFirst = () => E.data ? E.data.order.filter(id => layerOf(id)).reverse() : [];
  function editSelect(id) { E.sel = layerOf(id) ? id : null; bdSelect(); E.sections.forEach(s => s.paint()); E.stages.forEach(s => s.paint()); }
  /* One operation: run(bridge, key) -> result; undo(bridge, key, result) puts it back. Operations run one after another
     in the order they were asked for, so a value typed while the previous one is still reaching Broadcast (or a quick
     Ctrl+Z) is never dropped. */
  function op(label, run, undo) {
    const next = E.chain.then(() => doOp(label, run, undo));
    E.chain = next.catch(() => null);
    return next;
  }
  async function doOp(label, run, undo) {
    const b = bridge(), key = E.key;
    if (!b || !key) return null;
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(String(can), { kind: 'warn' }); return null; }
    E.busy = true;
    try {
      const r = local(await run(b, key));
      if (!r || !r.ok) { if (r && r.message) ctx.toast(r.message, { kind: 'warn' }); return r; }
      if (undo) { E.undo.push({ label, key, run: () => undo(b, key, r) }); if (E.undo.length > 60) E.undo.shift(); }
      // Broadcast settles a creative-layer edit (fit, crop, opacity, effects) a moment after it resolves; the next queued
      // change waits for that, or back-to-back undos read a stale layer (measured 2026-11-13, m2 E6).
      await sleep(60);
      delete X.health[key];
      queueWriteBack(400);
      return r;
    } catch (e) { ctx.toast((e && e.message) || String(e), { kind: 'warn' }); return null; }
    finally { E.busy = false; editRefresh(true); changed(); }
  }
  /* The stage's live drag updates go straight to Broadcast; they wait for nothing queued. */
  const undoUpdate = (lid) => (b, key, r) => b.updateLayer(key, lid, r.before);
  const setLayer = (lid, label, patch) => op(label, (b, key) => b.updateLayer(key, lid, patch), undoUpdate(lid));
  /* A Sign layer's own settings (COMPOSE 5.2): Broadcast prepares the source again with them for this placement only. */
  const configureLayer = (lid, label, patch, opts) => op(label, (b, key) => b.configure(key, lid, patch, opts),
    (b, key, r) => r.unchanged ? { ok: true } : b.configure(key, lid, r.before, { label: r.beforeLabel }));
  function editUndo() {
    // Queued behind any change still on its way, so Ctrl+Z always undoes the last change asked for.
    const next = E.chain.then(async () => {
      const u = E.undo.pop();
      if (!u) { ctx.toast(BD.on ? 'Nothing of Sign’s own to undo. A change made in Sources or the Layer Inspector is undone with the Undo key there.' : 'Nothing to undo in these layers.'); return; }
      if (u.key !== E.key) { E.undo.push(u); ctx.toast('That change belongs to another composed scene. Put it in Preview to undo it.', { kind: 'warn' }); return; }
      await doOp('Undo', () => u.run(), null);
      if (Studio.announce) Studio.announce('Undone: ' + u.label);
    });
    E.chain = next.catch(() => null);
    return next;
  }
  async function editRemove(lid) {
    const ly = layerOf(lid);
    if (!ly) return;
    if (ly.locked) { ctx.toast('Unlock ' + ly.label + ' before removing it.', { kind: 'warn' }); return; }
    const sceneId = E.sceneId;
    await op('Remove ' + ly.label, (b, key) => b.remove(key, lid), async (b, key, r) => {
      const def = tableOf(state())[r.removed.sourceKey] || X.defs[r.removed.sourceKey] || {};
      return addSource(sceneId, def, { sourceKey: r.removed.sourceKey, id: r.removed.id, settings: r.removed.settings, order: r.removed.order });
    });
  }
  /* forScene: the composed scene it was asked for (a template is read and imported while Preview may change). */
  async function editAdd(def, forScene) {
    const sceneId = forScene || E.sceneId;
    if (!sceneId) return null;
    const r = await addSource(sceneId, def);
    if (!r || !r.ok) { if (r && r.message) ctx.toast(r.message, { kind: r.limit ? 'warn' : 'error' }); editRefresh(true); return r; }
    const key = keyOf(sceneId);
    E.undo.push({ label: 'Add ' + (def.label || 'source'), key, run: () => bridge().remove(key, r.id) });
    editRefresh(true);
    if (E.key === key) editSelect(r.id);
    return r;
  }
  /* A designed page from Templates (a certificate, a cover, a programme…) as artwork of this scene: the Templates dialog
     picks the design, the gallery's own import makes it a page of the project (one Sign undo step, Everything editable),
     and a Page layer of this scene shows it on its paper, on top, with live ink in its signature fields where the design
     has them. Move and size it on the Preview like any layer. */
  const galleryPick = () => { const g = Studio.module('gallery'); return !!(g && typeof g.pick === 'function' && typeof g.startFrom === 'function'); };
  async function addFromTemplate() {
    const sceneId = E.sceneId, g = Studio.module('gallery');
    if (!sceneId) { ctx.toast('Put a composed scene in Preview first.', { kind: 'warn' }); return null; }
    if (!galleryPick()) { if (Studio.has && Studio.has('gallery.open')) Studio.run('gallery.open', { use: 'new' }); return null; }
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(String(can), { kind: 'warn' }); return null; }
    const item = await g.pick({ returnFocus: document.activeElement });
    if (!item) return null;                                   // Cancel, Esc or the close box
    const r = await g.startFrom(item, { editable: true });
    if (!r || !r.ok || !r.pageId) return null;                // the gallery has said why
    const st = state(), n = st ? M.pageIndex(st, r.pageId) : -1, p = st ? M.page(st, r.pageId) : null;
    if (!p) return null;
    const label = ('Page ' + (n + 1) + ' · ' + String(p.name || item.name || 'Template').trim()).slice(0, 120);
    return editAdd(penDef(label, { layer: 'page', page: r.pageId, background: 'paper' }), sceneId);
  }
  const penDef = (label, config) => ({ type: 'signing', label, config: Object.assign({ project: '@self', channel: '@current' }, config) });
  function pageName(p, n) { return 'Page ' + (n + 1) + (p.name && p.name !== 'Page ' + (n + 1) ? ' · ' + p.name : ''); }
  function moveLayer(lid, direction) {
    return op('Move ' + ((layerOf(lid) || {}).label || 'layer'), (b, key) => b.order(key, lid, direction), (b, key, r) => b.reorder(key, r.before));
  }
  /* What + Add offers: Sign's own pictures first, then the project's media, colour and text, a camera, and Broadcast. */
  function addChoices() {
    const st = state(), out = [];
    if (!st) return out;
    // See-through pen layers (the Sign source's layer setting, COMPOSE 5.1): the ink as it is written, the page being
    // signed, who is signing and the celebration; then the ready-made Sign scenes as one layer each.
    const pen = penDef;
    out.push({ group: 'Sign', label: 'Live signature · whoever is signing', def: pen('Live signature', { layer: 'signature', signer: 'session', outline: true }) });
    out.push({ group: 'Sign', label: 'Page · the page being signed', def: pen('Page', { layer: 'page', page: 'session' }) });
    out.push({ group: 'Sign', label: 'Signer plate · now signing', def: pen('Signer plate', { layer: 'plate', signer: 'session' }) });
    out.push({ group: 'Sign', label: 'Celebration · when a page is completed', def: pen('Celebration', { layer: 'celebration' }) });
    const signScenes = (st.scenes || []).filter(s => s && s.type !== 'composed');
    signScenes.forEach(s => out.push({ group: 'Sign', label: 'Sign scene · ' + nameOf(s),
      def: { type: 'signing', label: 'Sign scene · ' + nameOf(s), config: { project: '@self', channel: '@current', follow: 'scene', scene: s.id } } }));
    // Any page of the project as artwork (on its paper, with live ink in its fields), and a new one from Templates.
    (st.content.pages || []).forEach((p, n) => { const name = pageName(p, n).slice(0, 120); out.push({ group: 'Pages', label: name, def: pen(name, { layer: 'page', page: p.id, background: 'paper' }) }); });
    if (galleryPick()) out.push({ group: 'Pages', label: 'From a template… (certificate, cover, programme)', template: true });
    (st.content.media || []).filter(m => m.kind === 'image' || m.kind === 'video').forEach(m => out.push({ group: 'Project media', label: m.name || m.file || 'Media',
      def: { type: m.kind === 'video' ? 'media' : 'image', label: m.name || m.file || 'Media', config: {}, media: m.id } }));
    out.push({ group: 'Graphics', label: 'Colour', def: { type: 'color', label: 'Colour', config: { color: '#1B2A44' } } });
    out.push({ group: 'Graphics', label: 'Text', def: { type: 'text', label: 'Text', config: { text: 'Your text', color: '#FFFFFF', size: 96 } } });
    (E.cams && E.cams.length ? E.cams : [{ label: '' }]).forEach(c => out.push({ group: 'Camera', label: c.label ? 'Camera · ' + c.label : 'Camera (first available)',
      def: { type: 'camera', label: c.label || 'Camera', config: { resolution: '1280x720', fps: 30, audio: false }, match: { deviceLabel: c.label || '' } } }));
    out.push({ group: 'Broadcast', label: 'All Broadcast sources…', more: true });
    return out;
  }
  /* Broadcast's own Add Source window, here in Sign, for the composed scene in Preview: every source type Broadcast has,
     with its own preparation, device list and permissions. What it adds becomes a layer of the scene, and the record
     learns it by the write-back. An older Broadcast without the bridge's openPicker opens its editor instead. */
  function openSourcePicker(type) {
    const b = bridge();
    if (!b || !E.key) { ctx.toast(E.key ? link().text : 'Put a composed scene in Preview first.', { kind: 'warn' }); return false; }
    if (typeof b.openPicker !== 'function') { openInBroadcast(E.sceneId, 'add'); return false; }
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(String(can), { kind: 'warn' }); return false; }
    // What it adds is selected (as in Broadcast) and is one step of this composer's undo.
    const key = E.key, had = new Set(E.data ? E.data.layers.map(x => x.id) : []);
    const onAdded = () => {
      editRefresh(true);
      const fresh = E.key === key && E.data ? E.data.layers.filter(x => !had.has(x.id)) : [];
      fresh.forEach(ly => { had.add(ly.id); E.undo.push({ label: 'Add ' + ly.label, key, run: () => bridge().remove(key, ly.id) }); });
      if (E.undo.length > 60) E.undo.splice(0, E.undo.length - 60);
      delete X.health[key];
      queueWriteBack(400);
      changed();
      if (fresh.length) editSelect(fresh[fresh.length - 1].id);
    };
    const r = local(b.openPicker(key, document, { type: type || '', onAdded }));
    if (!r || !r.ok) { ctx.toast((r && r.message) || 'Add Source could not open.', { kind: 'warn' }); return false; }
    return true;
  }
  async function loadCameras() {
    const b = bridge();
    if (!b || typeof b.cameras !== 'function') return;
    try { const r = local(await b.cameras()); const list = r && (r.cameras || r.devices || (Array.isArray(r) ? r : null)); E.cams = Array.isArray(list) ? list.filter(c => c && c.label).map(c => ({ label: String(c.label) })) : null; }
    catch (e) { E.cams = null; }
  }
  function keyUndo(e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.stopPropagation(); editUndo(); return true; }
    return false;
  }

  /* ---- the layer list: the Sources dock (Show layout, as Broadcast's Sources) and Inspector › Show › Layers ---- */
  const hintEl = t => ui.el('div', 'sg-row-hint sg-in-hint', { text: t });
  function iconKey(label, pressed, onClick, cls) {
    const b = ui.el('button', 'sg-cmp-key ' + (cls || ''), { type: 'button', title: label, 'aria-label': label });
    if (pressed !== null) b.setAttribute('aria-pressed', String(!!pressed));
    b.addEventListener('click', e => { e.stopPropagation(); onClick(); });
    return b;
  }
  function renameLayer(row, ly, repaint) {
    const input = ui.el('input', 'sg-cmp-rename', { type: 'text', value: ly.label, 'aria-label': 'Layer name', maxlength: '120' });
    const label = row.querySelector('.sg-cmp-name');
    label.replaceWith(input); input.focus(); input.select();
    let done = false;
    const finish = keep => { if (done) return; done = true; const v = input.value.trim(); if (keep && v && v !== ly.label) setLayer(ly.id, 'Rename ' + ly.label, { label: v }); else repaint(); };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
  }
  /* What each layer is, as Broadcast's source rows show it: an icon by its source type (SHOWAVE's control icons), the pen
     for Sign's own layers. */
  const TYPE_ICONS = { signing: ['signing'], image: ['image'], media: ['video', 'image'], 'video-slideshow': ['video', 'image'], slideshow: ['image'],
    camera: ['camera', 'video'], color: ['color', 'frame'], text: ['text', 'lower-third'], 'lower-third': ['lower-third'], screen: ['screen', 'monitor'],
    window: ['screen', 'monitor'], game: ['screen', 'monitor'], browser: ['browser', 'globe'], html: ['browser', 'globe'], scene: ['layers'], ndi: ['ndi', 'video'] };
  const TYPE_NAMES = { image: 'Image', media: 'Video', 'video-slideshow': 'Video playlist', slideshow: 'Slideshow', camera: 'Camera', color: 'Colour', text: 'Text',
    screen: 'Screen capture', window: 'Window capture', game: 'Game capture', browser: 'Browser page', html: 'HTML page', scene: 'Scene', ndi: 'NDI', empty: 'Missing source' };
  function typeIcon(ly) {
    const I = window.OpenLiveControlIcons, sign = ly.type === 'signing';
    const name = (TYPE_ICONS[ly.type] || []).find(n => I && typeof I.has === 'function' && I.has(n)) || 'layers';
    const what = sign ? 'Sign · ' + (SIGN_KINDS[(ly.sign && ly.sign.layer) || 'programme'] || 'Sign') : TYPE_NAMES[ly.type] || String(ly.type || 'Source');
    return ui.el('span', 'sg-cmp-type' + (sign ? ' is-sign' : ''), { title: what, 'aria-hidden': 'true', 'data-type': ly.type || '' }, [ui.icon(name)]);
  }
  /* ---- One Add source for every scene (signing-add-source-2026-11-17) ----
     The Add source key opens one list: Sign's own signing sources first, then this project's pages and media, then every
     source kind of SHOWAVE Broadcast in Broadcast's own groups and words (asked from Broadcast each time, so the list is
     always Broadcast's). A Broadcast kind opens Broadcast's own Add Source window on that kind, here in Sign.
     On a ready-made scene (Welcome, Signing, Showcase, a film, Black) the same key works: the first source makes a scene
     of sources right after it, with the ready-made scene as its bottom layer (the approved wrapper, kept and editable),
     puts it in Preview and adds the chosen source on top. The ready-made scene itself is not changed. */
  const KIND_GROUPS = [['capture', 'Capture'], ['media', 'Media'], ['graphics', 'Graphics']];
  function broadcastKinds() {
    const b = bridge();
    if (!b || typeof b.pickerTypes !== 'function') return null;
    try { const r = local(b.pickerTypes()); return r && r.ok && Array.isArray(r.types) && r.types.length ? r.types : null; } catch (e) { return null; }
  }
  /* One choice of the list, on the composed scene in Preview: {def} a ready definition, {template: true}, {kind} a
     Broadcast kind (its window opens on it) or {more: true} (its window, on the whole list). */
  function runAdd(c) {
    if (!c) return;
    if (c.more) openSourcePicker(); else if (c.kind) openSourcePicker(c.kind); else if (c.template) addFromTemplate(); else if (c.def) editAdd(c.def);
  }
  function addMenu(anchor, run) {
    const st = state();
    if (!st || !anchor || !anchor.isConnected) return;
    if (!E.cams) loadCameras();
    const choices = addChoices(), by = g => choices.filter(c => c.group === g), item = c => ({ label: c.label, run: () => run(c) });
    const isScene = c => !!(c.def && c.def.config && c.def.config.follow === 'scene');
    const sign = by('Sign'), scenes = sign.filter(isScene);
    const items = [{ header: 'Signing' }].concat(sign.filter(c => !isScene(c)).map(item));
    // Each signatory as a source of this ready-made scene, placed straight in it (sign-signatory-sources-2026-11-22).
    const pv0 = scenesApi() && typeof scenesApi().pvw === 'function' ? M.scene(st, scenesApi().pvw()) : null;
    const own = pv0 && pv0.type !== 'composed' && typeof SS.signatorySourceItems === 'function' ? SS.signatorySourceItems(st, pv0) : [];
    if (own.length) items.splice(1, 0, { label: 'Signatory', icon: 'signing', detail: 'their signature, name and role, in this scene', sub: own });
    if (scenes.length) items.push({ label: 'Sign scene', detail: 'a ready-made scene as one layer', sub: scenes.map(c => ({ label: c.label.replace(/^Sign scene · /, ''), run: () => run(c) })) });
    const pages = by('Pages').filter(c => !c.template), tpl = by('Pages').find(c => c.template), media = by('Project media');
    if (pages.length || media.length || tpl) items.push({ sep: true }, { header: 'This project' });
    if (pages.length) items.push({ label: 'Page', detail: 'on its paper, with live ink', sub: pages.map(item) });
    if (media.length) items.push({ label: 'Project media', detail: 'images and films', sub: media.map(item) });
    if (tpl) items.push({ label: 'From a template…', detail: 'certificate, cover, programme', run: () => run(tpl) });
    items.push({ sep: true }, { header: 'Every Broadcast source' });
    const kinds = broadcastKinds();
    if (kinds) {
      KIND_GROUPS.forEach(([id, label]) => {
        // Broadcast's "Sign · live autograph" is the Signing group above.
        const list = kinds.filter(k => k.category === id && k.id !== 'signing');
        if (list.length) items.push({ label, detail: list.length + ' kinds', sub: list.map(k => ({ label: k.label, title: k.help || null, disabled: k.why || false, run: () => run({ kind: k.id }) })) });
      });
    } else {
      const l = link();
      if (l.state === 'off' || l.state === 'starting') {
        // Broadcast has not been opened in this app session: opening this list starts it in the background, and its
        // kinds are listed the next time the list opens. All sources below waits for it.
        startBroadcast({ quiet: true }).then(() => {}, () => {});
        items.push({ label: 'Broadcast is starting…', detail: 'its sources are listed in a moment', disabled: 'Broadcast is starting in the background. Open this list again in a moment.' });
      } else by('Graphics').concat(by('Camera')).forEach(c => items.push(item(c)));   // an older Broadcast: Sign's own quick sources
    }
    items.push({ sep: true }, { label: 'All sources…', detail: 'search, or reuse a source', run: () => run({ more: true }) });
    ui.menu(anchor, items, { className: 'sg-cmp-addmenu' });
  }
  function addKey(off, run) {
    const key = ui.button({ label: 'Add source', icon: 'plus', small: true, primary: true, caret: true, soft: true, className: 'sg-cmp-addkey',
      title: 'Add a source to this scene: signing sources, this project’s pages and media, and every Broadcast source', onClick: () => addMenu(key, run) });
    key.setAttribute('aria-haspopup', 'menu');
    key.dataset.sgMenuAnchor = '';
    if (off) key.setDisabled(off);
    return key;
  }
  /* The scene of sources that was made from a ready-made scene: it carries that scene's id (base), whatever it is
     renamed to. A composed scene that merely shows the scene as a layer is not it. */
  function wrapperOf(st, sc) { return st.scenes.find(c => isComposed(c) && c.base === sc.id) || null; }
  /* Puts a composed scene in Preview and waits until the composer edits it. -> true when it does. */
  async function editIn(sceneId, arm) {
    if (arm) { const a = scenesApi(); if (a && a.armPvw) a.armPvw(sceneId); }
    for (let n = 0; n < 80 && E.sceneId !== sceneId; n++) { await sleep(50); editRefresh(false); }
    editRefresh(true);
    return E.sceneId === sceneId;
  }
  /* A ready-made scene and a source: the first one makes a scene of sources right after it, holding it as its bottom
     layer; later ones go to that scene. */
  let wrapping = false;
  async function wrapAndAdd(sceneId, c) {
    if (wrapping) return null;
    const st = state(), sc = st && M.scene(st, sceneId);
    if (!sc || isComposed(sc)) return null;
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(String(can), { kind: 'warn' }); return null; }
    wrapping = true;
    try {
      // Sources are Broadcast's: where it has not been opened in this app session it is started first, in the background.
      let l = link();
      if (l.state === 'off' || l.state === 'starting') {
        ctx.toast('Opening Sign’s Studio for this scene…');
        await startBroadcast({ quiet: true });
        l = link();
      }
      if (l.state !== 'ready') { tellLink(l); return null; }
      const name = nameOf(sc), have = wrapperOf(st, sc);
      if (have) {
        if (!(await editIn(have.id, true))) { ctx.toast('Put “' + have.name + '” in Preview and add the source there.', { kind: 'warn' }); return null; }
        ctx.toast('“' + have.name + '” shows ' + name + ': the source goes there.');
        runAdd(c);
        return { ok: true, id: have.id };
      }
      const made = await createScene({ name: name + ' · sources', at: st.scenes.indexOf(sc) + 1, base: sc.id });
      if (!made || !made.ok || !made.id) return null;
      for (let n = 0; n < 60 && !M.scene(state(), made.id); n++) await sleep(50);
      const fresh = M.scene(state(), made.id);
      if (!fresh) { ctx.toast('The new scene did not reach the project. Try again.', { kind: 'warn' }); return null; }
      // Its bottom layer: the ready-made scene, whole (a Black scene needs none).
      if (sc.type !== 'black') {
        const base = await addSource(made.id, { type: 'signing', label: 'Sign scene · ' + name, config: { project: '@self', channel: '@current', follow: 'scene', scene: sc.id } });
        if (!base || !base.ok) ctx.toast((base && base.message) || 'Broadcast could not show ' + name + ' in the new scene.', { kind: 'warn' });
      }
      // It is in Preview (createScene arms it): once the composer edits it, the chosen source goes on top.
      if (!(await editIn(made.id, false))) { ctx.toast('“' + fresh.name + '” was made after ' + name + '. Put it in Preview and add the source there.', { kind: 'warn' }); return made; }
      ctx.toast('“' + fresh.name + '” was made after ' + name + (sc.type !== 'black' ? ': ' + name + ' is its bottom layer.' : '.'));
      runAdd(c);
      return made;
    } finally { wrapping = false; }
  }
  /* The Sources dock on a ready-made scene: Add source, and the scene itself as its one row. */
  function readyMadeParts(sc) {
    const name = nameOf(sc), black = sc.type === 'black', st = state(), have = st ? wrapperOf(st, sc) : null;
    // Its scene of sources, once there is one: a key to it, and new sources go there.
    const open = have ? ui.button({ label: 'Open “' + have.name + '”', small: true, className: 'sg-cmp-openwrap', title: 'Put “' + have.name + '” in Preview: ' + name + ' with its sources',
      onClick: () => { const a = scenesApi(); if (a && a.armPvw) a.armPvw(have.id); } }) : null;
    const bar = ui.el('div', 'sg-cmp-bar', null, [addKey(false, c => wrapAndAdd(sc.id, c)), open].filter(Boolean));
    const row = ui.el('div', 'sg-cmp-row sg-cmp-base', { role: 'listitem', title: 'Sign draws this picture. With a first source it becomes the bottom layer of a scene of sources.' }, [
      ui.el('span', 'sg-cmp-type is-sign', { 'aria-hidden': 'true' }, [ui.icon('signing')]),
      ui.el('span', 'sg-cmp-name', { text: black ? 'Black' : 'Sign scene · ' + name }), ui.el('span', 'sg-cmp-basetag', { text: 'ready-made' })]);
    const list = ui.el('div', 'sg-cmp-list', { role: 'list', 'aria-label': 'What this scene shows' }, [row]);
    const hint = hintEl(have ? '“' + have.name + '” shows ' + name + ' with its sources. A source added here goes there.'
      : black ? 'Add a source: a scene of sources is made right after this one.'
        : 'Add a source: a scene of sources is made right after ' + name + ', with ' + name + ' as its bottom layer. ' + name + ' itself stays as it is.');
    return [bar, list, hint];
  }
  /* + Add source (a native list: every choice reachable by keyboard), Undo and Open in Broadcast, and the composed scene's
     layers front first (show/hide, lock, status, rename, forward/backward, remove). repaint: the owner's paint. */
  function layerBarAndList(repaint) {
    // One list for every source (signing-add-source-2026-11-17): the Add source key (addMenu), then Undo and Open in Broadcast.
    const full = E.data.layers.length >= 32;
    const add = addKey(full ? 'A scene holds up to 32 sources in Broadcast.' : false, runAdd);
    const undo = ui.button({ label: 'Undo', icon: 'undo', small: true, title: 'Undo the last layer change (Ctrl+Z)', onClick: () => editUndo() });
    if (!E.undo.length) undo.setAttribute('aria-disabled', 'true');
    const open = ui.button({ label: 'Open in Broadcast', small: true, title: 'Effect settings, artwork and every Add Source type: Broadcast’s editor on this scene', onClick: () => openInBroadcast(E.sceneId) });
    const bar = ui.el('div', 'sg-cmp-bar', null, [add, undo, open]);
    const list = ui.el('div', 'sg-cmp-list', { role: 'listbox', 'aria-label': 'Layers, front first' });
    const ids = frontFirst();
    if (!ids.length) list.append(hintEl('No layers yet. Add a source.'));
    ids.forEach((id, i) => {
      const ly = layerOf(id), sel = id === E.sel;
      const row = ui.el('div', 'sg-cmp-row' + (sel ? ' is-sel' : '') + (ly.hidden ? ' is-hidden' : ''), { role: 'option', 'aria-selected': String(sel), tabindex: sel || (!E.sel && i === 0) ? '0' : '-1', 'data-id': id });
      const dot = ui.el('span', 'sg-cmp-dot' + (ly.status && ly.status.ok === false ? ' is-bad' : ''), { title: ly.status && ly.status.ok === false ? (ly.status.why || 'Not ready') : 'Ready', 'aria-hidden': 'true' });
      row.append(
        iconKey(ly.hidden ? 'Show ' + ly.label : 'Hide ' + ly.label, !ly.hidden, () => setLayer(id, (ly.hidden ? 'Show ' : 'Hide ') + ly.label, { hidden: !ly.hidden }), 'sg-cmp-eye'),
        iconKey(ly.locked ? 'Unlock ' + ly.label : 'Lock ' + ly.label, ly.locked, () => setLayer(id, (ly.locked ? 'Unlock ' : 'Lock ') + ly.label, { locked: !ly.locked }), 'sg-cmp-lock'),
        dot, typeIcon(ly), ui.el('span', 'sg-cmp-name', { text: ly.label, title: ly.status && ly.status.ok === false ? ly.label + ': ' + (ly.status.why || 'not ready') : ly.label }),
        iconKey('Move ' + ly.label + ' forward', null, () => moveLayer(id, 'forward'), 'sg-cmp-up'),
        iconKey('Move ' + ly.label + ' backward', null, () => moveLayer(id, 'backward'), 'sg-cmp-down'),
        iconKey('Remove ' + ly.label, null, () => editRemove(id), 'sg-cmp-del'));
      row.addEventListener('click', () => editSelect(id));
      row.addEventListener('dblclick', e => { if (e.target.closest('button')) return; renameLayer(row, ly, repaint); });
      list.append(row);
    });
    list.addEventListener('keydown', e => {
      if (keyUndo(e)) return;
      const row = e.target.closest && e.target.closest('.sg-cmp-row'); if (!row || e.target !== row) return;
      const at = ids.indexOf(row.dataset.id);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.altKey) { moveLayer(row.dataset.id, e.key === 'ArrowUp' ? 'forward' : 'backward'); return; }
        const next = ids[Math.max(0, Math.min(ids.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; editSelect(next);
        const n = list.querySelector('[data-id="' + next + '"]'); if (n) n.focus();
      } else if (e.key === 'Delete') { e.preventDefault(); editRemove(row.dataset.id); }
      else if (e.key === 'F2') { e.preventDefault(); renameLayer(row, layerOf(row.dataset.id), repaint); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editSelect(row.dataset.id); }
    });
    return { bar, list, ids };
  }
  /* ================================================================ the editing strip (signing-ctools-2026-11-17)
     As in SHOWAVE Broadcast's Studio, a strip across the top of the Show panels holds Broadcast's editing toolbar for the
     selected layer of the scene of sources in Preview: its own module, run by Broadcast on its Studio with the docks
     (Edit, Replace, Stroke, Corners, Crop, Flip, Animate, Transparency, Position, Eraser, BG remover, Undo, Redo; each a
     small card with a live preview of that layer, nothing changes before Apply). While no such layer can be edited the
     strip keeps its height and says why, so the panels never move as Preview changes. Only in the Show layout's Sign
     scenes view: the Broadcast Studio view has Broadcast's own toolbar, and Design has its own tools. */
  const CT = { strip: null, note: null };
  function ctTools() { if (!BD.ctools) BD.ctools = ui.el('section', 'sg-ct-tools', { hidden: true }); return BD.ctools; }
  function ctShown() {
    if (!ctx) return false;
    const lv = Studio.module('live');
    const layout = lv && typeof lv.layout === 'function' ? lv.layout() : 'design';
    const side = !!(lv && typeof lv.side === 'function' && lv.side());
    return layout === 'show' && !side && !covered();
  }
  function ctInit() {
    if (CT.strip || !ctx || !ui) return;
    const main = Studio.root && Studio.root.querySelector(':scope > .sg-main');
    if (!main) return;
    CT.note = ui.el('span', 'sg-ct-note');
    CT.strip = ui.el('div', 'sg-ct', { role: 'region', 'aria-label': 'Editing tools for the selected layer', hidden: true }, [ctTools(), CT.note]);
    main.before(CT.strip);
    E.sections.add({ paint: ctPaint });
    ctPaint();
  }
  function ctPaint() {
    if (!CT.strip) return;
    const show = ctShown();
    if (CT.strip.hidden === show) CT.strip.hidden = !show;
    const mounted = BD.on && BD.key === E.key;
    if (!mounted && BD.ctools && !BD.ctools.hidden) BD.ctools.hidden = true;     // Broadcast's toolbar shows itself while it can work
    const on = show && mounted && !!BD.ctools && !BD.ctools.hidden;
    CT.note.hidden = on;
    if (on) return;
    const st = state(), pv = pvwScene();
    const t = !st ? 'Editing tools: open or create a project first.' : !pv ? 'Editing tools: put a scene in Preview.'
      : !isComposed(pv) ? 'Editing tools work on a layer of a scene of sources: add a source to ' + nameOf(pv) + ' first.'
        : link().state === 'ready' ? 'Editing tools: select a source in Sources or on the Preview.' : link().text;
    if (CT.note.textContent !== t) CT.note.textContent = t;
  }
  function ctDrop() { if (CT.strip) { CT.strip.remove(); CT.strip = null; CT.note = null; } }
  /* Elements: Broadcast's own design library in this window, for the scene of sources in Preview (Preview's Elements key,
     Elements… at the top of Add sources). -> true when it opened. */
  function openElements() {
    if (!ctx) return false;
    const pv = pvwScene();
    if (!(BD.on && BD.key === E.key)) {
      ctx.toast(pv && !isComposed(pv) ? 'Elements go into a scene of sources: add a source to ' + nameOf(pv) + ' first.'
        : link().state === 'ready' ? 'Put a scene of sources in Preview first.' : link().text, { kind: 'warn' });
      return false;
    }
    let r = null;
    try { r = local(BD.bridge.openElements(document)); } catch (e) { r = null; }
    if (!r || !r.ok) { ctx.toast((r && r.message) || 'The elements library is unavailable.', { kind: 'warn' }); return false; }
    return true;
  }

  /* ================================================================ the T-fader (signing-tfader-2026-11-17)
     Sign's T-fader column holds SHOWAVE Broadcast's console: its meters and listen keys (openlive-monitor-audio.js, run
     by Broadcast on its audio engine through the bridge's mountConsole) around a T-bar that mixes the scene in Preview over
     Programme by hand on Broadcast's own engine, as Broadcast's T-bar does: move it away from the Programme end to mix,
     reach the other end to take (the record learns it as with Take, by the Linked Take), come back to cancel; Reset and
     Escape cancel; after a take the ends swap. Only while Broadcast runs the picture (a project with a scene of sources,
     or the Broadcast Studio view): with ready-made scenes only, the bar is greyed with a note and TAKE works as before.
     The meters repaint about fifteen times a second while the console is on screen; off screen nothing runs. A mix is a
     take in progress (X.taking) from its start to its end, as TAKE is: Broadcast's Preview is not followed meanwhile, and
     Sign's Preview is put back to Broadcast once it ends (settlePreview). */
  const TF = { el: null, console: null, input: null, value: null, start: null, end: null, reset: null, note: null, mounted: null,
    endpoint: 0, wanted: 0, busy: false, mixing: null, raf: 0, meterAt: 0, stateAt: 0 };
  const TF_TITLE = 'Move either way to mix Preview into Programme. Reach the other end to take Preview; come back to cancel. Arrow keys adjust, Home and End reach the ends, Escape cancels.';
  function tfSvg(d) {
    const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    p.setAttribute('d', d); s.append(p);
    return s;
  }
  /* One bus of Broadcast's console, as Broadcast's panel manager assembles it (openlive-areas.js): its name, the stereo
     meter, the listen key and the listening level in a small pop-up with the reading. */
  function tfBus(bus, short, name, volume) {
    const lane = (side, label) => ui.el('div', 'bc-audio-lane', null, [ui.el('span', '', { 'aria-hidden': 'true', text: label }),
      ui.el('div', 'bc-audio-track', { 'data-channel': side, role: 'meter', 'aria-label': name + ' ' + side + ' audio level', 'aria-valuemin': '-60', 'aria-valuemax': '0', 'aria-valuenow': '-60', 'aria-orientation': 'vertical' },
        [ui.el('i', 'bc-audio-fill'), ui.el('i', 'bc-audio-peak')])]);
    const scale = ui.el('div', 'bc-audio-scale', { 'aria-hidden': 'true' }, ['−60', '−30', '−12', '0'].map(t => ui.el('span', '', { text: t })));
    const button = ui.el('button', 'bc-listen-button', { type: 'button', 'aria-label': 'Listen to ' + name, 'aria-pressed': 'false' },
      [tfSvg('M3 9V7a5 5 0 0 1 10 0v2M3 8H2v5h3V8Zm10 0h1v5h-3V8Z'), ui.el('span', '', { text: 'Listen' }), ui.el('i', 'bc-listen-light', { 'aria-hidden': 'true' })]);
    const fader = ui.el('input', 'bc-listen-fader', { type: 'range', min: '0', max: '100', step: '1', value: String(volume), 'aria-label': name + ' listening volume' });
    const summary = ui.el('summary', '', { title: 'Adjust ' + name + ' listening volume' }, [ui.el('span', 'bc-volume-help', { text: name + ' listening volume ' }), ui.el('output', 'bc-volume-value', { text: volume + '%' })]);
    const level = ui.el('details', 'bc-console-level', { name: 'signing-monitor-level' }, [summary,
      ui.el('div', 'bc-console-level-controls', null, [ui.el('span', 'bc-console-level-title', { text: name + ' listening' }), ui.el('div', 'bc-fader-bed', null, [fader]),
        ui.el('div', 'bc-audio-readout', null, [ui.el('span', '', { text: 'Level · dBFS' }), ui.el('output', 'bc-audio-reading', { text: 'No audio' })])])]);
    level.addEventListener('keydown', e => { if (e.key === 'Escape' && level.open) { e.preventDefault(); e.stopPropagation(); level.open = false; summary.focus(); } });
    return ui.el('div', 'bc-monitor-audio', { 'data-monitor-audio': bus, role: 'group', 'aria-label': name + ' audio' }, [
      ui.el('span', 'bc-console-bus-name', { title: name + ' audio', 'aria-hidden': 'true', text: short }),
      ui.el('div', 'bc-audio-heading', null, [ui.el('div', 'bc-audio-identity', null, [ui.el('strong', '', { text: name + ' audio' }), ui.el('span', '', { text: bus === 'preview' ? 'Local cue' : 'Local' })])]),
      ui.el('div', 'bc-audio-meter-panel', null, [ui.el('div', 'bc-stereo-meter', null, [lane('left', 'L'), lane('right', 'R'), scale])]),
      ui.el('div', 'bc-audio-footer', null, [ui.el('span', '', { text: 'Local listening only' }), ui.el('span', 'bc-listen-state', { text: 'Listening muted · ' + volume + '%' })]),
      ui.el('div', 'bc-console-listen-controls', null, [button, ui.el('div', 'bc-audio-listening', null, [ui.el('label', 'bc-listen-volume', { text: 'Listen level' }), level])])]);
  }
  /* The T-bar rail, with Broadcast's ids (its T-bar rules address the two ends by them; they are unique in this page). */
  function tfRail() {
    TF.value = ui.el('output', '', { id: 'transitionTbarValue', text: '0%' });
    TF.input = ui.el('input', '', { id: 'transitionTbar', type: 'range', min: '0', max: '100', step: '1', value: '0', 'aria-label': 'Manual transition', 'aria-orientation': 'vertical', title: TF_TITLE });
    TF.start = ui.el('span', '', { id: 'transitionTbarStart', 'data-short': 'PGM', title: 'Programme', text: 'Programme' });
    TF.end = ui.el('span', '', { id: 'transitionTbarEnd', 'data-short': 'PVW', title: 'Preview', text: 'Preview' });
    let icon = null;
    try { const CI = window.OpenLiveControlIcons; if (CI && typeof CI.create === 'function') icon = CI.create('reset', document); } catch (e) { icon = null; }
    if (!icon) { icon = tfSvg('M3 5.5A5.5 5.5 0 1 1 2.5 9M2.5 2.5v3.5H6'); const p = icon.firstChild; p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.5'); p.setAttribute('stroke-linecap', 'round'); }
    TF.reset = ui.el('button', 'tb-btn bc-tbar-reset', { id: 'resetTransition', type: 'button', title: 'Reset manual transition', 'aria-label': 'Reset manual transition' }, [ui.el('span', '', { text: 'Reset' }), icon]);
    return ui.el('div', 'bc-crossfader-rail bc-crossfader-centred', null, [ui.el('div', 'bc-tbar', { role: 'group', 'aria-label': 'Manual transition controls' }, [
      ui.el('label', 'bc-tbar-title', { for: 'transitionTbar' }, [ui.el('span', 'bc-tbar-name-wide', { text: 'Crossfader' }), ui.el('span', 'bc-tbar-name-rail', { 'aria-hidden': 'true', text: 'Mix' }), TF.value]),
      TF.input, ui.el('div', 'bc-tbar-ends', { 'aria-hidden': 'true' }, [TF.start, TF.end]), TF.reset])]);
  }
  const tfAmount = () => Math.abs(TF.wanted - TF.endpoint) / 100;
  /* Someone signing on air (the signing scene of their page): the bar does not take their ink off the screen; TAKE asks first. */
  function tfSigning(st, target) {
    const sess = st.session, signer = sess && st.signers && st.signers[sess.signerId];
    if (!signer || !signer.marker || signer.signature) return '';
    const page = signer.marker.page, pgm = M.liveScene(st);
    if (!pgm || pgm.type !== 'signing' || pgm.page !== page) return '';
    if (target && target.type === 'signing' && target.page === page) return '';
    return M.displayName(st, signer) + ' is still signing on air. Use TAKE: it asks before taking the ink off the screen.';
  }
  /* Why the bar cannot start a mix now ('' when it can). */
  function tfWhy() {
    const st = state(), l = link(), pv = pvwScene();
    if (!st) return 'Open or create a project first.';
    if (!isShow(st)) return 'Mixing by hand runs on Broadcast: in a project with a scene of sources, or in the Broadcast Studio view. TAKE works here.';
    if (l.state !== 'ready') return l.text;
    if (!pv) return 'Put a scene in Preview to mix it in.';
    if (pv.id === (st.settings.scene || null)) return 'The scene in Preview is on air.';
    const can = Studio.canEdit();
    if (can !== true) return String(can);
    if (X.taking) return 'Taking…';
    return '';
  }
  async function tfMove(v) {
    TF.wanted = Math.max(0, Math.min(100, Math.round(+v || 0)));
    if (TF.busy) { tfPaint(); return; }                    // the mix is being prepared: it starts at the latest position
    if (TF.mixing) { tfApply(); return; }
    if (tfAmount() > 0) await tfBegin(); else tfPaint();
  }
  async function tfBegin() {
    const why = tfWhy(), st = state(), pv = pvwScene(), ink = !why && st ? tfSigning(st, pv) : '';
    if (why || ink) {
      TF.wanted = TF.endpoint; tfPaint();
      if (why !== 'Taking…') ctx.toast(ink || why, { kind: 'warn' });
      return;
    }
    TF.busy = true; X.taking = true; tfPaint();
    try {
      const b = bridge(), e = await ensure(st, pv);
      if (!e.ok) throw Error(e.message);
      // The audience may still see Sign's own picture: Broadcast's Programme is first cut to the scene on air, as for TAKE.
      await handOver(st, b, pv);
      const r = local(await b.beginManual(e.key, { isCurrent: () => { const now = pvwScene(); return !!now && now.id === pv.id; } }));
      if (!r || !r.ok) throw Error((r && r.message) || 'Broadcast could not prepare the mix. Programme is unchanged.');
      TF.mixing = { key: e.key, sceneId: pv.id };
    } catch (err) {
      TF.mixing = null; TF.wanted = TF.endpoint;
      ctx.toast((err && err.message) || 'Broadcast could not prepare the mix. Programme is unchanged.', { kind: 'warn' });
    } finally { TF.busy = false; if (!TF.mixing) tfEnd(); }
    if (TF.mixing) tfApply(); else tfPaint();             // the bar may have moved on meanwhile, or come back to its end
  }
  /* A mix ended without a take: the take in progress ends, and Sign's Preview goes back to Broadcast. */
  function tfEnd() { X.taking = false; settlePreview(); }
  function tfApply() {
    const m = TF.mixing, b = bridge();
    if (!m) { tfPaint(); return; }
    const amount = tfAmount();
    let r = null;
    try { r = b ? local(b.setManual(amount)) : null; } catch (e) { r = null; }
    if (!r || !r.ok) {
      TF.mixing = null; TF.wanted = TF.endpoint; tfEnd();
      ctx.toast((r && r.message) || 'Broadcast stopped the mix. Programme is unchanged.', { kind: 'warn' });
    } else if (amount === 0) { TF.mixing = null; tfEnd(); Studio.announce('Back to Programme. Preview was not taken.'); }
    else if (r.taken) { TF.mixing = null; TF.endpoint = TF.wanted; tfTaken(m); }
    tfPaint();
  }
  /* The bar reached the other end: Broadcast took the scene; the record learns it as with TAKE, then TAKE's steps. */
  async function tfTaken(m) {
    X.taking = true;
    try {
      const done = await linkProgramme('take');
      if (!done || !done.ok) { ctx.toast(CONFLICT_TAKE, { kind: 'warn' }); return; }
      const st = state(), sc = st && M.scene(st, m.sceneId);
      Studio.announce('On air: ' + (sc ? labelOf(st, sc) : 'the scene in Preview'));
      if (st && Studio.prefs && typeof Studio.prefs.get === 'function' && Studio.prefs.get('autoAdvance')) {
        const i = st.scenes.findIndex(s => s.id === m.sceneId), next = i >= 0 ? st.scenes[i + 1] : null, a = scenesApi();
        if (a && typeof a.armPvw === 'function') a.armPvw(next ? next.id : m.sceneId);
      }
    } catch (e) { console.error('[Signing] the T-bar take was not recorded', e); }
    finally { X.taking = false; settlePreview(); tfPaint(); }
  }
  function tfReset() {
    const b = bridge(), was = !!TF.mixing;
    if (was && b) { try { local(b.cancelManual()); } catch (e) { /* Broadcast's page has gone */ } }
    TF.mixing = null; TF.wanted = TF.endpoint;            // while preparing, the mix is cancelled as soon as it is ready
    if (was) { tfEnd(); Studio.announce('Back to Programme. Preview was not taken.'); }
    tfPaint();
  }
  /* Without Broadcast's meters: empty meters and listen keys off, as Broadcast shows a bus with no audio. */
  function tfQuiet() {
    if (!TF.console) return;
    TF.console.querySelectorAll('[data-monitor-audio]').forEach(h => { h.dataset.state = 'empty'; h.dataset.listening = 'off'; });
    TF.console.querySelectorAll('[data-channel]').forEach(c => { c.style.setProperty('--audio-level', '0%'); c.style.setProperty('--audio-peak', '0%'); c.setAttribute('aria-valuenow', '-60'); });
    TF.console.querySelectorAll('.bc-audio-reading').forEach(o => { o.textContent = 'No audio'; });
    TF.console.querySelectorAll('.bc-listen-button').forEach(k => { k.disabled = true; k.setAttribute('aria-pressed', 'false'); });
    TF.console.querySelectorAll('.bc-listen-fader').forEach(f => { f.disabled = true; });
  }
  function tfMount(b) {
    if (TF.mounted === b) return;
    if (TF.mounted) { try { TF.mounted.unmountConsole(document); } catch (e) { /* its page has gone */ } TF.mounted = null; tfQuiet(); }
    if (!b || typeof b.mountConsole !== 'function') return;
    let r = null;
    try { r = local(b.mountConsole(document, TF.console)); } catch (e) { r = null; }
    if (r && r.ok) TF.mounted = b;
  }
  function tfLoop() {
    if (TF.raf || !TF.el) return;
    const step = t => {
      TF.raf = 0;
      if (!ctx || !TF.el || !bdShown(TF.el) || Studio.active === false) return;     // off screen nothing runs: the next paint starts it
      const b = TF.mounted;
      if (b && t - TF.meterAt > 66) {
        TF.meterAt = t;
        const pv = pvwScene();
        let r = null;
        try { r = b.refreshConsole(document, pv ? keyOf(pv.id) : null); } catch (e) { r = null; }
        if (!r || !r.ok) { TF.mounted = null; tfQuiet(); }
      }
      if (b && TF.mixing && !TF.busy && t - TF.stateAt > 250) {
        TF.stateAt = t;
        // A mix ended elsewhere (Reset in Broadcast, its scene removed there): the bar goes back to its end.
        let s = null;
        try { s = local(b.manualState()); } catch (e) { s = null; }
        if (!s || !s.ok || s.state.state !== 'manual') { TF.mixing = null; TF.wanted = TF.endpoint; tfEnd(); tfPaint(); }
      }
      TF.raf = requestAnimationFrame(step);
    };
    TF.raf = requestAnimationFrame(step);
  }
  function tfStop() {
    if (TF.raf) cancelAnimationFrame(TF.raf);
    TF.raf = 0;
    if (TF.mixing) tfReset();
    if (TF.mounted) { try { TF.mounted.unmountConsole(document); } catch (e) { /* closing */ } TF.mounted = null; }
  }
  function tfPaint() {
    if (!TF.el || !ctx) return;
    const st = state(), l = link(), b = l.state === 'ready' ? l.bridge : null, on = !!(st && b && isShow(st));
    tfMount(on ? b : null);
    const why = tfWhy(), live = !!(TF.mixing || TF.busy);
    TF.input.disabled = !!why && !live;
    TF.input.title = live || !why ? TF_TITLE : why;
    if (TF.input.value !== String(TF.wanted)) TF.input.value = String(TF.wanted);
    TF.input.style.setProperty('--tbar-position', TF.wanted + '%');
    const amount = Math.round(tfAmount() * 100);
    TF.value.textContent = amount + '%';
    TF.input.setAttribute('aria-valuetext', amount + '% Preview, ' + (100 - amount) + '% Programme');
    const low = TF.endpoint === 0;
    TF.start.textContent = low ? 'Programme' : 'Preview'; TF.end.textContent = low ? 'Preview' : 'Programme';
    TF.start.dataset.short = low ? 'PGM' : 'PVW'; TF.end.dataset.short = low ? 'PVW' : 'PGM';
    TF.start.title = TF.start.textContent; TF.end.title = TF.end.textContent;
    TF.reset.disabled = !live;
    TF.el.classList.toggle('is-off', !on);
    TF.el.classList.toggle('is-mixing', live);
    // A note only when the bar cannot work in this project or Broadcast is not ready; other reasons are in its tooltip.
    const note = live || !st ? '' : !isShow(st) || l.state !== 'ready' ? why : '';
    TF.note.hidden = !note;
    if (note && TF.note.textContent !== note) TF.note.textContent = note;
    tfLoop();
  }
  /* The T-fader column of the Show layout: tfader(host) -> {paint, dispose}. */
  function tfader(host) {
    if (!ctx || !ui || !host) return null;
    if (!TF.el) {
      TF.note = ui.el('div', 'sg-tf-note', { role: 'status', hidden: true });
      TF.console = ui.el('div', 'bc-transition-console', null, [tfBus('preview', 'PVW', 'Preview', 50), tfRail(), tfBus('programme', 'PGM', 'Programme', 100)]);
      TF.el = ui.el('div', 'bc-center ol-broadcast-panel ol-broadcast-crossfader sg-tf', { role: 'group', 'aria-label': 'T-fader: mix Preview into Programme by hand' }, [TF.console]);
      TF.input.addEventListener('input', () => { tfMove(TF.input.value); });
      TF.input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); tfReset(); } });
      TF.reset.addEventListener('click', () => tfReset());
      tfQuiet();
    }
    host.append(TF.el, TF.note);
    tfPaint();
    return { paint: tfPaint, dispose() { tfStop(); TF.el.remove(); TF.note.remove(); } };
  }

  /* ================================================================ Broadcast's own docks, here (signing-broadcast-docks-2026-11-17)
     For the composed scene in Preview, SHOWAVE Broadcast's own docks are shown in Sign's window, as Broadcast's bottom
     row: its Sources dock in Sign's Sources panel, its Source tools (Add sources, Effects & Generators, Media) in the
     Source tools panel, its Layer Inspector in the Layer inspector panel (or Inspector › Show › Layers when that panel
     is not on screen) and its handles on Sign's Preview monitor. They are Broadcast's modules, run by Broadcast (the
     bridge's mountDocks) on elements of this page, so every key, list, stage and rule is Broadcast's own. Sign keeps
     beside them what only Sign has: the Add source list (Sign sources and every Broadcast kind) and a Sign source's own
     settings. One set per window, for the scene in Preview: each dock is held by one place, the one on screen. It goes
     with the scene, the link or the Preview monitor, and then Sign's own list, settings form and frame are back; with a
     Broadcast that has no mountDocks those simply stay. Broadcast's page is hidden while Sign is in front and does not
     repaint these by itself: Sign refreshes them after every change, and about five times a second while they are on
     screen (row states, the stages' pictures). */
  const TOOLS_TYPE = 'signing-live-tools', LAYER_TYPE = 'signing-live-layer';     // the panels' area types (openlive-signing-live.js)
  const BD = { on: false, key: null, stage: null, bridge: null, refused: null, mounting: false, fx: false, soon: 0, timer: 0,
    wrap: null, root: null, inspWrap: null, props: null, layer: null, toolsWrap: null, drawers: null, add: null, fxHost: null, media: null,
    dock: null, section: null, tools: null };
  function bdHosts() {
    if (BD.wrap) return;
    BD.root = ui.el('section', 'bc-free-scene', { 'aria-label': 'Sources' });
    BD.wrap = ui.el('div', 'sg-bcd sg-bcd-sources bc-layer-docks', null, [ui.el('section', 'bc-sources-dock', { 'aria-label': 'Sources dock' }, [BD.root])]);
    BD.props = ui.el('div', 'bc-layer-properties');
    BD.inspWrap = ui.el('div', 'sg-bcd sg-bcd-inspector bc-layer-docks', null, [ui.el('section', 'bc-layer-inspector', { 'aria-label': 'Layer inspector' }, [BD.props])]);
    // Broadcast's Source tools dock with its own markup (its sheet styles these ids and classes): one drawer open at a time.
    BD.add = ui.el('div', '', { id: 'sourceAddChoices', 'aria-label': 'Embedded source choices' });
    BD.fxHost = ui.el('div', '', { id: 'effectsLibrary', 'aria-label': 'Effects and generators library' });
    BD.media = ui.el('section', 'bc-layer-media', { id: 'layerMediaDock', 'aria-label': 'Media playback', hidden: true });
    const drawer = (cls, label, title, text, host) => ui.el('details', cls, { 'aria-label': label }, [ui.el('summary', 'mon-head', { title, text }), host]);
    BD.drawers = {
      add: drawer('bc-source-add-drawer', 'Add sources side dock', 'Open or collapse Add sources', 'Add sources', BD.add),
      effects: drawer('bc-effects-drawer', 'Effects and generators side dock', 'Open or collapse Effects & Generators', 'Effects & Generators', BD.fxHost),
      media: drawer('bc-media-drawer', 'Media controls side dock', 'Open or collapse media playback and trim controls', 'Media', BD.media)
    };
    BD.drawers.media.hidden = true;
    BD.drawers.add.open = true;
    const elementsKey = ui.el('button', 'tb-btn sg-bct-elements', { type: 'button', title: 'Add photos, your images, shapes, frames and icons to Preview', text: 'Elements…' });   // (signing-ctools-2026-11-17)
    elementsKey.addEventListener('click', () => openElements());
    BD.drawers.add.insertBefore(elementsKey, BD.add);
    BD.toolsWrap = ui.el('div', 'sg-bcd sg-bcd-tools bc-layer-docks', null, [ui.el('section', 'bc-layer-center', { 'aria-label': 'Source tools dock' }, Object.values(BD.drawers))]);
    Object.values(BD.drawers).forEach(d => d.addEventListener('toggle', () => {
      if (d.open) Object.values(BD.drawers).forEach(o => { if (o !== d && o.open) o.open = false; });
      // The panel keeps one drawer open (its place has a fixed size): closing the open one brings Add sources back.
      else if (!Object.values(BD.drawers).some(o => o.open && !o.hidden)) BD.drawers.add.open = true;
      bdToolsSize();
      if (d.open && d === BD.drawers.effects && BD.on) { try { BD.bridge.refreshDocks(document, false); } catch (e) { /* at the next look */ } }
    }));
  }
  /* Broadcast sizes its drawers from its dock row's variables; here they follow the Source tools panel: the open drawer
     takes the panel's width less a 24 px strip for each closed one, every drawer the panel's height. */
  function bdToolsSize() {
    const w = BD.toolsWrap, box = w && w.parentElement;
    if (!box || !w.isConnected) return;
    const W = Math.floor(box.clientWidth), H = Math.floor(box.clientHeight);
    if (!W || !H) return;
    const shown = Object.values(BD.drawers).filter(d => !d.hidden), open = shown.find(d => d.open), strip = 24;
    const px = d => (d.hidden ? 0 : d === open ? Math.max(strip, W - strip * (shown.length - 1)) : strip) + 'px';
    w.style.setProperty('--layer-dock-height', H + 'px');
    w.style.setProperty('--source-choices-width', px(BD.drawers.add));
    w.style.setProperty('--effects-controls-width', px(BD.drawers.effects));
    w.style.setProperty('--media-controls-width', px(BD.drawers.media));
  }
  /* The Media drawer shows while Broadcast has playback controls for the selected source in it (Present for slides). */
  function bdMedia() {
    const d = BD.drawers && BD.drawers.media;
    if (!d) return;
    const has = !BD.media.hidden && !!BD.media.firstElementChild, label = has && BD.media.querySelector('.bc-present-player') ? 'Present' : 'Media';
    const sum = d.querySelector('summary');
    if (sum && sum.textContent !== label) sum.textContent = label;
    if (d.hidden === !has) return;
    d.hidden = !has;
    if (!has && d.open) { d.open = false; BD.drawers.add.open = true; }
    bdToolsSize();
  }
  function bdDrawer(name) {
    const d = BD.drawers && BD.drawers[name];
    if (!d) return;
    if (name === 'media') bdMedia();
    if (!d.hidden) d.open = true;
  }
  /* Brings a panel forward (its tab, in the Show layout's bottom row); else(): when it cannot. After the current task. */
  function bdReveal(type, otherwise) {
    setTimeout(() => {
      if (!ctx) return;
      let ok = false;
      try { ok = Studio.has('panel.reveal') && Studio.run('panel.reveal', { type }) === true; } catch (e) { ok = false; }
      if (!ok && otherwise) otherwise();
    }, 0);
  }
  /* What Broadcast's docks tell Sign (called from Broadcast's page). */
  const bdCalls = {
    enabled: () => Studio.canEdit() === true,
    // An edit made in Broadcast's docks: Sign's view of the layers, the record (write-back) and the thumbnails follow.
    change: () => {
      if (BD.key) delete X.health[BD.key];
      if (BD.soon) return;
      BD.soon = setTimeout(() => { BD.soon = 0; if (!ctx) return; editRefresh(true); queueWriteBack(400); changed(); }, 40);
    },
    // The row selected in Broadcast's dock or on the Preview is Sign's selected layer (a Sign source's settings follow),
    // and the Layer inspector comes forward for it, as in Broadcast.
    select: s => {
      if (BD.mounting || !ctx) return;
      const id = s && typeof s.id === 'string' ? s.id : null;
      if (id === E.sel) return;
      E.sel = id;
      if (id) bdReveal(LAYER_TYPE);
      if (id && !layerOf(id)) { editRefresh(true); return; }      // a row Broadcast has just added: the fresh layers, then the paint
      E.sections.forEach(x => x.paint()); E.stages.forEach(x => x.paint());
    },
    // Broadcast's Add source key opens Sign's one list (signing sources, this project, every Broadcast kind).
    add: () => {
      if (!ctx) return;
      if (E.data && E.data.layers.length >= 32) { ctx.toast('A scene holds up to 32 sources in Broadcast.', { kind: 'warn' }); return; }
      addMenu((BD.root && BD.root.querySelector('.bc-source-toolbar [aria-label="Add source"]')) || BD.root, runAdd);
    },
    open: () => { if (ctx && E.sceneId) openInBroadcast(E.sceneId); },
    inspect: () => bdReveal(LAYER_TYPE, () => { if (BD.inspWrap && BD.inspWrap.isConnected) BD.inspWrap.scrollIntoView({ block: 'nearest' }); }),
    effects: () => { bdDrawer('effects'); bdReveal(TOOLS_TYPE); },
    media: () => { bdDrawer('media'); bdReveal(TOOLS_TYPE); },
    // The editing toolbar shows while the strip is on screen; the importer says how a drop or an element went.
    tools: () => ctShown(),
    status: s => {
      if (!ctx || !s || !s.message) return;
      if (s.state === 'error' || s.state === 'cancelled') ctx.toast(s.message, { kind: 'warn' });
      else if (s.state === 'ready') Studio.announce(s.message);
    }
  };
  function bdDrop(repaint) {
    if (!BD.on) return;
    const b = BD.bridge;
    BD.on = false; BD.key = null; BD.stage = null; BD.bridge = null; BD.fx = false;
    if (BD.quick) { try { BD.quick.dispose(); } catch (e) { /* its page is gone */ } BD.quick = null; }
    try { if (b && typeof b.unmountDocks === 'function') b.unmountDocks(document); } catch (e) { /* Broadcast's page has gone */ }
    [BD.root, BD.props, BD.add, BD.fxHost, BD.media].forEach(n => { if (n) n.replaceChildren(); });
    if (BD.media) BD.media.hidden = true;
    bdMedia();
    E.stages.forEach(s => { if (s.bc) s.bc.replaceChildren(); });
    if (repaint && ctx) { E.sections.forEach(s => s.paint()); E.stages.forEach(s => s.paint()); }
  }
  function bdSelect() { if (BD.on) { try { BD.bridge.selectInDocks(document, E.sel); } catch (e) { /* at the next look */ } } }
  /* Mounts, keeps or lets go Broadcast's docks for the scene in Preview. While they are mounted, the row selected in
     Broadcast's dock is Sign's selected layer. -> true when what the panels show has changed. */
  function bdSync() {
    if (!ctx || !ui) return false;
    const was = BD.on, b = E.key && E.data ? bridge() : null;
    let st = null;
    if (b && typeof b.mountDocks === 'function' && !(BD.refused && BD.refused.b === b && BD.refused.key === E.key)) {
      for (const s of E.stages) { if (s.bc && s.bc.isConnected && s.shows()) { st = s; break; } }
    }
    if (!st) { bdDrop(); return was; }
    if (BD.on && BD.key === E.key && BD.stage === st && BD.bridge === b) {
      let r = null;
      try { r = b.refreshDocks(document, false); } catch (e) { r = null; }
      if (!r || !r.ok) { bdDrop(); return true; }                  // Broadcast's page has reloaded: mounted again at the next look
      const moved = bdElect(), s = r.selection, id = s && typeof s.id === 'string' && layerOf(s.id) ? s.id : null;
      bdMedia();
      if (id === E.sel) return moved;
      E.sel = id;
      return true;
    }
    bdDrop(); bdHosts();
    Object.assign(BD, { on: true, key: E.key, stage: st, bridge: b });
    st.paint();                                                   // the handles' place over the picture, before Broadcast draws them
    let r = null;
    BD.mounting = true;
    try { r = b.mountDocks(E.key, document, { sources: BD.root, stage: st.bc, inspector: BD.props, launcher: BD.add, effects: BD.fxHost, media: BD.media, ctools: ctTools() }, bdCalls); } catch (e) { r = null; }
    finally { BD.mounting = false; }
    if (!r || !r.ok) { Object.assign(BD, { on: false, key: null, stage: null, bridge: null, refused: { b, key: E.key } }); st.paint(); return was; }
    BD.fx = !!r.effects;
    if (!BD.quick && typeof SS.quickSignKey === 'function') BD.quick = SS.quickSignKey(document, () => BD.root);   // (sign-signatory-sources)
    bdElect(); bdMedia(); bdSelect();
    return true;
  }
  function bdShown(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    const a = el.closest('.ol-area');
    return !a || !(a.inert || a.style.visibility === 'hidden');
  }
  /* Which place holds each dock: the Sources panel, the Source tools panel, and for the Layer Inspector the Layer
     inspector panel before Inspector › Show › Layers; a place on screen before one that is not. -> true when one moved. */
  function bdElect() {
    let moved = false;
    for (const role of ['dock', 'section', 'tools']) {
      const all = [...E.sections].filter(s => s.role === role), shown = all.filter(s => bdShown(s.host()));
      const keep = all.includes(BD[role]) ? BD[role] : null;
      const pick = shown.find(s => s.panel) || (keep && shown.includes(keep) ? keep : shown[0]) || keep || all[0] || null;
      if (pick !== BD[role]) { BD[role] = pick; moved = true; }
    }
    return moved;
  }
  /* The cheap pass, about five times a second while a dock is on screen: row states and the stages' pictures. */
  function bdTick() {
    if (!BD.on || !ctx || Studio.active === false) return;
    if (bdElect()) E.sections.forEach(s => s.paint());
    if (![BD.wrap, BD.inspWrap, BD.toolsWrap, BD.stage && BD.stage.bc].some(bdShown)) return;
    let r = null;
    try { r = BD.bridge.refreshDocks(document, true); } catch (e) { r = null; }
    if (!r || !r.ok) { bdDrop(true); return; }
    bdMedia();
  }
  /* Whether this place holds that dock now. */
  function bdHolds(what, who) {
    if (!BD.on || BD.key !== E.key) return false;
    if (!BD[what] || !E.sections.has(BD[what])) bdElect();
    return BD[what] === who;
  }
  /* Puts kids in host in order and leaves alone a node already in its place (its focus and any drag in it stay). */
  function setKids(host, kids) {
    kids = kids.filter(Boolean);
    Array.from(host.childNodes).forEach(n => { if (!kids.includes(n)) n.remove(); });
    kids.forEach((k, i) => { if (host.childNodes[i] !== k) host.insertBefore(k, host.childNodes[i] || null); });
  }
  const pvwScene = () => { const st = state(), a = scenesApi(); return st && a && typeof a.pvw === 'function' ? M.scene(st, a.pvw()) : null; };
  /* The Source tools panel of the Show layout (as Broadcast's Source tools, between Sources and the Layer Inspector).
     sourceTools(host) -> {paint, dispose}. On a ready-made scene: the Add source key (a scene of sources is made from it). */
  function sourceTools(host) {
    if (!ctx || !ui || !host) return null;
    const note = ui.el('div', 'sg-bct-note');
    const el = ui.el('div', 'sg-bct', { role: 'region', 'aria-label': 'Source tools' }, [note]);
    const t = { el, paint, role: 'tools', host: () => el };
    function paint() {
      if (bdHolds('tools', t)) {
        note.hidden = true;
        if (BD.toolsWrap.parentNode !== el) el.append(BD.toolsWrap);
        bdToolsSize();
        return;
      }
      note.hidden = false;
      if (BD.toolsWrap && BD.toolsWrap.parentNode === el) BD.toolsWrap.remove();
      const st = state(), pv = pvwScene();
      if (!st) { note.replaceChildren(hintEl('Open or create a project first.')); return; }
      if (!pv) { note.replaceChildren(hintEl('Put a scene in Preview: Broadcast’s Add sources, Effects & Generators and Media for its sources open here.')); return; }
      if (!isComposed(pv)) {
        note.replaceChildren(hintEl('Add a source to ' + nameOf(pv) + ': a scene of sources is made right after it, and its Add sources, Effects & Generators and Media open here.'),
          ui.el('div', 'sg-cmp-bar', null, [addKey(false, c => wrapAndAdd(pv.id, c))]));
        return;
      }
      note.replaceChildren(hintEl(link().state === 'ready' ? 'Preparing this scene…' : link().text));
    }
    E.sections.add(t);
    host.append(el);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (BD.toolsWrap && BD.toolsWrap.parentNode === el) bdToolsSize(); }) : null;
    if (ro) ro.observe(el);
    editRefresh(true);
    return { paint, dispose() { if (ro) ro.disconnect(); E.sections.delete(t); if (BD.tools === t) BD.tools = null; el.remove(); E.sections.forEach(s => s.paint()); } };
  }
  /* The Layer inspector panel of the Show layout (as Broadcast's Layer Inspector, at the right of the bottom row): the
     selected layer's Sign settings over Broadcast's Layer Inspector. layerPanel(host) -> {dispose}. It is one more
     Layers section (layersSection), the one preferred while it is on screen. */
  function layerPanel(host) {
    if (!ctx || !ui || !host) return null;
    const note = ui.el('div', 'sg-bct-note'), body = ui.el('div', 'sg-bcd-layerbody');
    const el = ui.el('div', 'sg-bcd-layerpanel', { role: 'region', 'aria-label': 'Layer inspector' }, [note, body]);
    const n = { el, paint() {
      note.hidden = !!E.key;
      if (E.key) return;
      const st = state(), pv = pvwScene();
      const own = !!pv && !isComposed(pv) && (pv.layers || []).length > 0;      // (sign-signatory-sources-2026-11-22)
      note.replaceChildren(hintEl(!st ? 'Open or create a project first.'
        : !pv ? 'Put a scene in Preview: the selected layer’s Input Selection, Output Transformation and effects open here.'
          : own ? 'The sources of ' + nameOf(pv) + ' (its signatories, pictures and words) are set in Inspector › Show › Sources.'
            : 'A ready-made scene has no layers to set here. Add a source to it in Sources or Source tools: a scene of sources is made from it, with its layers here.'));
      if (own && Studio.has('inspector.reveal')) note.append(ui.button({ label: 'Open in Inspector', small: true, onClick: () => Studio.run('inspector.reveal', { tab: 'show', section: 'sceneLayers', flash: true }) }));
    } };
    E.sections.add(n);
    host.append(el);
    const sec = layersSection({ panel: true });
    sec.build(body, ctx, { el: document.createElement('div') });   // its own frame is never hidden: the note says why it is empty
    n.paint();
    return { dispose() { sec.dispose(); E.sections.delete(n); el.remove(); E.sections.forEach(s => s.paint()); } };
  }

  /* The Sources dock of the Show layout (as Broadcast's Sources, under the monitors): the scene in Preview, its layers
     and + Add. While it is on screen, Inspector › Show › Layers holds only the selected layer's settings (as Broadcast's
     Layer Inspector). */
  const docks = new Set();
  function sourcesDockShown() {
    // On screen: docked and visible (not behind a maximized or focus-mode panel), or in its own window.
    for (const d of docks) {
      if (!d.el.isConnected || !d.el.getClientRects().length) continue;
      const a = d.el.closest('.ol-area'), s = a && a.dataset.areaState;
      if (!a || s === 'window' || (s === 'docked' && !a.inert && a.style.visibility !== 'hidden')) return true;
    }
    return false;
  }
  /* sourcesDock(host) -> {dispose}: built into host (a panel of the Show layout). */
  function sourcesDock(host) {
    if (!ctx || !ui || !host) return null;   // not mounted yet: the Show layout asks again
    const el = ui.el('div', 'sg-cmp-dock', { role: 'region', 'aria-label': 'Sources' });
    const scene = ui.el('span', 'sg-cmp-dock-scene');
    const head = ui.el('div', 'sg-cmp-dockhead', null, [ui.el('span', 'sg-cmp-dockhead-title', { text: 'Sources' }), scene]);
    const body = ui.el('div', 'sg-cmp-dock-body');
    el.append(head, body);
    const d = { el, paint, role: 'dock', host: () => el };     // one place holds Broadcast's Sources dock (signing-broadcast-docks-2026-11-17)
    function paint() {
      const st = state(), a = scenesApi(), pv = st && a && typeof a.pvw === 'function' ? M.scene(st, a.pvw()) : null;
      scene.textContent = pv ? labelOf(st, pv) : '';
      el.classList.remove('has-bcd');
      if (!st) { body.replaceChildren(hintEl('Open or create a project first.')); return; }
      if (!pv) { body.replaceChildren(hintEl('Put a scene in Preview to see its sources.')); return; }
      if (!isComposed(pv)) {
        // A ready-made scene takes sources too (signing-add-source-2026-11-17): the first one makes a scene of sources from it.
        body.replaceChildren(...readyMadeParts(pv));
        return;
      }
      if (!E.data) { body.replaceChildren(hintEl(link().state === 'ready' ? 'Preparing this scene…' : link().text)); return; }
      // Broadcast's own Sources dock, while its docks are mounted in this window (signing-broadcast-docks-2026-11-17): Sign's list stands down.
      if (bdHolds('dock', d)) { el.classList.add('has-bcd'); if (body.firstChild !== BD.wrap || body.childNodes.length !== 1) body.replaceChildren(BD.wrap); body.onkeydown = null; return; }
      const focusedId = document.activeElement && el.contains(document.activeElement) && document.activeElement.closest('.sg-cmp-row') ? E.sel : null;
      const parts = layerBarAndList(paint);
      body.replaceChildren(parts.bar, parts.list);
      body.onkeydown = e => { keyUndo(e); };
      if (focusedId) { const n = parts.list.querySelector('[data-id="' + focusedId + '"]'); if (n) n.focus(); }
    }
    E.sections.add(d); docks.add(d);
    host.append(el);
    editRefresh(true);
    // Inspector › Show › Layers drops its copy of the list once this one is on screen (and takes it back when it goes).
    const relayout = () => { if (E.sections.has(d)) E.sections.forEach(s => { if (s !== d) s.paint(); }); };
    const raf = requestAnimationFrame(relayout);
    return { paint, dispose() { cancelAnimationFrame(raf); E.sections.delete(d); docks.delete(d); el.remove(); E.sections.forEach(s => s.paint()); } };
  }

  /* ---- Inspector › Show › Layers ---- */
  function layersSection(o) {
    let body = null, sect = null;
    const s = { paint };
    function field(label, input, unit) {
      return ui.el('label', 'sg-cmp-field', null, [ui.el('span', 'sg-cmp-lab', { text: label }), input, unit ? ui.el('span', 'sg-cmp-unit', { text: unit }) : null]);
    }
    function num(label, value, min, max, step, unit, commit) {
      const input = ui.el('input', 'sg-cmp-num', { type: 'number', value: String(value), min: String(min), max: String(max), step: String(step), 'aria-label': label });
      input.addEventListener('change', () => { const v = Number(input.value); if (Number.isFinite(v)) commit(Math.max(min, Math.min(max, v))); else input.value = String(value); });
      input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
      return field(label, input, unit);
    }
    /* ---- a Sign layer's settings: what it shows, for whom, and how it reads over a camera ---- */
    function choice(label, rows, value, onPick) {
      const s = ui.el('select', 'sg-cmp-sel', { 'aria-label': label });
      rows.forEach(([v, l]) => s.append(ui.el('option', '', { value: String(v), text: l })));
      // A saved value this list does not hold (a signer or page removed since) stays visible instead of changing silently.
      if (!rows.some(([v]) => String(v) === String(value))) s.append(ui.el('option', '', { value: String(value), text: 'Saved choice · unavailable' }));
      s.value = String(value);
      s.addEventListener('change', () => onPick(s.value));
      return field(label, s);
    }
    function signSettings(ly) {
      const cfg = ly.sign || {}, kind = cfg.layer || 'programme', st = state();
      if (!st) return null;
      const name = SIGN_KINDS[kind] || 'Sign', rows = [];
      const set = (what, patch, opts) => configureLayer(ly.id, what + ' · ' + ly.label, patch, opts);
      const pages = (st.content && st.content.pages || []).map((p, n) => [p.id, 'Page ' + (n + 1) + (p.name && p.name !== 'Page ' + (n + 1) ? ' · ' + p.name : '')]);
      const signers = (st.order || []).map(id => st.signers && st.signers[id]).filter(Boolean).map(s => [s.id, M.displayName(st, s)]);
      if (kind === 'programme') {
        // A ready-made Sign scene as one layer (a composed scene never shows another composed scene, COMPOSE 4.6).
        const scenes = (st.scenes || []).filter(s => s && s.type !== 'composed').map(s => [s.id, nameOf(s)]);
        rows.push(choice('Sign scene', scenes, cfg.scene || '', v => {
          const was = (M.scene(st, cfg.scene) || {}), next = M.scene(state(), v);
          // A layer still called after its scene follows the new scene's name.
          const rename = next && ly.label === 'Sign scene · ' + nameOf(was) ? { label: 'Sign scene · ' + nameOf(next) } : undefined;
          set('Sign scene', { follow: 'scene', scene: v }, rename);
        }));
      }
      if (kind === 'signature' || kind === 'plate') {
        rows.push(choice('Signer', [['session', 'Whoever is signing']].concat(signers), cfg.signer || 'session', v => set('Signer', { signer: v })));
        rows.push(choice('Keep after signing', SIGN_HOLDS.concat(SIGN_HOLDS.some(([v]) => v === (cfg.hold || 0)) ? [] : [[cfg.hold, cfg.hold + ' seconds']]), cfg.hold || 0, v => set('Keep after signing', { hold: Number(v) })));
      }
      if (kind === 'page') {
        rows.push(choice('Page', [['session', 'The page being signed']].concat(pages), cfg.page || 'session', v => set('Page', { page: v })));
        rows.push(choice('Signatures', [['all', 'Signed and live ink'], ['confirmed', 'Signed only'], ['none', 'None']], cfg.signatures || 'all', v => set('Signatures', { signatures: v })));
      }
      if (kind === 'page' || kind === 'signature') {
        const bg = cfg.background || (kind === 'page' ? 'paper' : 'clear');
        rows.push(choice('Background', kind === 'page' ? [['paper', 'The page on its paper'], ['clear', 'See-through: text and ink only']] : [['clear', 'See-through'], ['paper', 'On the page’s paper']], bg, v => set('Background', { background: v })));
        // Ink colour: the project's ink, a preset for camera shots, or a colour of the operator's own.
        const ink = String(cfg.inkColor || '').toUpperCase(), preset = SIGN_INKS.find(([v]) => v === ink);
        const pick = ui.el('select', 'sg-cmp-sel', { 'aria-label': 'Ink colour' });
        SIGN_INKS.forEach(([v, l]) => pick.append(ui.el('option', '', { value: v, text: l })));
        pick.append(ui.el('option', '', { value: 'custom', text: 'Your own colour…' }));
        pick.value = preset ? preset[0] : 'custom';
        const own = ui.el('input', 'sg-cmp-color', { type: 'color', 'aria-label': 'Your own ink colour', value: /^#[0-9A-F]{6}$/.test(ink) ? ink.toLowerCase() : '#ffffff' });
        own.hidden = pick.value !== 'custom';
        pick.addEventListener('change', () => { if (pick.value === 'custom') { own.hidden = false; own.focus(); return; } set('Ink colour', { inkColor: pick.value }); });
        own.addEventListener('change', () => set('Ink colour', { inkColor: own.value.toUpperCase() }));
        rows.push(field('Ink colour', ui.el('span', 'sg-cmp-ink', null, [pick, own])));
        const edge = ui.el('input', 'sg-cmp-check', { type: 'checkbox', 'aria-label': 'Dark outline' });
        edge.checked = !!cfg.outline;
        edge.addEventListener('change', () => set('Outline', { outline: edge.checked }));
        rows.push(field('Outline', edge, 'a dark edge, for camera shots'));
        if (kind === 'page' && bg === 'clear') rows.push(ui.el('div', 'sg-row-hint sg-in-hint', { text: 'The page’s text keeps its own colours: over a dark camera picture use an ink colour with Outline, or the paper.' }));
      }
      if (kind === 'celebration') {
        rows.push(choice('Plays for', [['any', 'Any page that is completed']].concat(pages), cfg.page || 'any', v => set('Plays for', { page: v })));
        rows.push(ui.el('div', 'sg-row-hint sg-in-hint', { text: 'Style and length: the project’s celebration (Inspector › Show).' }));
      }
      return ui.el('div', 'sg-cmp-sign', { role: 'group', 'aria-label': name + ' settings' }, [ui.el('div', 'sg-cmp-sub', { text: 'Shows · ' + name })].concat(rows));
    }
    /* ---- Broadcast's mapping stages for the selected layer (signing-mapping-stages-2026-11-17) ----
       Input Selection and Output Transformation as in SHOWAVE Broadcast's Layer Inspector, drawn by Broadcast's own
       stage (openlive-source-mapping.js, loaded by signing.html): the source's picture with a frame to drag by its
       corners, and the layer's rectangle on the 16:9 canvas. The pictures come from Broadcast through the bridge
       (paintInput, paintLayer). Every change is one updateLayer, so it is one step of this composer's undo and reaches
       the record by the write-back like any other layer edit. Number boxes are in % as in Broadcast, with its presets
       (Whole source, Center crop, the halves), Auto Size, Rotation, Reset transform, Align and Flip.
       One block per selected layer, kept across repaints (a repaint must not end a drag or lose a number being typed).
       It paints only while it is on screen, about five times a second. Without Broadcast's stage file the old form stays. */
    let MAP = null, mapSeq = 0;
    const MAP_STAGES = [['input', 'Input Selection'], ['output', 'Output Transformation']];
    const MAP_PRESETS = [['Whole source', { x: 0, y: 0, w: 1, h: 1 }], ['Center crop', { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }], ['Left half', { x: 0, y: 0, w: 0.5, h: 1 }],
      ['Right half', { x: 0.5, y: 0, w: 0.5, h: 1 }], ['Top half', { x: 0, y: 0, w: 1, h: 0.5 }], ['Bottom half', { x: 0, y: 0.5, w: 1, h: 0.5 }]];
    const MAP_FITS = [['off', 'Off'], ['contain', 'Fit'], ['cover', 'Fill'], ['stretch', 'Stretch']];
    // Broadcast's own align (openlive-layer-inspector.js): the rotated box's edge meets the canvas edge.
    function mapAlign(rect, edge) {
      const next = Object.assign({}, rect), angle = (rect.rotation || 0) * Math.PI / 180, aspect = 16 / 9;
      const halfW = (Math.abs(Math.cos(angle)) * rect.w + Math.abs(Math.sin(angle)) * rect.h / aspect) / 2;
      const halfH = (Math.abs(Math.sin(angle)) * rect.w * aspect + Math.abs(Math.cos(angle)) * rect.h) / 2;
      if (edge === 'left') next.x = halfW - rect.w / 2; else if (edge === 'right') next.x = 1 - halfW - rect.w / 2; else if (edge === 'center') next.x = (1 - rect.w) / 2;
      if (edge === 'top') next.y = halfH - rect.h / 2; else if (edge === 'bottom') next.y = 1 - halfH - rect.h / 2; else if (edge === 'middle') next.y = (1 - rect.h) / 2;
      return next;
    }
    function dropMap() { if (MAP) { const m = MAP; MAP = null; m.destroy(); } }
    /* -> the block's element for this layer (built once per layer), or null when Broadcast's stage is not loaded. */
    function mapBlock(ly) {
      const SM = window.OpenLiveSourceMapping;
      if (!SM || typeof SM.mount !== 'function') { dropMap(); return null; }
      const ident = E.key + '|' + ly.id;
      if (!MAP || MAP.ident !== ident) { dropMap(); MAP = buildMap(SM, ly.id, ident); }
      MAP.sync();
      return MAP.el;
    }
    function buildMap(SM, lid, ident) {
      const id = 'sg-cmp-map-' + (++mapSeq), me = { ident, el: null, sync: null, destroy: null };
      const cur = () => (E.key && ident === E.key + '|' + lid ? layerOf(lid) : null);
      const rectOf = name => { const l = cur(); return !l ? null : name === 'input' ? Object.assign({ x: 0, y: 0, w: 1, h: 1 }, l.crop) : Object.assign({ x: 0, y: 0, w: 1, h: 1, rotation: 0 }, l.transform); };
      const why = () => { const l = cur(), can = Studio.canEdit(); return !l ? 'This layer is no longer in the scene.' : l.locked ? 'Unlock this layer to change it.' : can !== true ? String(can) : ''; };
      const stageNow = () => (E.mapStage === 'output' ? 'output' : 'input');
      const pct = (r, k) => (r ? Math.round(r[k] * 10000) / 100 : null);
      const change = (label, patch) => {
        const l = cur(), w = why();
        if (!l || w) { if (w) ctx.toast(w, { kind: 'warn' }); me.sync(); return Promise.resolve(null); }
        return setLayer(lid, label + ' · ' + l.label, patch);
      };
      const setCrop = c => change('Input selection', { crop: { x: c.x, y: c.y, w: c.w, h: c.h } });
      const setPose = t => change('Output transformation', { transform: { x: t.x, y: t.y, w: t.w, h: t.h, rotation: t.rotation || 0 } });

      /* ---- the two tabs ---- */
      const tabs = ui.el('div', 'bc-source-map-tabs', { role: 'tablist', 'aria-label': 'Source mapping stages' });
      const tab = {}, panel = {}, host = {}, maps = {}, boxes = [], acts = [];
      const choose = name => {
        E.mapStage = name;
        MAP_STAGES.forEach(([n]) => { panel[n].hidden = n !== name; tab[n].setAttribute('aria-selected', String(n === name)); tab[n].tabIndex = n === name ? 0 : -1; });
        Object.keys(maps).forEach(n => maps[n].refresh());
      };
      MAP_STAGES.forEach(([name, label]) => {
        // Its own class, not the app's general button: a tab, as in Broadcast's Layer Inspector.
        const t = ui.el('button', 'sg-cmp-map-tab', { type: 'button', role: 'tab', id: id + '-tab-' + name, 'aria-controls': id + '-panel-' + name, text: label });
        t.addEventListener('click', () => choose(name));
        t.addEventListener('keydown', e => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault(); e.stopPropagation();
          const next = e.key === 'Home' ? 'input' : e.key === 'End' ? 'output' : name === 'input' ? 'output' : 'input';
          choose(next); tab[next].focus();
        });
        tab[name] = t; tabs.append(t);
        host[name] = ui.el('div', 'bc-source-map-host');
        panel[name] = ui.el('section', 'bc-source-map-panel', { role: 'tabpanel', id: id + '-panel-' + name, 'aria-labelledby': id + '-tab-' + name });
      });

      /* ---- number boxes: each shows the layer's value unless it has the focus ---- */
      const nbox = (label, aria, unit, min, max, step, read, write) => {
        const input = ui.el('input', 'sg-cmp-num', { type: 'number', min: String(min), max: String(max), step: String(step), 'aria-label': aria });
        const show = () => { const v = read(); input.value = v == null ? '' : String(v); };
        input.addEventListener('change', () => { const v = Number(input.value); if (input.value !== '' && Number.isFinite(v)) write(Math.max(min, Math.min(max, v))); else show(); });
        input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
        boxes.push({ input, show });
        return ui.el('label', 'sg-cmp-field', null, [ui.el('span', 'sg-cmp-lab', { text: label }), input, ui.el('span', 'sg-cmp-unit', { text: unit })]);
      };
      // Input Selection: a part of the source, kept inside the source.
      const cropWith = (key, value) => {
        const c = rectOf('input'), v = value / 100;
        if (!c) return;
        if (key === 'x') c.x = Math.min(v, 1 - c.w); else if (key === 'y') c.y = Math.min(v, 1 - c.h);
        else if (key === 'w') c.w = Math.min(Math.max(v, 0.001), 1 - c.x); else c.h = Math.min(Math.max(v, 0.001), 1 - c.y);
        setCrop(c);
      };
      const inFields = ui.el('div', 'sg-cmp-grid sg-cmp-map-fields', null, [
        nbox('X', 'Input X (%)', '%', 0, 99.9, 0.1, () => pct(rectOf('input'), 'x'), v => cropWith('x', v)),
        nbox('Y', 'Input Y (%)', '%', 0, 99.9, 0.1, () => pct(rectOf('input'), 'y'), v => cropWith('y', v)),
        nbox('Width', 'Input width (%)', '%', 0.1, 100, 0.1, () => pct(rectOf('input'), 'w'), v => cropWith('w', v)),
        nbox('Height', 'Input height (%)', '%', 0.1, 100, 0.1, () => pct(rectOf('input'), 'h'), v => cropWith('h', v))]);
      const presets = ui.el('div', 'bc-source-map-presets', { role: 'group', 'aria-label': 'Input selection presets' });
      MAP_PRESETS.forEach(([label, r]) => {
        const b = ui.el('button', 'btn', { type: 'button', text: label });
        b.addEventListener('click', () => setCrop(r));
        presets.append(b); acts.push(b);
      });
      // Output Transformation: the layer's place on the canvas (it may reach past the edges, as in Broadcast).
      const poseWith = (key, value) => { const t = rectOf('output'); if (!t) return; t[key] = key === 'rotation' ? value : value / 100; setPose(t); };
      const outFields = ui.el('div', 'sg-cmp-grid sg-cmp-map-fields', null, [
        nbox('X', 'X (%)', '%', -1000, 1000, 0.1, () => pct(rectOf('output'), 'x'), v => poseWith('x', v)),
        nbox('Y', 'Y (%)', '%', -1000, 1000, 0.1, () => pct(rectOf('output'), 'y'), v => poseWith('y', v)),
        nbox('Width', 'Width (%)', '%', 1, 1000, 0.1, () => pct(rectOf('output'), 'w'), v => poseWith('w', v)),
        nbox('Height', 'Height (%)', '%', 1, 1000, 0.1, () => pct(rectOf('output'), 'h'), v => poseWith('h', v)),
        nbox('Rotation', 'Rotation (°)', '°', -360, 360, 1, () => { const t = rectOf('output'); return t ? Math.round((t.rotation || 0) * 100) / 100 : null; }, v => poseWith('rotation', v))]);
      const fit = ui.el('select', 'sg-cmp-sel', { 'aria-label': 'Output auto size', title: 'Off: native size · Fit: whole picture · Fill: crop to frame · Stretch: match frame' });
      MAP_FITS.forEach(([v, l]) => fit.append(ui.el('option', '', { value: v, text: l })));
      fit.addEventListener('change', () => { const l = cur(); if (l && fit.value !== (l.fit || 'contain')) change('Auto Size', { fit: fit.value }); });
      const act = (label, title, run) => {
        const b = ui.el('button', 'btn', { type: 'button', text: label, title: title || null });
        b.addEventListener('click', run);
        acts.push(b);
        return b;
      };
      const actions = ui.el('div', 'sg-cmp-map-actions', { role: 'group', 'aria-label': 'Output position' },
        [act('Reset transform', 'The whole canvas, no rotation', () => setPose({ x: 0, y: 0, w: 1, h: 1, rotation: 0 }))].concat(
          ['left', 'center', 'right', 'top', 'middle', 'bottom'].map(edge => act('Align ' + edge, null, () => { const t = rectOf('output'); if (t) setPose(mapAlign(t, edge)); }))));
      const flip = {};
      const flips = ui.el('div', 'bc-source-map-flips', { role: 'group', 'aria-label': 'Flip' }, [['flipX', 'Flip horizontal'], ['flipY', 'Flip vertical']].map(([key, label]) => {
        const b = act(label, null, () => { const l = cur(); if (l) change(label, { [key]: !l[key] }); });
        b.setAttribute('aria-pressed', 'false');
        flip[key] = b;
        return b;
      }));
      panel.input.append(host.input, inFields, presets, ui.el('p', 'bc-source-map-caption', { text: 'Drag frame or corners · Arrow keys nudge · Shift for larger steps' }));
      panel.output.append(host.output, ui.el('label', 'sg-cmp-field sg-cmp-map-fit', null, [ui.el('span', 'sg-cmp-lab', { text: 'Auto Size' }), fit]), outFields, actions, flips);
      const el = ui.el('div', 'sg-cmp-map', { role: 'group', 'aria-label': 'Input selection and output transformation' }, [tabs, panel.input, panel.output]);

      /* ---- Broadcast's stages ---- */
      const aspectOf = () => { const l = cur(); return l && l.size && l.size.w > 0 && l.size.h > 0 ? l.size.w / l.size.h : 16 / 9; };
      const paintStage = (name, canvas, draft) => {
        const b = bridge(), l = cur();
        if (!b || !l || stageNow() !== name) return false;
        // Input: the whole source, before its selection. Output: this layer alone on the canvas, following the drag.
        if (name === 'input') return typeof b.paintInput === 'function' ? b.paintInput(canvas, E.key, lid) : true;
        if (typeof b.paintLayer === 'function') return b.paintLayer(canvas, E.key, lid, draft ? { x: draft.x, y: draft.y, w: draft.w, h: draft.h, rotation: draft.rotation || 0 } : null);
        return b.paintPreview(canvas, E.key);
      };
      MAP_STAGES.forEach(([name]) => {
        maps[name] = SM.mount({ root: host[name], stage: name, getKey: () => ident, getAspect: aspectOf,
          getRect: () => rectOf(name), enabled: () => stageNow() === name && !why() && !E.busy,
          render: (canvas, draft) => paintStage(name, canvas, draft),
          commit: rect => (name === 'input' ? setCrop(rect) : setPose(rect)),
          report: msg => ctx.toast(msg, { kind: 'warn' }) });
      });

      me.sync = () => {
        const l = cur(), w = why(), off = !!w, d = el.ownerDocument;
        boxes.forEach(b => { if (d.activeElement !== b.input) b.show(); b.input.disabled = off; });
        acts.forEach(b => { b.disabled = off; });
        fit.disabled = off;
        if (l && d.activeElement !== fit) fit.value = l.fit || 'contain';
        // Flip needs a Broadcast that reports it (its bridge of this update).
        const canFlip = !!l && typeof l.flipX === 'boolean';
        flips.hidden = !canFlip;
        if (canFlip) Object.keys(flip).forEach(k => flip[k].setAttribute('aria-pressed', String(!!l[k])));
        el.title = off ? w : '';
        // The input stage takes the source's own shape, about 200 px tall at most.
        host.input.style.setProperty('--sg-map-max', Math.round(Math.max(0.4, Math.min(2.4, aspectOf())) * 200) + 'px');
        Object.keys(maps).forEach(n => maps[n].refresh());
      };
      // Pictures follow the source about five times a second while the block is on screen; off screen nothing runs,
      // and a block that stays out of the page is let go.
      let alive = true, raf = 0, last = 0, gone = 0;
      const tick = t => {
        raf = 0;
        if (!alive) return;
        if (!el.isConnected) { gone = gone || t; if (t - gone > 3000) { if (MAP === me) MAP = null; me.destroy(); return; } }
        else { gone = 0; if (t - last > 180 && el.getClientRects().length) { last = t; maps[stageNow()].refresh(); } }
        raf = window.requestAnimationFrame(tick);
      };
      me.destroy = () => {
        if (!alive) return;
        alive = false;
        if (raf) window.cancelAnimationFrame(raf);
        Object.keys(maps).forEach(n => { try { maps[n].destroy(); } catch (e) { /* closing */ } });
      };
      me.el = el;
      choose(stageNow());
      raf = window.requestAnimationFrame(tick);
      return me;
    }
    /* ---- Broadcast's own Layer Inspector for the selected layer (signing-broadcast-docks-2026-11-17) ----
       One block, kept across repaints (a repaint must not end a drag in Broadcast's stages or lose a number being
       typed): the layer's name, a Sign source's own settings, then Broadcast's Layer Inspector itself (Applied effects,
       Input Selection, Output Transformation, Properties), and Open in Broadcast for what only its editor does (an
       effect's own settings, artwork). + Add effect only when Broadcast's Effects & Generators is not here. */
    s.role = 'section'; s.host = () => body; s.panel = !!(o && o.panel);
    function bdAddEffect(ly) {
      const add = ui.el('select', 'sg-cmp-add', { 'aria-label': 'Add an effect to ' + ly.label });
      add.append(ui.el('option', '', { value: '', text: '+ Add effect…' }));
      if (!E.catalog) { try { const r = local(bridge().effectCatalog()); E.catalog = r && r.ok ? r.effects : []; } catch (e) { E.catalog = []; } }
      (E.catalog || []).forEach(f => { const v = f.name || f.id || f.type; if (v) add.append(ui.el('option', '', { value: v, text: f.label || f.title || v })); });
      if ((ly.effects || []).length >= 16) { add.disabled = true; add.title = 'A layer holds up to 16 effects in Broadcast.'; }
      add.addEventListener('change', () => { const v = add.value; add.value = ''; if (v) op('Add effect', (b, k) => b.addEffect(k, ly.id, v), (b, k, r) => b.setEffects(k, ly.id, r.before)); });
      return add;
    }
    function bdLayer(ly, count, docked) {
      const L = BD.layer || (BD.layer = { el: null, title: ui.el('div', 'sg-cmp-sub'), hint: hintEl(''), sign: ui.el('div', 'sg-bcd-sign'), fx: ui.el('div', 'sg-bcd-fx'), id: undefined });
      if (!L.el) {
        const open = ui.button({ label: 'Open in Broadcast', small: true, title: 'An effect’s own settings and artwork: Broadcast’s editor on this scene', onClick: () => openInBroadcast(E.sceneId) });
        L.el = ui.el('div', 'sg-cmp-props sg-bcd-props', null, [L.title, L.hint, L.sign, L.fx, BD.inspWrap, ui.el('div', 'sg-bcd-more', null, [open])]);
      }
      const busy = host => host.contains(host.ownerDocument.activeElement), id = ly ? ly.id : null;
      L.el.setAttribute('aria-label', ly ? ly.label + ' settings' : 'Layer settings');
      L.title.hidden = !ly; L.title.textContent = ly ? ly.label + (ly.locked ? ' · locked' : '') : '';
      L.hint.hidden = !!ly;
      if (!ly) L.hint.textContent = !count ? (docked ? 'No sources yet. Add one in Sources or Source tools.' : 'No layers yet. Add a source.')
        : docked ? 'Select a source in Sources or on the Preview: its Input Selection, Output Transformation and effects open here.'
          : 'Select a layer here or on the Preview: its Input Selection, Output Transformation and effects open here.';
      if (id !== L.id || !busy(L.sign)) L.sign.replaceChildren(...(ly && ly.sign ? [signSettings(ly)].filter(Boolean) : []));
      if (id !== L.id || !busy(L.fx)) L.fx.replaceChildren(...(ly && !BD.fx ? [bdAddEffect(ly)] : []));
      L.id = id;
      return L.el;
    }
    function paint() {
      if (!body || !sect) return;
      const on = !!(E.key && E.data);
      sect.el.hidden = !E.key;
      if (!E.key) { body.replaceChildren(); return; }
      if (!on) { body.replaceChildren(ui.el('div', 'sg-row-hint sg-in-hint', { text: link().state === 'ready' ? 'Preparing this scene in Broadcast…' : link().text })); return; }
      const focusedId = document.activeElement && document.activeElement.closest && document.activeElement.closest('.sg-cmp-row') ? E.sel : null;
      // With the Sources dock on screen (Show layout) the layers are listed there, as in Broadcast; here only the
      // selected layer's settings (Broadcast's Layer Inspector).
      const docked = sourcesDockShown();
      const parts = docked ? null : layerBarAndList(paint);
      const ids = parts ? parts.ids : frontFirst(), list = parts ? parts.list : null;
      const kids = parts ? [parts.bar, parts.list] : [];
      // Broadcast's own Layer Inspector, while its docks are mounted in this window (signing-broadcast-docks-2026-11-17): here, or where it is.
      if (bdHolds('section', s)) {
        dropMap();
        kids.push(bdLayer(layerOf(E.sel), ids.length, docked));
        setKids(body, kids);
        body.onkeydown = e => { if (!(BD.inspWrap && BD.inspWrap.contains(e.target))) keyUndo(e); };
        if (focusedId && list) { const n = list.querySelector('[data-id="' + focusedId + '"]'); if (n) n.focus(); }
        return;
      }
      if (BD.on && BD.key === E.key && BD.section && BD.section !== s) {
        dropMap();
        kids.push(hintEl(BD.section.panel ? 'The selected layer’s Input Selection, Output Transformation and effects are in the Layer inspector.' : 'The selected layer’s settings are in Inspector › Show › Layers.'));
        setKids(body, kids);
        body.onkeydown = e => { keyUndo(e); };
        if (focusedId && list) { const n = list.querySelector('[data-id="' + focusedId + '"]'); if (n) n.focus(); }
        return;
      }
      const ly = layerOf(E.sel);
      if (!ly) dropMap();
      if (ly) {
        const t = ly.transform || { x: 0, y: 0, w: 1, h: 1 }, px = v => Math.round(v * RASTER.w), py = v => Math.round(v * RASTER.h);
        const tr = (name, v, scale) => setLayer(ly.id, 'Move ' + ly.label, { transform: { [name]: v / scale } });
        const grid1 = ui.el('div', 'sg-cmp-grid', null, [
          num('X', px(t.x), -RASTER.w, RASTER.w * 2, 1, 'px', v => tr('x', v, RASTER.w)), num('Y', py(t.y), -RASTER.h, RASTER.h * 2, 1, 'px', v => tr('y', v, RASTER.h)),
          num('W', px(t.w), 8, RASTER.w * 4, 1, 'px', v => tr('w', v, RASTER.w)), num('H', py(t.h), 8, RASTER.h * 4, 1, 'px', v => tr('h', v, RASTER.h))]);
        const fit = ui.el('select', 'sg-cmp-sel', { 'aria-label': 'Fit' });
        FITS.forEach(([v, l]) => fit.append(ui.el('option', '', { value: v, text: l })));
        fit.value = ly.fit || 'contain';
        fit.addEventListener('change', () => setLayer(ly.id, 'Fit ' + ly.label, { fit: fit.value }));
        const c = ly.crop || { x: 0, y: 0, w: 1, h: 1 }, pc = v => Math.round(v * 1000) / 10;
        const crop = (side, v) => {
          const n = Object.assign({}, c), f = v / 100;
          if (side === 'l') { n.w = c.x + c.w - f; n.x = f; } else if (side === 't') { n.h = c.y + c.h - f; n.y = f; }
          else if (side === 'r') n.w = 1 - f - c.x; else n.h = 1 - f - c.y;
          if (!(n.w >= 0.02 && n.h >= 0.02)) { ctx.toast('The crop leaves too little of the picture.', { kind: 'warn' }); paint(); return; }
          setLayer(ly.id, 'Crop ' + ly.label, { crop: n });
        };
        const grid2 = ui.el('div', 'sg-cmp-grid', null, [
          num('Left', pc(c.x), 0, 98, 0.5, '%', v => crop('l', v)), num('Top', pc(c.y), 0, 98, 0.5, '%', v => crop('t', v)),
          num('Right', pc(1 - c.x - c.w), 0, 98, 0.5, '%', v => crop('r', v)), num('Bottom', pc(1 - c.y - c.h), 0, 98, 0.5, '%', v => crop('b', v))]);
        const opac = num('Opacity', Math.round((ly.opacity == null ? 1 : ly.opacity) * 100), 0, 100, 1, '%', v => setLayer(ly.id, 'Opacity ' + ly.label, { opacity: v / 100 }));
        // effects: Broadcast's chain on this layer (settings of each effect are edited in Broadcast)
        const fx = ui.el('div', 'sg-cmp-fx', { role: 'list', 'aria-label': 'Effects on ' + ly.label });
        (ly.effects || []).forEach((f, i, a) => {
          const name = f.label || f.name || f.type || 'Effect';
          fx.append(ui.el('div', 'sg-cmp-fxrow', { role: 'listitem' }, [ui.el('span', 'sg-cmp-name', { text: name }),
            iconKey('Move ' + name + ' up', null, () => op('Move ' + name, (b, k) => b.moveEffect(k, ly.id, f.id, -1), (b, k, r) => b.setEffects(k, ly.id, r.before)), 'sg-cmp-up'),
            iconKey('Move ' + name + ' down', null, () => op('Move ' + name, (b, k) => b.moveEffect(k, ly.id, f.id, 1), (b, k, r) => b.setEffects(k, ly.id, r.before)), 'sg-cmp-down'),
            iconKey('Remove ' + name, null, () => op('Remove ' + name, (b, k) => b.removeEffect(k, ly.id, f.id), (b, k, r) => b.setEffects(k, ly.id, r.before)), 'sg-cmp-del')]));
        });
        const addFx = ui.el('select', 'sg-cmp-add', { 'aria-label': 'Add an effect to ' + ly.label });
        addFx.append(ui.el('option', '', { value: '', text: '+ Add effect…' }));
        if (!E.catalog) { try { const r = local(bridge().effectCatalog()); E.catalog = r && r.ok ? r.effects : []; } catch (e) { E.catalog = []; } }
        (E.catalog || []).forEach(f => { const v = f.name || f.id || f.type; if (v) addFx.append(ui.el('option', '', { value: v, text: f.label || f.title || v })); });
        if ((ly.effects || []).length >= 16) { addFx.disabled = true; addFx.title = 'A layer holds up to 16 effects in Broadcast.'; }
        addFx.addEventListener('change', () => { const v = addFx.value; addFx.value = ''; if (v) op('Add effect', (b, k) => b.addEffect(k, ly.id, v), (b, k, r) => b.setEffects(k, ly.id, r.before)); });
        // Broadcast's mapping stages (signing-mapping-stages-2026-11-17); the old number form only when its stage file is not loaded.
        const mapping = mapBlock(ly);
        kids.push(ui.el('div', 'sg-cmp-props', { 'aria-label': ly.label + ' settings' }, [
          ui.el('div', 'sg-cmp-sub', { text: ly.label + (ly.locked ? ' · locked' : '') }), ly.sign ? signSettings(ly) : null,
          ...(mapping ? [mapping] : [grid1, field('Fit', fit), ui.el('div', 'sg-cmp-sub', { text: 'Crop (Input Selection)' }), grid2]), opac,
          ui.el('div', 'sg-cmp-sub', { text: 'Effects' }), fx, addFx]));
      } else if (ids.length) kids.push(hintEl(docked ? 'Select a source in Sources or on the Preview to set its position, size, crop, opacity and effects.' : 'Select a layer here or on the Preview to set its position, size, crop, opacity and effects.'));
      else if (docked) kids.push(hintEl('No sources yet. Add one in Sources.'));
      const mapFocus = MAP && MAP.el.contains(MAP.el.ownerDocument.activeElement) ? MAP.el.ownerDocument.activeElement : null;
      body.replaceChildren(...kids);
      if (mapFocus && mapFocus.isConnected) { try { mapFocus.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      body.onkeydown = e => { keyUndo(e); };
      if (focusedId && list) { const n = list.querySelector('[data-id="' + focusedId + '"]'); if (n) n.focus(); }
    }
    return { id: 'compose-layers', tab: 'show', order: 3, title: 'Layers',
      build(b, c, sc2) { body = b; sect = sc2; E.sections.add(s); editRefresh(true); paint(); },
      update() { editRefresh(false); },
      dispose() { dropMap(); E.sections.delete(s); body = null; sect = null; } };
  }

  /* ---- the selection frame on the Preview monitor ---- */
  function stageFor(mon) {
    const root = ui.el('div', 'sg-cmp-stage', { tabindex: '-1', role: 'group', 'aria-label': 'Layers of the composed scene in Preview: arrows move the selected layer, Delete removes it' });
    const frame = ui.el('div', 'sg-cmp-frame', { hidden: true });
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(h => { const d = ui.el('div', 'sg-cmp-h sg-cmp-h-' + h); d.dataset.h = h; frame.append(d); });
    const tag = ui.el('div', 'sg-cmp-tag');
    frame.append(tag);
    root.append(frame);
    mon.overlay.append(root);
    const bc = ui.el('div', 'sg-bcd-stage');                     // Broadcast's own handles (signing-broadcast-docks-2026-11-17)
    mon.overlay.append(bc);
    let drag = null, raf = 0;
    const live = () => !!(E.key && E.data && mon.scene === E.sceneId);
    function geom() {
      const o = root.getBoundingClientRect(), c = mon.el.getBoundingClientRect();
      if (!o.width || !c.width) return null;
      const r = contain(c.width, c.height, RASTER.w / RASTER.h);
      return { x: c.left - o.left + r.x, y: c.top - o.top + r.y, w: r.w, h: r.h, ox: o.left, oy: o.top };
    }
    function paint() {
      const theirs = BD.on && BD.stage === s, on = live() && !theirs;
      root.classList.toggle('is-on', on);
      bc.classList.toggle('is-on', theirs);
      if (theirs) { const p = geom(); if (p) Object.assign(bc.style, { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px' }); }
      const ly = on ? layerOf(E.sel) : null, g = ly ? geom() : null;
      if (!ly || !g) { frame.hidden = true; return; }
      const t = drag && drag.t ? drag.t : ly.transform;
      frame.hidden = false;
      frame.classList.toggle('is-locked', !!ly.locked);
      // A layer turned in Output Transformation (signing-mapping-stages-2026-11-17): the frame turns with it, about its centre as Broadcast
      // paints it. Its corner handles work along the canvas, so a turned layer is sized in the stage and only moved here.
      const turn = (((t.rotation || 0) % 360) + 360) % 360;
      frame.classList.toggle('is-turned', turn !== 0);
      frame.style.transform = 'translate(' + (g.x + t.x * g.w) + 'px,' + (g.y + t.y * g.h) + 'px)' + (turn ? ' rotate(' + turn + 'deg)' : '');
      frame.style.width = Math.max(2, t.w * g.w) + 'px'; frame.style.height = Math.max(2, t.h * g.h) + 'px';
      tag.textContent = ly.label + ' · ' + Math.round(t.w * RASTER.w) + ' × ' + Math.round(t.h * RASTER.h) + (turn ? ' · ' + Math.round(turn * 10) / 10 + '°' : '');
    }
    const s = { paint, bc, shows: () => live() };
    E.stages.add(s);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => paint()) : null;
    if (ro) ro.observe(mon.el);
    const at = (e, g) => ({ x: (e.clientX - g.ox - g.x) / g.w, y: (e.clientY - g.oy - g.y) / g.h });
    root.addEventListener('pointerdown', e => {
      if (!live() || e.button !== 0 || E.busy) return;
      const g = geom(); if (!g) return;
      e.preventDefault(); e.stopPropagation(); root.focus({ preventScroll: true });
      const p = at(e, g), handle = e.target.dataset && e.target.dataset.h;
      let ly = layerOf(E.sel);
      // Inside the selected layer's frame the selected layer is grabbed, even under another layer (as in OBS);
      // elsewhere the front-most layer under the pointer is selected.
      const t = ly && !ly.hidden ? ly.transform : null;
      const inside = !!t && p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h;
      if (!handle && !inside) {
        let hit = null;
        try { const r = local(bridge().hitTest(E.key, p.x, p.y)); hit = r && r.ok ? r.id : null; } catch (x) { hit = null; }
        if (!hit || !layerOf(hit)) { editSelect(null); return; }
        if (hit !== E.sel) editSelect(hit);
        ly = layerOf(hit);
      }
      if (!ly) return;
      if (ly.locked) { ctx.toast(ly.label + ' is locked. Unlock it in Layers to move it.', { kind: 'warn' }); return; }
      drag = { id: ly.id, handle, p0: p, t0: Object.assign({}, ly.transform), t: Object.assign({}, ly.transform), g, sent: null, moved: false };
      root.setPointerCapture(e.pointerId);
    });
    root.addEventListener('pointermove', e => {
      if (!drag) return;
      const p = at(e, drag.g), dx = p.x - drag.p0.x, dy = p.y - drag.p0.y, t0 = drag.t0, h = drag.handle;
      const t = Object.assign({}, t0);
      if (!h) { t.x = t0.x + dx; t.y = t0.y + dy; }
      else {
        if (h.includes('w')) { t.x = Math.min(t0.x + t0.w - 0.005, t0.x + dx); t.w = t0.w - (t.x - t0.x); }
        if (h.includes('e')) t.w = Math.max(0.005, t0.w + dx);
        if (h.includes('n')) { t.y = Math.min(t0.y + t0.h - 0.005, t0.y + dy); t.h = t0.h - (t.y - t0.y); }
        if (h.includes('s')) t.h = Math.max(0.005, t0.h + dy);
        if (e.shiftKey && t0.w > 0 && t0.h > 0) { const k = Math.max(t.w / t0.w, t.h / t0.h); t.w = t0.w * k; t.h = t0.h * k; if (h.includes('w')) t.x = t0.x + t0.w - t.w; if (h.includes('n')) t.y = t0.y + t0.h - t.h; }
      }
      drag.t = t; drag.moved = true; paint();
      if (raf) return;
      raf = requestAnimationFrame(() => {   // one Broadcast edit per frame at most, so the Preview follows the hand
        raf = 0;
        if (!drag || drag.sent === drag.t) return;
        drag.sent = drag.t;
        try { bridge().updateLayer(E.key, drag.id, { transform: { x: drag.t.x, y: drag.t.y, w: drag.t.w, h: drag.t.h } }); } catch (x) { /* the release below reports it */ }
      });
    });
    const end = async e => {
      if (!drag) return;
      const d = drag; drag = null;
      try { root.releasePointerCapture(e.pointerId); } catch (x) { /* released */ }
      if (!d.moved) { paint(); return; }
      const lab = (d.handle ? 'Resize ' : 'Move ') + ((layerOf(d.id) || {}).label || 'layer');
      // The whole gesture is one undo step: back to where it started.
      await op(lab, (b, key) => b.updateLayer(key, d.id, { transform: { x: d.t.x, y: d.t.y, w: d.t.w, h: d.t.h } }),
        (b, key) => b.updateLayer(key, d.id, { transform: { x: d.t0.x, y: d.t0.y, w: d.t0.w, h: d.t0.h } }));
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('keydown', e => {
      if (!live() || keyUndo(e)) return;
      const ly = layerOf(E.sel);
      if (e.key === 'Escape') { editSelect(null); return; }
      if (!ly) return;
      if (e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); editRemove(ly.id); return; }
      const step = e.shiftKey ? 10 : 1, dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      if (!dx && !dy) return;
      e.preventDefault(); e.stopPropagation();
      if (ly.locked) { ctx.toast(ly.label + ' is locked.', { kind: 'warn' }); return; }
      setLayer(ly.id, 'Nudge ' + ly.label, { transform: { x: ly.transform.x + dx / RASTER.w, y: ly.transform.y + dy / RASTER.h } });
    });
    return { dispose() { E.stages.delete(s); if (BD.stage === s) bdDrop(true); if (ro) ro.disconnect(); cancelAnimationFrame(raf); root.remove(); bc.remove(); } };
  }

  /* Places or updates a source (a Page, Signatory, or Content media item from Library) in the active Preview scene. */
  async function placeInScene(def, o) {
    o = o || {};
    let st = state();
    if (!st || !def) return { ok: false, message: 'Open a project first.' };
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(String(can), { kind: 'warn' }); return { ok: false, message: String(can) }; }
    let l = link();
    if (l.state === 'off' || l.state === 'starting') {
      ctx.toast('Opening Sign’s Studio for this scene…');
      await startBroadcast({ quiet: true });
      l = link();
    }
    if (l.state !== 'ready') { tellLink(l); return { ok: false, message: l.text }; }
    const b = l.bridge;
    await adoptUnlinked(b);
    st = state();
    const pv = local(b.preview());
    const a = scenesApi();
    let scId = (pv && pv.ok && pv.key ? sceneIdOf(pv.key) : null) || (a && typeof a.pvw === 'function' ? a.pvw() : null) || st.settings.scene || (st.scenes[0] && st.scenes[0].id);
    let sc = scId ? M.scene(st, scId) : null;
    if (!sc && st.scenes.length) sc = st.scenes.find(isComposed) || st.scenes[0];
    if (!sc) return { ok: false, message: 'Create a scene first.' };
    if (!isComposed(sc)) {
      return wrapAndAdd(sc.id, { def });
    }
    const e = await ensure(st, sc);
    if (!e.ok) { ctx.toast(e.message, { kind: 'warn' }); return e; }
    // If placing a signing source and the composed scene already has a signing source that can be updated in place:
    if (def.type === 'signing' && o.addNew !== true) {
      const info = local(b.layers(e.key));
      const existing = info && info.ok && Array.isArray(info.layers) ? info.layers.find(ly => ly.type === 'signing' && (!ly.sign || !ly.sign.project || o.replaceSigning !== false)) : null;
      if (existing) {
        const cfg = resolveSource(st, def).config;
        const r = local(await b.configure(e.key, existing.id, cfg, { label: def.label || existing.label }));
        if (r && r.ok) {
          delete X.health[e.key];
          queueWriteBack(60);
          editRefresh(true);
          changed();
          try { b.selectInDocks(document, existing.id); } catch (_) {}
          ctx.toast('Updated "' + (def.label || existing.label) + '" in ' + nameOf(sc) + '.');
          return { ok: true, id: existing.id, scene: sc };
        }
      }
    }
    const r = await addSource(sc.id, def);
    if (!r || !r.ok) {
      if (r && r.message) ctx.toast(r.message, { kind: 'warn' });
      return r || { ok: false };
    }
    editRefresh(true);
    if (E.key === e.key) editSelect(r.id);
    ctx.toast('Placed "' + (def.label || 'source') + '" in ' + nameOf(sc) + '.');
    return { ok: true, id: r.id, scene: sc };
  }

  Studio.register('compose', {
    mount, update, visibility, dispose,
    editor: { refresh: () => editRefresh(true), select: id => editSelect(id), undo: () => editUndo(), add: def => editAdd(def), remove: id => editRemove(id),
      state: () => ({ key: E.key, sceneId: E.sceneId, sel: E.sel, layers: E.data ? E.data.layers.length : 0, order: frontFirst(), undo: E.undo.length, stages: E.stages.size, sections: E.sections.size }) },
    /* For the scenes module and the Show layout (each call is guarded there: without this module they work as before). */
    isShow, pictureIsBroadcast, take, problem, meta, showsCelebration, createScene, openInBroadcast, addSource, placeInScene, sourcesDock, openSourcePicker,
    sourceTools, layerPanel, tfader, openElements,
    previewMonitor, programmeMonitor, paintThumb, thumbStamp,
    painted: sc => !!(sc && X.painted[keyOf(sc.id)]),
    link: () => { const l = link(); return { state: l.state, text: l.text }; },
    startBroadcast, match, mismatch,
    /* For tests and the console: the bridge itself, and this window's sync state. */
    bridge: () => bridge(),
    ctoolsState: () => ({ strip: !!(CT.strip && !CT.strip.hidden), tools: !!(BD.ctools && !BD.ctools.hidden && BD.ctools.childElementCount), note: CT.note && !CT.note.hidden ? CT.note.textContent : '' }),
    tfaderState: () => ({ mounted: !!TF.mounted, mixing: TF.mixing ? TF.mixing.sceneId : null, busy: TF.busy, endpoint: TF.endpoint, wanted: TF.wanted,
      disabled: TF.input ? TF.input.disabled : null, note: TF.note && !TF.note.hidden ? TF.note.textContent : '', why: TF.el ? tfWhy() : '', taking: !!X.taking }),
    broadcastDocks: () => ({ on: BD.on, key: BD.key, stage: !!BD.stage, dock: !!(BD.wrap && BD.wrap.isConnected), inspector: !!(BD.inspWrap && BD.inspWrap.isConnected),
      tools: !!(BD.toolsWrap && BD.toolsWrap.isConnected), effects: BD.fx, section: BD.section ? (BD.section.panel ? 'panel' : 'inspector') : null,
      drawers: BD.drawers ? Object.keys(BD.drawers).filter(k => !BD.drawers[k].hidden).map(k => k + (BD.drawers[k].open ? '*' : '')) : [] }),
    debug: () => ({ link: X.linkState, synced: Object.assign({}, X.synced), notes: local(X.notes), programme: local(X.programme), taking: X.taking, building: !!X.building, writing: X.wbBusy })
  });
})();
