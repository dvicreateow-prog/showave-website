/* SHOWAVE light templates (kit stage-templates-20261130, 2026-11-30)
   ==========================================================================
   Ready-made looks for whatever lights are patched: SHOWAVE's own designs in its own palette (the Stage's signature
   colours and families), grouped as Basics, Conference, Gala & wedding, Concert and Party.

   A template names parts of the rig (all, movers, front, back, left, right, odd, even, strobes ...) and what each part
   does: a colour, a level, an aim and zoom for movers, a strobe, a gobo, and what moves (a colour cycle, a chase, a
   pulse, a sweep ...). Parts apply in order, field by field, so a later part refines an earlier one.

   compile(template, rig, helpers) turns a template into what GSL5 plays, for THESE lights:
     - values  {fixtureId: {attribute: 0..1}}: each light's own channels, through GSL5's own rules
       (sourceSettingsLook: full beam, colour as the light can make it, its own strobe band).
     - effects [GSL5 effect specs]: colour cycles, chases, pulses and movement, each on the lights that can do it.
     - display {fixtureId: {colour, level}}: what each light shows, for the tiles.
     - marks   S strobe, M movement, C colour cycle, G gobo: only what these lights really do.
   Colour by what each light has: RGB and CMY mix the colour; a colour wheel takes its nearest real slot where the
   Stage knows the slot colours (ACME's own pictured wheels and LEE presets), or a slot named for the colour; a light
   of warm and cold white takes the nearer white; anything else plays white. Nothing here sends anything anywhere.
   Needs GSL5's engine (gsl5-engine.js); the Stage's optics (showave-stage-optics.js) when present. */
(function installShowaveLightTemplates(global) {
  'use strict';
  if (global.ShowaveLightTemplates) return;

  /* ------------------------------------------------------------------ SHOWAVE's palette (the Stage's families) */
  const P = Object.freeze({
    White: '#ffffff', Warm: '#ffd1a0', Cool: '#e8f1ff',
    Cranberry: '#d41367', Azure: '#0067c8', RoyalBlue: '#17458f', Gold: '#f7a81b', SkyBlue: '#00a2e0', Cardinal: '#e02927',
    Lemonade: '#ffd100', PowderBlue: '#b9d9eb', BubbleGum: '#e96bb0', CottonCandy: '#f4d3d6', Turquoise: '#00adbb',
    SeaFoam: '#afe2e3', Orange: '#ff7600', Persimmon: '#e04403', Peach: '#ffc56e', Violet: '#901f93', Lavender: '#c6bcd0',
    Grass: '#009739'
  });
  const RAINBOW = [P.Cardinal, P.Orange, P.Lemonade, P.Grass, P.Turquoise, P.Azure, P.Violet, P.Cranberry];
  const FAMILIES = Object.freeze([['basics', 'Basics'], ['conference', 'Conference'], ['gala', 'Gala & wedding'], ['concert', 'Concert'], ['party', 'Party']]);
  const T = (id, family, name, about, parts) => ({ id, family, name, about, parts });
  const LIST = [
    T('blackout', 'basics', 'Blackout', 'Every light out.', [{ who: 'all', level: 0 }]),
    T('open-white', 'basics', 'Open White', 'Every light full white; movers face the stage.', [{ who: 'all', colour: P.White, level: 1, aim: 'forward', zoom: 'mid' }]),
    T('warm-wash', 'basics', 'Warm Wash', 'A soft warm white over everything.', [{ who: 'all', colour: P.Warm, level: 0.85, aim: 'centre', zoom: 'wide' }]),
    T('daylight', 'basics', 'Daylight', 'Cool white, like daylight on camera.', [{ who: 'all', colour: P.Cool, level: 1, aim: 'centre', zoom: 'wide' }]),
    T('centre-pin', 'basics', 'Centre Pinspot', 'Only the movers, in white, closed down on centre stage.', [{ who: 'all', level: 0 }, { who: 'movers', colour: P.White, level: 1, aim: 'pin', zoom: 'narrow' }]),

    T('podium-speaker', 'conference', 'Podium Speaker', 'Warm key light from the front, deep blue from behind, movers soft on centre.',
      [{ who: 'all', colour: P.Azure, level: 0.45 }, { who: 'front', colour: P.Warm, level: 0.9 }, { who: 'movers', colour: P.Warm, level: 0.8, aim: 'centre', zoom: 'mid' }]),
    T('panel-talk', 'conference', 'Panel Talk', 'Even cool white for faces on camera, royal blue behind.',
      [{ who: 'all', colour: P.Cool, level: 0.95, aim: 'centre', zoom: 'wide' }, { who: 'back', colour: P.RoyalBlue, level: 0.4 }]),
    T('brand-wash', 'conference', 'Brand Wash', 'Azure and gold, light by light.',
      [{ who: 'odd', colour: P.Azure, level: 0.85 }, { who: 'even', colour: P.Gold, level: 0.85 }, { who: 'movers', aim: 'forward', zoom: 'wide' }]),
    T('award-moment', 'conference', 'Award Moment', 'Movers close on centre in white; the rig in gold, breathing slowly.',
      [{ who: 'all', colour: P.Gold, level: { pulse: 6, low: 0.3, high: 0.75 } }, { who: 'movers', colour: P.White, level: 1, aim: 'pin', zoom: 'narrow' }]),
    T('walk-in', 'conference', 'Walk-In', 'A slow drift through azure, turquoise, violet and cranberry while guests arrive.',
      [{ who: 'all', colour: { cycle: [P.Azure, P.Turquoise, P.Violet, P.Cranberry], speed: 2 }, level: 0.6 }, { who: 'movers', aim: 'fan-forward', zoom: 'wide' }]),

    T('gold-gala', 'gala', 'Gold Gala', 'Gold and lemonade, movers fanned up and sweeping slowly.',
      [{ who: 'odd', colour: P.Gold, level: 0.85 }, { who: 'even', colour: P.Lemonade, level: 0.85 }, { who: 'movers', colour: P.Gold, level: 1, aim: 'fan-up', zoom: 'narrow', move: { sweep: 4 } }]),
    T('royal-evening', 'gala', 'Royal Evening', 'Violet over the room, warm faces, gold beams rolling overhead.',
      [{ who: 'all', colour: P.Violet, level: 0.75 }, { who: 'front', colour: P.Warm, level: 0.6 }, { who: 'movers', colour: P.Gold, level: 1, aim: 'fan-up', zoom: 'narrow', move: { wave: 4 } }]),
    T('blush', 'gala', 'Blush', 'Bubble gum and cotton candy pinks, soft and still.',
      [{ who: 'odd', colour: P.BubbleGum, level: 0.7 }, { who: 'even', colour: P.CottonCandy, level: 0.7 }, { who: 'movers', aim: 'centre', zoom: 'wide' }]),
    T('first-dance', 'gala', 'First Dance', 'A low warm room, powder blue pinspots on the dancers, lavender breathing behind.',
      [{ who: 'all', colour: P.Warm, level: 0.3 }, { who: 'back', colour: P.Lavender, level: { pulse: 5, low: 0.15, high: 0.5 } }, { who: 'movers', colour: P.PowderBlue, level: 0.9, aim: 'pin', zoom: 'narrow' }]),
    T('champagne', 'gala', 'Champagne Sparkle', 'Peach light twinkling; white textured beams turning slow circles.',
      [{ who: 'all', colour: P.Peach, level: { twinkle: 40 } }, { who: 'movers', colour: P.White, level: 1, aim: 'fan-up', zoom: 'narrow', gobo: 1, move: { circle: 5 } }]),

    T('amber-rock', 'concert', 'Amber Rock', 'Orange and persimmon, beams fanned towards the audience.',
      [{ who: 'odd', colour: P.Orange, level: 0.9 }, { who: 'even', colour: P.Persimmon, level: 0.9 }, { who: 'movers', aim: 'fan-forward', zoom: 'mid' }]),
    T('midnight-blue', 'concert', 'Midnight Blue', 'Royal blue and azure; sky blue beams sweeping slowly.',
      [{ who: 'odd', colour: P.RoyalBlue, level: 0.8 }, { who: 'even', colour: P.Azure, level: 0.8 }, { who: 'movers', colour: P.SkyBlue, level: 1, aim: 'fan-up', zoom: 'narrow', move: { sweep: 5 } }]),
    T('flame', 'concert', 'Flame', 'Cardinal, orange and persimmon flickering like fire.',
      [{ who: 'all', colour: { cycle: [P.Cardinal, P.Orange, P.Persimmon], speed: 9, snap: true, spread: 200 }, level: { flicker: 70 } }, { who: 'movers', colour: P.Cardinal, level: 0.9, aim: 'forward', zoom: 'mid' }]),
    T('glacier', 'concert', 'Glacier', 'Turquoise and sea foam; white beams rolling in a wave.',
      [{ who: 'odd', colour: P.Turquoise, level: 0.8 }, { who: 'even', colour: P.SeaFoam, level: 0.8 }, { who: 'movers', colour: P.White, level: 1, aim: 'fan-up', zoom: 'narrow', move: { wave: 7 } }]),
    T('sky-beams', 'concert', 'Sky Beams', 'Narrow white beams fanned up and rolling; the rest a dim blue.',
      [{ who: 'all', colour: P.RoyalBlue, level: 0.15 }, { who: 'movers', colour: P.White, level: 1, aim: 'fan-up', zoom: 'narrow', move: { wave: 9 } }]),
    T('gobo-sky', 'concert', 'Gobo Sky', 'Sky blue textured beams turning slowly over a dark room.',
      [{ who: 'all', level: 0 }, { who: 'movers', colour: P.SkyBlue, level: 1, aim: 'fan-up', zoom: 'mid', gobo: 2, move: { circle: 3 } }]),
    T('scissor-cross', 'concert', 'Scissor Cross', 'Cranberry from the left, azure from the right, beams crossing.',
      [{ who: 'left', colour: P.Cranberry, level: 0.9 }, { who: 'right', colour: P.Azure, level: 0.9 }, { who: 'centre', colour: P.Violet, level: 0.9 }, { who: 'movers', aim: 'cross', zoom: 'narrow', move: { scissor: 7 } }]),

    T('carnival', 'party', 'Carnival', 'Every light its own colour: cranberry, gold, azure, grass, orange, violet.',
      [{ who: 'all', colour: { per: [P.Cranberry, P.Gold, P.Azure, P.Grass, P.Orange, P.Violet] }, level: 0.9 }, { who: 'movers', aim: 'fan-forward', zoom: 'mid' }]),
    T('rainbow-run', 'party', 'Rainbow Run', 'The rainbow running across the rig.',
      [{ who: 'all', colour: { cycle: RAINBOW, speed: 8, spread: 360 }, level: 1 }, { who: 'movers', aim: 'forward', zoom: 'mid' }]),
    T('colour-chase', 'party', 'Colour Chase', 'Cranberry and turquoise, one light in four running across.',
      [{ who: 'odd', colour: P.Cranberry }, { who: 'even', colour: P.Turquoise }, { who: 'all', level: { chase: 40 } }, { who: 'movers', aim: 'fan-forward', zoom: 'mid' }]),
    T('strobe-burst', 'party', 'Strobe Burst', 'White strobing hard, beams flying.',
      [{ who: 'all', colour: P.White, level: 1, strobe: 0.85 }, { who: 'movers', aim: 'fan-forward', zoom: 'narrow', move: { ballyhoo: 18 } }]),
    T('ballyhoo', 'party', 'Ballyhoo', 'Searchlight beams sweeping the room; the rest a low azure.',
      [{ who: 'all', colour: P.Azure, level: 0.25 }, { who: 'movers', colour: P.White, level: 1, aim: 'forward', zoom: 'narrow', move: { ballyhoo: 12 } }]),
    T('build-up', 'party', 'Build-Up', 'A fast white chase with the strobes going, beams rolling quickly.',
      [{ who: 'all', colour: P.White, level: { chase: 120 } }, { who: 'strobes', strobe: 0.6 }, { who: 'movers', aim: 'forward', zoom: 'mid', move: { wave: 24 } }])
  ];
  const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  LIST.forEach(freeze);
  const BY_ID = new Map(LIST.map(t => [t.id, t]));

  /* ------------------------------------------------------------------ colour */
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const clamp01 = v => clamp(Number(v) || 0, 0, 1);
  const hexRgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return [1, 1, 1]; const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const toLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const toSrgb = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  /* An LED engine mixes in linear light: a colour picked on screen is decoded from sRGB (as the Stage's Programmer
     does), then brought to full output; the level is the light's dimmer. */
  const lightOf = hex => { const lin = hexRgb(hex).map(toLinear), peak = Math.max(...lin) || 1; return lin.map(v => v / peak); };
  const hexOfLinear = rgb => { const peak = Math.max(...rgb) || 1; return '#' + rgb.map(v => Math.round(toSrgb(clamp01(v / peak)) * 255).toString(16).padStart(2, '0')).join(''); };
  /* Slot names that say their colour (where the Stage holds no pictured slot colours). */
  const NAMED = [[/\b(open|white)\b/i, [1, 1, 1]], [/\bred\b/i, [1, 0.02, 0.02]], [/\borange\b/i, [1, 0.25, 0]], [/\bamber\b/i, [1, 0.45, 0]],
    [/\byellow\b/i, [1, 0.85, 0]], [/\bgreen\b/i, [0.02, 1, 0.05]], [/\bcyan\b/i, [0, 0.9, 1]], [/\bblue\b/i, [0.02, 0.1, 1]],
    [/\bmagenta\b/i, [1, 0, 0.8]], [/\bpink\b/i, [1, 0.3, 0.55]], [/\b(purple|violet)\b/i, [0.5, 0, 1]], [/\blavender\b/i, [0.7, 0.55, 1]],
    [/\b(uv|ultra ?violet)\b/i, [0.3, 0, 1]], [/\b(cto|warm)\b/i, [1, 0.65, 0.35]], [/\b(ctb|cool)\b/i, [0.75, 0.85, 1]]];
  const namedColour = name => { const hit = NAMED.find(([re]) => re.test(String(name || ''))); return hit ? hit[1] : null; };
  const NOT_SLOT = /stop|rotat|scroll|spin|shake|random|reserved|no function|null|split|half/i;
  /* Distance between two light colours, each brought to full output: hue and saturation, not level. */
  const colourGap = (a, b) => { const pa = Math.max(...a) || 1, pb = Math.max(...b) || 1; return a.reduce((t, v, i) => t + Math.pow(v / pa - b[i] / pb, 2), 0); };

  /* ------------------------------------------------------------------ the rig */
  function profileTable(rig) {
    const map = new Map();
    const list = rig && rig.profiles;
    if (list instanceof Map) list.forEach((p, id) => map.set(id, p));
    else (Array.isArray(list) ? list : []).forEach(p => { if (p && p.id) map.set(p.id, p); });
    return map;
  }
  function lightsOf(rig, engine, optics) {
    const profiles = profileTable(rig);
    const lights = (rig && Array.isArray(rig.fixtures) ? rig.fixtures : []).map(f => {
      const profile = profiles.get(f.profileId) || null;
      if (!profile) return null;
      const has = sem => engine.channelsFor(profile, sem).length > 0;
      let caps = { color: '', strobe: null };
      try { caps = engine.describeSourceSettings(profile) || caps; } catch (_) { /* a light GSL5 cannot describe plays white */ }
      const pos = f.position || {};
      const rec = optics && typeof optics.forProfile === 'function' ? (() => { try { return optics.forProfile(profile); } catch (_) { return null; } })() : null;
      const z = Number(pos.z) || 0;
      return {
        id: f.id, name: String(f.name || ''), profile, rec,
        x: Number(pos.x) || 0, y: Number(pos.y) || 0, z,
        /* As the Stage hangs it: its own setting where the caller knows it, else from 2.2 m up. */
        hang: f.mount === 'hang' || f.mount === 'floor' ? f.mount === 'hang' : z >= 2.2, yaw: Number(f.yawDeg) || 0, travel: travelOf(profile),
        pans: headsOf(profile, 'pan'), tilts: headsOf(profile, 'tilt'),
        mover: has('pan') || has('tilt'), dimmer: has('dimmer') || has('intensity'),
        caps, strobe: !!(caps.strobe && caps.strobe.unit),
        gobo: has('gobo'), zoom: has('zoom'),
        strobeLight: /strob|blind|thunder|lightning|flash|atomic|sunstrip|pulsar/i.test(String(profile.name || '') + ' ' + String(f.name || ''))
      };
    }).filter(Boolean);
    /* Left to right, then front to back: the order chases and fans run in. Odd and even, and a colour per light,
       alternate along each row instead: the same light on the same truss, tower or deck (1 m apart), left to right,
       so a truss of pars reads azure, gold, azure, gold whatever hangs between them. */
    lights.sort((a, b) => (a.x - b.x) || (a.y - b.y) || String(a.id).localeCompare(String(b.id)));
    lights.forEach((l, i) => { l.order = i; });
    const rows = new Map();
    lights.forEach(l => { const key = `${l.profile.id}|${Math.round(l.y)}|${Math.round(l.z)}`; if (!rows.has(key)) rows.set(key, []); rows.get(key).push(l); });
    rows.forEach(row => row.forEach((l, i) => { l.rowIndex = i; }));
    /* Where each mover sits across the movers' own width, −1 (left) to 1 (right): how far a fan turns it. Lights at
       the same place across turn the same, whichever truss they hang on. */
    const mxs = lights.filter(l => l.mover).map(l => l.x);
    const mlo = mxs.length ? Math.min(...mxs) : 0, mhi = mxs.length ? Math.max(...mxs) : 0, mhalf = (mhi - mlo) / 2;
    lights.forEach(l => { if (l.mover) l.side = mhalf > 1e-6 ? (l.x - (mlo + mhi) / 2) / mhalf : 0; });
    const xs = lights.map(l => l.x), ys = lights.map(l => l.y).sort((a, b) => a - b);
    const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0, my = ys.length ? ys[Math.floor(ys.length / 2)] : 0;
    lights.forEach(l => { l.dx = l.x - cx; l.dy = l.y - my; });
    /* Centre stage, for aiming: where the caller knows the stage (the Stage's deck: its middle, on its top), else the
       middle of the rig across, a metre in front of its middle in depth, at the Stage's own deck height (1.4 m). */
    const c = rig && rig.centre, ok = c && ['x', 'y', 'z'].every(k => Number.isFinite(Number(c[k])));
    lights.centre = ok ? { cx: Number(c.x), cy: Number(c.y), cz: Number(c.z) } : { cx, cy: my - 1, cz: DECK };
    return lights;
  }
  /* Who a part names. Front and back are split by depth (lights more than 0.75 m in front of or behind the rig's
     middle); on a rig with no depth, "front" is every light, so a key light still lands, and "back" is nobody. */
  function whoOf(who, lights) {
    const names = Array.isArray(who) ? who : [who];
    const out = new Set();
    names.forEach(name => {
      let pick;
      switch (name) {
        case 'all': pick = lights; break;
        case 'movers': pick = lights.filter(l => l.mover); break;
        case 'fixed': pick = lights.filter(l => !l.mover); break;
        case 'front': pick = lights.filter(l => l.dy < -0.75); if (!pick.length) pick = lights; break;
        case 'back': pick = lights.filter(l => l.dy > 0.75); break;
        case 'left': pick = lights.filter(l => l.dx < -0.5); break;
        case 'right': pick = lights.filter(l => l.dx > 0.5); break;
        case 'centre': pick = lights.filter(l => Math.abs(l.dx) <= 0.5); break;
        case 'odd': pick = lights.filter(l => l.rowIndex % 2 === 0); break;
        case 'even': pick = lights.filter(l => l.rowIndex % 2 === 1); break;
        case 'strobes': pick = lights.filter(l => l.strobeLight && l.strobe); break;
        default: pick = [];
      }
      pick.forEach(l => out.add(l));
    });
    return lights.filter(l => out.has(l));
  }

  /* ------------------------------------------------------------------ what each light can do */
  function wheelSlots(light, engine, optics) {
    if (light.slots) return light.slots;
    const ch = engine.channelsFor(light.profile, 'color-wheel')[0];
    const out = [];
    let unknown = 0;
    if (ch) {
      const seen = new Set();
      (ch.functions || []).forEach(fn => {
        const name = String(fn.name || fn.id || '').trim();
        if (!name || Number(fn.displayStart) !== Number(fn.displayEnd) || NOT_SLOT.test(name) || seen.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        const f = engine.functionFraction(ch, fn, 0.5);
        let rgb = null;
        if (light.rec && optics && typeof optics.colourFor === 'function') { try { const c = optics.colourFor(light.rec, { [ch.attribute]: f }); rgb = c ? c.rgb : null; } catch (_) { rgb = null; } }
        if (!rgb) rgb = namedColour(name);
        if (rgb) out.push({ fn, f, rgb, attribute: ch.attribute }); else unknown++;
      });
    }
    /* Slots whose colour is neither pictured nor named ("Color1" in ACME's chart): the light may hold the colour
       wanted, but nobody can say which slot it is. */
    light.unknownSlots = unknown;
    light.slots = out;
    return out;
  }
  /* One colour on one light: what GSL5 should set, and what the light really shows. */
  function colourOn(light, hex, engine, optics) {
    const lin = lightOf(hex), kind = light.caps.color;
    if (kind === 'rgb' || kind === 'cmy') return { color: { mode: 'rgb', r: lin[0], g: lin[1], b: lin[2] }, show: hex, lin };
    if (kind === 'wheel' || kind === 'wheel-unnamed') {
      const slots = wheelSlots(light, engine, optics);
      if (slots.length) {
        const best = slots.reduce((a, s) => (colourGap(s.rgb, lin) < colourGap(a.rgb, lin) ? s : a), slots[0]);
        /* A colour asked for, and only the white slot to give it because the others' colours are not known: it plays
           white, and the compile says so. */
        const whiteSlot = Math.min(...best.rgb) / (Math.max(...best.rgb) || 1) > 0.85, coloured = Math.min(...lin) < 0.8;
        return { color: { mode: 'wheel', functionId: String(best.fn.id || ''), name: String(best.fn.name || '') }, show: hexOfLinear(best.rgb), slot: best,
          unknown: whiteSlot && coloured && light.unknownSlots > 0 };
      }
      return { color: null, show: '#ffffff', plain: true };
    }
    if (kind === 'white') {
      const cool = clamp01(0.5 + (lin[2] - lin[0]) * 0.6);
      return { color: { mode: 'white', value: cool }, show: cool > 0.5 ? P.Cool : P.Warm };
    }
    return { color: null, show: '#ffffff', plain: true };
  }
  const EMITTERS = ['red', 'green', 'blue', 'white', 'amber', 'lime', 'uv', 'cold-white', 'warm-white'];
  const setAll = (values, light, engine, semantic, value) => engine.channelsFor(light.profile, semantic).forEach(ch => { values[ch.attribute] = clamp01(value); });
  /* Zoom by what the optics table says about the zoom's direction (DMX 0 wide or narrow); unknown: 0 is narrow. */
  const ZOOM = { narrow: 0.06, mid: 0.45, wide: 0.9 };
  function zoomValue(light, want) {
    const e = light.rec && light.rec.entry, z = e && (e.zoom || (e.options && e.options.list && e.options.list[0] && e.options.list[0].zoom));
    const f = ZOOM[want] == null ? 0.45 : ZOOM[want];
    return z && z.dir === 'wide-narrow' ? 1 - f : f;
  }
  /* ------------------------------------------------------------------ where a mover's beam goes
     The Stage draws a moving head (showave-stage.js) on a base turned by its yaw and, when it hangs (from 2.2 m, or
     as the Stage's light settings say), turned upside down; the yoke turns by pan around the base's up axis and the
     head by tilt around its cross axis, mirrored when hung. Pan and tilt are fractions of the travel the profile
     states (540° and 270° where it states none). So, in the Stage's axes (x across, y upstage, z up):
       standing: ( sin t · sin p, −sin t · cos p,  cos t)
       hung:     (−sin t · sin p, −sin t · cos p, −cos t)     then turned by the yaw.
     beamDirection() is that; aimAt() is the other way round: the pan and tilt that send the beam to a point, taking
     the solution with the pan nearer home. The Grid Tool's plan draws its pointing lines with beamDirection(). */
  const RAD = Math.PI / 180, DECK = 1.4;      // the Stage's own deck height (showave-stage-venue.js)
  function travelOf(profile) {
    const ph = profile && profile.source && profile.source.physical || {};
    return { pan: Number(ph.panDegrees) > 0 ? Number(ph.panDegrees) : 540, tilt: Number(ph.tiltDegrees) > 0 ? Number(ph.tiltDegrees) : 270 };
  }
  const turn = (d, deg) => { if (!deg) return d; const a = deg * RAD, c = Math.cos(a), s = Math.sin(a); return [d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]]; };
  function beamDirection(light, pan, tilt) {
    const travel = light.travel || travelOf(light.profile);
    const p = (clamp01(pan) - 0.5) * travel.pan * RAD, t = (clamp01(tilt) - 0.5) * travel.tilt * RAD;
    const d = light.hang ? [-Math.sin(t) * Math.sin(p), -Math.sin(t) * Math.cos(p), -Math.cos(t)] : [Math.sin(t) * Math.sin(p), -Math.sin(t) * Math.cos(p), Math.cos(t)];
    return turn(d, Number(light.yaw) || 0);
  }
  /* Of the two ways a yoke reaches a direction (pan p with tilt t, or pan p ± 180° with tilt −t), the one its travel
     allows; where neither reaches (a light with little pan, such as ACME's TORNADO at 59°), the pan and tilt within
     its travel that point nearest, so its beam lands as close as the light can put it. Equal: the pan nearer home. */
  function aimAt(light, target) {
    const travel = light.travel || travelOf(light.profile), P = travel.pan * RAD / 2, TT = travel.tilt * RAD / 2, hang = !!light.hang;
    let u = [target.x - light.x, target.y - light.y, target.z - light.z];
    const len = Math.hypot(u[0], u[1], u[2]) || 1;
    u = turn(u.map(v => v / len), -(Number(light.yaw) || 0));
    const dir = (p, t) => (hang ? [-Math.sin(t) * Math.sin(p), -Math.sin(t) * Math.cos(p), -Math.cos(t)] : [Math.sin(t) * Math.sin(p), -Math.sin(t) * Math.cos(p), Math.cos(t)]);
    /* With the pan held, the tilt that points nearest (the beam's dot with the target is A·sin t + B·cos t). */
    const nearestTilt = p => (hang ? Math.atan2(-(u[0] * Math.sin(p) + u[1] * Math.cos(p)), -u[2]) : Math.atan2(u[0] * Math.sin(p) - u[1] * Math.cos(p), u[2]));
    const t0 = Math.acos(clamp(hang ? -u[2] : u[2], -1, 1));
    const p0 = Math.abs(Math.sin(t0)) < 1e-6 ? 0 : hang ? Math.atan2(-u[0], -u[1]) : Math.atan2(u[0], -u[1]);
    let best = null;
    [[p0, t0], [p0 > 0 ? p0 - Math.PI : p0 + Math.PI, -t0]].forEach(([p, t]) => {
      const pc = clamp(p, -P, P), tc = clamp(pc === p ? t : nearestTilt(pc), -TT, TT), d = dir(pc, tc), score = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];
      if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && Math.abs(pc) < Math.abs(best.p))) best = { p: pc, t: tc, score };
    });
    return { pan: clamp01(0.5 + best.p / RAD / travel.pan), tilt: clamp01(0.5 + best.t / RAD / travel.tilt) };
  }
  /* The stage, for aiming. stageFromVenue reads the Stage's own deck (showave-stage-venue.js: modules across and deep,
     centred on the origin, 1.4 m high unless set; the Grid Tool's plan draws the same rectangle). stageBox gives what
     the aims use: the deck's edges, its middle, its top, and front and back (the audience sits at -y). Without a deck
     it is worked out from where the lights hang. */
  const DECK_MODULES = Object.freeze({ '2x1': { w: 2, d: 1 }, '8x4': { w: 2.44, d: 1.22 }, '207': { w: 2.07, d: 1.035 } });
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  function stageFromVenue(venue) {
    if (!venue || typeof venue !== 'object' || !venue.type || venue.type === 'none') return null;
    const deck = venue.deck && typeof venue.deck === 'object' ? venue.deck : {}, m = DECK_MODULES[deck.module] || DECK_MODULES['2x1'];
    const across = Math.round(clamp(num(deck.across, 7), 1, 30)), deep = Math.round(clamp(num(deck.deep, 9), 1, 30));
    const W = across * m.w, D = deep * m.d;
    return { x0: -W / 2, x1: W / 2, y0: -D / 2, y1: D / 2, z: clamp(num(deck.height, DECK), 0.2, 3) };
  }
  function stageBox(lights, rig) {
    const st = rig && rig.stage, c = lights.centre || { cx: 0, cy: 0, cz: DECK };
    let box;
    if (st && ['x0', 'x1', 'y0', 'y1', 'z'].every(k => Number.isFinite(Number(st[k]))) && Number(st.x1) > Number(st.x0) && Number(st.y1) > Number(st.y0))
      box = { x0: Number(st.x0), x1: Number(st.x1), front: Number(st.y0), back: Number(st.y1), z: Number(st.z), deck: true };
    else {
      const xs = lights.map(l => l.x);
      const x0 = xs.length ? Math.min(...xs) - 0.5 : c.cx - 4, x1 = xs.length ? Math.max(...xs) + 0.5 : c.cx + 4;
      box = { x0, x1, front: c.cy - 2.5, back: c.cy + 2.5, z: c.cz, deck: false };
    }
    const rc = rig && rig.centre, given = rc && ['x', 'y'].every(k => Number.isFinite(Number(rc[k])));
    box.cx = given ? Number(rc.x) : (box.x0 + box.x1) / 2;
    box.cy = given ? Number(rc.y) : (box.front + box.back) / 2;
    box.half = (box.x1 - box.x0) / 2; box.depth = box.back - box.front; box.edge = Math.min(1.2, box.depth * 0.25);
    return box;
  }
  /* A bar of moving heads (ACME's TORNADO: pan, pan-2 … pan-5): every head aims and moves alike, as the Stage draws
     them, so the real light looks as the Stage shows it. */
  function headsOf(profile, base) {
    const re = new RegExp('^' + base + '(-\\d+)?$'), out = new Set();
    (profile && Array.isArray(profile.channels) ? profile.channels : []).forEach(ch => { const s = String(ch.semantic || ch.attribute || ''); if (re.test(s)) out.add(s); });
    return out.size ? [...out] : [base];
  }
  /* Where movers point, worked out for each light from where it hangs and how the Stage turns it, towards centre stage
     (the deck's middle, on its top; see lightsOf).
       forward  hung: onto the stage at centre depth, straight in front of or behind the light; standing: out over
                the audience, a little up.
       centre   softly on centre stage, each beam a little towards its own side (a wash).
       pin      on centre stage.
       cross    over to the other side of centre.
       fan-up   spread left to right over 60°: from the floor up into the air, from a truss a curtain down, both
                leaning a little towards the audience.
       fan-forward  spread the same way, out over the audience. */
  const unit = v => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return v.map(x => x / n); };
  const aimAlong = (l, dir) => aimAt(l, { x: l.x + dir[0], y: l.y + dir[1], z: l.z + dir[2] });
  function fan(l, axis, half) { const a = unit(axis), f = (Number(l.side) || 0) * half * RAD; return aimAlong(l, [Math.sin(f), a[1] * Math.cos(f), a[2] * Math.cos(f)]); }
  const AIM = {
    forward: (l, c) => (l.hang ? aimAt(l, { x: l.x, y: c.cy, z: c.cz }) : aimAlong(l, [0, -1, 0.25])),
    centre: (l, c) => aimAt(l, { x: c.cx + l.dx * 0.35, y: c.cy, z: c.cz }),
    pin: (l, c) => aimAt(l, { x: c.cx, y: c.cy, z: c.cz }),
    cross: (l, c) => aimAt(l, { x: c.cx - Math.sign(l.dx || 1) * Math.max(2, Math.abs(l.dx) * 0.8), y: c.cy, z: c.cz }),
    'fan-up': l => fan(l, l.hang ? [0, -0.6, -1] : [0, -0.3, 1], 30),
    'fan-forward': l => fan(l, l.hang ? [0, -1, -0.7] : [0, -1, 0.45], 30)
  };
  function goboValue(light, engine, n) {
    const ch = engine.channelsFor(light.profile, 'gobo')[0]; if (!ch) return null;
    const slots = (ch.functions || []).filter(fn => Number(fn.displayStart) === Number(fn.displayEnd) && !/open|null|no function|white|shake|rotat|scroll|spin|reserved/i.test(String(fn.name || fn.id || '')));
    const fn = slots[Math.min(slots.length - 1, Math.max(0, (n || 1) - 1))];
    return fn ? { attribute: ch.attribute, value: engine.functionFraction(ch, fn, 0.5) } : null;
  }

  /* Movement as GSL5 effects, relative to where the lights point. Every head of a light moves alike: one effect per
     head channel, over the same lights, so each light's heads keep the same phase. */
  const FX_BASE = Object.freeze({ mode: 'absolute', waveform: 'sine', base: 0.5, size: 0.5, offset: 0, speedBpm: 60, direction: 'forward', rateSource: 'hz', rateMultiplier: 1, phase: 0, spread: 0 });
  function moveEffects(type, speed, ids, byId, side) {
    const out = [], s = Number(speed) || 6, rel = { mode: 'relative' };
    const heads = base => [...new Set(ids.flatMap(id => (byId.get(id) || {})[base === 'pan' ? 'pans' : 'tilts'] || [base]))];
    const move = (base, spec) => heads(base).forEach(attribute => out.push(Object.assign({ fixtureIds: ids.slice() }, FX_BASE, spec, rel, { attribute })));
    if (type === 'sweep') move('pan', { size: 0.07, speedBpm: s, spread: 0 });
    else if (type === 'wave') move('tilt', { size: 0.07, speedBpm: s, spread: 360 });
    else if (type === 'circle') { move('pan', { size: 0.06, speedBpm: s }); move('tilt', { size: 0.06, speedBpm: s, phase: 90 }); }
    else if (type === 'ballyhoo') { move('pan', { size: 0.14, speedBpm: s, spread: 160 }); move('tilt', { waveform: 'triangle', size: 0.09, speedBpm: s * 1.37, spread: 220 }); }
    else if (type === 'scissor') move('pan', { size: 0.1, speedBpm: s, phase: side === 'left' ? 0 : 180 });
    return out;
  }

  /* ------------------------------------------------------------------ positions
     Where the moving heads point, and nothing else: no colour, no level. A position plays on its own GSL5 playback,
     above the looks, so it holds the beams where it puts them over whatever look or scene plays, until it is released.
     Stage left is the performers' left, the audience's right (+x); the audience sits in front (-y). */
  const P_ = (id, name, about, aim, move) => ({ id, name, about, aim, move: move || null });
  const audienceAim = (l, s) => aimAt(l, { x: s.cx + (l.x - s.cx) * 1.3, y: s.front - 6, z: 1.6 });
  const POSITION_LIST = [
    P_('home', 'Home', 'Every moving head at the middle of its pan and tilt, where it parks.', () => ({ pan: 0.5, tilt: 0.5 })),
    P_('centre', 'Centre stage', 'All on the middle of the stage.', (l, s) => aimAt(l, { x: s.cx, y: s.cy, z: s.z })),
    P_('downstage-centre', 'Downstage centre', 'All on the front of the stage, in the middle: where a presenter stands.', (l, s) => aimAt(l, { x: s.cx, y: s.front + s.edge, z: s.z })),
    P_('downstage-left', 'Downstage left', 'All on the front of the stage, stage left (the performers\' left, the audience\'s right): a podium or lectern.', (l, s) => aimAt(l, { x: s.cx + s.half * 0.55, y: s.front + s.edge, z: s.z })),
    P_('downstage-right', 'Downstage right', 'All on the front of the stage, stage right (the performers\' right, the audience\'s left).', (l, s) => aimAt(l, { x: s.cx - s.half * 0.55, y: s.front + s.edge, z: s.z })),
    P_('upstage-centre', 'Upstage centre', 'All on the back of the stage, in the middle.', (l, s) => aimAt(l, { x: s.cx, y: s.back - s.edge, z: s.z })),
    P_('stage-wash', 'Stage wash', 'Each on its own part of the stage, spread across it: an even wash.', (l, s) => aimAt(l, { x: s.x0 + (s.x1 - s.x0) * (l.washAt + 0.5) / l.washOf, y: s.cy + (l.washRow ? 0.22 : -0.22) * s.depth, z: s.z })),
    P_('front-edge', 'Front edge', 'Each straight ahead onto the front of the stage.', (l, s) => aimAt(l, { x: clamp(l.x, s.x0 + 0.3, s.x1 - 0.3), y: s.front + 0.4, z: s.z })),
    P_('audience', 'Audience', 'Into the audience, at head height.', audienceAim),
    P_('cross', 'Cross', 'Each across centre stage to the other side.', (l, s) => AIM.cross(l, { cx: s.cx, cy: s.cy, cz: s.z })),
    P_('fan-out', 'Fan out', 'Fanned out over the audience.', l => AIM['fan-forward'](l)),
    P_('sky', 'Sky', 'Fanned up into the air from the floor; a fanned curtain down from a truss.', l => AIM['fan-up'](l)),
    P_('high-point', 'High point', 'All meet in the air above centre stage.', (l, s) => aimAt(l, { x: s.cx, y: s.cy, z: s.z + 3.5 })),
    P_('ballyhoo', 'Ballyhoo', 'Sweeping the room over the audience, each its own way.', audienceAim, { ballyhoo: 12 })
  ];
  POSITION_LIST.forEach(freeze);
  const POSITION_BY_ID = new Map(POSITION_LIST.map(p => [p.id, p]));

  /* ------------------------------------------------------------------ compile */
  function compile(template, rig, helpers) {
    const engine = helpers && helpers.engine, optics = helpers && helpers.optics || null;
    if (!template || !engine) throw new Error('A template and GSL5\'s engine are needed.');
    const lights = lightsOf(rig, engine, optics);
    /* Each light's final spec, field by field, remembering which part gave each dynamic field. */
    const spec = new Map(lights.map(l => [l.id, {}]));
    template.parts.forEach((part, index) => {
      whoOf(part.who, lights).forEach(l => {
        const s = spec.get(l.id);
        ['colour', 'level', 'aim', 'zoom', 'strobe', 'gobo', 'move'].forEach(key => { if (part[key] !== undefined) { s[key] = part[key]; s[key + 'From'] = index; } });
      });
    });
    const values = {}, display = {}, marks = new Set(), notes = [];
    const groups = new Map();
    const group = (key, make) => { if (!groups.has(key)) groups.set(key, make()); return groups.get(key); };
    lights.forEach(l => {
      const s = spec.get(l.id);
      if (!Object.keys(s).length) return;
      const level = s.level;
      const dynLevel = level && typeof level === 'object' ? level : null;
      const staticLevel = typeof level === 'number' ? clamp01(level) : dynLevel ? (dynLevel.pulse != null ? (clamp01(dynLevel.low) + clamp01(dynLevel.high)) / 2 : dynLevel.chase != null || dynLevel.flicker != null || dynLevel.twinkle != null ? 0 : 1) : 1;
      const dark = typeof level === 'number' && level <= 0;
      /* The colour: one colour, a colour per light in order, or a cycle (its first colour for the still values). */
      const colour = s.colour;
      let hex = typeof colour === 'string' ? colour : null, cycle = null;
      if (colour && typeof colour === 'object') {
        if (Array.isArray(colour.per) && colour.per.length) hex = colour.per[l.rowIndex % colour.per.length];
        else if (Array.isArray(colour.cycle) && colour.cycle.length) { cycle = colour; hex = colour.cycle[(colour.spread ? l.order : 0) % colour.cycle.length]; }
      }
      const c = hex ? colourOn(l, hex, engine, optics) : { color: null, show: '#ffffff' };
      if (hex && (c.plain || c.unknown) && l.caps.color) notes.push(`${l.name}: no known colour for its wheel, plays white.`);
      let v;
      try {
        v = dark ? engine.sourceSettingsLook(l.profile, 'blackout') : engine.sourceSettingsLook(l.profile, 'full', { color: c.color, strobe: s.strobe != null && l.strobe ? { speed: clamp01(s.strobe) } : null });
      } catch (_) { v = {}; }
      v = Object.assign({}, v);
      if (!dark) {
        if (l.dimmer) { setAll(v, l, engine, 'dimmer', staticLevel); setAll(v, l, engine, 'intensity', staticLevel); }
        else if (staticLevel < 1) EMITTERS.forEach(sem => engine.channelsFor(l.profile, sem).forEach(ch => { if (v[ch.attribute] != null) v[ch.attribute] = clamp01(v[ch.attribute] * staticLevel); }));
        if (s.strobe != null && l.strobe) marks.add('S');
      }
      if (l.mover && s.aim && AIM[s.aim]) { const a = AIM[s.aim](l, lights.centre); l.pans.forEach(sem => setAll(v, l, engine, sem, a.pan)); l.tilts.forEach(sem => setAll(v, l, engine, sem, a.tilt)); }
      if (l.zoom && s.zoom) setAll(v, l, engine, 'zoom', zoomValue(l, s.zoom));
      if (l.gobo && s.gobo != null && !dark) { const g = goboValue(l, engine, s.gobo); if (g) { v[g.attribute] = g.value; marks.add('G'); } }
      values[l.id] = v;
      /* What the tile shows: the light's colour as it will really be, at the level it starts or peaks at. */
      const shownLevel = dark ? 0 : dynLevel ? (dynLevel.chase != null ? (l.order % 4 === 0 ? 1 : 0.12) : dynLevel.flicker != null ? 0.8 : dynLevel.twinkle != null ? (l.order % 3 === 0 ? 1 : 0.35) : clamp01(dynLevel.high)) : staticLevel;
      display[l.id] = { colour: c.show, level: shownLevel };
      /* Dynamic parts: lights given one by the same part share one GSL5 effect, so spread runs across them. */
      if (!dark && cycle) {
        const kind = l.caps.color;
        if (kind === 'rgb' || kind === 'cmy') {
          const scale = l.dimmer ? 1 : staticLevel;
          group(`c${s.colourFrom}:${kind}:${scale}`, () => ({ kind: 'cycle', space: kind, cycle, scale, ids: [] })).ids.push(l.id);
        } else if (kind === 'wheel' || kind === 'wheel-unnamed') {
          const slots = cycle.cycle.map(h => colourOn(l, h, engine, optics)).filter(x => x.slot);
          if (slots.length > 1) group(`w${s.colourFrom}:${l.profile.id}`, () => ({ kind: 'wheel', cycle, slots, ids: [] })).ids.push(l.id);
        }
      }
      if (!dark && dynLevel && l.dimmer) group(`l${s.levelFrom}`, () => ({ kind: 'level', level: dynLevel, ids: [] })).ids.push(l.id);
      if (!dark && l.mover && s.move) {
        const type = Object.keys(s.move)[0];
        const side = type === 'scissor' ? (l.dx < 0 ? 'left' : 'right') : '';
        group(`m${s.moveFrom}:${type}:${side}`, () => ({ kind: 'move', type, speed: Number(s.move[type]) || 6, side, ids: [] })).ids.push(l.id);
      }
    });
    /* GSL5 effects. Absolute colour and level steps; movement relative to where the light points. */
    const effects = [], byId = new Map(lights.map(l => [l.id, l]));
    const fx = (ids, spec) => effects.push(Object.assign({ fixtureIds: ids.slice(), mode: 'absolute', waveform: 'sine', base: 0.5, size: 0.5, offset: 0, speedBpm: 60, direction: 'forward', rateSource: 'hz', rateMultiplier: 1, phase: 0, spread: 0 }, spec));
    groups.forEach(g => {
      if (g.kind === 'cycle') {
        const snap = !!g.cycle.snap, spread = Number(g.cycle.spread) || 0, speed = Number(g.cycle.speed) || 4;
        const steps = g.cycle.cycle.map(lightOf);
        const channels = g.space === 'cmy' ? ['cyan', 'magenta', 'yellow'] : ['red', 'green', 'blue'];
        channels.forEach((attribute, i) => fx(g.ids, { attribute, waveform: 'steps', speedBpm: speed / steps.length, spread,
          steps: steps.map(rgb => ({ value: clamp01((g.space === 'cmy' ? 1 - rgb[i] : rgb[i]) * g.scale), width: 1, transition: snap ? 0 : 1 })) }));
        marks.add('C');
      } else if (g.kind === 'wheel') {
        const spread = Number(g.cycle.spread) || 0, speed = Number(g.cycle.speed) || 4;
        fx(g.ids, { attribute: g.slots[0].slot.attribute, waveform: 'steps', speedBpm: speed / g.slots.length, spread, steps: g.slots.map(s => ({ value: s.slot.f, width: 1, transition: 0 })) });
        marks.add('C');
      } else if (g.kind === 'level') {
        const lv = g.level;
        if (lv.pulse != null) fx(g.ids, { attribute: 'dimmer', mode: 'relative', size: (clamp01(lv.high) - clamp01(lv.low)) / 2, speedBpm: Number(lv.pulse) || 6, spread: 90 });
        else if (lv.chase != null) fx(g.ids, { attribute: 'dimmer', mode: 'relative', waveform: 'steps', speedBpm: (Number(lv.chase) || 40) / 4, spread: 360, steps: [1, 0, 0, 0].map(value => ({ value, width: 1, transition: 0.15 })) });
        else if (lv.flicker != null) fx(g.ids, { attribute: 'dimmer', mode: 'relative', waveform: 'steps', speedBpm: (Number(lv.flicker) || 60) / 8, spread: 211, steps: [1, 0.55, 0.9, 0.35, 0.8, 0.6, 1, 0.45].map(value => ({ value, width: 1, transition: 0.5 })) });
        else if (lv.twinkle != null) fx(g.ids, { attribute: 'dimmer', mode: 'relative', waveform: 'steps', speedBpm: (Number(lv.twinkle) || 40) / 8, spread: 137, steps: [0.3, 0.3, 1, 0.3, 0.3, 0.3, 0.7, 0.3].map(value => ({ value, width: 1, transition: 0.6 })) });
      } else if (g.kind === 'move') {
        moveEffects(g.type, g.speed, g.ids, byId, g.side).forEach(e => effects.push(e));
        marks.add('M');
      }
    });
    return { values, effects, display, marks: ['S', 'M', 'C', 'G'].filter(m => marks.has(m)), order: lights.map(l => l.id), notes };
  }

  /* ------------------------------------------------------------------ compile a position */
  /* Where one beam goes on the plan: hung and pointing down, to where it lands (the deck's top when it lands on the
     deck, else the floor); otherwise the way it points, 2.4 m of it. */
  function segmentOf(l, d, s) {
    if (d[2] < -0.05 && l.z > 0.05) {
      let t = (l.z - s.z) / -d[2], x = l.x + d[0] * t, y = l.y + d[1] * t;
      if (!(s.deck && l.z > s.z && x >= s.x0 && x <= s.x1 && y >= s.front && y <= s.back)) { t = l.z / -d[2]; x = l.x + d[0] * t; y = l.y + d[1] * t; }
      return { id: l.id, x0: l.x, y0: l.y, x1: x, y1: y, landed: true, up: false };
    }
    return { id: l.id, x0: l.x, y0: l.y, x1: l.x + d[0] * 2.4, y1: l.y + d[1] * 2.4, landed: false, up: d[2] > 0.05 };
  }
  function boundsOf(segments, s) {
    let x0 = s.x0, x1 = s.x1, y0 = s.front, y1 = s.back;
    segments.forEach(g => [[g.x0, g.y0], [g.x1, g.y1]].forEach(([x, y]) => {
      x = clamp(x, s.x0 - 4, s.x1 + 4); y = clamp(y, s.front - 7, s.back + 4);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }));
    return { x0: x0 - 0.4, x1: x1 + 0.4, y0: y0 - 0.4, y1: y1 + 0.4 };
  }
  /* A position for these lights: pan and tilt for every moving head (each head alike) and nothing else, GSL5 effects
     where it moves, and the plan of where each beam goes, for its tile. */
  function compilePosition(position, rig, helpers) {
    const engine = helpers && helpers.engine, optics = helpers && helpers.optics || null;
    if (!position || !engine) throw new Error('A position and GSL5\'s engine are needed.');
    const all = lightsOf(rig, engine, optics), s = stageBox(all, rig), movers = all.filter(l => l.mover);
    /* The stage wash: the movers across the stage in their own order, the front row downstage and the rest upstage. */
    const rows = [...new Set(movers.map(l => Math.round(l.y)))].sort((a, b) => a - b);
    movers.forEach((l, i) => { l.washAt = i; l.washOf = movers.length; l.washRow = rows.length > 1 && Math.round(l.y) > rows[0] ? 1 : 0; });
    const values = {}, segments = [];
    movers.forEach(l => {
      const a = position.aim(l, s), v = {};
      l.pans.forEach(sem => setAll(v, l, engine, sem, a.pan)); l.tilts.forEach(sem => setAll(v, l, engine, sem, a.tilt));
      values[l.id] = v;
      segments.push(segmentOf(l, beamDirection(l, a.pan, a.tilt), s));
    });
    const byId = new Map(movers.map(l => [l.id, l])), move = position.move ? Object.keys(position.move)[0] : '';
    const effects = move ? moveEffects(move, position.move[move], movers.map(l => l.id), byId, '') : [];
    return { values, effects, marks: effects.length ? ['M'] : [], order: movers.map(l => l.id), movers: movers.length,
      display: { segments, deck: s.deck ? { x0: s.x0, x1: s.x1, y0: s.front, y1: s.back } : null, bounds: boundsOf(segments, s) } };
  }
  /* A position's tile picture: the stage from above (upstage at the top, as the Grid Tool's plan), the moving heads, and
     a line from each to where its beam goes. Plain SVG with classes; each page styles it. */
  function planSvg(display, options) {
    const o = Object.assign({ w: 100, h: 34, pad: 2 }, options || {}), b = display && display.bounds;
    if (!b) return '';
    const k = Math.min((o.w - 2 * o.pad) / Math.max(0.5, b.x1 - b.x0), (o.h - 2 * o.pad) / Math.max(0.5, b.y1 - b.y0));
    const ox = o.pad + (o.w - 2 * o.pad - (b.x1 - b.x0) * k) / 2, oy = o.pad + (o.h - 2 * o.pad - (b.y1 - b.y0) * k) / 2;
    const X = x => (ox + (clamp(x, b.x0, b.x1) - b.x0) * k).toFixed(1), Y = y => (oy + (b.y1 - clamp(y, b.y0, b.y1)) * k).toFixed(1);
    const d = display.deck, deck = d ? `<rect class="lt-deck" x="${X(d.x0)}" y="${Y(d.y1)}" width="${((d.x1 - d.x0) * k).toFixed(1)}" height="${((d.y1 - d.y0) * k).toFixed(1)}"/>` : '';
    const lines = display.segments.map(g => `<line class="lt-beam${g.up ? ' up' : ''}" x1="${X(g.x0)}" y1="${Y(g.y0)}" x2="${X(g.x1)}" y2="${Y(g.y1)}"/>`).join('');
    const ends = display.segments.filter(g => g.landed).map(g => `<circle class="lt-pool" cx="${X(g.x1)}" cy="${Y(g.y1)}" r="1.3"/>`).join('');
    const dots = display.segments.map(g => `<circle class="lt-light" cx="${X(g.x0)}" cy="${Y(g.y0)}" r="1.5"/>`).join('');
    return `<svg class="lt-plan" viewBox="0 0 ${o.w} ${o.h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">${deck}${lines}${ends}${dots}</svg>`;
  }

  global.ShowaveLightTemplates = Object.freeze({
    version: 1,
    families: FAMILIES,
    palette: P,
    list: Object.freeze(LIST.slice()),
    get: id => BY_ID.get(id) || null,
    compile,
    /* The Stage's own beam geometry, for any page that draws where movers point (the Grid Tool's plan). */
    beamDirection, aimAt, travelOf,
    /* Positions: where the moving heads point, and nothing else. */
    positions: Object.freeze(POSITION_LIST.slice()),
    getPosition: id => POSITION_BY_ID.get(id) || null,
    compilePosition, planSvg, stageFromVenue
  });
})(typeof window !== 'undefined' ? window : globalThis);
