/* SHOWAVE Sign: Sign's own Studio (showave-sign-own-studio-2026-11-22, trial).

   The user, 2026-11-22: "showave Broadcast and showave sign are the same and yet these are two different products. i can
   delete a scene here and then a scene is also deleted from broadcast"; that morning: "showave sign is not showave
   broadcast", "showave sign should be a full clone of showave broadcast with all the tools", "in showave sign we are not
   streaming". Chosen: "Yes, start the trial" of Sign's own studio.

   Until now Sign's Show view borrowed the Broadcast workspace itself (its frame, shown in place over Sign's panel area),
   so every Sign scene was a scene of the operator's Broadcast studio. Here Sign runs Broadcast's Studio as its own: the
   same page (broadcast.html, so every Broadcast tool is there and stays up to date), in a frame of Sign's own document,
   opened as a Broadcast studio of its own for each Sign project and channel (studio id sign-<project>-<channel>). Its
   scenes, sources, Programme and settings are Sign's alone; the Broadcast workspace keeps only its own studio, and
   nothing done in one changes the other. It never streams: it is opened in Record mode, and Sign keeps Broadcast's
   streaming parts put away there (openlive-signing-bcstudio.js).

     the frame   broadcast.html?showaveWorkspace=1&ui=control-room-4&studio=<id>&signStudio=1&embed=1. studio= is
                 Broadcast's own independent studio (openlive-studio-drafts.js): its scenes document, routes, run
                 settings, stream card and programme graphics are kept under that id. embed=1 keeps it out of
                 Broadcast's Open Recent and "start where you left off" (showave-recents.js, the session policy).
     its scenes  Sign's record holds every scene's makeup; Sign's composer (openlive-signing-compose.js) builds them in
                 this studio when it opens, as it did in the Broadcast workspace's studio.
     the window  Sign's modules asked the SHOWAVE window for 'broadcast' (getFrame, preload, inset). host() answers that
                 for Sign's own Studio and passes everything else to the SHOWAVE window, so the Show view, the
                 composer, the console, the guest screen and the output windows use Sign's Studio unchanged.
     on screen   inset(box) puts the frame over Sign's panel area (Sign's own coordinates); Sign's menus, messages and
                 dialogs are drawn above it (z-index 1000, under Sign's overlays at 1100 and up).

   SS.ownStudio = {host() -> host-like object | null, frame() -> the frame of the open project's studio | null,
                   studioId() -> 'sign-<project>-<channel>' | '', release(), version: 1}. */
(function () {
  'use strict';
  const SS = window.ShowaveSigning;
  if (!SS || SS.ownStudio) return;

  const PAGE = 'broadcast.html', ROOT = '.bc-navigation-tabs', LOAD_MS = 45000, Z = 1000;
  const DRAFT = 'openlive.studio-draft.v1:', SCHEMA = 'openlive.studio-draft/1';
  const O = { frame: null, wrap: null, studio: '', ready: false, promise: null, shown: false, base: null, proxy: null };

  function realHost() { try { return window.parent && window.parent !== window ? window.parent.OpenLiveWorkspaceHost || null : null; } catch (e) { return null; } }
  function studio() { try { return window.ShowaveSigningStudio || null; } catch (e) { return null; } }

  /* The open project's studio id: one studio per Sign project and channel; '' while no project is open. */
  function studioId() {
    const S = studio(), p = S && S.project && S.project.id;
    if (typeof p !== 'string' || !/^[A-Za-z0-9-]{3,60}$/.test(p)) return '';
    return 'sign-' + p + '-' + (S.channel === 'rehearsal' ? 'rehearsal' : 'live');
  }

  /* Broadcast opens an independent studio only when its record is whole (openlive-studio-drafts.js context()): the
     same four entries its own "create" writes, made here once, in Record mode. Never touches a whole one. */
  function ensureDraft(id) {
    const ls = window.localStorage;
    const json = key => { try { return JSON.parse(ls.getItem(key) || 'null'); } catch (e) { return null; } };
    const m = json(DRAFT + id), info = json('openlive.broadcast.stream-info.v1:' + id), run = json('openlive.broadcast.run-settings.v1:' + id), routes = json('openlive.broadcast.v1:' + id);
    if (m && m.schema === SCHEMA && m.id === id && info && info.cardId === id && run && (run.mode === 'live' || run.mode === 'record') && Array.isArray(routes)) return;
    const S = studio(), name = S && S.project && (S.project.title || S.project.name);
    const title = ('SHOWAVE Sign · ' + (typeof name === 'string' && name.trim() ? name.trim() : 'Studio')).slice(0, 200);
    ls.setItem('openlive.broadcast.stream-info.v1:' + id, JSON.stringify({ cardId: id, title, description: '', tags: [], privacy: '', language: '',
      thumbnail: '', thumbnailName: '', thumbnailWidth: 0, thumbnailHeight: 0, thumbnailBytes: 0, categories: {}, channelDetails: {}, uniqueDetails: false, titleCleared: false }));
    ls.setItem('openlive.broadcast.run-settings.v1:' + id, JSON.stringify({ mode: 'record', profile: '1080p30', cloud: false, local: true, clipping: false }));
    if (!Array.isArray(routes)) ls.setItem('openlive.broadcast.v1:' + id, '[]');
    ls.setItem(DRAFT + id, JSON.stringify({ schema: SCHEMA, id, title, description: '', mode: 'record', createdAt: (m && Number.isFinite(m.createdAt)) ? m.createdAt : Date.now() }));
  }

  /* Visible or not, as the SHOWAVE window tells its own workspaces: Broadcast's preview loop rests while hidden. */
  function tell(on) {
    const w = O.frame && O.frame.contentWindow;
    if (!w) return;
    let active = !!on;
    try { if (window.__showaveWorkspaceActive === false) active = false; } catch (e) { /* Sign alone */ }
    try {
      w.__showaveWorkspaceActive = active; w.__showaveWorkspaceDetached = false;
      w.dispatchEvent(new w.CustomEvent('showave:workspace-visibility', { detail: { active, detached: false, id: 'broadcast' } }));
    } catch (e) { /* its page is going */ }
  }
  window.addEventListener('showave:workspace-visibility', () => tell(O.shown));

  /* The ✕ of a scene in the Studio's Scenes list (showave-sign-studio-scene-delete-2026-11-23). The Studio shows the scenes
     of Sign's record, built in it by Sign's composer. Broadcast's ✕ took away only the Studio's copy and nothing told Sign,
     so the composer built it again from the record (at the next change of scenes, and on every restart of either app): the
     user deleted scenes and they came back ("why are we still having all these here?", 2026-11-23). Now the ✕ of one of
     Sign's scenes runs Sign's own Delete, as in Sign's Scenes list: the scene leaves the project's record (its page,
     signatures and people stay), the composer takes the Studio's copy away, and both apps read the record after a restart.
     The scene on air is kept ("Take another scene first."); the message offers Undo. A scene that is not one of Sign's is
     Broadcast's to delete, as before. */
  function signSceneOf(win, sceneId) {
    const B = win.OpenLiveSignBridge, S = studio();
    if (!sceneId || !B || typeof B.links !== 'function' || !S || !S.project || !S.state) return null;
    const prefix = S.project.id + '|' + (S.channel === 'rehearsal' ? 'rehearsal' : 'live') + '|';
    let map = {};
    try { const l = B.links(prefix); map = l && l.ok && l.links && l.links.scenes ? l.links.scenes : {}; } catch (e) { map = {}; }
    const key = Object.keys(map).find(k => k.indexOf(prefix) === 0 && map[k] === sceneId);
    const id = key ? key.slice(prefix.length) : '';
    return id && S.state.scenes.some(s => s && s.id === id) ? id : null;
  }
  function deleteSignScene(id) {
    const S = studio(), st = S && S.state, ops = SS.ops, ui = S && S.ui;
    const toast = (text, o) => { try { ui.toast(text, o); } catch (e) { /* no message area */ } };
    if (!st || !ops || typeof ops.del !== 'function' || typeof S.commit !== 'function') return;
    const i = st.scenes.findIndex(s => s && s.id === id);
    if (i < 0) return;
    // A scene is its page (sign-scenes-pages-2026-11-23; the user: "Page and people go too"): the ✕ of a page's own scene
    // deletes the page, with that scene and the people who sign only there: Library's Delete page, which asks first and
    // keeps the scene on air. The last page of a project stays (only its scene goes), and a page shown by another scene
    // too keeps it.
    const sc0 = st.scenes[i], pg = sc0 && (sc0.type === 'signing' || sc0.type === 'showcase') && sc0.follow !== 'signer' ? sc0.page : null;
    if (pg && st.content && st.content.pages.length > 1 && st.content.pages.some(p => p.id === pg) && !st.scenes.some(s => s && s.id !== id && s.follow !== 'signer' && s.page === pg)
      && typeof S.has === 'function' && S.has('page.delete')) {
      // Never silently: a page that cannot be deleted now (on air, locked, offline) says why.
      const air = st.scenes.find(s => s && s.id === (st.settings && st.settings.scene));
      if (air && (air.id === id || air.page === pg)) { toast('Take another scene first: this page is on air.', { kind: 'warn' }); return; }
      const cs = typeof S.commandState === 'function' ? S.commandState('page.delete') : null;
      if (cs && cs.enabled === false) { toast(cs.reason || 'This page cannot be deleted now.', { kind: 'warn' }); return; }
      S.run('page.delete', { id: pg });
      return;
    }
    if (id === (st.settings && st.settings.scene)) { toast('Take another scene first.', { kind: 'warn' }); return; }
    const sc = st.scenes[i], name = (sc.name || ((SS.SCENE_TYPES || {})[sc.type] || {}).label) || 'Scene';
    let shown = name;
    try { shown = (ui && typeof ui.sceneLabel === 'function' && ui.sceneLabel(st, sc)) || name; } catch (e) { shown = name; }
    const label = 'Delete scene: ' + name;
    Promise.resolve(S.commit(label, [ops.del(['scenes', i])], { require: [{ path: ['scenes', i, 'id'], eq: id }] })).then(r => {
      if (!r || !r.ok) { if (!(r && r.offline)) toast(shown + ' was not deleted' + (r && r.error ? ': ' + r.error : '.'), { kind: 'warn' }); return; }
      try { S.announce('Deleted ' + shown + '.'); } catch (e) { /* no announcer */ }
      toast('Deleted ' + shown + '.', { action: { label: 'Undo', run: () => { if (S.undoState.undoLabel === label) S.undo(); else toast('Can\'t undo: something else changed since.', { kind: 'warn' }); } } });
    }, () => {});
  }
  function onSceneDelete(win, event) {
    if (event.defaultPrevented || event.button !== 0) return;
    const t = event.target, b = t && t.closest ? t.closest('button') : null, tile = b && b.closest('.bc-scene[data-scene-id]');
    if (!tile || !/^Delete /.test(b.getAttribute('aria-label') || '')) return;
    const id = signSceneOf(win, tile.dataset.sceneId);
    if (!id) return;
    event.preventDefault(); event.stopImmediatePropagation();
    deleteSignScene(id);
  }

  /* What the SHOWAVE window does for a workspace page, done for Sign's Studio: no title bar of its own, and links to
     other workspaces open those workspaces instead of replacing the Studio. */
  function prepare(win) {
    const d = win.document;
    if (!d.getElementById('showave-workspace-embedded-style')) {
      const st = d.createElement('style'); st.id = 'showave-workspace-embedded-style'; st.textContent = '.win-title{display:none !important}';
      (d.head || d.documentElement).append(st);
    }
    d.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const a = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
      let url; try { url = new URL(a.href, win.location.href); } catch (e) { return; }
      if (url.origin !== window.location.origin) return;
      const h = realHost(), routes = h && Array.isArray(h.routes) ? h.routes : [];
      const route = routes.find(r => { try { return new URL(r.route, window.location.href).pathname === url.pathname; } catch (e) { return false; } });
      if (route) { event.preventDefault(); Promise.resolve(h.activate(route.id)).catch(() => {}); }
      else if (/\/openlive-home\.html$/i.test(url.pathname)) { event.preventDefault(); try { window.top.OpenLiveStartSplash && window.top.OpenLiveStartSplash.showSplash(); } catch (e) { /* no splash */ } }
    }, true);
    d.addEventListener('click', event => onSceneDelete(win, event), true);   // showave-sign-studio-scene-delete-2026-11-23
    tell(O.shown);
  }

  function release() {
    const f = O.frame, w = O.wrap, was = O.shown;
    O.frame = O.wrap = null; O.studio = ''; O.ready = false; O.promise = null; O.shown = false;
    if (f) { try { f.src = 'about:blank'; } catch (e) { /* gone */ } }
    if (w) w.remove();
    // sign-polish-2026-11-30 (A): the Studio on screen was replaced (another channel or project). Sign's Studio view hears
    // it as the end of its inset, as it would from the SHOWAVE window, and shows the new Studio once it is ready. Before,
    // nothing asked for it: after Live <-> Rehearsal the Studio area stayed black until the window was resized.
    if (was) { try { window.dispatchEvent(new CustomEvent('showave:workspace-inset-ended', { detail: { guest: 'broadcast', reason: 'studio-changed' } })); } catch (e) { /* nobody listens */ } }
  }

  function make(id) {
    release();
    ensureDraft(id);
    const wrap = document.createElement('div');
    wrap.className = 'sg-own-studio'; wrap.hidden = true;
    wrap.setAttribute('style', 'position:fixed;z-index:' + Z + ';left:0;top:0;width:0;height:0;background:var(--bg,#252525);');
    const f = document.createElement('iframe');
    f.id = 'sgOwnStudioFrame'; f.name = 'showave-sign-own-studio'; f.title = 'SHOWAVE Sign Studio';
    f.setAttribute('allow', 'camera; microphone; display-capture; autoplay; fullscreen; clipboard-write; window-management; midi');
    f.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#252525;');
    const url = new URL(PAGE, window.location.href);
    url.searchParams.set('showaveWorkspace', '1'); url.searchParams.set('ui', 'control-room-4');
    url.searchParams.set('studio', id); url.searchParams.set('signStudio', '1'); url.searchParams.set('embed', '1');
    O.frame = f; O.wrap = wrap; O.studio = id; O.ready = false; O.matched = false;
    O.promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Sign’s Studio did not finish loading. Choose Sign scenes, then Studio again.')), LOAD_MS);
      const loaded = () => {
        let at = null;
        try { at = new URL(f.contentWindow.location.href); } catch (e) { at = null; }
        if (!at || at.href === 'about:blank') return;            // the empty page a new frame starts with
        f.removeEventListener('load', loaded);
        try {
          if (O.frame !== f) throw new Error('Another project was opened.');
          const w = f.contentWindow, d = f.contentDocument;
          if (at.origin !== window.location.origin || !/\/broadcast\.html$/i.test(at.pathname) || at.searchParams.get('studio') !== id) throw new Error('Sign’s Studio opened an unexpected page.');
          if (!d || !d.querySelector(ROOT)) throw new Error('Sign’s Studio could not load its editor.');
          prepare(w); O.ready = true; clearTimeout(timer); resolve(f);
        } catch (error) { clearTimeout(timer); reject(error); }
      };
      f.addEventListener('load', loaded);
    });
    O.promise.then(() => tidySoon(f), () => {});
    f.src = url.href;                                            // before it is in the document: one load, the Studio's
    wrap.append(f);
    document.body.append(wrap);
  }

  /* A new Broadcast studio starts with one blank scene, "Default" (openlive-studio.js). Sign's Studio holds Sign's scenes:
     once they are there, that blank starter goes. Never a scene with anything in it, never one of Sign's, never the
     scene on air; a starter someone has filled stays. Tried for a minute and a half after the Studio opens. */
  /* sign-polish-2026-11-30 (A): Broadcast's blank starter is not one of Sign's scenes. While it has to stay (it holds
     Programme until Sign takes a scene), Sign's Studio does not list it; Programme and the console say nothing is on air. */
  function hideStarter(w, id) {
    try {
      const d = w && w.document;
      if (!d) return;
      let s = d.getElementById('sgHideStarter');
      if (!id) { if (s) s.remove(); return; }
      const css = 'html.sg-in-sign .bc-rail .bc-scene[data-scene-id="' + String(id).split('"').join('') + '"]{display:none!important}';
      if (!s) { s = d.createElement('style'); s.id = 'sgHideStarter'; (d.head || d.documentElement).append(s); }
      if (s.textContent !== css) s.textContent = css;
    } catch (e) { /* its page is going */ }
  }
  function tidy(f) {
    const w = f.contentWindow, ST = w && w.OpenLiveStudio, B = w && w.OpenLiveSignBridge, S = studio();
    if (!ST || !ST.running || typeof ST.defaultScene !== 'function' || typeof ST.removeScene !== 'function') return false;
    const s = ST.defaultScene(), all = ST.scenes() || [];
    const blank = !!s && s.name === 'Default' && !(s.slots || []).some(x => x && x.sourceId) && !(s.svgParts || []).length && !(s.contentItems || []).length;
    const prefix = S && S.project ? S.project.id + '|' + (S.channel === 'rehearsal' ? 'rehearsal' : 'live') + '|' : '';
    let map = {};
    try { const l = B && typeof B.links === 'function' ? B.links(prefix) : null; map = l && l.links && l.links.scenes ? l.links.scenes : {}; } catch (e) { map = {}; }
    const ids = Object.values(map), sig = JSON.stringify(map);
    if (sig === O.linkSig) O.stable++; else { O.linkSig = sig; O.stable = 0; }
    const starter = blank && !ids.includes(s.id) ? s : null;
    hideStarter(w, starter && ids.length && all.length >= 2 ? starter.id : null);
    if (!ids.length || all.length < 2) return false;                 // Sign's scenes are not there yet
    const on = ST.active && ST.active();
    const st = S && S.state, air = st && st.settings && st.settings.scene, key = air ? prefix + air : '';
    const target = key && map[key] ? all.find(x => x && x.id === map[key]) : null;
    // A new Studio opens on the blank starter, and a Studio opened again (the other channel and back, a reload) on
    // whatever it last had. Its Programme is Sign's: it takes the scene Sign has on air (a cut, as Sign's own Match
    // does), once per Studio page in its first minutes, when Broadcast says that scene is ready for Programme (a take
    // made while its sources are still starting leaves Programme black, found 2026-11-22), or after about 12 s anyway.
    // sign-polish-2026-11-30 (A): before, only a Studio on its blank starter did this, so after Rehearsal and back to
    // Live, Programme stayed black while Sign's bar said what was on air.
    // A Studio opened again may also hold Sign's scene as its Programme without drawing it (Broadcast: pendingTake,
    // "prepared for Programme before output starts"): Programme stayed black while Sign said Signing was on air.
    if (target && on && !O.matched && O.tries < 80) {
      let v = null;
      try { v = typeof ST.initialProgrammeAvailability === 'function' ? ST.initialProgrammeAvailability(['16x9'], target.id) : null; } catch (e) { v = null; }
      const ready = !!(v && v.ok), pending = !!(v && v.pendingTake);
      if (on.id !== target.id || pending) {
        // Sign's scene already there and only waiting to be drawn: no need to wait for the links to settle.
        if (B && typeof B.take === 'function' && ((ready && (O.stable >= 2 || on.id === target.id)) || O.tries > 8)) {
          O.matched = true;
          try { Promise.resolve(B.take(key, { mode: 'cut', ms: 0 })).then(r => { if (!r || r.ok === false) O.matched = false; }, () => { O.matched = false; }); } catch (e) { O.matched = false; }
        }
        return false;
      }
    }
    if (!starter) return true;
    if (on && on.id === starter.id) return false;                    // nothing of Sign's on air yet: the starter stays, unlisted
    ST.removeScene(starter.id);                                      // its tile stays hidden: the rail drew it until its next refresh
    return true;
  }
  function tidySoon(f) {
    let n = 0;
    O.linkSig = ''; O.stable = 0; O.tries = 0;
    const tick = () => {
      O.tries = n;
      if (O.frame !== f || n++ > 1200) return;   // sign-polish (A): until the blank starter has gone, however late the first take
      let done = false;
      try { done = tidy(f); } catch (e) { done = false; }
      if (!done) setTimeout(tick, n < 60 ? 1500 : 4000);
    };
    setTimeout(tick, 1500);
  }

  /* The frame of the open project's studio, or null (not opened yet, or another project's). */
  function current() { return O.frame && O.studio && O.studio === studioId() && O.frame.isConnected ? O.frame : null; }
  /* Show asks for the Studio as soon as SHOWAVE starts, before any project is open: it waits for one (and gives Show its
     Studio then), rather than refusing; a refusal left Show's Studio view blocked once the project opened (found in the
     trial's safety check, 2026-11-22). One wait for every caller. */
  let projectWait = null;
  function forProject() {
    if (!projectWait) projectWait = new Promise(resolve => {
      const tick = () => { if (studioId()) { projectWait = null; resolve(); } else setTimeout(tick, 400); };
      tick();
    });
    return projectWait;
  }
  function load() {
    const id = studioId();
    if (!id) return forProject().then(load);
    if (!(O.frame && O.studio === id && O.promise)) make(id);
    return O.promise.then(() => ({ id: 'broadcast', ready: true }));
  }
  function hide() {
    if (!O.wrap) return;
    O.wrap.hidden = true;
    if (O.shown) { O.shown = false; tell(false); }
  }
  /* inset(box): box is in Sign's own coordinates ({left, top, width, height, cut}); null takes the Studio away. */
  function place(box) {
    if (!box) { hide(); return { ok: true, shown: false }; }
    if (!current() || !O.ready) return { ok: false, reason: 'loading' };
    const left = Math.max(0, Math.round(Number(box.left) || 0)), top = Math.max(0, Math.round(Number(box.top) || 0));
    const width = Math.round(Number(box.width) || 0), height = Math.round(Number(box.height) || 0);
    if (!(width >= 480 && height >= 320)) { hide(); return { ok: false, reason: 'small' }; }
    const s = O.wrap.style;
    s.left = left + 'px'; s.top = top + 'px'; s.width = width + 'px'; s.height = height + 'px';
    // While Sign shows a dialog the Studio is not drawn (as before); Sign's menus and messages are drawn above it.
    s.visibility = box.cut === 'all' ? 'hidden' : '';
    if (!O.shown) { O.shown = true; O.wrap.hidden = false; tell(true); }
    return { ok: true, shown: true, left, top, width, height };
  }

  /* The SHOWAVE window as Sign's modules know it, with 'broadcast' answered by Sign's own Studio. */
  function host() {
    const h = realHost();
    if (!h) return null;
    if (O.base === h && O.proxy) return O.proxy;
    O.base = h;
    O.proxy = Object.freeze(Object.assign({}, h, {
      getFrame: id => id === 'broadcast' ? current() : h.getFrame(id),
      preload: id => id === 'broadcast' ? load() : h.preload(id),
      inset: (owner, guest, box) => guest === 'broadcast' ? place(box) : h.inset(owner, guest, box),
      ownStudio: true
    }));
    return O.proxy;
  }

  SS.ownStudio = Object.freeze({ host, frame: current, studioId, release, version: 1 });
})();
