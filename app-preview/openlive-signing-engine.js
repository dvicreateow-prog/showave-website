/* SHOWAVE Signing engine: the shared project model, live sync, handwriting, document rendering and scenes.

   One engine drives every Signing screen: the Signing workspace, the guest signing screen and tablets, the
   programme output (projection window and SHOWAVE source) and the print exports. Each screen holds the same
   project record and changes it only through ops {op: set|del|push|merge, path, value}. The SHOWAVE signing
   service orders, saves and broadcasts every op, so every screen sees one record.

   A project has two independent sizes:
     document  the printable page people sign (certificate, book cover, poster): millimetres + dpi. Every page
               shares it, and the signing canvas, the signing pad and the exports always show exactly this page.
     output    the audience screen resolution (any size from an LED panel to 4K or portrait). Scenes present
               the document - or imported media and title cards - on that screen without changing the page.
   Pages are designed from layers (imported artwork, text, shapes) over a background and an optional frame.
   Signature fields, captions and ink are stored in normalized page coordinates, so nothing is ever stretched. */
(function (global) {
  'use strict';
  if (global.ShowaveSigning && global.ShowaveSigning.engine) return;
  var SS = global.ShowaveSigning = global.ShowaveSigning || {};
  SS.engine = 2;
  SS.VERSION = '1.0.0';

  /* ---------------------------------------------------------------- constants */
  SS.FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Arial, sans-serif';
  SS.FONTS = {
    sans: { label: 'Sans', family: '"Segoe UI Variable Display", "Segoe UI", system-ui, Arial, sans-serif', weight: 600 },
    serif: { label: 'Serif', family: 'Cambria, Georgia, "Times New Roman", serif', weight: 600 },
    elegant: { label: 'Elegant', family: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif', weight: 400 },
    script: { label: 'Script', family: '"Segoe Script", "Lucida Handwriting", "Brush Script MT", cursive', weight: 400 },
    display: { label: 'Display', family: 'Bahnschrift, "Segoe UI Variable Display", "Segoe UI", Arial, sans-serif', weight: 700 }
  };
  SS.CAPTION_FONTS = SS.FONTS;
  SS.MARGIN = 0.012;     // autographs stay this far inside the page edge (fraction of the page size)

  // Document sizes in millimetres (portrait). Orientation swaps them.
  SS.DOC_PRESETS = [
    { id: 'a4', w: 210, h: 297, label: 'A4', detail: '210 x 297 mm' },
    { id: 'a3', w: 297, h: 420, label: 'A3', detail: '297 x 420 mm' },
    { id: 'a5', w: 148, h: 210, label: 'A5', detail: '148 x 210 mm' },
    { id: 'a2', w: 420, h: 594, label: 'A2', detail: '420 x 594 mm' },
    { id: 'letter', w: 215.9, h: 279.4, label: 'US Letter', detail: '8.5 x 11 in' },
    { id: 'tabloid', w: 279.4, h: 431.8, label: 'Tabloid', detail: '11 x 17 in' },
    { id: 'frame8x10', w: 203.2, h: 254, label: 'Frame 8 x 10', detail: '8 x 10 in' },
    { id: 'frame11x14', w: 279.4, h: 355.6, label: 'Frame 11 x 14', detail: '11 x 14 in' },
    { id: 'square30', w: 300, h: 300, label: 'Square', detail: '300 x 300 mm' },
    { id: 'poster', w: 500, h: 700, label: 'Poster', detail: '500 x 700 mm' }
  ];
  SS.DOC_LIMITS = { min: 50, max: 1500, dpi: [150, 200, 300, 400, 600] };
  SS.OUTPUT_PRESETS = [
    { id: 'hd', w: 1920, h: 1080, label: 'Full HD', detail: '1920 x 1080 · 16:9' },
    { id: 'uhd', w: 3840, h: 2160, label: '4K UHD', detail: '3840 x 2160 · 16:9' },
    { id: 'qhd', w: 2560, h: 1440, label: 'QHD', detail: '2560 x 1440 · 16:9' },
    { id: 'wuxga', w: 1920, h: 1200, label: 'Projector WUXGA', detail: '1920 x 1200 · 16:10' },
    { id: 'led-wide', w: 2560, h: 768, label: 'LED wide', detail: '2560 x 768 · 10:3' },
    { id: 'led-panel', w: 1280, h: 768, label: 'LED panel', detail: '1280 x 768 · 5:3' },
    { id: 'ultrawide', w: 3840, h: 1080, label: 'Ultra-wide', detail: '3840 x 1080 · 32:9' },
    { id: 'portrait', w: 1080, h: 1920, label: 'Portrait screen', detail: '1080 x 1920 · 9:16' },
    { id: 'square', w: 1080, h: 1080, label: 'Square', detail: '1080 x 1080 · 1:1' }
  ];
  SS.OUTPUT_LIMITS = { min: 320, max: 8192 };
  SS.INKS = [
    { id: 'navy', color: '#14264A', label: 'Navy' },
    { id: 'black', color: '#111111', label: 'Black' },
    { id: 'royal', color: '#1E3A8A', label: 'Royal blue' },
    { id: 'gold', color: '#C8A04A', label: 'Gold' },
    { id: 'ivory', color: '#FFF8EA', label: 'Ivory' },
    { id: 'white', color: '#FFFFFF', label: 'White' }
  ];
  SS.FRAMES = {
    none: { label: 'None' },
    classic: { label: 'Classic rule' },
    gilded: { label: 'Gilded' },
    guilloche: { label: 'Guilloche' },
    modern: { label: 'Modern band' },
    deco: { label: 'Art deco' }
  };
  SS.SCENE_TYPES = {
    signing: { label: 'Signing', detail: 'A document page with live handwriting' },
    showcase: { label: 'Showcase', detail: 'The signed document presented as a framed print' },
    media: { label: 'Image or video', detail: 'Any imported still or film' },
    title: { label: 'Title card', detail: 'Announcement with the document as a book' },
    black: { label: 'Black', detail: 'A clean black screen' },
    // Built like a SHOWAVE Broadcast scene (COMPOSE.md): layers of sources, painted by Broadcast's compositor.
    composed: { label: 'Composed', detail: 'Your own layers: cameras, films, images, text and Sign pages' }
  };
  SS.CELEBRATIONS = {
    fireworks: { label: 'Fireworks', detail: 'Gold shells over the signed page' },
    confetti: { label: 'Confetti', detail: 'A soft confetti fall' },
    glow: { label: 'Golden glow', detail: 'A slow light sweep across the page' },
    none: { label: 'None', detail: 'The completed page stays on screen' }
  };

  /* ---------------------------------------------------------------- utilities */
  var U = SS.util = {
    uid: function (prefix) {
      var a = new Uint32Array(2);
      (global.crypto || global.msCrypto).getRandomValues(a);
      return (prefix || '') + a[0].toString(36) + a[1].toString(36);
    },
    clamp: function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
    clone: function (v) { return v == null ? v : JSON.parse(JSON.stringify(v)); },
    esc: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },
    qs: function (name, fallback) {
      var v = new URLSearchParams(global.location.search).get(name);
      return v == null || v === '' ? fallback : v;
    },
    pad: function (n) { return String(n).padStart(2, '0'); },
    stamp: function (d) {
      d = d || new Date();
      return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()) + '_' + U.pad(d.getHours()) + U.pad(d.getMinutes());
    },
    time: function (ms) {
      if (!ms) return '';
      var d = new Date(ms);
      return U.pad(d.getHours()) + ':' + U.pad(d.getMinutes()) + ':' + U.pad(d.getSeconds());
    },
    bytes: function (n) {
      if (!(n > 0)) return '0 KB';
      return n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    },
    slug: function (text) { return String(text || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'Project'; },
    loadImage: function (src) {
      if (typeof global.Image !== 'function') {
        // A Worker (export path) has no Image: fetch the bytes and decode them off the main thread.
        return fetch(src).then(function (r) {
          if (!r.ok) throw new Error('Could not load ' + src);
          return r.blob();
        }).then(function (blob) { return global.createImageBitmap(blob); });
      }
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.decoding = 'async';
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error('Could not load ' + src)); };
        img.src = src;
      });
    },
    hexA: function (hex, a) {
      var h = String(hex || '#000000').replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var n = parseInt(h, 16) || 0;
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    },
    mix: function (a, b, t) {
      function p(hex) { var h = String(hex || '#000000').replace('#', ''); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]; }
      var x = p(a), y = p(b);
      return '#' + x.map(function (v, i) { return Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0'); }).join('');
    },
    luminance: function (hex) {
      var h = String(hex || '#000').replace('#', ''), n = parseInt(h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h, 16) || 0;
      return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    },
    store: {  // per-device preferences only; never the project record
      get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
      set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
    }
  };

  // A drawing surface of w x h: a document canvas on a page, an OffscreenCanvas in a Worker (the export path).
  SS.canvas = function (w, h) {
    if (global.document && typeof global.document.createElement === 'function') {
      var c = global.document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }
    return new global.OffscreenCanvas(w, h);
  };

  /* ---------------------------------------------------------------- service addresses */
  // A paired tablet opened with ?key=... keeps it for later visits; this computer never needs one.
  (function () { var k = U.qs('key', ''); if (k) U.store.set('showave.signing.deviceKey', k); })();
  SS.key = function () { return U.qs('key', '') || U.store.get('showave.signing.deviceKey', ''); };
  SS.apiUrl = function (path, params) {
    var q = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) { if (params[k] != null && params[k] !== '') q.set(k, params[k]); });
    if (SS.key()) q.set('key', SS.key());
    var s = q.toString();
    return 'api/signing/' + path + (s ? '?' + s : '');
  };
  function answer(r) {
    return r.json().catch(function () { return {}; }).then(function (m) {
      m.status = r.status;
      if (!r.ok || m.ok === false) { var e = new Error(m.error || ('The signing service answered ' + r.status)); e.status = r.status; e.body = m; throw e; }
      return m;
    });
  }
  SS.getJSON = function (path, params) { return fetch(SS.apiUrl(path, params), { cache: 'no-store' }).then(answer); };
  SS.postJSON = function (path, params, body) {
    return fetch(SS.apiUrl(path, params), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(answer);
  };
  SS.postBlob = function (path, params, blob) {
    return fetch(SS.apiUrl(path, params), { method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob }).then(answer);
  };

  /* ---------------------------------------------------------------- project model */
  SS.newPage = function (opts) {
    opts = opts || {};
    return { id: U.uid('p'), name: opts.name || 'Page', bg: opts.bg || '#FFFFFF', frame: opts.frame || 'none',
      frameColor: opts.frameColor || '#B8913A', layers: opts.layers || [] };
  };
  SS.newScene = function (type, opts) {
    opts = opts || {};
    var s = { id: U.uid('c'), type: type, name: opts.name || SS.SCENE_TYPES[type].label, transition: 'fade', fade: 0.8,
      look: { fit: 'contain', backdrop: 'color', color: '#0B0F18', dim: 0, safe: 0.04 } };   // plain dark around the page (sign-scenes-pages)
    if (type === 'signing' || type === 'showcase') s.page = opts.page || null;
    if (type === 'signing' && opts.follow) s.follow = 'signer';       // turns to the page of whoever starts signing (M.followOps)
    if (type === 'signing') { s.celebrate = true; s.side = { kind: 'none', mediaId: null, at: 'left' }; }
    if (type === 'media') { s.mediaId = opts.mediaId || null; s.loop = true; s.muted = false; s.after = 'hold'; s.look.fit = 'cover'; s.look.safe = 0; }
    if (type === 'title') s.card = { headline: opts.headline || 'Official Launch', title: opts.title || '', line: '',
      colors: Object.assign({}, CARD.colors), mockup: true, page: opts.page || null };
    // A composed scene is a blank SHOWAVE Broadcast scene (free canvas). compose.scene is exactly Broadcast's own
    // scene-settings export, compose.bind names the project source of each placement, and compose.rev counts the
    // write-backs (the precondition of the next one).
    if (type === 'composed') { s.celebrate = true; s.compose = { v: 1, rev: 0, scene: { name: s.name, layout: 'free', sourceWorkflow: 'obs', slots: [] }, bind: [] }; }
    return s;
  };
  /* Scene layers ("sources"): items placed on the OUTPUT of a scene, drawn over the scene's own content (or behind
     it with under: true). Geometry is a fraction of the output (x, y, w, h), rot is degrees clockwise about the
     centre. Images, text and shapes reuse the page-layer drawing, so sizes are fractions of the output's short side. */
  SS.SCENE_LAYER_KINDS = {
    image: { label: 'Image' }, text: { label: 'Text' }, rect: { label: 'Rectangle' }, ellipse: { label: 'Ellipse' }, line: { label: 'Line' },
    signature: { label: 'Signature' }
  };
  SS.newSceneLayer = function (kind, opts) {
    opts = opts || {};
    var L = { id: U.uid('sl'), name: '', x: 0.3, y: 0.25, w: 0.4, h: 0.5, rot: 0, opacity: 1, hidden: false, locked: false, under: false };
    if (kind === 'image') Object.assign(L, { type: 'image', name: 'Image', mediaId: opts.mediaId || null, fit: 'contain' });
    else if (kind === 'text') Object.assign(L, { type: 'text', name: 'Text', text: 'Your text here', font: 'sans', weight: 700, size: 0.075,
      color: '#FFFFFF', align: 'center', shadow: true, x: 0.15, y: 0.43, w: 0.7, h: 0.14 });
    else if (kind === 'line') Object.assign(L, { type: 'shape', shape: 'line', name: 'Line', fill: null, stroke: '#FFFFFF', strokeWidth: 0.006, x: 0.25, y: 0.47, w: 0.5, h: 0.06 });
    else if (kind === 'signature') Object.assign(L, { type: 'signature', name: 'Signature', signer: 'current', ink: null, valign: 'bottom', x: 0.3, y: 0.4, w: 0.4, h: 0.2 });
    else Object.assign(L, { type: 'shape', shape: kind === 'ellipse' ? 'ellipse' : 'rect', name: kind === 'ellipse' ? 'Ellipse' : 'Rectangle',
      fill: '#DA1F26', stroke: null, strokeWidth: 0, radius: 0, x: 0.35, y: 0.3, w: 0.3, h: 0.4 });
    if (opts.name) L.name = opts.name;
    return Object.assign(L, opts.props || {});
  };
  SS.sceneLayerKind = function (l) { return !l ? '' : l.type === 'shape' ? (l.shape === 'ellipse' ? 'ellipse' : l.shape === 'line' ? 'line' : 'rect') : l.type; };

  SS.defaultState = function (kind, title) {
    kind = kind === 'launch' || kind === 'ceremony' ? kind : 'certificate';
    var page = SS.newPage({ name: 'Page 1' });
    var hold = SS.newScene('title', { name: 'Welcome', headline: kind === 'launch' ? 'Official Launch' : 'Signing Ceremony', title: title || '', page: page.id });
    var sign = SS.newScene('signing', { name: 'Signing', page: page.id });
    var show = SS.newScene('showcase', { name: 'Showcase', page: page.id });
    return {
      schema: 2,
      event: { kind: kind, title: title || 'Untitled project', subtitle: '', org: '', venue: '', date: '' },
      doc: { preset: 'a4', w: 297, h: 210, orientation: 'landscape', dpi: 300 },
      content: { pages: [page], media: [] },
      scenes: [hold, sign, show],
      settings: {
        page: page.id,
        scene: hold.id,
        darkness: 0,
        ink: '#14264A',
        captions: 'titles',
        captionFont: 'sans',
        fieldStyle: 'line',
        celebration: { style: 'fireworks', seconds: 6 },
        output: { preset: 'hd', w: 1920, h: 1080, mode: 'extended', screen: null, screen2: null },
        showQr: false,
        shareUrl: '',
        exportFormat: 'pdf',
        handover: { active: false, at: 0 }
      },
      order: [],
      signers: {},
      session: null,
      celebration: null,
      cue: null,
      updatedAt: 0
    };
  };

  var M = SS.model = {
    defaults: function (kind, title) { return SS.defaultState(kind, title); },
    migrate: function (state) {
      // Fill anything a newer engine expects without touching names, positions, content or signatures.
      var d = SS.defaultState(state && state.event && state.event.kind, state && state.event && state.event.title);
      state = state || d;
      state.schema = 2;
      state.event = Object.assign({}, d.event, state.event || {});
      state.doc = Object.assign({}, d.doc, state.doc || {});
      // A record seen through one page (M.pageState, sign-page-sizes-2026-11-22) is never saved; were one ever, the
      // document's own size comes back.
      if (state.doc.base && typeof state.doc.base === 'object') Object.assign(state.doc, state.doc.base);
      delete state.doc.base; delete state.doc.of;
      state.doc.w = U.clamp(+state.doc.w || 297, SS.DOC_LIMITS.min, SS.DOC_LIMITS.max);
      state.doc.h = U.clamp(+state.doc.h || 210, SS.DOC_LIMITS.min, SS.DOC_LIMITS.max);
      state.doc.dpi = U.clamp(Math.round(+state.doc.dpi || 300), 72, 1200);
      state.content = state.content || {};
      state.content.pages = Array.isArray(state.content.pages) ? state.content.pages : [];
      state.content.media = Array.isArray(state.content.media) ? state.content.media : [];
      state.content.pages.forEach(function (p) {
        if (!Array.isArray(p.layers)) p.layers = [];
        if (!p.bg) p.bg = '#FFFFFF';
        if (!p.frame) p.frame = 'none';
        // Upgrade untouched legacy Launch cover pages whose bottom Title band (y=0.66) collided with signature fields.
        if (p.bg === '#0B1020' && p.frame === 'none' && p.layers.length === 3 && p.layers[0] && p.layers[0].name === 'Title band' && p.layers[0].y === 0.66 && p.layers[1] && p.layers[1].text === '{title}') {
          p.frame = 'gilded';
          p.frameColor = '#D4AF37';
          p.layers = [
            { id: p.layers[0].id || U.uid('l'), type: 'shape', shape: 'rect', x: 0.06, y: 0.06, w: 0.88, h: 0.44, radius: 0.012, fill: 'rgba(18, 28, 54, 0.85)', stroke: 'rgba(212, 175, 55, 0.38)', strokeWidth: 0.002, name: 'Header panel' },
            { id: U.uid('l'), type: 'text', name: 'Kicker', text: 'OFFICIAL LAUNCH & SIGNING', x: 0.12, y: 0.12, w: 0.76, h: 0.04, size: 0.024, font: 'sans', weight: 700, spacing: 0.22, upper: true, align: 'center', color: '#D4AF37' },
            { id: p.layers[1].id || U.uid('l'), type: 'text', name: 'Title', text: '{title}', x: 0.10, y: 0.19, w: 0.80, h: 0.14, size: 0.068, font: 'elegant', weight: 700, align: 'center', color: '#FFFFFF', shadow: true, fit: 'shrink', maxLines: 2 },
            { id: p.layers[2].id || U.uid('l'), type: 'text', name: 'Subtitle', text: '{subtitle}', x: 0.14, y: 0.34, w: 0.72, h: 0.06, size: 0.028, font: 'sans', weight: 500, align: 'center', color: '#CBD5E1' },
            { id: U.uid('l'), type: 'text', name: 'Event details', text: '{org} · {date}', x: 0.14, y: 0.42, w: 0.72, h: 0.04, size: 0.021, font: 'sans', weight: 600, spacing: 0.10, upper: true, align: 'center', color: '#94A3B8' },
            { id: U.uid('l'), type: 'shape', shape: 'rect', x: 0.06, y: 0.54, w: 0.88, h: 0.39, radius: 0.012, fill: 'rgba(251, 247, 238, 0.96)', stroke: '#D4AF37', strokeWidth: 0.003, name: 'Signing parchment' },
            { id: U.uid('l'), type: 'text', name: 'Signing heading', text: 'OFFICIAL SIGNATORIES & ENDORSEMENT', x: 0.12, y: 0.565, w: 0.76, h: 0.035, size: 0.019, font: 'sans', weight: 700, spacing: 0.18, upper: true, align: 'center', color: '#8C6B2A' }
          ];
        }
      });
      state.scenes = Array.isArray(state.scenes) ? state.scenes : [];
      state.scenes.forEach(function (s) { s.look = Object.assign({ fit: 'contain', backdrop: 'blur', color: '#0B0F18', dim: 0, safe: 0.04 }, s.look || {}); });
      var st = state.settings = Object.assign({}, d.settings, state.settings || {});
      st.celebration = Object.assign({}, d.settings.celebration, st.celebration || {});
      st.output = Object.assign({}, d.settings.output, st.output || {});
      st.output.w = U.clamp(Math.round(+st.output.w || 1920), SS.OUTPUT_LIMITS.min, SS.OUTPUT_LIMITS.max);
      st.output.h = U.clamp(Math.round(+st.output.h || 1080), SS.OUTPUT_LIMITS.min, SS.OUTPUT_LIMITS.max);
      if (st.page && !M.page(state, st.page)) st.page = null;
      if (!st.page && state.content.pages.length) st.page = state.content.pages[0].id;
      if (st.scene && !M.scene(state, st.scene)) st.scene = null;
      state.signers = state.signers || {};
      state.order = Array.isArray(state.order) ? state.order.filter(function (id) { return state.signers[id]; }) : Object.keys(state.signers);
      state.order.forEach(function (id, i) {
        var s = state.signers[id];
        s.id = id;
        if (!s.marker) s.marker = { page: st.page, cx: 0.5, cy: 0.8, h: 0.1, aspect: 3 };
        if (s.signature === undefined) s.signature = null;
        if (s.name == null) s.name = 'Signatory ' + (i + 1);
      });
      return state;
    },
    list: function (state) { return (state && state.order || []).map(function (id) { return state.signers[id]; }).filter(Boolean); },
    onPage: function (state, pageId) { return M.list(state).filter(function (s) { return s.marker && s.marker.page === pageId; }); },
    number: function (state, id) { return state.order.indexOf(id) + 1; },
    signedCount: function (state) { return M.list(state).filter(function (s) { return !!s.signature; }).length; },
    allSigned: function (state, pageId) {
      var l = pageId ? M.onPage(state, pageId) : M.list(state);
      return l.length > 0 && l.every(function (s) { return !!s.signature; });
    },
    nextUnsigned: function (state, afterId) {
      var l = M.list(state), start = afterId ? state.order.indexOf(afterId) + 1 : 0;
      // The people who sign the Signing page on air come first (sign-template-people-2026-11-23: a page from a template
      // has its own signatories), then anyone left, in the same order as before.
      var P = M.livePage ? M.livePage(state) : null, other = null;
      for (var i = 0; i < l.length; i++) {
        var s = l[(start + i) % l.length];
        if (s.signature) continue;
        if (!P || M.signsOn(state, s, P)) return s;
        if (!other) other = s;
      }
      return other;
    },
    displayName: function (state, s) { return (s && s.name && s.name.trim()) || ('Signatory ' + M.number(state, s.id)); },
    // Captions only carry details the operator actually entered: never a placeholder.
    caption: function (s) {
      if (!s || s.placeholder || !s.name || !s.name.trim()) return null;
      return { name: s.name.trim(), title: [s.title, s.org].filter(function (x) { return x && x.trim(); }).map(function (x) { return x.trim(); }).join(', ') };
    },
    status: function (state, s) {
      if (s.signature) return 'signed';
      if (state.session && state.session.signerId === s.id) return 'signing';
      return 'waiting';
    },
    page: function (state, id) {
      var pages = state && state.content && state.content.pages || [];
      for (var i = 0; i < pages.length; i++) if (pages[i].id === id) return pages[i];
      return null;
    },
    pageIndex: function (state, id) {
      var pages = state.content.pages;
      for (var i = 0; i < pages.length; i++) if (pages[i].id === id) return i;
      return -1;
    },
    media: function (state, id) {
      var list = state && state.content && state.content.media || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    scene: function (state, id) {
      var list = state && state.scenes || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    liveScene: function (state) { return M.scene(state, state.settings.scene); },
    // With a page (a record or its id), that page's own shape (sign-page-sizes-2026-11-22); without, the document's.
    docAspect: function (state, page) { var d = page == null ? state.doc : M.pageDoc(state, page); return d.w / d.h; },
    // Print pixels of the document at its dpi (or an override dpi); with a page, that page's (sign-page-sizes).
    docPixels: function (state, dpi, page) {
      var d = page == null ? state.doc : M.pageDoc(state, page), k = (dpi || d.dpi) / 25.4;
      return { w: Math.max(1, Math.round(d.w * k)), h: Math.max(1, Math.round(d.h * k)) };
    },
    pagesWithAutographs: function (state) {
      var seen = {}, out = [];
      M.list(state).forEach(function (s) { if (s.signature && s.marker && !seen[s.marker.page]) { seen[s.marker.page] = true; out.push(s.marker.page); } });
      return out.sort(function (a, b) { return M.pageIndex(state, a) - M.pageIndex(state, b); });
    },
    // Signatories placed on pages that were later removed still keep their handwriting.
    orphaned: function (state) { return M.list(state).filter(function (s) { return s.marker && !M.page(state, s.marker.page); }); },
    tokens: function (state, s) {
      var e = state.event || {};
      return String(s || '').replace(/\{(title|subtitle|org|venue|date|signed|total|signer|signer_title|next|next_title|last|last_title|signers|signers_inline|all)\}/g, function (_, k) {
        if (k === 'signed') return String(M.signedCount(state));
        if (k === 'total') return String(M.list(state).length);
        // Live captions for scene sources: the signatory signing now, the next one, the last one who signed.
        if (k === 'signer' || k === 'signer_title') return M.liveLabel(state, state.session ? state.signers[state.session.signerId] : null, k !== 'signer');
        if (k === 'next' || k === 'next_title') return M.liveLabel(state, M.nextUnsigned(state, state.session ? state.session.signerId : null), k !== 'next');
        if (k === 'last' || k === 'last_title') return M.liveLabel(state, M.lastSigned(state), k !== 'last');
        if (k === 'signers') return M.list(state).filter(function (x) { return !!x.signature; }).map(function (x) { return M.displayName(state, x); }).join('\n');
        if (k === 'all') return M.list(state).map(function (x) { return M.displayName(state, x); }).join('\n');
        if (k === 'signers_inline') return M.list(state).filter(function (x) { return !!x.signature; }).map(function (x) { return M.displayName(state, x); }).join('  \u00B7  ');
        return e[k] || '';
      });
    },
    lastSigned: function (state) {
      var best = null;
      M.list(state).forEach(function (x) { if (x.signature && (!best || (x.signature.signedAt || 0) >= (best.signature.signedAt || 0))) best = x; });
      return best;
    },
    // A signatory's name (or, with titleLine, "title, organisation") for a live caption; '' when there is none.
    liveLabel: function (state, sg, titleLine) {
      if (!sg) return '';
      if (!titleLine) return M.displayName(state, sg);
      return [sg.title, sg.org].filter(function (x) { return x && String(x).trim(); }).map(function (x) { return String(x).trim(); }).join(', ');
    }
  };

  /* Each page its own size (sign-page-sizes-2026-11-22; the user: "Each page its own size", then "we might consider all
     portraits and landscape so the output in our showave mapper might apply"). A page may carry its own size,
     page.size = {w, h, preset} in millimetres (its orientation follows w and h), so a landscape certificate and a portrait
     letter are pages of one project. A page without one has the document's size (state.doc), as every page made before
     has, so existing projects keep their look and their signatures stay on their lines. Whatever shows, prints or
     measures a page asks for that page's size:
       M.pageSize(page)          its own size {w, h, preset}, or null (none, or out of range: then the document's)
       M.pageDoc(state, page)    the page's size as a document {preset, w, h, orientation, dpi, margin, ...}: its own size
                                 over the document's dpi and guides, or the document itself
       M.pageState(state, page)  the record seen through that page (doc = M.pageDoc), for code that reads state.doc; it
                                 is only read (changes go to the real record by path). It keeps the document's own size
                                 in doc.base, so asked about another page it answers for that page.
       M.docAspect(state, page), M.docPixels(state, dpi, page)   with a page, that page's
       M.ownSizeOps(state, pageId)   a template page fitted inside the document's page takes its design's own size
     page: a page record or its id. */
  M.baseDoc = function (state) {
    var d = state && state.doc;
    if (!d || !d.base) return d || null;
    var o = Object.assign({}, d, d.base);
    delete o.base; delete o.of;
    return o;
  };
  M.pageSize = function (page) {
    var z = page && page.size, L = SS.DOC_LIMITS;
    if (!z || typeof z !== 'object') return null;
    var w = +z.w, h = +z.h;
    if (!(w >= L.min && w <= L.max && h >= L.min && h <= L.max)) return null;
    return { w: w, h: h, preset: typeof z.preset === 'string' && z.preset ? z.preset : 'custom' };
  };
  M.pageDoc = function (state, page) {
    var D = M.baseDoc(state);
    if (typeof page === 'string') page = M.page(state, page);
    var z = M.pageSize(page);
    if (!D || !z) return D;
    return Object.assign({}, D, { preset: z.preset, w: z.w, h: z.h, orientation: z.w >= z.h ? 'landscape' : 'portrait' });
  };
  M.pageState = function (state, page) {
    if (!state || !state.doc) return state;
    if (typeof page === 'string') page = M.page(state, page);
    var B = M.baseDoc(state);
    if (!page) return state.doc.base ? Object.assign({}, state, { doc: B }) : state;
    var P = Object.assign({}, M.pageDoc(state, page), { of: page.id, base: { preset: B.preset, w: B.w, h: B.h, orientation: B.orientation } });
    return Object.assign({}, state, { doc: P });
  };
  /* A template page fitted inside the document's page before pages had sizes of their own (template.placement 'fit': the
     design contained in the page, white bands around it) takes the design's own size: the page gets the design's size and
     everything on it is drawn back out of the fitted area (layers, type sizes, the template's slots, the signing region,
     every field, signed or not, its kept places and its home), so the design fills the page as it was made and every
     signature stays on its line. Nothing changes unless asked (Design > Page or Document).
       M.ownSizeOps(state, pageId) -> {label, ops, require, size} | null (not such a page, or someone signs on it now) */
  M.ownSizeOps = function (state, pageId) {
    var pi = M.pageIndex(state, pageId), page = pi >= 0 ? state.content.pages[pi] : null, t = page && page.template;
    if (!t || t.placement !== 'fit' || !t.doc || !(+t.doc.w > 0 && +t.doc.h > 0) || M.pageSize(page)) return null;
    var D = M.pageDoc(state, page), A = tplArtRect(D, t.doc), k = A.k;
    if (Math.abs(A.w - 1) < 0.002 && Math.abs(A.h - 1) < 0.002) return null;
    var busy = state.session && state.session.signerId && state.signers && state.signers[state.session.signerId];
    if (busy && busy.marker && busy.marker.page === pageId) return null;
    var r5 = function (v) { return Math.round(v * 1e5) / 1e5; };
    var X = function (v) { return r5((v - A.x) / A.w); }, Y = function (v) { return r5((v - A.y) / A.h); };
    var size = tplMatchDoc(state, t.doc), pa = size.w / size.h, next = U.clone(page);
    next.size = { w: size.w, h: size.h, preset: size.preset };
    next.layers = (page.layers || []).map(function (l) {
      var o = U.clone(l);
      if (typeof l.x === 'number') o.x = X(l.x);
      if (typeof l.y === 'number') o.y = Y(l.y);
      if (typeof l.w === 'number') o.w = r5(l.w / A.w);
      if (typeof l.h === 'number') o.h = r5(l.h / A.h);
      // sizes in parts of the page's short side keep what they measure on the design
      ['size', 'fitMin', 'strokeWidth', 'radius'].forEach(function (key) { if (typeof l[key] === 'number') o[key] = r5(l[key] / k); });
      if (typeof l.fitW === 'number') o.fitW = r5(l.fitW / A.w);
      return o;
    });
    var slots = t.slots || {}, so = {};
    Object.keys(slots).forEach(function (key) { var s = slots[key]; so[key] = Array.isArray(s) && s.length === 4 ? [X(s[0]), Y(s[1]), r5(s[2] / A.w), r5(s[3] / A.h)] : s; });
    next.template = Object.assign({}, t, { placement: 'own', slots: so, fittedBefore: { w: D.w, h: D.h } });
    // its signature lines (template.fields: where people are placed when the page is on air) move with the design
    if (Array.isArray(t.fields)) next.template.fields = t.fields.map(function (f) { return f && typeof f.cx === 'number' && typeof f.cy === 'number' && f.h > 0 ? Object.assign({}, f, { cx: X(f.cx), cy: Y(f.cy), h: r5(f.h / A.h) }) : f; });
    var g = page.signRegion;
    if (g && g.w > 0 && g.h > 0) {
      var gx = U.clamp(X(g.x), 0, 1), gy = U.clamp(Y(g.y), 0, 1);
      next.signRegion = { x: gx, y: gy, w: r5(Math.min(1 - gx, g.w / A.w)), h: r5(Math.min(1 - gy, g.h / A.h)) };
    }
    var ops = [SS.ops.set(['content', 'pages', pi], next)], require = [{ path: ['content', 'pages', pi, 'id'], eq: page.id }];
    // A field keeps its place on the design; one that lay in a white band is brought onto the page.
    var move = function (m) {
      var o = Object.assign({}, m, { cx: X(m.cx), cy: Y(m.cy), h: r5(m.h / A.h) }), bw = o.h * (+o.aspect || 3) / pa;
      if (o.cx - bw / 2 < 0 || o.cx + bw / 2 > 1 || o.cy - o.h / 2 < 0 || o.cy + o.h / 2 > 1) C.clampMarker(o, pa);
      return o;
    };
    M.list(state).forEach(function (s) {
      if (s.marker && s.marker.page === pageId) ops.push(SS.ops.set(['signers', s.id, 'marker'], move(s.marker)));
      if (s.homeMarker && s.homeMarker.page === pageId) ops.push(SS.ops.set(['signers', s.id, 'homeMarker'], move(s.homeMarker)));
      var q = s.places && s.places[pageId];
      if (q && typeof q.cx === 'number' && typeof q.cy === 'number' && q.h > 0) ops.push(SS.ops.set(['signers', s.id, 'places', pageId], move(q)));
    });
    return { label: 'Page ' + (pi + 1) + ': the design’s own size', ops: ops, require: require, size: next.size };
  };

  /* Signatory ink and signing anywhere (signatory-ink-2026-11-14). Project settings, all optional:
       signerInk    the signatory may choose the ink on the pad (default on)
       ownInk       each signature keeps the ink it was signed in, signature.ink (default on); off: every signature is
                    drawn in its field's own ink
       signingArea  'field' (the signatory's own field), 'anywhere' (a spot they tap on the page) or 'choose' (the
                    signatory decides on the pad; the default)
     Absent settings take the defaults and a signature without ink is drawn in its field's own ink (M.defaultInk),
     light or dark for the page under it. The ink chosen on the pad is session.ink while the signatory signs; live strokes carry it too. */
  var INK_TEXT = /^[#a-z0-9(),.%\s-]{1,48}$/i;
  M.validInk = function (c) { return typeof c === 'string' && INK_TEXT.test(c) ? c : ''; };
  M.inkOptions = function (state) {
    var st = state && state.settings || {}, own = st.ownInk !== false;
    return { signerInk: own && st.signerInk !== false, ownInk: own, area: st.signingArea === 'field' || st.signingArea === 'anywhere' ? st.signingArea : 'choose' };
  };
  M.projectInk = function (state) { return state && state.settings && state.settings.ink || '#14264A'; };
  /* The ink nobody chose is the field's own (sign fields with automatic ink, C.fieldInk): light on a dark part of the
     page and dark on a light part, or the operator's Light / Dark for that field; the project ink where there is no
     field to measure. s: the signatory, with the place they sign in (a pad passes the spot chosen on it). */
  M.defaultInk = function (state, s) {
    var C2 = SS.compose;
    if (s && s.marker && C2 && C2.fieldInk) { try { return C2.fieldInk(state, s).color; } catch (e) { /* the project ink */ } }
    return M.projectInk(state);
  };
  M.sessionSigner = function (state) { var x = state && state.session; return x && x.signerId && state.signers ? state.signers[x.signerId] || null : null; };
  M.signatureInk = function (state, sig, s) { return (M.inkOptions(state).ownInk && sig && M.validInk(sig.ink)) || M.defaultInk(state, s); };
  M.sessionInk = function (state, s) { var x = state && state.session; return (M.inkOptions(state).signerInk && x && M.validInk(x.ink)) || M.defaultInk(state, s || M.sessionSigner(state)); };
  M.liveInk = function (state, live) { return (M.inkOptions(state).signerInk && live && M.validInk(live.ink)) || M.sessionInk(state, live && live.signerId && state.signers ? state.signers[live.signerId] : null); };
  /* Signing anywhere moves the signatory's field (marker) to the spot they chose and keeps the field the operator
     placed (homeMarker). Store.commit adds these ops to every change: the field goes home when a signing ends without
     a signature (Cancel, Stop, Go back, a cleared signature) or a new one starts for that unsigned signatory (a
     design copy keeps the spot), and a field moved on purpose keeps its new place (homeMarker is dropped). While the
     signatory signs, only their pad moves it. */
  M.homeOps = function (state, ops) {
    var out = [], signers = state && state.signers;
    if (!signers || !ops || !ops.length) return out;
    var ids = Object.keys(signers).filter(function (id) { return signers[id] && signers[id].homeMarker && signers[id].marker; });
    if (!ids.length) return out;
    if (ops.some(function (op) { var p = op && op.path || []; return !p.length || (p[0] === 'signers' && p.length < 3); })) return out;
    var sess = state.session, after = sess;
    ops.forEach(function (op) { if (op.path[0] === 'session' && op.path.length === 1) after = op.op === 'set' ? op.value : null; });
    ids.forEach(function (id) {
      var s = signers[id], mine = function (x) { return !!(x && x.signerId === id); };
      var touches = function (field) { return ops.some(function (op) { return op.path[0] === 'signers' && op.path[1] === id && op.path[2] === field; }); };
      if (touches('homeMarker') || (mine(sess) && mine(after))) return;
      if (touches('marker')) { out.push(SS.ops.del(['signers', id, 'homeMarker'])); return; }
      var signed = s.signature;
      ops.forEach(function (op) { var p = op.path; if (p[0] === 'signers' && p[1] === id && p[2] === 'signature' && p.length === 3) signed = op.op === 'set' ? op.value : null; });
      if (!signed) out.push(SS.ops.set(['signers', id, 'marker'], U.clone(s.homeMarker)), SS.ops.del(['signers', id, 'homeMarker']));
    });
    return out;
  };
  /* Signing follows the page on air (sign-guest-onair-2026-11-22). The guest screen shows each signatory the page their
     field is on, and a Signing scene shows one page: so a change that puts a Signing scene of page P on air gives a field
     on P to every signatory who has not signed, is not signing now and has their field on another page, and a signatory
     added while P is on air gets one there too. Where on P: the place they had there before (places), else the template
     line given to them (template.fields), else a template line nobody here owns (it then prints their name and title),
     else a free place (M.placeFields); never on top of another field. The place a field leaves is kept (places), so
     taking that page back returns it there. Signed fields, the one being signed and a field moved on purpose in the
     same change stay where they are. Store.commit adds these ops to every change.
       M.placeOnPage(state, pageId, ids) -> ops        M.airPlaceOps(state, ops) -> ops */
  M.placeOnPage = function (state, pageId, ids) {
    var page = M.page(state, pageId), pi = M.pageIndex(state, pageId), out = [];
    if (!page || pi < 0 || !ids || !ids.length || !state.doc) return out;
    var D = M.pageDoc(state, page), pa = D.w / D.h, rect = { x: 0, y: 0, w: D.w, h: D.h };   // the page's own size (sign-page-sizes)
    var lines = page.template && Array.isArray(page.template.fields) ? page.template.fields : [];
    ids = ids.filter(function (id) { var s = state.signers && state.signers[id]; return !!(s && s.marker); });
    // The fields that stay where they are, and every field placed so far (those plus the ones placed here).
    var fixed = M.onPage(state, pageId).filter(function (s) { return ids.indexOf(s.id) < 0; })
      .map(function (s) { return C.boxRect(s.marker, rect, s.signature && s.signature.aspect); });
    var boxes = fixed.slice();
    var hitIn = function (list, b) { return list.some(function (x) { return b.x < x.x + x.w - 1 && x.x < b.x + b.w - 1 && b.y < x.y + x.h - 1 && x.y < b.y + b.h - 1; }); };
    var given = {}, line = {}, usedLine = {};
    // back: a place they had on this page comes back exactly as it was, beside the others coming back with it; it only
    // gives way to a field that stayed on the page meanwhile.
    function put(id, t, k, back) {
      if (given[id] || !t || !(+t.h > 0) || typeof t.cx !== 'number' || typeof t.cy !== 'number') return false;
      if (k >= 0 && usedLine[k]) return false;
      var s = state.signers[id], m = C.clampMarker({ page: pageId, cx: +t.cx, cy: +t.cy, h: +t.h, aspect: +t.aspect || s.marker.aspect || 3 }, pa);
      var b = C.boxRect(m, rect);
      if (hitIn(back ? fixed : boxes, b)) return false;
      given[id] = m; boxes.push(b);
      if (k >= 0) { line[id] = k; usedLine[k] = true; }
      return true;
    }
    // 1. their own place on this page: where they were before, else the line given to them
    ids.forEach(function (id) {
      var s = state.signers[id], prev = s.places && s.places[pageId];
      if (prev && put(id, prev, -1, true)) return;
    });
    ids.forEach(function (id) {
      lines.some(function (f, k) { return f && f.signer === id && put(id, f, k); });
    });
    // 2. a line nobody being placed here still needs
    ids.forEach(function (id) {
      lines.some(function (f, k) {
        if (!f || (f.signer && f.signer !== id && ids.indexOf(f.signer) >= 0 && !given[f.signer])) return false;
        return put(id, f, k);
      });
    });
    // 3. a free place, never on top of another field
    var rest = ids.filter(function (id) { return !given[id]; });
    if (rest.length) {
      var temp = U.clone(state);
      Object.keys(given).forEach(function (id) { temp.signers[id].marker = given[id]; });
      var r = M.placeFields(temp, pageId, rest.length);
      rest.forEach(function (id, k) { if (r && r.markers && r.markers[k]) given[id] = r.markers[k]; });
    }
    Object.keys(given).forEach(function (id) {
      var s = state.signers[id], from = s.marker.page;
      if (from && from !== pageId && M.page(state, from)) out.push(SS.ops.set(['signers', id, 'places', from], U.clone(s.marker)));
      out.push(SS.ops.set(['signers', id, 'marker'], given[id]));
      var k = line[id];
      if (k == null || lines[k].signer === id) return;
      // a template line that printed someone else (or nobody) now prints this signatory
      out.push(SS.ops.set(['content', 'pages', pi, 'template', 'fields', k, 'signer'], id));
      ['name', 'title'].forEach(function (key) {
        var lid = lines[k][key];
        for (var li = 0; lid && li < (page.layers || []).length; li++) {
          if (!page.layers[li] || page.layers[li].id !== lid) continue;
          out.push(SS.ops.set(['content', 'pages', pi, 'layers', li, 'text'], '{signer.' + id + '.' + key + '}'),
            SS.ops.set(['content', 'pages', pi, 'layers', li, 'bind'], 'signer.' + id + '.' + key),
            SS.ops.set(['content', 'pages', pi, 'layers', li, 'hidden'], false));
          break;
        }
      });
    });
    return out;
  };
  /* A Signing scene that follows whoever is signing (scene.follow 'signer', sign-scenes-pages-2026-11-23). A change that
     starts a signing session turns every such scene to the page of the person who starts (their field's page after the
     change). Nobody's field moves for it (M.airPlaceOps leaves a following scene alone), so each person signs on their
     own page and the audience sees that page; between two people the scene stays on the page just signed. Store.commit
     adds these ops to every change, so the guest screen, a tablet and Sign here are followed alike.
       M.followOps(state, ops) -> ops */
  M.followOps = function (state, ops) {
    if (!state || !Array.isArray(state.scenes) || !state.signers || !ops || !ops.length) return [];
    if (!state.scenes.some(function (sc) { return sc && sc.type === 'signing' && sc.follow === 'signer'; })) return [];
    var sid = null;
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i], p = op && op.path;
      if (!p || !p.length) return [];                 // a whole record replaced: nothing to follow
      if (p[0] === 'session' && p.length === 1 && op.op === 'set' && op.value && typeof op.value.signerId === 'string') sid = op.value.signerId;
    }
    if (!sid) return [];
    var after = U.clone(state);
    try { ops.forEach(function (o) { SS.ops.apply(after, o); }); } catch (e) { return []; }
    var s = after.signers && after.signers[sid], P = s && s.marker && s.marker.page;
    if (!P || !M.page(after, P)) return [];
    var out = [];
    (after.scenes || []).forEach(function (sc, j) { if (sc && sc.type === 'signing' && sc.follow === 'signer' && sc.page !== P) out.push(SS.ops.set(['scenes', j, 'page'], P)); });
    return out;
  };
  M.airPlaceOps = function (state, ops) {
    if (!state || !state.signers || !state.settings || !ops || !ops.length) return [];
    var scene = false, added = [];
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i], p = op && op.path;
      if (!p || !p.length) return [];                 // a whole record replaced: nothing to follow
      if (p[0] === 'settings' && (p.length === 1 || (p.length === 2 && p[1] === 'scene'))) scene = true;
      if (p[0] === 'signers' && p.length === 2 && op.op === 'set' && op.value && typeof op.value === 'object' && !state.signers[p[1]]) added.push(p[1]);
    }
    if (!scene && !added.length) return [];
    var after = U.clone(state);
    try { ops.forEach(function (o) { SS.ops.apply(after, o); }); } catch (e) { return []; }
    if (scene && after.settings && after.settings.scene === state.settings.scene) scene = false;
    if (!scene && !added.length) return [];
    var live = M.liveScene(after);
    if (!live || live.type !== 'signing' || !live.page || !M.page(after, live.page)) return [];
    if (live.follow === 'signer') return [];         // it follows the signer instead (sign-scenes-pages-2026-11-23)
    var P = live.page, busy = after.session && after.session.signerId;
    var moved = function (id) { return ops.some(function (o) { var q = o.path; return q[0] === 'signers' && q[1] === id && q[2] === 'marker'; }); };
    var ids = (scene ? after.order || [] : added).filter(function (id) {
      var s = after.signers[id];
      if (!s || !s.marker || s.signature || id === busy || s.homeMarker || s.marker.page === P) return false;
      if (!M.signsOn(after, s, P)) return false;      // a page from a template is signed by its own people only (sign-template-people)
      return added.indexOf(id) >= 0 || !moved(id);
    });
    return ids.length ? M.placeOnPage(after, P, ids) : [];
  };
  /* The signing is applied to every page (sign-guest-onair-2026-11-22, the user: "the signing should be applied to all
     scenes, their positioning might differ"): a page shows every signatory who has a field there, the ones signing on
     it (marker) and, for any other page, the place each signatory keeps on it (places), with their signature or their
     ink as it is written. A kept place comes as a copy of the signatory carrying that place as its marker (away: true),
     so whatever draws a field draws it there. Editing still moves the field they sign on (marker). */
  M.fieldsOn = function (state, pageId) {
    var out = [], ownHere = M.ownPage(state, pageId);
    M.list(state).forEach(function (s) {
      if (!s.marker) return;
      if (s.marker.page === pageId) { out.push(s); return; }
      if (ownHere || M.ownPerson(state, s)) return;   // a page of its own people, and its people, keep no places elsewhere (sign-template-people)
      var p = s.places && s.places[pageId];
      if (p && typeof p.cx === 'number' && typeof p.cy === 'number' && p.h > 0) out.push(Object.assign({}, s, { marker: Object.assign({}, p, { page: pageId }), away: true }));
    });
    return out;
  };
  /* Templates have their own signatories (sign-template-people-2026-11-23; the user: "remember templates usually have
     their own signatories" -> "Its own signatories"). A page added from a template as a page or a scene carries
     people: 'own'. Only the people whose field is on that page (their marker) sign it, and they sign no other page:
     a Take never moves anyone onto it or off it (M.airPlaceOps), the guest screen moves nobody across (its begin), and
     nobody keeps a place there (M.fieldsOn). The guest screen, Library's Up next and the console's Next take the people
     of the Signing page on air first (M.nextUnsigned). Every other page is signed as before (sign-guest-onair): by the
     project's people, everyone who is not on such a page. No page of an older project carries it, so those projects
     sign exactly as before.
       M.ownPage(state, pageId) -> bool           M.ownPerson(state, s) -> the page of its own people they sign | null
       M.signsOn(state, s, pageId) -> bool        M.signersFor(state, pageId) -> the signatories of that page, in order
       M.livePage(state) -> the page of the Signing scene on air | null
       M.signingList(state) -> the signatories of the Signing page on air, else everyone */
  M.ownPage = function (state, pageId) { var p = pageId && state && state.content ? M.page(state, pageId) : null; return !!(p && p.people === 'own'); };
  // A template's own signatory on a page it shares with the project's people (a line that had nobody, or a line left
  // over when a template takes the place of a page of the project's people) carries own: true and signs only the page
  // their field is on, like the people of a page of its own (sign-template-lines-2026-11-23).
  M.ownPerson = function (state, s) {
    if (!s || !s.marker || !s.marker.page) return null;
    return M.ownPage(state, s.marker.page) || (s.own === true && state && state.content && M.page(state, s.marker.page)) ? s.marker.page : null;
  };
  M.signsOn = function (state, s, pageId) {
    if (!s || !pageId) return false;
    if (M.ownPage(state, pageId)) return !!(s.marker && s.marker.page === pageId);
    var own = M.ownPerson(state, s);
    return own ? own === pageId : true;
  };
  M.signersFor = function (state, pageId) { return M.list(state).filter(function (s) { return M.signsOn(state, s, pageId); }); };
  M.livePage = function (state) {
    if (!state || !state.settings || !state.content) return null;
    var live = M.liveScene(state);
    return live && live.type === 'signing' && live.page && M.page(state, live.page) ? live.page : null;
  };
  M.signingList = function (state) { var P = M.livePage(state); return P ? M.signersFor(state, P) : M.list(state); };
  /* The signature lines of template pages that have nobody (sign-template-lines-2026-11-23): sign-guest-onair gave a
     template's lines to the project's people and left a line nobody had printing nothing (signer null). A line whose
     signatory was deleted keeps that id and is not listed: deleting stays the operator's choice.
       M.emptyLines(state) -> [{page: id, index: page index, line: line index, field}] */
  M.emptyLines = function (state) {
    var out = [];
    ((state && state.content && state.content.pages) || []).forEach(function (p, i) {
      var lines = p && p.template && Array.isArray(p.template.fields) ? p.template.fields : [];
      lines.forEach(function (f, k) { if (f && f.signer == null && typeof f.cx === 'number' && typeof f.cy === 'number' && f.h > 0) out.push({ page: p.id, index: i, line: k, field: f }); });
    });
    return out;
  };
  /* Free places for n new signature fields on a page (sign-positioning-2026-11-14), so added people never land on top
     of others: each takes the first slot of the region's tidy rows (arrange) that touches no field there (nor the
     ones placed before it), sized like the fields already on the page; then the free place on the whole page nearest
     to the region. A page with no room left re-flows its unsigned fields with the new ones in the region (signed
     fields and the one being signed never move): reflow lists those moves.
       M.placeFields(state, pageId, n, {arrange(state, signers, pageId, region), region}) -> {markers: [], reflow} */
  M.FULL_REGION = { x: 0.06, y: 0.08, w: 0.88, h: 0.84 };
  M.placeFields = function (state, pageId, n, o) {
    o = o || {};
    var page = M.page(state, pageId), D = M.pageDoc(state, page), pa = D.w / D.h;   // the page's own size (sign-page-sizes)
    var arrange = o.arrange || M.arrange;
    var r0 = page && page.signRegion, region = o.region || (r0 && r0.w > 0 && r0.h > 0 ? r0 : { x: 0.08, y: 0.62, w: 0.84, h: 0.3 });
    var existing = M.onPage(state, pageId), out = [];
    var mm = function (m, a) { return C.boxRect(m, { x: 0, y: 0, w: D.w, h: D.h }, a); };
    var hit = function (a, b) { return a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2; };
    var boxes = existing.map(function (x) { return mm(x.marker, x.signature && x.signature.aspect); });
    var hs = existing.map(function (x) { return x.marker.h; }).sort(function (a, b) { return a - b; });
    var h = hs.length ? hs[hs.length >> 1] : 0, aspect = existing.length ? existing[existing.length - 1].marker.aspect || 3 : 3;
    var centre = { x: region.x + region.w / 2, y: region.y + region.h / 2 };
    function search(r, nearest) {
      var best = null, bestD = Infinity, base = existing.length + out.length;
      for (var k = base + 1; k <= base + 24; k++) {
        var fake = [];
        for (var i = 0; i < k; i++) fake.push({ id: 'k' + i });
        var slots = arrange(state, fake, pageId, r);
        for (var j = 0; j < k; j++) {
          var s = slots['k' + j];
          if (!s) continue;
          var m = C.clampMarker({ page: pageId, cx: s.cx, cy: s.cy, h: h || s.h, aspect: h ? aspect : s.aspect }, pa);
          var b = mm(m);
          if (boxes.some(function (x) { return hit(b, x); })) continue;
          if (!nearest) return m;
          var d = Math.hypot((m.cx - centre.x) * pa, m.cy - centre.y);
          if (d < bestD) { bestD = d; best = m; }
        }
      }
      return best;
    }
    for (var i = 0; i < n; i++) {
      var m = search(region, false) || search(M.FULL_REGION, true);
      if (!m) break;
      out.push(m);
      boxes.push(mm(m));
    }
    if (out.length === n) return { markers: out, reflow: null };
    var fixed = function (x) { return !!x.signature || !!(state.session && state.session.signerId === x.id); };
    var list = existing.filter(function (x) { return !fixed(x); }).map(function (x) { return { id: x.id }; });
    for (var q = 0; q < n; q++) list.push({ id: '+' + q });
    var slots2 = arrange(state, list, pageId, region), reflow = {}, markers = [];
    list.forEach(function (x) { if (x.id.charAt(0) === '+') markers.push(slots2[x.id]); else reflow[x.id] = slots2[x.id]; });
    return { markers: markers, reflow: reflow };
  };

  /* Signature fields arranged in tidy rows inside a region of the page (normalized), any number of them.
     Returns {signerId: marker} for the given signers. */
  M.arrange = function (state, signers, pageId, region) {
    region = region || { x: 0.08, y: 0.62, w: 0.84, h: 0.3 };
    var n = signers.length, out = {};
    if (!n) return out;
    var pageAspect = M.docAspect(state, pageId || null), aspect = 3;   // the page's own shape (sign-page-sizes)
    // Choose the column count that gives the largest field that still fits.
    var best = null;
    for (var cols = 1; cols <= n; cols++) {
      var rows = Math.ceil(n / cols);
      var cellW = region.w / cols, cellH = region.h / rows;
      var fh = Math.min(cellH * 0.62, cellW * pageAspect / aspect * 0.86);
      if (!best || fh > best.fh) best = { cols: cols, rows: rows, fh: fh, cellW: cellW, cellH: cellH };
    }
    signers.forEach(function (s, i) {
      var r = Math.floor(i / best.cols), c = i % best.cols;
      var inRow = r === best.rows - 1 ? n - r * best.cols : best.cols;
      var offset = (best.cols - inRow) * best.cellW / 2;
      out[s.id] = C.clampMarker({ page: pageId, cx: region.x + offset + best.cellW * (c + 0.5), cy: region.y + best.cellH * (r + 0.42), h: Math.max(0.03, best.fh), aspect: aspect }, pageAspect);
    });
    return out;
  };

  /* How a page shows its signature fields: a page may override the project's captions and field style (a template
     page prints its signatories' names as text, so it needs captions 'none' and floating fields while the project's
     other pages keep theirs). Invalid or absent page values fall back to the project settings. */
  M.pageLook = function (state, pageId) {
    var st = state.settings || {}, p = M.page(state, pageId);
    return {
      captions: p && ['none', 'names', 'titles'].indexOf(p.captions) >= 0 ? p.captions : st.captions,
      fieldStyle: p && ['line', 'floating'].indexOf(p.fieldStyle) >= 0 ? p.fieldStyle : st.fieldStyle
    };
  };

  /* ---------------------------------------------------------------- ops */
  SS.ops = {
    // Same semantics as apply_op in openlive-signing.py.
    apply: function (state, op) {
      var path = op.path || [];
      var value = U.clone(op.value);
      if (!path.length) {
        if (op.op === 'set' && value && typeof value === 'object') {
          Object.keys(state).forEach(function (k) { delete state[k]; });
          Object.assign(state, value);
        }
        return;
      }
      var parent = state;
      for (var i = 0; i < path.length - 1; i++) {
        var key = path[i];
        if (Array.isArray(parent)) parent = parent[+key];
        else {
          if (!parent[key] || typeof parent[key] !== 'object') parent[key] = {};
          parent = parent[key];
        }
      }
      var last = Array.isArray(parent) ? +path[path.length - 1] : path[path.length - 1];
      if (op.op === 'set') parent[last] = value;
      else if (op.op === 'del') { if (Array.isArray(parent)) parent.splice(last, 1); else delete parent[last]; }
      else if (op.op === 'push') { if (!Array.isArray(parent[last])) parent[last] = []; parent[last].push(value); }
      else if (op.op === 'merge') { if (!parent[last] || typeof parent[last] !== 'object') parent[last] = {}; Object.assign(parent[last], value || {}); }
      else throw new Error('unknown op ' + op.op);
    },
    set: function (path, value) { return { op: 'set', path: path, value: value }; },
    del: function (path) { return { op: 'del', path: path }; },
    push: function (path, value) { return { op: 'push', path: path, value: value }; },
    merge: function (path, value) { return { op: 'merge', path: path, value: value }; }
  };

  /* ---------------------------------------------------------------- media */
  var imageCache = {};
  SS.mediaUrl = function (project, file) {
    return SS.apiUrl('media/' + encodeURIComponent(project) + '/' + encodeURIComponent(file));
  };
  SS.mediaSrc = function (store, mediaId, thumb) {
    var m = M.media(store.state, mediaId);
    if (!m) return null;
    return SS.mediaUrl(store.project, thumb && m.thumb ? m.thumb : m.file);
  };
  SS.image = function (src) {
    if (!src) return Promise.reject(new Error('No image'));
    if (!imageCache[src]) imageCache[src] = U.loadImage(src).catch(function (e) { delete imageCache[src]; throw e; });
    return imageCache[src];
  };
  SS.mediaImage = function (store, mediaId, thumb) {
    var m = M.media(store.state, mediaId);
    if (!m || m.kind !== 'image') return Promise.resolve(null);
    return SS.image(SS.mediaSrc(store, mediaId, thumb)).then(function (img) {
      // The field ink can measure the page as soon as its pictures are here (a thumbnail only until the full one is).
      if (readyPic(img) && (!thumb || !seenMedia[mediaId])) seenMedia[mediaId] = img;
      return img;
    }).catch(function () { return null; });
  };
  // Every image a page needs, keyed by media id: {mediaId: HTMLImageElement}. A page that uses project fonts also
  // waits (at most 3 s) for their faces, so every renderer that waits for its assets draws its first frame in them.
  SS.pageAssets = function (store, pageId, thumb) {
    var page = M.page(store.state, pageId), out = {};
    if (!page) return Promise.resolve(out);
    var ids = page.layers.filter(function (l) { return l.type === 'image' && l.mediaId; }).map(function (l) { return l.mediaId; });
    var images = Promise.all(ids.map(function (id) { return SS.mediaImage(store, id, thumb).then(function (img) { if (img) out[id] = img; }); })).then(function () { return out; });
    var fontIds = SS.fonts.used(store.state, pageId);
    if (!fontIds.length) return images;
    return Promise.all([images, SS.fonts.ensure(store, fontIds, { timeout: 3000 })]).then(function () { return out; });
  };

  /* ---------------------------------------------------------------- project fonts */
  /* A project can carry its own fonts (content.fonts, SIGN-TEMPLATES.md §1.1): WOFF2/WOFF/TTF/OTF files a template
     import copied into the project's content-addressed media. Faces load through FontFace, asynchronously and never on
     the input path. Until a face has loaded in this realm, layers draw in the entry's built-in fallback; stores then
     emit 'fonts' so renderers that cache bitmaps redraw. A record never names a CSS family: the family is a runtime
     alias made from the font's content ('ssf-' + hash), so no record string reaches ctx.font or CSS, two projects with
     the same bytes share one face, and different bytes never collide (the Show Grid source pool holds several
     projects in one document). The alias goes into ctx.font only after its face has loaded - the rule a Worker needs,
     and the one that keeps the main thread deterministic. */
  var FONT_BUILTIN = ['sans', 'serif', 'elegant', 'script', 'display'];
  var FONT_ID_RE = /^f-[a-z0-9][a-z0-9-]{0,62}$/;
  var FACE_FILE_RE = /^(m[0-9a-f]{24})\.(woff2|woff|ttf|otf)$/;
  var FACE_FORMATS = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };
  var faceSets = typeof WeakMap === 'function' ? new WeakMap() : null;   // FontFaceSet -> {faceKey: {status, face, promise}}
  var fontStores = [];      // stores that follow their record's fonts ('fonts' events)
  // SS.FONTS keys written by SS.fonts.mirror (never trusted by rendering). No prototype: a layer font such as
  // 'constructor' must look up exactly as before (SS.FONTS[...] alone decides), not hit Object.prototype here.
  var mirrored = Object.create(null);

  function printable(s, n) { return typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n) : ''; }
  function fnv1a(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  // '400' -> [400, 400], '400 800' (a variable range) -> [400, 800], anything else -> null
  function weightRange(w) {
    var m = /^(\d{1,4})(?: (\d{1,4}))?$/.exec(String(w == null ? '' : w).trim());
    if (!m) return null;
    var lo = +m[1], hi = m[2] ? +m[2] : lo;
    return lo >= 1 && hi <= 1000 && lo <= hi ? [lo, hi] : null;
  }
  function cleanFace(f) {
    if (!f || typeof f !== 'object') return null;
    var r = weightRange(f.weight), style = f.style == null ? 'normal' : f.style;
    var m = typeof f.file === 'string' && FACE_FILE_RE.exec(f.file);
    if (!r || ['normal', 'italic', 'oblique'].indexOf(style) < 0 || !m || f.mediaId !== m[1]) return null;
    return { weight: r[0] === r[1] ? String(r[0]) : r[0] + ' ' + r[1], style: style, mediaId: m[1], file: f.file,
      bytes: +f.bytes > 0 ? +f.bytes : 0, name: printable(f.name, 200) };
  }
  // A sanitised registry entry (fresh object, faces deduplicated), or null when its id is not a project font id.
  function cleanEntry(e, withSource) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !FONT_ID_RE.test(e.id)) return null;
    var faces = [], seen = {};
    (Array.isArray(e.faces) ? e.faces : []).slice(0, 32).forEach(function (f) {
      var c = cleanFace(f), k = c && c.mediaId + ':' + c.weight + ':' + c.style;
      if (c && !seen[k]) { seen[k] = true; faces.push(c); }
    });
    var lic = e.licence && typeof e.licence === 'object' && typeof e.licence.text === 'string' && e.licence.text.length <= 65536 ?
      { name: printable(e.licence.name, 200), text: e.licence.text } : null;
    return { id: e.id, family: printable(e.family, 100) || e.id, fallback: FONT_BUILTIN.indexOf(e.fallback) >= 0 ? e.fallback : 'sans',
      faces: faces, licence: lic, source: withSource && e.source && typeof e.source === 'object' ? U.clone(e.source) : null };
  }
  function fontEntries(state, withSource) {
    var raw = state && state.content && state.content.fonts, out = [], ids = {};
    if (!Array.isArray(raw)) return out;
    raw.forEach(function (e) { var c = cleanEntry(e, withSource); if (c && !ids[c.id]) { ids[c.id] = true; out.push(c); } });
    return out;
  }
  function fontEntry(state, id) {
    if (typeof id !== 'string' || !FONT_ID_RE.test(id)) return null;
    var list = fontEntries(state);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function fontAlias(e) {
    return 'ssf-' + fnv1a(e.id + '|' + e.faces.map(function (f) { return f.mediaId + ':' + f.weight + ':' + f.style; }).sort().join(','));
  }
  function defaultFontSet() { return global.document ? global.document.fonts : global.fonts; }
  function faceTable(set) {
    if (!set || !faceSets) return null;
    var t = faceSets.get(set);
    if (!t) { t = {}; faceSets.set(set, t); }
    return t;
  }
  function faceKey(alias, f) { return alias + '|' + f.mediaId + '|' + f.weight + '|' + f.style; }
  function faceStatus(set, alias, f) {
    var t = set && faceSets && faceSets.get(set), r = t && t[faceKey(alias, f)];
    return r ? r.status : 'idle';
  }
  /* CSS Fonts 4 §5.2 font matching inside one family, done here so the matched face's own weight goes into ctx.font
     and Chromium never synthesises bold (measured +59 % ink on the packs). Style first: italic uses italic faces, else
     oblique, else normal (synthesised oblique, as for the built-in fonts); normal uses normal, else oblique, else
     italic. Then weight: a face containing w is used at w; 400..500 looks up to 500, then down, then above 500;
     below 400 looks down then up; above 500 looks up then down. Returns {face, weight} or null. */
  function snapFace(faces, weight, italic) {
    if (!faces || !faces.length) return null;
    var order = italic ? ['italic', 'oblique', 'normal'] : ['normal', 'oblique', 'italic'], group = [], i;
    for (i = 0; i < order.length && !group.length; i++) group = faces.filter(function (f) { return f.style === order[i]; });
    var w = +weight || 400, cands = group.map(function (f) { var r = weightRange(f.weight) || [400, 400]; return { face: f, lo: r[0], hi: r[1] }; });
    for (i = 0; i < cands.length; i++) if (cands[i].lo <= w && w <= cands[i].hi) return { face: cands[i].face, weight: w };
    function nearest(list, below) {
      var b = null;
      list.forEach(function (c) { if (!b || (below ? c.hi > b.hi : c.lo < b.lo)) b = c; });
      return b ? { face: b.face, weight: below ? b.hi : b.lo } : null;
    }
    var above = cands.filter(function (c) { return c.lo > w; }), below = cands.filter(function (c) { return c.hi < w; });
    if (w >= 400 && w <= 500) {
      return nearest(above.filter(function (c) { return c.lo <= 500; }), false) || nearest(below, true) ||
        nearest(above.filter(function (c) { return c.lo > 500; }), false);
    }
    if (w < 400) return nearest(below, true) || nearest(above, false);
    return nearest(above, false) || nearest(below, true);
  }
  // What a layer or caption draws with: {key, label, family, weight, style, project, ready, fallback, status}.
  function resolveFont(state, id, weight, italic) {
    var style = italic ? 'italic' : 'normal', b;
    if (FONT_BUILTIN.indexOf(id) >= 0) {
      b = SS.FONTS[id];
      return { key: id, label: b.label, family: b.family, weight: weight || b.weight, style: style, project: false, ready: true, fallback: id, status: 'builtin' };
    }
    var e = fontEntry(state, id);
    if (e) {
      var fb = SS.FONTS[e.fallback] || SS.FONTS.sans, m = snapFace(e.faces, weight || 400, italic), alias = fontAlias(e);
      var st = m ? faceStatus(defaultFontSet(), alias, m.face) : 'failed';
      return { key: id, label: e.family, family: st === 'loaded' ? '"' + alias + '", ' + fb.family : fb.family,
        weight: m ? m.weight : (weight || 400), style: style, project: true, ready: st === 'loaded' || st === 'failed',
        fallback: e.fallback, status: st, alias: alias };
    }
    // Any other key: today's rule (a converter's own SS.FONTS registration still works), but never a mirrored entry.
    b = (!mirrored[id] && SS.FONTS[id]) || SS.FONTS.sans;
    return { key: id, label: b.label, family: b.family, weight: weight || b.weight, style: style, project: false, ready: true, fallback: 'sans', status: 'builtin' };
  }
  function fontUrl(project, file, base, key) {
    var rel = key != null ? 'api/signing/media/' + encodeURIComponent(project) + '/' + encodeURIComponent(file) + (key ? '?key=' + encodeURIComponent(key) : '') :
      SS.mediaUrl(project, file);
    return new URL(rel, base || global.location.href).href;
  }
  function faceSource(url, file) {
    var ext = file.slice(file.lastIndexOf('.') + 1);
    return 'url("' + url.replace(/["\\\n\r]/g, encodeURIComponent) + '") format("' + FACE_FORMATS[ext] + '")';
  }
  function watchStore(store) {
    fontStores = fontStores.filter(function (s) { return !s.closed; });   // a closed store is never held for its fonts
    if (store && !store.closed && fontStores.indexOf(store) < 0) fontStores.push(store);
  }
  // A face settled: every store whose record uses that family hears it once per 50 ms burst.
  function fontSettled(alias) {
    fontStores = fontStores.filter(function (s) { return !s.closed; });
    fontStores.forEach(function (store) {
      var ids = fontEntries(store.state).filter(function (e) { return fontAlias(e) === alias; }).map(function (e) { return e.id; });
      if (!ids.length) return;
      store.fontIds = (store.fontIds || []).concat(ids);
      if (store.fontTimer) return;
      store.fontTimer = setTimeout(function () {
        var list = (store.fontIds || []).filter(function (id, i, a) { return a.indexOf(id) === i; });
        store.fontTimer = null; store.fontIds = [];
        if (!store.closed && store.listeners.fonts) store.emit('fonts', { ids: list, gen: SS.fonts.gen });
      }, 50);
    });
  }
  // One FontFace per face and font set, whoever asks first; added to the set first, so document.fonts.ready waits
  // for it and CSS (menus, the text editor) can use the same face by its alias.
  function loadFace(set, e, f, where, retry) {
    var t = faceTable(set), alias = fontAlias(e), k = faceKey(alias, f), rec = t && t[k];
    if (rec && (rec.status !== 'failed' || !retry)) return rec;
    // A caller that names no project cannot load anything, but that says nothing about the face: never cache it as
    // failed, or a later store's ensure would find it failed and draw the fallback for the page's lifetime.
    if (!where.project) return { status: 'failed', face: null, promise: Promise.resolve('failed') };
    rec = { status: 'loading', face: null, promise: null };
    if (t) t[k] = rec;
    var ff = null;
    try {
      if (!t || typeof global.FontFace !== 'function' || !where.project) throw new Error('no font loading here');
      ff = new global.FontFace(alias, faceSource(fontUrl(where.project, f.file, where.base, where.key), f.file), { weight: f.weight, style: f.style, display: 'block' });
      set.add(ff);
    } catch (err) {
      rec.status = 'failed';
      rec.promise = Promise.resolve('failed');
      return rec;
    }
    rec.face = ff;
    rec.promise = ff.load().then(function () { rec.status = 'loaded'; }, function () {
      rec.status = 'failed';
      try { set.delete(ff); } catch (err) { /* already gone */ }
    }).then(function () { SS.fonts.gen++; fontSettled(alias); return rec.status; });
    return rec;
  }
  function fontTarget(target, opts) {
    opts = opts || {};
    if (target && target.listeners && typeof target.on === 'function') return { state: target.state, project: target.project, store: target, base: opts.base, key: opts.key };
    if (target && target.state && typeof target.state === 'object') return { state: target.state, project: target.project, base: target.base, key: target.key };
    if (target && target.content) return { state: target, project: opts.project, base: opts.base, key: opts.key };
    return { state: null };
  }
  function projectCaptionFont(state, id) {
    var e = fontEntry(state, id), fb = SS.FONTS[e.fallback] || SS.FONTS.sans, alias = fontAlias(e), set = defaultFontSet();
    var all = e.faces.length > 0 && e.faces.every(function (f) { return faceStatus(set, alias, f) === 'loaded'; });
    var m = snapFace(e.faces, 400, false);
    return { label: e.family, family: all ? '"' + alias + '", ' + fb.family : fb.family, weight: m ? m.weight : 400, project: true, id: id,
      snap: function (w) { var s = all && snapFace(e.faces, w, false); return s ? s.weight : w; } };
  }

  SS.fonts = {
    BUILTIN: FONT_BUILTIN.slice(),
    ID_RE: FONT_ID_RE,
    gen: 0,
    // Sanitised copies of content.fonts ([] when absent): invalid entries and faces are dropped.
    list: function (state) { return fontEntries(state, true); },
    entry: function (state, id) {
      var e = fontEntry(state, id);
      return e ? fontEntries(state, true).filter(function (x) { return x.id === id; })[0] : null;
    },
    alias: function (entry) { var e = cleanEntry(entry); return e ? fontAlias(e) : ''; },
    resolve: function (state, id, weight, italic) { return resolveFont(state, id, weight, italic); },
    snap: function (faces, weight, italic) { return snapFace((faces || []).map(cleanFace).filter(Boolean), weight, italic); },
    // [{weight: '400' | '400 800', style}] of a project font, for pickers; built-in fonts -> []
    weights: function (state, id) {
      var e = fontEntry(state, id);
      if (!e) return [];
      return e.faces.map(function (f) { return { weight: f.weight, style: f.style }; }).sort(function (a, b) {
        return (weightRange(a.weight)[0] - weightRange(b.weight)[0]) || (a.style < b.style ? -1 : a.style > b.style ? 1 : 0);
      });
    },
    // Project font ids used by text layers (one page, or the whole record, hidden layers included) and the captions.
    used: function (state, pageId) {
      var known = {}, out = [], seen = {};
      fontEntries(state).forEach(function (e) { known[e.id] = true; });
      if (!out.length && !Object.keys(known).length) return out;
      function add(id) { if (typeof id === 'string' && known[id] && !seen[id]) { seen[id] = true; out.push(id); } }
      (state.content.pages || []).forEach(function (p) {
        if (!p || (pageId && p.id !== pageId)) return;
        (p.layers || []).forEach(function (l) { if (l && l.type === 'text') add(l.font); });
      });
      add(state.settings && state.settings.captionFont);
      return out;
    },
    // Loads every face of the given project fonts (default: the ones the record uses) into the font set.
    // target: an SS.Store, or {state, project, base?, key?}, or a state with opts.project. Never rejects; resolves
    // {loaded, failed, pending} after the faces settle or opts.timeout (3000 ms) - loading continues after a timeout.
    ensure: function (target, ids, opts) {
      opts = opts || {};
      var where = fontTarget(target, opts), state = where.state, out = { loaded: [], failed: [], pending: [] };
      if (!state) return Promise.resolve(out);
      if (where.store) watchStore(where.store);
      var list = (ids || SS.fonts.used(state)).map(function (id) { return fontEntry(state, id); }).filter(Boolean);
      if (!list.length) return Promise.resolve(out);
      var set = opts.fontSet || defaultFontSet(), jobs = [];
      list.forEach(function (e) {
        if (!e.faces.length) { out.failed.push(e.id); return; }
        var recs = e.faces.map(function (f) { return loadFace(set, e, f, where, !!opts.retry); });
        jobs.push(Promise.all(recs.map(function (r) { return r.promise || Promise.resolve(r.status); })).then(function (sts) {
          (sts.every(function (s) { return s === 'loaded'; }) ? out.loaded : out.failed).push(e.id);
        }));
      });
      return new Promise(function (resolve) {
        var done = false, timer = null;
        function finish() {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          if (opts.signal && opts.signal.removeEventListener) opts.signal.removeEventListener('abort', finish);
          var settled = out.loaded.concat(out.failed);
          resolve({ loaded: out.loaded.slice(), failed: out.failed.slice(), pending: list.map(function (e) { return e.id; }).filter(function (id) { return settled.indexOf(id) < 0; }) });
        }
        Promise.all(jobs).then(finish, finish);
        timer = setTimeout(finish, opts.timeout == null ? 3000 : opts.timeout);
        if (opts.signal) { if (opts.signal.aborted) finish(); else opts.signal.addEventListener('abort', finish); }
      });
    },
    // true when every face those ids need has settled (loaded or failed) in this realm's font set.
    ready: function (state, ids) {
      var set = defaultFontSet();
      return (ids || SS.fonts.used(state)).every(function (id) {
        var e = fontEntry(state, id);
        if (!e) return true;
        var alias = fontAlias(e);
        return e.faces.every(function (f) { var s = faceStatus(set, alias, f); return s === 'loaded' || s === 'failed'; });
      });
    },
    status: function (state, id) {
      var e = fontEntry(state, id);
      if (!e) return 'builtin';
      if (!e.faces.length) return 'failed';
      var set = defaultFontSet(), alias = fontAlias(e), n = { idle: 0, loading: 0, loaded: 0, failed: 0 };
      e.faces.forEach(function (f) { n[faceStatus(set, alias, f)]++; });
      if (n.loading) return 'loading';
      if (n.loaded === e.faces.length) return 'loaded';
      if (n.failed === e.faces.length) return 'failed';
      if (n.loaded && n.failed && !n.idle) return 'partial';
      return n.loaded ? 'loading' : 'idle';
    },
    // Background loading for a store's record (Store.setState calls it). O(1) when nothing font-related changed.
    // It loads every font in the record's registry (used ones first), not only the ones layers use today: renderers
    // that cache bitmaps (programme, pad, studio canvas) redraw on 'state', so a font a layer starts using later must
    // already be loaded when that state arrives, or the cached frame keeps the fallback until the next change.
    sync: function (store) {
      try {
        if (!store || !store.state) return;
        if (store.role === 'studio') SS.fonts.mirror(store.state);
        var raw = store.state.content && store.state.content.fonts;
        if (!Array.isArray(raw) || !raw.length) { store.fontSig = ''; return; }
        var ids = SS.fonts.used(store.state);
        fontEntries(store.state).forEach(function (e) { if (ids.indexOf(e.id) < 0) ids.push(e.id); });
        var sig = store.project + '|' + ids.map(function (id) { return fontAlias(fontEntry(store.state, id)); }).join(',');
        if (sig === store.fontSig) return;
        store.fontSig = sig;
        watchStore(store);
        if (ids.length) SS.fonts.ensure(store, ids, { timeout: 3000 });
      } catch (e) { console.error(e); }
    },
    // Worker export path: absolute URLs (relative ones do not resolve in a blob Worker), each face loaded, then
    // added to fontSet (self.fonts) and marked settled there. Await it before the first ctx.font in that realm.
    // opts: {base (absolute page URL), project, key (LAN device key, '' for none), data: {mediaId: ArrayBuffer}}
    loadInto: function (fontSet, entries, opts) {
      opts = opts || {};
      var t = faceTable(fontSet), out = { loaded: [], failed: [] }, jobs = [];
      if (!t) return Promise.resolve(out);
      (entries || []).map(function (e) { return cleanEntry(e); }).filter(Boolean).forEach(function (e) {
        var alias = fontAlias(e);
        e.faces.forEach(function (f) {
          var k = faceKey(alias, f), rec = t[k], label = e.id + ' ' + f.weight + ' ' + f.style;
          if (rec && rec.status === 'loaded') { out.loaded.push(label); return; }
          if (rec && rec.status === 'loading' && rec.promise) {
            // Already loading in this font set (ensure, or an earlier loadInto): wait for that face, never a second one.
            jobs.push(rec.promise.then(function () { (rec.status === 'loaded' ? out.loaded : out.failed).push(label); }));
            return;
          }
          rec = t[k] = { status: 'loading', face: null, promise: null };
          var ff;
          try {
            var data = opts.data && opts.data[f.mediaId];
            ff = new global.FontFace(alias, data || faceSource(fontUrl(opts.project, f.file, opts.base, opts.key == null ? '' : opts.key), f.file),
              { weight: f.weight, style: f.style, display: 'block' });
          } catch (err) { rec.status = 'failed'; out.failed.push(label); return; }
          jobs.push(rec.promise = ff.load().then(function () {
            fontSet.add(ff); rec.face = ff; rec.status = 'loaded'; out.loaded.push(label);
          }, function () { rec.status = 'failed'; out.failed.push(label); }).then(function () { fontSettled(alias); }));   // stores in this realm redraw (none in a Worker)
        });
      });
      return Promise.all(jobs).then(function () { SS.fonts.gen++; return out; });
    },
    // SS.FONTS compatibility bridge for the studio's font menus and previews (role 'studio' only): each project font
    // appears under its id with its alias family. Rendering never reads these entries (resolveFont skips them).
    mirror: function (state) {
      var keep = {};
      fontEntries(state).forEach(function (e) {
        if (SS.FONTS[e.id] && !mirrored[e.id]) return;      // someone else's registration (a converter page): leave it
        var fb = SS.FONTS[e.fallback] || SS.FONTS.sans, m = snapFace(e.faces, 400, false);
        SS.FONTS[e.id] = { label: e.family, family: '"' + fontAlias(e) + '", ' + fb.family, weight: m ? m.weight : 400, project: true, fallback: e.fallback, id: e.id };
        mirrored[e.id] = true;
        keep[e.id] = true;
      });
      Object.keys(mirrored).forEach(function (k) { if (!keep[k]) { delete SS.FONTS[k]; delete mirrored[k]; } });
    }
  };

  /* ---------------------------------------------------------------- store */
  function Store(opts) {
    this.project = opts.project || '';
    this.channel = opts.channel === 'rehearsal' ? 'rehearsal' : 'live';
    this.role = opts.role || 'screen';
    this.label = opts.label || '';
    // Stable per browser tab (survives a reload), so an interrupted signing resumes on the same screen.
    var ck = 'showave.signing.client.' + this.role + '.' + this.project + '.' + this.channel;
    try { this.client = sessionStorage.getItem(ck); } catch (e) { this.client = null; }
    if (!this.client) { this.client = U.uid(this.role.slice(0, 3) + '-'); try { sessionStorage.setItem(ck, this.client); } catch (e) { /* ignore */ } }
    // Live ink is sent under an id of this window's own: a window opened from another tab copies its sessionStorage,
    // so two windows can share the client id above, and the service skips the sender's id when it broadcasts.
    this.liveId = U.uid(this.role.slice(0, 3) + '-ink-');
    this.state = null;
    this.rev = 0;
    this.offset = 0;              // service clock - local clock
    this.presence = [];
    this.serverPresence = [];     // the service's list (windows that hold a stream of their own)
    this.peers = {};              // other windows of this browser profile on this project and channel (roll-call)
    this.gone = {};               // windows that said bye (the service may list them a few seconds longer)
    this.extra = null;            // what this window adds to its roll-call (the audience screen: full screen, size)
    this.status = { ok: false, text: 'Connecting...' };
    this.liveStrokes = {};        // sid -> {signerId, pts}
    this.committedSids = {};
    this.cancelledSids = {};
    this.listeners = { state: [], live: [], status: [], presence: [], ops: [], fonts: [] };   // fonts: {ids, gen} when a project font arrives
    this.closed = false;
  }
  Store.prototype.on = function (ev, fn) { this.listeners[ev].push(fn); return this; };
  Store.prototype.off = function (ev, fn) { var l = this.listeners[ev], i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); return this; };
  Store.prototype.emit = function (ev, a, b) { this.listeners[ev].slice().forEach(function (fn) { try { fn(a, b); } catch (e) { console.error(e); } }); };
  Store.prototype.now = function () { return Date.now() + this.offset; };
  Store.prototype.params = function (extra) { return Object.assign({ project: this.project, channel: this.channel }, extra || {}); };
  Store.prototype.setStatus = function (s) { this.status = s; this.emit('status', s); };
  Store.prototype.setState = function (state, rev, meta) {
    this.state = M.migrate(state);
    this.rev = rev;
    this.pruneLive();
    this.emit('state', this.state, meta || { full: true });
    SS.fonts.sync(this);      // starts loading project fonts in the background; nothing when the record has none
  };
  Store.prototype.applyOps = function (msg) {
    var self = this;
    if (!this.state) { this.resync(); return; }
    if (msg.rev <= this.rev) return;           // already applied
    if (msg.rev !== this.rev + 1) { this.resync(); return; }
    var next = U.clone(this.state);
    msg.ops.forEach(function (op) {
      SS.ops.apply(next, op);
      if (op.op === 'push' && op.value && op.value.id) { self.committedSids[op.value.id] = true; delete self.liveStrokes[op.value.id]; }
    });
    if (msg.updatedAt) next.updatedAt = msg.updatedAt;
    if (msg.t) this.offset = msg.t - Date.now();
    this.setState(next, msg.rev, { full: false, ops: msg.ops, label: msg.label, client: msg.client, own: msg.client === this.client });
    this.emit('ops', msg);
  };
  Store.prototype.pruneLive = function () {
    var session = this.state && this.state.session;
    if (!session) { this.liveStrokes = {}; return; }
    var have = {};
    (session.strokes || []).forEach(function (s) { have[s.id] = true; });
    for (var sid in this.liveStrokes) if (have[sid] || this.liveStrokes[sid].signerId !== session.signerId) delete this.liveStrokes[sid];
  };
  Store.prototype.onLiveMessage = function (msg) {
    if (msg.client === this.liveId) return;      // this window's own ink was applied when it was sent (Store.live)
    this.applyLive(msg, false);
  };
  Store.prototype.isOwnLive = function (raw) {
    try { return JSON.parse(raw).client === this.liveId; } catch (e) { return false; }
  };
  // One live ink message into liveStrokes, then the renderers. Strokes this window sends are marked local: its signing
  // pad draws them from its own capture, and a snapshot from the service (hello, live-all) never replaces them.
  // A points message says where its first point sits in the stroke (at): a point that arrives twice (a relay and a
  // resend overlap) is drawn once, and a hole (a request lost on the way) is asked for from the window drawing the stroke
  // (wantLive). A message without at (from an engine before this hotfix) is appended as it comes.
  Store.prototype.applyLive = function (msg, local) {
    if (msg.type === 'pts') {
      if (this.committedSids[msg.sid] || this.cancelledSids[msg.sid]) return;
      var e = this.liveStrokes[msg.sid], pts = msg.pts || [];
      if (e && e.local && !local) return;          // this window's own stroke: its copy is the stroke
      if (!e) e = this.liveStrokes[msg.sid] = local ? { signerId: msg.signerId, pts: [], local: true } : { signerId: msg.signerId, pts: [] };
      if (typeof msg.ink === 'string') e.ink = msg.ink;      // the ink the signatory chose (signatory-ink-2026-11-14)
      if (!local && typeof msg.at === 'number') {
        var n = e.n != null ? e.n : e.pts.length;
        e.n = Math.max(n, msg.at + pts.length);
        if (msg.at < n) pts = pts.slice(n - msg.at);
        else if (msg.at > n) this.wantLive(msg.sid, e);
        if (!pts.length) return;                   // every point of it is here already
      }
      Array.prototype.push.apply(e.pts, pts);
    } else if (msg.type === 'cancel') {
      delete this.liveStrokes[msg.sid];
      this.cancelledSids[msg.sid] = true;        // a point still on its way for this stroke must not bring it back
    }
    this.emit('live', msg);
  };
  // A hole in a stroke drawn in another window of this browser profile: that window answers with its whole stroke
  // (relayOwnLive). At most every 250 ms per stroke; for a stroke from another device or process no window here answers.
  Store.prototype.wantLive = function (sid, e) {
    var t = Date.now();
    e.gap = true;
    if (!this.bc || t - (e.wantAt || 0) < 250) return;
    e.wantAt = t;
    try { this.bc.postMessage({ type: 'want', sid: sid }); } catch (err) { /* channel closed */ }
  };
  // Snapshots of strokes in progress from other windows (live-all): see liveCopy.
  Store.prototype.mergeLive = function (live) {
    var self = this;
    Object.keys(live || {}).forEach(function (sid) {
      var mine = self.liveStrokes[sid];
      if (!self.committedSids[sid] && !self.cancelledSids[sid] && !(mine && mine.local)) self.liveStrokes[sid] = liveCopy(mine, live[sid]);
    });
    this.pruneLive();
    this.emit('live', { type: 'sync' });
  };
  // A snapshot's copy of a stroke in progress (the service's hello, another window's live-all) against this window's:
  // both are the start of the same stroke, so this window's copy stays when it is as long and has no hole.
  function liveCopy(have, snap) {
    var pts = snap.pts || [];
    if (have && !have.local && !have.gap && have.pts.length >= pts.length) { if (snap.ink && !have.ink) have.ink = snap.ink; return have; }
    // The service's own copy has no ink; the window's copy (or the stroke's session) keeps it.
    return { signerId: snap.signerId, pts: pts.slice(), ink: snap.ink || (have && have.ink) || undefined };
  }
  Store.prototype.start = function () {
    var self = this;
    return SS.getJSON('info').then(function (info) {
      self.info = info;
      if (!info.trusted) throw Object.assign(new Error('This device is not paired with the signing service.'), { unpaired: true });
      if (self.closed) return;      // closed while asking (a quick project or channel switch): never connect
      self.connect();
    }).catch(function (e) {
      self.setStatus({ ok: false, unpaired: !!e.unpaired || e.status === 403, text: e.message || 'The signing service is not available.' });
      if (!e.unpaired && e.status !== 403 && !self.closed) setTimeout(function () { if (!self.closed) self.start(); }, 2500);
    });
  };
  /* One live stream per project and channel per browser profile. Chromium allows six HTTP/1.1 connections per
     host, and the workspace, guest screen, output window and SHOWAVE sources in Show and Broadcast would otherwise
     each hold one. The window holding the Web Lock keeps the EventSource and relays every event over a
     BroadcastChannel; the others listen. When that window closes, its lock passes to the next store, which opens the
     stream and its hello brings every window back to the full record. A store that hears nothing for 11 s opens a
     stream of its own rather than wait. */
  var STREAM_EVENTS = ['hello', 'ops', 'live', 'presence', 'ping', 'gone'];
  Store.prototype.dispatch = function (name, raw) {
    var self = this, m = raw ? JSON.parse(raw) : {};
    this.lastSeen = Date.now();
    if (name === 'hello') {
      this.offset = m.t - Date.now();
      var own = this.liveStrokes;
      this.liveStrokes = {};
      // The service's copy can be a request behind the pen: a longer copy already here (relayed) is kept (liveCopy).
      Object.keys(m.live || {}).forEach(function (sid) {
        if (!self.committedSids[sid] && !self.cancelledSids[sid]) self.liveStrokes[sid] = liveCopy(own[sid], m.live[sid]);
      });
      // This window's strokes in progress stay as it sent them.
      Object.keys(own).forEach(function (sid) { if (own[sid].local) self.liveStrokes[sid] = own[sid]; });
      this.serverPresence = m.presence || [];
      this.presence = this.mergedPresence();
      this.setState(m.state, m.rev, { full: true, hello: true });
      this.emit('presence', this.presence);
      this.setStatus({ ok: true, text: 'Signing service connected' });
      // The hello rebuilt the windows of this profile from the service's copy, which can miss this window's latest points
      // (still in flight, sent before it held the stream, or lost in a service restart): every window that is drawing a
      // stroke sends its own, the stream holder and its followers alike.
      this.relayOwnLive();
    } else if (name === 'ops') this.applyOps(m);
    else if (name === 'live') this.onLiveMessage(m);
    else if (name === 'live-all') this.mergeLive(m.live);
    else if (name === 'presence') { this.serverPresence = m.presence || []; this.presence = this.mergedPresence(); this.emit('presence', this.presence); }
    else if (name === 'ping') this.offset = m.t - Date.now();
    else if (name === 'gone') {
      this.setStatus({ ok: false, gone: true, text: m.error || 'This project is no longer available.' });
      if (this.es) this.es.close();
    }
  };
  Store.prototype.openStream = function () {
    var self = this;
    if (this.es) this.es.close();
    var es = this.es = new EventSource(SS.apiUrl('stream', this.params({ client: this.client, role: this.role, label: this.label })));
    STREAM_EVENTS.forEach(function (name) {
      es.addEventListener(name, function (e) {
        if (es !== self.es) return;
        // The service echoes this window's own live ink (see liveId): it was applied and relayed when it was sent.
        if (name === 'live' && self.isOwnLive(e.data)) { self.lastSeen = Date.now(); return; }
        if (self.leader && self.bc) try { self.bc.postMessage({ name: name, data: e.data }); } catch (err) { /* channel closed */ }
        self.dispatch(name, e.data);
      });
    });
    es.onerror = function () {
      if (self.closed || self.status.gone || es !== self.es) return;
      if (self.status.ok) self.setStatus({ ok: false, text: 'Reconnecting to the signing service...' });
      fetch(SS.apiUrl('state', self.params()), { cache: 'no-store' }).then(function (r) {
        if (r.status === 403) self.setStatus({ ok: false, unpaired: true, text: 'This device is not paired. Scan the pairing code in Sign > Devices.' });
        if (r.status === 404) { self.setStatus({ ok: false, gone: true, text: 'This project is no longer available.' }); es.close(); }
      }).catch(function () {});
    };
  };
  Store.prototype.connect = function () {
    var self = this;
    if (this.closed) return;
    this.lastSeen = 0;
    var hub = 'showave-signing-stream:' + this.project + ':' + this.channel;
    var shared = typeof global.BroadcastChannel === 'function' && global.navigator && global.navigator.locks &&
      typeof global.navigator.locks.request === 'function';
    if (shared) {
      try { this.bc = new global.BroadcastChannel(hub); } catch (e) { shared = false; }
    }
    if (!shared) this.openStream();
    else {
      this.bc.onmessage = function (e) {
        var m = e.data || {};
        if (self.closed) return;
        if (m.type === 'here' || m.type === 'here-too' || m.type === 'bye') { self.hearPeer(m); return; }
        if (m.type === 'sync') {
          // A store just joined: give it presence and in-progress ink (it reads the record itself).
          if (self.leader) try {
            self.bc.postMessage({ name: 'presence', data: JSON.stringify({ presence: self.serverPresence }) });
            self.bc.postMessage({ name: 'live-all', data: JSON.stringify({ live: self.liveStrokes }) });
          } catch (err) { /* channel closed */ }
          return;
        }
        if (m.type === 'want') {
          // Another window has a hole in a stroke this window is drawing: send it the whole stroke.
          var mine = self.liveStrokes[m.sid];
          if (mine && mine.local) self.relayOwnLive(m.sid);
          return;
        }
        // Live ink sent straight from its window after a request of it failed (liveFailed), and whole strokes in progress
        // (live-all): the stream holder and a window listening directly take them too. Each point is drawn once (see
        // applyLive) and a copy only replaces a shorter one (liveCopy), so nothing arrives twice.
        if (m.again || (m.name === 'live-all' && (self.leader || (self.es && self.direct)))) {
          var d = null;
          try { d = JSON.parse(m.data); } catch (err) { return; }
          if (m.again) { if (m.name === 'live') self.onLiveMessage(d); } else self.mergeLive(d.live);
          return;
        }
        if (!self.leader && m.name && !(self.es && self.direct)) self.dispatch(m.name, m.data);
      };
      this.sayHere('here', true);
      if (openStores.indexOf(this) < 0) openStores.push(this);
      hookPage();
      // Read the record now; relayed events keep it current from here.
      this.resync().then(function () {
        self.lastSeen = Date.now();
        if (!self.status.ok) self.setStatus({ ok: true, text: 'Signing service connected' });
        try { self.bc.postMessage({ type: 'sync' }); } catch (err) { /* channel closed */ }
      }).catch(function (e) {
        if (e && e.status === 403) self.setStatus({ ok: false, unpaired: true, text: 'This device is not paired. Scan the pairing code in Sign > Devices.' });
        else if (e && e.status === 404) self.setStatus({ ok: false, gone: true, text: 'This project is no longer available.' });
      });
      global.navigator.locks.request(hub, function () {
        if (self.closed) return null;
        self.leader = true;
        // A window already listening directly (see the watchdog) opens a fresh stream too: its hello, relayed, brings
        // every window back to the full record and the strokes in progress, including what the previous holder received
        // but never relayed.
        self.direct = false;
        self.openStream();
        return new Promise(function (resolve) { self.releaseLeader = resolve; });
      }).catch(function () {
        // No lock: listen directly, and ignore relays so nothing arrives twice.
        if (!self.closed && !self.es) { self.direct = true; self.openStream(); }
      });
    }
    this.watchdog = setInterval(function () {
      if (self.closed || self.status.gone) return;
      if (self.bc && peerNow() - (self.hereAt || 0) >= PEER_MS) self.sayHere();
      self.prunePeers();
      if (self.lastSeen && Date.now() - self.lastSeen > 11000) {
        self.lastSeen = 0;
        self.setStatus({ ok: false, text: 'The signing service is not answering - reconnecting...' });
        if (!self.leader) self.direct = true;   // the stream holder went quiet: listen directly until the lock arrives
        self.openStream();
      }
    }, 2500);
  };
  Store.prototype.close = function () {
    if (!this.closed) this.sayHere('bye');
    this.closed = true;
    var at = openStores.indexOf(this);
    if (at >= 0) openStores.splice(at, 1);
    clearInterval(this.watchdog);
    if (this.es) this.es.close();
    this.es = null;
    if (this.releaseLeader) { this.releaseLeader(); this.releaseLeader = null; }
    this.leader = false;
    if (this.bc) { try { this.bc.close(); } catch (e) { /* ignore */ } this.bc = null; }
  };
  /* Roll-call (R1-TEST D2). Only a window that holds a stream of its own is known to the service, so the other windows
     of this browser profile (the guest screen, the audience screen, more studio windows, SHOWAVE sources) were missing
     from presence: the studio said "Closed" for screens that were open and could not send a signatory to the guest
     screen on this PC. Each window now says here on the stream's BroadcastChannel when it joins and every 4 s (a
     newcomer is answered at once) and bye when it closes; every window adds the ones it hears that the service does not
     list, marked local, and forgets one that has been silent for 10 s. A window may add details (setExtra). */
  var PEER_MS = 4000, PEER_TTL = 10000, GONE_MS = 20000;
  // Roll-call times are compared only inside one window, on a clock that a time sync cannot step.
  function peerNow() { return global.performance && performance.now ? performance.now() : Date.now(); }
  /* A window that goes away says bye at once: a page that never calls close() (the guest screen) used to stay in
     presence for 10 s, long enough to be sent a signatory. A page kept in the back/forward cache says bye when hidden
     and here when it returns. One page hook for every store of this window (stores that closed are not kept). */
  var openStores = [];
  function hookPage() {
    if (hookPage.done || !global.addEventListener) return;
    hookPage.done = true;
    global.addEventListener('pagehide', function (e) {
      openStores.slice().forEach(function (s) { if (s.closed) return; if (e && e.persisted) s.sayHere('bye'); else s.close(); });
    });
    global.addEventListener('pageshow', function (e) {
      if (e && e.persisted) openStores.forEach(function (s) { if (!s.closed) s.sayHere('here', true); });
    });
  }
  Store.prototype.mergedPresence = function () {
    var self = this, have = {}, t = peerNow();
    for (var g in this.gone) if (t - this.gone[g] > GONE_MS) delete this.gone[g];
    // A window that said bye is gone even while the service still lists it (it notices a closed stream seconds later).
    var list = (this.serverPresence || []).filter(function (p) { return !(p && p.client && self.gone[p.client]); }).map(function (p) {
      var peer = p && p.client ? self.peers[p.client] : null;
      if (p && p.client) have[p.client] = true;
      // Heard on this profile's roll-call too: the window is open on this computer now (local), with its details.
      return peer ? Object.assign({}, p, peer.extra ? { extra: peer.extra, local: true } : { local: true }) : p;
    });
    Object.keys(this.peers).forEach(function (c) {
      if (have[c] || c === self.client) return;
      var p = self.peers[c];
      list.push(p.extra ? { client: c, role: p.role, label: p.label, local: true, extra: p.extra } : { client: c, role: p.role, label: p.label, local: true });
    });
    return list;
  };
  Store.prototype.sayHere = function (type, join) {
    if (!this.bc) return;
    this.hereAt = peerNow();
    var m = { type: type || 'here', client: this.client, role: this.role, label: this.label, extra: this.extra || null };
    if (join) m.join = true;      // a window that (re)joins: every window answers it, even one that knew its id
    try { this.bc.postMessage(m); } catch (e) { /* channel closed */ }
  };
  Store.prototype.hearPeer = function (m) {
    if (!m.client || typeof m.client !== 'string' || m.client === this.client) return;
    var known = this.peers[m.client], changed = false;
    if (m.type === 'bye') {
      if (known) delete this.peers[m.client];
      this.gone[m.client] = peerNow();
      changed = true;
    } else {
      if (this.gone[m.client]) { delete this.gone[m.client]; changed = true; }
      var extra = m.extra && typeof m.extra === 'object' ? m.extra : null, role = String(m.role || 'screen').slice(0, 20), label = String(m.label || '').slice(0, 80);
      changed = !known || known.role !== role || known.label !== label || JSON.stringify(known.extra || null) !== JSON.stringify(extra);
      this.peers[m.client] = { role: role, label: label, extra: extra, at: peerNow() };
      if (m.type === 'here' && (!known || m.join)) this.sayHere('here-too');
    }
    if (changed) { this.presence = this.mergedPresence(); this.emit('presence', this.presence); }
  };
  Store.prototype.prunePeers = function () {
    var t = peerNow(), gone = false, last = this.pruneAt || t;
    this.pruneAt = t;
    // A long gap since the last check (sleep, a throttled background window) is not silence from the others: give
    // every window a fresh 10 s instead of dropping open screens all at once.
    if (t - last > 2 * PEER_MS) { for (var k in this.peers) this.peers[k].at = t; return; }
    for (var c in this.peers) if (t - this.peers[c].at > PEER_TTL) { delete this.peers[c]; gone = true; }
    if (gone) { this.presence = this.mergedPresence(); this.emit('presence', this.presence); }
  };
  Store.prototype.setExtra = function (extra) {
    var next = extra && typeof extra === 'object' ? extra : null;
    if (JSON.stringify(next) === JSON.stringify(this.extra)) return;
    this.extra = next;
    this.sayHere();
  };
  Store.prototype.resync = function () {
    var self = this;
    return SS.getJSON('state', this.params()).then(function (m) { self.setState(m.state, m.rev, { full: true, resync: true }); });
  };
  Store.prototype.commit = function (label, ops, opts) {
    opts = opts || {};
    var self = this;
    ops = (ops || []).concat(M.homeOps(this.state, ops || []));    // a field signed anywhere goes home (signatory-ink)
    ops = ops.concat(M.followOps(this.state, ops));                // a following Signing scene turns to the signer's page (sign-scenes-pages)
    ops = ops.concat(M.airPlaceOps(this.state, ops));              // signing follows the page on air (sign-guest-onair)
    var body = { client: this.client, label: label, ops: ops, snapshot: !!opts.snapshot, snapshotBefore: !!opts.snapshotBefore, require: opts.require || null };
    // A change to the signing session (a stroke, Undo, Clear, confirm, cancel) goes after this window's live ink: the
    // service drops a stroke's live copy when the stroke is saved, and a live request answered later would bring it back.
    var session = (ops || []).some(function (op) { return op && op.path && op.path[0] === 'session'; });
    return (session ? this.liveDrained() : Promise.resolve()).then(function () {
      return fetch(SS.apiUrl('ops', self.params()), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (m) { m.status = r.status; return m; }); })
      .then(function (m) {
        if (m.status === 409) { self.resync(); var e = new Error(m.error || 'Someone else changed this first.'); e.status = 409; throw e; }
        if (!m.ok) throw new Error(m.error || 'The signing service refused the change.');
        return m;
      });
  };
  /* Live ink flows at pen speed (the pad sends about once per display frame). Each message is applied here at once, so
     this window's own monitors, canvas and sources draw it on their next frame. When this window holds the stream (see
     connect) it also relays the message at once to the other windows of this browser profile, and drops the service's
     echo of it. Other windows' ink reaches the rest of the profile through the stream holder, so they relay only a
     message whose request failed (liveFailed). Each points message carries its place in the stroke (at).
     Messages go to the service in order, one request at a time; what arrives while a request is out is merged into the
     next one. A cancel, and anything sent after close() (the window is going), leaves at once instead of waiting. */
  var LIVE_POST_TIMEOUT_MS = 4000;
  Store.prototype.live = function (msg) {
    msg.client = this.liveId;
    // Where this message's first point sits in its stroke (see applyLive).
    var sent = this.liveSent = this.liveSent || {};
    if (msg.type === 'pts') { msg.at = sent[msg.sid] || 0; sent[msg.sid] = msg.at + (msg.pts || []).length; }
    else delete sent[msg.sid];                 // 'end' or 'cancel': the stroke is over
    this.applyLive(msg, true);
    if (this.leader && this.bc) try { this.bc.postMessage({ name: 'live', data: JSON.stringify(msg) }); } catch (err) { /* channel closed */ }
    var queue = this.liveQueue = this.liveQueue || [];
    if (msg.type === 'cancel' || this.closed) {
      if (msg.type === 'cancel') for (var i = queue.length - 1; i >= 0; i--) if (queue[i].sid === msg.sid) queue.splice(i, 1);
      this.postLive(msg, true);
      // A request still out could reach the service after the cancel and bring the stroke back there: cancel again after it.
      if (msg.type === 'cancel' && this.liveSending) { queue.push(msg); this.liveSeq = (this.liveSeq || 0) + 1; }
      return;
    }
    queue.push(msg);
    this.liveSeq = (this.liveSeq || 0) + 1;
    this.sendLive();
  };
  Store.prototype.postLive = function (m, keepalive) {
    var self = this, body = JSON.stringify(m);
    // keepalive only for a message that must outlive its page: Chromium allows each page 64 KiB of keepalive requests and
    // counts one until its answer is read, so live ink sent that way stops reaching the service after a few strokes.
    var init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: !!keepalive && body.length < 60000 };
    // A service that stops answering must not hold the ink back for good; the stroke is still saved at pen-up.
    var ctl = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, LIVE_POST_TIMEOUT_MS) : 0;
    if (ctl) init.signal = ctl.signal;
    return fetch(SS.apiUrl('live', this.params()), init)
      .then(function (r) { return r.text().then(function () { if (!r.ok) throw new Error('HTTP ' + r.status); }); })
      .then(function () { clearTimeout(timer); }, function (err) { clearTimeout(timer); self.liveFailed(err, m); });
  };
  Store.prototype.liveFailed = function (err, m) {
    var n = this.liveErrors = (this.liveErrors || 0) + 1;
    this.liveError = String(err && err.message || err);
    // Other devices and processes miss these points until the stroke is saved at pen-up: say so rather than stay silent.
    if (global.console && (n === 1 || n % 50 === 0)) console.warn('SHOWAVE Sign: live ink did not reach the signing service (' + n + (n === 1 ? ' time' : ' times') + '): ' + this.liveError);
    // The other windows of this browser profile get the message straight from here (drawn once even if it did reach the
    // service, see applyLive). The stream holder relayed its own when it sent them.
    if (m && !this.leader && this.bc) try { this.bc.postMessage({ name: 'live', data: JSON.stringify(m), again: true }); } catch (e) { /* channel closed */ }
  };
  Store.prototype.sendLive = function () {
    var self = this;
    if (this.liveSending || !this.liveQueue.length) return;
    var merged = [], upTo = this.liveSeq;
    this.liveQueue.splice(0).forEach(function (m) {
      var prev = merged[merged.length - 1];
      if (prev && prev.type === 'pts' && m.type === 'pts' && prev.sid === m.sid) Array.prototype.push.apply(prev.pts, m.pts);
      else merged.push(Object.assign({}, m, m.pts ? { pts: m.pts.slice() } : {}));
    });
    this.liveSending = true;
    // The first request leaves now, not in a microtask, so a cancel sent right after it cannot overtake it.
    merged.slice(1).reduce(function (chain, m) {
      return chain.then(function () { return self.postLive(m, false); });
    }, this.postLive(merged[0], false)).then(function () {
      self.liveSending = false;
      self.liveDone = upTo;
      self.liveWaiters = (self.liveWaiters || []).filter(function (w) { if (w.seq > upTo) return true; w.resolve(); return false; });
      self.sendLive();
    });
  };
  // Resolves once every live message queued so far has been answered or given up on (see commit).
  Store.prototype.liveDrained = function () {
    var self = this, seq = this.liveSeq || 0;
    if ((this.liveDone || 0) >= seq) return Promise.resolve();
    return new Promise(function (resolve) {
      var w = { seq: seq };
      w.resolve = function () { clearTimeout(w.timer); resolve(); };
      w.timer = setTimeout(function () { var l = self.liveWaiters, i = l.indexOf(w); if (i >= 0) l.splice(i, 1); resolve(); }, LIVE_POST_TIMEOUT_MS + 500);
      (self.liveWaiters = self.liveWaiters || []).push(w);
    });
  };
  // This window's strokes in progress (or the one named) to the other windows of the profile, whole (see liveCopy).
  Store.prototype.relayOwnLive = function (only) {
    var own = {}, any = false;
    for (var sid in this.liveStrokes) if (this.liveStrokes[sid].local && (!only || sid === only)) { own[sid] = { signerId: this.liveStrokes[sid].signerId, pts: this.liveStrokes[sid].pts, ink: this.liveStrokes[sid].ink }; any = true; }
    if (any && this.bc) try { this.bc.postMessage({ name: 'live-all', data: JSON.stringify({ live: own }) }); } catch (err) { /* channel closed */ }
  };
  SS.Store = Store;

  /* ---------------------------------------------------------------- handwriting */
  // A stroke is geometry in its signing box: pts = [[x, y, w], ...] with x, y in 0..1 of the box and w the stroke
  // width as a fraction of the box height; raw keeps the untouched input. Colour is applied only when drawing.
  var BASE = 0.03;
  function r4(v) { return Math.round(v * 10000) / 10000; }
  function Capture(aspect, pointerType) {
    this.id = U.uid('k');
    this.aspect = aspect;
    this.type = pointerType || 'mouse';
    this.pts = [];
    this.raw = [];
    this.vel = 0;
    this.t0 = null;
    this.lastW = null;
  }
  Capture.prototype.add = function (x, y, pressure, t) {
    if (this.t0 == null) this.t0 = t;
    var rt = Math.max(0, t - this.t0);
    var last = this.raw[this.raw.length - 1];
    if (last) {
      var dx = (x - last[0]) * this.aspect, dy = y - last[1], d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.0012) return null;
      var v = d / Math.max(1, rt - last[3]) * 1000;  // box heights per second
      this.vel = this.vel ? this.vel * 0.72 + v * 0.28 : v;
    }
    var target;
    if (this.type === 'pen' && pressure > 0) target = BASE * (0.42 + 0.9 * Math.pow(Math.min(1, pressure), 0.8));
    else target = BASE * (0.6 + 0.55 * Math.exp(-this.vel / 2.4));
    var w = this.lastW == null ? target * 0.72 : this.lastW * 0.62 + target * 0.38;
    this.lastW = w;
    this.raw.push([r4(x), r4(y), Math.round((pressure || 0) * 1000) / 1000, Math.round(rt)]);
    var p = [r4(x), r4(y), r4(w)];
    this.pts.push(p);
    return p;
  };
  Capture.prototype.finish = function () {
    var n = this.pts.length, tail = [0.6, 0.76, 0.9];
    for (var i = 0; i < tail.length && n - 1 - i >= 1; i++) this.pts[n - 1 - i][2] = r4(this.pts[n - 1 - i][2] * tail[i]);
    return { id: this.id, pts: this.pts, raw: this.raw, input: this.type, at: Date.now() };
  };
  function catmull(p0, p1, p2, p3, t) {
    var t2 = t * t, t3 = t2 * t;
    return [
      0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
    ];
  }
  // One stroke as a union of discs and joining quads, all wound the same way: a single nonzero fill gives a
  // seamless, opaque stroke at any scale.
  function addStroke(path, pts, box) {
    var P = [], i;
    for (i = 0; i < pts.length; i++) {
      var q = [box.x + pts[i][0] * box.w, box.y + pts[i][1] * box.h, Math.max(0.35, pts[i][2] * box.h / 2)];
      var prev = P[P.length - 1];
      if (prev && Math.abs(prev[0] - q[0]) < 0.25 && Math.abs(prev[1] - q[1]) < 0.25) { prev[2] = Math.max(prev[2], q[2]); continue; }
      P.push(q);
    }
    if (!P.length) return;
    var S = [];
    if (P.length === 1) S.push(P[0]);
    for (i = 0; i < P.length - 1; i++) {
      var p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || P[i + 1];
      var len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      var step = Math.max(0.5, Math.min(4, Math.min(p1[2], p2[2]) * 0.9));
      var n = Math.max(1, Math.ceil(len / step));
      for (var k = 0; k < n; k++) {
        var t = k / n, xy = catmull(p0, p1, p2, p3, t);
        S.push([xy[0], xy[1], p1[2] + (p2[2] - p1[2]) * t]);
      }
    }
    if (P.length > 1) S.push(P[P.length - 1]);
    // The path is only ever filled, and fill() closes every subpath itself. An explicit closePath() here makes
    // Path2D building quadratic in the point count (HARDWARE.md HW-01: 13-195 ms per signature, 0.3-3 ms without).
    for (i = 0; i < S.length; i++) {
      var s = S[i];
      path.moveTo(s[0] + s[2], s[1]);
      path.arc(s[0], s[1], s[2], 0, Math.PI * 2, false);
      if (i === 0) continue;
      var a = S[i - 1], dx = s[0] - a[0], dy = s[1] - a[1], d = Math.hypot(dx, dy);
      if (d < 1e-6) continue;
      var nx = -dy / d, ny = dx / d;
      var A = [a[0] + nx * a[2], a[1] + ny * a[2]], B = [s[0] + nx * s[2], s[1] + ny * s[2]];
      var C2 = [s[0] - nx * s[2], s[1] - ny * s[2]], D = [a[0] - nx * a[2], a[1] - ny * a[2]];
      var area = (A[0] * B[1] - B[0] * A[1]) + (B[0] * C2[1] - C2[0] * B[1]) + (C2[0] * D[1] - D[0] * C2[1]) + (D[0] * A[1] - A[0] * D[1]);
      var quad = area >= 0 ? [A, B, C2, D] : [A, D, C2, B];
      path.moveTo(quad[0][0], quad[0][1]);
      path.lineTo(quad[1][0], quad[1][1]);
      path.lineTo(quad[2][0], quad[2][1]);
      path.lineTo(quad[3][0], quad[3][1]);
    }
  }
  function pathFor(strokes, box) {
    var path = new Path2D();
    (strokes || []).forEach(function (s) { addStroke(path, s.pts || s, box); });
    return path;
  }
  function inkShadow(color) {
    // Light ink lifts off a dark page; dark ink sits on a light page with only a faint print softness.
    return U.luminance(color) > 0.45 ? 'rgba(0, 4, 14, 0.55)' : 'rgba(0, 0, 0, 0.12)';
  }
  function drawInk(ctx, strokes, box, opts) {
    opts = opts || {};
    if (!strokes || !strokes.length) return;
    var path = pathFor(strokes, box), color = opts.color || '#14264A';
    ctx.save();
    ctx.fillStyle = color;
    if (opts.shadow !== false) {
      var light = U.luminance(color) > 0.45;
      ctx.shadowColor = opts.shadowColor || inkShadow(color);
      ctx.shadowBlur = Math.max(light ? 1.5 : 0.6, box.h * (light ? 0.035 : 0.008));
      ctx.shadowOffsetY = Math.max(0.3, box.h * (light ? 0.006 : 0.002));
    }
    ctx.fill(path, 'nonzero');
    ctx.restore();
  }
  function inkBounds(strokes, aspect) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, empty: true };
    (strokes || []).forEach(function (s) {
      (s.pts || s).forEach(function (p) {
        var ry = p[2] / 2, rx = ry / aspect;
        b.x0 = Math.min(b.x0, p[0] - rx); b.x1 = Math.max(b.x1, p[0] + rx);
        b.y0 = Math.min(b.y0, p[1] - ry); b.y1 = Math.max(b.y1, p[1] + ry);
        b.empty = false;
      });
    });
    return b;
  }
  // Transparent canvas of one autograph (original geometry), cropped to the ink.
  function inkCanvas(strokes, aspect, heightPx, color) {
    var b = inkBounds(strokes, aspect);
    if (b.empty) return null;
    var h = heightPx, w = Math.round(h * aspect), pad = 0.04;
    var cx0 = Math.max(0, b.x0 - pad / aspect), cx1 = Math.min(1, b.x1 + pad / aspect);
    var cy0 = Math.max(0, b.y0 - pad), cy1 = Math.min(1, b.y1 + pad);
    var c = SS.canvas(Math.max(8, Math.round((cx1 - cx0) * w)), Math.max(8, Math.round((cy1 - cy0) * h)));
    drawInk(c.getContext('2d'), strokes, { x: -cx0 * w, y: -cy0 * h, w: w, h: h }, { color: color || '#111111', shadow: false });
    return c;
  }
  SS.ink = { BASE: BASE, Capture: Capture, draw: drawInk, bounds: inkBounds, pathFor: pathFor, canvas: inkCanvas };

  /* ---------------------------------------------------------------- document pages */
  var C = SS.compose = {};
  C.contain = function (area, aspect) {
    var h = area.h, w = h * aspect;
    if (w > area.w) { w = area.w; h = w / aspect; }
    return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w: w, h: h };
  };
  C.cover = function (area, aspect) {
    var h = area.h, w = h * aspect;
    if (w < area.w) { w = area.w; h = w / aspect; }
    return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w: w, h: h };
  };
  C.layerRect = function (layer, rect) {
    return { x: rect.x + layer.x * rect.w, y: rect.y + layer.y * rect.h, w: layer.w * rect.w, h: layer.h * rect.h };
  };
  // Type sizes are a fraction of the page's shorter side, so a design keeps its proportions at any size.
  C.unit = function (rect) { return Math.min(rect.w, rect.h); };

  function drawImageLayer(ctx, layer, rect, img) {
    var r = C.layerRect(layer, rect);
    if (layer.mediaId && readyPic(img)) seenMedia[layer.mediaId] = img;     // the field ink measures the page with it (C.pageLuma)
    if (!img || r.w <= 0 || r.h <= 0) return;
    ctx.save();
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    var a = img.width / img.height, d;
    if (layer.fit === 'stretch') d = r;
    else if (layer.fit === 'contain') d = C.contain(r, a);
    else {
      // cover, with an optional focal point (fx, fy in 0..1 of the image) for the crop
      d = C.cover(r, a);
      var fx = layer.fx == null ? 0.5 : layer.fx, fy = layer.fy == null ? 0.5 : layer.fy;
      d.x = U.clamp(r.x + r.w / 2 - d.w * fx, r.x + r.w - d.w, r.x);
      d.y = U.clamp(r.y + r.h / 2 - d.h * fy, r.y + r.h - d.h, r.y);
    }
    ctx.drawImage(img, d.x, d.y, d.w, d.h);
    ctx.restore();
  }

  function fontOf(layer) { return (!mirrored[layer.font] && SS.FONTS[layer.font]) || SS.FONTS.sans; }
  // Wraps text into lines of at most maxW (explicit line breaks are kept).
  function textLines(ctx, text, maxW) {
    var out = [];
    String(text || '').split(/\n/).forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), cur = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        var t = cur ? cur + ' ' + w : w;
        if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
      });
      out.push(cur);
    });
    return out;
  }

  /* ---- template text (SIGN-TEMPLATES.md §2): project fonts, shrink to fit, vertical alignment, justify, trailing
     tracking, gradient fill, offset shadow and signer tokens. Only a layer that carries one of these keys takes this
     path (needsExtended); every other layer goes through the code below it, unchanged, so existing records draw
     bit-for-bit as before. Without any of the new keys this path also reproduces that drawing exactly. */
  var HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  var SIGNER_TOKEN = /\{signer\.[A-Za-z0-9_-]{1,80}\.(?:name|title|org)\}/;
  var SIGNER_TOKENS = /\{signer\.([A-Za-z0-9_-]{1,80})\.(name|title|org|status|no)\}/g;
  var ALIGNS = ['left', 'center', 'right'];
  function gradientOf(g) {
    if (!g || typeof g !== 'object' || g.type !== 'linear' || !Array.isArray(g.stops) || g.stops.length < 2 || g.stops.length > 16) return null;
    var stops = [];
    for (var i = 0; i < g.stops.length; i++) {
      var s = g.stops[i];
      if (!s || typeof s.color !== 'string' || !HEX_RE.test(s.color) || typeof s.at !== 'number' || !isFinite(s.at)) return null;
      stops.push({ at: U.clamp(s.at, 0, 1), color: s.color, i: i });
    }
    stops.sort(function (a, b) { return a.at - b.at || a.i - b.i; });
    var angle = g.angle == null ? 180 : +g.angle;
    if (!isFinite(angle)) return null;
    return { type: 'linear', angle: angle, stops: stops.map(function (s) { return { at: s.at, color: s.color }; }), span: g.span === 'box' ? 'box' : 'text' };
  }
  function shadowOf(s) {
    if (!s || typeof s !== 'object') return null;
    function n(v, lo, hi) { v = +v; return isFinite(v) ? U.clamp(v, lo, hi) : 0; }
    return { x: n(s.x, -2, 2), y: n(s.y, -2, 2), blur: n(s.blur, 0, 2), color: typeof s.color === 'string' && HEX_RE.test(s.color) ? s.color : 'rgba(0,0,0,.35)' };
  }
  function needsExtended(state, layer) {
    return !!fontEntry(state, layer.font) || layer.fit === 'shrink' || layer.valign != null || layer.align === 'justify' ||
      layer.trimTracking === true || !!gradientOf(layer.gradient) || !!(layer.shadow && typeof layer.shadow === 'object') ||
      (layer.bind != null && typeof layer.text === 'string' && SIGNER_TOKEN.test(layer.text)) || !!typeOf(layer);
  }
  /* Canva's own type settings, as the converter measured them from the PDF's glyph origins: kerning:false (Canva sets
     most text unkerned), ligatures:false (no ligatures; a zero-width non-joiner between letters) and wordSpacing (em,
     extra space per word gap). They apply to every string the layer measures and draws. null when a layer has none. */
  var GRAPHEMES = null;
  function typeOf(layer) {
    var ws = typeof layer.wordSpacing === 'number' && isFinite(layer.wordSpacing) ? U.clamp(layer.wordSpacing, -0.5, 2) : 0;
    var kern = layer.kerning === false, lig = layer.ligatures === false;
    return kern || lig || ws ? { kern: kern, lig: lig, ws: ws } : null;
  }
  function typeKey(T) { return T ? (T.kern ? 'k' : '-') + (T.lig ? 'l' : '-') + T.ws : ''; }
  function shaped(T, s) {
    if (!T || !T.lig || !s) return s;
    if (GRAPHEMES === null) {
      try { GRAPHEMES = typeof Intl === 'object' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : false; } catch (e) { GRAPHEMES = false; }
    }
    // Between grapheme clusters, so an accent never parts from its letter (code points where Segmenter is missing).
    return (GRAPHEMES ? Array.from(GRAPHEMES.segment(s), function (g) { return g.segment; }) : Array.from(s)).join('\u200c');
  }
  // Kerning and word spacing for a font size of px on ctx; returns the values it replaced (see resetType).
  function setType(ctx, T, px) {
    var prev = { k: ctx.fontKerning, w: ctx.wordSpacing };
    if ('fontKerning' in ctx) ctx.fontKerning = T && T.kern ? 'none' : 'auto';
    if ('wordSpacing' in ctx) ctx.wordSpacing = (T && T.ws ? (T.ws * px).toFixed(2) : '0') + 'px';
    return prev;
  }
  function resetType(ctx, prev) {
    if (prev.k != null && 'fontKerning' in ctx) ctx.fontKerning = prev.k;
    if (prev.w != null && 'wordSpacing' in ctx) ctx.wordSpacing = prev.w;
  }
  // {signer.<id>.name|title|org}: that signatory's field ('' once the signatory is gone). Only in a layer with bind.
  function signerTokens(state, text) {
    return text.replace(SIGNER_TOKENS, function (_, id, k) {
      var s = state && state.signers && state.signers[id];
      // status: Signed, Signing now or Next as the ceremony goes (sign-scene-designs); no: their place in the order, 01, 02...
      if (k === 'status') return s ? ({ signed: 'Signed', signing: 'Signing now', next: 'Next' })[M.signerState(state, id)] || '' : '';
      if (k === 'no') { var at = s && state.order ? state.order.indexOf(id) : -1; return at >= 0 ? (at < 9 ? '0' : '') + (at + 1) : ''; }
      return s && typeof s[k] === 'string' ? s[k] : '';
    });
  }
  function layerText(state, layer) {
    var text = M.tokens(state, layer.text || '');
    if (layer.bind != null) text = signerTokens(state, text);
    if (layer.upper) text = text.toUpperCase();
    return text;
  }
  function fontString(F, size) { return (F.style === 'italic' ? 'italic ' : '') + F.weight + ' ' + size + 'px ' + F.family; }
  // textLines with a flag per line: true for the last line of its paragraph (justify leaves those ragged).
  function textLinesX(ctx, text, maxW, T) {
    var lines = [], last = [];
    String(text || '').split(/\n/).forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), cur = '';
      if (!words.length) { lines.push(''); last.push(true); return; }
      words.forEach(function (w) {
        var t = cur ? cur + ' ' + w : w;
        if (ctx.measureText(shaped(T, t)).width > maxW && cur) { lines.push(cur); last.push(false); cur = w; } else cur = t;
      });
      lines.push(cur); last.push(true);
    });
    return { lines: lines, last: last };
  }
  // Canvas adds letterSpacing after the last glyph too: a line's natural width leaves that trailing tracking out.
  function naturalWidth(ctx, line, spacingPx, T) { return line ? ctx.measureText(shaped(T, line)).width - spacingPx : 0; }

  /* Shrink to fit, solved once per text and box on a 1000 px reference, independent of the render size: the box is
     measured in short sides of the document, so screen, output, 300-dpi print and a Worker get the same size and the
     same line breaks. The largest size in [fitMin, size] whose lines all fit the width (and maxLines, and the box
     height with fitHeight) wins; 16 bisection steps. If even fitMin does not fit, fitMin is used and overflow is
     reported: text is never truncated, clipped or broken inside a word. LRU of 512 solutions. */
  var FIT_U0 = 1000, fitCache = typeof Map === 'function' ? new Map() : null, fitCtx = null;
  function fitSolve(text, F, layer, wU, hU) {
    var s0 = layer.size || 0.05, fm = layer.fitMin == null ? NaN : +layer.fitMin;
    var smin = Math.min(s0, isFinite(fm) && fm > 0 ? fm : 0.3 * s0);
    var maxLines = layer.maxLines >= 1 ? Math.floor(layer.maxLines) : 0, fitH = layer.fitHeight === true;
    var lhK = layer.lineHeight || 1.18, sp = layer.spacing || 0, T = typeOf(layer);
    var key = [text, F.family, F.weight, F.style, sp, s0, smin, wU, fitH ? hU : '-', lhK, maxLines || '-', fitH, layer.trimTracking === true, typeKey(T)].join('\u0001');
    var hit = fitCache && fitCache.get(key);
    if (hit) { fitCache.delete(key); fitCache.set(key, hit); return hit; }
    var ctx = fitCtx || (fitCtx = SS.canvas(4, 4).getContext('2d')), W = wU * FIT_U0;
    function at(sigma) {
      var px = sigma * FIT_U0, spx = 0;
      ctx.font = fontString(F, px);
      if ('letterSpacing' in ctx) { ctx.letterSpacing = (sp * px).toFixed(2) + 'px'; spx = parseFloat((sp * px).toFixed(2)); }
      setType(ctx, T, px);      // always explicit: this context is shared by every solve
      // Wrap on the same rule as the test below: a line's advance carries one trailing tracking (spx).
      var L = textLinesX(ctx, text, Math.max(px, W * (1 + 1e-4) + spx), T), ok = true;
      for (var i = 0; i < L.lines.length && ok; i++) if (naturalWidth(ctx, L.lines[i], spx, T) > W * (1 + 1e-4)) ok = false;
      if (maxLines && L.lines.length > maxLines) ok = false;
      if (fitH && Math.max(L.lines.length * lhK * px, px) > hU * FIT_U0 * (1 + 2e-3)) ok = false;
      L.ok = ok;
      return L;
    }
    var res, first = at(s0);
    if (first.ok) res = { sigma: s0, lines: first.lines, last: first.last, overflow: false };
    else {
      var low = at(smin);
      if (!low.ok) res = { sigma: smin, lines: low.lines, last: low.last, overflow: true };
      else {
        var a = smin, b = s0, keep = low;
        for (var k = 0; k < 16; k++) { var mid = (a + b) / 2, L = at(mid); if (L.ok) { a = mid; keep = L; } else b = mid; }
        res = { sigma: a, lines: keep.lines, last: keep.last, overflow: false };
      }
    }
    if (fitCache) { fitCache.set(key, res); if (fitCache.size > 512) fitCache.delete(fitCache.keys().next().value); }
    return res;
  }
  // The layer's box in short sides of the document (falls back to the render rect when the record has no doc). With
  // fit, an optional fitW (the designed frame's width, a page fraction) is the width names must fit, while the box
  // itself may run to the margins.
  function docUnits(state, layer, rect) {
    var d = state && state.doc, W = d && +d.w, H = d && +d.h;
    if (!(W > 0 && H > 0)) { W = rect.w; H = rect.h; }
    var m = Math.min(W, H), fw = typeof layer.fitW === 'number' && layer.fitW > 0 && layer.fitW <= 3 ? layer.fitW : +layer.w || 0;
    return { wU: fw * W / m, hU: (+layer.h || 0) * H / m };
  }
  function textLayoutX(ctx, state, layer, rect) {
    var unit = C.unit(rect), F = resolveFont(state, layer.font, layer.weight, layer.italic), text = layerText(state, layer);
    var S = Math.max(1, (layer.size || 0.05) * unit), size = S, fitted = layer.size || 0.05, overflow = false, L = null;
    var box = C.layerRect(layer, rect);
    if (layer.fit === 'shrink') {
      var du = docUnits(state, layer, rect), sol = fitSolve(text, F, layer, du.wU, du.hU);
      fitted = sol.sigma; overflow = sol.overflow; size = Math.max(1, sol.sigma * unit);
      L = { lines: sol.lines.slice(), last: sol.last.slice() };
    }
    ctx.font = fontString(F, size);
    var spx = 0, T = typeOf(layer);
    if ('letterSpacing' in ctx) { ctx.letterSpacing = ((layer.spacing || 0) * size).toFixed(2) + 'px'; spx = parseFloat(((layer.spacing || 0) * size).toFixed(2)); }
    // Kerning and word spacing only while measuring here: the caller's context gets its own values back (drawing sets
    // them again inside its save/restore), so they never leak into a later layer laid out on the same context.
    var prevType = T ? setType(ctx, T, size) : null;
    if (!L) L = textLinesX(ctx, text, Math.max(size, box.w), T);
    var widths = L.lines.map(function (line) { return naturalWidth(ctx, line, spx, T); });
    if (prevType) resetType(ctx, prevType);
    var lh = size * (layer.lineHeight || 1.18), n = L.lines.length, Hb = Math.max(lh * n, size), top = box.y;
    if (layer.valign === 'middle') top = box.y + (box.h - Hb) / 2;
    else if (layer.valign === 'bottom') top = box.y + box.h - Hb;
    else if (layer.valign === 'baseline') top = box.y + 0.92 * (S - size);
    var align = layer.align === 'justify' ? 'justify' : ALIGNS.indexOf(layer.align) >= 0 ? layer.align : 'center';
    var out = { size: size, lines: L.lines, lineHeight: lh, box: { x: box.x, y: top, w: box.w, h: Hb },
      font: { key: F.key, label: F.label, family: F.family, weight: F.weight, style: F.style, project: F.project, ready: F.ready },
      baseline0: top + 0.92 * size, overflow: overflow, fitted: fitted, align: align,
      alignLast: ALIGNS.indexOf(layer.alignLast) >= 0 ? layer.alignLast : 'left', last: L.last,
      widths: widths, spacing: spx, trim: layer.trimTracking === true ? spx : 0 };
    // For a DOM editor: CSS font-kerning, word-spacing (px) and font-variant-ligatures to match.
    if (T) out.type = { kerning: !T.kern, ligatures: !T.lig, wordSpacing: T.ws ? parseFloat((T.ws * size).toFixed(2)) : 0 };
    return out;
  }
  function drawTextLayerX(ctx, state, layer, rect) {
    ctx.save();
    var L = textLayoutX(ctx, state, layer, rect), b = L.box, Wl = Math.max(L.size, b.w), T = typeOf(layer);
    if (T) setType(ctx, T, L.size);
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    ctx.textBaseline = 'alphabetic';
    // Where each line goes: justified lines span Wl word by word; others align (last lines by alignLast), and with
    // trimTracking centred and right-aligned lines move by the trailing tracking so the ink sits where designed.
    var placed = L.lines.map(function (line, i) {
      var words = line.split(' '), just = L.align === 'justify' && !L.last[i] && words.length >= 2;
      var a = just ? 'justify' : L.align === 'justify' ? L.alignLast : L.align;
      var x = a === 'left' || a === 'justify' ? b.x : a === 'right' ? b.x + b.w + L.trim : b.x + b.w / 2 + L.trim / 2;
      var adv = line ? ctx.measureText(shaped(T, line)).width : 0;
      var x0 = a === 'left' || a === 'justify' ? x : a === 'right' ? x - adv : x - adv / 2;
      return { line: line, words: words, a: a, x: x, x0: x0, x1: just ? b.x + Wl : x0 + L.widths[i], w: L.widths[i], y: b.y + L.size * 0.92 + i * L.lineHeight };
    });
    var fill = layer.color || '#1B2333', g = gradientOf(layer.gradient);
    if (g) {
      // One gradient across all lines (Canva's per-element fill), CSS angle semantics, end stops pad.
      var B = null;
      if (g.span === 'box') B = { x: b.x, y: b.y, w: Wl, h: b.h };
      else {
        var gx0 = Infinity, gx1 = -Infinity;
        placed.forEach(function (p) { if (p.line) { gx0 = Math.min(gx0, p.x0); gx1 = Math.max(gx1, p.x1); } });
        if (gx1 > gx0) B = { x: gx0, y: b.y, w: gx1 - gx0, h: b.h };
      }
      if (B) {
        var th = g.angle * Math.PI / 180, dx = Math.sin(th), dy = -Math.cos(th), len = Math.abs(B.w * dx) + Math.abs(B.h * dy);
        var cx = B.x + B.w / 2, cy = B.y + B.h / 2;
        if (len > 0) {
          var lg = ctx.createLinearGradient(cx - dx * len / 2, cy - dy * len / 2, cx + dx * len / 2, cy + dy * len / 2);
          g.stops.forEach(function (s) { lg.addColorStop(s.at, s.color); });
          fill = lg;
        }
      }
    }
    ctx.fillStyle = fill;
    var sh = shadowOf(layer.shadow);
    if (sh) {
      // Canvas shadows are in device pixels and ignore the transform, but screens draw the page scaled (zoom, screen
      // density): map the offset through the current matrix and scale the blur, so every view matches the print.
      var sx = sh.x * L.size, sy = sh.y * L.size, sb = sh.blur * L.size, tm = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
      if (tm) { var tx = tm.a * sx + tm.c * sy, ty = tm.b * sx + tm.d * sy; sx = tx; sy = ty; sb *= Math.sqrt(Math.abs(tm.a * tm.d - tm.b * tm.c)); }
      ctx.shadowColor = sh.color; ctx.shadowOffsetX = sx; ctx.shadowOffsetY = sy; ctx.shadowBlur = sb;
    }
    else if (layer.shadow) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = L.size * 0.18; ctx.shadowOffsetY = L.size * 0.04; }
    placed.forEach(function (p) {
      if (p.a !== 'justify') { ctx.textAlign = p.a; ctx.fillText(shaped(T, p.line), p.x, p.y); return; }
      // Word by word keeps each word's kerning; with no extra space a word lands where the whole line would.
      var extra = Math.max(0, (Wl - p.w) / (p.words.length - 1));
      ctx.textAlign = 'left';
      p.words.forEach(function (w, k) {
        var off = k ? ctx.measureText(shaped(T, p.words.slice(0, k).join(' ') + ' ')).width : 0;
        ctx.fillText(shaped(T, w), b.x + off + k * extra, p.y);
      });
    });
    ctx.restore();
  }

  C.textLayout = function (ctx, state, layer, rect) {
    if (needsExtended(state, layer)) return textLayoutX(ctx, state, layer, rect);
    var unit = C.unit(rect), f = fontOf(layer);
    var size = Math.max(1, (layer.size || 0.05) * unit);
    var weight = layer.weight || f.weight;
    var text = M.tokens(state, layer.text || '');
    if (layer.upper) text = text.toUpperCase();
    ctx.font = (layer.italic ? 'italic ' : '') + weight + ' ' + size + 'px ' + f.family;
    if ('letterSpacing' in ctx) ctx.letterSpacing = ((layer.spacing || 0) * size).toFixed(2) + 'px';
    var box = C.layerRect(layer, rect);
    var lines = textLines(ctx, text, Math.max(size, box.w));
    var lh = size * (layer.lineHeight || 1.18);
    return { size: size, lines: lines, lineHeight: lh, box: { x: box.x, y: box.y, w: box.w, h: Math.max(lh * lines.length, size) } };
  };
  function drawTextLayer(ctx, state, layer, rect) {
    if (needsExtended(state, layer)) return drawTextLayerX(ctx, state, layer, rect);
    ctx.save();
    var L = C.textLayout(ctx, state, layer, rect), b = L.box;
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    ctx.fillStyle = layer.color || '#1B2333';
    ctx.textBaseline = 'alphabetic';
    var align = layer.align || 'center';
    ctx.textAlign = align;
    var x = align === 'left' ? b.x : align === 'right' ? b.x + b.w : b.x + b.w / 2;
    if (layer.shadow) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = L.size * 0.18; ctx.shadowOffsetY = L.size * 0.04; }
    L.lines.forEach(function (line, i) { ctx.fillText(line, x, b.y + L.size * 0.92 + i * L.lineHeight); });
    ctx.restore();
  }
  function drawShapeLayer(ctx, layer, rect) {
    var r = C.layerRect(layer, rect), unit = C.unit(rect);
    ctx.save();
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    ctx.beginPath();
    if (layer.shape === 'ellipse') ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.abs(r.w / 2), Math.abs(r.h / 2), 0, 0, Math.PI * 2);
    else if (layer.shape === 'line') { ctx.moveTo(r.x, r.y + r.h / 2); ctx.lineTo(r.x + r.w, r.y + r.h / 2); }
    else if (ctx.roundRect && layer.radius) ctx.roundRect(r.x, r.y, r.w, r.h, layer.radius * unit);
    else ctx.rect(r.x, r.y, r.w, r.h);
    if (layer.fill && layer.shape !== 'line') { ctx.fillStyle = layer.fill; ctx.fill(); }
    if (layer.stroke && (layer.strokeWidth || layer.shape === 'line')) {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = Math.max(0.5, (layer.strokeWidth || 0.003) * unit);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* One scene layer in rect (the output), rotated about its centre. img: the loaded image for an image layer. */
  // Scene sources may carry a soft shadow {x, y, blur, color} (x, y, blur: fractions of the output's short side) and
  // a fill gradient {type: 'linear', angle, stops} or {type: 'radial', cx, cy, r, stops}. Page layers are unchanged.
  function sceneShadow(s, unit) {
    if (!s || typeof s !== 'object') return null;
    var n = function (v, d) { v = +v; return isFinite(v) ? v : d; };
    return { x: n(s.x, 0) * unit, y: n(s.y, 0.008) * unit, blur: Math.max(0, n(s.blur, 0.03)) * unit, color: typeof s.color === 'string' ? s.color : 'rgba(0,0,0,.45)' };
  }
  function withShadow(ctx, sh) { ctx.shadowColor = sh.color; ctx.shadowOffsetX = sh.x; ctx.shadowOffsetY = sh.y; ctx.shadowBlur = sh.blur; }
  // Grain (grain: 0..1 on a scene shape): one fixed noise tile of light and dark specks, the same on the output, the
  // monitors and thumbnails, so a dark field has texture on an LED wall instead of reading as a dead panel.
  var GRAIN = null;
  function grainTile() {
    if (GRAIN !== null) return GRAIN;
    var n = 160, c = SS.canvas(n, n), g = c && c.getContext('2d');
    if (!g || !g.createImageData) return (GRAIN = false);
    var im = g.createImageData(n, n), d = im.data, s = 0x2F6B3C1D;
    for (var i = 0; i < n * n; i++) {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;            // xorshift32
      var v = ((s >>> 0) % 4096) / 4096 - 0.5, k = i * 4, c8 = v > 0 ? 255 : 0;
      d[k] = d[k + 1] = d[k + 2] = c8; d[k + 3] = Math.round(Math.abs(v) * 2 * 255);
    }
    g.putImageData(im, 0, 0);
    return (GRAIN = c);
  }
  function grainOver(ctx, layer, r) {
    var a = U.clamp(+layer.grain || 0, 0, 1), tile = a > 0 ? grainTile() : null;
    if (!tile) return;
    ctx.save(); ctx.clip(); ctx.globalAlpha *= a; ctx.fillStyle = ctx.createPattern(tile, 'repeat'); ctx.fillRect(r.x, r.y, r.w, r.h); ctx.restore();
  }
  function sceneFill(ctx, layer, r) {
    var g = layer.gradient;
    if (g && g.type === 'radial' && Array.isArray(g.stops) && g.stops.length >= 2) {
      var cx = r.x + (g.cx == null ? 0.5 : +g.cx) * r.w, cy = r.y + (g.cy == null ? 0.5 : +g.cy) * r.h;
      var rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, (g.r == null ? 0.75 : +g.r) * Math.max(r.w, r.h)));
      g.stops.forEach(function (s) { if (s && typeof s.color === 'string') rg.addColorStop(U.clamp(+s.at || 0, 0, 1), s.color); });
      return rg;
    }
    var lin = gradientOf(g);
    if (lin) {
      var th = lin.angle * Math.PI / 180, dx = Math.sin(th), dy = -Math.cos(th), len = Math.abs(r.w * dx) + Math.abs(r.h * dy);
      var mx = r.x + r.w / 2, my = r.y + r.h / 2;
      var lg = ctx.createLinearGradient(mx - dx * len / 2, my - dy * len / 2, mx + dx * len / 2, my + dy * len / 2);
      lin.stops.forEach(function (s) { lg.addColorStop(s.at, s.color); });
      return lg;
    }
    return layer.fill || null;
  }
  function drawSceneShape(ctx, layer, rect) {
    if (!layer.gradient && !layer.shadow && !(+layer.grain > 0)) { drawShapeLayer(ctx, layer, rect); return; }
    var r = C.layerRect(layer, rect), unit = C.unit(rect), sh = sceneShadow(layer.shadow, unit);
    ctx.save();
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    ctx.beginPath();
    if (layer.shape === 'ellipse') ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.abs(r.w / 2), Math.abs(r.h / 2), 0, 0, Math.PI * 2);
    else if (layer.shape === 'line') { ctx.moveTo(r.x, r.y + r.h / 2); ctx.lineTo(r.x + r.w, r.y + r.h / 2); }
    else if (ctx.roundRect && layer.radius) ctx.roundRect(r.x, r.y, r.w, r.h, layer.radius * unit);
    else ctx.rect(r.x, r.y, r.w, r.h);
    var fill = layer.shape === 'line' ? null : sceneFill(ctx, layer, r);
    if (fill) { ctx.save(); if (sh) withShadow(ctx, sh); ctx.fillStyle = fill; ctx.fill(); ctx.restore(); grainOver(ctx, layer, r); }
    if (layer.stroke && (layer.strokeWidth || layer.shape === 'line')) {
      if (!fill && sh) withShadow(ctx, sh);
      ctx.strokeStyle = layer.gradient && layer.shape === 'line' ? sceneFill(ctx, layer, { x: r.x, y: r.y, w: r.w, h: Math.max(1, r.h) }) : layer.stroke;
      ctx.lineWidth = Math.max(0.5, (layer.strokeWidth || 0.003) * unit);
      ctx.stroke();
    }
    ctx.restore();
  }
  // An image with rounded corners and/or a shadow: fitted into its own canvas first, so the shadow follows its shape.
  function drawSceneImage(ctx, layer, rect, img) {
    var r = C.layerRect(layer, rect), unit = C.unit(rect);
    if (!img || r.w <= 0 || r.h <= 0) return;
    var rad = Math.max(0, +layer.radius || 0) * unit, sh = sceneShadow(layer.shadow, unit);
    if (!rad && !sh) { drawImageLayer(ctx, layer, rect, img); return; }
    var w = Math.max(1, Math.ceil(r.w)), h = Math.max(1, Math.ceil(r.h)), c = SS.canvas(w, h), g = c.getContext('2d');
    g.beginPath();
    if (g.roundRect && rad) g.roundRect(0, 0, w, h, rad); else g.rect(0, 0, w, h);
    g.clip();
    drawImageLayer(g, Object.assign({}, layer, { x: 0, y: 0, w: 1, h: 1, opacity: 1 }), { x: 0, y: 0, w: w, h: h }, img);
    ctx.save();
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    if (sh) withShadow(ctx, sh);
    ctx.drawImage(c, r.x, r.y, r.w, r.h);
    ctx.restore();
  }
  // Show-when: 'signing' only while a signatory signs, 'idle' only when nobody does (default: always).
  var SCENE_VALIGN = ['top', 'middle', 'bottom', 'baseline'];
  // The state a scene text source lays out with: shrink to fit sizes on the output (the record without its doc).
  C.sceneTextState = function (state, layer) { return layer && layer.fit === 'shrink' && state && state.doc ? Object.assign({}, state, { doc: null }) : state; };
  C.sceneLayerShown = function (state, layer) {
    if (!layer || layer.hidden) return false;
    // when 'signer:<id>:<state>' (sign-scene-designs): only while that signatory is signing, signed, next, waiting,
    // unsigned (not signed yet) or active (signing now, or next while nobody signs)
    var sw = typeof layer.when === 'string' && /^signer:([A-Za-z0-9_-]{1,80}):(signing|signed|next|waiting|unsigned|active)$/.exec(layer.when);
    if (sw) {
      var ss = M.signerState(state, sw[1]);
      if (sw[2] === 'unsigned') return ss !== 'signed' && ss !== '';
      if (sw[2] === 'active') return ss === 'signing' || (ss === 'next' && !(state && state.session));
      return ss === sw[2];
    }
    if (layer.when === 'signing') return !!(state && state.session);
    if (layer.when === 'idle') return !(state && state.session);
    return true;
  };
  /* Signature sources (sign-scene-designs-2026-11-22): one signatory's autograph in its own box at the box's size, so a
     scene design can make the signatures the picture. signer: a signatory id, 'current' (the one signing now, else the
     next), 'next' or 'last'. The autograph keeps its proportions inside the box, at the box's foot (valign 'bottom',
     default), middle or top; ink: the layer's own colour, else the signature's own ink. Nothing is drawn while the
     signatory has not signed: their live ink comes from renderSceneInk while they sign. */
  M.signerFor = function (state, key) {
    if (!state || !state.signers) return null;
    var sess = state.session;
    if (key === 'current') return (sess && state.signers[sess.signerId]) || M.nextUnsigned(state, null);
    if (key === 'next') return M.nextUnsigned(state, sess ? sess.signerId : null);
    if (key === 'last') return M.lastSigned(state);
    return state.signers[key] || null;
  };
  // A signatory's place in the ceremony: 'signed', 'signing' (now), 'next' (the one after whoever signs, or the first
  // still to sign), 'waiting', or '' when there is no such signatory.
  M.signerState = function (state, id) {
    var s = state && state.signers && state.signers[id];
    if (!s) return '';
    if (s.signature) return 'signed';
    var sess = state.session;
    if (sess && sess.signerId === id) return 'signing';
    var nx = M.nextUnsigned(state, sess ? sess.signerId : null);
    return nx && nx.id === id ? 'next' : 'waiting';
  };
  function sceneSigBox(layer, r, aspect) {
    var a = aspect > 0 ? aspect : 3, w = r.w, h = w / a;
    if (h > r.h) { h = r.h; w = h * a; }
    var k = layer.valign === 'top' ? 0 : layer.valign === 'middle' ? 0.5 : 1;
    return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) * k, w: w, h: h };
  }
  // caption 'name' or 'name-title': the source is one piece, the signature over a line with the name (and role) under
  // it, so a signatory is placed, sized and turned as one source; the ink then takes the part above the line.
  function sceneSigArea(layer, r) {
    return layer.caption && layer.caption !== 'none' ? { x: r.x, y: r.y, w: r.w, h: r.h * 0.66 } : r;
  }
  C.sceneSignatureBox = function (state, layer, rect, s) {
    var sig = s && s.signature;
    return sceneSigBox(layer, sceneSigArea(layer, C.layerRect(layer, rect)), (sig && sig.aspect) || (s && s.marker && s.marker.aspect) || 3);
  };
  function drawSceneSignature(ctx, state, layer, rect) {
    var s = M.signerFor(state, layer.signer);
    if (!s) return;
    var r = C.layerRect(layer, rect), a = layer.opacity == null ? 1 : layer.opacity;
    if (layer.caption && layer.caption !== 'none') {
      var col = M.validInk(layer.captionColor) || M.validInk(layer.ink) || '#FFFFFF', ly = r.y + r.h * 0.69, F = SS.FONTS[layer.captionFont] || SS.FONTS.elegant, nh = r.h * 0.12;
      ctx.save(); ctx.globalAlpha = a * 0.7; ctx.fillStyle = col; ctx.fillRect(r.x + r.w * 0.06, ly, r.w * 0.88, Math.max(1, r.h * 0.01)); ctx.restore();
      ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.font = Math.max(600, +F.weight || 400) + ' ' + nh.toFixed(1) + 'px ' + F.family;
      ctx.fillText(M.displayName(state, s), r.x + r.w / 2, ly + r.h * 0.035, r.w * 0.96);
      if (layer.caption === 'name-title' && s.title) {
        ctx.globalAlpha = a * 0.72; ctx.font = '500 ' + (nh * 0.72).toFixed(1) + 'px ' + SS.FONT;
        ctx.fillText(String(s.title), r.x + r.w / 2, ly + r.h * 0.035 + nh * 1.25, r.w * 0.96);
      }
      ctx.restore();
    }
    if (!s.signature) return;
    var sig = s.signature, box = C.sceneSignatureBox(state, layer, rect, s);
    var ink = M.validInk(layer.ink) || (M.inkOptions(state).ownInk && M.validInk(sig.ink)) || M.projectInk(state);
    ctx.save();
    ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
    drawInk(ctx, strokesOf(sig), box, { color: ink, shadow: layer.inkShadow === true });
    ctx.restore();
  }
  C.drawSceneLayer = function (ctx, state, layer, rect, img) {
    if (!layer || layer.hidden) return;
    var r = C.layerRect(layer, rect), rot = (+layer.rot || 0) * Math.PI / 180;
    ctx.save();
    if (rot) { var cx = r.x + r.w / 2, cy = r.y + r.h / 2; ctx.translate(cx, cy); ctx.rotate(rot); ctx.translate(-cx, -cy); }
    if (layer.type === 'image') drawSceneImage(ctx, layer, rect, img);
    else if (layer.type === 'text') {
      // Text sits in the middle of its box (or at its top, bottom or baseline with valign), so the box a user drags
      // is where the words are. Shrink to fit measures against the output, not the document.
      var ts = C.sceneTextState(state, layer);
      if (SCENE_VALIGN.indexOf(layer.valign) >= 0) drawTextLayer(ctx, ts, layer, rect);
      else {
        var lay = C.textLayout(ctx, ts, layer, rect), dy = (r.h - lay.box.h) / 2;
        drawTextLayer(ctx, ts, dy ? Object.assign({}, layer, { y: layer.y + dy / rect.h }) : layer, rect);
      }
    } else if (layer.type === 'shape') drawSceneShape(ctx, layer, rect);
    else if (layer.type === 'signature') drawSceneSignature(ctx, state, layer, rect);
    ctx.restore();
  };
  /* The scene's layers on its output (which: 'under' = behind the scene's content, otherwise in front). */
  C.renderSceneLayers = function (ctx, state, scene, rect, images, which) {
    var list = scene && scene.layers;
    if (!list || !list.length) return;
    var under = which === 'under';
    for (var i = 0; i < list.length; i++) {
      var l = list[i];
      if (!l || !C.sceneLayerShown(state, l) || !!l.under !== under) continue;
      C.drawSceneLayer(ctx, state, l, rect, l.type === 'image' && images ? images[l.mediaId] : null);
    }
  };
  // Media ids of a scene's image layers.
  C.sceneLayerMedia = function (scene) {
    return ((scene && scene.layers) || []).filter(function (l) { return l && l.type === 'image' && l.mediaId; }).map(function (l) { return l.mediaId; });
  };

  /* Frames: vector ornaments drawn at any size from the page rect. */
  function framePaths(ctx, kind, rect, color) {
    var u = C.unit(rect), x = rect.x, y = rect.y, w = rect.w, h = rect.h;
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineJoin = 'miter';
    function box(inset, width) { ctx.lineWidth = Math.max(0.5, width * u); ctx.strokeRect(x + inset * u, y + inset * u, w - 2 * inset * u, h - 2 * inset * u); }
    if (kind === 'classic') {
      box(0.035, 0.006); box(0.05, 0.0018);
      [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (c) {
        var cx = x + (c[0] ? w - 0.035 * u : 0.035 * u), cy = y + (c[1] ? h - 0.035 * u : 0.035 * u), s = 0.016 * u;
        ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
      });
    } else if (kind === 'gilded') {
      var g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, U.mix(color, '#FFFFFF', 0.35)); g.addColorStop(0.35, color); g.addColorStop(0.55, U.mix(color, '#FFF3C4', 0.5));
      g.addColorStop(0.75, U.mix(color, '#000000', 0.18)); g.addColorStop(1, U.mix(color, '#FFFFFF', 0.25));
      ctx.strokeStyle = g; ctx.fillStyle = g;
      box(0.03, 0.012); box(0.052, 0.0022); box(0.06, 0.0012);
      // corner flourishes
      [[0, 0, 1, 1], [1, 0, -1, 1], [0, 1, 1, -1], [1, 1, -1, -1]].forEach(function (c) {
        var ox = x + (c[0] ? w : 0) + c[2] * 0.06 * u, oy = y + (c[1] ? h : 0) + c[3] * 0.06 * u, s = 0.09 * u, sx = c[2], sy = c[3];
        ctx.lineWidth = Math.max(0.5, 0.0026 * u);
        ctx.beginPath();
        ctx.moveTo(ox, oy + sy * s);
        ctx.bezierCurveTo(ox + sx * s * 0.1, oy + sy * s * 0.45, ox + sx * s * 0.45, oy + sy * s * 0.1, ox + sx * s, oy);
        ctx.moveTo(ox + sx * s * 0.18, oy + sy * s * 0.72);
        ctx.bezierCurveTo(ox + sx * s * 0.3, oy + sy * s * 0.42, ox + sx * s * 0.42, oy + sy * s * 0.3, ox + sx * s * 0.72, oy + sy * s * 0.18);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(ox + sx * s * 0.22, oy + sy * s * 0.22, 0.008 * u, 0, Math.PI * 2); ctx.fill();
      });
    } else if (kind === 'guilloche') {
      // Interlaced sine bands around the edge, like the security border of a share certificate.
      var inset = 0.03 * u, band = 0.035 * u;
      ctx.lineWidth = Math.max(0.35, 0.0011 * u);
      ctx.globalAlpha = 0.85;
      var edges = [
        { x0: x + inset, y0: y + inset, x1: x + w - inset, y1: y + inset, nx: 0, ny: 1 },
        { x0: x + w - inset, y0: y + inset, x1: x + w - inset, y1: y + h - inset, nx: -1, ny: 0 },
        { x0: x + w - inset, y0: y + h - inset, x1: x + inset, y1: y + h - inset, nx: 0, ny: -1 },
        { x0: x + inset, y0: y + h - inset, x1: x + inset, y1: y + inset, nx: 1, ny: 0 }
      ];
      for (var k = 0; k < 6; k++) {
        ctx.beginPath();
        edges.forEach(function (e, ei) {
          var len = Math.hypot(e.x1 - e.x0, e.y1 - e.y0), steps = Math.max(40, Math.round(len / (0.0025 * u))), waves = Math.round(len / (0.03 * u));
          for (var i = 0; i <= steps; i++) {
            var t = i / steps, off = band * (0.5 + 0.5 * Math.sin(t * waves * Math.PI * 2 + k * Math.PI / 3));
            var px = e.x0 + (e.x1 - e.x0) * t + e.nx * off, py = e.y0 + (e.y1 - e.y0) * t + e.ny * off;
            if (i === 0 && ei === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
        });
        ctx.closePath();
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      box(0.03, 0.002); box(0.03 + 0.035 + 0.006, 0.002);
    } else if (kind === 'modern') {
      ctx.fillRect(x, y, Math.max(1, 0.035 * u), h);
      ctx.globalAlpha = 0.55; ctx.fillRect(x + 0.035 * u, y, Math.max(1, 0.006 * u), h);
      ctx.globalAlpha = 1; ctx.lineWidth = Math.max(0.5, 0.0016 * u);
      ctx.strokeRect(x + 0.07 * u, y + 0.04 * u, w - 0.11 * u, h - 0.08 * u);
    } else if (kind === 'deco') {
      box(0.03, 0.004); box(0.044, 0.0016);
      // stepped corners
      [[0, 0, 1, 1], [1, 0, -1, 1], [0, 1, 1, -1], [1, 1, -1, -1]].forEach(function (c) {
        var ox = x + (c[0] ? w : 0) + c[2] * 0.044 * u, oy = y + (c[1] ? h : 0) + c[3] * 0.044 * u;
        ctx.lineWidth = Math.max(0.5, 0.0016 * u);
        for (var i = 1; i <= 3; i++) {
          var s = 0.022 * u * i;
          ctx.beginPath(); ctx.moveTo(ox + c[2] * s, oy); ctx.lineTo(ox + c[2] * s, oy + c[3] * (0.075 * u - s * 0.5)); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ox, oy + c[3] * s); ctx.lineTo(ox + c[2] * (0.075 * u - s * 0.5), oy + c[3] * s); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(ox + c[2] * 0.012 * u, oy + c[3] * 0.012 * u);
        ctx.lineTo(ox + c[2] * 0.03 * u, oy + c[3] * 0.012 * u); ctx.lineTo(ox + c[2] * 0.012 * u, oy + c[3] * 0.03 * u); ctx.closePath(); ctx.fill();
      });
    }
    ctx.restore();
  }

  C.dimPage = function (ctx, rect, darkness) {
    if (!(darkness > 0)) return;
    var d = U.clamp(darkness, 0, 0.9);
    ctx.save();
    // Multiply by a white-to-deep-navy mix: dims like lowering the light while keeping the page's colour.
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgb(' + Math.round(255 - 249 * d) + ',' + Math.round(255 - 240 * d) + ',' + Math.round(255 - 222 * d) + ')';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
  };

  /* The designed page (background, layers, frame) into rect. assets: {mediaId: image}. */
  C.renderPage = function (ctx, state, page, rect, assets, opts) {
    opts = opts || {};
    // Text is fitted in the page's own size (sign-page-sizes-2026-11-22).
    if (page && page.id && state && state.doc && (page.size || state.doc.of)) state = M.pageState(state, page);
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
    ctx.fillStyle = page && page.bg || '#FFFFFF';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    if (page) {
      (page.layers || []).forEach(function (layer) {
        if (layer.hidden || layer.id === opts.skipLayer) return;
        if (layer.type === 'image') drawImageLayer(ctx, layer, rect, assets && assets[layer.mediaId]);
        else if (layer.type === 'text') drawTextLayer(ctx, state, layer, rect);
        else if (layer.type === 'shape') drawShapeLayer(ctx, layer, rect);
      });
      if (page.frame && page.frame !== 'none') framePaths(ctx, page.frame, rect, page.frameColor || '#B8913A');
    }
    C.dimPage(ctx, rect, opts.darkness == null ? state.settings.darkness : opts.darkness);
    ctx.restore();
  };

  /* ---------------------------------------------------------------- signature fields */
  C.boxRect = function (marker, rect, aspect) {
    var h = marker.h * rect.h, w = h * (aspect || marker.aspect);
    return { x: rect.x + marker.cx * rect.w - w / 2, y: rect.y + marker.cy * rect.h - h / 2, w: w, h: h };
  };
  // Keeps the whole field inside the page (with margin).
  C.clampMarker = function (m, pageAspect) {
    m.h = U.clamp(m.h, 0.025, 0.45);
    var bw = m.h * m.aspect / (pageAspect || 1.414), g = SS.MARGIN;
    if (bw > 1 - 2 * g) { m.h = m.h * (1 - 2 * g) / bw; bw = 1 - 2 * g; }
    m.cx = U.clamp(m.cx, g + bw / 2, 1 - g - bw / 2);
    m.cy = U.clamp(m.cy, g + m.h / 2, 1 - g - m.h / 2);
    return m;
  };

  /* ---------------------------------------------------------------- field ink: light on dark, dark on light
     Each field's ink follows the page under it. The page is drawn small (the same renderPage every screen uses, with
     the project's page darkness), the pixels under the field are read, and the ink that reads best there wins: the
     light ink (Ivory, or the project ink when that is light) or the dark ink (the project ink when that is dark, else
     near black). A field may be set by hand with signers[id].ink = 'light' | 'dark' (absent or 'auto' measures).
     The studio, the signing pad, the guest screen, the programme output and every export call C.fieldInk with the same
     record, so they all use the same colour. Contrast is the WCAG ratio; 3:1 is the floor for strokes this size. */
  var INK_LIGHT = '#FFF8EA', INK_DARK = '#16181D', LINE_LIGHT = '#F3EFE6', LINE_DARK = '#1B2333';
  var LUMA_H = 360, MIN_CONTRAST = 3;
  var seenMedia = Object.create(null);        // mediaId -> a decoded picture of it seen in this window (any size will do)
  var lumaCache = [];
  // A picture that can be drawn now: a decoded <img>, or a canvas / ImageBitmap with a size.
  function readyPic(img) {
    if (!img) return false;
    if (img.naturalWidth !== undefined) return img.complete !== false && img.naturalWidth > 0;
    return img.width > 0 && img.height > 0;
  }
  var SRGB = (function () {
    var t = new Float32Array(256);
    for (var i = 0; i < 256; i++) { var c = i / 255; t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    return t;
  })();
  function relLum(hex) {
    var h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h.slice(0, 6), 16) || 0;
    return 0.2126 * SRGB[(n >> 16) & 255] + 0.7152 * SRGB[(n >> 8) & 255] + 0.0722 * SRGB[n & 255];
  }
  function ratio(a, b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
  C.contrast = function (a, b) { return ratio(relLum(a), relLum(b)); };
  C.INK_MODES = ['auto', 'light', 'dark'];
  // The two inks: the project ink on the side it suits, Ivory or near black on the other.
  C.inkPair = function (state) {
    var own = state && state.settings && state.settings.ink || '#14264A', y = relLum(own);
    return { light: y >= 0.35 ? own : INK_LIGHT, dark: y <= 0.06 ? own : INK_DARK };
  };
  C.inkMode = function (s) { return s && (s.ink === 'light' || s.ink === 'dark') ? s.ink : 'auto'; };
  // The page as seen on screen and paper, as relative luminance, 360 px high. Cached while the page, the document
  // size, the darkness and the pictures available stay the same.
  C.pageLuma = function (state, pageId) {
    var page = M.page(state, pageId), pics = [];
    (page && page.layers || []).forEach(function (l) { if (l.type === 'image' && l.mediaId && !l.hidden) pics.push(l.mediaId + (seenMedia[l.mediaId] ? '+' : '-')); });
    var D = M.pageDoc(state, page), key = pageId + '|' + JSON.stringify(page || null) + '|' + D.w + 'x' + D.h + '|' + (+state.settings.darkness || 0) + '|' + pics.join(',');   // its own size (sign-page-sizes)
    for (var i = 0; i < lumaCache.length; i++) if (lumaCache[i].key === key) return lumaCache[i];
    var H = LUMA_H, W = Math.max(8, Math.round(H * D.w / D.h));
    var out = { key: key, w: W, h: H, y: null, bg: relLum(page && page.bg || '#FFFFFF'), fields: Object.create(null) };
    if (page) {
      try {
        var c = SS.canvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
        C.renderPage(g, state, page, { x: 0, y: 0, w: W, h: H }, seenMedia, {});
        var d = g.getImageData(0, 0, W, H).data, y = new Float32Array(W * H);
        for (var p = 0, q = 0; p < y.length; p++, q += 4) y[p] = 0.2126 * SRGB[d[q]] + 0.7152 * SRGB[d[q + 1]] + 0.0722 * SRGB[d[q + 2]];
        out.y = y;
      } catch (e) { /* a picture the browser will not let us read: the page colour decides */ }
    }
    lumaCache.unshift(out);
    if (lumaCache.length > 8) lumaCache.length = 8;
    return out;
  };
  /* The ink of one signatory's field: {mode, tone 'light'|'dark', auto (the measured tone), color, line (field line
     colour), contrast (ink against the mean of the area, x:1), legible (share of the area where the ink reaches 3:1),
     low (below that), measured (false when only the page colour was known)}. L: a C.pageLuma result to reuse. */
  C.fieldInk = function (state, s, L) {
    var pair = C.inkPair(state), mode = C.inkMode(s), m = s && s.marker;
    if (!m || !M.page(state, m.page)) {
      var t0 = mode === 'light' ? 'light' : 'dark';
      return { mode: mode, tone: t0, auto: 'dark', color: pair[t0], line: t0 === 'light' ? LINE_LIGHT : LINE_DARK, contrast: 0, legible: 0, low: false, measured: false };
    }
    L = L && L.key && L.key.indexOf(m.page + '|') === 0 ? L : C.pageLuma(state, m.page);
    var fk = [m.cx, m.cy, m.h, m.aspect, mode, pair.light, pair.dark].join('|');
    if (L.fields[fk]) return L.fields[fk];
    var yl = relLum(pair.light), yd = relLum(pair.dark), n = 0, okL = 0, okD = 0, sum = 0;
    if (L.y) {
      var b = C.boxRect(m, { x: 0, y: 0, w: L.w, h: L.h }, m.aspect);
      var x0 = U.clamp(Math.floor(b.x), 0, L.w - 1), x1 = U.clamp(Math.ceil(b.x + b.w), x0 + 1, L.w);
      var y0 = U.clamp(Math.floor(b.y), 0, L.h - 1), y1 = U.clamp(Math.ceil(b.y + b.h), y0 + 1, L.h);
      for (var yy = y0; yy < y1; yy++) {
        for (var xx = x0; xx < x1; xx++) {
          var v = L.y[yy * L.w + xx];
          n++; sum += v;
          if (ratio(yl, v) >= MIN_CONTRAST) okL++;
          if (ratio(yd, v) >= MIN_CONTRAST) okD++;
        }
      }
    }
    var mean = n ? sum / n : L.bg, cl = ratio(yl, mean), cd = ratio(yd, mean);
    var fl = n ? okL / n : (cl >= MIN_CONTRAST ? 1 : 0), fd = n ? okD / n : (cd >= MIN_CONTRAST ? 1 : 0);
    var auto = Math.abs(fl - fd) > 0.02 ? (fl > fd ? 'light' : 'dark') : (cl >= cd ? 'light' : 'dark');
    var tone = mode === 'auto' ? auto : mode, c = tone === 'light' ? cl : cd, f = tone === 'light' ? fl : fd;
    var res = { mode: mode, tone: tone, auto: auto, color: pair[tone], line: tone === 'light' ? LINE_LIGHT : LINE_DARK,
      contrast: Math.round(c * 10) / 10, legible: Math.round(f * 100) / 100, low: c < MIN_CONTRAST || f < 0.9, measured: !!L.y, area: mean };
    L.fields[fk] = res;
    return res;
  };

  function strokesOf(signature) { return signature && (signature.strokes || []) || []; }
  // A project font as caption font: {label, family, weight, project: true, snap(w)} - its family names the alias only
  // once every face has loaded, and snap() maps caption weights to real faces (no synthesised bold).
  C.captionFont = function (state) {
    var id = state && state.settings.captionFont;
    if (fontEntry(state, id)) return projectCaptionFont(state, id);
    return (!mirrored[id] && SS.FONTS[id]) || SS.FONTS.sans;
  };
  function captionText(ctx, font, weight, size, text, maxW) {
    if (font.snap) weight = font.snap(weight);
    ctx.font = weight + ' ' + size + 'px ' + font.family;
    if ('letterSpacing' in ctx) ctx.letterSpacing = (size * 0.03).toFixed(2) + 'px';
    var w = ctx.measureText(text).width;
    if (w > maxW) { size = size * maxW / w; ctx.font = weight + ' ' + size + 'px ' + font.family; w = ctx.measureText(text).width; }
    return { size: size, w: w };
  }
  // Floating caption: restrained name (and optional title) under the ink, kept inside the page.
  C.drawCaption = function (ctx, caption, inkPx, rect, opts) {
    if (!caption) return;
    var color = opts.ink, font = opts.font || SS.FONTS.sans, unit = C.unit(rect);
    var nameSize = unit * 0.026, titleSize = unit * 0.0185, gap = unit * 0.012, margin = rect.w * SS.MARGIN;
    var title = opts.titles === false ? '' : caption.title;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (U.luminance(color) > 0.45) { ctx.shadowColor = 'rgba(0, 4, 14, 0.6)'; ctx.shadowBlur = Math.max(1, nameSize * 0.25); }
    var maxW = rect.w * 0.46;
    var n = captionText(ctx, font, font.weight, nameSize, caption.name, maxW);
    var t = title ? captionText(ctx, font, Math.max(400, font.weight - 100), titleSize, title, maxW) : { size: 0, w: 0 };
    var blockH = n.size * 1.05 + (title ? t.size * 1.45 : 0);
    var half = Math.max(n.w, t.w) / 2;
    var cx = U.clamp(inkPx.x + inkPx.w / 2, rect.x + margin + half, rect.x + rect.w - margin - half);
    var top = inkPx.y + inkPx.h + gap;
    if (top + blockH > rect.y + rect.h - margin) top = inkPx.y - gap - blockH;
    ctx.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
    ctx.fillStyle = color;
    captionText(ctx, font, font.weight, n.size, caption.name, maxW);
    ctx.fillText(caption.name, cx, top + n.size * 0.95);
    if (title) { ctx.globalAlpha *= 0.82; captionText(ctx, font, Math.max(400, font.weight - 100), t.size, title, maxW); ctx.fillText(title, cx, top + n.size * 1.05 + t.size * 1.2); }
    ctx.restore();
  };
  // Certificate field: a fine signature line with the printed name and title beneath it (shown before and
  // after signing, including default signatory labels when no custom name has been typed yet).
  C.drawFieldLine = function (ctx, state, s, box, rect, opts) {
    var unit = C.unit(rect), color = opts.lineColor || '#1B2333', font = C.captionFont(state);
    var y = box.y + box.h * 0.86;
    var active = !!(state && state.session && s && state.session.signerId === s.id && !s.signature);
    ctx.save();
    ctx.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
    if (active) {
      var r = Math.min(box.h * 0.12, 10);
      ctx.save();
      ctx.fillStyle = U.luminance(color) > 0.5 ? 'rgba(212, 175, 55, 0.14)' : 'rgba(212, 175, 55, 0.10)';
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = Math.max(1, unit * 0.002);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, r); else ctx.rect(box.x, box.y, box.w, box.h);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = active ? '#D4AF37' : color;
    ctx.lineWidth = Math.max(0.75, unit * (active ? 0.002 : 0.0014));
    ctx.beginPath(); ctx.moveTo(box.x + box.w * 0.04, y); ctx.lineTo(box.x + box.w * 0.96, y); ctx.stroke();
    if (s && !s.signature) {
      ctx.save();
      ctx.fillStyle = active ? '#D4AF37' : color;
      ctx.globalAlpha *= active ? 0.9 : 0.45;
      ctx.font = '600 ' + Math.max(7, unit * 0.018) + 'px ' + SS.FONT;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText('\u00D7', box.x + box.w * 0.045, y - unit * 0.005);
      ctx.restore();
    }
    var cap = M.caption(s);
    if (!cap && s && !s.placeholder) {
      cap = {
        name: M.displayName(state, s),
        title: [s.title, s.org].filter(function (x) { return x && x.trim(); }).map(function (x) { return x.trim(); }).join(', ')
      };
    }
    var captions = M.pageLook(state, s.marker && s.marker.page).captions;
    if (cap && captions !== 'none') {
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      var n = captionText(ctx, font, font.weight, unit * 0.022, cap.name, box.w * 1.1);
      ctx.fillText(cap.name, box.x + box.w / 2, y + unit * 0.006 + n.size);
      if (cap.title && captions === 'titles') {
        ctx.globalAlpha *= 0.75;
        var t = captionText(ctx, font, Math.max(400, font.weight - 100), unit * 0.016, cap.title, box.w * 1.2);
        ctx.fillText(cap.title, box.x + box.w / 2, y + unit * 0.006 + n.size * 1.25 + t.size);
      }
    }
    ctx.restore();
  };
  C.drawPlaceholder = function (ctx, state, s, box, rect, ink) {
    var unit = C.unit(rect), r = Math.min(box.h * 0.12, 14);
    ctx.save();
    ctx.strokeStyle = ink; ctx.globalAlpha = 0.6;
    ctx.lineWidth = Math.max(1, unit * 0.0016);
    ctx.setLineDash([unit * 0.008, unit * 0.006]);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, r); else ctx.rect(box.x, box.y, box.w, box.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ink; ctx.textAlign = 'center';
    ctx.font = '600 ' + (unit * 0.02) + 'px ' + SS.FONT;
    ctx.fillText('Awaiting signature', box.x + box.w / 2, box.y + box.h / 2);
    ctx.globalAlpha = 0.5;
    ctx.font = '500 ' + (unit * 0.016) + 'px ' + SS.FONT;
    ctx.fillText(M.displayName(state, s), box.x + box.w / 2, box.y + box.h / 2 + unit * 0.028);
    ctx.restore();
  };
  /* Signature fields and autographs of pageId inside the page rect.
     opts: confirmed (true), session (false), live (store.liveStrokes), placeholders (false), captions, ink,
           skip (signer id to leave out), captionAlpha {id: 0..1}, lines (certificate field lines; default by setting) */
  /* The signing in progress of signatory s in box: the strokes saved so far in the session's ink and the live ones in
     the ink each was sent with (signatory-ink-2026-11-14). force: one colour for all (a layer's own ink, an outline). */
  C.drawSessionInk = function (ctx, state, s, box, live, force) {
    var sess = state.session;
    if (!sess || !s || sess.signerId !== s.id) return;
    var groups = {}, order = [], base = force || M.sessionInk(state, s);
    function add(color, stroke) { if (!groups[color]) { groups[color] = []; order.push(color); } groups[color].push(stroke); }
    (sess.strokes || []).forEach(function (k) { add(base, k); });
    live = live || {};
    Object.keys(live).forEach(function (sid) { var e = live[sid]; if (e.signerId === s.id && e.pts.length) add(force || (M.inkOptions(state).signerInk && M.validInk(e.ink)) || base, { pts: e.pts }); });
    order.forEach(function (c) { drawInk(ctx, groups[c], box, { color: c }); });
  };
  C.drawAutographs = function (ctx, state, pageId, rect, opts) {
    opts = opts || {};
    var font = C.captionFont(state), look = M.pageLook(state, pageId);
    var lines = opts.lines == null ? look.fieldStyle === 'line' : opts.lines;
    var captions = opts.captions == null ? look.captions !== 'none' : opts.captions;
    var L = C.pageLuma(state, pageId);
    M.fieldsOn(state, pageId).forEach(function (s) {          // every signatory with a place here (sign-guest-onair)
      if (s.id === opts.skip) return;
      // Each field's own ink and line colour (light on a dark part of the page, dark on a light part).
      var fi = C.fieldInk(state, s, L), ink = opts.ink || fi.color, lineColor = fi.line;
      var sig = s.signature, box = C.boxRect(s.marker, rect, sig && sig.aspect);
      if (lines) C.drawFieldLine(ctx, state, s, C.boxRect(s.marker, rect), rect, { lineColor: lineColor, alpha: opts.captionAlpha && opts.captionAlpha[s.id] });
      if (sig && opts.confirmed !== false) {
        // Each signature in its own ink (signature.ink, else its field's own ink); a caller's ink (a layer's own ink, an
        // outline) still wins. The floating caption takes the signature's ink, so it reads where the ink reads.
        var own = opts.ink || (M.inkOptions(state).ownInk && M.validInk(sig.ink)) || fi.color;
        drawInk(ctx, strokesOf(sig), box, { color: own });
        if (captions && !lines) {
          var b = inkBounds(strokesOf(sig), sig.aspect || s.marker.aspect);
          var inkPx = b.empty ? box : { x: box.x + b.x0 * box.w, y: box.y + b.y0 * box.h, w: (b.x1 - b.x0) * box.w, h: (b.y1 - b.y0) * box.h };
          C.drawCaption(ctx, M.caption(s), inkPx, rect, { ink: own, titles: look.captions === 'titles', alpha: opts.captionAlpha && opts.captionAlpha[s.id], font: font });
        }
      } else if (!sig && opts.session && state.session && state.session.signerId === s.id) {
        C.drawSessionInk(ctx, state, s, C.boxRect(s.marker, rect), opts.live, opts.ink);
      } else if (!sig && opts.placeholders) {
        C.drawPlaceholder(ctx, state, s, C.boxRect(s.marker, rect), rect, ink);
      }
    });
  };

  // The finished document page with confirmed autographs (exports, previews, review).
  C.renderSigned = function (ctx, state, pageId, rect, assets, opts) {
    opts = opts || {};
    C.renderPage(ctx, state, M.page(state, pageId), rect, assets, opts);
    C.drawAutographs(ctx, state, pageId, rect, { confirmed: true, placeholders: !!opts.placeholders, skip: opts.skip, captionAlpha: opts.captionAlpha });
  };
  // Full-resolution canvas of a signed page at the document's print size (or opts.size).
  C.renderPrint = function (state, pageId, assets, opts) {
    opts = opts || {};
    var size = opts.size || M.docPixels(state, opts.dpi, pageId);   // the page's own print size (sign-page-sizes)
    var c = SS.canvas(size.w, size.h);
    C.renderSigned(c.getContext('2d'), state, pageId, { x: 0, y: 0, w: size.w, h: size.h }, assets, opts);
    return c;
  };

  /* ---------------------------------------------------------------- scenes on the output */
  C.backdrop = function (ctx, area, look, source) {
    ctx.save();
    ctx.beginPath(); ctx.rect(area.x, area.y, area.w, area.h); ctx.clip();
    var kind = look && look.backdrop || 'blur';
    if (kind === 'blur' && source) {
      var s = Math.max(area.w / source.width, area.h / source.height) * 1.08, w = source.width * s, h = source.height * s;
      try { ctx.filter = 'blur(' + Math.round(Math.max(area.h, area.w * 0.35) * 0.045) + 'px)'; } catch (e) { /* older browsers */ }
      ctx.drawImage(source, area.x + (area.w - w) / 2, area.y + (area.h - h) / 2, w, h);
      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(2, 6, 16, 0.55)';
      ctx.fillRect(area.x, area.y, area.w, area.h);
    } else if (kind === 'gradient') {
      var c = look.color || '#0B0F18', g = ctx.createRadialGradient(area.x + area.w / 2, area.y + area.h * 0.45, 0, area.x + area.w / 2, area.y + area.h * 0.45, Math.max(area.w, area.h) * 0.75);
      g.addColorStop(0, U.mix(c, '#FFFFFF', 0.12)); g.addColorStop(1, U.mix(c, '#000000', 0.55));
      ctx.fillStyle = g; ctx.fillRect(area.x, area.y, area.w, area.h);
    } else {
      ctx.fillStyle = kind === 'color' ? (look.color || '#000') : '#000';
      ctx.fillRect(area.x, area.y, area.w, area.h);
    }
    ctx.restore();
  };

  /* Geometry of a scene on the output: {w, h, area, page, side}. */
  C.sceneGeometry = function (state, scene) {
    var o = state.settings.output, W = o.w, H = o.h;
    var g = { w: W, h: H, area: { x: 0, y: 0, w: W, h: H }, side: null, page: null };
    if (!scene) return g;
    var look = scene.look || {};
    if ((scene.type === 'signing' || scene.type === 'showcase') && scene.side && scene.side.kind !== 'none') {
      var half = Math.round(W / 2), left = { x: 0, y: 0, w: half, h: H }, right = { x: half, y: 0, w: W - half, h: H };
      g.side = scene.side.at === 'right' ? right : left;
      g.area = scene.side.at === 'right' ? left : right;
    }
    var inset = U.clamp(+look.safe || 0, 0, 0.2), a = g.area;
    var safe = { x: a.x + a.w * inset, y: a.y + a.h * inset, w: a.w * (1 - 2 * inset), h: a.h * (1 - 2 * inset) };
    // The scene's page in its own shape (sign-page-sizes-2026-11-22): a landscape page is fitted as landscape and a
    // portrait one as portrait in the same output frame (Programme, Preview, output windows, SHOWAVE Map, the screens).
    var aspect = M.docAspect(state, (scene.type === 'signing' || scene.type === 'showcase') && scene.page ? scene.page : null);
    if (scene.type === 'showcase') {
      // the framed print keeps its own margins; a larger safe area (up to 20%) makes it smaller
      var ix = Math.max(0.12, inset), iy = Math.max(0.1, inset);
      safe = { x: a.x + a.w * ix, y: a.y + a.h * iy, w: a.w * (1 - 2 * ix), h: a.h * (1 - 2 * iy) };
    }
    g.page = look.fit === 'stretch' ? safe : look.fit === 'cover' && scene.type === 'signing' ? C.cover(safe, aspect) : C.contain(safe, aspect);
    return g;
  };

  /* The signer spotlight (look.spotlight on a Signing scene, true or {box, anchorY, maxScale, foot, dim, tint}): while
     someone signs a field on the scene's page, the page is seen through a view {s, x, y} (a point p is drawn at
     p * s + (x, y)) that makes the field box of the area's height (0.36, at most 4x), centred across and at anchorY
     (0.44, room for a lower third), never wider than 86% of the area, and keeps the page covering the area where it
     can, leaving at most foot (0.15) open at the bottom. A soft
     pool of light sits on the field and the rest dims. The programme animates between views; C.zoomGeometry gives
     the geometry everything is drawn with, so the page, the live ink and the light move together. */
  var SPOT = { box: 0.36, anchorY: 0.44, maxScale: 4, foot: 0.15, dim: 0.55, tint: '#05070C' };
  function spotCfg(scene) { var s = scene && scene.look && scene.look.spotlight; return s && typeof s === 'object' ? s : {}; }
  C.spotlightView = function (state, scene, g) {
    if (!scene || scene.type !== 'signing' || !(scene.look && scene.look.spotlight) || !g || !g.page) return null;
    var ses = state && state.session, s = ses && state.signers && state.signers[ses.signerId];
    if (!s || !s.marker || s.marker.page !== scene.page || s.signature) return null;
    var cfg = spotCfg(scene), A = g.area, P = g.page, b = C.boxRect(s.marker, P);
    var k = U.clamp(+cfg.box || SPOT.box, 0.1, 0.9) * A.h / Math.max(1, b.h);
    k = U.clamp(Math.min(k, 0.86 * A.w / Math.max(1, b.w), +cfg.maxScale || SPOT.maxScale), 1, 20);
    var ay = U.clamp(cfg.anchorY == null ? SPOT.anchorY : +cfg.anchorY, 0.1, 0.9);
    var x = A.x + A.w / 2 - (b.x + b.w / 2) * k, y = A.y + A.h * ay - (b.y + b.h / 2) * k;
    // The scaled page covers the area where it can; foot: the share at the bottom that may stay open (under a
    // lower third), so a field near the foot of the page is not pushed down out of sight.
    var foot = U.clamp(cfg.foot == null ? SPOT.foot : +cfg.foot, 0, 0.5);
    function keep(p0, len, z0, zlen, off, open) {
      var a = p0 * k + off, e = (p0 + len) * k + off, z1 = z0 + zlen * (1 - open);
      if (len * k >= zlen * (1 - open)) { if (a > z0) off -= a - z0; else if (e < z1) off += z1 - e; }
      else off = z0 + (zlen - len * k) / 2 - p0 * k;
      return off;
    }
    return { s: k, x: keep(P.x, P.w, A.x, A.w, x, 0), y: keep(P.y, P.h, A.y, A.h, y, foot), dim: 1, signerId: s.id };
  };
  // g with its page seen through view v ({s, x, y, dim, signerId}); g.view keeps v for the light pool.
  C.zoomGeometry = function (g, v) {
    if (!g || !g.page || !v) return g;
    var P = g.page, out = Object.assign({}, g);
    out.page = { x: P.x * v.s + v.x, y: P.y * v.s + v.y, w: P.w * v.s, h: P.h * v.s };
    out.view = v;
    return out;
  };
  // The pool of light on the field being signed (drawn over the page, inside the page area).
  C.drawSpotlight = function (ctx, state, scene, g) {
    var v = g.view, s = v && v.signerId && state.signers && state.signers[v.signerId];
    if (!s || !s.marker || !(v.dim > 0.005)) return;
    var cfg = spotCfg(scene), b = C.boxRect(s.marker, g.page, s.signature && s.signature.aspect), A = g.area;
    var a = U.clamp(cfg.dim == null ? SPOT.dim : +cfg.dim, 0, 0.95) * U.clamp(v.dim, 0, 1);
    var tint = typeof cfg.tint === 'string' && /^#[0-9a-f]{6}$/i.test(cfg.tint) ? cfg.tint : SPOT.tint;
    var cx = b.x + b.w / 2, cy = b.y + b.h * 0.72, rx = Math.max(8, b.w * 0.66), ry = Math.max(8, b.h * 1.03);
    ctx.save();
    ctx.beginPath(); ctx.rect(A.x, A.y, A.w, A.h); ctx.clip();
    ctx.translate(cx, cy); ctx.scale(rx, ry);
    var gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, U.hexA(tint, 0)); gr.addColorStop(0.72, U.hexA(tint, 0)); gr.addColorStop(0.88, U.hexA(tint, a * 0.55)); gr.addColorStop(1, U.hexA(tint, a));
    ctx.fillStyle = gr;
    var ex = Math.max(Math.abs(A.x - cx), Math.abs(A.x + A.w - cx)) / rx + 1, ey = Math.max(Math.abs(A.y - cy), Math.abs(A.y + A.h - cy)) / ry + 1;
    ctx.fillRect(-ex, -ey, ex * 2, ey * 2);
    ctx.restore();
  };

  // The foot of a zoomed page that ends inside its area fades into the backdrop's colour.
  C.spotlightFoot = function (ctx, scene, g) {
    var A = g.area, P = g.page, pb = P.y + P.h;
    if (!(pb < A.y + A.h - 1) || pb <= A.y) return;
    var look = scene.look || {}, kind = look.backdrop || 'blur', c = look.color || '#0B0F18';
    var fc = kind === 'color' ? c : kind === 'gradient' ? U.mix(c, '#000000', 0.3) : kind === 'blur' ? '#05070C' : '#000000';
    var fh = Math.min(P.h, A.h * 0.12), gr = ctx.createLinearGradient(0, pb - fh, 0, pb);
    gr.addColorStop(0, U.hexA(fc, 0)); gr.addColorStop(1, U.hexA(fc, kind === 'blur' ? 0.85 : 1));
    ctx.save();
    ctx.beginPath(); ctx.rect(A.x, A.y, A.w, A.h); ctx.clip();
    ctx.fillStyle = gr; ctx.fillRect(Math.max(A.x, P.x), pb - fh, Math.min(A.x + A.w, P.x + P.w) - Math.max(A.x, P.x), fh);
    ctx.restore();
  };

  /* Base layer of a scene: everything except video, in-progress ink and celebration.
     assets: {page: {mediaId: img}, side: img|null, media: img|null, cover: canvas|null}; opts.pageCanvas reuses a
     rendered page (the output keeps one). */
  C.renderScene = function (ctx, state, scene, g, assets, opts) {
    opts = opts || {};
    assets = assets || {};
    // opts.part (signing and showcase): 'under' = everything behind the page, 'page' = the page with its shadow,
    // light and fade (on a transparent canvas or over the under part), 'over' = the sources in front. A moving
    // spotlight redraws only the page part each frame.
    var part = opts.part === 'under' || opts.part === 'page' || opts.part === 'over' ? opts.part : null;
    ctx.save();
    ctx.fillStyle = '#000';
    if (!part || part === 'under') ctx.fillRect(0, 0, g.w, g.h);
    if (!scene) { ctx.restore(); return; }
    // A composed scene is painted by SHOWAVE Broadcast; here it is black (thumbnails and monitors paint it through the bridge).
    if (scene.type === 'composed') { ctx.restore(); return; }
    // Scene layers: 'under' ones go behind the scene's own content, the rest in front. opts.noOver leaves the front
    // ones to the caller (the programme draws them after a film); opts.dimMedia dims a still before them.
    var full = { x: 0, y: 0, w: g.w, h: g.h }, imgs = assets.layers || {};
    var over = function () { if (!opts.noOver) C.renderSceneLayers(ctx, state, scene, full, imgs, 'over'); };
    if (scene.type === 'black') { C.renderSceneLayers(ctx, state, scene, full, imgs, 'under'); over(); ctx.restore(); return; }
    var look = scene.look || {};
    if (scene.type === 'media') {
      var img = assets.media;
      C.renderSceneLayers(ctx, state, scene, full, imgs, 'under');
      if (img) {
        var a = img.width / img.height, r = look.fit === 'stretch' ? g.area : look.fit === 'contain' ? C.contain(g.area, a) : C.cover(g.area, a);
        if (look.fit === 'contain') C.backdrop(ctx, g.area, look, img);
        ctx.drawImage(img, r.x, r.y, r.w, r.h);
        if (look.dim > 0 && opts.dimMedia) { ctx.fillStyle = 'rgba(0,0,0,' + U.clamp(+look.dim, 0, 1) + ')'; ctx.fillRect(g.area.x, g.area.y, g.area.w, g.area.h); }
      } else if (!opts.video) C.backdrop(ctx, g.area, Object.assign({}, look, { backdrop: 'gradient' }), null);
      over();
      ctx.restore();
      return;
    }
    if (scene.type === 'title') {
      var card = Object.assign({}, scene.card || {});
      if (!card.title) card.title = state.event.title || '';
      card.title = M.tokens(state, card.title); card.line = M.tokens(state, card.line || '');
      SS.launchCard.draw(ctx, g.w, g.h, card, card.mockup === false ? null : assets.cover);
      over();
      ctx.restore();
      return;
    }
    // signing and showcase: the document page on the output
    var pageCanvas = opts.pageCanvas;
    if (part === 'over') { over(); ctx.restore(); return; }
    if (part !== 'page') {
    if (g.side) {
      var side = assets.side;
      if (scene.side.kind === 'title') {
        ctx.save(); ctx.beginPath(); ctx.rect(g.side.x, g.side.y, g.side.w, g.side.h); ctx.clip(); ctx.translate(g.side.x, g.side.y);
        var sc0 = scene.side.card && typeof scene.side.card === 'object' ? scene.side.card : null;
        SS.launchCard.draw(ctx, g.side.w, g.side.h, sc0 ? { headline: M.tokens(state, sc0.headline == null ? '{org}' : String(sc0.headline)),
          title: M.tokens(state, sc0.title == null ? '{title}' : String(sc0.title)), line: M.tokens(state, String(sc0.line || '')), colors: sc0.colors, mockup: false }
          : { headline: state.event.title || '', title: state.event.subtitle || '', mockup: false });
        ctx.restore();
      } else if (side) {
        var sr = C.cover(g.side, side.width / side.height);
        ctx.save(); ctx.beginPath(); ctx.rect(g.side.x, g.side.y, g.side.w, g.side.h); ctx.clip(); ctx.drawImage(side, sr.x, sr.y, sr.w, sr.h); ctx.restore();
      }
    }
    // look.paper false (sign-signatory-sources): the backdrop is not made from the page either (Blur is then plain black)
    C.backdrop(ctx, g.area, look, look.paper === false ? null : pageCanvas);
    C.renderSceneLayers(ctx, state, scene, full, imgs, 'under');
    if (scene.type === 'showcase' && look.paper !== false) {
      // A framed print: soft drop shadow, a thin mat and a gentle light falloff.
      var p = g.page, unit = C.unit(p), mat = unit * 0.035;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = unit * 0.09; ctx.shadowOffsetY = unit * 0.03;
      ctx.fillStyle = '#F7F5F0'; ctx.fillRect(p.x - mat, p.y - mat, p.w + mat * 2, p.h + mat * 2);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1; ctx.strokeRect(p.x - 0.5, p.y - 0.5, p.w + 1, p.h + 1);
    }
    }
    if (part === 'under') { ctx.restore(); return; }
    if (look.lift && scene.type === 'signing' && look.paper !== false) {
      // A soft shadow under the page, so it sits above the scene like a real sheet.
      var lu = C.unit(g.page);
      ctx.save();
      ctx.beginPath(); ctx.rect(g.area.x, g.area.y, g.area.w, g.area.h); ctx.clip();
      ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = lu * 0.08; ctx.shadowOffsetY = lu * 0.025;
      ctx.fillStyle = '#000'; ctx.fillRect(g.page.x, g.page.y, g.page.w, g.page.h);
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(g.area.x, g.area.y, g.area.w, g.area.h); ctx.clip();
    // look.paper false (sign-scene-designs): a design that draws the signatures itself shows no paper page
    if (look.paper === false) { /* no page */ }
    else if (pageCanvas) ctx.drawImage(pageCanvas, g.page.x, g.page.y, g.page.w, g.page.h);
    else C.renderSigned(ctx, state, scene.page, g.page, assets.page, { captionAlpha: opts.captionAlpha });
    if (look.dim > 0 && look.paper !== false) C.dimPage(ctx, g.page, look.dim);
    if (g.view && look.paper !== false) { C.drawSpotlight(ctx, state, scene, g); C.spotlightFoot(ctx, scene, g); }
    if (scene.type === 'showcase' && look.paper !== false) {
      var shine = ctx.createLinearGradient(g.page.x, g.page.y, g.page.x + g.page.w, g.page.y + g.page.h);
      shine.addColorStop(0, 'rgba(255,255,255,.10)'); shine.addColorStop(0.5, 'rgba(255,255,255,0)'); shine.addColorStop(1, 'rgba(0,0,0,.08)');
      ctx.fillStyle = shine; ctx.fillRect(g.page.x, g.page.y, g.page.w, g.page.h);
    }
    ctx.restore();
    if (!part) over();
    ctx.restore();
  };
  C.renderSceneInk = function (ctx, state, scene, g, live) {
    ctx.clearRect(0, 0, g.w, g.h);
    if (!scene || scene.type !== 'signing' || !state.session) return;
    if ((scene.look || {}).paper !== false) C.drawAutographs(ctx, state, scene.page, g.page, { confirmed: false, session: true, live: live, lines: false });
    // the signature sources of whoever is signing show their ink as it is written (sign-scene-designs)
    var s = state.signers[state.session.signerId], full = { x: 0, y: 0, w: g.w, h: g.h };
    if (!s) return;
    (scene.layers || []).forEach(function (l) {
      if (!l || l.type !== 'signature' || !C.sceneLayerShown(state, l)) return;
      var who = M.signerFor(state, l.signer);
      if (!who || who.id !== s.id) return;
      C.drawSessionInk(ctx, state, s, sceneSigBox(l, sceneSigArea(l, C.layerRect(l, full)), (s.marker && s.marker.aspect) || 3), live, M.validInk(l.ink) || null);
    });
  };

  /* ---------------------------------------------------------------- title card */
  // Announcement drawn live at any size, SHOWAVE's own design: a dark stage under a soft overhead light with a lit
  // horizon, a spaced kicker, a large title, an accent rule and an optional date / venue line. When the card shows the
  // project's cover, it stands upright on the horizon with a faint floor reflection.
  // colors: base = the stage, glow = the light and accents, deep = the horizon tint.
  var CARD = { headline: 'Official Launch', title: '', line: '', colors: { base: '#101624', glow: '#D9A441', deep: '#2A4A7F' }, mockup: true };
  function track(ctx, px) { if ('letterSpacing' in ctx) ctx.letterSpacing = px.toFixed(2) + 'px'; }
  function wrapText(ctx, text, maxW) {
    var words = String(text || '').split(/\s+/).filter(Boolean), lines = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    });
    if (cur) lines.push(cur);
    return lines;
  }
  function cardBackground(ctx, w, h, c, horizon) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, U.mix(c.base, c.deep, 0.35)); g.addColorStop(horizon / h, c.base); g.addColorStop(1, U.mix(c.base, '#000000', 0.35));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // The overhead light: a wide, flattened ellipse above the stage.
    var R = Math.max(w, h) * 0.75, lc = c.light || c.glow;     // colors.light: the light's own colour (default the glow)
    ctx.save(); ctx.translate(w * 0.5, -h * 0.08); ctx.scale(1, 0.55);
    var spot = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    spot.addColorStop(0, U.hexA(U.mix(lc, '#ffffff', 0.35), 0.26)); spot.addColorStop(0.5, U.hexA(lc, 0.08)); spot.addColorStop(1, U.hexA(lc, 0));
    ctx.fillStyle = spot; ctx.fillRect(-R, -R, R * 2, R * 2); ctx.restore();
    // The horizon: a bloom in the deep tint and a thin line of light that fades at both ends.
    var bloom = ctx.createLinearGradient(0, horizon - h * 0.05, 0, horizon + h * 0.05);
    bloom.addColorStop(0, U.hexA(c.deep, 0)); bloom.addColorStop(0.5, U.hexA(c.deep, 0.35)); bloom.addColorStop(1, U.hexA(c.deep, 0));
    ctx.fillStyle = bloom; ctx.fillRect(0, horizon - h * 0.05, w, h * 0.1);
    var line = ctx.createLinearGradient(0, 0, w, 0);
    line.addColorStop(0, U.hexA(c.glow, 0)); line.addColorStop(0.5, U.hexA(c.glow, 0.7)); line.addColorStop(1, U.hexA(c.glow, 0));
    ctx.fillStyle = line; ctx.fillRect(0, horizon - Math.max(1, h * 0.0015), w, Math.max(1, h * 0.003));
    var v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.sqrt(w * w + h * h) * 0.62);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  }
  function cardCover(ctx, w, h, img, horizon, c) {
    var aspect = img.width / img.height, portrait = h > w;
    var maxW = portrait ? w * 0.56 : w * 0.34, maxH = portrait ? horizon * 0.5 : horizon * 0.78;
    var bw = Math.min(maxW, maxH * aspect), bh = bw / aspect;
    var x = portrait ? (w - bw) / 2 : w * 0.93 - bw, y = horizon - bh;
    // Floor reflection below the horizon: pixel-aligned strips of falling opacity, so it fades into whatever floor
    // is behind it without an overlay box and without an offscreen canvas.
    var depth = Math.min(bh * 0.55, h - horizon), strips = 16;
    for (var i = 0; i < strips; i++) {
      var y0 = Math.round(horizon + depth * i / strips), y1 = Math.round(horizon + depth * (i + 1) / strips);
      if (y1 <= y0) continue;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y0, bw, y1 - y0); ctx.clip();
      ctx.globalAlpha = 0.2 * Math.pow(1 - (i + 0.5) / strips, 1.6);
      ctx.translate(0, horizon * 2); ctx.scale(1, -1); ctx.drawImage(img, x, y, bw, bh); ctx.restore();
    }
    // The cover itself, upright, with a soft shadow, a hairline edge and the overhead light on its top.
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = h * 0.04; ctx.shadowOffsetY = h * 0.012;
    ctx.fillStyle = '#000000'; ctx.fillRect(x, y, bw, bh); ctx.restore();
    ctx.drawImage(img, x, y, bw, bh);
    var lw = Math.max(1, h * 0.0012);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = lw; ctx.strokeRect(x + lw / 2, y + lw / 2, bw - lw, bh - lw);
    var sheen = ctx.createLinearGradient(0, y, 0, y + bh * 0.35);
    sheen.addColorStop(0, 'rgba(255,255,255,0.12)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen; ctx.fillRect(x, y, bw, bh * 0.35);
    return { x: x, y: y, w: bw, h: bh };
  }
  function drawCard(ctx, w, h, opts, coverImg) {
    var o = Object.assign({}, CARD, opts || {});
    o.colors = Object.assign({}, CARD.colors, (opts && opts.colors) || {});
    var sans = SS.FONTS.sans.family, serif = SS.FONTS.elegant.family, portrait = h > w;
    var horizon = h * (portrait ? 0.86 : 0.74), unit = Math.min(h, w * 0.5625);
    ctx.save();
    cardBackground(ctx, w, h, o.colors, horizon);
    var cover = o.mockup !== false && coverImg ? cardCover(ctx, w, h, coverImg, horizon, o.colors) : null;
    var centered = !cover || portrait, pad = Math.round(Math.min(w, h * 1.78) * 0.07);
    var right = cover && !portrait ? cover.x - pad * 0.8 : w - pad, maxW = Math.max(right - pad, w * 0.3);
    var top = h * (portrait ? 0.09 : 0.14), bottom = cover && portrait ? cover.y - unit * 0.04 : horizon - unit * 0.06;
    var cx = centered ? w / 2 : pad;
    // With a title, the headline becomes the kicker above it; on its own, the headline is the title.
    var kicker = o.title ? String(o.headline || '').toUpperCase() : '', title = String(o.title || o.headline || '');
    var ks = unit * 0.032, ts = unit * 0.105, ls = unit * 0.03, rh = Math.max(1, Math.round(unit * 0.004)), lines;
    function setTitle() { ctx.font = '400 ' + ts + 'px ' + serif; track(ctx, 0); lines = wrapText(ctx, title, maxW); }
    function blockH() { return (kicker ? ks * 2.2 : 0) + lines.length * ts * 1.08 + ts * 0.42 + rh + (o.line ? ls * 1.6 : 0); }
    setTitle();
    while ((lines.length > 3 || lines.some(function (l) { return ctx.measureText(l).width > maxW; })) && ts > unit * 0.04) { ts *= 0.93; setTitle(); }
    while (blockH() > bottom - top && ts > unit * 0.035) { ts *= 0.93; setTitle(); }
    var y = top + Math.max(0, (bottom - top - blockH()) / 2);
    ctx.textAlign = centered ? 'center' : 'left'; ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = unit * 0.012;
    if (kicker) {
      ctx.font = '600 ' + ks + 'px ' + sans; track(ctx, ks * 0.28);
      while (ctx.measureText(kicker).width > maxW && ks > unit * 0.016) { ks *= 0.94; ctx.font = '600 ' + ks + 'px ' + sans; track(ctx, ks * 0.28); }
      ctx.fillStyle = o.colors.glow; y += ks; ctx.fillText(kicker, cx + (centered ? ks * 0.14 : 0), y); y += ks * 1.2;
    }
    ctx.font = '400 ' + ts + 'px ' + serif; track(ctx, 0); ctx.fillStyle = '#FFFFFF';
    lines.forEach(function (l) { y += ts; ctx.fillText(l, cx, y); y += ts * 0.08; });
    y += ts * 0.42; ctx.shadowBlur = 0;
    var rw = unit * 0.07;
    ctx.fillStyle = o.colors.glow; ctx.fillRect(centered ? cx - rw / 2 : cx, y, rw, rh); y += rh;
    if (o.line) {
      ctx.font = '500 ' + ls + 'px ' + sans; track(ctx, ls * 0.06);
      while (ctx.measureText(o.line).width > maxW && ls > unit * 0.016) { ls *= 0.94; ctx.font = '500 ' + ls + 'px ' + sans; track(ctx, ls * 0.06); }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'; y += ls * 1.6; ctx.fillText(o.line, cx, y);
    }
    ctx.restore();
  }
  SS.launchCard = { draw: drawCard, defaults: CARD };

  /* ---------------------------------------------------------------- page templates */
  // Starting designs for a new page. Text uses {tokens} filled from the project details.
  SS.TEMPLATES = {
    blank: { label: 'Blank page', detail: 'An empty page in the document size' },
    artwork: { label: 'Your artwork', detail: 'Imported artwork across the whole page' },
    gilded: { label: 'Gilded certificate', detail: 'Ivory paper, gold frame, serif type' },
    guilloche: { label: 'Security certificate', detail: 'Guilloche border, formal layout' },
    modern: { label: 'Modern certificate', detail: 'Clean type with a colour band' },
    launch: { label: 'Launch cover', detail: 'Artwork with a title for book and product launches' }
  };
  SS.templatePage = function (state, kind, mediaId) {
    var T = function (text, y, size, extra) { return Object.assign({ id: U.uid('l'), type: 'text', text: text, x: 0.12, y: y, w: 0.76, h: 0.08, size: size, font: 'serif', align: 'center', color: '#1B2333' }, extra || {}); };
    var image = mediaId ? { id: U.uid('l'), type: 'image', mediaId: mediaId, x: 0, y: 0, w: 1, h: 1, fit: 'cover', name: 'Artwork' } : null;
    switch (kind) {
      case 'artwork':
        return SS.newPage({ name: 'Artwork', layers: image ? [image] : [] });
      case 'gilded':
        return SS.newPage({ name: 'Certificate', bg: '#FBF7EE', frame: 'gilded', frameColor: '#B8913A', layers: [
          T('{org}', 0.12, 0.03, { font: 'sans', upper: true, spacing: 0.2, color: '#8C6B2A', weight: 600 }),
          T('Certificate of Signing', 0.19, 0.085, { font: 'elegant', color: '#1B2333' }),
          T('{title}', 0.33, 0.05, { font: 'serif', color: '#1B2333', weight: 600 }),
          T('{subtitle}', 0.41, 0.028, { font: 'elegant', italic: true, color: '#4A5568' }),
          T('{venue} · {date}', 0.48, 0.022, { font: 'sans', color: '#6B7280', spacing: 0.08, upper: true })
        ] });
      case 'guilloche':
        return SS.newPage({ name: 'Certificate', bg: '#F6F8F4', frame: 'guilloche', frameColor: '#1F5F4A', layers: [
          T('{org}', 0.14, 0.032, { font: 'sans', upper: true, spacing: 0.24, color: '#1F5F4A', weight: 700 }),
          T('{title}', 0.22, 0.07, { font: 'serif', color: '#13241D', weight: 700 }),
          T('{subtitle}', 0.34, 0.03, { font: 'elegant', italic: true, color: '#3C4F47' }),
          T('Signed at {venue} on {date}', 0.44, 0.022, { font: 'sans', color: '#3C4F47' })
        ] });
      case 'modern':
        return SS.newPage({ name: 'Certificate', bg: '#FFFFFF', frame: 'modern', frameColor: '#1F4FBF', layers: [
          T('{org}', 0.12, 0.028, { font: 'sans', upper: true, spacing: 0.22, color: '#1F4FBF', align: 'left', x: 0.14, weight: 700 }),
          T('{title}', 0.18, 0.075, { font: 'display', color: '#0F172A', align: 'left', x: 0.14, w: 0.72 }),
          T('{subtitle}', 0.34, 0.03, { font: 'sans', color: '#475569', align: 'left', x: 0.14, w: 0.72, weight: 500 }),
          T('{venue} · {date}', 0.42, 0.022, { font: 'sans', color: '#64748B', align: 'left', x: 0.14, upper: true, spacing: 0.1 })
        ] });
      case 'launch':
        return SS.newPage({ name: 'Launch cover', bg: '#0B1020', frame: 'gilded', frameColor: '#D4AF37', layers: (image ? [image] : []).concat([
          { id: U.uid('l'), type: 'shape', shape: 'rect', x: 0.06, y: 0.06, w: 0.88, h: 0.44, radius: 0.012, fill: 'rgba(18, 28, 54, 0.85)', stroke: 'rgba(212, 175, 55, 0.38)', strokeWidth: 0.002, name: 'Header panel' },
          T('OFFICIAL LAUNCH & SIGNING', 0.12, 0.024, { font: 'sans', weight: 700, spacing: 0.22, upper: true, color: '#D4AF37', name: 'Kicker' }),
          T('{title}', 0.19, 0.068, { font: 'elegant', weight: 700, color: '#FFFFFF', shadow: true, fit: 'shrink', maxLines: 2, x: 0.10, w: 0.80, h: 0.14, name: 'Title' }),
          T('{subtitle}', 0.34, 0.028, { font: 'sans', color: '#CBD5E1', weight: 500, x: 0.14, w: 0.72, h: 0.06, name: 'Subtitle' }),
          T('{org} · {date}', 0.42, 0.021, { font: 'sans', color: '#94A3B8', weight: 600, spacing: 0.10, upper: true, x: 0.14, w: 0.72, h: 0.04, name: 'Event details' }),
          { id: U.uid('l'), type: 'shape', shape: 'rect', x: 0.06, y: 0.54, w: 0.88, h: 0.39, radius: 0.012, fill: 'rgba(251, 247, 238, 0.96)', stroke: '#D4AF37', strokeWidth: 0.003, name: 'Signing parchment' },
          T('OFFICIAL SIGNATORIES & ENDORSEMENT', 0.565, 0.019, { font: 'sans', weight: 700, spacing: 0.18, upper: true, color: '#8C6B2A', h: 0.035, name: 'Signing heading' })
        ]) });
      default:
        return SS.newPage({ name: 'Page' });
    }
  };

  /* ---------------------------------------------------------------- template packs */
  /* A template pack (.signtemplate, SIGN-TEMPLATES.md §4) is a ZIP the converter made from a Canva design:
     template.json, the artwork at 300 dpi, patches that hide wording baked into the art, a thumbnail, licences and the
     fonts. SS.templates reads a pack on this computer as untrusted input (never from the internet) and imports it as a
     page: its art, patches and fonts are copied once into the project's content-addressed media ("Keep a project
     copy"), the pack file is never referenced afterwards, and the whole import is one commit, so one undo step. The
     same pack can become a launch's cover page, with its heading, title and details editable. */
  var TPL_LIMITS = {
    packBytes: 64 * 1048576, entries: 256, jsonBytes: 2 * 1048576, jsonDepth: 24, textBytes: 256 * 1024, licenceBytes: 65536,
    ratio: 200, totalBytes: 192 * 1048576, artBytes: 48 * 1048576, artSide: 16384, artPixels: 120e6, patchBytes: 24 * 1048576,
    thumbBytes: 4 * 1048576, fontBytes: 32 * 1048576, faces: 256, pages: 20, layers: 400, fonts: 64, facesPerFont: 32,
    fields: 200, text: 4000, nameBytes: 160, nameDepth: 3, chunk: 4 * 1048576
  };
  var TPL_MESSAGES = {
    'not-a-pack': 'This file is not a SHOWAVE Sign template pack.',
    'too-large': 'This template pack is too large for SHOWAVE Sign.',
    damaged: 'This template pack is damaged. Download or export it again.',
    unsafe: 'This template pack contains files Sign does not accept.',
    newer: 'This template was made for a newer SHOWAVE Sign.',
    invalid: 'This template pack is not complete or not valid.'
  };
  var TPL_BLOCKED = /\.(html?|xhtml|svg|xml|js|mjs|cjs|wasm|exe|dll|bat|cmd|ps1|vbs|lnk|scr|msi|hta|url)$/i;
  var TPL_PART = '[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,120}';
  var TPL_RULES = [          // the only entries a pack may use; anything else is ignored, never inflated
    { re: /^template\.json$/, type: 'json', part: 'template', cap: 'jsonBytes' },
    { re: /^art\.(png|jpe?g)$/, type: 'image', part: 'art', cap: 'artBytes' },
    { re: /^pages\/\d{1,3}\.(png|jpe?g)$/, type: 'image', part: 'page', cap: 'artBytes' },
    { re: /^thumb\.(jpg|png)$/, type: 'image', part: 'thumb', cap: 'thumbBytes' },
    { re: /^(LICENCE|LICENSE)\.txt$/, type: 'text', part: 'licence', cap: 'textBytes' },
    { re: new RegExp('^fonts/' + TPL_PART + '\\.(woff2|woff|ttf|otf)$'), type: 'font', part: 'font', cap: 'fontBytes' },
    { re: new RegExp('^fonts/LICENSES/' + TPL_PART + '\\.txt$'), type: 'text', part: 'font-licence', cap: 'textBytes' },
    { re: new RegExp('^unbake/' + TPL_PART + '\\.png$'), type: 'image', part: 'patch', cap: 'patchBytes' },
    { re: /^logo-patch\.png$/, type: 'image', part: 'patch', cap: 'patchBytes' }   // slots.logoPatch (the converter writes it at the root)
  ];
  var TPL_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
    otf: 'font/otf', txt: 'text/plain;charset=utf-8', json: 'application/json' };
  // What each text role of a certificate becomes on a cover page (one table, so the lead can change the mapping).
  var COVER_MAP = {
    heading: 'heading', subheading: 'clear', kicker: 'clear', presented: 'clear', clause: 'clear', witnessLine: 'clear',
    recipient: '{title}', eventTitle: 'title-or-subtitle', headline: 'title-or-subtitle', citation: '{subtitle}', message: '{subtitle}',
    org: '{org}', date: '{date}', venue: '{venue}', ref: 'hide'
  };

  // Pack strings (roles, font keys, names) are looked up as keys: never through Object.prototype ('constructor',
  // '__proto__' and 'toString' are valid role or font values in template.json, not keys of these tables).
  function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  function tplError(code, detail) {
    var e = new Error(TPL_MESSAGES[code] || TPL_MESSAGES.invalid);
    e.code = code;
    if (detail) e.detail = detail;
    return e;
  }
  var CRC_TABLE = null;
  function crc32(u8, prev) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Int32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c; }
    }
    var crc = (prev || 0) ^ -1;
    for (var i = 0; i < u8.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ u8[i]) & 0xFF];
    return (crc ^ -1) >>> 0;
  }
  function tplNameOk(name, bytes) {
    if (!name || bytes > TPL_LIMITS.nameBytes || name.charAt(0) === '/' || name.indexOf('\\') >= 0 || /^[A-Za-z]:/.test(name) ||
      /[\u0000-\u001f\u007f]/.test(name)) return false;
    var parts = name.split('/');
    return parts.length <= TPL_LIMITS.nameDepth && parts.every(function (s) { return s && s !== '.' && s !== '..'; });
  }
  function tplMagic(ext, u8) {
    function is(b) { if (u8.length < b.length) return false; for (var i = 0; i < b.length; i++) if (u8[i] !== b[i]) return false; return true; }
    if (ext === 'png') return is([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    if (ext === 'jpg' || ext === 'jpeg') return is([0xFF, 0xD8, 0xFF]);
    if (ext === 'woff2') return is([0x77, 0x4F, 0x46, 0x32]);
    if (ext === 'woff') return is([0x77, 0x4F, 0x46, 0x46]);
    if (ext === 'ttf' || ext === 'otf') return is([0, 1, 0, 0]) || is([0x74, 0x72, 0x75, 0x65]) || is([0x4F, 0x54, 0x54, 0x4F]);
    return true;
  }
  // Pixel size from the PNG IHDR or the JPEG frame header, before anything is decoded.
  function tplImageSize(ext, u8) {
    if (ext === 'png') {
      if (u8.length < 24 || u8[12] !== 0x49 || u8[13] !== 0x48 || u8[14] !== 0x44 || u8[15] !== 0x52) return null;
      return { w: ((u8[16] << 24) | (u8[17] << 16) | (u8[18] << 8) | u8[19]) >>> 0, h: ((u8[20] << 24) | (u8[21] << 16) | (u8[22] << 8) | u8[23]) >>> 0 };
    }
    var i = 2;
    while (i + 9 < u8.length) {
      if (u8[i] !== 0xFF) return null;
      var m = u8[i + 1];
      if (m === 0xFF) { i++; continue; }
      if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { w: (u8[i + 7] << 8) | u8[i + 8], h: (u8[i + 5] << 8) | u8[i + 6] };
      if (m === 0xDA || m === 0xD9) return null;
      i += 2 + ((u8[i + 2] << 8) | u8[i + 3]);
    }
    return null;
  }
  function tplParseJSON(text) {
    var bad = false, v;
    try {
      v = JSON.parse(text, function (k, val) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') bad = true; return val; });
    } catch (e) { throw tplError('invalid', 'template.json is not JSON'); }
    if (bad) throw tplError('unsafe', 'template.json uses a reserved key');
    (function depth(x, d) {
      if (d > TPL_LIMITS.jsonDepth) throw tplError('invalid', 'template.json is nested too deeply');
      if (x && typeof x === 'object') for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k)) depth(x[k], d + 1);
    })(v, 1);
    return v;
  }
  // Streams a deflated entry through DecompressionStream, stopping at its cap (or its declared size).
  function tplInflate(blob, cap, check) {
    if (typeof global.DecompressionStream !== 'function') return Promise.reject(tplError('damaged', 'no DecompressionStream here'));
    var reader = blob.stream().pipeThrough(new global.DecompressionStream('deflate-raw')).getReader(), parts = [], total = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(total), at = 0;
          parts.forEach(function (p) { out.set(p, at); at += p.length; });
          return out;
        }
        total += r.value.byteLength;
        if (total > cap) { reader.cancel().catch(function () {}); throw tplError('too-large', 'an entry inflates past its limit'); }
        check();
        parts.push(r.value);
        return pump();
      });
    }
    return pump().catch(function (e) { if (e && e.code) throw e; throw tplError('damaged', 'an entry does not inflate'); });
  }
  function tplNum(v, lo, hi, d) { return typeof v === 'number' && isFinite(v) ? U.clamp(v, lo, hi) : d; }
  function tplRect(r) {
    if (!Array.isArray(r) || r.length !== 4) return null;
    for (var i = 0; i < 4; i++) if (typeof r[i] !== 'number' || !isFinite(r[i]) || r[i] < 0 || r[i] > 1) return null;
    return r.slice();
  }

  function tplLayer(l, files, fontKeys, warn, bakedInArt) {
    if (!l || typeof l !== 'object') return null;
    var role = printable(l.role, 40) || null, label = role || 'unnamed', id = printable(l.id, 80) || null, o;
    if (l.type === 'text') {
      if (typeof l.text !== 'string') { warn('A text layer without text was left out.'); return null; }
      var font = FONT_BUILTIN.indexOf(l.font) >= 0 || own(fontKeys, l.font) ? l.font : 'sans';
      if (font !== l.font) warn('The ' + label + ' text names a font the pack does not include: it uses Sans.');
      if (l.text.length > TPL_LIMITS.text) warn('The ' + label + ' text was shortened to ' + TPL_LIMITS.text + ' characters.');
      o = { type: 'text', id: id, name: printable(l.name, 80) || role || 'Text', role: role, text: l.text.slice(0, TPL_LIMITS.text),
        x: tplNum(l.x, -1, 2, 0), y: tplNum(l.y, -1, 2, 0), w: tplNum(l.w, 1e-4, 3, 0.5), h: tplNum(l.h, 1e-4, 3, 0.08),
        size: tplNum(l.size, 1e-4, 1, 0.05), font: font, italic: !!l.italic,
        color: typeof l.color === 'string' && HEX_RE.test(l.color) ? l.color : '#1B2333',
        align: ['left', 'center', 'right', 'justify'].indexOf(l.align) >= 0 ? l.align : 'center', upper: !!l.upper,
        spacing: tplNum(l.spacing, -0.5, 2, 0), lineHeight: tplNum(l.lineHeight, 0.5, 4, 1.18), opacity: tplNum(l.opacity, 0, 1, 1),
        hidden: !!l.hidden, locked: !!l.locked };
      if (l.weight != null) o.weight = Math.round(tplNum(l.weight, 1, 1000, 400));
      if (typeof l.bind === 'string' && l.bind.length <= 80) o.bind = l.bind;
      var fm = tplNum(l.fitMin, 1e-4, 1, null), fw = tplNum(l.fitW, 1e-4, 3, null);
      if (fm != null) o.fitMin = fm;
      if (fw != null) o.fitW = fw;
      // The converter's own notes: read by the UI and the report, never by rendering.
      var tpl = {};
      if (typeof l.lines === 'number' && isFinite(l.lines)) tpl.lines = Math.round(l.lines);
      if (typeof l.sizeFix === 'number' && isFinite(l.sizeFix)) tpl.sizeFix = l.sizeFix;
      if (typeof l.canvaFont === 'string') tpl.canvaFont = printable(l.canvaFont, 100);
      if (typeof l.exactFont === 'boolean') tpl.exactFont = l.exactFont;
      if (typeof l.weightFrom === 'number' && isFinite(l.weightFrom)) tpl.weightFrom = l.weightFrom;
      if (Array.isArray(l.effects)) tpl.effects = l.effects.filter(function (x) { return typeof x === 'string'; }).slice(0, 8).map(function (x) { return printable(x, 40); });
      if (l.mixed) tpl.mixed = true;
      if (typeof l.note === 'string') tpl.note = printable(l.note, 200);
      o.tpl = tpl;
      // Template text features (§2), validated; an invalid one is dropped with a warning.
      function opt(key, ok, v) { if (l[key] == null) return; if (ok) o[key] = v; else warn('The ' + label + ' text has an invalid ' + key + ', which was ignored.'); }
      opt('fit', l.fit === 'shrink' || l.fit === 'none', l.fit);
      opt('maxLines', Number.isInteger(l.maxLines) && l.maxLines >= 1 && l.maxLines <= 200, l.maxLines);
      opt('fitHeight', typeof l.fitHeight === 'boolean', l.fitHeight);
      opt('valign', ['top', 'middle', 'bottom', 'baseline'].indexOf(l.valign) >= 0, l.valign);
      opt('alignLast', ALIGNS.indexOf(l.alignLast) >= 0, l.alignLast);
      opt('trimTracking', typeof l.trimTracking === 'boolean', l.trimTracking);
      opt('kerning', typeof l.kerning === 'boolean', l.kerning);
      opt('ligatures', typeof l.ligatures === 'boolean', l.ligatures);
      opt('wordSpacing', typeof l.wordSpacing === 'number' && isFinite(l.wordSpacing) && l.wordSpacing >= -0.5 && l.wordSpacing <= 2, l.wordSpacing);
      opt('gradient', !!gradientOf(l.gradient), gradientOf(l.gradient));
      if (l.shadow != null && l.shadow !== false) opt('shadow', l.shadow === true || typeof l.shadow === 'object', l.shadow === true ? true : shadowOf(l.shadow));
      if (l.baked) {
        var u = l.unbake, rect = u && tplRect(u.rect), img = u && typeof u.image === 'string' ? files.get(u.image) : null;
        o.hidden = true;
        if (rect && img && img.part === 'patch') { o.baked = true; o.unbake = { rect: rect, image: u.image }; }
        else { if (role) bakedInArt.push(role); warn('The ' + label + ' wording stays in the artwork: its patch is missing.'); }
      }
      return o;
    }
    var box = { x: tplNum(l.x, -1, 2, 0), y: tplNum(l.y, -1, 2, 0), w: tplNum(l.w, 1e-4, 3, 1), h: tplNum(l.h, 1e-4, 3, 1) };
    if (l.type === 'image') {
      var name = typeof l.image === 'string' ? l.image : l.file, f = typeof name === 'string' ? files.get(name) : null;
      if (!f || f.type !== 'image' || f.part === 'thumb') { warn('An image layer whose file is not in the pack was left out.'); return null; }
      return Object.assign({ type: 'image', id: id, name: printable(l.name, 80) || 'Image', role: role, image: name }, box, {
        fit: ['cover', 'contain', 'stretch'].indexOf(l.fit) >= 0 ? l.fit : 'stretch', fx: tplNum(l.fx, 0, 1, 0.5), fy: tplNum(l.fy, 0, 1, 0.5),
        opacity: tplNum(l.opacity, 0, 1, 1), hidden: !!l.hidden, locked: !!l.locked });
    }
    if (l.type === 'shape') {
      return Object.assign({ type: 'shape', id: id, name: printable(l.name, 80) || 'Shape', role: role,
        shape: ['rect', 'ellipse', 'line'].indexOf(l.shape) >= 0 ? l.shape : 'rect' }, box, {
        fill: typeof l.fill === 'string' && HEX_RE.test(l.fill) ? l.fill : null, stroke: typeof l.stroke === 'string' && HEX_RE.test(l.stroke) ? l.stroke : null,
        strokeWidth: tplNum(l.strokeWidth, 0, 0.2, 0), radius: tplNum(l.radius, 0, 0.5, 0), opacity: tplNum(l.opacity, 0, 1, 1),
        hidden: !!l.hidden, locked: !!l.locked });
    }
    warn('A layer of an unknown kind was left out.');
    return null;
  }
  function tplPage(p, doc, files, fontKeys, warn) {
    if (!p || typeof p !== 'object') throw tplError('invalid', 'a page is not an object');
    var art = null, artPx = null;
    if (p.art != null) {
      var f = typeof p.art === 'string' ? files.get(p.art) : null, px = p.artPx || {};
      if (!f || f.type !== 'image' || (f.part !== 'art' && f.part !== 'page')) throw tplError('invalid', 'the artwork is missing');
      if (!(Math.abs(+px.w - f.w) <= 1 && Math.abs(+px.h - f.h) <= 1)) throw tplError('invalid', 'the artwork size does not match artPx');
      if (Math.abs((f.w / f.h) / (doc.w / doc.h) - 1) > 0.005) throw tplError('invalid', 'the artwork does not have the document shape');
      art = p.art; artPx = { w: f.w, h: f.h };
    }
    var raw = Array.isArray(p.layers) ? p.layers : [];
    if (raw.length > TPL_LIMITS.layers) throw tplError('too-large', 'too many layers');
    var layers = [], bakedInArt = [];
    raw.forEach(function (l) { var o = tplLayer(l, files, fontKeys, warn, bakedInArt); if (o) layers.push(o); });
    // v1 packs listed wording kept in the art (baked[]) instead of carrying twins.
    (Array.isArray(p.baked) ? p.baked : []).concat(Array.isArray(p.bakedInArt) ? p.bakedInArt : []).forEach(function (b) {
      var r = printable(typeof b === 'string' ? b : b && b.role, 40);
      if (r && bakedInArt.indexOf(r) < 0) bakedInArt.push(r);
    });
    // gradients[] names the roles Canva fills with a gradient; v2+ packs carry the stops on the layer itself, v1 had
    // only the flags. A role without stops on its layer draws in its single colour.
    var gradientsDropped = (Array.isArray(p.gradients) ? p.gradients : []).some(function (g) {
      var r = g && (typeof g === 'string' ? g : g.role);
      return !layers.some(function (l) { return l.role === r && l.gradient; });
    });
    if (gradientsDropped) warn('Gradient colours are not in this pack: those words draw in a single colour.');
    var fields = Array.isArray(p.fields) ? p.fields : [];
    if (fields.length > TPL_LIMITS.fields) throw tplError('too-large', 'too many signature fields');
    var slots = p.slots && typeof p.slots === 'object' ? p.slots : {};
    // The artwork without Canva's sample logo inside the logo slot, so a cover's own logo never sits on it.
    var lp = slots.logoPatch && typeof slots.logoPatch === 'object' ? slots.logoPatch : null, lpRect = lp && tplRect(lp.rect);
    var lpFile = lp && typeof lp.image === 'string' ? files.get(lp.image) : null;
    var logoPatch = lpRect && lpFile && lpFile.part === 'patch' ? { rect: lpRect, image: lp.image } : null;
    if (lp && !logoPatch) warn('The logo patch is missing: a cover logo would sit on the design\'s sample logo.');
    return {
      name: printable(p.name, 120) || 'Page', bg: typeof p.bg === 'string' && HEX_RE.test(p.bg) ? p.bg : '#FFFFFF', art: art, artPx: artPx,
      layers: layers,
      fields: fields.filter(function (f) { return f && typeof f === 'object'; }).map(function (f, i) {
        return { slot: Number.isInteger(f.slot) && f.slot >= 1 ? f.slot : i + 1, name: printable(f.name, 120), title: printable(f.title, 120),
          cx: tplNum(f.cx, 0, 1, 0.5), cy: tplNum(f.cy, 0, 1, 0.8), h: tplNum(f.h, 0.025, 0.45, 0.1), aspect: tplNum(f.aspect, 0.5, 12, 3) };
      }),
      slots: { logo: tplRect(slots.logo), seal: tplRect(slots.seal), logoPatch: logoPatch },
      omitted: (Array.isArray(p.omitted) ? p.omitted : []).slice(0, 50).map(function (x) {
        return typeof x === 'string' ? { role: printable(x, 40) } : { role: printable(x && x.role, 40), reason: printable(x && (x.reason || x.note || x.why), 200) };
      }).filter(function (x) { return x.role; }),
      sampleSignatures: (Array.isArray(p.sampleSignatures) ? p.sampleSignatures : []).slice(0, 50).filter(function (s) { return s && Number.isInteger(s.slot); })
        .map(function (s) { return { slot: s.slot, inArt: s.inArt !== false }; }),
      bakedInArt: bakedInArt, gradientsDropped: gradientsDropped
    };
  }
  function tplNormalize(raw, files, warn) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.format !== 'showave-sign-template') throw tplError('not-a-pack', 'format');
    if (typeof raw.version === 'number' && raw.version > 1) throw tplError('newer');
    if (raw.version !== 1) throw tplError('invalid', 'version');
    var d = raw.doc || {}, L = SS.DOC_LIMITS;
    function mm(v) { return typeof v === 'number' && isFinite(v) && v >= L.min && v <= L.max; }
    if (!mm(d.w) || !mm(d.h)) throw tplError('invalid', 'the document size is out of range');
    var doc = { w: d.w, h: d.h, orientation: d.w >= d.h ? 'landscape' : 'portrait', dpi: U.clamp(Math.round(+d.dpi || 300), 72, 1200) };
    var rawFonts = raw.fonts == null ? [] : raw.fonts;
    if (!Array.isArray(rawFonts)) throw tplError('invalid', 'fonts is not a list');
    if (rawFonts.length > TPL_LIMITS.fonts) throw tplError('too-large', 'too many fonts');
    var fonts = [], fontKeys = Object.create(null), faceCount = 0;
    rawFonts.forEach(function (f, i) {
      if (!f || typeof f.key !== 'string' || !FONT_ID_RE.test(f.key) || fontKeys[f.key]) { warn('Font ' + (i + 1) + ' has an invalid or repeated key and was left out.'); return; }
      var family = printable(f.family, 100) || f.key, faces = [], seen = {};
      (Array.isArray(f.faces) ? f.faces : []).slice(0, TPL_LIMITS.facesPerFont).forEach(function (face) {
        var r = face && weightRange(face.weight), style = face && (face.style == null ? 'normal' : face.style);
        var file = face && typeof face.file === 'string' ? files.get(face.file) : null;
        if (!r || ['normal', 'italic', 'oblique'].indexOf(style) < 0 || !file || file.type !== 'font') { warn('A face of ' + family + ' is missing or invalid and was left out.'); return; }
        var w = r[0] === r[1] ? String(r[0]) : r[0] + ' ' + r[1];
        if (seen[w + style]) return;
        seen[w + style] = true;
        faces.push({ weight: w, style: style, file: face.file });
      });
      faceCount += faces.length;
      var lic = typeof f.licence === 'string' && files.get(f.licence) && files.get(f.licence).type === 'text' ? f.licence : null;
      if (f.licence && !lic) warn('The licence of ' + family + ' is missing from the pack.');
      fontKeys[f.key] = true;
      fonts.push({ key: f.key, family: family, fallback: FONT_BUILTIN.indexOf(f.fallback) >= 0 ? f.fallback : 'sans', faces: faces, licence: lic });
    });
    if (faceCount > TPL_LIMITS.faces) throw tplError('too-large', 'too many font faces');
    if (!Array.isArray(raw.pages) || !raw.pages.length) throw tplError('invalid', 'no pages');
    if (raw.pages.length > TPL_LIMITS.pages) throw tplError('too-large', 'too many pages');
    var pages = raw.pages.map(function (p) { return tplPage(p, doc, files, fontKeys, warn); });
    var fid = raw.fidelity && typeof raw.fidelity === 'object' ? raw.fidelity : {}, ov = fid.overall || {};
    var v1 = pages.some(function (p) { return p.bakedInArt.length && !p.layers.some(function (l) { return l.baked; }); });
    var st = raw.settings && typeof raw.settings === 'object' ? raw.settings : {}, src = raw.source && typeof raw.source === 'object' ? raw.source : {};
    return {
      format: 'showave-sign-template', version: 1, id: printable(raw.id, 80) || 'template', name: printable(raw.name, 200) || 'Template',
      category: printable(raw.category, 80),
      source: { kind: printable(src.kind, 40), template: printable(src.template, 80), design: printable(src.design, 80), note: printable(src.note, 400) },
      doc: doc, fonts: fonts, pages: pages,
      settings: { captions: ['none', 'names', 'titles'].indexOf(st.captions) >= 0 ? st.captions : null,
        fieldStyle: ['line', 'floating'].indexOf(st.fieldStyle) >= 0 ? st.fieldStyle : null },
      builder: fid.builder === 'v2' ? 'v2' : v1 || !fid.builder ? 'v1' : printable(fid.builder, 20),
      fidelity: { overall: typeof ov.mean === 'number' && isFinite(ov.mean) ? { mean: ov.mean, changed: tplNum(ov.changed, 0, 100, null) } : null }
    };
  }

  // Files a page of a pack needs in the project, in upload order: font faces (small), patches, images, then the art.
  // withLogo: a cover that places a logo also needs the logo-slot patch.
  function tplNeeds(pack, pageIndex, withLogo) {
    var t = pack.template, page = t.pages[pageIndex], out = [], seen = Object.create(null), used = Object.create(null);
    function add(name, part, extra) { if (!name || seen[name]) return; seen[name] = true; out.push(Object.assign({ name: name, part: part }, extra || {})); }
    page.layers.forEach(function (l) { if (l.type === 'text') used[l.font] = true; });
    t.fonts.forEach(function (f) { if (used[f.key]) f.faces.forEach(function (face) { add(face.file, 'font', { font: f.key }); }); });
    page.layers.forEach(function (l) { if (l.unbake) add(l.unbake.image, 'patch', { role: l.role || 'text' }); });
    if (withLogo && page.slots.logo && page.slots.logoPatch) add(page.slots.logoPatch.image, 'patch', { role: 'logo' });
    page.layers.forEach(function (l) { if (l.type === 'image') add(l.image, 'image', { role: l.role || 'image' }); });
    if (page.art) add(page.art, 'art');
    return out;
  }
  function tplProjectEmpty(state) {
    var pages = state.content.pages || [];
    if (pages.length > 1 || (pages[0] && pages[0].layers && pages[0].layers.length)) return false;
    return M.list(state).every(function (s) { return !s.signature && !(s.marker && M.page(state, s.marker.page)); });
  }
  // The pack's size as a document, snapped to a preset within 0.5 mm (either orientation); the project's dpi is kept.
  function tplMatchDoc(state, d) {
    var land = d.w >= d.h, lo = Math.min(d.w, d.h), hi = Math.max(d.w, d.h), dpi = state.doc.dpi || 300;
    for (var i = 0; i < SS.DOC_PRESETS.length; i++) {
      var P = SS.DOC_PRESETS[i], plo = Math.min(P.w, P.h), phi = Math.max(P.w, P.h);
      if (Math.abs(plo - lo) <= 0.5 && Math.abs(phi - hi) <= 0.5) return { preset: P.id, w: land ? phi : plo, h: land ? plo : phi, orientation: land ? 'landscape' : 'portrait', dpi: dpi };
    }
    return { preset: 'custom', w: Math.round(d.w * 10) / 10, h: Math.round(d.h * 10) / 10, orientation: land ? 'landscape' : 'portrait', dpi: dpi };
  }
  // The pack's art contained in the project's page, in page fractions; k scales type sizes (fractions of the short side).
  function tplArtRect(doc, d) {
    var W = doc.w, H = doc.h, a = d.w / d.h, w = W, h = W / a;
    if (h > H) { h = H; w = H * a; }
    return { x: (W - w) / 2 / W, y: (H - h) / 2 / H, w: w / W, h: h / H, k: Math.min(w, h) / Math.min(W, H) };
  }
  function tplSha(blob) {
    return blob.arrayBuffer().then(function (buf) { return global.crypto.subtle.digest('SHA-256', buf); }).then(function (h) {
      return 'm' + Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 24);
    });
  }
  function tplBase(name) { return name.slice(name.lastIndexOf('/') + 1); }
  /* A pack layer is a block when its text has line breaks or Canva set it on more than one line (tpl.lines): the v2.4
     converter writes a justified paragraph's soft wraps as spaces (SIGN-TEMPLATES §12.6 ask 1), so "no \n" no longer
     means one line. softWrapped: Canva wrapped it at its frame width, so its explicit lines are not designed lines. */
  function tplMultiLine(l) { return l.text.indexOf('\n') >= 0 || !!(l.tpl && l.tpl.lines > 1); }
  function tplSoftWrapped(l) { return !!(l.tpl && l.tpl.lines > l.text.split('\n').length); }
  /* Sample text renders as designed (SIGN-TEMPLATES §4.4). A pack's fitW is Canva's frame width, but the converter
     shares one size across a signatory pair and substitutes fonts, so a sample line can be a few percent wider than
     its frame and would shrink on import. Once the project's faces have loaded, every shrink-to-fit layer whose sample
     text (the pack's own wording) is wider than its fitW gets fitW widened to exactly that width: the design shows
     unchanged, and only longer real names shrink. state is the record after the import batch; packPage the pack page. */
  function tplKeepSample(state, page, packPage, project) {
    var fitting = page.layers.filter(function (l) { return l.type === 'text' && l.fit === 'shrink' && l.tpl; });
    var ids = fitting.map(function (l) { return l.font; }).filter(function (id, i, a) { return fontEntry(state, id) && a.indexOf(id) === i; });
    if (!fitting.length) return Promise.resolve([]);
    return SS.fonts.ensure({ state: state, project: project }, ids, { timeout: 3000 }).then(function () {
      var out = [], d = M.pageDoc(state, page), m = Math.min(d.w, d.h), ctx = fitCtx || (fitCtx = SS.canvas(4, 4).getContext('2d'));   // its own size (sign-page-sizes)
      fitting.forEach(function (l) {
        var src = packPage.layers.filter(function (x) { return x.id && x.id === l.tpl.id; })[0];
        var F = resolveFont(state, l.font, l.weight, l.italic);
        if (!src || (F.project && F.status !== 'loaded')) return;   // cannot measure the real face: keep the pack's value
        // A paragraph Canva wrapped at its frame: its one explicit "line" is the whole paragraph, so widening to it would
        // set the paragraph on one line across the page. Its frame width (w, or fitW) is the designed wrap width.
        if (tplSoftWrapped(src)) return;
        var sp = l.spacing || 0, T = typeOf(l);
        // The widest explicit line of text at k times the layer's size, as a fraction of the page width.
        function need(text, k) {
          var px = k * (l.size || 0.05) * FIT_U0, spx = 0, widest = 0;
          ctx.font = fontString(F, px);
          if ('letterSpacing' in ctx) { ctx.letterSpacing = (sp * px).toFixed(2) + 'px'; spx = parseFloat((sp * px).toFixed(2)); }
          setType(ctx, T, px);
          textLinesX(ctx, text, Infinity, T).lines.forEach(function (line) { widest = Math.max(widest, naturalWidth(ctx, line, spx, T)); });
          return widest / FIT_U0 * (1 + 1e-3) * m / d.w;
        }
        var n1 = need(src.upper ? src.text.toUpperCase() : src.text, 1), has = typeof l.fitW === 'number' ? l.fitW : l.w;
        if (n1 > has) { out.push({ id: l.id, role: l.role || '', from: has, to: n1 }); l.fitW = has = n1; }
        // Cover wording (a product title in a frame sized for a sample name, a long date in a frame for a short one):
        // when the frame would need less than half the size, the line may use the layer's whole box, which the
        // converter runs to the free margins. Below that it shrinks to its floor (pageOps).
        if (l.tpl.cover && l.maxLines === 1) {
          var n2 = Math.min(+l.w || 0, need(layerText(state, l), 0.5));
          if (n2 > has) { out.push({ id: l.id, role: l.role || '', from: has, to: n2, cover: true }); l.fitW = n2; }
        }
      });
      return out;
    });
  }
  function tplFaceSet(faces) { return faces.map(function (f) { return f.mediaId + ':' + f.weight + ':' + f.style; }); }

  SS.templates = {
    LIMITS: TPL_LIMITS,
    COVER_MAP: COVER_MAP,
    MESSAGES: TPL_MESSAGES,

    /* read(blob, {signal}) -> Promise<{template, files: Map(name -> {name, type, part, bytes, crc, mime, blob, w?, h?, text?}),
       thumb, licenceText, meta, warnings, ignored}>. Reads the ZIP's tail, its central directory and one local
       header per used entry (stored entries become zero-copy Blob slices), CRC-checks every used entry in 4 MB
       chunks, and validates everything against LIMITS. Rejects with err.code not-a-pack | too-large | damaged |
       unsafe | newer | invalid and one user sentence (err.detail says what exactly). */
    read: function (blob, opts) {
      opts = opts || {};
      var LIM = TPL_LIMITS, signal = opts.signal, files = new Map(), warnings = [], ignored = [], cdOff = 0;
      function check() {
        if (signal && signal.aborted) { var e = new Error('The template import was cancelled.'); e.name = 'AbortError'; e.code = 'aborted'; throw e; }
      }
      function warn(w) { if (warnings.indexOf(w) < 0 && warnings.length < 100) warnings.push(w); }
      function ruleOf(name) { for (var i = 0; i < TPL_RULES.length; i++) if (TPL_RULES[i].re.test(name)) return TPL_RULES[i]; return null; }
      function crcChunks(b) {
        var crc = 0, off = 0, head = null;
        function step() {
          check();
          if (off >= b.size) return Promise.resolve({ crc: crc, head: head || new Uint8Array(0) });
          var end = Math.min(b.size, off + LIM.chunk);
          return b.slice(off, end).arrayBuffer().then(function (buf) {
            var u8 = new Uint8Array(buf);
            if (!head) head = u8.slice(0, 262144);
            crc = crc32(u8, crc);
            off = end;
            return step();
          });
        }
        return step();
      }
      function readEntry(e) {
        check();
        var r = e.rule, cap = LIM[r.cap], ext = e.name.slice(e.name.lastIndexOf('.') + 1).toLowerCase(), mime = TPL_MIME[ext] || 'application/octet-stream';
        if (e.usize > cap) throw tplError('too-large', e.name + ' is over its limit');
        if (e.method !== 0 && e.method !== 8) throw tplError('unsafe', e.name + ' uses an unsupported compression');
        if (e.method === 0 && e.csize !== e.usize) throw tplError('damaged', e.name);
        if (e.method === 8 && e.usize > LIM.ratio * Math.max(1, e.csize)) throw tplError('too-large', e.name + ' inflates too far');
        return blob.slice(e.lho, e.lho + 30 + e.raw.length).arrayBuffer().then(function (hb) {
          var dv = new DataView(hb);
          if (hb.byteLength < 30 + e.raw.length || dv.getUint32(0, true) !== 0x04034b50) throw tplError('damaged', 'local header of ' + e.name);
          var lflags = dv.getUint16(6, true), dd = lflags & 8, lnl = dv.getUint16(26, true), lxl = dv.getUint16(28, true);
          var nameSame = lnl === e.raw.length;
          for (var i = 0; nameSame && i < lnl; i++) if (dv.getUint8(30 + i) !== e.raw[i]) nameSame = false;
          if (!nameSame || (lflags & 1) || dv.getUint16(8, true) !== e.method ||
            (!dd && (dv.getUint32(18, true) !== e.csize || dv.getUint32(22, true) !== e.usize || dv.getUint32(14, true) !== e.crc))) {
            throw tplError('unsafe', 'the local header of ' + e.name + ' disagrees with the directory');
          }
          var start = e.lho + 30 + lnl + lxl, end = start + e.csize;
          if (end > cdOff) throw tplError('damaged', e.name + ' runs past its end');
          var data = blob.slice(start, end), info = { name: e.name, type: r.type, part: r.part, bytes: e.usize, crc: e.crc, mime: mime };
          var whole = r.type === 'json' || r.type === 'text' || e.method === 8;
          var got = !whole ? crcChunks(data) : (e.method === 8 ? tplInflate(data, Math.min(cap, e.usize), check) : data.arrayBuffer().then(function (b) { return new Uint8Array(b); }))
            .then(function (u8) {
              if (u8.length !== e.usize) throw tplError('damaged', e.name + ' has the wrong size');
              info.u8 = u8;
              return { crc: crc32(u8), head: u8.subarray(0, 262144) };
            });
          return got.then(function (c) {
            if (c.crc !== e.crc) throw tplError('damaged', 'the checksum of ' + e.name + ' does not match');
            if (!tplMagic(ext, c.head)) throw tplError('unsafe', e.name + ' is not the kind of file its name says');
            if (r.type === 'image') {
              var size = tplImageSize(ext, c.head);
              if (!size || !size.w || !size.h) throw tplError('invalid', 'the size of ' + e.name + ' cannot be read');
              if (size.w > LIM.artSide || size.h > LIM.artSide || size.w * size.h > LIM.artPixels) throw tplError('too-large', e.name + ' has too many pixels');
              info.w = size.w; info.h = size.h;
            }
            if (r.type === 'json' || r.type === 'text') {
              try { info.text = new TextDecoder('utf-8', { fatal: true }).decode(info.u8); } catch (err) { throw tplError('invalid', e.name + ' is not UTF-8 text'); }
            }
            info.blob = info.u8 ? new Blob([info.u8], { type: mime }) : data.slice(0, data.size, mime);
            delete info.u8;
            files.set(e.name, info);
          });
        });
      }
      return Promise.resolve().then(function () {
        if (!blob || typeof blob.slice !== 'function' || typeof blob.size !== 'number') throw tplError('not-a-pack', 'not a file');
        if (blob.size > LIM.packBytes) throw tplError('too-large');
        if (blob.size < 22) throw tplError('not-a-pack', 'too small');
        var tail = Math.max(0, blob.size - 65557);
        return blob.slice(tail, blob.size).arrayBuffer().then(function (buf) {
          check();
          var dv = new DataView(buf), at = -1;
          for (var i = buf.byteLength - 22; i >= 0; i--) {
            if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === buf.byteLength) { at = i; break; }
          }
          if (at < 0) throw tplError('not-a-pack', 'no ZIP directory');
          if (at >= 20 && dv.getUint32(at - 20, true) === 0x07064b50) throw tplError('unsafe', 'zip64');
          var n = dv.getUint16(at + 10, true), cdSize = dv.getUint32(at + 12, true);
          cdOff = dv.getUint32(at + 16, true);
          if (dv.getUint16(at + 4, true) || dv.getUint16(at + 6, true) || dv.getUint16(at + 8, true) !== n) throw tplError('unsafe', 'multi-disk');
          if (n === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF) throw tplError('unsafe', 'zip64');
          if (n > LIM.entries) throw tplError('too-large', 'too many entries');
          if (cdOff + cdSize > tail + at) throw tplError('damaged', 'the directory is out of range');
          return blob.slice(cdOff, cdOff + cdSize).arrayBuffer().then(function (cd) { return { cd: cd, n: n }; });
        });
      }).then(function (z) {
        check();
        var dv = new DataView(z.cd), p = 0, list = [], seen = Object.create(null), total = 0, utf8 = new TextDecoder('utf-8', { fatal: true });
        for (var k = 0; k < z.n; k++) {
          if (p + 46 > dv.byteLength || dv.getUint32(p, true) !== 0x02014b50) throw tplError('damaged', 'the directory');
          var made = dv.getUint16(p + 4, true), flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
          var crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
          var nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
          var diskStart = dv.getUint16(p + 34, true), ext = dv.getUint32(p + 38, true), lho = dv.getUint32(p + 42, true);
          if (p + 46 + nl + xl + cl > dv.byteLength) throw tplError('damaged', 'the directory');
          var raw = new Uint8Array(z.cd, p + 46, nl), name;
          try { name = flags & 0x800 ? utf8.decode(raw) : String.fromCharCode.apply(null, raw); } catch (err) { throw tplError('unsafe', 'an entry name is not UTF-8'); }
          for (var xp = p + 46 + nl, xe = xp + xl; xp + 4 <= xe; xp += 4 + dv.getUint16(xp + 2, true)) {
            if (dv.getUint16(xp, true) === 0x0001) throw tplError('unsafe', 'zip64');
          }
          p += 46 + nl + xl + cl;
          if (flags & 1) throw tplError('unsafe', name + ' is encrypted');
          if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || lho === 0xFFFFFFFF) throw tplError('unsafe', 'zip64');
          if (diskStart) throw tplError('unsafe', 'multi-disk');
          if (((made >> 8) === 3 && ((ext >>> 16) & 0xF000) === 0xA000) || (ext & 0x400)) throw tplError('unsafe', name + ' is a link');
          var dir = name.charAt(name.length - 1) === '/' && usize === 0, bare = dir ? name.slice(0, -1) : name;
          if (!tplNameOk(bare, raw.length) || TPL_BLOCKED.test(bare)) throw tplError('unsafe', 'entry ' + name);
          if (seen[name.toLowerCase()]) throw tplError('unsafe', name + ' is in the pack twice');
          seen[name.toLowerCase()] = true;
          total += usize;
          if (total > LIM.totalBytes) throw tplError('too-large', 'the files are too large together');
          if (dir) continue;
          var rule = ruleOf(name);
          if (!rule) { ignored.push(name); continue; }
          list.push({ name: name, raw: raw, flags: flags, method: method, crc: crc, csize: csize, usize: usize, lho: lho, rule: rule });
        }
        if (!list.some(function (e) { return e.name === 'template.json'; })) throw tplError('not-a-pack', 'no template.json');
        if (list.filter(function (e) { return e.rule.type === 'font'; }).length > LIM.faces) throw tplError('too-large', 'too many font files');
        return list.reduce(function (prev, e) { return prev.then(function () { return readEntry(e); }); }, Promise.resolve());
      }).then(function () {
        check();
        var raw = tplParseJSON(files.get('template.json').text), template = tplNormalize(raw, files, warn);
        var lic = files.get('LICENCE.txt') || files.get('LICENSE.txt'), thumb = files.get('thumb.jpg') || files.get('thumb.png');
        return { template: template, files: files, thumb: thumb ? thumb.blob : null, licenceText: lic ? lic.text.slice(0, LIM.licenceBytes) : '',
          meta: SS.templates.meta(template), warnings: warnings, ignored: ignored };
      });
    },

    // The gallery summary of a template (the service's GET templates mirrors it in Python).
    meta: function (t) {
      var page = t && t.pages && t.pages[0] || {}, layers = (page.layers || []).filter(function (l) { return l && l.type === 'text'; });
      function exactOf(l) { return (l.tpl ? l.tpl.exactFont : l.exactFont) !== false; }
      function roles(test) { var out = []; layers.forEach(function (l) { if (l.role && test(l) && out.indexOf(l.role) < 0) out.push(l.role); }); return out; }
      var live = roles(function (l) { return !l.hidden && !l.baked; }), baked = roles(function (l) { return !!l.baked && !!l.unbake; });
      var heading = baked.indexOf('heading') >= 0 ? 'editable' : live.indexOf('heading') >= 0 ? 'live' : 'art';
      var fonts = Array.isArray(t && t.fonts) ? t.fonts : [], doc = t && t.doc || {};
      function familyOf(key) { for (var i = 0; i < fonts.length; i++) if (fonts[i] && fonts[i].key === key) return fonts[i].family || ''; return ''; }
      return { id: t && t.id || '', name: t && t.name || '', category: t && t.category || '', doc: { w: doc.w, h: doc.h },
        orientation: doc.w >= doc.h ? 'landscape' : 'portrait', signers: (page.fields || []).length,
        fonts: fonts.map(function (f) { return { family: f.family, exact: layers.filter(function (l) { return l.font === f.key; }).every(exactOf) }; }),
        live: live, baked: baked, bakedInArt: (page.bakedInArt || []).slice(),
        substitutes: layers.filter(function (l) { return !exactOf(l); }).map(function (l) {
          return { role: l.role || '', canvaFont: (l.tpl ? l.tpl.canvaFont : l.canvaFont) || '', family: familyOf(l.font) };
        }),
        cover: { ready: heading !== 'art', heading: heading } };
    },

    /* plan(state, pack, opts) -> {placement, doc, art, k, files, page}: pure. Placement: 'page' when the shapes agree
       within 0.5 %, else 'match' (the document takes the pack's size) for an empty project or when asked, else 'fit'
       (the art contained in the page). files: what this page needs, with opts.ids (name -> content id, when the
       caller could hash them) marking the ones the project already has, which are not uploaded again. */
    plan: function (state, pack, opts) {
      opts = opts || {};
      var t = pack.template, pi = opts.page || 0, page = t.pages[pi];
      if (!page) throw tplError('invalid', 'the pack has no page ' + (pi + 1));
      var same = Math.abs((t.doc.w / t.doc.h) / (state.doc.w / state.doc.h) - 1) <= 0.005;
      // Each page its own size (sign-page-sizes-2026-11-22): a design of another shape than the document gets a page of
      // its own size ('own'), never fitted inside the document's page with white bands ('fit' only when asked for). An
      // empty project asked nothing takes the design's size as its document ('match'); asked for the page ('page', the
      // New project form's size), the document keeps its size and the page takes the design's.
      var want = opts.matchDocument ? 'match' : ['page', 'match', 'fit', 'own'].indexOf(opts.placement) >= 0 ? opts.placement : 'auto';
      var placement = want === 'auto' ? (same ? 'page' : tplProjectEmpty(state) ? 'match' : 'own') : (want === 'page' || want === 'own') ? (same ? 'page' : 'own') : want;
      var doc = placement === 'match' ? tplMatchDoc(state, t.doc) : null;
      var size = placement === 'own' ? tplMatchDoc(state, t.doc) : null;
      var A = placement === 'fit' ? tplArtRect(state.doc, t.doc) : { x: 0, y: 0, w: 1, h: 1, k: 1 };
      var have = {}, ids = opts.ids || {};
      (state.content.media || []).forEach(function (m) { if (m && m.id) have[m.id] = m; });
      fontEntries(state).forEach(function (e) { e.faces.forEach(function (f) { if (!have[f.mediaId]) have[f.mediaId] = { id: f.mediaId, kind: 'font', file: f.file, bytes: f.bytes }; }); });
      var files = tplNeeds(pack, pi, !!(opts.cover && opts.cover.logoMediaId && M.media(state, opts.cover.logoMediaId))).map(function (f) {
        var info = pack.files.get(f.name), id = ids[f.name] || null, existing = id && have[id] ? have[id] : null;
        return Object.assign(f, { bytes: info.bytes, mime: info.mime, w: info.w || null, h: info.h || null, mediaId: id, existing: existing, upload: !existing });
      });
      return { placement: placement, doc: doc, size: size ? { w: size.w, h: size.h, preset: size.preset } : null, art: A, k: A.k, files: files, page: pi };
    },

    /* pageOps(state, pack, uploaded, opts) -> {label, ops, require, pageId, signerIds, fontIds, mediaIds, report,
       placement, docChanged}: pure apart from new ids (opts.uid). uploaded: Map | {name -> media record from POST
       media}. Ops in SIGN-TEMPLATES §1.6 order: fonts, media, doc, event, page, signers and order. */
    pageOps: function (state, pack, uploaded, opts) {
      opts = opts || {};
      var t = pack.template, plan = opts.plan || SS.templates.plan(state, pack, opts), page = t.pages[plan.page];
      var uid = opts.uid || U.uid, ops = [], require = [], warnings = [], cover = opts.cover || null, packName = opts.packName || '';
      var report = { substitutes: [], snapped: [], omitted: page.omitted.slice(), bakedInArt: page.bakedInArt.slice(),
        sampleSignaturesInArt: page.sampleSignatures.filter(function (s) { return s.inArt; }).map(function (s) { return s.slot; }),
        effectsDropped: [], mixed: [], heading: null };
      function got(name) { return uploaded instanceof Map ? uploaded.get(name) : uploaded && uploaded[name]; }
      var S = SS.ops.set;

      // 1. fonts: reuse an entry with the same faces, merge a subset, rename on different bytes (f-poppins-2, ...).
      var rawFonts = Array.isArray(state.content.fonts) ? state.content.fonts : null, entries = fontEntries(state);
      var next = (rawFonts || []).slice(), changed = false, added = [], idMap = Object.create(null), fontIds = [];
      var used = Object.create(null);
      page.layers.forEach(function (l) { if (l.type === 'text') used[l.font] = true; });
      t.fonts.forEach(function (f) {
        if (!used[f.key]) return;
        var faces = [];
        f.faces.forEach(function (face) {
          var up = got(face.file);
          if (!up || !up.id) { warnings.push('A face of ' + f.family + ' could not be stored.'); return; }
          faces.push({ weight: face.weight, style: face.style, mediaId: up.id, file: up.file, bytes: up.bytes || 0, name: tplBase(face.file) });
        });
        if (!faces.length) { idMap[f.key] = f.fallback; warnings.push(f.family + ' could not be stored: its text uses ' + SS.FONTS[f.fallback].label + '.'); return; }
        var mine = tplFaceSet(faces), lic = f.licence && pack.files.get(f.licence);
        for (var n = 1; n < 100; n++) {
          var id = n === 1 ? f.key : (f.key.slice(0, 60) + '-' + n), have = null, j;
          for (j = 0; j < entries.length; j++) if (entries[j].id === id) have = entries[j];
          for (j = 0; j < added.length; j++) if (added[j].id === id) have = cleanEntry(added[j]);
          if (!have) {
            var entry = { id: id, family: f.family, fallback: f.fallback, faces: faces,
              licence: lic && lic.text.length <= TPL_LIMITS.licenceBytes ? { name: tplBase(f.licence), text: lic.text } : null,
              source: { kind: 'template', template: t.id, pack: packName, at: opts.now || Date.now() } };
            if (lic && !entry.licence) warnings.push('The licence of ' + f.family + ' is too long to keep with the project.');
            added.push(entry);
            break;
          }
          var theirs = tplFaceSet(have.faces), conflict = faces.some(function (a) {
            return have.faces.some(function (b) { return a.weight === b.weight && a.style === b.style && a.mediaId !== b.mediaId; });
          });
          if (conflict) continue;
          var extra = faces.filter(function (a, i) { return theirs.indexOf(mine[i]) < 0; });
          if (extra.length) {
            // Merge the missing faces into the existing entry (whole-array set guarded by require).
            var at = -1;
            next.forEach(function (e, i) { if (e && e.id === id) at = i; });
            if (at >= 0) { next[at] = Object.assign({}, next[at], { faces: (Array.isArray(next[at].faces) ? next[at].faces : []).concat(extra) }); changed = true; }
            else added.forEach(function (e) { if (e.id === id) e.faces = e.faces.concat(extra); });
          }
          break;
        }
        idMap[f.key] = id;
        if (fontIds.indexOf(id) < 0) fontIds.push(id);
      });
      if (changed) ops.push(S(['content', 'fonts'], next.concat(added)));
      else added.forEach(function (e) { ops.push(SS.ops.push(['content', 'fonts'], e)); });
      // Font ids were decided against the registry as it is now (reuse, merge, or rename on different bytes), so a batch
      // that writes the registry requires it unchanged: a concurrent import of another 'f-poppins' then gets a conflict,
      // never a second entry with the same id whose layers would draw in the first one's faces.
      if (changed || added.length) require.push({ path: ['content', 'fonts'], eq: state.content.fonts == null ? null : U.clone(state.content.fonts) });
      var finalFonts = { content: { fonts: (changed ? next : (rawFonts || [])).concat(added) } };

      // 2. media: the art and the patches (fonts never go in content.media).
      var mediaIds = [], pushed = {}, byName = {};
      plan.files.forEach(function (f) {
        if (f.part === 'font') return;
        var up = got(f.name);
        if (!up || !up.id) { if (f.part === 'art') throw tplError('invalid', 'the artwork was not stored'); warnings.push('The ' + (f.role || 'image') + ' patch could not be stored.'); return; }
        var info = pack.files.get(f.name), rec = M.media(state, up.id);
        if (!rec && !pushed[up.id]) {
          rec = { id: up.id, kind: 'image', name: t.name + (f.part === 'art' ? ' · artwork' : f.part === 'patch' ? ' · ' + f.role + ' without text' : ' · ' + f.role),
            file: up.file, w: info.w, h: info.h, bytes: up.bytes || info.bytes, mime: up.mime || info.mime,
            from: f.part === 'patch' ? { template: t.id, pack: packName, part: 'patch', role: f.role } : { template: t.id, pack: packName, part: f.part } };
          if (up.thumb) rec.thumb = up.thumb;
          ops.push(SS.ops.push(['content', 'media'], rec));
          pushed[up.id] = true;
        }
        byName[f.name] = up.id;
        if (mediaIds.indexOf(up.id) < 0) mediaIds.push(up.id);
      });

      // 3. the document size ('match'), 4. the event details (cover)
      var docChanged = false, doc = state.doc;
      if (plan.placement === 'match' && plan.doc && JSON.stringify(plan.doc) !== JSON.stringify(state.doc)) {
        doc = Object.assign({}, state.doc, plan.doc);
        ops.push(S(['doc'], doc));
        require.push({ path: ['doc'], eq: state.doc });
        docChanged = true;
      }
      var ev = state.event || {}, tokens = { org: '{org}', date: '{date}', venue: '{venue}' }, eventChanged = false;   // opts.text 'tokens'
      if (cover && cover.writeEvent !== false && !cover.literal) {
        ['title', 'subtitle', 'org', 'date', 'venue'].forEach(function (k) {
          if (cover[k] != null && String(cover[k]).slice(0, 200) !== (ev[k] || '')) { ops.push(S(['event', k], String(cover[k]).slice(0, 200))); eventChanged = true; }
        });
      }
      // cover.literal (importPack's fallback while the event details are locked on air): the cover's own wording goes
      // into its layers as text, and a detail the cover does not give keeps its event token.
      function coverText(token) {
        var key = /^\{(title|subtitle|org|date|venue)\}$/.exec(token);
        return cover && cover.literal && key && cover[key[1]] != null ? String(cover[key[1]]).slice(0, 200) : token;
      }

      // 5. the page: art, hidden patches, text in pack order, then the cover's logo
      var A = plan.art, k = plan.k, fit = plan.placement === 'fit', pageId = uid('p'), layers = [], patches = [];
      var own = plan.placement === 'own' && plan.size ? { w: plan.size.w, h: plan.size.h, preset: plan.size.preset || 'custom' } : null;   // sign-page-sizes
      function place(o) { if (fit) { o.x = A.x + o.x * A.w; o.y = A.y + o.y * A.h; o.w *= A.w; o.h *= A.h; } return o; }
      if (page.art) layers.push({ id: uid('l'), type: 'image', name: 'Artwork', role: 'art', mediaId: byName[page.art], x: A.x, y: A.y, w: A.w, h: A.h,
        fit: 'stretch', fx: 0.5, fy: 0.5, opacity: 1, hidden: false, locked: true });
      var slotIds = {}, signerIds = [], signerMode = cover && cover.signers === 'none' ? 'none' : opts.signers || 'placeholders';
      if (signerMode !== 'none') page.fields.forEach(function () { signerIds.push(uid('s')); });
      page.fields.forEach(function (f, i) { if (signerIds[i]) slotIds[f.slot] = signerIds[i]; });
      var hasRecipient = page.layers.some(function (l) { return l.type === 'text' && l.role === 'recipient'; });
      var sample = {};   // slot -> {name, title} from the pack's sample text
      var defaultHeading = (function () {
        var card = (state.scenes || []).filter(function (s) { return s && s.type === 'title' && s.card && s.card.headline; })[0];
        return card ? card.card.headline : state.event && state.event.kind === 'launch' ? 'Official Launch' : 'Signing Ceremony';
      })();
      page.layers.forEach(function (l) {
        if (l.type === 'image') {
          if (!byName[l.image]) return;
          layers.push(place({ id: uid('l'), type: 'image', name: l.name, role: l.role || undefined, mediaId: byName[l.image], x: l.x, y: l.y, w: l.w, h: l.h,
            fit: l.fit, fx: l.fx, fy: l.fy, opacity: l.opacity, hidden: l.hidden, locked: l.locked }));
          return;
        }
        if (l.type === 'shape') {
          var sh = place(Object.assign({}, l, { id: uid('l') }));
          if (!sh.role) delete sh.role;
          layers.push(sh);
          return;
        }
        var o = place({ id: uid('l'), type: 'text', name: l.name, text: l.text, x: l.x, y: l.y, w: l.w, h: l.h, size: l.size * k,
          font: idMap[l.font] || l.font, italic: l.italic, color: l.color, align: l.align, upper: l.upper, spacing: l.spacing,
          lineHeight: l.lineHeight, opacity: l.opacity, hidden: l.hidden, locked: l.locked });
        if (l.weight != null) o.weight = l.weight;
        if (l.role) o.role = l.role;
        if (l.bind) o.bind = l.bind;
        o.tpl = Object.assign({ id: l.id }, l.tpl);
        ['fit', 'maxLines', 'fitHeight', 'valign', 'alignLast', 'trimTracking', 'kerning', 'ligatures', 'wordSpacing', 'gradient', 'shadow'].forEach(function (key) { if (l[key] != null) o[key] = U.clone(l[key]); });
        if (l.fitMin != null) o.fitMin = l.fitMin * k;
        if (l.fitW != null) o.fitW = fit ? l.fitW * A.w : l.fitW;
        if (opts.fit !== 'off') {
          if (o.fit == null) {
            // Sample text renders as designed (the boxes run to the margins); fit only shrinks longer real names.
            if (!tplMultiLine(l)) { o.fit = 'shrink'; o.maxLines = 1; if (o.fitMin == null) o.fitMin = 0.5 * o.size; if (o.valign == null) o.valign = 'baseline'; }
            else { o.fit = 'shrink'; o.fitHeight = true; if (o.fitMin == null) o.fitMin = 0.7 * o.size; }
          }
          if (o.spacing && o.trimTracking == null) o.trimTracking = true;
        }
        var sig = /^sig(\d+)_(name|role|sample)$/.exec(l.role || '');
        if (sig) {
          var sid = slotIds[+sig[1]], fld = sig[2] === 'name' ? 'name' : 'title';
          if (sig[2] === 'sample') o.hidden = true;
          else if (sid) {
            sample[sig[1]] = sample[sig[1]] || {};
            sample[sig[1]][fld] = l.text;
            o.text = '{signer.' + sid + '.' + fld + '}';
            o.bind = 'signer.' + sid + '.' + fld;
          } else if (signerMode === 'none') o.hidden = true;
        }
        if (l.baked && l.unbake) {
          var patchMedia = byName[l.unbake.image];
          if (patchMedia) {
            var r = l.unbake.rect, pid = uid('l');
            patches.push(place({ id: pid, type: 'image', name: (l.role || 'Text') + ' without text', role: 'patch:' + (l.role || 'text'), mediaId: patchMedia,
              x: r[0], y: r[1], w: r[2], h: r[3], fit: 'stretch', fx: 0.5, fy: 0.5, opacity: 1, hidden: true, locked: true }));
            o.hidden = true;
            o.baked = { patch: pid, live: false };
          } else { o.hidden = true; if (l.role && report.bakedInArt.indexOf(l.role) < 0) report.bakedInArt.push(l.role); }
        }
        var designed = o.text;
        if (!cover && opts.text === 'tokens' && own(tokens, l.role)) o.text = tokens[l.role];
        if (cover) {
          var rule = own(COVER_MAP, l.role) && typeof COVER_MAP[l.role] === 'string' ? COVER_MAP[l.role] : null, live = function (text) {
            // Show the live text; a twin also shows its patch, which covers the artwork's own wording. A twin
            // without a patch stays hidden: its wording is part of the artwork and must not be drawn twice.
            if (l.baked && !o.baked) return;
            o.text = text;
            o.hidden = false;
            if (o.baked) {
              o.baked = { patch: o.baked.patch, live: true };
              patches.forEach(function (p) { if (p.id === o.baked.patch) p.hidden = false; });
            }
          };
          if (rule === 'heading') live(cover.heading != null ? String(cover.heading).slice(0, 200) : defaultHeading);
          else if (rule === 'clear') { if (o.baked) live(''); else o.hidden = true; }
          else if (rule === 'hide') o.hidden = true;
          else if (rule === 'title-or-subtitle') { if (!o.baked) o.text = coverText(hasRecipient ? '{subtitle}' : '{title}'); }
          else if (rule && !o.baked) o.text = coverText(rule);
          if (/^sig\d+_/.test(l.role || '') && signerMode === 'none') o.hidden = true;
        }
        // A pack's fitMin was measured on the certificate's own wording (often 0.8-0.97 of the size). Cover wording and
        // event tokens (text:'tokens') replace it, so a line may shrink to 0.3 of its size and a block to 0.7: a longer
        // title then stays on its line instead of wrapping into the next field. importPack also lets such a line use the
        // layer's whole box when the design's frame (fitW) would need less than half the size (tplKeepSample);
        // tpl.cover marks them (read by the import only, never by rendering).
        if (o.text !== designed && o.text && o.fit === 'shrink') {
          var floor = (tplMultiLine(l) ? 0.7 : 0.3) * o.size;
          o.fitMin = o.fitMin == null ? floor : Math.min(o.fitMin, floor);
          o.tpl.cover = true;
        }
        var exact = l.tpl && l.tpl.exactFont;
        if (exact === false) report.substitutes.push({ role: l.role || '', canvaFont: l.tpl.canvaFont || '', family: (t.fonts.filter(function (f) { return f.key === l.font; })[0] || {}).family || l.font });
        if (l.tpl && l.tpl.effects && l.tpl.effects.length) report.effectsDropped.push({ role: l.role || '', effects: l.tpl.effects.slice() });
        if (l.tpl && l.tpl.mixed) report.mixed.push(l.role || '');
        var e = fontEntry(finalFonts, o.font);
        if (e) {
          var m = snapFace(e.faces, o.weight || 400, o.italic);
          if (m && (m.weight !== (o.weight || 400) || (o.italic ? 'italic' : 'normal') !== m.face.style)) {
            report.snapped.push({ role: l.role || '', family: e.family, asked: (o.weight || 400) + (o.italic ? ' italic' : ''), used: m.weight + (m.face.style !== 'normal' ? ' ' + m.face.style : '') });
          }
        }
        layers.push(o);
      });
      Array.prototype.splice.apply(layers, [page.art ? 1 : 0, 0].concat(patches));   // patches right above the art, under all text
      if (cover && cover.logoMediaId && M.media(state, cover.logoMediaId) && page.slots.logo) {
        var s = page.slots.logo, lp = page.slots.logoPatch;
        if (lp && byName[lp.image]) {
          layers.push(place({ id: uid('l'), type: 'image', name: 'Logo slot without sample logo', role: 'patch:logo', mediaId: byName[lp.image],
            x: lp.rect[0], y: lp.rect[1], w: lp.rect[2], h: lp.rect[3], fit: 'stretch', fx: 0.5, fy: 0.5, opacity: 1, hidden: false, locked: true }));
        }
        layers.push(place({ id: uid('l'), type: 'image', name: 'Logo', role: 'logo', mediaId: cover.logoMediaId, x: s[0], y: s[1], w: s[2], h: s[3],
          fit: 'contain', fx: 0.5, fy: 0.5, opacity: 1, hidden: false, locked: false }));
      }
      var settings = t.settings || {}, slotsOut = {};
      ['logo', 'seal'].forEach(function (key) {
        var s = page.slots[key];
        slotsOut[key] = s ? (fit ? [A.x + s[0] * A.w, A.y + s[1] * A.h, s[2] * A.w, s[3] * A.h] : s.slice()) : null;
      });
      var newPage = { id: pageId, name: opts.name || (cover ? 'Cover' : t.name), bg: page.bg, frame: 'none', frameColor: '#B8913A', layers: layers };
      if (own) newPage.size = own;
      if (settings.captions) newPage.captions = settings.captions;
      if (settings.fieldStyle) newPage.fieldStyle = settings.fieldStyle;
      newPage.template = { id: t.id, name: t.name, category: t.category, pack: packName, builder: t.builder, version: t.version,
        doc: { w: t.doc.w, h: t.doc.h }, placement: fit ? 'fit' : own ? 'own' : 'page', slots: slotsOut, omitted: page.omitted.slice(),
        sampleSignatures: page.sampleSignatures.slice(), fidelity: { overall: t.fidelity.overall }, bakedInArt: report.bakedInArt.slice() };
      if (cover) newPage.template.cover = true;
      ops.push(SS.ops.push(['content', 'pages'], newPage));

      // 6. signatories from the signature fields: placeholders that show the pack's sample names until real names arrive
      var aspect = own ? own.w / own.h : doc.w / doc.h, given = Array.isArray(opts.signers) ? opts.signers : null;   // the page's own shape (sign-page-sizes)
      page.fields.forEach(function (f, i) {
        var sid = signerIds[i];
        if (!sid) return;
        var g = given && given[i], smp = sample[f.slot] || {};
        var marker = { page: pageId, cx: fit ? A.x + f.cx * A.w : f.cx, cy: fit ? A.y + f.cy * A.h : f.cy, h: fit ? f.h * A.h : f.h, aspect: f.aspect };
        // A sample split over lines ("PRODUCTION\nMANAGER") is one title: its breaks become spaces and the layer wraps it.
        var one = function (v) { return printable(String(v == null ? '' : v).replace(/\s+/g, ' '), 200); };
        var signer = { id: sid, name: one(g ? g.name : smp.name != null ? smp.name : f.name), title: one(g ? g.title : smp.title != null ? smp.title : f.title),
          org: '', placeholder: !g, marker: C.clampMarker(marker, aspect), signature: null };
        ops.push(S(['signers', sid], signer));
        ops.push(SS.ops.push(['order'], sid));
      });
      if (signerMode === 'none') signerIds = [];
      report.heading = SS.templates.meta(t).cover.heading;
      return { label: (cover ? 'Create cover page: ' : 'Add page from template: ') + t.name, ops: ops, require: require, pageId: pageId,
        signerIds: signerIds, fontIds: fontIds, mediaIds: mediaIds, report: report, warnings: warnings, placement: plan.placement, docChanged: docChanged,
        eventChanged: eventChanged };
    },

    /* importPack(store, blob, opts) -> Promise<{ok, rev, pageId, signerIds, fontIds, mediaIds, placement, warnings, report}>.
       Read, plan, upload (fonts, patches, art, the art's 360 px thumb), then ONE commit. Nothing is committed until every
       file is stored. opts: {commit(label, ops, x), name, page, placement, matchDocument, signers, text, fit, cover,
       onProgress({phase, loaded, total, file}), signal, read (an earlier read() result), packName} */
    importPack: function (store, blob, opts) {
      opts = opts || {};
      var progress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {}, signal = opts.signal;
      var packName = printable(opts.packName || (blob && blob.name) || '', 200), pack, plan, uploaded = new Map();
      function check() { if (signal && signal.aborted) { var e = new Error('The template import was cancelled.'); e.name = 'AbortError'; e.code = 'aborted'; throw e; } }
      function report(phase, loaded, total, file) { try { progress({ phase: phase, loaded: loaded, total: total, file: file || null }); } catch (e) { /* the caller's problem */ } }
      var canHash = !!(global.crypto && global.crypto.subtle && global.isSecureContext !== false);
      return (opts.read ? Promise.resolve(opts.read) : SS.templates.read(blob, { signal: signal })).then(function (p) {
        pack = p;
        report('read', 1, 1);
        var needs = tplNeeds(pack, opts.page || 0, !!(opts.cover && opts.cover.logoMediaId && M.media(store.state, opts.cover.logoMediaId))), ids = {};
        if (!canHash) return ids;
        return needs.reduce(function (prev, f) {
          return prev.then(function () { check(); return tplSha(pack.files.get(f.name).blob).then(function (id) { ids[f.name] = id; }); });
        }, Promise.resolve()).then(function () { return ids; });
      }).then(function (ids) {
        plan = SS.templates.plan(store.state, pack, Object.assign({}, opts, { ids: ids }));
        var phases = { font: 'fonts', patch: 'patches', image: 'art', art: 'art' }, n = 0, total = plan.files.length;
        return plan.files.reduce(function (prev, f) {
          return prev.then(function () {
            check();
            report(phases[f.part], n, total, f.name);
            if (!f.upload) { uploaded.set(f.name, Object.assign({}, f.existing)); n++; return; }
            var params = { name: tplBase(f.name) };
            if (f.w) { params.w = f.w; params.h = f.h; }
            return SS.postBlob('media', store.params(params), pack.files.get(f.name).blob).then(function (m) { uploaded.set(f.name, m.media); n++; });
          });
        }, Promise.resolve());
      }).then(function () {
        // The art's thumbnail (the pack's own thumb.jpg shows sample text, so it is only for the gallery card).
        var art = plan.files.filter(function (f) { return f.part === 'art'; })[0], rec = art && uploaded.get(art.name);
        if (!rec || rec.thumb || typeof global.createImageBitmap !== 'function') return;
        check();
        report('thumb', 0, 1, art.name);
        var big = Math.max(art.w, art.h), o = art.w >= art.h ? { resizeWidth: Math.min(360, art.w) } : { resizeHeight: Math.min(360, art.h) };
        o.resizeQuality = 'high';
        return global.createImageBitmap(pack.files.get(art.name).blob, big > 360 ? o : {}).then(function (bmp) {
          var c = SS.canvas(bmp.width, bmp.height);
          c.getContext('2d').drawImage(bmp, 0, 0);
          if (bmp.close) bmp.close();
          return c.convertToBlob ? c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }) : new Promise(function (res) { c.toBlob(res, 'image/jpeg', 0.86); });
        }).then(function (jpeg) {
          return jpeg && SS.postBlob('media-thumb', store.params({ id: rec.id }), jpeg).then(function (r) { rec.thumb = r.thumb; });
        }).catch(function () { /* a missing thumbnail only costs the Content panel a small preview */ });
      }).then(function () {
        check();
        var commit = opts.commit || store.commit.bind(store);
        function attempt(o) {
          var built = SS.templates.pageOps(store.state, pack, uploaded, Object.assign({}, opts, o, { packName: packName }));
          // The record as it will be after this batch: measure the sample text in the project's own faces.
          var after = U.clone(store.state);
          built.ops.forEach(function (op) { SS.ops.apply(after, op); });
          var pageOp = built.ops.filter(function (op) { return op.op === 'push' && op.path.join('.') === 'content.pages'; })[0];
          var keep = opts.fit === 'off' ? Promise.resolve([]) :
            tplKeepSample(after, M.page(after, built.pageId), pack.template.pages[opts.page || 0], store.project);
          return keep.then(function (widened) {
            widened.forEach(function (w) {
              pageOp.value.layers.forEach(function (l) { if (l.id === w.id) l.fitW = w.to; });
            });
            built.report.widened = widened;
            // opts.lockReason(ops) (the studio's Studio.lockReason): a refusal known before committing takes the same
            // fallbacks below without a refused commit (and without its toast).
            var why = typeof opts.lockReason === 'function' ? opts.lockReason(built.ops) : null;
            if (why) return { ok: false, locked: true, error: String(why) };
            report('commit', 0, 1);
            return commit(opts.label || built.label, built.ops, { require: built.require, snapshotBefore: built.docChanged });
          }).then(function (r) {
            if (r && r.ok === false) {
              if (r.locked && built.docChanged) {
                // The document size is locked on air: the page takes the design's own size instead (sign-page-sizes), and says so.
                var p2 = SS.templates.plan(store.state, pack, Object.assign({}, opts, { placement: 'own', matchDocument: false, ids: {} }));
                p2.files = plan.files;
                return attempt(Object.assign({}, o, { plan: p2 })).then(function (res) { res.warnings.push('The document size is locked while on air, so this page has the design’s own size and the document stays as it is.'); return res; });
              }
              if (r.locked && built.eventChanged && opts.cover) {
                // The event details are locked on air (a title card shows them): the cover keeps its own wording as
                // text on the page instead of changing what the audience sees, and says so.
                return attempt(Object.assign({}, o, { cover: Object.assign({}, opts.cover, { literal: true }) })).then(function (res) {
                  res.warnings.push('The event details are locked while on air, so the cover shows its own wording. Edit it on the page, or update Details after the show.');
                  return res;
                });
              }
              var err = new Error(r.error || 'The signing service refused the template.');
              err.result = r;
              throw err;
            }
            report('commit', 1, 1);
            return { ok: true, rev: r && r.rev, pageId: built.pageId, signerIds: built.signerIds, fontIds: built.fontIds, mediaIds: built.mediaIds,
              placement: built.placement, warnings: pack.warnings.concat(built.warnings), report: built.report };
          });
        }
        return attempt({ plan: plan });
      });
    },

    /* unbakeOps(state, pageId, twinLayerId, live) -> {label, ops, require} | null: shows the live text and its patch
       ("Make heading editable") or hides both so the artwork's own wording shows ("Back to the designed heading").
       The pair is never drawn twice: the studio routes a twin's or a patch's eye toggle here. */
    unbakeOps: function (state, pageId, twinId, live) {
      var pi = M.pageIndex(state, pageId);
      if (pi < 0) return null;
      var layers = state.content.pages[pi].layers, li = -1, lp = -1;
      layers.forEach(function (l, i) { if (l && l.id === twinId) li = i; });
      if (li < 0 || !layers[li].baked) return null;
      var patchId = layers[li].baked.patch || null, role = layers[li].role || 'text', base = ['content', 'pages', pi, 'layers'];
      layers.forEach(function (l, i) { if (patchId && l && l.id === patchId) lp = i; });
      var ops = [SS.ops.set(base.concat([li, 'hidden']), !live)], require = [{ path: base.concat([li, 'id']), eq: twinId }];
      if (lp >= 0) { ops.push(SS.ops.set(base.concat([lp, 'hidden']), !live)); require.push({ path: base.concat([lp, 'id']), eq: patchId }); }
      ops.push(SS.ops.set(base.concat([li, 'baked']), { patch: patchId, live: !!live }));
      return { label: live ? 'Make ' + role + ' editable' : 'Back to the designed ' + role, ops: ops, require: require };
    }
  };

  /* ---------------------------------------------------------------- celebrations */
  // Time based (the same at 30, 60 or 144 Hz). Each draws on its own transparent canvas above the page and
  // clears itself, so the completed page stays visible and nothing reaches an export.
  function rng(seed) {
    var s = seed % 2147483647; if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }
  var GOLD = ['#FFD36B', '#FFE7A3', '#FFF6E0', '#FFD36B', '#3FD6C2', '#8FD3FF', '#FFC14D'];
  function fireworks(canvas, opts) {
    var ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    var duration = opts.duration, r = rng(opts.seed || (Date.now() & 0xffffff)), k = Math.min(H, W * 0.5625) / 768;
    var palette = opts.palette || GOLD, rockets = [], sparks = [];
    var plan = [0, 0.12, 0.55, 0.85, 1.15, 1.45, 1.75, 2.05, 2.35, 2.65, 2.95, 3.25, 3.55, 3.6, 3.68, 3.75].map(function (t) { return t * duration / 6000; });
    var lanes = plan.map(function (t, i) { return (i * 0.618 + r() * 0.1) % 1; });
    plan.forEach(function (t, i) {
      var finale = i >= 12;
      var kind = finale ? (i % 2 ? 'peony' : 'willow') : ['peony', 'ring', 'willow', 'peony', 'glitter'][Math.floor(r() * 5)];
      var f = opts.focus && r() < 0.72 ? opts.focus : { x: 0, w: W };
      var x0 = f.x + f.w * (0.08 + 0.84 * lanes[i]);
      rockets.push({ at: t * 1000, x0: x0, tx: x0 + (r() - 0.5) * W * 0.04, ty: H * (finale ? 0.18 + r() * 0.14 : 0.14 + r() * 0.26),
        color: palette[Math.floor(r() * palette.length)], kind: kind, big: finale ? 1.3 : 0.9 + r() * 0.35, rise: 700 + r() * 250, launched: false, burst: false, x: x0, y: H + 10 });
    });
    function explode(rk) {
      var n = Math.round((rk.kind === 'ring' ? 90 : 150) * rk.big);
      var base = (rk.kind === 'willow' ? 4.4 : rk.kind === 'ring' ? 6.2 : 5.6) * rk.big * k, second = palette[Math.floor(r() * palette.length)];
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + r() * 0.06;
        var v = rk.kind === 'ring' ? base * (0.97 + r() * 0.06) : base * (0.35 + 0.65 * Math.sqrt(r()));
        sparks.push({ x: rk.x, y: rk.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: (rk.kind === 'willow' ? 2.3 : 1.6) + r() * 0.6, age: 0,
          color: rk.kind === 'willow' ? palette[0] : (r() < 0.22 ? '#FFFFFF' : i % 3 === 0 ? second : rk.color),
          size: (1.5 + r() * 1.6) * k, drag: rk.kind === 'willow' ? 0.972 : 0.962, gravity: (rk.kind === 'willow' ? 0.06 : 0.042) * k, twinkle: rk.kind === 'glitter' || r() < 0.2 });
      }
      sparks.push({ x: rk.x, y: rk.y, vx: 0, vy: 0, life: 0.22, age: 0, color: '#FFF6E0', size: 46 * k * rk.big, flash: true, drag: 1, gravity: 0 });
    }
    return function (t, dt) {
      ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(0,0,0,' + Math.min(1, 0.16 * dt) + ')'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      var endFade = t > duration - 800 ? Math.max(0, (duration - t) / 800) : 1;
      rockets.forEach(function (rk) {
        if (t < rk.at || rk.burst) return;
        if (!rk.launched) { rk.launched = true; rk.t0 = t; }
        var p = Math.min(1, (t - rk.t0) / rk.rise), e = 1 - Math.pow(1 - p, 2.4);
        var nx = rk.x0 + (rk.tx - rk.x0) * e, ny = (H + 10) + (rk.ty - H - 10) * e;
        ctx.globalAlpha = 0.9 * endFade; ctx.strokeStyle = '#FFE7B0'; ctx.lineWidth = 2.4 * k; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(rk.x, rk.y); ctx.lineTo(nx, ny); ctx.stroke();
        rk.x = nx; rk.y = ny;
        if (p >= 1) { rk.burst = true; explode(rk); }
      });
      for (var i = sparks.length - 1; i >= 0; i--) {
        var s = sparks[i];
        s.age += dt / 60;
        if (s.age >= s.life) { sparks.splice(i, 1); continue; }
        var life = 1 - s.age / s.life;
        if (s.flash) {
          var g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.size);
          g.addColorStop(0, 'rgba(255,246,224,' + (0.32 * life * endFade) + ')'); g.addColorStop(1, 'rgba(255,246,224,0)');
          ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(s.x - s.size, s.y - s.size, s.size * 2, s.size * 2);
          continue;
        }
        s.vx *= Math.pow(s.drag, dt); s.vy = s.vy * Math.pow(s.drag, dt) + s.gravity * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        var a = Math.min(1, life * 1.4) * endFade * (s.twinkle ? 0.45 + 0.55 * Math.abs(Math.sin(t * 0.03 + i * 1.7)) : 1);
        if (a <= 0.01) continue;
        ctx.fillStyle = s.color;
        ctx.globalAlpha = a * 0.16; ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(s.x, s.y, s.size * (0.65 + 0.35 * life), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    };
  }
  function confetti(canvas, opts) {
    var ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    var duration = opts.duration, r = rng(opts.seed || (Date.now() & 0xffffff)), k = Math.min(H, W * 0.5625) / 768;
    var palette = opts.palette || ['#F2C14E', '#FFF6E0', '#3FD6C2', '#8FD3FF', '#FF7A90', '#FFFFFF'], bits = [];
    for (var i = 0; i < 260; i++) {
      bits.push({ x: r() * W, y: -r() * H * 0.9 - 20, w: (6 + r() * 8) * k, h: (10 + r() * 14) * k, vy: (1.2 + r() * 1.8) * k, vx: (r() - 0.5) * 0.8 * k,
        rot: r() * Math.PI, vr: (r() - 0.5) * 0.12, sway: r() * Math.PI * 2, color: palette[Math.floor(r() * palette.length)], delay: r() * duration * 0.35 });
    }
    return function (t, dt) {
      ctx.clearRect(0, 0, W, H);
      var endFade = t > duration - 1000 ? Math.max(0, (duration - t) / 1000) : 1;
      bits.forEach(function (b) {
        if (t < b.delay) return;
        b.sway += 0.05 * dt; b.rot += b.vr * dt;
        b.x += (b.vx + Math.sin(b.sway) * 0.9 * k) * dt; b.y += b.vy * dt;
        if (b.y > H + 30) return;
        ctx.save(); ctx.globalAlpha = endFade * 0.95; ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        ctx.scale(1, Math.abs(Math.cos(b.sway * 1.7)) * 0.8 + 0.2);
        ctx.fillStyle = b.color; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
      });
    };
  }
  function glow(canvas, opts) {
    var ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, duration = opts.duration, focus = opts.focus || { x: 0, w: W };
    return function (t) {
      ctx.clearRect(0, 0, W, H);
      var p = Math.min(1, t / duration), env = Math.sin(Math.PI * p), x = focus.x - focus.w * 0.3 + focus.w * 1.6 * p;
      var g = ctx.createLinearGradient(x - focus.w * 0.25, 0, x + focus.w * 0.25, H);
      g.addColorStop(0, 'rgba(255, 214, 120, 0)'); g.addColorStop(0.5, 'rgba(255, 228, 160, ' + (0.38 * env).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255, 214, 120, 0)');
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(focus.x, 0, focus.w, H);
      var halo = ctx.createRadialGradient(focus.x + focus.w / 2, H * 0.5, 0, focus.x + focus.w / 2, H * 0.5, Math.max(focus.w, H) * 0.6);
      halo.addColorStop(0, 'rgba(255, 236, 190, ' + (0.16 * env).toFixed(3) + ')'); halo.addColorStop(1, 'rgba(255, 236, 190, 0)');
      ctx.fillStyle = halo; ctx.fillRect(focus.x, 0, focus.w, H); ctx.globalCompositeOperation = 'source-over';
    };
  }
  /* celebrate(canvas, {style, duration ms, focus: {x, w} canvas px, seed, still, onEnd}) -> {stop} */
  SS.celebrate = function (canvas, opts) {
    opts = opts || {};
    var style = opts.style || 'fireworks', ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (style === 'none') return { stop: function () {} };
    var duration = opts.duration || 6000;
    var tick = (style === 'confetti' ? confetti : style === 'glow' ? glow : fireworks)(canvas, Object.assign({}, opts, { duration: duration }));
    var start = null, last = null, raf = 0, stopped = false;
    function finish() {
      if (stopped) return;
      stopped = true; cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (opts.onEnd) opts.onEnd();
    }
    if (opts.still != null) {   // deterministic frame for previews and checks
      for (var t = 0; t <= opts.still; t += 16.667) tick(t, 1);
      return { stop: function () { ctx.clearRect(0, 0, canvas.width, canvas.height); } };
    }
    raf = requestAnimationFrame(function frame(now) {
      if (stopped) return;
      if (start == null) { start = now; last = now; }
      tick(now - start, Math.min(50, now - last) / 16.667);
      last = now;
      if (now - start < duration) raf = requestAnimationFrame(frame); else finish();
    });
    return { stop: finish };
  };
  /* celebrate.make(style, {rect: {w, h}, seed, focus: {x, w}, durationMs, palette}) -> Motion | null ('none')
     (SHOWAVE Sign compose): the round-2 engine's time-pure celebration motion (ROUND2 K6), for the Celebration layer of
     SHOWAVE Broadcast, which draws when Broadcast composes a frame, also while its window is hidden, where animation
     frames do not run. Every particle's place at time t is worked out from t alone, so any clock lands on the same
     frame and nothing is left behind from earlier frames. Motion = {step(dtMs), freeze(tMs), draw(ctx, rect?), done,
     durationMs, t}: step and freeze only move the clock; draw paints the frame at t into ctx without clearing it.
     The audience screen keeps this release's own celebration (SS.celebrate above). */
  SS.celebrate.make = (function () {
  var FRAME_MS = 1000 / 60;
  // A spark's flight after n frames of 60 Hz: velocity times drag per frame, gravity added per frame (the sums of the
  // per-frame steps the first engine took, in closed form so any n, whole or not, costs the same).
  function sparkAt(s, n) {
    if (s.flash || n <= 0) return [s.x, s.y];
    var d = s.drag, dn = Math.pow(d, n), geo = d * (1 - dn) / (1 - d);
    return [s.x + s.vx * geo, s.y + s.vy * geo + s.gravity / (1 - d) * (n - geo)];
  }
  function fireworks(W, H, opts) {
    var duration = opts.duration, r = rng(opts.seed), k = Math.min(H, W * 0.5625) / 768;
    var palette = opts.palette || GOLD, rockets = [], sparks = [];
    var plan = [0, 0.12, 0.55, 0.85, 1.15, 1.45, 1.75, 2.05, 2.35, 2.65, 2.95, 3.25, 3.55, 3.6, 3.68, 3.75].map(function (t) { return t * duration / 6000; });
    var lanes = plan.map(function (t, i) { return (i * 0.618 + r() * 0.1) % 1; });
    plan.forEach(function (t, i) {
      var finale = i >= 12;
      var kind = finale ? (i % 2 ? 'peony' : 'willow') : ['peony', 'ring', 'willow', 'peony', 'glitter'][Math.floor(r() * 5)];
      var f = opts.focus && r() < 0.72 ? opts.focus : { x: 0, w: W };
      var x0 = f.x + f.w * (0.08 + 0.84 * lanes[i]);
      rockets.push({ at: t * 1000, x0: x0, tx: x0 + (r() - 0.5) * W * 0.04, ty: H * (finale ? 0.18 + r() * 0.14 : 0.14 + r() * 0.26),
        color: palette[Math.floor(r() * palette.length)], kind: kind, big: finale ? 1.3 : 0.9 + r() * 0.35, rise: 700 + r() * 250, i: i });
    });
    // Every burst is made up front, in the order the rockets burst, from the same seeded sequence.
    rockets.slice().sort(function (a, b) { return (a.at + a.rise) - (b.at + b.rise) || a.i - b.i; }).forEach(function (rk) {
      var n = Math.round((rk.kind === 'ring' ? 90 : 150) * rk.big), bt = rk.at + rk.rise;
      var base = (rk.kind === 'willow' ? 4.4 : rk.kind === 'ring' ? 6.2 : 5.6) * rk.big * k, second = palette[Math.floor(r() * palette.length)];
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + r() * 0.06;
        var v = rk.kind === 'ring' ? base * (0.97 + r() * 0.06) : base * (0.35 + 0.65 * Math.sqrt(r()));
        sparks.push({ at: bt, x: rk.tx, y: rk.ty, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: (rk.kind === 'willow' ? 2.3 : 1.6) + r() * 0.6,
          color: rk.kind === 'willow' ? palette[0] : (r() < 0.22 ? '#FFFFFF' : i % 3 === 0 ? second : rk.color),
          size: (1.5 + r() * 1.6) * k, drag: rk.kind === 'willow' ? 0.972 : 0.962, gravity: (rk.kind === 'willow' ? 0.06 : 0.042) * k, twinkle: rk.kind === 'glitter' || r() < 0.2 });
      }
      sparks.push({ at: bt, x: rk.tx, y: rk.ty, life: 0.22, color: '#FFF6E0', size: 46 * k * rk.big, flash: true });
    });
    function rocketAt(rk, t) {
      var p = U.clamp((t - rk.at) / rk.rise, 0, 1), e = 1 - Math.pow(1 - p, 2.4);
      return [rk.x0 + (rk.tx - rk.x0) * e, (H + 10) + (rk.ty - H - 10) * e];
    }
    return function (ctx, t) {
      var endFade = t > duration - 800 ? Math.max(0, (duration - t) / 800) : 1;
      if (endFade <= 0) return;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      rockets.forEach(function (rk) {
        if (t < rk.at || t >= rk.at + rk.rise) return;
        // The climbing shell and the streak it leaves (the last 120 ms of its path).
        var a = rocketAt(rk, Math.max(rk.at, t - 120)), b = rocketAt(rk, t);
        ctx.globalAlpha = 0.9 * endFade; ctx.strokeStyle = '#FFE7B0'; ctx.lineWidth = 2.4 * k;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      });
      for (var i = 0; i < sparks.length; i++) {
        var s = sparks[i], age = (t - s.at) / 1000;
        if (age < 0 || age >= s.life) continue;
        var life = 1 - age / s.life, n = age * 60, p = sparkAt(s, n);
        if (s.flash) {
          var g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], s.size);
          g.addColorStop(0, 'rgba(255,246,224,' + (0.5 * life * endFade) + ')'); g.addColorStop(1, 'rgba(255,246,224,0)');
          ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(p[0] - s.size, p[1] - s.size, s.size * 2, s.size * 2);
          continue;
        }
        var al = Math.min(1, life * 1.4) * endFade * (s.twinkle ? 0.45 + 0.55 * Math.abs(Math.sin(t * 0.03 + i * 1.7)) : 1);
        if (al <= 0.01) continue;
        var core = s.size * (0.65 + 0.35 * life), q = sparkAt(s, Math.max(0, n - 4));
        ctx.fillStyle = s.color; ctx.strokeStyle = s.color;
        // The halo at the light a lingering spark built up frame on frame in the first engine (matched by area lit).
        ctx.globalAlpha = Math.min(1, al); ctx.beginPath(); ctx.arc(p[0], p[1], s.size * 3.2, 0, Math.PI * 2); ctx.fill();
        // The streak a moving spark leaves: its path over the last four frames.
        if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > core) {
          ctx.globalAlpha = Math.min(1, al * 0.55); ctx.lineWidth = core * 1.6;
          ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
        }
        ctx.globalAlpha = Math.min(1, al * 1.6); ctx.beginPath(); ctx.arc(p[0], p[1], core, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    };
  }
  function confetti(W, H, opts) {
    var duration = opts.duration, r = rng(opts.seed), k = Math.min(H, W * 0.5625) / 768;
    var palette = opts.palette || ['#F2C14E', '#FFF6E0', '#3FD6C2', '#8FD3FF', '#FF7A90', '#FFFFFF'], bits = [];
    for (var i = 0; i < 260; i++) {
      bits.push({ x: r() * W, y: -r() * H * 0.9 - 20, w: (6 + r() * 8) * k, h: (10 + r() * 14) * k, vy: (1.2 + r() * 1.8) * k, vx: (r() - 0.5) * 0.8 * k,
        rot: r() * Math.PI, vr: (r() - 0.5) * 0.12, sway: r() * Math.PI * 2, color: palette[Math.floor(r() * palette.length)], delay: r() * duration * 0.35 });
    }
    return function (ctx, t) {
      var endFade = t > duration - 1000 ? Math.max(0, (duration - t) / 1000) : 1;
      if (endFade <= 0) return;
      bits.forEach(function (b) {
        if (t < b.delay) return;
        var n = (t - b.delay) / FRAME_MS, sway = b.sway + 0.05 * n, y = b.y + b.vy * n;
        if (y > H + 30) return;
        var x = b.x + b.vx * n + 0.9 * k * (Math.cos(b.sway) - Math.cos(sway)) / 0.05;
        ctx.save(); ctx.globalAlpha = endFade * 0.95; ctx.translate(x, y); ctx.rotate(b.rot + b.vr * n);
        ctx.scale(1, Math.abs(Math.cos(sway * 1.7)) * 0.8 + 0.2);
        ctx.fillStyle = b.color; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
      });
    };
  }
  function glow(W, H, opts) {
    var duration = opts.duration, focus = opts.focus || { x: 0, w: W };
    return function (ctx, t) {
      var p = Math.min(1, t / duration), env = Math.sin(Math.PI * p), x = focus.x - focus.w * 0.3 + focus.w * 1.6 * p;
      var g = ctx.createLinearGradient(x - focus.w * 0.25, 0, x + focus.w * 0.25, H);
      g.addColorStop(0, 'rgba(255, 214, 120, 0)'); g.addColorStop(0.5, 'rgba(255, 228, 160, ' + (0.38 * env).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255, 214, 120, 0)');
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(focus.x, 0, focus.w, H);
      var halo = ctx.createRadialGradient(focus.x + focus.w / 2, H * 0.5, 0, focus.x + focus.w / 2, H * 0.5, Math.max(focus.w, H) * 0.6);
      halo.addColorStop(0, 'rgba(255, 236, 190, ' + (0.16 * env).toFixed(3) + ')'); halo.addColorStop(1, 'rgba(255, 236, 190, 0)');
      ctx.fillStyle = halo; ctx.fillRect(focus.x, 0, focus.w, H); ctx.globalCompositeOperation = 'source-over';
    };
  }
  function makeMotion(style, o) {
    o = o || {};
    if (style === 'none') return null;
    var rect = o.rect || {}, W = +rect.w, H = +rect.h;
    if (!(W > 0 && H > 0)) return null;
    var duration = +o.durationMs > 0 ? +o.durationMs : 6000;
    var seed = typeof o.seed === 'string' ? parseInt(fnv1a(o.seed), 16) : (+o.seed || (Date.now() & 0xffffff));
    var model = (style === 'confetti' ? confetti : style === 'glow' ? glow : fireworks)(W, H, { duration: duration, seed: seed, focus: o.focus, palette: o.palette });
    var m = {
      style: style === 'confetti' || style === 'glow' ? style : 'fireworks', durationMs: duration, t: 0, done: false,
      freeze: function (t) { m.t = Math.max(0, +t || 0); m.done = m.t >= duration; return m; },
      step: function (dt) { return m.freeze(m.t + Math.max(0, +dt || 0)); },
      draw: function (ctx, into) {
        if (m.done) return;
        ctx.save();
        if (into && (into.x || into.y || into.w !== W || into.h !== H)) { ctx.translate(into.x || 0, into.y || 0); ctx.scale(into.w / W, into.h / H); }
        model(ctx, m.t);
        ctx.restore();
      }
    };
    return m;
  }
  return makeMotion;
  })();

  /* ---------------------------------------------------------------- QR */
  // SHOWAVE's bundled QR generator (openlive-qrcode.js, MIT).
  SS.qr = {
    matrix: function (text, ecl) {
      if (typeof global.qrcode !== 'function') return null;
      var q = global.qrcode(0, ecl || 'M');
      q.addData(String(text || ''), 'Byte');
      q.make();
      return q;
    },
    draw: function (ctx, text, x, y, size, opts) {
      opts = opts || {};
      var q = SS.qr.matrix(text, opts.ecl), border = opts.border == null ? 2 : opts.border;
      if (!q) return false;
      var n = q.getModuleCount(), cell = size / (n + border * 2);
      ctx.save();
      ctx.fillStyle = opts.light || '#ffffff'; ctx.fillRect(x, y, size, size);
      ctx.fillStyle = opts.dark || '#000000';
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
        if (q.isDark(r, c)) ctx.fillRect(Math.floor(x + (c + border) * cell), Math.floor(y + (r + border) * cell), Math.ceil(cell), Math.ceil(cell));
      }
      ctx.restore();
      return true;
    },
    svg: function (text, opts) {
      opts = opts || {};
      var q = SS.qr.matrix(text, opts.ecl), border = opts.border == null ? 2 : opts.border;
      if (!q) return '';
      var n = q.getModuleCount(), size = n + border * 2, d = '';
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + border) + ' ' + (r + border) + 'h1v1h-1z';
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges" role="img" aria-label="' + U.esc(opts.label || 'QR code') + '">' +
        '<rect width="100%" height="100%" fill="' + (opts.light || '#fff') + '"/><path d="' + d + '" fill="' + (opts.dark || '#000') + '"/></svg>';
    }
  };
})(typeof window !== 'undefined' ? window : self);   // a page, or a Worker (the export path)
