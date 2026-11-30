/* SHOWAVE Sign - scene designs: a finished look for a whole show in one step.

   A design writes scene sources (openlive-signing-sceneedit.js) and scene settings (look, side panel, card colours)
   for the project's Signing, Showcase and Title card scenes, from the project's own details ({title}, {org}), its
   logo and a colour set. Every source it adds carries design: '<id>', so applying again (another design, colour set
   or logo) replaces only design sources and keeps the user's own. One commit: Ctrl+Z puts everything back.

   SHOWAVE Signature
     Signing   a textured stage with a soft light behind the page, the page lifted with a shadow; on the left the
               logo on a light plate, the event title and organisation; on the right, while someone signs, NOW SIGNING
               with their name and title ({signer}, {signer_title}); between signatures the running count
     Showcase  the framed print with the same left column and SIGNED BY with every name ({signers})
     The columns are measured from where the page really sits and from the project's own words; where the sides are
     too narrow (portrait LED, 4:3, a landscape document) a header and a caption band take their place.

   Launch Spotlight (the DVI launch signing look)
     Signing   holding art on one half (the project's title card in the colour set, or an image), the page on the
               other; while someone signs, the page zooms to their field under a soft light (look.spotlight) with a
               lower third: NOW SIGNING, the name and title; between signatures the running count
     Showcase  the holding art beside the framed print, with SIGNED BY and every name on one line
     Narrow outputs keep the page full height: no side panel, the logo, the spotlight and the lower third.

   Both: Title card in the colour set with the logo plate.

     SS.SCENE_DESIGNS                  {id: {label, detail}}
     SS.sceneDesigns.palettes          the colour sets
     SS.sceneDesigns.build(state, id, {palette, logo, holding, scenes: [ids]}) -> [{index, sceneId, layers, look, card, side}]
     SS.sceneDesigns.apply(id, opts)   -> commit promise
     SS.sceneDesigns.remove(sceneIds)  takes every design source off (the user's own stay)
     SS.sceneDesigns.open(anchor)      the design popover (Scenes panel › Design) */
(function (global) {
  'use strict';
  var SS = global.ShowaveSigning;
  if (!SS || !SS.engine) throw new Error('openlive-signing-engine.js must load before openlive-signing-designs.js');
  if (SS.sceneDesigns) return;
  var M = SS.model, OPS = SS.ops;
  var Studio = function () { return global.ShowaveSigningStudio; };

  SS.SCENE_DESIGNS = {
    signature: { label: 'SHOWAVE Signature', detail: 'A lit stage, the page lifted, live names beside it' },
    spotlight: { label: 'Launch Spotlight', detail: 'Holding art beside the page; the signature zooms into a spotlight with a lower third' }
  };

  // base/glow/edge: the stage (centre light, field, corners); halo: the light behind the page; grain: the texture.
  var PALETTES = {
    national: { label: 'National', note: 'Charcoal, gold and red', base: '#0D0E11', glow: '#2B2E35', edge: '#040405', halo: '#FFFFFF', grain: 0.08,
      accent: '#F2CD12', accent2: '#DA1F26', text: '#FFFFFF', soft: '#C4C7CC',
      card: { base: '#0B0C0F', glow: '#F2CD12', deep: '#24272D', light: '#E9EDF3' } },
    royal: { label: 'Royal', note: 'Navy and gold', base: '#08102A', glow: '#1F3570', edge: '#02040C', halo: '#C9D7FF', grain: 0.08,
      accent: '#D4AF37', accent2: '#D4AF37', text: '#FFFFFF', soft: '#B8C2DA',
      card: { base: '#0A1022', glow: '#D4AF37', deep: '#1E3A8A', light: '#DCE6FF' } },
    emerald: { label: 'Emerald', note: 'Deep green and gold', base: '#06160F', glow: '#164A37', edge: '#010705', halo: '#CDEFDD', grain: 0.08,
      accent: '#D9B861', accent2: '#2FA37A', text: '#FFFFFF', soft: '#BCD3C8',
      card: { base: '#05130E', glow: '#D9B861', deep: '#0E6B4A', light: '#E2F2EA' } },
    ivory: { label: 'Ivory', note: 'Light paper and ink', light: true, base: '#E3DCCD', glow: '#F7F3EA', edge: '#CBC1AC', halo: '#FFFFFF', grain: 0.05,
      accent: '#A8812F', accent2: '#1B2333', text: '#151922', soft: '#4F5563',
      card: { base: '#1B2333', glow: '#C9A24B', deep: '#3A4A6B', light: '#F3EBDD' } }
  };
  var TYPES = { signing: 1, showcase: 1, title: 1 };

  function hexA(hex, a) {   // #RRGGBB + alpha (0..1) -> #RRGGBBAA
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return '#' + h.slice(0, 6) + ('0' + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16)).slice(-2);
  }

  // The height (share of the output height) and line count a text source takes, with the project's words and fonts.
  var CTX = null;
  function measure(state, l, o) {
    try {
      var C = SS.compose, ctx = CTX || (CTX = SS.canvas(8, 8).getContext('2d'));
      var L = C.textLayout(ctx, C.sceneTextState ? C.sceneTextState(state, l) : state, l, { x: 0, y: 0, w: o.w, h: o.h });
      return { n: L.lines.length, h: Math.max(L.lineHeight * L.lines.length, L.size) / o.h };
    } catch (e) {
      return { n: 2, h: 2 * (l.size || 0.05) * (l.lineHeight || 1.18) * Math.min(o.w, o.h) / o.h };
    }
  }

  /* ---------------------------------------------------------------- the parts both designs use */
  function kit(state, P, logoId, tag) {
    var o = state.settings.output, W = o.w, H = o.h;
    var K = { o: o, W: W, H: H, sy: Math.min(W, H) / H, under: [], over: [] };
    K.mk = function (kind, name, props) { var l = SS.newSceneLayer(kind, { name: name, props: props }); l.design = tag; return l; };
    K.text = function (name, t, props) {
      return K.mk('text', name, Object.assign({ text: t, font: 'sans', weight: 600, size: 0.022, color: P.text, align: 'left', shadow: false, lineHeight: 1.15, valign: 'top' }, props));
    };
    K.when = function (l, w) { l.when = w; return l; };
    K.grad = function (a, b) { return { type: 'linear', angle: 90, stops: [{ at: 0, color: hexA(a, 1) }, { at: 1, color: hexA(b, 1) }] }; };
    K.fadeLine = function (name, y, h, col) {
      return K.mk('rect', name, { x: 0, y: y, w: 1, h: h, fill: col, gradient: { type: 'linear', angle: 90, stops: [{ at: 0, color: hexA(col, 0) }, { at: 0.5, color: hexA(col, 1) }, { at: 1, color: hexA(col, 0) }] } });
    };
    K.titleShadow = P.light ? false : { x: 0, y: 0.04, blur: 0.22, color: 'rgba(0,0,0,.5)' };
    var media = logoId ? M.media(state, logoId) : null, la = media && media.w > 0 && media.h > 0 ? media.w / media.h : 2.2;
    // The logo on a light plate (the brand's own colours stay on a light field). h: the plate's height (share of H).
    K.plate = function (x, y, h, centred) {
      if (!logoId) return null;
      var pad = h * 0.17, lh = h - 2 * pad, lw = lh * la * H / W, px = pad * 1.5 * H / W, w = lw + 2 * px;
      if (centred) x -= w / 2;
      K.over.push(K.mk('rect', 'Logo plate', { x: x, y: y, w: w, h: h, fill: '#FFFFFF', radius: 0.01, shadow: { y: 0.006, blur: 0.03, color: P.light ? 'rgba(20,24,32,.2)' : 'rgba(0,0,0,.55)' } }));
      K.over.push(K.mk('image', 'Logo', { mediaId: logoId, fit: 'contain', x: x + px, y: y + pad, w: lw, h: lh }));
      return { x: x, y: y, w: w, h: h };
    };
    // A kicker: small spaced capitals.
    K.K = 0.0175; K.kH = K.K * 1.3 * K.sy;
    K.kicker = function (name, t, x, y, w, props) {
      return K.text(name, t, Object.assign({ x: x, y: y, w: w, h: K.kH, size: K.K, weight: 700, spacing: 0.3, color: P.accent }, props));
    };
    return K;
  }
  // Title card: the card in the colour set; the plate lines up with the card's text edge (or centres on portrait).
  function titleCard(K, P) {
    var padX = Math.round(Math.min(K.W, K.H * 1.78) * 0.07) / K.W;
    if (K.W > K.H) K.plate(padX, 0.045, 0.09 * K.sy); else K.plate(0.5, 0.03, 0.065 * K.sy, true);
    return { layers: K.over, look: null, card: { colors: Object.assign({}, P.card) }, side: null };
  }
  // Where the page will sit with this look (and side panel), the showcase print with its mat. Shares of W and H.
  function pageBox(state, sc, look, side) {
    var s2 = Object.assign({}, sc, { look: Object.assign({}, sc.look || {}, look) });
    if (side) s2.side = Object.assign({}, sc.side || {}, side);
    var g = SS.compose.sceneGeometry(state, s2), p = g.page, o = state.settings.output;
    var m = sc.type === 'showcase' ? Math.min(p.w, p.h) * 0.035 : 0;
    var A = g.area;
    return { l: (p.x - m) / o.w, r: (p.x + p.w + m) / o.w, t: (p.y - m) / o.h, b: (p.y + p.h + m) / o.h,
      area: { x: A.x / o.w, y: A.y / o.h, w: A.w / o.w, h: A.h / o.h } };
  }

  /* ---------------------------------------------------------------- SHOWAVE Signature */
  function signature(state, sc, P, logoId) {
    var K = kit(state, P, logoId, 'signature'), W = K.W, H = K.H, sy = K.sy, o = K.o, under = K.under, over = K.over;
    var text = K.text, when = K.when, grad = K.grad, kicker = K.kicker, titleShadow = K.titleShadow, kH = K.kH, KS = K.K;
    if (sc.type === 'title') return titleCard(K, P);
    var signing = sc.type === 'signing', noSide = { kind: 'none' };
    var X = 0.034, GAP = 0.028;
    var look = signing ? { fit: 'contain', backdrop: 'black', safe: 0.075, dim: 0, lift: true, spotlight: false } : { fit: 'contain', backdrop: 'black', safe: 0, dim: 0, spotlight: false };
    var pg = pageBox(state, sc, look, noSide), cwL = pg.l - GAP - X, xR = pg.r + GAP, cwR = 1 - X - xR;
    var wide = W / H >= 1.3 && Math.min(cwL, cwR) >= 0.16;
    if (!wide) {
      // room above the page for the header and below it for the caption band
      look = signing ? { fit: 'contain', backdrop: 'black', safe: 0.15, dim: 0, lift: true, spotlight: false } : { fit: 'contain', backdrop: 'black', safe: 0.17, dim: 0, spotlight: false };
      pg = pageBox(state, sc, look, noSide);
    }

    // the stage: a lit field with texture, and a soft light behind the page
    under.push(K.mk('rect', 'Stage', { x: 0, y: 0, w: 1, h: 1, fill: P.base, under: true, grain: P.grain,
      gradient: { type: 'radial', cx: 0.5, cy: 0.42, r: 0.8, stops: [{ at: 0, color: P.glow }, { at: 0.55, color: P.base }, { at: 1, color: P.edge }] } }));
    under.push(K.mk('rect', 'Backlight', { x: 0, y: 0, w: 1, h: 1, fill: P.halo, under: true,
      gradient: { type: 'radial', cx: (pg.l + pg.r) / 2, cy: (pg.t + pg.b) / 2, r: wide ? 0.36 : 0.5, stops: [
        { at: 0, color: hexA(P.halo, P.light ? 0.7 : 0.12) }, { at: 0.5, color: hexA(P.halo, P.light ? 0.3 : 0.045) }, { at: 1, color: hexA(P.halo, 0) }] } }));

    // the rhythm between parts (shares of the height)
    var ruleH = 0.0045 * sy, G1 = 0.024 * sy, G2 = 0.014 * sy, G3 = 0.022 * sy;

    if (wide) {
      // left column: plate on the page's top line, then rule, kicker, title, organisation
      var pl = K.plate(X, pg.t, 0.1 * sy);
      var TS = 0.047, title = text('Title', '{title}', { x: X, w: cwL, h: 3 * TS * 1.12 * sy, font: 'elegant', weight: 700, size: TS, lineHeight: 1.12, shadow: titleShadow,
        fit: 'shrink', maxLines: 3, fitHeight: true, fitMin: 0.6 * TS });
      title.h = measure(state, title, o).h + 0.004;
      var OS = 0.021, org = text('Organisation', '{org}', { x: X, w: cwL, h: 2 * OS * 1.25 * sy, size: OS, weight: 600, color: P.soft, lineHeight: 1.25,
        fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.75 * OS });
      org.h = measure(state, org, o).h + 0.004;
      var leftH = ruleH + G1 + kH + G2 + title.h + G3 + org.h;
      // the block sits a little under the page's centre, which balances the plate above it
      var T = Math.max(pl ? pl.y + pl.h + 0.05 * sy : pg.t, (pg.t + pg.b) / 2 + 0.02 - leftH / 2);
      var yK = T + ruleH + G1, yH = yK + kH + G2;
      over.push(K.mk('rect', 'Accent rule', { x: X, y: T, w: 0.055, h: ruleH, fill: P.accent, gradient: grad(P.accent, P.accent2) }));
      over.push(kicker('Kicker', signing ? 'SIGNING CEREMONY' : 'SIGNED', X, yK, cwL));
      title.y = yH; over.push(title);
      org.y = yH + title.h + G3; over.push(org);

      // right column, on the same lines: rule, kicker, then the live part
      over.push(K.mk('rect', 'Right rule', { x: xR, y: T, w: 0.055, h: ruleH, fill: P.accent, gradient: grad(P.accent, P.accent2) }));
      if (signing) {
        var NS = 0.054, nameH = NS * 1.2 * sy;
        over.push(when(kicker('Now signing', 'NOW SIGNING', xR, yK, cwR), 'signing'));
        // a longer name gets smaller; a very long one takes two lines, always inside its own box
        over.push(when(text('Signatory', '{signer}', { x: xR, y: yH, w: cwR, h: nameH, font: 'elegant', weight: 700, size: NS, lineHeight: 1.1, shadow: titleShadow,
          fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.3 * NS, valign: 'bottom' }), 'signing'));
        over.push(when(text('Signatory title', '{signer_title}', { x: xR, y: yH + nameH + 0.012 * sy, w: cwR, h: 2 * OS * 1.25 * sy, size: OS, weight: 500, color: P.soft, lineHeight: 1.25,
          fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.75 * OS }), 'signing'));
        // the running count on the organisation's line across the page
        over.push(when(kicker('Progress', '{signed} of {total} signed', xR, Math.max(org.y, yH + nameH + 0.012 * sy + 2 * OS * 1.25 * sy + G3) + (OS - KS) * 0.92 * sy, cwR,
          { upper: true, color: P.soft, spacing: 0.22 }), 'signing'));
        over.push(when(kicker('Signatures', 'SIGNATURES', xR, yK, cwR), 'idle'));
        over.push(when(text('Count', '{signed} of {total}', { x: xR, y: yH, w: cwR, h: 0.08 * 1.15 * sy, font: 'elegant', weight: 700, size: 0.08, lineHeight: 1.1, shadow: titleShadow,
          fit: 'shrink', maxLines: 1, valign: 'baseline' }), 'idle'));
      } else {
        over.push(kicker('Signed by', 'SIGNED BY', xR, yK, cwR));
        over.push(text('Names', '{signers}', { x: xR, y: yH, w: cwR, h: Math.max(0.1, pg.b - yH), font: 'elegant', weight: 600, size: 0.03, lineHeight: 1.42,
          fit: 'shrink', fitHeight: true, fitMin: 0.016 }));
      }
      over.push(K.fadeLine('Light line', 0.968, 0.0035 * sy, P.accent));
      if (P.accent2 !== P.accent && !P.light) over.push(K.fadeLine('Light line 2', 0.975, 0.0025 * sy, P.accent2));
    } else {
      // narrow: a header above the page (plate and title) and a caption band under it
      var hx = 0.04 * sy * H / W, top = 0.03, th = Math.max(0.075 * sy, pg.t - top - 0.02), ph = 0.075 * sy;
      var hp = K.plate(hx, top + (th - ph) / 2, ph);      // the plate and the title share the header's centre line
      var tx = hp ? hp.x + hp.w + 0.03 : 0.06, tw = hp ? 1 - hx - tx : 0.88;
      over.push(text('Title', '{title}', { x: tx, y: top, w: tw, h: th, font: 'elegant', weight: 700, size: 0.034, lineHeight: 1.1, shadow: titleShadow,
        align: hp ? 'left' : 'center', valign: 'middle', fit: 'shrink', fitHeight: true, fitMin: 0.02 }));
      var band = pg.b + 0.02, cw = 0.88, cx = 0.06;
      if (signing) {
        var nS = 0.044, nH = nS * 1.2 * sy, tH = 0.019 * 1.25 * sy, capH = kH + G2 + nH + 0.006 * sy + tH;
        var y0 = band + Math.max(0, (0.975 - band - capH) / 2);
        over.push(when(kicker('Now signing', 'NOW SIGNING', cx, y0, cw, { align: 'center' }), 'signing'));
        over.push(when(text('Signatory', '{signer}', { x: cx, y: y0 + kH + G2, w: cw, h: nH, font: 'elegant', weight: 700, size: nS, align: 'center', shadow: titleShadow,
          fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.3 * nS, valign: 'bottom' }), 'signing'));
        over.push(when(text('Signatory title', '{signer_title}', { x: cx, y: y0 + kH + G2 + nH + 0.006 * sy, w: cw, h: tH, size: 0.019, weight: 500, color: P.soft, align: 'center',
          fit: 'shrink', maxLines: 1, fitMin: 0.013 }), 'signing'));
        over.push(when(kicker('Signatures', 'SIGNATURES', cx, y0, cw, { align: 'center' }), 'idle'));
        over.push(when(text('Count', '{signed} of {total}', { x: cx, y: y0 + kH + G2, w: cw, h: nH, font: 'elegant', weight: 700, size: nS, align: 'center', shadow: titleShadow,
          valign: 'baseline' }), 'idle'));
      } else {
        over.push(kicker('Signed by', 'SIGNED BY', cx, band, cw, { align: 'center' }));
        over.push(text('Names', '{signers}', { x: cx, y: band + kH + G2, w: cw, h: Math.max(0.04, 0.975 - band - kH - G2), size: 0.022, weight: 600, align: 'center', lineHeight: 1.3,
          fit: 'shrink', fitHeight: true, fitMin: 0.012 }));
      }
      over.push(K.fadeLine('Light line', 0.988, 0.003 * sy, P.accent));
    }
    return { layers: under.concat(over), look: look, card: null, side: sc.side && sc.side.kind && sc.side.kind !== 'none' ? noSide : null };
  }

  /* ---------------------------------------------------------------- Launch Spotlight */
  function spotlight(state, sc, P, logoId, opts) {
    var K = kit(state, P, logoId, 'spotlight'), W = K.W, H = K.H, sy = K.sy, over = K.over;
    var text = K.text, when = K.when, kicker = K.kicker, titleShadow = K.titleShadow, kH = K.kH;
    if (sc.type === 'title') return titleCard(K, P);
    var signing = sc.type === 'signing', holding = opts && opts.holding && M.media(state, opts.holding) ? opts.holding : null;
    // the field a third of the height, a little above centre; the bottom quarter may stay open for the lower third
    var spot = { box: 0.32, anchorY: 0.4, foot: 0.26, maxScale: 4, dim: 0.55, tint: P.light ? '#1B2333' : P.edge };
    var side = { kind: holding ? 'media' : 'title', mediaId: holding, at: 'left', card: { headline: '{org}', title: '{title}', line: '', colors: Object.assign({}, P.card) } };
    var wide = W / H >= 1.3;
    if (!wide) side = { kind: 'none' };
    var bd = P.light ? { backdrop: 'color', color: P.base } : { backdrop: 'gradient', color: P.base };
    var look = Object.assign(signing ? { fit: 'contain', safe: wide ? 0.04 : 0.07, dim: 0, lift: false, spotlight: spot }
      : { fit: 'contain', safe: 0.17, dim: 0, spotlight: false }, bd);
    var pg = pageBox(state, sc, look, side), A = pg.area;
    var ruleW = Math.max(2, Math.round(H * 0.003)) / W;
    var shade = function (name, x, w, y, h, a) {      // a band rising from the bottom, solid behind the words
      return K.mk('rect', name, { x: x, y: y, w: w, h: h, fill: P.base, gradient: { type: 'linear', angle: 0, stops: [
        { at: 0, color: hexA(P.base, a) }, { at: 0.5, color: hexA(P.base, a * 0.9) }, { at: 1, color: hexA(P.base, 0) }] } });
    };

    if (wide) {
      // the logo on the holding half (a title card centres its words, so the plate centres too) and a seam of light
      var sideX = A.x > 0.25 ? 0 : A.x + A.w, sideW = 1 - A.w;
      K.plate(sideX + sideW / 2, 0.05, 0.085 * sy, true);
      var seamX = A.x > 0.25 ? A.x : A.x + A.w;
      over.push(K.mk('rect', 'Seam', { x: seamX - ruleW / 2, y: 0, w: ruleW, h: 1, fill: P.accent, gradient: { type: 'linear', angle: 180, stops: [
        { at: 0, color: hexA(P.accent, 0) }, { at: 0.5, color: hexA(P.accent, 0.9) }, { at: 1, color: hexA(P.accent, 0) }] } }));
      // the running count on the holding half's floor, under its horizon (with a shade over holding art)
      if (holding) over.push(shade('Count shade', sideX, sideW, 0.84, 0.16, 0.85));
      over.push(kicker('Count', '{signed} of {total} signed', sideX, 0.915, sideW, { upper: true, align: 'center', color: P.light && holding ? P.text : P.card.glow, spacing: 0.26 }));
    } else {
      K.plate(0.04 * sy * H / W, 0.025, 0.055 * sy);
    }

    // the lower third over the page area: accent bar, kicker, name, title
    var mX = A.x + 0.045 * sy * H / W, mW = A.w - 2 * 0.045 * sy * H / W;
    var NS = 0.05, nameH = NS * 1.2 * sy, LS = 0.021, lineH = LS * 1.25 * sy, G2 = 0.012 * sy;
    if (signing) {
      // the band rises well above the words, so the foot of a zoomed page fades into it
      var bottom = 0.945, yK = bottom - (kH + G2 + nameH + 0.008 * sy + lineH), y0 = yK - 0.21 * sy;
      over.push(when(shade('Lower third shade', A.x, A.w, y0, 1 - y0, 0.96), 'signing'));
      over.push(when(K.mk('rect', 'Lower third bar', { x: mX, y: yK, w: Math.max(3, Math.round(H * 0.004)) / W, h: kH + G2 + nameH + 0.008 * sy + lineH, fill: P.accent }), 'signing'));
      var tx = mX + 0.022 * sy * H / W, tw = mW - (tx - mX);
      over.push(when(kicker('Now signing', 'NOW SIGNING', tx, yK, tw, { color: P.accent }), 'signing'));
      over.push(when(text('Signatory', '{signer}', { x: tx, y: yK + kH + G2, w: tw, h: nameH, font: 'elegant', weight: 700, size: NS, lineHeight: 1.1, shadow: titleShadow,
        fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.3 * NS, valign: 'bottom' }), 'signing'));
      over.push(when(text('Signatory title', '{signer_title}', { x: tx, y: yK + kH + G2 + nameH + 0.008 * sy, w: tw, h: 2 * lineH, size: LS, weight: 500, color: P.soft, lineHeight: 1.25,
        fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.75 * LS }), 'signing'));
      // narrow (no holding half): between signatures the count sits in the margin under the page instead
      if (!wide) over.push(when(kicker('Count', '{signed} of {total} signed', A.x, (pg.b + 1) / 2 - kH / 2, A.w, { upper: true, align: 'center', color: P.soft, spacing: 0.24 }), 'idle'));
    } else {
      var yS = 0.95 - (kH + G2 + 2 * lineH);
      over.push(shade('Lower third shade', A.x, A.w, yS - 0.06 * sy, 1 - (yS - 0.06 * sy), 0.9));
      over.push(kicker('Signed by', 'SIGNED BY', mX, yS, mW, { align: 'center' }));
      over.push(text('Names', '{signers_inline}', { x: mX, y: yS + kH + G2, w: mW, h: 2 * lineH, size: LS * 1.1, weight: 600, align: 'center', lineHeight: 1.25,
        fit: 'shrink', maxLines: 2, fitHeight: true, fitMin: 0.6 * LS }));
    }
    return { layers: over, look: look, card: null, side: side.kind === 'none' && !(sc.side && sc.side.kind && sc.side.kind !== 'none') ? null : side };
  }

  var BUILDERS = { signature: signature, spotlight: spotlight };

  function build(state, id, opts) {
    var P = PALETTES[opts.palette] || PALETTES.national, out = [], make = BUILDERS[id] || signature;
    state.scenes.forEach(function (sc, i) {
      if (!TYPES[sc.type] || (opts.scenes && opts.scenes.indexOf(sc.id) < 0)) return;
      var d = make(state, sc, P, opts.logo && M.media(state, opts.logo) ? opts.logo : null, opts);
      // the design's sources go around the user's own: stage behind everything, the rest in front, theirs between;
      // any earlier design's sources go
      var own = (sc.layers || []).filter(function (l) { return !l.design; });
      var behind = d.layers.filter(function (l) { return l.under; }), front = d.layers.filter(function (l) { return !l.under; });
      out.push({ index: i, sceneId: sc.id, layers: behind.concat(own, front), look: d.look, card: d.card, side: d.side });
    });
    return out;
  }

  function apply(id, opts) {
    var S = Studio(), st = S.state;
    if (!st) return Promise.resolve({ ok: false });
    var plan = build(st, id, opts), ops = [], require = [], skipped = [];
    plan.forEach(function (p) {
      var sc = st.scenes[p.index], o = [OPS.set(['scenes', p.index, 'layers'], p.layers)];
      if (p.look) o.push(OPS.merge(['scenes', p.index, 'look'], p.look));
      if (p.card) o.push(OPS.merge(['scenes', p.index, 'card'], p.card));
      if (p.side) o.push(OPS.set(['scenes', p.index, 'side'], Object.assign({ kind: 'none', mediaId: null, at: 'left' }, sc.side || {}, p.side)));
      if (S.lockReason && S.lockReason(o)) { skipped.push(sc.name || 'a scene'); return; }
      ops.push.apply(ops, o);
      require.push({ path: ['scenes', p.index, 'id'], eq: p.sceneId });
    });
    if (skipped.length) S.ui.toast('Not changed while on air and locked: ' + skipped.join(', ') + '. Unlock to restyle it.', { kind: 'warn' });
    if (!ops.length) return Promise.resolve({ ok: false, empty: true });
    return S.commit('Apply design: ' + SS.SCENE_DESIGNS[id].label + ' (' + (PALETTES[opts.palette] || PALETTES.national).label + ')', ops,
      { require: require, conflictText: 'The scenes changed on another screen. Apply the design again.' });
  }

  function remove(sceneIds) {
    var S = Studio(), st = S.state, ops = [], require = [];
    st.scenes.forEach(function (sc, i) {
      if (sceneIds && sceneIds.indexOf(sc.id) < 0) return;
      var list = sc.layers || [], keep = list.filter(function (l) { return !l.design; });
      if (keep.length === list.length) return;
      ops.push(OPS.set(['scenes', i, 'layers'], keep));
      require.push({ path: ['scenes', i, 'id'], eq: sc.id });
    });
    if (!ops.length) return Promise.resolve({ ok: true, empty: true });
    return S.commit('Remove the scene design', ops, { require: require });
  }

  /* ---------------------------------------------------------------- the popover */
  function open(anchor) {
    var S = Studio(), ui = S.ui, st = S.state;
    if (!st) return;
    var eligible = st.scenes.filter(function (sc) { return TYPES[sc.type]; });
    if (!eligible.length) { ui.toast('Add a Signing, Showcase or Title card scene first.', { kind: 'info' }); return; }
    var can = S.canEdit ? S.canEdit() : true;
    if (can !== true) { ui.toast(can, { kind: 'warn' }); return; }
    var images = st.content.media.filter(function (m) { return m.kind === 'image'; });
    // start from what the scenes wear now
    var used = null, current = null, holdingNow = '';
    eligible.forEach(function (sc) {
      (sc.layers || []).forEach(function (l) { if (l.design && !current) current = l.design; if (l.design && l.type === 'image' && !used) used = l.mediaId; });
      if (sc.side && sc.side.kind === 'media' && sc.side.mediaId && !holdingNow) holdingNow = sc.side.mediaId;
    });
    var guess = used || (images.find(function (m) { return /logo/i.test(m.name || ''); }) || {}).id || '';
    var sel = { design: BUILDERS[current] ? current : 'signature', palette: 'national', logo: guess, holding: holdingNow, scenes: eligible.map(function (sc) { return sc.id; }) };
    var pop = null;
    var holdRow = ui.el('div', 'sg-dz-hold');
    var designs = Object.keys(SS.SCENE_DESIGNS).map(function (k) {
      var D = SS.SCENE_DESIGNS[k];
      var b = ui.el('button', 'sg-dz-design', { type: 'button', 'aria-pressed': String(k === sel.design) }, [ui.el('strong', '', { text: D.label }), ui.el('span', '', { text: D.detail })]);
      b.addEventListener('click', function () {
        sel.design = k;
        designs.forEach(function (c) { c.setAttribute('aria-pressed', String(c === b)); });
        holdRow.hidden = k !== 'spotlight';
      });
      return b;
    });
    var chips = Object.keys(PALETTES).map(function (k) {
      var P = PALETTES[k];
      var b = ui.el('button', 'sg-dz-pal', { type: 'button', 'aria-pressed': String(k === sel.palette), title: P.label + ' · ' + P.note }, [
        ui.el('span', 'sg-dz-dots', null, [P.base, P.accent, P.accent2].map(function (c) { return ui.el('i', '', { style: 'background:' + c }); })),
        ui.el('span', 'sg-dz-pal-name', { text: P.label })]);
      b.addEventListener('click', function () { sel.palette = k; chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c === b)); }); });
      return b;
    });
    var imgOpts = images.map(function (m) { return [m.id, m.name || 'Image']; });
    var logo = ui.select({ ariaLabel: 'Logo', options: [['', 'No logo']].concat(imgOpts), onChange: function (v) { sel.logo = v; } });
    if (logo.setValue) logo.setValue(sel.logo); else logo.value = sel.logo;
    var hold = ui.select({ ariaLabel: 'Holding art', options: [['', 'Title card, from the project']].concat(imgOpts), onChange: function (v) { sel.holding = v; } });
    if (hold.setValue) hold.setValue(sel.holding); else hold.value = sel.holding;
    holdRow.appendChild(ui.el('div', 'sg-dz-label', { text: 'Beside the page' }));
    holdRow.appendChild(ui.el('div', 'sg-dz-row', null, [hold]));
    holdRow.hidden = sel.design !== 'spotlight';
    var toggles = eligible.map(function (sc) {
      var t = ui.toggle({ label: (S.sceneLabel ? S.sceneLabel(st, sc) : sc.name) + ' · ' + SS.SCENE_TYPES[sc.type].label, onChange: function (v) {
        sel.scenes = sel.scenes.filter(function (x) { return x !== sc.id; }); if (v) sel.scenes.push(sc.id);
      } });
      if (t.setValue) t.setValue(true);
      return t;
    });
    var applyBtn = ui.button({ label: 'Apply design', primary: true, small: true, onClick: function () {
      if (!sel.scenes.length) { ui.toast('Choose at least one scene.', { kind: 'info' }); return; }
      if (pop) pop.close();
      var label = SS.SCENE_DESIGNS[sel.design].label;
      apply(sel.design, sel).then(function (r) { if (r && r.ok) ui.toast(label + ' applied. Ctrl+Z undoes it.', { kind: 'info' }); });
    } });
    var removeBtn = ui.button({ label: 'Remove', small: true, title: 'Take the design\'s sources off these scenes (your own stay)', onClick: function () { if (pop) pop.close(); remove(sel.scenes); } });
    pop = ui.popover(anchor, [
      ui.el('div', 'sg-dz-head', null, [ui.el('strong', '', { text: 'Scene design' }), ui.el('span', '', { text: 'A finished look for the whole show, from your title, organisation and logo.' })]),
      ui.el('div', 'sg-dz-label', { text: 'Design' }), ui.el('div', 'sg-dz-designs', null, designs),
      ui.el('div', 'sg-dz-label', { text: 'Colours' }), ui.el('div', 'sg-dz-pals', null, chips),
      ui.el('div', 'sg-dz-label', { text: 'Logo' }), ui.el('div', 'sg-dz-row', null, [logo]),
      holdRow,
      ui.el('div', 'sg-dz-label', { text: 'Scenes' }), ui.el('div', 'sg-dz-scenes', null, toggles),
      ui.el('div', 'sg-dz-note', { text: 'Measured to fit your words. Apply again after changing the title or the output size. Your own sources stay; Ctrl+Z undoes the whole design.' }),
      ui.el('div', 'sg-dz-foot', null, [removeBtn, applyBtn])
    ], { width: 352, className: 'sg-dz', label: 'Scene design', role: 'group' });
  }

  SS.sceneDesigns = { palettes: PALETTES, build: build, apply: apply, remove: remove, open: open };
})(window);
