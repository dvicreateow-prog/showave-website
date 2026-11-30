/* SHOWAVE Sign - programme compositor.

   One output canvas, composited on every render() call, shared by the full-screen output window
   (signing-output.html) and the SHOWAVE "Signing" source. It never draws editor controls.

     var p = new SS.Programme({store, follow: 'live'|'scene', scene: sceneId|null, width, height, audio: bool,
                               advance: bool, onNotice(msg)})
     p.el                 the output canvas (width x height pixels)
     p.setSize(w, h)      fixed size; setSize(0, 0) follows the project's output size again (the default)
     p.render(nowMs)      composites the scene base, video frame, live ink, celebration and crossfade -> changed
     p.status()           {ok, text}
     p.resumeAudio()      after a user gesture: unmute video sound the browser blocked
     p.dispose()

   Layers, bottom to top:
     base         the scene without anything that moves (renderScene), cached until the record, the scene or the
                  size changes; signing and showcase scenes reuse a cached rendered page (page rect x device
                  pixel ratio, capped), so a stroke never redraws the document
     video        media scenes with a film: an internal <video> started at cue.at on the service clock
     ink          the signature being written right now (session strokes + live points)
     outgoing     during a transition the previous scene fades out over the new one
     celebration  played once for a fresh celebration op (never on reload or when older than 20 s)

   follow:'live' shows state.settings.scene (the LIVE scene); follow:'scene' shows opts.scene.
   advance:true lets this programme carry out a film's "after" (next scene) when the film ends. Several screens may
   (the output window, SHOWAVE sources, the workspace monitor): the scene and cue preconditions let only the first
   commit, so the others are refused harmlessly. */
(function (global) {
  'use strict';
  var SS = global.ShowaveSigning;
  if (!SS || !SS.engine) throw new Error('openlive-signing-engine.js must load before openlive-signing-programme.js');
  if (SS.Programme) return;
  var U = SS.util, M = SS.model, C = SS.compose, OPS = SS.ops;

  var CAPTION_MS = 900;          // caption fade-in after a confirmation
  var STALE_MS = 20000;          // a celebration older than this never plays
  var READY_WAIT_MS = 2500;      // a scene whose media is slow still takes over after this
  var VIDEO_WAIT_MS = 4000;
  var PAGE_MAX_SIDE = 6144, PAGE_MAX_PX = 24e6;
  var SPOT_IN_MS = 700, SPOT_OUT_MS = 900;   // the signer spotlight zooming in, and out

  function noop() {}
  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    return c;
  }
  function fitCanvas(c, w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; return true; }
    return false;
  }
  function smooth(k) { k = U.clamp(k, 0, 1); return k * k * (3 - 2 * k); }
  function sameView(a, b) { return Math.abs(a.s - b.s) < 1e-4 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs((a.dim || 0) - (b.dim || 0)) < 1e-3; }
  // Eased, with the scale interpolated geometrically so the field stays put while the zoom changes.
  function lerpView(a, b, k) {
    var e = smooth(k), s = a.s * Math.pow(b.s / a.s, e), t = Math.abs(b.s - a.s) < 1e-6 ? e : (s - a.s) / (b.s - a.s);
    return { s: s, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dim: (a.dim || 0) + ((b.dim || 0) - (a.dim || 0)) * e, signerId: b.signerId || a.signerId };
  }
  function nowMs() { return global.performance && performance.now ? performance.now() : Date.now(); }

  // Geometry is laid out natively at the programme's own size (which can differ from the project output).
  function sized(state, w, h) {
    var st = Object.assign({}, state);
    st.settings = Object.assign({}, state.settings, { output: Object.assign({}, state.settings.output, { w: w, h: h }) });
    return st;
  }
  function signersKey(state, pageId) {
    return M.onPage(state, pageId).map(function (s) {
      var m = s.marker, sig = s.signature;
      return [s.id, s.name, s.title, s.org, s.placeholder ? 1 : 0, m.cx, m.cy, m.h, m.aspect, s.ink || '',
        sig ?(sig.signedAt || 1) + ':' + (sig.strokes || []).length + ':' + sig.aspect : 0].join(',');
    }).join(';');
  }
  function pageKey(state, pageId) {
    var st = state.settings;
    return [JSON.stringify(M.page(state, pageId)), signersKey(state, pageId), JSON.stringify(state.doc), JSON.stringify(state.event),
      M.signedCount(state) + '/' + state.order.length, st.darkness, st.ink, st.ownInk, st.captions, st.captionFont, st.fieldStyle].join('|');
  }
  function mediaKey(state, id) { var m = id && M.media(state, id); return m ? m.id + ':' + m.file + ':' + m.kind + ':' + (m.thumb || '') : ''; }
  function coverPageOf(scene) { return scene && scene.card && scene.card.page || null; }
  /* A composed scene is painted by SHOWAVE Broadcast, never here: it may hold this very programme as a source. It is
     shown as black (its own transition is kept), and status() says why. */
  function shown(scene) {
    return scene && scene.type === 'composed'
      ? { id: scene.id, type: 'black', name: scene.name, transition: scene.transition, fade: scene.fade, celebrate: false, composed: true } : scene;
  }

  function Programme(opts) {
    opts = opts || {};
    if (!opts.store) throw new Error('SS.Programme needs a store');
    this.store = opts.store;
    this.follow = opts.follow === 'scene' ? 'scene' : 'live';
    this.sceneId = opts.scene || null;
    this.audio = !!opts.audio;
    this.advance = !!opts.advance;
    this.onNotice = opts.onNotice || noop;
    this.fixed = opts.width > 0 && opts.height > 0 ? { w: Math.round(opts.width), h: Math.round(opts.height) } : null;
    var o = this.store.state && this.store.state.settings.output;
    this.el = canvas(this.fixed ? this.fixed.w : o ? o.w : 1920, this.fixed ? this.fixed.h : o ? o.h : 1080);
    this.el.setAttribute('data-preserve-typography', '');
    this.ctx = this.el.getContext('2d');
    this.inkCanvas = canvas(this.el.width, this.el.height);
    this.scratch = null;          // the outgoing scene during a transition
    this.fx = null;               // the celebration
    this.tiny = null;             // video backdrop blur
    this.cur = null;
    this.prev = null;
    this.trans = null;
    this.capAnim = null;          // {ids: {signerId: 0}, t0, built} while a caption fades in
    this.celeb = null;
    this.played = {};
    this.dirty = true;
    this.inkDirty = true;
    this.notice = null;
    this.disposed = false;
    var self = this;
    this.onState = function (state, meta) { self.stateChanged(state, meta || {}); };
    this.onLive = function () { self.inkDirty = true; };
    this.onStatus = function () { self.dirty = true; };
    this.store.on('state', this.onState).on('live', this.onLive).on('status', this.onStatus);
    if (this.store.state) this.stateChanged(this.store.state, { full: true, initial: true });
  }

  Programme.prototype.size = function () {
    if (this.fixed) return this.fixed;
    var o = this.store.state && this.store.state.settings.output;
    return o ? { w: o.w, h: o.h } : { w: this.el.width, h: this.el.height };
  };
  Programme.prototype.setSize = function (w, h) {
    this.fixed = w > 0 && h > 0 ? { w: Math.round(w), h: Math.round(h) } : null;
    this.ensureSize();
    this.dirty = true;
  };
  Programme.prototype.ensureSize = function () {
    var s = this.size();
    if (fitCanvas(this.el, s.w, s.h)) {
      fitCanvas(this.inkCanvas, s.w, s.h);
      this.inkDirty = true;
      this.dirty = true;
      if (this.celeb) { this.celeb.run.stop(); this.celeb = null; }
    }
  };

  Programme.prototype.status = function () {
    var s = this.store.status || { ok: false, text: 'Connecting...' };
    if (s.ok && this.cur && this.cur.scene && this.cur.scene.composed) return { ok: false, text: 'The live Sign scene is composed in Broadcast.' };
    if (s.ok && this.notice) return { ok: false, text: this.notice };
    return { ok: !!s.ok, text: s.text || '' };
  };
  Programme.prototype.notify = function (msg) {
    this.notice = msg;
    try { this.onNotice(msg); } catch (e) { /* the caller's handler must not stop the output */ }
  };

  /* ---------------------------------------------------------------- record changes */
  Programme.prototype.targetSceneId = function (state) {
    return this.follow === 'scene' ? this.sceneId : state.settings.scene;
  };

  Programme.prototype.resolveScene = function (state) {
    var id = this.targetSceneId(state);
    var sc = id ? M.scene(state, id) : null;
    if (this.store && this.store.role === 'source' && this.follow === 'live') {
      var sessSigner = state.session && state.signers && state.signers[state.session.signerId];
      var sessPage = sessSigner && sessSigner.marker && sessSigner.marker.page;
      if (sessPage && (!sc || sc.type === 'composed' || sc.type === 'title')) {
        var matchSess = (state.scenes || []).find(function (x) { return x && x.type === 'signing' && x.page === sessPage; });
        if (matchSess) return matchSess;
      }
      if (!sc || sc.type === 'composed') {
        var pid = sessPage || (state.settings && state.settings.page) || (state.content && state.content.pages && state.content.pages[0] && state.content.pages[0].id) || null;
        var signSc = (state.scenes || []).find(function (x) { return x && x.type === 'signing' && (!pid || x.page === pid); }) ||
          (state.scenes || []).find(function (x) { return x && x.type === 'signing'; }) ||
          (state.scenes || []).find(function (x) { return x && x.type === 'showcase'; });
        if (signSc) return pid && signSc.page !== pid ? Object.assign({}, signSc, { id: signSc.id + ':' + pid, page: pid }) : signSc;
        if (pid) return { id: '__live_signing_' + pid, type: 'signing', name: 'Signing', page: pid, transition: 'fade', fade: 0.4, celebrate: true,
          look: { fit: 'contain', backdrop: 'blur', color: '#0B0F18', dim: 0, safe: 0.04, lift: true } };
      }
    }
    return shown(sc);
  };

  Programme.prototype.stateChanged = function (state, meta) {
    if (this.disposed || !state) return;
    this.ensureSize();
    var scene = this.resolveScene(state);
    var curId = this.cur ? this.cur.id : undefined;
    if (!this.cur || (scene ? scene.id : null) !== curId) this.switchTo(scene, !!meta.initial || !this.cur);
    else this.cur.scene = scene;
    if (this.prev) this.prev.scene = shown(M.scene(state, this.prev.id)) || this.prev.scene;
    this.updateCue(this.cur, state);
    this.loadAssets(this.cur);
    this.dirty = true;
    this.inkDirty = true;
    // Moments that only fresh ops trigger: never a reload, a reconnect or a resync.
    if (meta.ops && !meta.full) {
      var self = this;
      meta.ops.forEach(function (o) {
        if (!o || !o.path) return;
        if (o.path[0] === 'celebration' && o.op === 'set' && o.value) self.maybeCelebrate(o.value);
        if (o.path[0] === 'signers' && o.path[2] === 'signature' && o.op === 'set' && o.value) self.captionIn(o.path[1]);
        if (o.path[0] === 'signers' && o.path.length === 2 && o.op === 'merge' && o.value && o.value.signature) self.captionIn(o.path[1]);
      });
    }
  };

  Programme.prototype.makeView = function (scene) {
    return {
      id: scene ? scene.id : null, scene: scene, created: nowMs(), ready: !scene || scene.type === 'black',
      base: null, base0: null, baseKey: '', pageCanvas: null, pageKeyStr: '', cover: null, coverKey: '',
      assets: { page: null, side: null, media: null, cover: null, layers: {} }, assetKey: '', gen: 0, token: null, over: null, overKey: '',
      video: null, videoKey: '', startAt: 0, cueId: null, ended: false, wasPlaying: false, blackAt: 0, newFrame: false, g: null
    };
  };

  Programme.prototype.switchTo = function (scene, instant) {
    if (this.prev) { this.disposeView(this.prev); this.prev = null; }
    var old = this.cur;
    this.cur = this.makeView(scene);
    this.updateCue(this.cur, this.store.state, true);
    if (!old) { this.trans = null; return; }
    // Hold the outgoing picture until the new scene is ready, then fade (or cut) to it.
    var fade = scene && scene.transition !== 'cut' ? Math.max(0, +scene.fade || 0) : 0;
    this.prev = old;
    this.trans = { dur: instant ? 0 : fade * 1000, t0: null };
    this.dirty = true;
  };

  // Films start from cue.at on the shared clock when that cue is for this scene; otherwise from when it appeared.
  Programme.prototype.updateCue = function (v, state, fresh) {
    if (!v || !v.scene || v.scene.type !== 'media') return;
    var cue = state && state.cue;
    if (cue && cue.scene === v.id) {
      if (cue.id !== v.cueId) { v.cueId = cue.id; v.startAt = +cue.at || this.store.now(); v.ended = false; v.wasPlaying = false; v.blackAt = 0; v.blackDone = false; }
    } else if (fresh || !v.startAt) {
      v.startAt = this.store.now();
    }
  };

  Programme.prototype.loadAssets = function (v) {
    if (!v || !v.scene) return;
    var state = this.store.state, scene = v.scene, self = this;
    var parts = [scene.type], jobs = [];
    var side = (scene.type === 'signing' || scene.type === 'showcase') && scene.side && scene.side.kind !== 'none' && scene.side.mediaId ? scene.side.mediaId : null;
    if (scene.type === 'signing' || scene.type === 'showcase') {
      var page = M.page(state, scene.page);
      parts.push(scene.page, page ? page.layers.filter(function (l) { return l.type === 'image'; }).map(function (l) { return mediaKey(state, l.mediaId); }).join(',') : '');
      parts.push(mediaKey(state, side));
    } else if (scene.type === 'title') {
      var cp = coverPageOf(scene), cpage = cp && M.page(state, cp);
      parts.push(cp, cpage ? cpage.layers.filter(function (l) { return l.type === 'image'; }).map(function (l) { return mediaKey(state, l.mediaId); }).join(',') : '');
    } else if (scene.type === 'media') {
      parts.push(mediaKey(state, scene.mediaId));
    }
    var layerIds = C.sceneLayerMedia(scene);
    parts.push('L:' + layerIds.map(function (id) { return mediaKey(state, id); }).join(','));
    var key = parts.join('|');
    if (key === v.assetKey) return;
    v.assetKey = key;
    var token = v.token = {};
    var done = function () { if (v.token !== token) return; v.gen++; v.ready = true; self.dirty = true; };
    // Scene layers: each image once, kept per view; a late image just redraws the base (gen changes).
    var layerImgs = {};
    v.assets.layers = layerImgs;
    layerIds.filter(function (id, i) { return layerIds.indexOf(id) === i; }).forEach(function (id) {
      var m = M.media(state, id);
      if (!m || m.kind !== 'image') return;
      jobs.push(SS.mediaImage(self.store, id).then(function (img) {
        if (v.token !== token) return;
        layerImgs[id] = img;
        if (!img) self.notify('The image "' + (m.name || m.file) + '" could not be loaded.');
      }, function () { /* missing media draws nothing */ }));
    });
    if (scene.type === 'signing' || scene.type === 'showcase') {
      jobs.push(SS.pageAssets(this.store, scene.page).then(function (a) { if (v.token === token) v.assets.page = a; }));
      if (side) jobs.push(this.stillOf(side).then(function (img) { if (v.token === token) v.assets.side = img; }));
      else v.assets.side = null;
    } else if (scene.type === 'title') {
      var coverPage = coverPageOf(scene);
      if (coverPage && M.page(state, coverPage)) jobs.push(SS.pageAssets(this.store, coverPage, true).then(function (a) { if (v.token === token) v.assets.cover = a; }));
      else v.assets.cover = null;
    } else if (scene.type === 'media') {
      var m = M.media(state, scene.mediaId);
      if (v.video) { this.stopVideo(v); }
      v.assets.media = null;
      if (!m) { Promise.all(jobs).then(done, done); return; }
      if (m.kind === 'video') {
        this.startVideo(v, m);
        Promise.all(jobs).then(function () { if (v.token === token) { v.gen++; self.dirty = true; } });
        return;
      }
      jobs.push(SS.mediaImage(this.store, m.id).then(function (img) {
        if (v.token !== token) return;
        v.assets.media = img;
        if (!img) self.notify('The image "' + (m.name || m.file) + '" could not be loaded.');
      }));
    }
    Promise.all(jobs).then(done, done);
  };

  // A still for a side panel: the image itself, or a film's poster frame.
  Programme.prototype.stillOf = function (mediaId) {
    var m = M.media(this.store.state, mediaId);
    if (!m) return Promise.resolve(null);
    if (m.kind === 'image') return SS.mediaImage(this.store, mediaId);
    if (m.thumb) return SS.image(SS.mediaSrc(this.store, mediaId, true)).catch(function () { return null; });
    return Promise.resolve(null);
  };

  /* ---------------------------------------------------------------- film */
  Programme.prototype.wantsSound = function (v) { return this.audio && !(v.scene && v.scene.muted); };

  Programme.prototype.startVideo = function (v, media) {
    var self = this, vid = document.createElement('video'), token = v.token;
    vid.muted = !this.wantsSound(v);
    vid.defaultMuted = vid.muted;
    vid.playsInline = true;
    vid.setAttribute('playsinline', '');
    vid.preload = 'auto';
    vid.loop = !!v.scene.loop;
    v.video = vid;
    v.videoMedia = media;
    var ready = function () { if (v.token === token && !v.ready) { v.ready = true; v.gen++; self.dirty = true; } };
    vid.addEventListener('loadeddata', ready);
    vid.addEventListener('error', function () {
      if (v.token !== token) return;
      self.notify('The film "' + (media.name || media.file) + '" could not be played.');
      ready();
    });
    v.readyTimer = setTimeout(ready, VIDEO_WAIT_MS);
    if (typeof vid.requestVideoFrameCallback === 'function') {
      var tick = function () { if (v.video !== vid) return; v.newFrame = true; vid.requestVideoFrameCallback(tick); };
      vid.requestVideoFrameCallback(tick);
      v.frameCallbacks = true;
    }
    vid.src = SS.mediaSrc(this.store, media.id);
    try { vid.load(); } catch (e) { /* some engines load on src assignment */ }
  };

  Programme.prototype.stopVideo = function (v) {
    var vid = v.video;
    clearTimeout(v.readyTimer);
    v.video = null;
    if (!vid) return;
    try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch (e) { /* already gone */ }
  };

  Programme.prototype.play = function (v) {
    var self = this, vid = v.video;
    if (!vid || v.playPending) return;
    v.playPending = true;
    var p;
    try { p = vid.play(); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(function () { v.playPending = false; }, function (err) {
      v.playPending = false;
      if (v.video !== vid) return;
      if (!vid.muted) {
        // Sound blocked by the browser's autoplay rules: keep the picture going, ask for one click.
        vid.muted = true;
        v.soundBlocked = true;
        self.notify('The browser blocked the film\'s sound. Click the output once to turn it on.');
        self.play(v);
      } else if (err && err.name !== 'AbortError' && global.console) console.warn('Film did not start', err);
    });
  };

  Programme.prototype.resumeAudio = function () {
    var self = this;
    [this.cur, this.prev].forEach(function (v) {
      if (!v || !v.video || !self.wantsSound(v)) return;
      v.video.muted = false;
      v.soundBlocked = false;
      if (!v.video.paused || !v.ended) self.play(v);
    });
    if (this.notice && /sound/i.test(this.notice)) this.notice = null;
  };

  // Keep the film on the shared clock: start at cue.at, loop or end, absorb small drift with the playback rate.
  Programme.prototype.syncVideo = function (v, local) {
    var vid = v.video;
    if (!vid || vid.readyState < 1 || vid.error) return;
    var dur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : (v.videoMedia && v.videoMedia.duration) || 0;
    var t = (this.store.now() - v.startAt) / 1000;
    var loop = !!(v.scene && v.scene.loop);
    vid.loop = loop;
    var want = !this.wantsSound(v) || v.soundBlocked;
    if (vid.muted !== want && !v.soundBlocked) vid.muted = want;
    if (t < 0) {                                  // a cue set slightly in the future: wait on the first frame
      if (!vid.paused) vid.pause();
      if (vid.currentTime > 0.05 && !vid.seeking) vid.currentTime = 0;
      return;
    }
    if (loop && dur > 0) t = t % dur;
    else if (dur > 0 && t >= dur - 0.04) {
      if (!v.ended) {
        v.ended = true;
        if (!vid.paused) vid.pause();
        if (vid.currentTime < dur - 0.3 && !vid.seeking) vid.currentTime = Math.max(0, dur - 0.05);
        this.filmEnded(v);
      }
      return;
    }
    v.ended = false;
    if (vid.seeking) return;
    if (vid.paused) {
      if (Math.abs(vid.currentTime - t) > 0.1) vid.currentTime = t;
      this.play(v);
      return;
    }
    v.wasPlaying = true;
    if (local - (v.lastSync || 0) < 250) return;
    v.lastSync = local;
    var d = t - vid.currentTime;                   // > 0: this screen is behind the clock
    if (loop && dur > 0) { if (d > dur / 2) d -= dur; else if (d < -dur / 2) d += dur; }
    if (Math.abs(d) > 0.5) { vid.currentTime = loop && dur > 0 ? (t + 0.05) % dur : t + 0.05; vid.playbackRate = 1; }
    else vid.playbackRate = Math.abs(d) < 0.015 ? 1 : 1 + U.clamp(d * 2, -0.08, 0.08);
  };

  Programme.prototype.filmEnded = function (v) {
    var scene = v.scene, after = scene && scene.after || 'hold', state = this.store.state;
    if (after === 'hold' || after === 'loop') return;
    if (after === 'black') { v.blackAt = nowMs(); this.dirty = true; return; }
    if (!this.advance || this.follow !== 'live' || !v.wasPlaying || !state || state.settings.scene !== v.id) return;
    var target = after;
    if (after === 'next') {
      var i = state.scenes.indexOf(M.scene(state, v.id));
      target = i >= 0 && state.scenes[i + 1] ? state.scenes[i + 1].id : null;
    }
    if (!target || !M.scene(state, target) || target === v.id) return;
    var now = this.store.now();
    this.store.commit('Film ended: ' + (scene.name || 'film'), [
      OPS.set(['settings', 'scene'], target),
      OPS.set(['cue'], { id: U.uid('q'), scene: target, at: now })
    ], { require: [{ path: ['settings', 'scene'], eq: v.id }].concat(v.cueId ? [{ path: ['cue', 'id'], eq: v.cueId }] : []) }).catch(noop);
  };

  /* ---------------------------------------------------------------- moments */
  Programme.prototype.maybeCelebrate = function (c) {
    if (!c || !c.id || this.played[c.id]) return;
    if (Math.abs(this.store.now() - (+c.at || 0)) > STALE_MS) return;     // stale: never replay late
    var state = this.store.state, v = this.cur, scene = v && v.scene;
    if (!scene || scene.type === 'black' || scene.celebrate === false) return;
    if (c.scene && c.scene !== scene.id && scene.type !== 'signing' && scene.type !== 'showcase') return;
    var style = c.style || (state.settings.celebration || {}).style || 'fireworks';
    this.played[c.id] = true;
    if (style === 'none') return;
    if (this.celeb) { this.celeb.run.stop(); this.celeb = null; }
    var fx = this.fx || (this.fx = canvas(this.el.width, this.el.height));
    fitCanvas(fx, this.el.width, this.el.height);
    var g = v.g || C.sceneGeometry(sized(state, this.el.width, this.el.height), scene);
    var focus = g && g.page ? { x: Math.max(0, g.page.x), w: Math.min(this.el.width, g.page.w) } : null;
    var seconds = +((state.settings.celebration || {}).seconds) || 6;
    var self = this, rec = { id: c.id };
    var seed = 0;
    for (var i = 0; i < c.id.length; i++) seed = (seed * 31 + c.id.charCodeAt(i)) & 0x7fffffff;
    rec.run = SS.celebrate(fx, { style: style, duration: U.clamp(seconds, 1, 60) * 1000, focus: focus, seed: seed || 7,
      onEnd: function () { if (self.celeb === rec) { self.celeb = null; self.dirty = true; } } });
    this.celeb = rec;
    this.dirty = true;
  };

  // Caption fade-in: a second base with the new captions hidden is built once, and the final base is blended
  // over it; nothing is re-rendered per frame.
  Programme.prototype.captionIn = function (signerId) {
    var st = this.store.state && this.store.state.settings;
    // Certificate lines already show the printed name before signing; only floating captions fade in.
    if (!st || st.fieldStyle === 'line' || st.captions === 'none') return;
    var cap = this.capAnim || (this.capAnim = { ids: {}, t0: 0, built: false });
    cap.ids[signerId] = 0;
    cap.t0 = nowMs();
    cap.built = false;
    this.dirty = true;
  };

  /* ---------------------------------------------------------------- drawing */
  Programme.prototype.renderPageCanvas = function (v, state, g, captionAlpha) {
    var pr = g.pageRes || g.page, pageId = v.scene.page, w = pr.w, h = pr.h;     // pageRes: the sharpest size a zoom needs
    var s = Math.min(Math.max(1, Math.min(global.devicePixelRatio || 1, 2)), PAGE_MAX_SIDE / Math.max(w, h, 1), Math.sqrt(PAGE_MAX_PX / Math.max(1, w * h)));
    var pw = Math.max(1, Math.round(w * s)), ph = Math.max(1, Math.round(h * s));
    var c = canvas(pw, ph);
    C.renderSigned(c.getContext('2d'), state, pageId, { x: 0, y: 0, w: pw, h: ph }, v.assets.page || {}, { captionAlpha: captionAlpha || undefined });
    return c;
  };

  Programme.prototype.coverCanvas = function (v, state) {
    var pageId = coverPageOf(v.scene);
    if (!pageId || !M.page(state, pageId)) return null;
    var key = pageKey(state, pageId) + '|' + v.gen;
    if (v.cover && v.coverKey === key) return v.cover;
    var aspect = M.docAspect(state, pageId), long = 1100;   // the cover page's own shape (sign-page-sizes)
    var w = aspect >= 1 ? long : Math.round(long * aspect), h = aspect >= 1 ? Math.round(long / aspect) : long;
    var c = canvas(w, h);
    C.renderSigned(c.getContext('2d'), state, pageId, { x: 0, y: 0, w: w, h: h }, v.assets.cover || {});
    v.cover = c; v.coverKey = key;
    return c;
  };

  Programme.prototype.baseKeyOf = function (v, state, W, H) {
    var scene = v.scene, st = state.settings;
    var parts = [W, H, v.gen, JSON.stringify(scene || null), JSON.stringify(state.doc)];
    if (!scene) return parts.join('|');
    if (scene.type === 'signing' || scene.type === 'showcase') parts.push(pageKey(state, scene.page));
    if (scene.type === 'title') { parts.push(JSON.stringify(state.event), M.signedCount(state) + '/' + state.order.length); if (coverPageOf(scene)) parts.push(pageKey(state, coverPageOf(scene))); }
    if (scene.type === 'media') parts.push(mediaKey(state, scene.mediaId), v.video ? 'v' : 'i');
    if (scene.type !== 'media' && scene.type !== 'black') parts.push(st.showQr ? 1 : 0, st.shareUrl || '');
    if (scene.layers && scene.layers.length) {
      var last = M.lastSigned(state);
      parts.push('live:' + (state.session ? state.session.signerId : '-') + ':' + M.signedCount(state) + '/' + M.list(state).length + ':' + (last ? last.id + '@' + (last.signature.signedAt || 0) : '-'));
    }
    return parts.join('|');
  };

  Programme.prototype.drawBase = function (ctx, v, state, st, g, captionAlpha) {
    var scene = v.scene;
    var assets = { page: v.assets.page || {}, side: v.assets.side, media: v.assets.media, cover: null, layers: v.assets.layers || {} };
    var opts = { video: !!v.video, dimMedia: true, noOver: !!(scene && scene.type === 'media' && v.video) };
    if (scene && (scene.type === 'signing' || scene.type === 'showcase')) {
      if (captionAlpha) {
        // the page with the new captions hidden: rendered once per fade (it is drawn again on every zoom frame)
        var pr0 = g.pageRes || g.page, k0 = pageKey(state, scene.page) + '|' + Math.round(pr0.w) + 'x' + Math.round(pr0.h) + '|' + v.gen + '|' + JSON.stringify(captionAlpha);
        if (!v.pageCanvas0 || v.pageKey0 !== k0) { v.pageCanvas0 = this.renderPageCanvas(v, state, g, captionAlpha); v.pageKey0 = k0; }
        opts.pageCanvas = v.pageCanvas0;
      } else {
        var pr = g.pageRes || g.page, pk = pageKey(state, scene.page) + '|' + Math.round(pr.w) + 'x' + Math.round(pr.h) + '|' + v.gen;
        if (!v.pageCanvas || v.pageKeyStr !== pk) { v.pageCanvas = this.renderPageCanvas(v, state, g, null); v.pageKeyStr = pk; }
        opts.pageCanvas = v.pageCanvas;
      }
    }
    if (scene && scene.type === 'title') assets.cover = this.coverCanvas(v, state);
    if (g.view && v.spotBusy && scene && scene.type === 'signing' && !(state.settings.showQr && state.settings.shareUrl)) {
      // the spotlight is moving: what stays put comes from two layers built once per move
      var W = g.w, H = g.h;
      if (!v.underC || !v.overC || v.splitDone !== v.splitKey) {
        var uc = v.underC || (v.underC = canvas(W, H)), oc = v.overC || (v.overC = canvas(W, H));
        fitCanvas(uc, W, H); fitCanvas(oc, W, H);
        var ux = uc.getContext('2d'), ox = oc.getContext('2d');
        ux.clearRect(0, 0, W, H); ox.clearRect(0, 0, W, H);
        C.renderScene(ux, st, scene, g, assets, Object.assign({}, opts, { part: 'under' }));
        C.renderScene(ox, st, scene, g, assets, Object.assign({}, opts, { part: 'over' }));
        v.splitDone = v.splitKey;
      }
      ctx.drawImage(v.underC, 0, 0);
      C.renderScene(ctx, st, scene, g, assets, Object.assign({}, opts, { part: 'page' }));
      ctx.drawImage(v.overC, 0, 0);
      return;
    }
    C.renderScene(ctx, st, scene, g, assets, opts);
    if (!scene) return;
    var look = scene.look || {};
    if (scene.type === 'media') {
      if (v.video) {
        // A film is drawn per frame over this; only a plain backdrop belongs to the base.
        if (look.fit === 'contain' && look.backdrop && look.backdrop !== 'blur') C.backdrop(ctx, g.area, look, null);
      }
    }
    if (scene.type !== 'media' && scene.type !== 'black' && state.settings.showQr && state.settings.shareUrl) this.drawQr(ctx, g, scene, state.settings.shareUrl);
  };

  // "Scan to download" card: centred in the free space beside the page when there is room, otherwise a corner.
  Programme.prototype.drawQr = function (ctx, g, scene, url) {
    if (typeof global.qrcode !== 'function') return;
    var W = g.w, H = g.h, short = Math.min(W, H), MIN = 128;
    var cw = Math.round(U.clamp(Math.min(H * 0.24, W * 0.17), MIN, 440));
    var margin = Math.round(short * 0.03), x, y, side = null;
    var p = scene.type === 'title' ? null : g.page;
    var right = p ? W - (p.x + p.w) : 0, left = p ? p.x : 0;
    // Beside the page (shrinking to the free space) keeps the document clear; otherwise the bottom-right corner.
    if (p && right - margin * 2 >= MIN) side = 'right';
    else if (p && left - margin * 2 >= MIN) side = 'left';
    if (side) cw = Math.round(Math.min(cw, (side === 'right' ? right : left) - margin * 2));
    var pad = Math.round(cw * 0.09), qr = cw - pad * 2, ch = qr + pad + Math.round(cw * 0.34);
    if (side === 'right') { x = p.x + p.w + (right - cw) / 2; y = (H - ch) / 2; }
    else if (side === 'left') { x = (left - cw) / 2; y = (H - ch) / 2; }
    else if (scene.type === 'title') { x = margin * 1.6; y = H - ch - margin * 1.6; }   // the title card keeps its lower left free
    else { x = W - cw - margin; y = H - ch - margin; }
    x = Math.round(x); y = Math.round(y);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = cw * 0.1; ctx.shadowOffsetY = cw * 0.025;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, cw, ch, cw * 0.07); else ctx.rect(x, y, cw, ch);
    ctx.fill();
    ctx.restore();
    SS.qr.draw(ctx, url, x + pad, y + pad, qr, { ecl: 'M', border: 1, dark: '#0B0D12', light: '#FFFFFF' });
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0B0D12';
    ctx.font = '700 ' + Math.round(cw * 0.085) + 'px ' + SS.FONT;
    ctx.fillText('Scan to download', x + cw / 2, y + qr + pad + cw * 0.13);
    ctx.fillStyle = '#5B5F66';
    ctx.font = '500 ' + Math.round(cw * 0.064) + 'px ' + SS.FONT;
    ctx.fillText('your signed copy', x + cw / 2, y + qr + pad + cw * 0.235);
    ctx.restore();
  };

  /* The spotlight view of a scene at local time (null: the plain page). A new target (someone starts signing a field
     on this page, finishes, or stops) eases from wherever the view is now: in over SPOT_IN_MS, out over SPOT_OUT_MS,
     the light fading on the field it was on. A scene that appears takes its view at once (its own transition shows
     it). v.spotBusy while the view moves. */
  Programme.prototype.spotView = function (v, st, g, local) {
    var t = v.scene && v.scene.look && v.scene.look.spotlight ? C.spotlightView(st, v.scene, g) : null;
    var target = t || { s: 1, x: 0, y: 0, dim: 0, signerId: null }, sp = v.spot;
    if (!sp) v.spot = sp = { from: target, to: target, t0: local, dur: 0, cur: target };
    else if (!sameView(sp.to, target)) {
      var at = sp.cur || sp.to;
      if (!target.dim && at.signerId) target = Object.assign({}, target, { signerId: at.signerId });
      v.spot = sp = { from: at, to: target, t0: null, dur: (target.dim || 0) >= (at.dim || 0) ? SPOT_IN_MS : SPOT_OUT_MS, cur: at };
    }
    if (sp.t0 == null) sp.t0 = local;
    var k = sp.dur > 0 ? U.clamp((local - sp.t0) / sp.dur, 0, 1) : 1;
    sp.cur = k >= 1 ? sp.to : lerpView(sp.from, sp.to, k);
    v.spotBusy = k < 1;
    var c = sp.cur;
    return Math.abs(c.s - 1) < 1e-6 && Math.abs(c.x) < 0.01 && Math.abs(c.y) < 0.01 && !(c.dim > 0.001) ? null : c;
  };

  // Returns true when a base was rebuilt. cap: the running caption fade-in (cur only). local: the frame time.
  Programme.prototype.updateBase = function (v, state, W, H, cap, local) {
    var st = sized(state, W, H);
    var g = C.sceneGeometry(st, v.scene), view = this.spotView(v, st, g, local == null ? nowMs() : local);
    if (view) {
      var res = Math.max(view.s, v.spot.from.s || 1, v.spot.to.s || 1);
      g = C.zoomGeometry(g, view);
      g.pageRes = { w: g.page.w / view.s * res, h: g.page.h / view.s * res };
    }
    v.g = g;
    var key0 = this.baseKeyOf(v, state, W, H);
    v.splitKey = key0;                                  // the still parts while the spotlight moves
    var key = key0 + (view ? '|spot:' + [view.s.toFixed(4), view.x.toFixed(1), view.y.toFixed(1), view.dim.toFixed(3), view.signerId].join(',') : ''), rebuilt = false;
    if (!v.spotBusy && v.underC) { v.underC = v.overC = null; v.splitDone = null; }
    if (key !== v.baseKey || !v.base) {
      var base = v.base || (v.base = canvas(W, H));
      fitCanvas(base, W, H);
      this.drawBase(base.getContext('2d'), v, state, st, g, null);
      v.baseKey = key;
      rebuilt = true;
      if (cap) cap.built = false;
    }
    var fade = !!(cap && v.scene && (v.scene.type === 'signing' || v.scene.type === 'showcase'));
    if (fade && !cap.built) {
      var b0 = v.base0 || (v.base0 = canvas(W, H));
      fitCanvas(b0, W, H);
      this.drawBase(b0.getContext('2d'), v, state, st, g, cap.ids);
      cap.built = true;
      rebuilt = true;
    } else if (!fade && v.base0) { v.base0 = null; rebuilt = true; }
    return rebuilt;
  };

  Programme.prototype.drawVideo = function (ctx, v) {
    var vid = v.video, g = v.g, look = v.scene && v.scene.look || {};
    if (!vid || !g || vid.readyState < 2 || !vid.videoWidth) return;
    var area = g.area, a = vid.videoWidth / vid.videoHeight, fit = look.fit || 'cover';
    var r = fit === 'stretch' ? area : fit === 'contain' ? C.contain(area, a) : C.cover(area, a);
    ctx.save();
    ctx.beginPath(); ctx.rect(area.x, area.y, area.w, area.h); ctx.clip();
    if (fit === 'contain' && (look.backdrop || 'blur') === 'blur') {
      // A cheap, smooth blurred backdrop from the film itself: draw it tiny, then scale it up.
      var tiny = this.tiny || (this.tiny = canvas(96, 54));
      var tw = 96, th = Math.max(8, Math.round(96 * area.h / Math.max(1, area.w)));
      fitCanvas(tiny, tw, th);
      var tc = tiny.getContext('2d'), cr = C.cover({ x: 0, y: 0, w: tw, h: th }, a);
      try { tc.filter = 'blur(3px)'; } catch (e) { /* older engines */ }
      tc.drawImage(vid, cr.x - 4, cr.y - 4, cr.w + 8, cr.h + 8);
      tc.filter = 'none';
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tiny, area.x, area.y, area.w, area.h);
      ctx.fillStyle = 'rgba(2, 6, 16, 0.55)'; ctx.fillRect(area.x, area.y, area.w, area.h);
    }
    ctx.drawImage(vid, r.x, r.y, r.w, r.h);
    if (look.dim > 0) { ctx.fillStyle = 'rgba(0,0,0,' + U.clamp(+look.dim, 0, 1) + ')'; ctx.fillRect(area.x, area.y, area.w, area.h); }
    ctx.restore();
  };

  Programme.prototype.overFilm = function (v, W, H) {
    var scene = v.scene;
    if (!scene || !scene.layers || !scene.layers.some(function (l) { return l && !l.hidden && !l.under; })) { v.over = null; return null; }
    var key = [W, H, v.gen, JSON.stringify(scene.layers), this.store.state && this.store.state.session ? this.store.state.session.signerId : '-'].join('|');
    if (v.over && v.overKey === key) return v.over;
    var c = v.over || (v.over = canvas(W, H));
    fitCanvas(c, W, H);
    var cx = c.getContext('2d');
    cx.clearRect(0, 0, W, H);
    C.renderSceneLayers(cx, sized(this.store.state, W, H), scene, { x: 0, y: 0, w: W, h: H }, v.assets.layers || {}, 'over');
    v.overKey = key;
    return c;
  };

  Programme.prototype.composeView = function (ctx, v, local, withInk, capK) {
    var W = this.el.width, H = this.el.height;
    if (!v.base) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
    ctx.globalAlpha = 1;
    if (v.base0 && capK != null && capK < 1) {
      ctx.drawImage(v.base0, 0, 0);
      ctx.globalAlpha = capK;
      ctx.drawImage(v.base, 0, 0);
      ctx.globalAlpha = 1;
    } else ctx.drawImage(v.base, 0, 0);
    if (v.video) {
      this.drawVideo(ctx, v);
      // Scene layers in front of a film are drawn over each frame (cached until the layers or the size change).
      var over = this.overFilm(v, W, H);
      if (over) ctx.drawImage(over, 0, 0);
    }
    if (v.blackAt) {
      var bk = (local - v.blackAt) / 600;
      ctx.fillStyle = bk >= 1 ? '#000' : 'rgba(0,0,0,' + smooth(bk).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    if (withInk && v.scene && v.scene.type === 'signing' && this.store.state.session) ctx.drawImage(this.inkCanvas, 0, 0);
  };

  Programme.prototype.render = function (now) {
    if (this.disposed) return false;
    var local = typeof now === 'number' && isFinite(now) ? now : nowMs();
    var state = this.store.state;
    var ctx = this.ctx;
    if (!state) {
      if (!this.blanked) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.el.width, this.el.height); this.blanked = true; return true; }
      return false;
    }
    this.ensureSize();
    var W = this.el.width, H = this.el.height, cur = this.cur, prev = this.prev;
    var changed = this.dirty;
    if (!cur.ready && local - cur.created > READY_WAIT_MS) { cur.ready = true; changed = true; }
    var cap = this.capAnim, capK = 1;
    if (cap) {
      var ck = (local - cap.t0) / CAPTION_MS;
      if (ck >= 1) { this.capAnim = cap = null; } else capK = smooth(ck);
      changed = true;
    }
    if (cur.ready && (this.dirty || !cur.base || (cap && !cap.built) || (!cap && cur.base0))) changed = this.updateBase(cur, state, W, H, cap, local) || changed;
    if (prev && (this.dirty || !prev.base)) changed = this.updateBase(prev, state, W, H, null, local) || changed;
    var zooming = !!(cur.spotBusy || (prev && prev.spotBusy));
    if (zooming) this.inkDirty = true;          // the live ink rides the zoom
    [cur, prev].forEach(function (v) {
      if (!v || !v.video) return;
      this.syncVideo(v, local);
      if (v.frameCallbacks ? v.newFrame : !v.video.paused) changed = true;
      v.newFrame = false;
      if (v.blackAt) {
        // Fade to black after the film, then one last fully black frame.
        if (local - v.blackAt < 600 || !v.blackDone) changed = true;
        if (local - v.blackAt >= 600) v.blackDone = true;
      }
    }, this);
    var signing = !!(cur.scene && cur.scene.type === 'signing');
    if (this.inkDirty && (cur.g || !signing)) {
      if (signing) {
        var ictx = this.inkCanvas.getContext('2d');
        ictx.setTransform(1, 0, 0, 1, 0, 0);
        C.renderSceneInk(ictx, sized(state, W, H), cur.scene, cur.g, this.store.liveStrokes);
      }
      var inkOn = signing && !!state.session;
      if (inkOn || this.inkShown) changed = true;
      this.inkShown = inkOn;
      this.inkDirty = false;
    }
    if (this.celeb) changed = true;
    var k = 1;
    if (this.trans) {
      changed = true;
      if (!cur.ready) k = 0;
      else {
        if (this.trans.t0 == null) this.trans.t0 = local;
        k = this.trans.dur > 0 ? (local - this.trans.t0) / this.trans.dur : 1;
      }
      if (k >= 1) { k = 1; this.trans = null; if (prev) { this.disposeView(prev); this.prev = prev = null; } }
    }
    if (!changed) return false;
    // Composite: incoming scene, then the outgoing scene fading out over it, then the celebration.
    if (cur.ready || !prev) this.composeView(ctx, cur, local, true, capK);
    if (prev && k < 1) {
      if (!cur.ready) this.composeView(ctx, prev, local, false);
      else {
        var sc = this.scratch || (this.scratch = canvas(W, H));
        fitCanvas(sc, W, H);
        var sctx = sc.getContext('2d');
        this.composeView(sctx, prev, local, false);
        ctx.globalAlpha = 1 - smooth(k);
        ctx.drawImage(sc, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    if (this.celeb && this.fx) ctx.drawImage(this.fx, 0, 0, W, H);
    this.dirty = zooming;                       // a moving spotlight redraws on the next frame too
    this.blanked = false;
    return true;
  };

  /* ---------------------------------------------------------------- teardown */
  Programme.prototype.disposeView = function (v) {
    if (!v) return;
    v.token = null;
    this.stopVideo(v);
    v.base = v.base0 = v.pageCanvas = v.pageCanvas0 = v.cover = v.over = v.underC = v.overC = null;
  };

  Programme.prototype.dispose = function () {
    if (this.disposed) return;
    this.disposed = true;
    this.store.off('state', this.onState).off('live', this.onLive).off('status', this.onStatus);
    if (this.celeb) { this.celeb.run.stop(); this.celeb = null; }
    this.disposeView(this.cur);
    this.disposeView(this.prev);
    this.cur = this.prev = null;
  };

  SS.Programme = Programme;
})(window);
