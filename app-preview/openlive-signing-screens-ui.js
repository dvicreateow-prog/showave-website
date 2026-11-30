/* SHOWAVE Sign - Outputs › Screens (signing-screens-2026-11-17).

   The card that sets up and runs several audience screens from one signing (openlive-signing-screens.js holds the
   record's list and the compositor). The Show layout puts it under the Audience screen card (openlive-signing-live.js
   calls card() once and paint() with every Outputs paint).

     Screens      each row: its number, name and pixel size; what it shows (Programme, its part of the wide picture,
                  or a scene of its own); the display it goes to; and one key: Open, then Fill.
     Map          the wide canvas with every screen at its place, live: the same compositor the wall window uses, at
                  the map's own small size, and only while the card is on screen.
     Add screen   a name and a pixel size; it is placed beside the others.
     From Grid Tool   the screens of a Grid Tool layout (names, sizes, places in the pixel map).
     Wall         one window with the whole canvas, for one wide output that an LED processor, Resolume's Input
                  Selection or OBS cuts up; and its link.

   Two routes, one list: the wall window (one output, one renderer) or a window per screen on its own display. A screen
   window is the audience page with &screen=<id>; it follows Go to show's rules (it moves to its display, waits there,
   and fills it with the click this card hands over, or with a click on it). Everything is kept in the project record
   (settings.screens); nothing else is stored. */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio, SS = window.ShowaveSigning;
  if (!Studio || Studio.failed || !SS || !SS.screens || window.ShowaveSigningScreens) return;
  const U = SS.util, OPS = SS.ops, X = SS.screens;
  const AUD_CH = 'showave-signing-audience';
  let ctx = null, ui = null, C = null, paintKey = '', subscribed = false;
  const wins = {};                                                   // windows this workspace opened: name -> Window
  const P = { wall: null, key: '', raf: 0, last: 0, shown: false, drawn: '', io: null, ro: null, bc: null, bcAt: 0, stage: null, stageBusy: false };   // the live map; stage: the Stage view

  /* ---------------------------------------------------------------- helpers */
  const state = () => (ctx && ctx.state) || null;
  const cfgOf = () => X.read(state());
  const find = id => cfgOf().list.find(s => s.id === id) || null;
  const fmt = (w, h) => w + ' × ' + h;
  const toast = (t, o) => { if (ctx) ctx.toast(t, o); };
  const nameOf = id => (ctx && ctx.project ? X.winName(ctx.project.id, ctx.channel, id) : '');
  const editable = () => (state() ? Studio.canEdit() : 'Open or create a project first');
  function heldWin(id) {
    const n = nameOf(id), w = n && wins[n];
    try { if (w && !w.closed) return w; } catch (e) { /* gone */ }
    if (n) delete wins[n];
    return null;
  }
  /* The windows of one screen (or of the wall) heard on the roll-call: how many are open and how many fill a display. */
  function seen(id) {
    const list = ((ctx && ctx.store && ctx.store.presence) || []).filter(p => p && p.role === 'output' && p.extra && (id === 'wall' ? p.extra.wall === true : p.extra.sid === id));
    const on = list.find(p => typeof p.extra.screenName === 'string' && p.extra.screenName);
    return { open: list.length, full: list.filter(p => p.extra.fullscreen === true).length, where: on ? on.extra.screenName.slice(0, 80) : '' };
  }
  function urlOf(extra) {
    const u = new URL(Studio.outputUrl(true));
    Object.keys(extra || {}).forEach(k => u.searchParams.set(k, extra[k]));
    return u.href;
  }
  function overlap(list) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return [a, b];
    }
    return null;
  }
  /* SHOWAVE Broadcast draws a scene of sources as one 16:9 picture (frameInfo('16x9')), and Part screens share it at that
     shape, fitted whole onto the canvas and centred (2026-11-17). -> its size on the canvas, or null when it fills the
     canvas (within two pixels), there is no Part screen or the project has no scene of sources. */
  function partFit(st, cfg) {
    const c = cfg.canvas;
    if (!st || !(c.w > 0 && c.h > 0) || !cfg.list.some(s => s.show === 'part') || !(st.scenes || []).some(x => x && x.type === 'composed')) return null;
    const w = Math.min(c.w, Math.round(c.h * 16 / 9)), h = Math.min(c.h, Math.round(c.w * 9 / 16));
    return c.w - w > 2 || c.h - h > 2 ? { w, h } : null;
  }

  /* ---------------------------------------------------------------- the record */
  /* save(label, patch): patch = {list?, canvas?, sound?, grid?}. No screens left: the setting is removed. */
  function save(label, patch) {
    const st = state();
    if (!st) return Promise.resolve({ ok: false });
    const cur = cfgOf(), raw = (st.settings && st.settings.screens) || {};
    const next = Object.assign({ list: cur.list, canvas: raw.canvas || null, sound: cur.sound, grid: cur.grid }, patch || {});
    const list = (next.list || []).map(s => {
      const o = { id: s.id, name: s.name, x: s.x, y: s.y, w: s.w, h: s.h, show: s.show };
      if (s.display) o.display = { key: s.display.key, name: s.display.name };
      return o;
    });
    const value = list.length ? { list, canvas: next.canvas || null, sound: next.sound && list.some(s => s.id === next.sound) ? next.sound : '', grid: next.grid || null } : null;
    return ctx.commit(label, [OPS.set(['settings', 'screens'], value)]).then(r => { paintKey = ''; paint(); return r; }, () => { paintKey = ''; paint(); return { ok: false }; });
  }
  const patchScreen = (id, patch) => cfgOf().list.map(s => (s.id === id ? Object.assign({}, s, patch) : s));
  // A change of size or place by hand: the list no longer mirrors the Grid Tool layout, and the canvas fits the screens.
  const byHand = list => ({ list, canvas: null, grid: null });

  /* Where a new screen of that size goes: to the right of the others, else below them. null: the canvas is full. */
  function placeFor(list, w, h) {
    const b = X.bounds(list);
    if (b.w + w <= X.MAX_SIDE && h <= X.MAX_SIDE) return { x: b.w, y: 0 };
    if (b.h + h <= X.MAX_SIDE && w <= X.MAX_SIDE) return { x: 0, y: b.h };
    return null;
  }
  const sizeFields = (s, withPlace) => [
    { name: 'name', label: 'Name', type: 'text', value: s.name, placeholder: 'Centre LED' },
    { name: 'w', label: 'Width', type: 'number', unit: 'px', min: X.MIN_SIDE, max: X.MAX_SIDE, step: 1, decimals: 0, value: s.w },
    { name: 'h', label: 'Height', type: 'number', unit: 'px', min: X.MIN_SIDE, max: X.MAX_SIDE, step: 1, decimals: 0, value: s.h }
  ].concat(withPlace ? [
    { name: 'x', label: 'Left', type: 'number', unit: 'px', min: 0, max: X.MAX_SIDE, step: 1, decimals: 0, value: s.x, hint: 'Its place on the wide canvas (the pixel map)' },
    { name: 'y', label: 'Top', type: 'number', unit: 'px', min: 0, max: X.MAX_SIDE, step: 1, decimals: 0, value: s.y }
  ] : []);

  function addScreen() {
    const st = state(), can = editable();
    if (can !== true) { toast(can, { kind: 'warn' }); return; }
    const cfg = cfgOf(), o = st.settings.output;
    if (cfg.list.length >= X.MAX) { toast('A project holds up to ' + X.MAX + ' screens.', { kind: 'warn' }); return; }
    const last = cfg.list[cfg.list.length - 1];
    ui.form({ title: 'Add a screen', ok: 'Add screen', width: 420,
      text: 'A screen of the venue: an LED wall, a projector or a TV, at its own pixel size. It is placed beside the others on the wide canvas.',
      fields: sizeFields({ name: 'Screen ' + (cfg.list.length + 1), w: last ? last.w : o.w, h: last ? last.h : o.h }) }).then(v => {
      if (!v) return;
      const now = cfgOf().list, s = X.clean({ id: U.uid('s'), name: v.name, w: v.w, h: v.h, x: 0, y: 0, show: 'programme' });
      const at = placeFor(now, s.w, s.h);
      if (!at) { toast('The wide canvas is full: it is ' + X.MAX_SIDE + ' px a side at most. Open each screen in its own window instead, or make the screens smaller.', { kind: 'warn' }); return; }
      s.x = at.x; s.y = at.y;
      save('Add screen: ' + s.name, byHand(now.concat([s])));
    });
  }
  function editScreen(id) {
    const s = find(id), can = editable();
    if (!s) return;
    if (can !== true) { toast(can, { kind: 'warn' }); return; }
    ui.form({ title: s.name, ok: 'Apply', width: 420, fields: sizeFields(s, true) }).then(v => {
      if (!v || !find(id)) return;
      const n = X.clean(Object.assign({}, find(id), { name: v.name, w: v.w, h: v.h, x: v.x, y: v.y }));
      const moved = n.x !== s.x || n.y !== s.y || n.w !== s.w || n.h !== s.h, list = patchScreen(id, n);
      save('Screen: ' + n.name, moved ? byHand(list) : { list });
    });
  }
  function removeScreen(id) {
    const s = find(id), can = editable();
    if (!s) return;
    if (can !== true) { toast(can, { kind: 'warn' }); return; }
    const go = () => { const w = heldWin(id); if (w) try { w.close(); } catch (e) { /* closed */ } save('Remove screen: ' + s.name, byHand(cfgOf().list.filter(x => x.id !== id))); };
    if (!seen(id).open) { go(); return; }
    ui.confirm({ title: 'Remove ' + s.name + '?', ok: 'Remove screen', danger: true, body: 'Its window is open. It closes when this workspace opened it; otherwise close it on its display.' }).then(ok => { if (ok) go(); });
  }
  function moveScreen(id, by) {
    const list = cfgOf().list.slice(), i = list.findIndex(s => s.id === id), j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    list.splice(j, 0, list.splice(i, 1)[0]);
    save('Reorder screens', { list });
  }
  function duplicateScreen(id) {
    const s = find(id), can = editable();
    if (!s) return;
    if (can !== true) { toast(can, { kind: 'warn' }); return; }
    const list = cfgOf().list;
    if (list.length >= X.MAX) { toast('A project holds up to ' + X.MAX + ' screens.', { kind: 'warn' }); return; }
    const at = placeFor(list, s.w, s.h);
    if (!at) { toast('The wide canvas is full (' + X.MAX_SIDE + ' px a side at most).', { kind: 'warn' }); return; }
    const n = { id: U.uid('s'), name: (s.name + ' copy').slice(0, 60), x: at.x, y: at.y, w: s.w, h: s.h, show: s.show };
    save('Duplicate screen: ' + s.name, byHand(list.concat([n])));
  }
  function setShow(id, show, label) {
    const can = editable();
    if (can !== true) { toast(can, { kind: 'warn' }); return; }
    save('Screen shows: ' + label, { list: patchScreen(id, { show }) });
  }

  /* ---------------------------------------------------------------- windows */
  function bus(msg) {
    const p = ctx && ctx.project;
    if (!p) return false;
    try { const bc = new window.BroadcastChannel(AUD_CH + ':' + p.id + ':' + ctx.channel); bc.postMessage(Object.assign({ channel: AUD_CH }, msg)); bc.close(); return true; }
    catch (e) { return false; }
  }
  /* -> true when this click went along, so the window may fill its display at once (capability delegation). */
  function sendGoto(win, msg) {
    const ua = window.navigator.userActivation;
    if (!ua || ua.isActive) {
      try { win.postMessage(msg, { targetOrigin: window.location.origin, delegate: 'fullscreen' }); return true; } catch (e) { /* no click to hand over */ }
    }
    try { win.postMessage(msg, window.location.origin); } catch (e2) { /* closed */ }
    return false;
  }
  function displayOf(s, info) { return s && s.display ? (info.list.find(d => d.key === s.display.key) || null) : null; }
  function openWin(id, url, features, what) {
    const name = nameOf(id);
    let w = null;
    try { w = window.open(url, name, features); } catch (e) { w = null; }
    if (!w) { toast('The ' + what + ' window was blocked. Allow pop-ups for SHOWAVE, then try again.', { kind: 'warn', action: { label: 'Copy link', run: () => ui.copy(url, 'Link copied') } }); return null; }
    wins[name] = w;
    try { w.focus(); } catch (e) { /* cross-window */ }
    paintKey = ''; setTimeout(paint, 300);
    return w;
  }
  /* The row's key. Closed: the screen opens (on its display when one is chosen, waiting there). Open here: this click
     is handed to it and it fills its display. Open elsewhere: it is sent to its display; a click on it fills it. */
  function goScreen(id) {
    const s = find(id);
    if (!s || !ctx.project) return;
    const info = Studio.audienceDisplays(), d = displayOf(s, info), held = heldWin(id), a = seen(id), name = nameOf(id);
    if (s.display && !d && info.list.length && info.source !== 'kept') { toast(s.display.name + ' is not connected. Choose another display for ' + s.name + ', or reconnect it.', { kind: 'warn' }); return; }
    if (held) {
      if (a.full && (!d || !a.where || a.where === d.name)) { toast(s.name + ' is on show' + (a.where ? ' on ' + a.where : '') + '.'); return; }
      if (!d && info.list.length > 1) { toast('Choose the display for ' + s.name + ' (the display key beside it), or drag its window there and click it.', { kind: 'warn' }); return; }
      if (!sendGoto(held, { channel: AUD_CH, type: 'goto', display: d ? d.key : '', win: name })) toast('Click ' + s.name + ' once on its display to fill it.');
      return;
    }
    if (a.open) {
      bus({ type: 'goto', display: d ? d.key : '', win: name });
      toast(s.name + ' is open in another window. Click it once on its display to fill it.');
      return;
    }
    const k = Math.min(960 / s.w, 600 / s.h, 1), extra = { screen: id };
    let features = 'popup,width=' + Math.max(240, Math.round(s.w * k)) + ',height=' + Math.max(135, Math.round(s.h * k));
    if (d) {
      extra.display = d.key;
      // On its display at once; on SHOWAVE Sign's own display a smaller window, so the workspace stays reachable.
      if (d.aw > 0 && d.ah > 0 && d.key !== info.studioOn) features = 'popup,left=' + d.al + ',top=' + d.at + ',width=' + d.aw + ',height=' + d.ah;
    }
    if (openWin(id, urlOf(extra), features, s.name)) toast(d ? s.name + ' opens on ' + d.name + '. Press Fill to fill it.' : s.name + ' opens in a window. Drag it onto its display and click it there, or choose its display first.');
  }
  function setDisplay(id, d) {
    const s = find(id);
    if (!s) return;
    const n = Object.assign({}, s);
    if (d) n.display = { key: d.key, name: d.name }; else delete n.display;
    save(d ? 'Display for ' + s.name + ': ' + d.name : 'No display for ' + s.name, { list: cfgOf().list.map(x => (x.id === id ? n : x)) }).then(r => {
      // An open window goes to the new display (it waits there until it is filled).
      if (r && r.ok && d && seen(id).open) { const w = heldWin(id), msg = { channel: AUD_CH, type: 'goto', display: d.key, win: nameOf(id) }; if (w) try { w.postMessage(msg, window.location.origin); } catch (e) { /* closed */ } else bus(msg); }
    });
  }
  function openWall() {
    const cfg = cfgOf();
    if (!cfg.list.length || !ctx.project) return;
    const held = heldWin('wall');
    if (held) { try { held.focus(); } catch (e) { /* cross-window */ } return; }
    if (seen('wall').open) { toast('The wall is open in another window. Bring it to the front from the taskbar.'); return; }
    const k = Math.min(1100 / cfg.canvas.w, 600 / cfg.canvas.h, 1);
    if (openWin('wall', urlOf({ wall: '1' }), 'popup,width=' + Math.max(320, Math.round(cfg.canvas.w * k)) + ',height=' + Math.max(120, Math.round(cfg.canvas.h * k)), 'wall'))
      toast('The wall opens in a window: ' + fmt(cfg.canvas.w, cfg.canvas.h) + '. Put it on the wide output and click it there to fill it.');
  }
  // After this workspace reloads, the screens it opened answer the studio's hello through their opener link.
  window.addEventListener('message', e => {
    const m = e.data;
    if (!m || typeof m !== 'object' || m.channel !== AUD_CH || m.type !== 'mine' || e.origin !== window.location.origin || !e.source || !ctx || !ctx.project) return;
    let name = '';
    try { name = e.source.name; } catch (err) { return; }
    if (name === nameOf('wall') || cfgOf().list.some(s => nameOf(s.id) === name)) { wins[name] = e.source; paintKey = ''; paint(); }
  });

  /* ---------------------------------------------------------------- menus */
  function showsMenu(id, anchor) {
    const st = state(), s = find(id);
    if (!st || !s) return;
    const cur = X.showOf(st, s), types = SS.SCENE_TYPES || {};
    const items = [{ header: s.name + ' shows' },
      { label: 'Programme', detail: 'the scene on air', checked: cur.kind === 'programme', run: () => setShow(id, 'programme', 'Programme') },
      { label: 'Part of the wide picture', detail: 'one scene across the canvas', checked: cur.kind === 'part', run: () => setShow(id, 'part', 'Part of the wide picture') },
      { sep: true }, { header: 'A scene of its own' }];
    if (!st.scenes.length) items.push({ label: 'No scenes yet', disabled: 'Add a scene first.' });
    st.scenes.forEach((sc, i) => {
      const label = sc.name || (types[sc.type] && types[sc.type].label) || 'Scene ' + (i + 1);
      items.push({ label, detail: (types[sc.type] && types[sc.type].label) || '', checked: cur.kind === 'scene' && cur.scene.id === sc.id,
        disabled: sc.type === 'composed' ? 'A scene composed in Broadcast reaches the screens through the programme.' : false, run: () => setShow(id, sc.id, label) });
    });
    ui.menu(anchor, items, { className: 'sg-scr-menu' });
  }
  function displayMenu(id, anchor) {
    const s = find(id);
    if (!s || !anchor.isConnected) return;
    const info = Studio.audienceDisplays(), all = cfgOf().list;
    const items = [{ header: 'Display for ' + s.name }];
    info.list.forEach(d => {
      const other = all.find(x => x.id !== id && x.display && x.display.key === d.key);
      items.push({ label: d.name, detail: fmt(d.w, d.h) + (info.studioOn && d.key === info.studioOn ? ' · Sign is here' : other ? ' · ' + other.name : ''),
        checked: !!(s.display && s.display.key === d.key), run: () => setDisplay(id, d) });
    });
    if (s.display && !info.list.some(d => d.key === s.display.key)) items.push({ label: s.display.name, detail: info.source && info.source !== 'kept' ? 'not connected' : 'not listed yet', checked: true, disabled: 'This display is not listed now.' });
    if (!info.list.length || info.source === 'kept') {
      items.push({ sep: true });
      if (Studio.canAskScreens && Studio.canAskScreens()) items.push({ label: 'Find displays…', detail: 'the browser asks once', run: () => { Promise.resolve(Studio.primeScreens(true)).then(() => { if (ctx && anchor.isConnected) displayMenu(id, anchor); }); } });
      else if (!info.list.length) items.push({ label: 'No displays listed yet', disabled: 'Open a screen once: where this computer allows it, the screen lists the displays. Or drag the screen onto its display and click it there.' });
    }
    if (s.display) items.push({ sep: true }, { label: 'No display', detail: 'a window to drag', run: () => setDisplay(id, null) });
    ui.menu(anchor, items, { className: 'sg-scr-menu' });
  }
  function moreMenu(id, anchor) {
    const st = state(), s = find(id);
    if (!st || !s) return;
    const cfg = cfgOf(), i = cfg.list.findIndex(x => x.id === id), held = heldWin(id);
    ui.menu(anchor, [{ header: s.name },
      { label: 'Name, size and place…', icon: 'edit', run: () => editScreen(id) },
      { label: 'Film sound plays here', checked: X.soundOf(st, cfg) === id, disabled: cfg.list.length < 2 ? 'The only screen plays the sound.' : false, run: () => save('Film sound: ' + s.name, { sound: id }) },
      { sep: true },
      { label: 'Move up', disabled: i <= 0, run: () => moveScreen(id, -1) },
      { label: 'Move down', disabled: i >= cfg.list.length - 1, run: () => moveScreen(id, 1) },
      { label: 'Duplicate', icon: 'duplicate', run: () => duplicateScreen(id) },
      { sep: true },
      { label: 'Copy link for OBS', icon: 'link', run: () => ui.copy(urlOf({ screen: id }), 'Link of ' + s.name + ' copied') },
      { label: 'Close its window', disabled: held ? false : 'This workspace holds no window of this screen.', run: () => { try { held.close(); } catch (e) { /* closed */ } paintKey = ''; setTimeout(paint, 400); } },
      { sep: true },
      { label: 'Remove screen', icon: 'trash', run: () => removeScreen(id) }], { className: 'sg-scr-menu', align: 'right' });
  }
  function wallMenu(anchor) {
    const cfg = cfgOf(), none = cfg.list.length ? false : 'Add a screen first.';
    ui.menu(anchor, [{ header: cfg.list.length ? 'The wide canvas · ' + fmt(cfg.canvas.w, cfg.canvas.h) : 'The wide canvas' },
      { label: 'Open the wall in a window', icon: 'window', detail: 'one output', disabled: none, run: () => openWall() },
      { label: 'Copy wall link for OBS', icon: 'link', disabled: none, run: () => ui.copy(urlOf({ wall: '1' }), 'Wall link copied') },
      { sep: true },
      { label: 'Remove all screens…', icon: 'trash', disabled: none || (editable() === true ? false : editable()), run: () => {
        ui.confirm({ title: 'Remove all screens?', ok: 'Remove screens', danger: true, body: 'The audience screen keeps the programme. Open screen windows show a notice until they are closed.' }).then(ok => { if (ok) save('Remove all screens', { list: [], canvas: null, grid: null, sound: '' }); });
      } }], { className: 'sg-scr-menu' });
  }

  /* ---------------------------------------------------------------- Grid Tool layouts */
  let hubLoad = null;
  function hubOf() {
    try {
      if (window.OpenLiveHub) return window.OpenLiveHub;
      const p = window.parent;
      if (p && p !== window && p.OpenLiveHub) return p.OpenLiveHub;
    } catch (e) { /* another origin */ }
    return null;
  }
  // A Sign tab opened on its own has no hub yet: it is loaded on first use (layouts arrive with the Grid Tool's next Send).
  function loadHub() {
    if (!hubLoad) hubLoad = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'openlive-hub.js';
      s.onload = () => resolve(hubOf()); s.onerror = () => resolve(null);
      document.head.append(s);
    });
    return hubLoad;
  }
  function gridLayouts() {
    const hub = hubOf();
    let recs = null;
    try { recs = hub ? hub.get('grid.screens', null) : null; } catch (e) { recs = null; }
    if (!recs || typeof recs !== 'object' || Array.isArray(recs)) return [];
    return Object.keys(recs).slice(0, 50).map(id => { try { const g = X.fromGrid(recs[id]); return g ? { id, g } : null; } catch (e) { return null; } }).filter(Boolean);
  }
  function takeGrid(id, g) {
    const can = editable();
    if (can !== true) { toast(can, { kind: 'warn' }); return; }
    const cur = cfgOf();
    const go = () => {
      const old = cfgOf().list, byName = n => old.find(s => s.name.toLowerCase() === n.toLowerCase());
      const list = g.list.map(s => { const was = byName(s.name), n = { id: U.uid('s'), name: s.name, x: s.x, y: s.y, w: s.w, h: s.h, show: was ? was.show : 'programme' }; if (was && was.display) n.display = was.display; return X.clean(n); }).filter(Boolean);
      save('Screens from Grid Tool: ' + g.name, { list, canvas: g.canvas, sound: list[g.main] ? list[g.main].id : '', grid: { id, name: g.name, version: g.version } }).then(r => {
        if (r && r.ok && g.turned) toast('“' + g.name + '” has rotated screens: they are taken unrotated.', { kind: 'warn' });
      });
    };
    if (!cur.list.length) { go(); return; }
    ui.confirm({ title: 'Take the screens of “' + g.name + '”?', ok: 'Take screens',
      body: 'The ' + cur.list.length + (cur.list.length === 1 ? ' screen' : ' screens') + ' here ' + (cur.list.length === 1 ? 'is' : 'are') + ' replaced by its ' + g.list.length + '. Screens with the same name keep what they show and their display.' }).then(ok => { if (ok) go(); });
  }
  function gridMenu(anchor) {
    if (!hubOf()) { loadHub().then(() => { if (ctx && anchor.isConnected) gridMenuNow(anchor); }); return; }
    gridMenuNow(anchor);
  }
  function gridMenuNow(anchor) {
    const cfg = cfgOf(), layouts = gridLayouts();
    const items = [{ header: 'Take the screens of a Grid Tool layout' }];
    layouts.forEach(x => items.push({ label: x.g.name, detail: x.g.list.length + (x.g.list.length === 1 ? ' screen · ' : ' screens · ') + fmt(x.g.canvas.w, x.g.canvas.h) + (cfg.grid && cfg.grid.id === x.id && cfg.grid.version !== x.g.version ? ' · changed' : ''),
      checked: !!(cfg.grid && cfg.grid.id === x.id), run: () => takeGrid(x.id, x.g) }));
    if (!layouts.length) items.push({ label: 'No Grid Tool layouts yet', disabled: 'Lay out the screens in the Grid Tool and press Send there: its layouts are listed here.' });
    ui.menu(anchor, items, { className: 'sg-scr-menu' });
  }

  /* ---------------------------------------------------------------- the live map */
  /* ---------------------------------------------------------------- the Stage view (showave-stage-look-2026-11-22)
     The stage design the Grid Tool sends to every app (showave-stage-view.js), above the screens: Checker is the design
     as drawn there; Content puts each screen's live picture, from the same compositor as the map, on its own screen of
     the stage. It shows the layout these screens came from, else the last one sent. While it is on screen it takes the
     map's place; without a stage design the map is as before. */
  let stageLoad = null;
  function loadStage() {
    if (window.ShowaveStageView) return Promise.resolve(window.ShowaveStageView);
    if (!stageLoad) stageLoad = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'showave-stage-view.js';
      s.onload = () => resolve(window.ShowaveStageView || null); s.onerror = () => resolve(null);
      document.head.append(s);
    });
    return stageLoad;
  }
  function stageSync() {
    if (!C || P.stage || P.stageBusy || !hubOf()) return;
    P.stageBusy = true;
    loadStage().then(V => {
      P.stageBusy = false;
      if (!V || !C || P.stage) return;
      P.stage = V.mount(C.stageHost, { app: 'sign', hub: hubOf,
        layout: () => { const g = cfgOf().grid; return (g && g.id) || ''; },
        content: () => (cfgOf().list.length ? '' : 'Take the screens of this layout first: From Grid Tool'),
        onMode: () => { P.drawn = ''; dropWall(); syncLoop(); },
        onChange: () => { P.drawn = ''; paintKey = ''; paint(); } });
      paintKey = ''; paint();
    });
  }
  const stageReady = () => !!(P.stage && P.stage.entry());
  const stageShown = () => !!(C && stageReady() && !C.stageHost.hidden);
  const stageContent = () => stageShown() && P.stage.mode() === 'content';
  // Where a stage screen's picture is in the wall canvas: the Sign screen with its pixel place, else with its name.
  function stageRect(card, m) {
    const k = m.k, list = m.cfg.list, px = Array.isArray(card.px) ? card.px : [];
    const s = list.find(x => x.x === px[0] && x.y === px[1] && x.w === px[2] && x.h === px[3]) || list.find(x => String(x.name).toLowerCase() === String(card.name || '').toLowerCase());
    return s ? [s.x * k, s.y * k, s.w * k, s.h * k] : null;
  }
  function mapPlan() {
    const cfg = cfgOf(), stage = stageContent(), cssW = C && (stage ? C.stageHost.clientWidth : C.mapWell.clientWidth);
    if (!cfg.list.length || !cfg.canvas.w || !cfg.canvas.h || !(cssW > 20)) return null;
    // On the stage each screen is drawn large: the wall canvas at up to 1280 px across.
    if (stage) return { cfg, k: Math.min(1, 1280 / cfg.canvas.w, 1280 / cfg.canvas.h), cssW: 0, cssH: 0, stage: true };
    const dpr = Math.min(2, window.devicePixelRatio || 1), k = Math.min((cssW - 2) / cfg.canvas.w, 150 / cfg.canvas.h);
    return { cfg, k: k * dpr, cssW: Math.max(1, Math.round(cfg.canvas.w * k)), cssH: Math.max(1, Math.round(cfg.canvas.h * k)) };
  }
  function dropWall() { if (P.wall) { try { P.wall.dispose(); } catch (e) { /* closing */ } P.wall = null; } P.key = ''; P.drawn = ''; }
  /* SHOWAVE Broadcast's Programme picture while it runs the show, by the rule the audience windows follow
     (broadcastWanted in signing-output.html), or null; Sign's own programme draws a scene of sources black, so without it
     the map was black in such a show (2026-11-17). The bridge is looked up at most four times a second. */
  function broadcastOver(t) {
    const st = state(), c = st && st.cue;
    if (!c || c.via !== 'broadcast' || (c.scene || null) !== (st.settings.scene || null) || !(st.scenes || []).some(x => x && x.type === 'composed')) return null;
    if (!P.bcAt || t - P.bcAt > 250) { P.bcAt = t || 1; try { const cm = Studio.module('compose'); P.bc = cm && cm.bridge ? cm.bridge() : null; } catch (e) { P.bc = null; } }
    let info = null;
    try { info = P.bc && P.bc.frameInfo ? P.bc.frameInfo() : null; } catch (e) { info = null; }
    return info && info.canvas && info.width > 0 && info.height > 0 ? info : null;
  }
  function drawMap(m) {
    const cv = C.map, src = P.wall.el, g = cv.getContext('2d'), k = P.wall.scale;
    if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(src, 0, 0);
    // The card may sit in its own window (an undocked Outputs panel): its styles are read there.
    const view = (C.root.ownerDocument && C.root.ownerDocument.defaultView) || window;
    const accent = (view.getComputedStyle(C.root).getPropertyValue('--color-accent') || '').trim() || '#4C8DFF';
    const u = Math.max(1, Math.round(k / (m.k / Math.min(2, window.devicePixelRatio || 1)) || 1)), fs = 10 * u;
    g.lineWidth = u; g.font = '700 ' + fs + 'px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
    m.cfg.list.forEach((s, i) => {
      const x = Math.round(s.x * k), y = Math.round(s.y * k), w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k));
      g.strokeStyle = accent; g.globalAlpha = 0.9;
      g.strokeRect(x + u / 2, y + u / 2, w - u, h - u);
      const b = Math.min(fs + 4 * u, w, h);
      g.globalAlpha = 0.82; g.fillStyle = '#0B0C10'; g.fillRect(x, y, b, b);
      g.globalAlpha = 1; g.fillStyle = '#FFFFFF'; g.fillText(String(i + 1), x + b / 2, y + b / 2 + u / 2);
    });
  }
  function tick(t) {
    P.raf = 0;
    if (!C || !ctx || !P.shown || document.hidden) return;
    if (t - P.last >= 66) {                                // 15 frames a second is plenty for a map
      P.last = t;
      const m = mapPlan();
      if (!m || !ctx.store) dropWall();
      else {
        const key = m.k.toFixed(4) + '|' + (ctx.project && ctx.project.id) + '|' + ctx.channel;
        if (!P.wall || P.key !== key) { dropWall(); P.wall = new SS.ScreenWall({ store: ctx.store, scale: m.k, audio: false, advance: false }); P.key = key; }
        if (!m.stage) { C.map.style.width = m.cssW + 'px'; C.map.style.height = m.cssH + 'px'; }
        let changed = false;
        const bo = broadcastOver(t);
        P.wall.setOver(bo ? bo.canvas : null, bo ? bo.stamp : -1);
        try { changed = P.wall.render(t); } catch (e) { console.error('[Signing] Screens map failed', e); dropWall(); return; }
        const dk = P.wall.planKey + '|' + JSON.stringify(m.cfg.list.map(s => [s.x, s.y, s.w, s.h])) + (m.stage ? '|stage|' + P.stage.layoutId() : '');
        if (changed || P.drawn !== dk) { if (m.stage) P.stage.drawContent(P.wall.el, card => stageRect(card, m)); else drawMap(m); P.drawn = dk; }
      }
    }
    P.raf = window.requestAnimationFrame(tick);
  }
  function syncLoop() {
    const want = !!(C && ctx && P.shown && !document.hidden && state() && cfgOf().list.length) && !(stageShown() && !stageContent());
    if (want && !P.raf) P.raf = window.requestAnimationFrame(tick);
    if (!want) { if (P.raf) { window.cancelAnimationFrame(P.raf); P.raf = 0; } if (!state() || !cfgOf().list.length) dropWall(); }
  }

  /* ---------------------------------------------------------------- the card */
  function buildRow(s) {
    const el = ui.el, id = s.id;
    const n = el('span', 'sg-scr-n', { 'aria-hidden': 'true' });
    const name = el('span', 'sg-scr-name');
    const snd = el('span', 'sg-scr-snd', { text: 'Sound', title: 'A film\'s sound plays on this screen', hidden: true });
    const size = el('span', 'sg-scr-size');
    const dot = el('span', 'sg-scr-dot', { 'aria-hidden': 'true' });
    const more = ui.button({ icon: 'sliders', sq: true, small: true, label: 'Screen settings', className: 'sg-scr-more', onClick: () => moreMenu(id, more) });
    const shows = ui.button({ label: 'Programme', small: true, caret: true, className: 'sg-scr-shows', title: 'What this screen shows', onClick: () => showsMenu(id, shows) });
    const pick = ui.button({ icon: 'screen', sq: true, small: true, label: 'Display for this screen', className: 'sg-scr-pick', onClick: () => displayMenu(id, pick) });
    const go = ui.button({ label: 'Open', small: true, soft: true, className: 'sg-scr-go', onClick: () => goScreen(id) });
    [more, shows, pick].forEach(b => { b.setAttribute('aria-haspopup', 'menu'); b.dataset.sgMenuAnchor = ''; });
    const row = el('div', 'sg-scr-row', { role: 'listitem', dataset: { id } }, [
      el('div', 'sg-scr-line', null, [n, name, snd, el('span', 'sg-lv-spacer'), size, dot, more]),
      el('div', 'sg-scr-line', null, [shows, pick, go])]);
    return { row, n, name, snd, size, dot, more, shows, pick, go };
  }
  function card(c) {
    ctx = c; ui = c.ui;
    const el = ui.el;
    const dot = el('span', 'sg-lv-out-dot', { 'aria-hidden': 'true' }), statusText = el('span', 'sg-lv-out-status-text');
    const status = el('span', 'sg-lv-out-status', null, [dot, statusText]);
    const map = el('canvas', 'sg-scr-map', { role: 'img', 'aria-label': 'The screens on the wide canvas, live', 'data-preserve-typography': '' });
    const mapWell = el('div', 'sg-scr-well', { hidden: true }, [map]);
    const stageHost = el('div', 'sg-scr-stage', { hidden: true });   // the Stage view (showave-stage-look-2026-11-22)
    const note = el('p', 'sg-scr-note', { hidden: true });
    const list = el('div', 'sg-scr-list', { role: 'list', 'aria-label': 'Screens' });
    const add = ui.button({ label: 'Add screen', icon: 'plus', small: true, soft: true, title: 'Add a screen of the venue: its name and its pixel size', onClick: () => addScreen() });
    const grid = ui.button({ label: 'From Grid Tool', small: true, caret: true, soft: true, title: 'Take the screens of a Grid Tool layout: names, sizes and places in the pixel map', onClick: () => gridMenu(grid) });
    const wall = ui.button({ label: 'Wall', icon: 'window', small: true, caret: true, title: 'One window with every screen at its place: one wide output for an LED processor, Resolume or OBS', onClick: () => wallMenu(wall) });
    [grid, wall].forEach(b => { b.setAttribute('aria-haspopup', 'menu'); b.dataset.sgMenuAnchor = ''; });
    const root = el('div', 'sg-lv-out sg-scr', { role: 'listitem', dataset: { out: 'screens' } }, [
      el('div', 'sg-lv-out-head', null, [el('span', 'sg-lv-out-icon', { 'aria-hidden': 'true' }, ui.icon('screen')),
        el('span', 'sg-lv-out-title', { text: 'Screens', title: 'Screens' }), el('span', 'sg-lv-spacer'), status]),
      el('p', 'sg-lv-out-text', { text: 'One signing on several screens. Each screen shows the programme, a scene of its own, or its part of one wide picture. The ink appears on all of them together.' }),
      stageHost, mapWell, note, list, el('div', 'sg-lv-out-actions', null, [add, grid, wall])]);
    if (C) { if (P.io) P.io.disconnect(); if (P.ro) P.ro.disconnect(); dropWall(); if (P.stage) { try { P.stage.dispose(); } catch (e) { /* gone */ } P.stage = null; } }
    C = { root, status, statusText, map, mapWell, stageHost, note, list, add, grid, wall, rows: new Map(), order: '' };
    if (window.IntersectionObserver) {
      P.io = new window.IntersectionObserver(entries => { entries.forEach(en => { P.shown = en.isIntersecting; }); syncLoop(); });
      P.io.observe(root);
    } else P.shown = true;
    if (window.ResizeObserver) { P.ro = new window.ResizeObserver(() => { P.drawn = ''; syncLoop(); }); P.ro.observe(mapWell); P.ro.observe(stageHost); }
    if (!subscribed) {
      subscribed = true;
      Studio.on('state', () => paint());
      Studio.on('project', () => { dropWall(); if (P.stage) P.stage.refresh(); paintKey = ''; paint(); });
      Studio.on('channel', () => { dropWall(); if (P.stage) P.stage.refresh(); paintKey = ''; paint(); });
      document.addEventListener('visibilitychange', syncLoop);
    }
    paintKey = '';
    paint();
    return root;
  }
  function paint() {
    if (!C || !ctx) return;
    const st = state(), cfg = X.read(st), list = cfg.list, can = editable();
    const info = st && list.some(s => s.display) ? Studio.audienceDisplays() : null;
    const rows = list.map(s => { const a = seen(s.id), sh = X.showOf(st, s); return [s, a.open, a.full, a.where, sh.label, sh.gone ? 1 : 0, heldWin(s.id) ? 1 : 0]; });
    const wallSeen = seen('wall'), sound = st ? X.soundOf(st, cfg) : '', fit = partFit(st, cfg);
    stageSync();
    const key = JSON.stringify([st ? 1 : 0, ctx.channel, rows, cfg.canvas, sound, cfg.grid, wallSeen, can === true ? 1 : can, info ? info.list.map(d => d.key) : 0, fit,
      stageReady() ? P.stage.layoutId() + ':' + (P.stage.entry().at || 0) : 0]);
    if (key === paintKey) { syncLoop(); return; }
    paintKey = key;
    const open = rows.filter(r => r[1]).length + (wallSeen.open ? 1 : 0), full = rows.filter(r => r[2]).length + (wallSeen.full ? 1 : 0);
    C.statusText.textContent = !list.length ? 'Off' : list.length + (list.length === 1 ? ' screen' : ' screens') + (open ? ' · ' + (full === open ? open + ' on show' : open + ' open') : '');
    C.root.dataset.on = String(open > 0 && full === open);
    C.root.dataset.warn = String(open > 0 && full !== open);
    C.status.title = !open ? '' : full === open ? 'Every open screen fills its display.' : 'Some screens are open but do not fill their display yet.';
    C.stageHost.hidden = !stageReady();
    C.mapWell.hidden = !list.length || stageReady();
    if (P.stage) setTimeout(() => { if (P.stage) P.stage.refresh(); }, 0);   // after this paint: the layout of these screens
    const over = list.length > 1 ? overlap(list) : null;
    C.note.hidden = !list.length;
    C.note.dataset.warn = String(!!over);
    C.note.textContent = !list.length ? '' : over ? over[0].name + ' and ' + over[1].name + ' overlap on the canvas. Move one in its settings.'
      : 'Canvas ' + fmt(cfg.canvas.w, cfg.canvas.h) + (cfg.grid ? ' · from “' + cfg.grid.name + '”' : '') + (wallSeen.open ? ' · wall ' + (wallSeen.full ? 'on show' : 'open') : '')
        + (fit ? ' · Part screens show scenes of sources at 16:9: ' + fmt(fit.w, fit.h) + ' in the middle, black around it' : '');
    const reason = can === true ? false : can;
    C.add.setDisabled(reason || (list.length >= X.MAX ? 'A project holds up to ' + X.MAX + ' screens.' : false));
    C.grid.setDisabled(reason);
    C.wall.setDisabled(st ? false : 'Open or create a project first');
    // Rows are rebuilt only when the screens or their order change.
    const order = list.map(s => s.id).join(',');
    if (order !== C.order) {
      C.order = order;
      const keep = new Map();
      list.forEach(s => keep.set(s.id, C.rows.get(s.id) || buildRow(s)));
      C.rows = keep;
      C.list.replaceChildren(...list.map(s => keep.get(s.id).row));
    }
    rows.forEach((r, i) => {
      const s = r[0], R = C.rows.get(s.id), isOpen = !!r[1], isFull = !!r[2], held = !!r[6];
      R.n.textContent = String(i + 1);
      R.name.textContent = s.name; R.name.title = s.name;
      R.size.textContent = fmt(s.w, s.h);
      R.snd.hidden = !(list.length > 1 && sound === s.id);
      R.row.dataset.state = isFull ? 'full' : isOpen ? 'open' : 'off';
      R.dot.title = isFull ? 'Fills ' + (r[3] || 'its display') : isOpen ? 'Open' + (r[3] ? ' on ' + r[3] : '') + ', not full screen' : 'Closed';
      R.shows.setLabel(r[5] ? 'Programme' : r[4]);
      R.shows.title = r[5] ? 'Its scene was removed: it shows the programme. Choose what this screen shows.' : 'What this screen shows';
      R.shows.classList.toggle('is-warn', !!r[5]);
      R.shows.setDisabled(reason);
      R.more.setDisabled(st ? false : 'Open or create a project first');
      const d = s.display, here = d && info ? info.list.some(x => x.key === d.key) : true;
      R.pick.classList.toggle('is-set', !!d);
      R.pick.classList.toggle('is-missing', !!d && !here && !!info && info.source !== 'kept' && info.list.length > 0);
      R.pick.title = d ? 'Display: ' + d.name + (here ? '' : ' (not listed now)') : 'Choose the display this screen goes to';
      R.pick.setAttribute('aria-label', R.pick.title);
      R.go.setLabel(isFull ? 'On show' : isOpen ? 'Fill' : 'Open');
      R.go.classList.toggle('on', isOpen && !isFull);
      R.go.title = isFull ? s.name + ' fills ' + (r[3] || 'its display') : isOpen ? (held ? 'Fill its display with ' + s.name : s.name + ' is open in another window: a click on it fills its display')
        : 'Open ' + s.name + (d ? ' on ' + d.name : ' in a window');
    });
    syncLoop();
  }

  window.ShowaveSigningScreens = { card, paint, open: goScreen, openWall, windows: wins, map: () => P.wall };
})();
