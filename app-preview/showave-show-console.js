/* SHOWAVE Show · audio console (showave-show-console-2026-11-30). Draws the Show's Audio Mixer as a desk of channel
   strips built from ShowaveControls: one strip per Show layer (the mixer's ACTIVE / ALL LAYERS choice), Desktop
   Audio, the microphone meter, and the Show master. Every control writes the Show's own Resolume parameters through
   app.js (showaveShowAudio()): the layer's Audio Volume (fader), the playing clip's Audio Volume (Clip knob), the
   layer's audio pan, Arena's EQ-3 in the layer's audio effects, and mute. Connected to Arena, a strip is drawn for
   every Arena layer and the meters say "no level" (Arena sends none); Arena has no audio mute, so ON pulls the
   Audio Volume to -inf and puts it back. Nothing is drawn that has no engine behind it (no dynamics, no AFV, no
   Listen: the Show's speakers are the PA). app.js calls render() from its Audio Mixer update, about 30 times a
   second and only while the mixer is open; only changed values are written. */
(function () {
  'use strict';
  if (window.ShowaveShowConsole) return;
  const FLOOR = -60, STORE = 'showave.show-console.v1';
  const SHORT = { HighPass: 'HP', LowPass: 'LP', Distortion: 'Dist', Bitcrusher: 'Crush', Flanger: 'Flange', 'EQ-3': 'EQ' };
  const C = () => window.ShowaveControls;
  let c = null;

  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const setText = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };
  const setTitle = (node, text) => { if (node && node.title !== text) node.title = text; };
  const toggle = (node, cls, on) => { if (node && node.classList.contains(cls) !== !!on) node.classList.toggle(cls, !!on); };
  function readStore() { try { const v = JSON.parse(localStorage.getItem(STORE) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }
  function writeStore() { try { localStorage.setItem(STORE, JSON.stringify(c.store)); } catch (_) { /* private mode */ } }
  const lanesOf = levels => {
    const pick = (group, side) => { const g = levels && levels[group]; const v = g && +g[side + 'Db']; return Number.isFinite(v) ? v : -Infinity; };
    return [{ db: pick('ppm', 'left'), hold: pick('peakHold', 'left') }, { db: pick('ppm', 'right'), hold: pick('peakHold', 'right') }];
  };

  function mount(host) {
    if (c && c.pop) c.pop.close();
    host.textContent = '';
    const root = el('div', 'ssc swc-root');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Show audio console');
    const labels = el('div', 'ssc-labels', root);
    labels.setAttribute('aria-hidden', 'true');
    ['', '', 'Clip', 'EQ · FX', 'dB', 'Pan', ''].forEach(t => el('span', '', labels, t));
    const scroller = el('div', 'ssc-scroller', root);
    const masterHost = el('div', 'ssc-master-host', root);
    host.appendChild(root);
    c = { host, root, scroller, masterHost, strips: new Map(), master: null, sig: '', cost: 0, renders: 0, errors: 0,
      pop: null, popStrip: null, store: readStore(), bridge: null, snap: null };
    if (!c.store.arenaOff || typeof c.store.arenaOff !== 'object') c.store.arenaOff = {};
  }

  /* ---- one strip ------------------------------------------------------------------------------------------------ */
  function build(kind, model) {
    const S = C();
    const s = { kind, key: model.key, model, label: '', gesture: null, clipGesture: null, panGesture: null };
    const root = s.el = el('div', 'ssc-strip ssc-' + kind);
    root.setAttribute('role', 'group');
    root.dataset.audioKey = model.key;
    s.name = el('button', 'ssc-name', root);
    s.name.type = 'button';
    if (kind !== 'mic') {
      s.name.setAttribute('aria-haspopup', 'menu');
      s.name.addEventListener('click', e => c.bridge.menu(e, s.name, s.model));
      root.addEventListener('contextmenu', e => {
        if (e.target.closest('.swc-readout,.swc-knob,.swc-fader-cap,.swc-key,.swc-tile')) return;
        c.bridge.menu(e, s.name, s.model);
      });
    }
    s.lamp = S.lamp({ width: kind === 'master' ? 60 : 52 });
    root.appendChild(s.lamp.el);
    const top = el('div', 'ssc-cell ssc-top', root);
    if (kind === 'layer') {
      const card = S.card('ssc-card');
      top.appendChild(card);
      s.clipKnob = S.knob({ min: FLOOR, max: 0, def: 0, step: .5, big: 6, size: 32, legends: ['−∞', '0'], readoutWidth: 50,
        toF: v => 1 - S.scales.dbTop0.pos(v), fromF: f => S.scales.dbTop0.at(1 - f), fmt: v => S.fmtDb(v), parse: S.parseDb, spoken: S.spokenDb,
        onStart: () => { s.clipGesture = c.bridge.begin(s.clipParam, 'Audio console · ' + s.label + ' clip volume'); },
        onEnd: () => { c.bridge.end(s.clipGesture); s.clipGesture = null; },
        onChange: v => { if (s.clipParam) c.bridge.writeDb(s.clipParam, v, s.clipGesture ? { noUndo: true } : undefined); } });
      card.appendChild(s.clipKnob.el);
      s.noClip = el('span', 'swc-text ssc-noclip', card, 'no clip');
      c.bridge.paramMenu(s.clipKnob.dial, () => s.clipParam, 'Clip volume');
    } else if (kind === 'master') {
      s.over = S.over();
      top.appendChild(s.over.el);
      s.over.el.title = 'Lights for 2 seconds after the Show\'s sound reached 0 dBFS';
      s.overAt = 0;
    } else if (kind === 'mic') el('span', 'swc-text', top, 'meter only');
    const tiles = el('div', 'ssc-cell ssc-tiles', root);
    if (kind === 'layer' || kind === 'master') {
      s.eq = S.tile({ label: 'EQ', onPress: () => openEq(s) });
      s.fx = S.tile({ label: 'FX', onPress: () => c.bridge.effects(s.model) });
      tiles.append(s.eq.el, s.fx.el);
    } else if (kind === 'mic') el('span', 'swc-text', tiles, 'not in the Show');
    const db = S.card('ssc-card ssc-db');
    root.appendChild(db);
    if (kind === 'mic') {
      const box = el('div', 'swc-fader ssc-meter-only', db);
      s.meter = S.meter({ lanes: 2, scale: S.scales.dbTop0, label: 'Microphone input meter' });
      box.appendChild(s.meter.el);
      el('span', 'swc-meter-legend', box, 'LR');
      el('span', 'swc-text ssc-db-note', db, 'input');
    } else {
      s.fader = S.fader({ scale: S.scales.dbTop0, def: 0, label: 'Channel', meterLabel: 'level after the fader', readoutWidth: 52,
        onStart: () => { s.gesture = c.bridge.begin(s.volParam, 'Audio console · ' + s.label + ' volume'); },
        onEnd: () => { c.bridge.end(s.gesture); s.gesture = null; },
        onChange: v => { if (s.volParam) c.bridge.writeDb(s.volParam, v, s.gesture ? { noUndo: true } : undefined); clearArenaOff(s, v); } });
      db.append(s.fader.el, s.fader.readout.el);
      s.meter = s.fader.meter;
      c.bridge.paramMenu(s.fader.cap, () => s.volParam, 'Volume');
    }
    const pan = el('div', 'ssc-cell ssc-pan', root);
    if (kind === 'layer' || kind === 'desktop') {
      const card = S.card('ssc-card');
      pan.appendChild(card);
      s.pan = S.knob({ min: -1, max: 1, def: 0, step: .05, big: .25, size: 26, bipolar: true, legends: ['L', 'R'], readoutWidth: 44,
        fmt: S.fmtPan, parse: S.parsePan, spoken: S.spokenPan,
        onStart: () => { s.panGesture = c.bridge.begin(s.panParam, 'Audio console · ' + s.label + ' balance'); },
        onEnd: () => { c.bridge.end(s.panGesture); s.panGesture = null; },
        onChange: v => { if (s.panParam) writePan(s.panParam, v, s.panGesture ? { noUndo: true } : undefined); } });
      card.appendChild(s.pan.el);
      c.bridge.paramMenu(s.pan.dial, () => s.panParam, 'Balance');
    }
    const keys = el('div', 'ssc-cell ssc-keys', root);
    if (kind !== 'mic') {
      s.on = S.key({ text: 'ON', onPress: () => toggleOn(s) });
      keys.appendChild(s.on.el);
      c.bridge.paramMenu(s.on.el, () => s.muteParam, 'Mute');
    }
    return s;
  }

  function writePan(param, p, opts) {
    const b = c.bridge.bounds(param);
    c.bridge.writeValue(param, b.min + (Math.max(-1, Math.min(1, p)) + 1) / 2 * (b.max - b.min), opts);
  }
  function panOf(param) {
    if (!param) return 0;
    const b = c.bridge.bounds(param);
    return Math.max(-1, Math.min(1, ((c.bridge.value(param) - b.min) / (b.max - b.min)) * 2 - 1));
  }
  /* Arena has no audio mute: OFF remembers the level and pulls the Audio Volume to -inf; ON puts it back. Raising
     the fader by hand (here or in Arena) also ends OFF. */
  const offKey = s => 'arena:' + (s.model.master ? 'show' : String(s.model.layer));
  function clearArenaOff(s, v) { if (c.bridge.live && v > FLOOR && c.store.arenaOff[offKey(s)] != null) { delete c.store.arenaOff[offKey(s)]; writeStore(); } }
  function isOn(s) {
    if (s.muteParam) return !c.bridge.value(s.muteParam);
    if (!c.bridge.live || !s.volParam) return true;
    const kept = c.store.arenaOff[offKey(s)];
    if (kept == null) return true;
    if (c.bridge.db(s.volParam) > FLOOR) { delete c.store.arenaOff[offKey(s)]; writeStore(); return true; }
    return false;
  }
  function toggleOn(s) {
    if (s.muteParam) { c.bridge.toggleMute(s.model); return after(); }
    if (!s.volParam) return c.bridge.msg('Mute is unavailable for this connected Audio source.');
    if (!c.bridge.live) { c.bridge.toggleMute(s.model); return after(); }
    const key = offKey(s);
    if (isOn(s)) {
      const db = c.bridge.db(s.volParam);
      c.store.arenaOff[key] = db > FLOOR ? db : 0; writeStore();
      c.bridge.writeDb(s.volParam, FLOOR);
    } else {
      const back = Number(c.store.arenaOff[key]);
      delete c.store.arenaOff[key]; writeStore();
      c.bridge.writeDb(s.volParam, Number.isFinite(back) ? back : 0);
    }
    after();
  }
  function after() { try { c.bridge.refresh(); } catch (_) { /* the next update draws it */ } }

  /* ---- EQ-3: Arena's own three-band equaliser on the layer (or the Show) ------------------------------------- */
  const eqDb = param => {
    if (!param) return 0;
    const b = c.bridge.bounds(param);
    return ((c.bridge.value(param) - b.min) / (b.max - b.min) - .5) * 24;
  };
  const writeEqDb = (param, db, opts) => {
    const b = c.bridge.bounds(param);
    c.bridge.writeValue(param, b.min + (Math.max(-12, Math.min(12, db)) / 24 + .5) * (b.max - b.min), opts);
  };
  function openEq(s) {
    if (c.pop) { const same = c.popStrip === s; c.pop.close(); if (same) return; }
    if (!s.eqFx) {
      const target = s.model.master ? 0 : s.model.layer;
      s.eq.setDisabled(true);
      Promise.resolve(c.bridge.addEq(target)).then(() => { s.eq.setDisabled(false); after(); setTimeout(after, 400); },
        error => { s.eq.setDisabled(false); c.bridge.msg('EQ-3 was not added: ' + (error && error.message || error)); });
      return;
    }
    const S = C();
    const pop = c.pop = S.popover(s.eq.el, { title: 'EQ-3 · ' + s.label, label: 'EQ-3 for ' + s.label, onClose: () => { if (c.pop === pop) { c.pop = null; c.popStrip = null; } } });
    c.popStrip = s;
    const row = el('div', 'swc-pop-row', pop.body);
    pop.knobs = ['Low', 'Mid', 'High'].map(name => {
      const k = S.knob({ min: -12, max: 12, def: 0, step: .5, big: 3, size: 36, bipolar: true, legends: ['−12', '+12'], readoutWidth: 52,
        fmt: v => S.fmtDb(v, 1) + ' dB', parse: S.parseDb, spoken: S.spokenDb,
        onStart: () => { k.gesture = c.bridge.begin(s.eqFx && s.eqFx.param(name), 'Audio console · ' + s.label + ' EQ ' + name); },
        onEnd: () => { c.bridge.end(k.gesture); k.gesture = null; },
        onChange: v => { const p = s.eqFx && s.eqFx.param(name); if (p) writeEqDb(p, v, k.gesture ? { noUndo: true } : undefined); } });
      k.setLabel(s.label + ' EQ ' + name);
      const cell = el('div', 'ssc-eq-band', row);
      el('span', 'swc-text', cell, name);
      cell.appendChild(k.el);
      k.band = name;
      return k;
    });
    const foot = el('div', 'swc-pop-foot', pop.body);
    pop.on = S.key({ text: 'EQ ON', onPress: () => {
      const p = s.eqFx && s.eqFx.bypassed; if (!p) return;
      c.bridge.writeValue(p, !c.bridge.value(p)); after();
    } });
    foot.appendChild(pop.on.el);
    const more = el('button', 'swc-link', foot, 'Audio effects');
    more.type = 'button';
    more.addEventListener('click', () => { pop.close(); c.bridge.effects(s.model); });
    fillEq(s);
    pop.place();
    pop.knobs[1].dial.focus({ preventScroll: true });
  }
  function fillEq(s) {
    const pop = c.pop;
    if (!pop || c.popStrip !== s) return;
    if (!s.eqFx) { pop.close(); return; }
    pop.knobs.forEach(k => { if (!k.dragging && !(k.readout && k.readout.editing)) k.set(eqDb(s.eqFx.param(k.band))); });
    const on = !(s.eqFx.bypassed && c.bridge.value(s.eqFx.bypassed));
    pop.on.set(on);
    pop.on.setTitle(on ? 'EQ-3 is on. Press to bypass it.' : 'EQ-3 is bypassed. Press to switch it on.');
  }

  /* ---- fill a strip from the engine ------------------------------------------------------------------------- */
  function fill(s, model, snap, now) {
    const S = C(), b = c.bridge, live = b.live;
    s.model = model;
    const kind = s.kind;
    const label = kind === 'master' ? 'Show' : kind === 'mic' ? 'Mic' : String(model.name || model.displayName || 'Channel');
    s.label = kind === 'master' ? 'Show master' : String(model.displayName || label);
    setText(s.name, label);
    toggle(s.el, 'is-inactive', model.active === false);
    toggle(s.el, 'is-hidden-channel', !!(model.ui && model.ui.hidden));
    if (kind === 'mic') {
      setTitle(s.name, 'Microphone input meter: never routed to the Show\'s sound');
      s.meter.set(lanesOf(model.levels), now);
      const sig = model.levels && model.levels.db > -50;
      s.lamp.set(sig ? 'amber' : '');
      return;
    }
    s.volParam = b.param(model.layer) || null;
    s.muteParam = b.param(model.layer, 'muted') || null;
    s.panParam = kind === 'master' ? null : (b.param(model.layer, 'pan') || null);
    const db = s.volParam ? b.db(s.volParam) : FLOOR;
    const locked = !!(model.ui && model.ui.locked);
    if (!s.fader.dragging && !s.fader.readout.editing && s.fader.value !== db) s.fader.set(db);
    s.fader.setDisabled(!s.volParam || locked);
    s.fader.setLabel(s.label);
    const on = isOn(s);
    if (s.on) {
      s.on.set(on);
      s.on.setLabel((on ? 'On: ' : 'Off: ') + s.label);
      s.on.setTitle(on ? (live && !s.muteParam ? 'ON. Press for off: Arena has no audio mute, so the Audio Volume goes to −∞ and comes back.' : 'ON. Press to mute.') :
        (live && !s.muteParam ? 'Off. Press to put the Audio Volume back.' : 'Muted. Press to unmute.'));
    }
    const noLevel = live && kind !== 'desktop';
    s.meter.none(noLevel);
    if (!noLevel) s.meter.set(lanesOf(model.levels), now);
    let tally = false, status = '';
    if (kind === 'layer') {
      const st = b.layerState(model.layer) || {};
      tally = !!(model.active && on && db > FLOOR && st.visible !== false && (live || st.playing !== false));
      status = !model.active ? 'no audio clip playing' : !on ? 'off' : !(db > FLOOR) ? 'fader at −∞' : st.visible === false ? 'layer bypassed or soloed out' : 'heard in the Show';
    } else if (kind === 'desktop') {
      tally = !!(model.active !== false && on && db > FLOOR);
      status = tally ? 'heard in the Show' : 'not heard';
    } else {
      const comp = b.layerState(0) || {};
      tally = !!(on && db > FLOOR && !comp.bypassed && (live || snap.contextState === 'running'));
      status = live ? 'Arena plays the sound' : snap.contextState === 'running' ? 'sound running' : 'sound not started';
      const clipping = !!(model.levels && model.levels.clipping && model.levels.clipping.any);
      if (clipping && !live) s.overAt = now;
      s.over.set(!live && now - s.overAt < 2000);
    }
    s.lamp.set(tally ? 'red' : '');
    setTitle(s.name, (model.displayName || label) + ' · ' + status + (locked ? ' · volume locked' : '') + '. Click for the channel menu.');
    s.el.setAttribute('aria-label', (kind === 'master' ? 'Show master' : (model.displayName || label)) + ' channel, ' + status);
    if (s.clipKnob) {
      const clip = b.clip(model.layer);
      s.clipParam = clip ? clip.volume : null;
      s.clipKnob.el.hidden = !clip; s.noClip.hidden = !!clip;
      if (clip) {
        const v = b.db(clip.volume);
        if (!s.clipKnob.dragging && !s.clipKnob.readout.editing && s.clipKnob.value !== v) s.clipKnob.set(v);
        s.clipKnob.setLabel(s.label + ' clip volume, ' + clip.name);
        s.clipKnob.setDisabled(locked);
        setTitle(s.clipKnob.el, 'Clip volume: ' + clip.name + ' (the playing clip\'s own Audio Volume)');
      }
    }
    if (s.pan) {
      const p = panOf(s.panParam);
      if (!s.pan.dragging && !s.pan.readout.editing && Math.abs(s.pan.value - p) > .0005) s.pan.set(p);
      s.pan.setDisabled(!s.panParam);
      s.pan.setLabel(s.label + ' balance');
    }
    if (s.eq) {
      const list = b.audioFx(kind === 'master' ? 0 : model.layer) || [];
      const eq = list.find(fx => fx.name === 'EQ-3') || null;
      s.eqFx = eq;
      if (eq) {
        const g = ['Low', 'Mid', 'High'].map(n => eqDb(eq.param(n))), active = !(eq.bypassed && b.value(eq.bypassed));
        s.eq.eq(g, active);
        s.eq.setLabel(s.label + ' EQ-3: low ' + S.fmtDb(g[0], 1) + ', mid ' + S.fmtDb(g[1], 1) + ', high ' + S.fmtDb(g[2], 1) + ' dB' + (active ? '' : ', bypassed'));
        setTitle(s.eq.el, 'EQ-3 (Arena\'s equaliser) on ' + s.label + '. Click to set it.');
      } else {
        s.eq.add('+ EQ');
        s.eq.setLabel('Add EQ-3 to ' + s.label);
        setTitle(s.eq.el, 'Add Arena\'s EQ-3 to ' + (kind === 'master' ? 'the Show\'s' : 'this layer\'s') + ' audio effects');
      }
      const others = list.filter(fx => fx !== eq);
      if (others.length) {
        const first = others[0];
        s.fx.text((SHORT[first.name] || String(first.name).slice(0, 5)) + (others.length > 1 ? '+' + (others.length - 1) : ''), !(first.bypassed && b.value(first.bypassed)));
        s.fx.setLabel(s.label + ' audio effects: ' + others.map(fx => fx.name).join(', '));
        setTitle(s.fx.el, 'Audio effects: ' + others.map(fx => fx.name).join(', ') + '. Click to open them.');
      } else {
        s.fx.add('+ FX');
        s.fx.setLabel('Open the audio effects of ' + s.label);
        setTitle(s.fx.el, 'Open ' + (kind === 'master' ? 'the Show\'s' : 'this layer\'s') + ' audio effects to add one');
      }
      if (c.popStrip === s) fillEq(s);
    }
  }

  /* ---- order, build and draw -------------------------------------------------------------------------------- */
  function ordered(data) {
    const b = c.bridge, opts = b.options ? b.options() : {};
    const models = data.models || [];
    const master = models.find(m => m.master) || null;
    const rank = m => m.ui && m.ui.pinned ? 0 : opts.keepHiddenLast && m.ui && m.ui.hidden ? 3 : opts.keepInactiveLast && !m.active ? 2 : 1;
    const layers = models.filter(m => !m.master && !m.global).sort((a, z) => rank(a) - rank(z) || (+a.layer) - (+z.layer));
    const inputs = models.filter(m => m.global && !m.master);
    if (b.micActive && b.micActive()) {
      const meters = data.snapshot && data.snapshot.meters || {};
      inputs.push({ key: 'global:mic', layer: 'global:mic', name: 'Mic', displayName: 'Microphone input meter', global: true, active: true,
        levels: meters['global:mic'] || null, ui: {} });
    }
    return { master, layers, inputs };
  }
  function render(host, bridge, data) {
    const S = C();
    if (!S || !bridge) return;
    const t0 = performance.now();
    if (!c || c.host !== host || !c.root.isConnected) mount(host);
    c.bridge = bridge;
    c.snap = data.snapshot || {};
    const o = ordered(data);
    const kindOf = m => m.master ? 'master' : m.key === 'global:mic' ? 'mic' : m.global ? 'desktop' : 'layer';
    const sig = [...o.layers, ...o.inputs, o.master].filter(Boolean).map(m => kindOf(m) + ':' + m.key).join('|') + '|' + (bridge.live ? 'arena' : 'local');
    if (sig !== c.sig) {
      c.sig = sig;
      if (c.pop) c.pop.close();
      const next = new Map();
      c.scroller.textContent = '';
      const add = m => { const k = kindOf(m); const s = (c.strips.get(m.key) && c.strips.get(m.key).kind === k) ? c.strips.get(m.key) : build(k, m); next.set(m.key, s); c.scroller.appendChild(s.el); };
      o.layers.forEach(add);
      if (o.layers.length && o.inputs.length) el('i', 'ssc-divider', c.scroller).setAttribute('aria-hidden', 'true');
      o.inputs.forEach(add);
      if (!o.layers.length && !o.inputs.length) el('p', 'ssc-empty swc-text', c.scroller, bridge.live ? 'No Arena layer is playing a clip with sound. ALL LAYERS shows every layer.' : 'No layer is playing a clip with sound. ALL LAYERS shows every layer.');
      c.strips = next;
      c.masterHost.textContent = '';
      c.master = o.master ? (c.master && c.master.key === o.master.key ? c.master : build('master', o.master)) : null;
      if (c.master) c.masterHost.appendChild(c.master.el);
    }
    const now = data.now || performance.now();
    const hidden = document.hidden;
    for (const m of [...o.layers, ...o.inputs]) { const s = c.strips.get(m.key); if (s) fill(s, m, c.snap, hidden ? 0 : now); }
    if (c.master && o.master) fill(c.master, o.master, c.snap, hidden ? 0 : now);
    const cost = performance.now() - t0;
    c.cost = c.renders ? c.cost * .9 + cost * .1 : cost;
    c.renders++;
  }
  function probe() {
    if (!c) return null;
    const one = s => s && {
      key: s.key, kind: s.kind, name: s.name.textContent, lamp: s.lamp.state,
      db: s.fader ? s.fader.value : null, disabled: s.fader ? s.fader.disabled : null,
      clip: s.clipKnob ? (s.clipKnob.el.hidden ? null : s.clipKnob.value) : undefined,
      pan: s.pan ? s.pan.value : undefined, on: s.on ? s.on.pressed : undefined,
      noLevel: s.meter ? s.meter.isNone : undefined, meter: s.meter ? s.meter.lanes.map(l => +l.lit.toFixed(3)) : undefined,
      eq: s.eq ? s.eq.sig : undefined, fx: s.fx ? s.fx.sig : undefined, over: s.over ? s.over.on : undefined
    };
    return { strips: [...c.strips.values()].map(one), master: one(c.master), cost: +c.cost.toFixed(3), renders: c.renders,
      eqOpen: !!c.pop, mounted: !!(c.root && c.root.isConnected) };
  }
  window.ShowaveShowConsole = Object.freeze({ render, probe, version: 1 });
})();
