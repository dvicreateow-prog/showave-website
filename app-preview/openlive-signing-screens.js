/* SHOWAVE Sign - Screens (signing-screens-2026-11-17).

   One signing, several audience screens. The record keeps the screens of the venue (settings.screens.list): each has
   a name, its pixel size, its place in one wide canvas (the pixel map that an LED processor, Resolume's Input
   Selection or SHOWAVE's Mapper cuts up) and what it shows:
     'programme'   the scene on air, laid out for this screen's own size (the default)
     'part'        this screen's part of ONE picture spread over the whole canvas (a wall driven as several screens)
     <scene id>    a scene of its own, held there whatever is on air
   The signer still signs one page on one pad. Every screen that shows the signing scene draws the same live strokes
   itself, so the ink appears on all of them together.

     SS.screens.read(state)            -> {list, canvas: {w, h}, sound: id | '', grid: {id, name, version} | null}
     SS.screens.clean(raw)             -> a screen with safe values, or null
     SS.screens.bounds(list)           -> {w, h} around the screens
     SS.screens.showOf(state, screen)  -> {kind: 'programme' | 'part' | 'scene', scene, label}
     SS.screens.soundOf(state, cfg)    -> the id of the screen that plays a film's sound
     SS.screens.fromGrid(record)       -> {name, version, turned, main, canvas, list} from a Grid Tool layout, or null
     SS.screens.winName(project, channel, id | 'wall') -> the name of that screen's own window

     var w = new SS.ScreenWall({store, only: screenId | null, audio, advance, scale, onNotice})
     w.el                              one canvas: the whole wall (every screen at its place), or with `only` that
                                       one screen at its own size
     w.render(nowMs)                   -> changed
     w.setOver(canvas | null, stamp)   SHOWAVE Broadcast's picture (a show it runs): whole inside each programme screen,
                                       and fitted whole onto the canvas for the part screens, each taking its piece of it
                                       (2026-11-17: a part screen used to slice Sign's own programme, black for such a show)
     w.status(), w.resumeAudio(), w.dispose()

   Hardware first: screens that show the same thing at the same size share one SS.Programme (one page render, one film
   decode); a programme redraws only when something changed, and the wall only when a programme did. Nothing is stored
   outside the project record. */
(function (global) {
  'use strict';
  var SS = global.ShowaveSigning;
  if (!SS || !SS.Programme) throw new Error('openlive-signing-programme.js must load before openlive-signing-screens.js');
  if (SS.screens) return;
  var U = SS.util, M = SS.model;
  var MAX = 16, MIN_SIDE = 32, MAX_SIDE = SS.OUTPUT_LIMITS ? SS.OUTPUT_LIMITS.max : 8192;
  var ID = /^[A-Za-z0-9-]{1,40}$/;

  function int(v, d) { v = Math.round(+v); return isFinite(v) ? v : d; }

  function clean(raw) {
    if (!raw || typeof raw !== 'object' || !ID.test(String(raw.id || ''))) return null;
    var w = U.clamp(int(raw.w, 1920), MIN_SIDE, MAX_SIDE), h = U.clamp(int(raw.h, 1080), MIN_SIDE, MAX_SIDE);
    var s = {
      id: String(raw.id),
      name: String(raw.name == null ? '' : raw.name).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Screen',
      x: U.clamp(int(raw.x, 0), 0, MAX_SIDE - w), y: U.clamp(int(raw.y, 0), 0, MAX_SIDE - h), w: w, h: h,
      show: raw.show === 'part' ? 'part' : typeof raw.show === 'string' && ID.test(raw.show) ? raw.show : 'programme'
    };
    var d = raw.display;
    if (d && typeof d.key === 'string' && /^screen:[a-z]+:[^\s]{1,300}$/.test(d.key)) s.display = { key: d.key, name: String(d.name || 'Display').slice(0, 80) };
    return s;
  }

  function bounds(list) {
    var w = 0, h = 0;
    (list || []).forEach(function (s) { w = Math.max(w, s.x + s.w); h = Math.max(h, s.y + s.h); });
    return { w: w, h: h };
  }

  function read(state) {
    var raw = state && state.settings && state.settings.screens, out = { list: [], canvas: { w: 0, h: 0 }, sound: '', grid: null };
    if (!raw || typeof raw !== 'object') return out;
    var seen = {};
    (Array.isArray(raw.list) ? raw.list : []).forEach(function (r) {
      var s = out.list.length < MAX ? clean(r) : null;
      if (s && !seen[s.id]) { seen[s.id] = 1; out.list.push(s); }
    });
    // The canvas is never smaller than the screens on it.
    var b = bounds(out.list), c = raw.canvas && typeof raw.canvas === 'object' ? raw.canvas : null;
    out.canvas = { w: U.clamp(Math.max(b.w, c ? int(c.w, 0) : 0), 0, MAX_SIDE), h: U.clamp(Math.max(b.h, c ? int(c.h, 0) : 0), 0, MAX_SIDE) };
    out.sound = typeof raw.sound === 'string' && seen[raw.sound] ? raw.sound : '';
    var g = raw.grid;
    if (g && typeof g === 'object' && typeof g.id === 'string' && g.id) out.grid = { id: g.id.slice(0, 200), name: String(g.name || 'Grid Tool layout').slice(0, 100), version: +g.version || 0 };
    return out;
  }

  /* What a screen shows now. A scene that was removed from the project falls back to the programme (gone: true). */
  function showOf(state, s) {
    if (s.show === 'part') return { kind: 'part', scene: null, label: 'Part of the wide picture' };
    if (s.show !== 'programme') {
      var sc = state ? M.scene(state, s.show) : null;
      if (sc) return { kind: 'scene', scene: sc, label: sc.name || 'Scene' };
      return { kind: 'programme', scene: null, label: 'Programme', gone: true };
    }
    return { kind: 'programme', scene: null, label: 'Programme' };
  }

  /* A film's sound plays once: on the chosen screen, else on the first screen that follows the programme. */
  function soundOf(state, cfg) {
    if (cfg.sound) return cfg.sound;
    var live = cfg.list.filter(function (s) { return showOf(state, s).kind !== 'scene'; })[0];
    return live ? live.id : cfg.list.length ? cfg.list[0].id : '';
  }

  /* A Grid Tool layout (OpenLiveHub grid.screens record) as screens: each enabled screen card with its pixel size and
     its place in the pixel map. A layout without cards is one screen. Rotation is not kept (turned says so). */
  function fromGrid(record) {
    if (!record || typeof record !== 'object') return null;
    var name = String(record.name || 'Grid Tool layout').slice(0, 100), version = +(record.send && record.send.version) || 0;
    var cw = int(record.outputWidthPx, 0), ch = int(record.outputHeightPx, 0);
    var cards = (record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : []).filter(function (c) {
      return c && c.enabled !== false && c.output && +c.output.widthPx > 0 && +c.output.heightPx > 0;
    }).slice(0, MAX);
    if (!cards.length) {
      if (!(cw > 0 && ch > 0)) return null;
      return { name: name, version: version, turned: false, main: 0, canvas: { w: cw, h: ch }, list: [{ name: name.slice(0, 60), x: 0, y: 0, w: cw, h: ch }] };
    }
    var sx = Math.min.apply(null, [0].concat(cards.map(function (c) { return +c.output.xPx || 0; })));
    var sy = Math.min.apply(null, [0].concat(cards.map(function (c) { return +c.output.yPx || 0; })));
    var turned = cards.some(function (c) { return !!((+c.output.rotationDeg || 0) % 360 || (+(c.physical && c.physical.rotationDeg) || 0) % 360); });
    var list = cards.map(function (c, i) {
      return { name: String(c.name || 'Screen ' + (i + 1)).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Screen ' + (i + 1),
        x: Math.round((+c.output.xPx || 0) - sx), y: Math.round((+c.output.yPx || 0) - sy), w: Math.round(+c.output.widthPx), h: Math.round(+c.output.heightPx) };
    });
    // The main screen: the card marked so, else one named centre / main / middle, else the largest.
    var main = -1;
    cards.forEach(function (c, i) { if (main < 0 && c.mainScreen === true) main = i; });
    if (main < 0) cards.forEach(function (c, i) { if (main < 0 && /cent(re|er)|main|middle/i.test(String(c.wallName || '') + ' ' + String(c.name || ''))) main = i; });
    if (main < 0) { main = 0; list.forEach(function (s, i) { if (s.w * s.h > list[main].w * list[main].h) main = i; }); }
    var b = bounds(list), keep = !sx && !sy;
    return { name: name, version: version, turned: turned, main: main, list: list,
      canvas: { w: Math.max(b.w, keep ? cw : 0), h: Math.max(b.h, keep ? ch : 0) } };
  }

  function winName(project, channel, id) {
    return 'showave-signing-output-' + (id === 'wall' ? 'wall' : 's-' + id) + '-' + project + '-' + (channel === 'rehearsal' ? 'rehearsal' : 'live');
  }

  SS.screens = { MAX: MAX, MIN_SIDE: MIN_SIDE, MAX_SIDE: MAX_SIDE, read: read, clean: clean, bounds: bounds, showOf: showOf, soundOf: soundOf,
    fromGrid: fromGrid, winName: winName };

  /* ================================================================ the wall compositor */
  function noop() {}

  function ScreenWall(opts) {
    opts = opts || {};
    if (!opts.store) throw new Error('SS.ScreenWall needs a store');
    this.store = opts.store;
    this.only = opts.only || null;
    this.audio = !!opts.audio;
    this.advance = !!opts.advance;
    this.scale = opts.scale > 0 ? Math.min(1, +opts.scale) : 1;
    this.onNotice = opts.onNotice || noop;
    this.el = document.createElement('canvas');
    this.el.width = 16; this.el.height = 9;
    this.el.setAttribute('data-preserve-typography', '');
    this.ctx = this.el.getContext('2d', { alpha: false });
    this.progs = {};              // key -> {p: SS.Programme, audio}
    this.items = [];
    this.planKey = '';
    this.missing = false;         // `only` names a screen that is not in the list
    this.dirty = true;
    this.over = null; this.overStamp = -1;
    this.disposed = false;
    var self = this;
    this.onState = function (state) { self.plan(state); };
    this.store.on('state', this.onState);
    if (this.store.state) this.plan(this.store.state);
  }

  /* Which programmes are needed, and where each screen is drawn. Runs on every change of the record; programmes are
     created or let go only when a screen's size or what it shows changed. */
  ScreenWall.prototype.plan = function (state) {
    if (this.disposed || !state) return;
    var cfg = read(state), o = state.settings.output, k = this.scale, self = this;
    var list = cfg.list, cv = cfg.canvas, sound = soundOf(state, cfg);
    // No screens set up: the plain programme, as one screen of the project's own output size.
    if (!list.length) { list = [{ id: '', name: 'Programme', x: 0, y: 0, w: o.w, h: o.h, show: 'programme' }]; cv = { w: o.w, h: o.h }; sound = ''; }
    var only = null;
    if (this.only) { only = list.filter(function (s) { return s.id === self.only; })[0] || null; this.missing = !only; }
    var px = function (v) { return Math.max(1, Math.round(v * k)); };
    var W = px(this.only ? (only ? only.w : o.w) : cv.w), H = px(this.only ? (only ? only.h : o.h) : cv.h);
    var items = (this.only ? (only ? [only] : []) : list).map(function (s) {
      var show = showOf(state, s), part = show.kind === 'part', scene = show.kind === 'scene' ? show.scene.id : null;
      var pw = px(part ? cv.w : s.w), ph = px(part ? cv.h : s.h);
      return { id: s.id, part: part, live: !scene, follow: scene ? 'scene' : 'live', scene: scene,
        key: (part ? 'part' : scene ? 'scene:' + scene : 'live') + '|' + pw + 'x' + ph, pw: pw, ph: ph,
        dx: only ? 0 : Math.round(s.x * k), dy: only ? 0 : Math.round(s.y * k), dw: px(s.w), dh: px(s.h),
        sx: part ? Math.round(s.x * k) : 0, sy: part ? Math.round(s.y * k) : 0 };
    });
    // The one programme that plays a film's sound and carries out its "after".
    var soundKey = '', want = {};
    items.forEach(function (it) { if (!soundKey && it.id === sound) soundKey = it.key; want[it.key] = it; });
    Object.keys(this.progs).forEach(function (key) {
      var rec = self.progs[key], au = !!(want[key] && self.audio && key === soundKey);
      if (!want[key] || rec.audio !== au) { rec.p.dispose(); delete self.progs[key]; self.dirty = true; }
    });
    Object.keys(want).forEach(function (key) {
      if (self.progs[key]) return;
      var it = want[key], au = self.audio && key === soundKey;
      self.progs[key] = { audio: au, p: new SS.Programme({ store: self.store, follow: it.follow, scene: it.scene, width: it.pw, height: it.ph,
        audio: au, advance: self.advance && key === soundKey && it.live, onNotice: self.onNotice }) };
      self.dirty = true;
    });
    var planKey = W + 'x' + H + '|' + items.map(function (it) { return [it.key, it.dx, it.dy, it.dw, it.dh, it.sx, it.sy].join(','); }).join(';');
    if (planKey !== this.planKey) {
      this.planKey = planKey;
      if (this.el.width !== W || this.el.height !== H) { this.el.width = W; this.el.height = H; }
      this.dirty = true;
    }
    this.items = items;
  };

  ScreenWall.prototype.size = function () { return { w: this.el.width, h: this.el.height }; };

  ScreenWall.prototype.setOver = function (canvas, stamp) {
    canvas = canvas || null;
    if (canvas === this.over && stamp === this.overStamp) return;
    this.over = canvas; this.overStamp = stamp;
    this.dirty = true;
  };

  ScreenWall.prototype.render = function (now) {
    if (this.disposed) return false;
    var changed = this.dirty, self = this, ctx = this.ctx;
    Object.keys(this.progs).forEach(function (key) { if (self.progs[key].p.render(now)) changed = true; });
    if (!changed) return false;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.el.width, this.el.height);
    this.items.forEach(function (it) {
      var rec = self.progs[it.key];
      if (!rec) return;
      if (self.over && it.live && !it.part) {
        // SHOWAVE Broadcast runs the picture: its frame, whole, inside this screen.
        var ow = self.over.width, oh = self.over.height, s = Math.min(it.dw / ow, it.dh / oh), w = ow * s, h = oh * s;
        ctx.drawImage(self.over, it.dx + (it.dw - w) / 2, it.dy + (it.dh - h) / 2, w, h);
      } else if (self.over && it.part) {
        // SHOWAVE Broadcast runs the picture (Sign's own programme draws its scenes black then): its frame is fitted whole
        // onto the canvas, centred, nothing cropped, and this screen shows its piece of it. Where the canvas is wider or
        // taller than the frame the piece is black (the source rectangle is clipped to the frame).
        var fw = self.over.width, fh = self.over.height, f = Math.min(it.pw / fw, it.ph / fh), fx = (it.pw - fw * f) / 2, fy = (it.ph - fh * f) / 2;
        if (fw > 0 && fh > 0 && f > 0) ctx.drawImage(self.over, (it.sx - fx) / f, (it.sy - fy) / f, it.dw / f, it.dh / f, it.dx, it.dy, it.dw, it.dh);
      } else if (it.part) ctx.drawImage(rec.p.el, it.sx, it.sy, it.dw, it.dh, it.dx, it.dy, it.dw, it.dh);
      else ctx.drawImage(rec.p.el, it.dx, it.dy, it.dw, it.dh);
    });
    this.dirty = false;
    return true;
  };

  ScreenWall.prototype.status = function () {
    if (this.missing) return { ok: false, text: 'This screen is not in the Screens list.' };
    var keys = Object.keys(this.progs);
    for (var i = 0; i < keys.length; i++) { var s = this.progs[keys[i]].p.status(); if (!s.ok) return s; }
    return { ok: true, text: '' };
  };

  ScreenWall.prototype.resumeAudio = function () {
    var self = this;
    Object.keys(this.progs).forEach(function (key) { self.progs[key].p.resumeAudio(); });
  };

  ScreenWall.prototype.dispose = function () {
    if (this.disposed) return;
    this.disposed = true;
    this.store.off('state', this.onState);
    var self = this;
    Object.keys(this.progs).forEach(function (key) { self.progs[key].p.dispose(); });
    this.progs = {}; this.items = [];
  };

  SS.ScreenWall = ScreenWall;
})(window);
