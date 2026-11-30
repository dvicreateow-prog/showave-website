/* SHOWAVE event look (2026-11-18).
 *
 * One type system and one set of looks for everything an audience sees: holding and title slides, and lower thirds.
 * Brand-neutral: every picture is drawn from a "brand" (logo, partner logos, three colours, a typeface, a picture).
 * Nothing here belongs to a client; no font, logo or photograph ships with it.
 *
 * Rules it keeps (measured on a job DVI made for an LED wall, a podium, a plinth and TVs):
 *   type    one heavy weight with a regular weight beside it, left-aligned, tight line spacing, one accent full
 *           stop as the only ornament; the second line has capitals 0.35 to 0.40 of the headline's and sits
 *           0.46 to 0.58 of a headline capital below it
 *   layout  text and logos 5 % inside every edge (a logo may sit flush in the corner when its brand asks for it),
 *           partner logos side by side on white, a layout of its own for each shape
 *   craft   no pure white fields, no line under 2 px, light dither on smooth gradients, real transparency
 *
 * Everything is drawn once, when asked: there is no timer and no per-frame work, and nothing is stored.
 * Pixel work on the picture is done on a small copy. Pictures must be readable by a canvas (same origin).
 */
(function (root) {
  'use strict';
  const SCRIPT = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  const SOFT = [250, 250, 248], CHAR = [24, 27, 29], TYPE_WHITE = [253, 253, 251];
  const T_HEAD = -0.022, T_LINE = -0.008;          // tracking, in ems
  const LOOKS = Object.freeze([
    { id: 'scrim', name: 'Photo and scrim', picture: true, help: 'Your picture full frame, with a soft shade behind white type.' },
    { id: 'sweep', name: 'White sweep', picture: true, help: 'Your picture, and a white sweep that carries the partner logos.' },
    { id: 'deep', name: 'Deep', picture: true, help: 'Your picture taken dark, type in the middle. Calm behind a speaker and kind to cameras.' },
    { id: 'window', name: 'Round window', picture: true, help: 'A large round window on your picture, on a flat dark field.' },
    { id: 'shade', name: 'Shaded plane', picture: true, help: 'One part of your picture falls into shade and holds the type.' },
    { id: 'bands', name: 'Depth bands', picture: true, help: 'Stepped bands drawn from your picture, like a chart of it.' },
    { id: 'texture', name: 'Texture', picture: true, help: 'A quiet close crop of your picture as a texture.' },
    { id: 'editorial', name: 'Editorial', picture: true, help: 'Picture above, dark type on warm white below. Bright: better for arrival than for speeches.' },
    { id: 'colour', name: 'Flat colour', picture: false, help: 'No picture: your dark colour, two quiet curves and the largest type. The clearest from far away.' },
    { id: 'glass', name: 'Glass', picture: true, help: 'Your picture at full strength, type on a pane of dark frosted glass.' }
  ].map(Object.freeze));
  const LOWER_THIRDS = Object.freeze([
    { id: 'dark', name: 'Dark bar' }, { id: 'picture', name: 'Picture bar' }, { id: 'white', name: 'White bar' }
  ].map(Object.freeze));
  // The lower third on a frame 1080 high (everything scales with the height).
  const LT = Object.freeze({ strip: 10, padL: 30, padR: 44, padT: 20, padB: 24, ns: 58, ts: 31, gap: 6, nameLH: 1.12, titleLH: 1.30,
    left: 0.05, bottom: 0.075, minW: 0.30, maxW: 0.62, shadow: [6, 14, 0.30] });

  // ------------------------------------------------------------------ small tools
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function parse(c, fallback) {
    if (Array.isArray(c) && c.length >= 3) return [c[0], c[1], c[2]];
    let m = /^#?([0-9a-f]{6})$/i.exec(String(c == null ? '' : c).trim());
    if (!m) { const s = /^#?([0-9a-f]{3})$/i.exec(String(c == null ? '' : c).trim()); if (s) m = [0, s[1].split('').map(x => x + x).join('')]; }
    if (!m) return fallback ? parse(fallback) : [0, 0, 0];
    const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const css = (c, a) => 'rgba(' + Math.round(clamp(c[0], 0, 255)) + ',' + Math.round(clamp(c[1], 0, 255)) + ',' + Math.round(clamp(c[2], 0, 255)) + ',' + (a == null ? 1 : Math.round(clamp(a, 0, 1) * 1000) / 1000) + ')';
  const hexOf = c => '#' + c.map(v => ('0' + Math.round(clamp(v, 0, 255)).toString(16)).slice(-2)).join('').toUpperCase();
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const lumOf = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  function toHsl(c) {
    const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, s = 0;
    if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
    return [h, Math.min(1, s), l];
  }
  function fromHsl(h, s, l) {
    const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4)];
  }
  const usable = img => !!img && (img.naturalWidth || img.videoWidth || img.width) > 0 && (img.naturalHeight || img.videoHeight || img.height) > 0;
  const dimsOf = img => [img.naturalWidth || img.videoWidth || img.width, img.naturalHeight || img.videoHeight || img.height];
  function mk(w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return new OffscreenCanvas(w, h);
  }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------------ the brand
  /* brand({ title, light, line, stop, ink, accent, paper, font, heavy, regular, logo, logoPlace, logoPlate, partners, picture, focus })
     title   the event name, set heavy            light  what follows it in the regular weight (a year, a number)
     line    the second line (a theme)            stop   false leaves the accent full stop out
     ink / accent / paper   the dark colour, the one accent, the warm light colour
     font    the client's typeface by its family name, when it is installed or already loaded; never bundled here
     logo    an image; logoPlace 'inset' (5 % in) or 'flush' (in the corner, for brands that ask for it);
             logoPlate 'white' puts an inset logo on a white plate
     partners  images, shown side by side on white     picture  an image     focus  { x, y } of its centre of interest */
  function brand(raw) {
    raw = raw || {};
    if (raw.__eventLook) return raw;
    const ink = parse(raw.ink, '#0B2533'), accent = parse(raw.accent, '#D9A441'), paper = parse(raw.paper, '#F4F1EC');
    const hi = toHsl(ink), dark = lumOf(ink) < 0.36;
    const family = String(raw.font || '').replace(/["';{}<>\\]/g, '').trim().slice(0, 80);
    const heavy = clamp(Math.round(Number(raw.heavy) || 800), 100, 900), regular = clamp(Math.round(Number(raw.regular) || 400), 100, 900);
    const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, n);
    return {
      __eventLook: true,
      title: text(raw.title, 160), light: text(raw.light, 40).replace(/\s+/g, ' '), line: text(raw.line, 240).replace(/\s+/g, ' '), stop: raw.stop !== false,
      ink, accent, paper, dark,
      inkHi: fromHsl(hi[0], hi[1], clamp(hi[2] + 0.055, 0, 1)),
      deep: mix(ink, [0, 0, 0], 0.55),
      band1: fromHsl(hi[0], clamp(hi[1] * 0.95, 0, 1), clamp(hi[2] + 0.10, 0, 0.6)),
      band2: fromHsl(hi[0], clamp(hi[1] * 0.9, 0, 1), clamp(hi[2] + 0.16, 0, 0.66)),
      onInk: dark ? TYPE_WHITE : CHAR, onPaper: lumOf(paper) > 0.5 ? CHAR : TYPE_WHITE,
      family, heavy, regular, lineWeight: Math.min(heavy, 700),
      stack: (family ? '"' + family + '", ' : '') + '"SHOWAVE Inter", "Inter", "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, Arial, sans-serif',
      logo: usable(raw.logo) ? raw.logo : null, logoPlace: raw.logoPlace === 'flush' ? 'flush' : 'inset', logoPlate: raw.logoPlate === 'white' ? 'white' : 'none',
      partners: (Array.isArray(raw.partners) ? raw.partners : []).filter(usable).slice(0, 6),
      picture: usable(raw.picture) ? raw.picture : null,
      focus: { x: clamp(Number(raw.focus && raw.focus.x), 0, 1) || 0.5, y: clamp(Number(raw.focus && raw.focus.y), 0, 1) || 0.5 }
    };
  }

  // Inter ships with SHOWAVE (assets/fonts): the heavy and the regular weight with no download.
  let faces = null;
  function ensureFaces(base) {
    if (faces) return faces;
    try {
      const at = name => new URL('assets/fonts/' + name, base || SCRIPT || document.baseURI).href;
      const main = new FontFace('SHOWAVE Inter', 'url("' + at('inter-latin-wght.woff2') + '") format("woff2")', { weight: '100 900', style: 'normal' });
      const ext = new FontFace('SHOWAVE Inter', 'url("' + at('inter-latin-ext-wght.woff2') + '") format("woff2")', { weight: '100 900', style: 'normal',
        unicodeRange: 'U+0100-02AF, U+0304, U+0308, U+0329, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' });
      document.fonts.add(main); document.fonts.add(ext);
      faces = main.load().then(() => true, () => false);
    } catch (e) { faces = Promise.resolve(false); }
    return faces;
  }
  // -> a promise that settles when the faces this brand's wording needs can be drawn with (never rejects).
  function ready(rawBrand, base) {
    const B = brand(rawBrand), words = (B.title + ' ' + B.light + ' ' + B.line).trim() || 'Hg';
    return ensureFaces(base).then(() => {
      if (typeof document === 'undefined' || !document.fonts || !document.fonts.load) return true;
      return Promise.all([B.heavy, B.regular, B.lineWeight].map(w => document.fonts.load(w + ' 48px ' + B.stack, words).catch(() => null))).then(() => true);
    });
  }

  // ------------------------------------------------------------------ drawing tools
  function coverRect(iw, ih, W, H, cx, cy, cover) {
    const ch = Math.min(ih, iw * H / W) * (cover || 1), cw = ch * W / H;
    return [clamp(cx * iw - cw / 2, 0, iw - cw), clamp(cy * ih - ch / 2, 0, ih - ch), cw, ch];
  }
  // The picture, cropped to fill a box and toned. o: cx, cy, cover, gain (<1 darkens), gamma (0-1, deepens the darks),
  // mult (a colour to multiply by), ceil (holds the brightest whites down: kind to LED and to cameras).
  function photo(S, x, y, w, h, o) {
    o = o || {};
    const c = S.ctx, img = S.B.picture, d = dimsOf(img), r = o.crop || coverRect(d[0], d[1], w, h, o.cx == null ? S.B.focus.x : o.cx, o.cy == null ? S.B.focus.y : o.cy, o.cover);
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(img, r[0], r[1], r[2], r[3], x, y, w, h);
    if (o.gamma) { c.globalCompositeOperation = 'multiply'; c.globalAlpha = o.gamma; c.drawImage(img, r[0], r[1], r[2], r[3], x, y, w, h); c.globalAlpha = 1; }
    if (o.mult) { c.globalCompositeOperation = 'multiply'; c.fillStyle = css(o.mult); c.fillRect(x, y, w, h); }
    c.globalCompositeOperation = 'source-over';
    if (o.gain && o.gain < 1) { c.fillStyle = css([0, 0, 0], 1 - o.gain); c.fillRect(x, y, w, h); }
    if (o.ceil !== false) { c.globalCompositeOperation = 'darken'; c.fillStyle = 'rgb(245,245,243)'; c.fillRect(x, y, w, h); }
    c.restore();
    return r;
  }
  function stops(g, colour, strength, fn) { for (let i = 0; i <= 14; i++) { const t = i / 14; g.addColorStop(t, css(colour, strength * fn(t))); } }
  // A tone that rises smoothly from nothing at (x0, y0) to full at (x1, y1); invert turns it round.
  function linearTone(S, x0, y0, x1, y1, colour, strength, invert) {
    const c = S.ctx, g = c.createLinearGradient(x0, y0, x1, y1);
    stops(g, colour, strength, t => { const m = smooth(t, 0, 1); return invert ? 1 - m : m; });
    c.fillStyle = g; c.fillRect(0, 0, S.W, S.H);
  }
  // A tone that is full at the centre of an ellipse and gone at its edge; invert gives a vignette.
  function radialTone(S, cx, cy, rx, ry, colour, strength, invert) {
    const c = S.ctx; c.save(); c.translate(cx, cy); c.scale(rx, ry);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    stops(g, colour, strength, t => { const m = smooth(1 - t, 0, 1); return invert ? 1 - m : m; });
    c.fillStyle = g; c.fillRect(-cx / rx, -cy / ry, S.W / rx, S.H / ry); c.restore();
  }
  function scrim(S, box, colour, strength, spread) {
    spread = spread || [0.75, 1.5];
    radialTone(S, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, (box[2] - box[0]) * spread[0], (box[3] - box[1]) * spread[1], colour, strength);
  }
  // What the canvas holds under a box: its mean colour, and how bright it is and how much that varies
  // (null when the canvas cannot be read).
  function statsUnder(S, box) {
    try {
      const n = 32, t = mk(n, n), x = t.getContext('2d', { willReadFrequently: true });
      const x0 = clamp(box[0], 0, S.W - 2), y0 = clamp(box[1], 0, S.H - 2), w = clamp(box[2] - x0, 2, S.W - x0), h = clamp(box[3] - y0, 2, S.H - y0);
      x.drawImage(S.ctx.canvas, x0, y0, w, h, 0, 0, n, n);
      const d = x.getImageData(0, 0, n, n).data; let r = 0, g = 0, b = 0, l = 0, l2 = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; const v = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; l += v; l2 += v * v; }
      const k = d.length / 4; l /= k;
      return { mean: [r / k, g / k, b / k], lum: l, dev: Math.sqrt(Math.max(0, l2 / k - l * l)) };
    } catch (e) { return null; }
  }
  function meanUnder(S, box) { const s = statsUnder(S, box); return s ? s.mean : null; }
  // A soft-edged block of tone: full inside the box, fading over 'feather' outside it.
  function softBox(S, box, colour, alpha, feather) {
    const c = S.ctx, off = S.W + S.H + 4000;
    c.save(); c.shadowColor = css(colour, alpha); c.shadowBlur = feather; c.shadowOffsetX = off; c.shadowOffsetY = 0; c.fillStyle = '#000';
    c.fillRect(box[0] - off, box[1], box[2] - box[0], box[3] - box[1]); c.restore();
  }
  // The shade for a scrim over a picture: the picture's own hue, taken dark, so it reads as part of the picture.
  function shadeOf(S, box) {
    const m = meanUnder(S, box); if (!m) return S.B.deep;
    const h = toHsl(m); return fromHsl(h[0], Math.min(h[1], 0.6) * 0.9, 0.11);
  }
  // White type must read whatever the picture is: where the ground under it is still bright, shade it further.
  // The ground is measured where the words will stand and brought down to 'target' brightness, no further than needed:
  // a dark picture is left alone, a bright one (a white hall, a sky) gets a soft dark field under the type.
  function guard(S, box, colour, target) {
    const st = statsUnder(S, box); if (!st) return 0;
    const tgt = target == null ? 0.30 : target, col = colour || shadeOf(S, box), eff = st.lum + 0.6 * st.dev;
    if (eff <= tgt + 0.01) return 0;
    const a = clamp((eff - tgt) / Math.max(0.05, eff - lumOf(col)), 0, 0.80), u = Math.min(S.W, S.H), pad = 0.035 * u;
    softBox(S, [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], col, a, 0.11 * u);
    return a;
  }
  let noiseTile = null;
  // Fine noise that stops smooth gradients from banding on LED.
  function dither(S, amount) {
    if (!noiseTile) {
      noiseTile = mk(128, 128);
      const x = noiseTile.getContext('2d'), d = x.createImageData(128, 128), r = rng(20261118);
      for (let i = 0; i < d.data.length; i += 4) { const v = r() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = Math.round(r() * 4); }
      x.putImageData(d, 0, 0);
    }
    const c = S.ctx; c.save(); c.globalAlpha = amount == null ? 1 : amount; c.fillStyle = c.createPattern(noiseTile, 'repeat'); c.fillRect(0, 0, S.W, S.H); c.restore();
  }
  function underCurve(S, fn, x0, x1) {
    const c = S.ctx, n = 160; x0 = x0 || 0; x1 = x1 == null ? S.W : x1;
    c.beginPath(); c.moveTo(x0, S.H + 2); for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; c.lineTo(x, fn(x)); } c.lineTo(x1, S.H + 2); c.closePath();
  }
  // A soft copy of the picture (for frosted glass): halved until small, then drawn back up.
  function softCopy(S, w, h, crop, strength) {
    const img = S.B.picture; let cw = Math.max(8, Math.round(w / 2)), chh = Math.max(8, Math.round(h / 2));
    let cur = mk(cw, chh), x = cur.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, crop[0], crop[1], crop[2], crop[3], 0, 0, cw, chh);
    const target = Math.max(10, Math.round(Math.max(w, h) / (strength || 28)));
    while (Math.max(cw, chh) > target * 2) { const nw = Math.max(6, Math.round(cw / 2)), nh = Math.max(6, Math.round(chh / 2)), nx = mk(nw, nh), g = nx.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, nw, nh); cur = nx; cw = nw; chh = nh; }
    for (let i = 0; i < 2; i++) { const nw = Math.min(w, cw * 3), nh = Math.min(h, chh * 3), nx = mk(nw, nh), g = nx.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, nw, nh); cur = nx; cw = nw; chh = nh; }
    return cur;
  }
  function pixels(img, crop, w, h) {
    const cv = mk(w, h), x = cv.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.drawImage(img, crop[0], crop[1], crop[2], crop[3], 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
  }
  function blur1(src, w, h, r) {     // one box pass each way
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let i = -r; i <= r; i++) s += src[o + clamp(i, 0, w - 1)]; for (let x = 0; x < w; x++) { tmp[o + x] = s / n; s += src[o + clamp(x + r + 1, 0, w - 1)] - src[o + clamp(x - r, 0, w - 1)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += tmp[clamp(i, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x]; } }
    return out;
  }
  function blurF(src, w, h, sigma) { const r = Math.max(1, Math.round(sigma * 0.9)); return blur1(blur1(blur1(src, w, h, r), w, h, r), w, h, r); }

  // ------------------------------------------------------------------ type
  const caps = {}, glyphs = {};
  function capRatio(c, font) { if (!caps[font]) { c.font = font; const m = c.measureText('H'); caps[font] = (m.actualBoundingBoxAscent || 146) / 200; } return caps[font]; }
  function track(c, px) { if ('letterSpacing' in c) c.letterSpacing = px ? px.toFixed(2) + 'px' : '0px'; }
  // Splits widths into n runs so that the widest line is as narrow as it can be.
  function balanced(widths, n, sp, tail) {
    const k = widths.length; n = clamp(n, 1, k);
    let best = null; const cuts = [];
    const lineW = (a, b, last) => { let s = 0; for (let i = a; i < b; i++) s += widths[i]; return s + sp * (b - a - 1) + (last ? tail || 0 : 0); };
    (function rec(start, left) {
      if (left === 1) {
        const groups = cuts.map((cut, i) => [i ? cuts[i - 1] : 0, cut]).concat([[start, k]]);
        const ws = groups.map((g, i) => lineW(g[0], g[1], i === groups.length - 1)), mx = Math.max.apply(null, ws);
        const score = mx * 1000 + ws.reduce((s, w) => s + (mx - w) * (mx - w), 0) / mx;
        if (!best || score < best.score) best = { score, groups, ws, max: mx };
        return;
      }
      for (let cut = start + 1; cut <= k - (left - 1); cut++) { cuts.push(cut); rec(cut, left - 1); cuts.pop(); }
    })(0, n);
    return best;
  }
  /* The title with the second line under it, laid out to a width.
     o: tw (the title's width), maxH, lines (wanted title lines), themeW (the widest the second line may be),
        themeCap (its capitals as a share of the title's), gap (from the title's last baseline to the top of its
        capitals, in title capitals), themeFit (one line, as wide as themeW when that keeps it inside 0.30-0.40) */
  function layoutBlock(S, o) {
    const B = S.B, c = S.ctx, R = 100;
    const heavy = px => B.heavy + ' ' + px + 'px ' + B.stack, light = px => B.regular + ' ' + px + 'px ' + B.stack, mid = px => B.lineWeight + ' ' + px + 'px ' + B.stack;
    const capH = capRatio(c, heavy(200)), capM = capRatio(c, mid(200)), sp = 0.25 * R;
    const stopD = B.stop ? 0.27 * capH * R : 0, stopGap = B.stop ? 0.075 * capH * R : 0;
    // the title's words, heavy then light; a line break typed in the title is kept
    const rows = B.title.split('\n').map(r => r.trim().split(/\s+/).filter(Boolean)).filter(r => r.length);
    const forced = rows.length > 1;
    const toks = []; rows.forEach((r, i) => r.forEach(t => toks.push({ t, light: false, row: i })));
    B.light.split(' ').filter(Boolean).forEach(t => toks.push({ t, light: true, row: Math.max(0, rows.length - 1) }));
    if (!toks.length) toks.push({ t: ' ', light: false, row: 0 });
    track(c, R * T_HEAD);
    toks.forEach(k => { c.font = k.light ? light(R) : heavy(R); k.w = c.measureText(k.t).width; });
    track(c, 0);
    // where each letter stands and how far it reaches up and down, so that tight lines never touch
    track(c, R * T_HEAD);
    toks.forEach(k => {
      const font = k.light ? light(R) : heavy(R); c.font = font; k.g = []; let at = 0;
      for (const ch of k.t) {
        const key = font + '|' + ch; if (!glyphs[key]) { const m = c.measureText(ch); glyphs[key] = [m.actualBoundingBoxAscent || 0, m.actualBoundingBoxDescent || 0, m.width]; }
        const next = c.measureText(k.t.slice(0, at + ch.length)).width; k.g.push([next - glyphs[key][2], next, glyphs[key][0], glyphs[key][1]]); at += ch.length;
      }
    });
    track(c, 0);
    function clearPitch(T) {
      const row = g => { const out = []; let x = 0; for (let j = g[0]; j < g[1]; j++) { toks[j].g.forEach(q => out.push([x + q[0], x + q[1], q[2], q[3]])); x += toks[j].w + sp; } return out; };
      let need = 0;
      for (let i = 0; i + 1 < T.groups.length; i++) {
        const a = row(T.groups[i]), b = row(T.groups[i + 1]);
        a.forEach(p => { if (p[3] > 0.025 * R) b.forEach(q => { if (p[0] < q[1] - 1 && q[0] < p[1] - 1) need = Math.max(need, p[3] + q[2] + 0.012 * R); }); });
      }
      return need / R;
    }
    const widths = toks.map(k => k.w), tail = stopGap + stopD - sp * 0;
    function titleFor(n) {
      if (forced) {
        const groups = []; let a = 0; for (let i = 1; i <= toks.length; i++) if (i === toks.length || toks[i].row !== toks[a].row) { groups.push([a, i]); a = i; }
        const ws = groups.map((g, i) => widths.slice(g[0], g[1]).reduce((s, w) => s + w, 0) + sp * (g[1] - g[0] - 1) + (i === groups.length - 1 ? tail : 0));
        return { groups, ws, max: Math.max.apply(null, ws) };
      }
      return balanced(widths, n, sp, tail);
    }
    // the second line's words
    const words = B.line && o.theme !== false ? B.line.split(' ').filter(Boolean) : [];
    track(c, R * T_LINE); c.font = mid(R);
    const ww = words.map(w => c.measureText(w).width), spT = c.measureText(' ').width || 0.27 * R; track(c, 0);
    const minLine = (o.minLine == null ? 0.03 : o.minLine) * S.H;
    function compute(em, n) {
      const T = titleFor(n), cap = capH * em, rowsN = T.groups.length;
      if (T.clear == null) T.clear = clearPitch(T);
      // tight: about 0.85 of the type size, opened only as far as a descender above an ascender needs
      const pitch = clamp(Math.max(clamp(1.22 * capH, 0.85, 0.92), T.clear), 0.85, 1.0) * em;
      const titleW = T.max * em / R, titleH = cap + (rowsN - 1) * pitch;
      const out = { em, cap, pitch, T, titleW, titleH, width: titleW, height: titleH + 0.04 * em, theme: null };
      if (!words.length) return out;
      const themeW = o.themeW || o.tw, gap = (o.gap == null ? 0.46 : o.gap) * cap;
      let emT = (o.themeCap || 0.348) * cap / capM, L = null;
      if (emT < minLine) emT = Math.min(minLine, 0.40 * cap / capM);
      if (o.themeFit) {
        const one = balanced(ww, 1, spT, 0), fit = themeW / one.max * R;
        if (fit >= 0.30 * cap / capM) { emT = Math.min(fit, 0.40 * cap / capM); L = one; }
      }
      if (!L) {
        const most = clamp(o.themeLines || 3, 1, 4);
        for (let m = 1; m <= most; m++) { const t = balanced(ww, m, spT, 0); if (t.max * emT / R <= themeW + 0.5 || m === most) { L = t; break; } }
        if (L.max * emT / R > themeW) emT = themeW / L.max * R;
      }
      const capT = capM * emT, pitchT = 1.24 * emT, y = titleH + gap, m = L.groups.length;
      out.theme = { em: emT, cap: capT, pitch: pitchT, y, L, w: L.max * emT / R };
      out.width = Math.max(titleW, out.theme.w);
      out.height = y + capT + (m - 1) * pitchT + 0.24 * emT;
      return out;
    }
    let n = clamp(o.lines || 2, 1, toks.length), res = null;
    const minTitle = 0.06 * S.H;
    for (;;) {
      let em = o.tw / titleFor(n).max * R;
      if (o.maxEm) em = Math.min(em, o.maxEm);
      res = compute(em, n);
      for (let i = 0; i < 5 && o.maxH && res.height > o.maxH; i++) { em *= o.maxH / res.height * 0.997; res = compute(em, n); }
      // a long name on few lines comes out small: give it another line while that makes it larger
      if (forced || n >= toks.length || n >= (o.lines || 2) + 2 || res.em >= minTitle) break;
      const emNext = Math.min(o.tw / titleFor(n + 1).max * R, o.maxEm || 1e9), next = compute(emNext, n + 1);
      if (o.maxH && next.height > o.maxH && next.em * o.maxH / next.height <= res.em) break;
      n++;
    }
    const em = res.em;
    res.lines = res.T.groups.length;
    res.draw = function (x, y, colour, shadow) {
      const paint = t => {
        t.textBaseline = 'alphabetic'; t.textAlign = 'left'; t.fillStyle = css(colour);
        res.T.groups.forEach((g, i) => {
          let px = x; const base = y + res.cap + i * res.pitch;
          for (let j = g[0]; j < g[1]; j++) { const k = toks[j]; t.font = k.light ? light(em) : heavy(em); track(t, em * T_HEAD); t.fillText(k.t, px, base); px += (k.w + sp) * em / R; }
          if (i === res.T.groups.length - 1 && B.stop) {
            const d = stopD * em / R, sx = px - sp * em / R + stopGap * em / R;
            t.save(); t.fillStyle = css(B.accent); t.beginPath(); t.arc(sx + d / 2, base - d / 2, d / 2, 0, Math.PI * 2); t.fill(); t.restore();
          }
        });
        if (res.theme) {
          const th = res.theme; t.font = mid(th.em); track(t, th.em * T_LINE); t.fillStyle = css(colour);
          th.L.groups.forEach((g, j) => t.fillText(words.slice(g[0], g[1]).join(' '), x, y + th.y + th.cap + j * th.pitch));
        }
        track(t, 0);
      };
      if (shadow) {
        if (!S.layer) S.layer = mk(S.W, S.H);
        const lx = S.layer.getContext('2d'); lx.clearRect(0, 0, S.W, S.H); paint(lx);
        c.save(); c.shadowColor = css([0, 0, 0], shadow[2]); c.shadowBlur = 2 * shadow[1]; c.shadowOffsetY = shadow[0]; c.drawImage(S.layer, 0, 0); c.restore();
      } else paint(c);
      S.boxes.push(['title', x, y, x + res.titleW, y + res.titleH + 0.02 * em]);
      if (res.theme) S.boxes.push(['line', x, y + res.theme.y, x + res.theme.w, y + res.height]);
      S.type = { titleEm: em, lineEm: res.theme ? res.theme.em : 0, cap: res.cap, lines: res.lines, lineLines: res.theme ? res.theme.L.groups.length : 0,
        lineCap: res.theme ? res.theme.cap / res.cap : 0, lineGap: res.theme ? (res.theme.y - res.titleH) / res.cap : 0, pitch: res.pitch / em };
      return [x, y, x + res.width, y + res.height];
    };
    return res;
  }
  // A soft shadow under type, sized from the capital height.
  const sh = (cap, strength) => [0.035 * cap, Math.max(1.2, 0.07 * cap), strength == null ? 0.5 : strength];

  // ------------------------------------------------------------------ logos
  function logoBox(S) {
    const B = S.B; if (!B.logo) return null;
    const d = dimsOf(B.logo), a = d[0] / d[1];
    if (B.logoPlace === 'flush') { const side = S.land ? 0.23 * S.H : 0.30 * S.W; return { x: 0, y: 0, w: a >= 1 ? side : side * a, h: a >= 1 ? side / a : side, pad: 0 }; }
    let h = S.land ? 0.115 * S.H : 0.07 * S.H, w = h * a; const maxw = S.land ? 0.30 * S.W : 0.5 * S.W;
    if (w > maxw) { w = maxw; h = w / a; }
    const pad = B.logoPlate === 'white' ? 0.22 * h : 0;
    return { x: S.mx + pad, y: S.my + pad, w, h, pad };
  }
  function drawLogo(S) {
    const g = S.logo; if (!g) return;
    const c = S.ctx; c.save(); c.imageSmoothingQuality = 'high';
    if (g.pad) { c.fillStyle = css(SOFT); c.fillRect(Math.round(g.x - g.pad), Math.round(g.y - g.pad), Math.round(g.w + 2 * g.pad), Math.round(g.h + 2 * g.pad)); }
    c.drawImage(S.B.logo, Math.round(g.x), Math.round(g.y), Math.round(g.w), Math.round(g.h)); c.restore();
    S.boxes.push(['logo', g.x - g.pad, g.y - g.pad, g.x + g.w + g.pad, g.y + g.h + g.pad]);
  }
  /* Partner logos side by side at the same visual weight. x, y: the anchor corner; ph: the plate's height.
     o: anchor 'left' | 'right' | 'centre', plate (false draws straight onto the ground), shadow, dry (measure only) */
  function partners(S, x, y, ph, o) {
    o = o || {};
    const list = S.B.partners; if (!list.length) return null;
    const plate = o.plate !== false, pad = plate ? 0.17 * ph : 0, gap = 0.25 * ph;
    const items = list.map(img => { const d = dimsOf(img), a = d[0] / d[1]; let h = clamp(0.70 * ph * Math.pow(a, -0.35), 0.28 * ph, 0.80 * ph), w = h * a; if (w > 2.6 * ph) { w = 2.6 * ph; h = w / a; } return { img, w, h }; });
    const total = pad * 2 + items.reduce((s, i) => s + i.w, 0) + gap * (items.length - 1);
    if (o.anchor === 'right') x -= total; else if (o.anchor === 'centre') x -= total / 2;
    x = Math.round(x); y = Math.round(y); const w = Math.round(total), h = Math.round(ph), box = [x, y, x + w, y + h];
    if (o.dry) return box;
    const c = S.ctx; c.save(); c.imageSmoothingQuality = 'high';
    if (plate) {
      if (o.shadow) { c.shadowColor = css([0, 0, 0], 0.5); c.shadowBlur = 0.024 * S.H; c.shadowOffsetY = 0.004 * S.H; }
      c.fillStyle = css(SOFT); c.fillRect(x, y, w, h); c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
    }
    let px = x + pad;
    items.forEach(i => { c.drawImage(i.img, Math.round(px), Math.round(y + (h - i.h) / 2), Math.round(i.w), Math.round(i.h)); px += i.w + gap; });
    c.restore();
    S.boxes.push(['partners', x, y, x + w, y + h]);
    return box;
  }
  // Portrait: a white band across the foot with the partner logos centred. -> the band's top (the foot's safe edge without partners)
  function partnerBand(S, dry) {
    if (!S.B.partners.length) return S.H - S.my;
    const y0 = S.H - Math.round(0.165 * S.H), ph = 0.095 * S.H;
    if (dry) return y0;
    const c = S.ctx; c.fillStyle = css(SOFT); c.fillRect(0, y0, S.W, S.H - y0);
    partners(S, S.W / 2, y0 + (S.H - y0 - ph) / 2 - 0.006 * S.H, ph, { anchor: 'centre', plate: false });
    return y0;
  }

  // ------------------------------------------------------------------ the slide
  function makeSlide(ctx, W, H, B) {
    const a = W / H, land = a >= 0.8;
    const S = { ctx, W, H, B, land, boxes: [], notes: [], type: null, layer: null, debug: {},
      shape: a < 0.8 ? 'portrait' : a < 1.3 ? 'square' : a < 1.72 ? 'classic' : a < 2.6 ? 'wide' : 'strip' };
    S.mx = Math.round(land ? 0.06 * W : 0.075 * W); S.my = Math.round(land ? 0.07 * H : 0.05 * H);
    S.nLines = S.shape === 'portrait' ? 4 : S.shape === 'square' ? 3 : S.shape === 'strip' ? 1 : 2;
    S.logo = logoBox(S);
    S.L = S.logo ? S.logo.y + S.logo.h + S.logo.pad : 0;                      // the logo's foot
    S.top = S.logo ? S.L + (land ? 0.06 * H : 0.035 * H) : (land ? 0.15 * H : 0.09 * H);   // where type may start under it
    return S;
  }
  // Landscape: lays the block out and keeps it clear of a box (the partners) when the two would meet.
  function landType(S, x, y, o, avoid) {
    let blk = layoutBlock(S, Object.assign({ maxH: S.H - S.my - y }, o));
    if (avoid && x + blk.width > avoid[0] - 0.03 * S.W && x < avoid[2] + 0.03 * S.W && y + blk.height > avoid[1] - 0.04 * S.H)
      blk = layoutBlock(S, Object.assign({}, o, { maxH: avoid[1] - 0.04 * S.H - y }));
    return blk;
  }
  // Portrait: the stacked title with the second line, placed at y = at or centred between top and bottom.
  function portraitBlock(S, top, bottom, o) {
    o = o || {};
    const x = o.x == null ? S.mx : o.x, tw = o.tw == null ? S.W - 2 * S.mx : o.tw, from = o.at == null ? top : o.at;
    const blk = layoutBlock(S, { tw, lines: S.nLines, themeCap: o.themeCap || 0.40, gap: o.gap || 0.58, themeW: tw, maxH: bottom - from - (o.at == null ? 0.05 * S.H : 0.03 * S.H) });
    const y = o.at == null ? top + (bottom - top - blk.height) / 2 : o.at;
    return { blk, x, y, box: [x, y, x + blk.width, y + blk.height] };
  }

  const PAINT = {
    // The picture full frame, a soft shade behind white type, the partners on a white plate.
    scrim(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my;
      if (S.land) {
        photo(S, 0, 0, W, H, { gain: 0.97 });
        const ph = 0.17 * H, pb = partners(S, W - mx, H - my - ph, ph, { anchor: 'right', dry: true });
        const bw = W - 2 * mx, y = S.top, blk = landType(S, mx, y, { tw: bw / 1.102, lines: S.nLines, themeW: bw }, pb);
        const box = [mx, y, mx + blk.width, y + blk.height], shade = shadeOf(S, box);
        scrim(S, box, shade, 0.50); guard(S, box, shade);
        blk.draw(mx, y, TYPE_WHITE, sh(blk.cap, 0.5));
        partners(S, W - mx, H - my - ph, ph, { anchor: 'right', shadow: true });
      } else {
        photo(S, 0, 0, W, H, { gain: 0.97 });
        const by = partnerBand(S, true), p = portraitBlock(S, S.top, by, { at: S.top, themeCap: 0.36, gap: 0.52 }), shade = shadeOf(S, p.box);
        linearTone(S, 0, 0.66 * H, 0, 0.06 * H, shade, 0.36);
        scrim(S, p.box, shade, 0.34, [0.95, 0.80]); guard(S, p.box, shade);
        p.blk.draw(p.x, p.y, TYPE_WHITE, sh(p.blk.cap, 0.55));
        partnerBand(S);
      }
    },
    // A white sweep carries the partner logos; the picture fills the rest.
    sweep(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, c = S.ctx, has = S.B.partners.length > 0;
      photo(S, 0, 0, W, H, { gain: 0.97 });
      if (S.land) {
        const A = has ? 0.50 : 0.30, fn = X => H - A * H * Math.pow(clamp((X - 0.16 * W) / (0.84 * W), 0, 1), 1.2);
        const tw = 0.66 * W, y = S.top - 0.015 * H;
        const blk = layoutBlock(S, { tw, lines: S.nLines, themeCap: 0.36, themeW: tw, maxH: fn(mx + tw * 0.85) - 0.05 * H - y });
        const box = [mx, y, mx + blk.width, y + blk.height], shade = shadeOf(S, box);
        scrim(S, box, shade, 0.50); guard(S, box, shade);
        blk.draw(mx, y, TYPE_WHITE, sh(blk.cap, 0.5));
        c.save(); c.shadowColor = css([0, 0, 0], 0.30); c.shadowBlur = 0.028 * H; c.fillStyle = css(SOFT); underCurve(S, fn); c.fill(); c.restore();
        let ph = 0.20 * H, pb = null;
        for (; ph > 0.10 * H; ph -= 0.01 * H) { pb = partners(S, W - mx, H - my - ph, ph, { anchor: 'right', plate: false, dry: true }); if (!pb || fn(pb[0]) <= pb[1] + 0.08 * ph) break; }
        partners(S, W - mx, H - my - ph, ph, { anchor: 'right', plate: false });
      } else {
        const fn = has ? X => 0.875 * H - 0.115 * H * Math.pow(clamp(X / W, 0, 1), 1.35) : X => 0.95 * H - 0.07 * H * Math.pow(clamp(X / W, 0, 1), 1.35);
        const p = portraitBlock(S, S.top, fn(0) - 0.02 * H, { at: S.top, themeCap: 0.36, gap: 0.52 }), shade = shadeOf(S, p.box);
        linearTone(S, 0, 0.66 * H, 0, 0.06 * H, shade, 0.36);
        scrim(S, p.box, shade, 0.34, [0.95, 0.80]); guard(S, p.box, shade);
        p.blk.draw(p.x, p.y, TYPE_WHITE, sh(p.blk.cap, 0.55));
        c.save(); c.shadowColor = css([0, 0, 0], 0.30); c.shadowBlur = 0.016 * H; c.fillStyle = css(SOFT); underCurve(S, fn); c.fill(); c.restore();
        const ph = 0.0955 * H; partners(S, 0.56 * W, 0.95 * H - (ph + 0.078 * H) / 2, ph, { anchor: 'centre', plate: false });
      }
    },
    // The picture taken dark and toned with the brand's own hue; everything in the middle.
    deep(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, h = toHsl(S.B.ink);
      photo(S, 0, 0, W, H, { gamma: 0.45, mult: fromHsl(h[0], Math.min(h[1], 0.5), 0.47), ceil: false });
      radialTone(S, W / 2, H / 2, 0.80 * W, 0.80 * H, S.B.deep, 0.50, true);
      dither(S);
      if (S.land) {
        const ph = 0.16 * H, pb = partners(S, W / 2, H - my - ph, ph, { anchor: 'centre', dry: true });
        const bw = 0.80 * W, topB = my, botB = pb ? pb[1] - 0.04 * H : H - my;
        let blk = layoutBlock(S, { tw: bw / 1.102, lines: S.nLines, themeW: bw, maxH: botB - topB });
        let x = (W - blk.width) / 2, y = (H - blk.height) / 2 - 0.012 * H;
        if (S.logo && x < S.logo.x + S.logo.w + 0.03 * W && y < S.L + 0.03 * H) {     // keep clear of the logo's corner
          blk = layoutBlock(S, { tw: bw / 1.102, lines: S.nLines, themeW: bw, maxH: botB - (S.L + 0.03 * H) });
          x = (W - blk.width) / 2; y = Math.max(S.L + 0.03 * H, (H - blk.height) / 2 - 0.012 * H);
        }
        y = clamp(y, topB, Math.max(topB, botB - blk.height));
        const box = [x, y, x + blk.width, y + blk.height];
        scrim(S, box, S.B.deep, 0.40);
        blk.draw(x, y, TYPE_WHITE, sh(blk.cap, 0.6));
        partners(S, W / 2, H - my - ph, ph, { anchor: 'centre' });
      } else {
        const by = partnerBand(S, true), p = portraitBlock(S, S.logo ? S.L : my, by);
        scrim(S, p.box, S.B.deep, 0.40, [0.95, 0.80]);
        p.blk.draw(p.x, p.y, TYPE_WHITE, sh(p.blk.cap, 0.6));
        partnerBand(S);
      }
    },
    // A large round window on the picture, on a flat dark field: the type sits on the dark side.
    window(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, c = S.ctx, B = S.B;
      c.fillStyle = css(B.ink); c.fillRect(0, 0, W, H);
      linearTone(S, 0, H, 0.7 * W, 0, B.inkHi, 0.55);
      const cx = S.land ? 0.80 * W : 0.70 * W, cy = S.land ? 0.50 * H : 0.60 * H, r = S.land ? 0.64 * H : 0.74 * W;
      c.save(); c.shadowColor = css([0, 0, 0], 0.6); c.shadowBlur = 0.05 * H; c.shadowOffsetY = 0.01 * H; c.fillStyle = css(B.ink);
      c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); c.restore();
      c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
      photo(S, cx - r, cy - r, 2 * r, 2 * r, { gain: 0.98 });
      if (S.land) linearTone(S, cx - r, cy, cx + 0.12 * r, cy, B.ink, 0.90, true);
      else linearTone(S, cx - 0.05 * r, cy - 0.05 * r, cx + 0.38 * r, cy + 0.38 * r, B.ink, 0.95, true);
      c.restore();
      // a rim of light on the window's edge, so it reads as a window even when the picture is dark there
      const rim = Math.max(2, Math.round(0.0028 * Math.min(W, H)));
      // (only on the open side: on the shaded side, where the type stands, there is no line behind the words)
      const rimC = mix(B.inkHi, [255, 255, 255], 0.5), rg = S.land ? c.createLinearGradient(cx - r, cy, cx + 0.12 * r, cy) : c.createLinearGradient(cx - 0.05 * r, cy - 0.05 * r, cx + 0.38 * r, cy + 0.38 * r);
      rg.addColorStop(0, css(rimC, 0)); rg.addColorStop(0.45, css(rimC, 0.05)); rg.addColorStop(1, css(rimC, 0.36));
      c.save(); c.lineWidth = rim; c.strokeStyle = rg; c.beginPath(); c.arc(cx, cy, r - rim / 2, 0, Math.PI * 2); c.stroke(); c.restore();
      dither(S);
      if (S.land) {
        const ph = 0.15 * H, pb = partners(S, mx, H - my - ph, ph, { dry: true });
        const tw = 0.56 * W, y = S.top + 0.01 * H, blk = landType(S, mx, y, { tw, lines: S.nLines, themeCap: 0.40, themeW: tw }, pb);
        blk.draw(mx, y, B.onInk, B.dark ? sh(blk.cap, 0.35) : null);
        partners(S, mx, H - my - ph, ph);
      } else {
        const by = partnerBand(S, true), p = portraitBlock(S, S.top, by, { at: S.top + 0.005 * H });
        p.blk.draw(p.x, p.y, B.onInk, B.dark ? sh(p.blk.cap, 0.35) : null);
        partnerBand(S);
      }
    },
    // The part of the picture the type sits on falls into shade and becomes a calm, dark plane; the rest stays bright.
    shade(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, c = S.ctx, img = S.B.picture, d = dimsOf(img);
      const crop = coverRect(d[0], d[1], W, H, S.B.focus.x, S.B.focus.y, 0.94);
      photo(S, 0, 0, W, H, { crop, gain: 0.98 });
      // where the picture is like the ground under the type
      const sw = 480, shh = Math.max(8, Math.round(sw * H / W)), px = pixels(img, crop, sw, shh);
      const zone = S.land ? [0, 0.18, 0.44, 0.92] : [0, 0.10, 1, 0.62];
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = Math.floor(zone[1] * shh); y < zone[3] * shh; y++) for (let x = Math.floor(zone[0] * sw); x < zone[2] * sw; x++) { const i = (y * sw + x) * 4; r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
      r /= n; g /= n; b /= n;
      const like = new Float32Array(sw * shh);
      for (let i = 0, j = 0; j < like.length; i += 4, j++) { const dr = px[i] - r, dg = px[i + 1] - g, db = px[i + 2] - b; like[j] = 1 - smooth(Math.sqrt(dr * dr + dg * dg + db * db) / 255, 0.13, 0.30); }
      // one middle scale with a wide, soft threshold: a real edge in the picture (a shoreline, a horizon) stays an
      // edge, and where the picture only changes slowly the shade fades instead of breaking into blotches
      const fine = blurF(like, sw, shh, 2.4), coarse = blurF(like, sw, shh, 0.024 * sw);
      let cover = 0, cn = 0;
      const mask = new Float32Array(sw * shh);
      for (let y = 0; y < shh; y++) for (let x = 0; x < sw; x++) {
        const j = y * sw + x; mask[j] = smooth(fine[j], 0.28, 0.82) * smooth(coarse[j], 0.34, 0.66);
        if (x / sw >= zone[0] && x / sw < zone[2] && y / shh >= zone[1] && y / shh < zone[3]) { cover += mask[j]; cn++; }
      }
      cover /= cn;
      // one clear edge (a shoreline, a horizon) makes a plane; many small ones make blotches. The length of the
      // mask's edges tells them apart: a blotchy mask is dropped.
      let tv = 0;
      for (let y = 0; y < shh - 1; y++) for (let x = 0; x < sw - 1; x++) { const j = y * sw + x; tv += Math.abs(mask[j + 1] - mask[j]) + Math.abs(mask[j + sw] - mask[j]); }
      tv /= (sw + shh);
      const clean = 1 - smooth(tv, 1.5, 2.4);
      S.debug.shade = { edges: Math.round(tv * 100) / 100, cover: Math.round(cover * 100) / 100, clean: Math.round(clean * 100) / 100 };
      // where the picture gives no plane of its own, a soft shade from the type's side stands in
      const lean = Math.max(smooth(0.80 - cover * clean, 0, 0.40), 1 - clean) * 0.90;
      const mc = mk(sw, shh), mxx = mc.getContext('2d'), md = mxx.createImageData(sw, shh);
      for (let y = 0; y < shh; y++) for (let x = 0; x < sw; x++) {
        const j = y * sw + x, prior = S.land ? 1 - smooth(x / sw, 0.36, 0.62) : 1 - smooth(y / shh, 0.50, 0.74);
        md.data[j * 4 + 3] = Math.round(255 * Math.max(mask[j] * clean, prior * lean));
      }
      mxx.putImageData(md, 0, 0);
      const dk = mk(W, H), S2 = Object.assign({}, S, { ctx: dk.getContext('2d') });
      photo(S2, 0, 0, W, H, { crop, gamma: 0.22, mult: mix([86, 78, 74], S.B.ink, 0.22), ceil: false });
      S2.ctx.globalCompositeOperation = 'destination-in'; S2.ctx.imageSmoothingQuality = 'high'; S2.ctx.drawImage(mc, 0, 0, W, H);
      c.drawImage(dk, 0, 0);
      if (S.land) {
        const ph = 0.17 * H, pb = partners(S, W - mx, H - my - ph, ph, { anchor: 'right', dry: true });
        const tw = Math.min(0.64 * H, 0.40 * W), y = S.top - 0.02 * H, blk = landType(S, mx, y, { tw, lines: 4, themeCap: 0.40, gap: 0.58, themeW: tw }, pb);
        const box = [mx, y, mx + blk.width, y + blk.height]; guard(S, box, null, 0.30);
        blk.draw(mx, y, TYPE_WHITE, sh(blk.cap, 0.4));
        partners(S, W - mx, H - my - ph, ph, { anchor: 'right', shadow: true });
      } else {
        const by = partnerBand(S, true), p = portraitBlock(S, S.logo ? S.L : my, Math.min(0.68 * H, by));
        guard(S, p.box, null, 0.30);
        p.blk.draw(p.x, p.y, TYPE_WHITE, sh(p.blk.cap, 0.4));
        partnerBand(S);
      }
    },
    // A chart of the picture: its light and dark drawn as stepped bands in the brand's colours.
    bands(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, c = S.ctx, B = S.B, img = B.picture, d = dimsOf(img);
      const crop = coverRect(d[0], d[1], W, H, B.focus.x, B.focus.y, 1), k = 420 / Math.max(W, H), w0 = Math.max(8, Math.round(W * k)), h0 = Math.max(8, Math.round(H * k));
      const px = pixels(img, crop, w0, h0); let v = new Float32Array(w0 * h0);
      for (let i = 0, j = 0; j < v.length; i += 4, j++) v[j] = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      v = blurF(v, w0, h0, 8);
      const sorted = Float32Array.from(v).sort(), Q = [0.14, 0.27, 0.39, 0.50, 0.60, 0.69, 0.77, 0.84, 0.90, 0.955];
      const span = Math.max(1e-3, sorted[sorted.length - 1] - sorted[0]), t = [];
      Q.forEach(q => { const val = sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]; t.push(t.length ? Math.max(val, t[t.length - 1] + span * 0.012) : val); });
      // where the type goes: in landscape the darker side of the chart, in portrait under the logo
      let plan;
      if (S.land) {
        let l = 0, r = 0; for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { if (x < w0 * 0.5) l += v[y * w0 + x]; else r += v[y * w0 + x]; }
        const right = r < l, tw = 0.48 * W;
        let blk = layoutBlock(S, { tw, lines: S.nLines, themeCap: 0.40, themeW: tw, maxH: H - 2 * my - (right ? 0 : S.L) });
        const x = right ? W - mx - blk.width : mx;
        let y = (H - blk.height) / 2 - 0.02 * H;
        if (!right && S.logo) y = Math.max(y, S.top);
        if (y + blk.height > H - my) blk = layoutBlock(S, { tw, lines: S.nLines, themeCap: 0.40, themeW: tw, maxH: H - my - y });
        plan = { blk, x, y, right };
      } else {
        const p = portraitBlock(S, S.top, partnerBand(S, true), { at: S.top });
        plan = { blk: p.blk, x: p.x, y: p.y };
      }
      // there the chart deepens: the light bands run round the words, never under them
      {
        const hw = plan.blk.width / 2 * k, hh = plan.blk.height / 2 * k, zx = plan.x * k + hw, zy = plan.y * k + hh, rx = hw * 1.3 + 0.02 * w0, ry = hh * 1.45 + 0.02 * h0, floor = t[3];
        for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) {
          const dx = (x + 0.5 - zx) / rx, dy = (y + 0.5 - zy) / ry, dd = Math.pow(dx * dx * dx * dx + dy * dy * dy * dy, 0.25);
          if (dd < 1.3) { const j = y * w0 + x, z = 1 - smooth(dd, 0.72, 1.3); v[j] -= z * Math.max(0, v[j] - floor) + z * span * 0.03; }
        }
        v = blurF(v, w0, h0, 2);
      }
      const hs = toHsl(B.ink), cols = [];
      for (let i = 0; i < 7; i++) cols.push(fromHsl(hs[0], clamp(hs[1] * (1 - i * 0.025), 0, 1), clamp(hs[2] * 0.72 + i * 0.038, 0.03, 0.46)));
      // the light bands: a pale tone of the brand's hue, then the paper colour, warmed only a little by the accent
      cols.push(fromHsl(hs[0], hs[1] * 0.42, 0.62), mix(SOFT, fromHsl(hs[0], hs[1] * 0.5, 0.7), 0.16), mix(mix(B.paper, B.accent, 0.07), [0, 0, 0], 0.07), mix(mix(B.paper, B.accent, 0.13), [0, 0, 0], 0.16));
      const gm = new Float32Array(w0 * h0);
      for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { const gx = (v[y * w0 + Math.min(w0 - 1, x + 1)] - v[y * w0 + Math.max(0, x - 1)]) / 2, gy = (v[Math.min(h0 - 1, y + 1) * w0 + x] - v[Math.max(0, y - 1) * w0 + x]) / 2; gm[y * w0 + x] = Math.sqrt(gx * gx + gy * gy); }
      const s = Math.min(1, Math.sqrt(2.1e6 / (W * H))), w1 = Math.round(W * s), h1 = Math.round(H * s), out = mk(w1, h1), ox = out.getContext('2d'), od = ox.createImageData(w1, h1), D = od.data;
      const fx = w0 / w1, fy = h0 / h1, lift = Math.max(1, 0.006 * Math.min(w1, h1)), T = t.length;
      const bil = (a, X, Y) => { const x0 = clamp(Math.floor(X), 0, w0 - 1), y0 = clamp(Math.floor(Y), 0, h0 - 1), x1 = Math.min(w0 - 1, x0 + 1), y1 = Math.min(h0 - 1, y0 + 1), u = clamp(X - x0, 0, 1), w = clamp(Y - y0, 0, 1); return (a[y0 * w0 + x0] * (1 - u) + a[y0 * w0 + x1] * u) * (1 - w) + (a[y1 * w0 + x0] * (1 - u) + a[y1 * w0 + x1] * u) * w; };
      for (let y = 0; y < h1; y++) for (let x = 0; x < w1; x++) {
        const X = (x + 0.5) * fx - 0.5, Y = (y + 0.5) * fy - 0.5, val = bil(v, X, Y), g = Math.max(bil(gm, X, Y) * fx, 1e-6);
        let b = 0; while (b < T && val > t[b]) b++;
        let col = cols[b];
        if (b < T) {                                  // under the next band's edge: its shadow, then its edge
          const e = (t[b] - val) / g;
          if (e < lift * 4) { const f = 1 - 0.10 * Math.exp(-e / lift); col = [col[0] * f, col[1] * f, col[2] * f]; }
          if (e < 0.5) col = mix(col, cols[b + 1], 0.5 - e);
        }
        if (b > 0) { const e = (val - t[b - 1]) / g; if (e < 0.5) col = mix(cols[b - 1], col, 0.5 + e); }
        const i = (y * w1 + x) * 4; D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = 255;
      }
      ox.putImageData(od, 0, 0);
      c.save(); c.imageSmoothingQuality = 'high'; c.drawImage(out, 0, 0, W, H); c.restore();
      dither(S, 0.6);
      const box = [plan.x, plan.y, plan.x + plan.blk.width, plan.y + plan.blk.height]; guard(S, box, cols[0], 0.30);
      plan.blk.draw(plan.x, plan.y, TYPE_WHITE, sh(plan.blk.cap, 0.30));
      if (S.land) { const ph = 0.16 * H; partners(S, plan.right ? mx : W - mx, H - my - ph, ph, { anchor: plan.right ? 'left' : 'right', shadow: true }); }
      else partnerBand(S);
    },
    // A quiet close crop of the picture as a texture beside the title.
    texture(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, img = S.B.picture, d = dimsOf(img);
      // the calmest part of the picture, at half the widest crop
      const sw = 96, shh = Math.max(8, Math.round(sw * d[1] / d[0])), px = pixels(img, [0, 0, d[0], d[1]], sw, shh), lum = new Float32Array(sw * shh);
      for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      const ZOOM = 0.42, base = coverRect(d[0], d[1], W, H, 0.5, 0.5, ZOOM), cw = Math.max(2, Math.round(base[2] * sw / d[0])), chh = Math.max(2, Math.round(base[3] * sw / d[0]));
      let best = null;
      for (let gy = 0; gy <= 12; gy++) for (let gx = 0; gx <= 12; gx++) {
        const x0 = Math.round((sw - cw) * gx / 12), y0 = Math.round((shh - chh) * gy / 12); let g = 0, l = 0, l2 = 0, n = 0;
        for (let y = y0; y < y0 + chh && y < shh - 1; y++) for (let x = x0; x < x0 + cw && x < sw - 1; x++) { const j = y * sw + x; g += Math.abs(lum[j + 1] - lum[j]) + Math.abs(lum[j + sw] - lum[j]); l += lum[j]; l2 += lum[j] * lum[j]; n++; }
        if (!n) continue; g /= n; l /= n;
        // a texture: fine grain is wanted (an empty sky is no texture), large light-and-dark shapes are not
        const spread = Math.sqrt(Math.max(0, l2 / n - l * l));
        const score = 1.2 * spread - 2.5 * Math.min(g, 0.06) + 0.5 * Math.max(0, l - 0.62) + 1.5 * Math.max(0, 0.14 - l) + 0.002 * (Math.abs(gx - 6) + Math.abs(gy - 6));
        if (!best || score < best.score) best = { score, cx: (x0 + cw / 2) / sw, cy: (y0 + chh / 2) / shh };
      }
      photo(S, 0, 0, W, H, { cx: best ? best.cx : 0.5, cy: best ? best.cy : 0.5, cover: ZOOM, gain: 0.94 });
      dither(S, 0.8);
      if (S.land) {
        const ph = 0.17 * H, pb = partners(S, W - mx, H - my - ph, ph, { anchor: 'right', dry: true });
        const bw = 0.75 * W, y = S.top, blk = landType(S, mx, y, { tw: bw / 1.102, lines: S.nLines, themeW: bw }, pb);
        const box = [mx, y, mx + blk.width, y + blk.height], shade = shadeOf(S, box);
        scrim(S, box, shade, 0.40); guard(S, box, shade, 0.28);
        blk.draw(mx, y, TYPE_WHITE, sh(blk.cap, 0.55));
        partners(S, W - mx, H - my - ph, ph, { anchor: 'right', shadow: true });
      } else {
        const by = partnerBand(S, true), p = portraitBlock(S, S.logo ? S.L : my, by), shade = shadeOf(S, p.box);
        scrim(S, p.box, shade, 0.42, [0.95, 0.80]); guard(S, p.box, shade, 0.28);
        p.blk.draw(p.x, p.y, TYPE_WHITE, sh(p.blk.cap, 0.55));
        partnerBand(S);
      }
    },
    // A light, printed look: the picture above, dark type on warm white below.
    editorial(S) {
      const W = S.W, H = S.H, mx = S.mx, c = S.ctx, B = S.B;
      c.fillStyle = css(B.paper); c.fillRect(0, 0, W, H);
      if (S.land) {
        const top = Math.round(0.43 * H); photo(S, 0, 0, W, top, { gain: 0.98 });
        const ph = 0.21 * H, pb = partners(S, W - mx, top + (H - top - ph) / 2, ph, { anchor: 'right', plate: false, dry: true });
        let tw = 0.56 * W; if (pb) tw = Math.min(tw, pb[0] - 0.05 * W - mx);
        const blk = layoutBlock(S, { tw, lines: S.nLines, themeCap: 0.38, themeW: tw, maxH: H - top - 0.10 * H });
        blk.draw(mx, top + (H - top - blk.height) / 2, B.onPaper, null);
        partners(S, W - mx, top + (H - top - ph) / 2, ph, { anchor: 'right', plate: false });
      } else {
        const top = Math.round(0.34 * H); photo(S, 0, 0, W, top, { gain: 0.98 });
        const ph = 0.085 * H, low = B.partners.length ? 0.95 * H - ph : H - S.my;
        const p = portraitBlock(S, top, low - 0.02 * H, { themeCap: 0.36, gap: 0.52 });
        p.blk.draw(p.x, p.y, B.onPaper, null);
        partners(S, W / 2, low, ph, { anchor: 'centre', plate: false });
      }
    },
    // No picture: the dark colour, two quiet curves tone on tone, and the title as large as the screen allows.
    colour(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, c = S.ctx, B = S.B;
      c.fillStyle = css(B.ink); c.fillRect(0, 0, W, H);
      linearTone(S, 0, H, W, 0, B.inkHi, 0.35);
      const f1 = S.land ? X => H - 0.86 * H * Math.pow(clamp((X - 0.02 * W) / (0.98 * W), 0, 1), 1.25) : X => 0.74 * H - 0.34 * H * Math.pow(clamp(X / W, 0, 1), 1.3);
      const f2 = S.land ? X => H - 0.52 * H * Math.pow(clamp((X - 0.30 * W) / (0.70 * W), 0, 1), 1.3) : X => 0.93 * H - 0.26 * H * Math.pow(clamp(X / W, 0, 1), 1.4);
      c.fillStyle = css(B.band1, 0.42); underCurve(S, f1); c.fill();
      c.fillStyle = css(B.band2, 0.36); underCurve(S, f2); c.fill();
      dither(S);
      if (S.land) {
        const bw = W - 2 * mx, ph = 0.15 * H, py = S.logo ? Math.max(my, S.L / 2 - ph / 2) : my;
        const pb = partners(S, W - mx, py, ph, { anchor: 'right' });
        const topB = Math.max(S.L, pb ? pb[3] : 0, my) + 0.05 * H;
        const blk = layoutBlock(S, { tw: bw, lines: S.nLines, themeW: bw, themeFit: true, maxH: H - my - topB });
        blk.draw(mx, H - my - blk.height, B.onInk, null);
      } else {
        const by = partnerBand(S, true), p = portraitBlock(S, S.logo ? S.L : my, by);
        p.blk.draw(p.x, p.y, B.onInk, null);
        partnerBand(S);
      }
    },
    // The picture at full strength, with the type on a pane of dark, frosted glass.
    glass(S) {
      const W = S.W, H = S.H, mx = S.mx, my = S.my, c = S.ctx, B = S.B, u = Math.min(W, H);
      const crop = photo(S, 0, 0, W, H, {});
      let x0, y0, cw, chh, pad, blk, by = 0;
      if (S.land) {
        pad = 0.058 * H; cw = 0.64 * W; x0 = mx; y0 = S.top - 0.02 * H;
        blk = layoutBlock(S, { tw: cw - 2 * pad, lines: S.nLines, themeCap: 0.40, themeW: cw - 2 * pad, maxH: H - my - y0 - 2 * pad });
        cw = blk.width + 2 * pad; chh = blk.height + 2 * pad;
      } else {
        pad = 0.06 * W; x0 = 0.045 * W; cw = W - 2 * x0; by = partnerBand(S, true);
        const topB = S.logo ? S.L : my;
        blk = layoutBlock(S, { tw: cw - 2 * pad, lines: S.nLines, themeCap: 0.40, gap: 0.58, themeW: cw - 2 * pad, maxH: by - topB - 2 * pad - 0.06 * H });
        chh = blk.height + 2 * pad; y0 = topB + (by - topB - chh) / 2;
      }
      x0 = Math.round(x0); y0 = Math.round(y0); cw = Math.round(cw); chh = Math.round(chh);
      c.save(); c.shadowColor = css([0, 0, 0], 0.55); c.shadowBlur = 0.06 * u; c.shadowOffsetY = 0.012 * u; c.fillStyle = css(B.deep); c.fillRect(x0, y0, cw, chh); c.restore();
      c.save(); c.beginPath(); c.rect(x0, y0, cw, chh); c.clip();
      c.imageSmoothingQuality = 'high'; c.drawImage(softCopy(S, W, H, crop, 30), 0, 0, W, H);
      c.fillStyle = css(mix(B.ink, [0, 0, 0], 0.15), 0.70); c.fillRect(x0, y0, cw, chh);
      c.restore();
      const line = Math.max(2, Math.round(0.003 * u));
      c.fillStyle = css([255, 255, 255], 0.30); c.fillRect(x0, y0, cw, line);
      const g = c.createLinearGradient(0, y0, 0, y0 + chh); g.addColorStop(0, css([255, 255, 255], 0.30)); g.addColorStop(1, css([255, 255, 255], 0));
      c.fillStyle = g; c.fillRect(x0, y0, line, chh);
      blk.draw(x0 + pad, y0 + pad, TYPE_WHITE, null);
      if (S.land) { const ph = 0.15 * H; const pb = partners(S, W - mx, H - my - ph, ph, { anchor: 'right', dry: true }); if (!pb || pb[0] > x0 + cw + 0.02 * W || pb[1] > y0 + chh + 0.03 * H) partners(S, W - mx, H - my - ph, ph, { anchor: 'right', shadow: true }); else S.notes.push('The partner logos do not fit beside the glass on this screen.'); }
      else partnerBand(S);
    }
  };

  // Safe edges, overlaps and sizes, as plain notes (empty when all is well).
  function check(S) {
    const notes = [], W = S.W, H = S.H, by = {};
    S.boxes.forEach(b => { by[b[0]] = b; });
    ['title', 'line', 'partners'].forEach(name => {
      const b = by[name]; if (!b) return;
      const m = Math.min(b[1] / W, b[2] / H, (W - b[3]) / W, (H - b[4]) / H);
      if (m < 0.0495 && !(name === 'partners' && S.shape === 'portrait')) notes.push('The ' + name + ' is ' + (m * 100).toFixed(1) + '% from an edge.');
    });
    [['title', 'logo'], ['line', 'logo'], ['title', 'partners'], ['line', 'partners'], ['logo', 'partners']].forEach(p => {
      const a = by[p[0]], b = by[p[1]];
      if (a && b && a[1] < b[3] && b[1] < a[3] && a[2] < b[4] && b[2] < a[4]) notes.push('The ' + p[0] + ' overlaps the ' + p[1] + '.');
    });
    if (S.type && S.land) {
      if (S.type.titleEm < 0.06 * H - 0.5) notes.push('The title is ' + (S.type.titleEm / H * 100).toFixed(1) + '% of the screen height (6% is the least for a main screen).');
      if (S.type.lineEm && S.type.lineEm < 0.03 * H - 0.5) notes.push('The second line is ' + (S.type.lineEm / H * 100).toFixed(1) + '% of the screen height (3% is the least).');
    }
    return notes;
  }

  /* Draws one slide, the whole canvas. -> { look (what was drawn), asked, fallback, shape, boxes, type, notes } */
  function drawSlide(ctx, W, H, rawBrand, lookId) {
    const B = brand(rawBrand), notes = [];
    let look = LOOKS.find(l => l.id === lookId) || LOOKS.find(l => l.id === 'colour'), fallback = false;
    if (look.picture && !B.picture) { notes.push('This look needs a picture. Flat colour is shown until one is added.'); look = LOOKS.find(l => l.id === 'colour'); fallback = true; }
    const S = makeSlide(ctx, W, H, B);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, W, H);
    try { PAINT[look.id](S); }
    catch (error) {     // a picture the canvas may not read: say so and fall back, never leave a half-drawn slide
      if (look.id === 'colour') { ctx.restore(); throw error; }
      notes.push('This picture could not be read for the look (' + (error && error.message || error) + '). Flat colour is shown.');
      S.boxes = []; S.notes = []; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowColor = 'transparent'; ctx.clearRect(0, 0, W, H);
      look = LOOKS.find(l => l.id === 'colour'); fallback = true; PAINT.colour(S);
    }
    drawLogo(S);
    ctx.restore();
    S.layer = null;
    return { look: look.id, asked: lookId, fallback, shape: S.shape, boxes: S.boxes, type: S.type, debug: S.debug, notes: notes.concat(S.notes, check(S)) };
  }

  // ------------------------------------------------------------------ the lower third
  function wrapTitle(c, title, px, maxw, font) {
    if (!title) return [[], px];
    for (;;) {
      c.font = font(px);
      if (c.measureText(title).width <= maxw) return [[title], px];
      const words = title.split(' '); let best = null;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), wa = c.measureText(a).width, wb = c.measureText(b).width;
        const score = Math.max(wa, wb) - (/[,\-&]$/.test(a) ? 0.06 * maxw : 0);
        if (!best || score < best[0]) best = [score, a, b, Math.max(wa, wb)];
      }
      if (best && best[3] <= maxw) return [[best[1], best[2]], px];
      if (px < 8) return [[title], px];
      px *= 0.96;
    }
  }
  /* A lower third on a see-through frame of W x H: an accent strip, the name bold, the title regular.
     o: name, title, style 'dark' | 'picture' | 'white', brand, measure (true: lay out only)
     -> { x, y, w, h, lines } the bar's place in the frame, or null when there is nothing to show */
  function drawLowerThird(ctx, W, H, o) {
    o = o || {};
    const B = brand(o.brand), u = H / 1080, style = LOWER_THIRDS.some(s => s.id === o.style) ? o.style : 'dark';
    const name = String(o.name == null ? '' : o.name).replace(/\s+/g, ' ').trim(), title = String(o.title == null ? '' : o.title).replace(/\s+/g, ' ').trim();
    if (!o.measure) ctx.clearRect(0, 0, W, H);
    if (!name && !title) return null;
    const bold = px => '700 ' + px + 'px ' + B.stack, plain = px => B.regular + ' ' + px + 'px ' + B.stack;
    const strip = LT.strip * u, padL = LT.padL * u, padR = LT.padR * u, padT = LT.padT * u, padB = LT.padB * u;
    const maxw = LT.maxW * W - (strip + padL + padR);
    ctx.save(); track(ctx, 0);
    let ns = LT.ns * u; ctx.font = bold(ns);
    let nw = name ? ctx.measureText(name).width : 0;
    if (nw > maxw) { ns *= maxw / nw; nw = maxw; }
    const wrapped = wrapTitle(ctx, title, LT.ts * u, maxw, plain), lines = wrapped[0], ts = wrapped[1];
    ctx.font = plain(ts);
    const cw = Math.max.apply(null, [nw].concat(lines.map(t => ctx.measureText(t).width)));
    const bw = Math.max(LT.minW * W, strip + padL + cw + padR), nh = LT.nameLH * LT.ns * u, th = LT.titleLH * LT.ts * u;
    const bh = padT + (name ? nh : 0) + (lines.length ? (name ? LT.gap * u : 0) + lines.length * th : 0) + padB;
    const x0 = Math.round(LT.left * W), y1 = Math.round(H - LT.bottom * H), x1 = Math.round(x0 + bw), y0 = Math.round(y1 - bh);
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, lines: lines.length };
    if (o.measure) { ctx.restore(); return box; }
    const white = style === 'white', bar = white ? SOFT : B.ink, nameC = white ? CHAR : TYPE_WHITE, titleC = white ? [60, 66, 70] : mix(TYPE_WHITE, B.ink, 0.10);
    ctx.save(); ctx.shadowColor = css([0, 0, 0], LT.shadow[2] * 1.5); ctx.shadowBlur = LT.shadow[1] * u * 2; ctx.shadowOffsetY = LT.shadow[0] * u;
    ctx.fillStyle = css(bar, style === 'picture' && B.picture ? 1 : white ? 0.97 : 0.96); ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.restore();
    if (style === 'picture' && B.picture) {
      // the bar is a window on the picture, taken dark in the brand's hue so the name reads
      const S = { ctx, W, H, B }, h = toHsl(B.ink);
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
      photo(S, 0, 0, W, H, { gamma: 0.35, mult: fromHsl(h[0], Math.min(h[1], 0.55), 0.46), ceil: false });
      ctx.restore();
    }
    ctx.fillStyle = css(B.accent); ctx.fillRect(x0, y0, Math.round(strip), y1 - y0);
    const tx = x0 + strip + padL; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    const put = (txt, font, colour, top, lh) => {
      ctx.font = font; ctx.fillStyle = css(colour);
      const m = ctx.measureText('Hg'), asc = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent, desc = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent;
      ctx.fillText(txt, tx, top + (lh - (asc + desc)) / 2 + asc);
    };
    let top = y0 + padT;
    if (name) { put(name, bold(ns), nameC, top, nh); top += nh + LT.gap * u; }
    lines.forEach((t, k) => put(t, plain(ts), titleC, top + k * th, th));
    ctx.restore();
    return box;
  }

  root.ShowaveEventLook = Object.freeze({ VERSION: '2026.11.18', LOOKS, LOWER_THIRDS, LT, brand, ready, ensureFaces, drawSlide, drawLowerThird,
    tools: Object.freeze({ parse, hexOf, mix, lumOf, toHsl, fromHsl }) });
})(typeof window !== 'undefined' ? window : globalThis);
