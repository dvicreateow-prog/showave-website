/* SHOWAVE Broadcast · audio console (showave-audio-console-2026-11-30).
   Draws and edits Broadcast's audio console from the Studio engine (openlive-studio.js): one strip per source with
   sound (input level, the scene's own level, a fader with measured meters, balance, AFV / ON and Listen) and the
   Programme master (fader, limiter, Over light). Nothing here makes sound; the engine does. Meters are read only while
   the console is open and the page is visible, at most about 30 times a second, and only changed values are written
   (transform only, so the browser does not lay the page out again). Faders move by dragging, never by a click that
   jumps, so a stray click on a live show changes nothing. */
(function () {
  'use strict';
  if (window.ShowaveAudioConsole) return;
  const FLOOR = -60, TOP = 10, MINUS = '−';
  /* One scale for faders and meters: +10 dB at the top, 0 dB near the top, -60 dB (-inf) at the bottom. */
  const MAP = [[10, 0], [0, .16], [-10, .34], [-20, .5], [-30, .64], [-40, .76], [-50, .88], [-60, 1]];
  function pos(db) {
    if (!(db > FLOOR)) return 1;
    if (db >= TOP) return 0;
    for (let i = 0; i < MAP.length - 1; i++) {
      const [a, pa] = MAP[i], [b, pb] = MAP[i + 1];
      if (db <= a && db >= b) return pa + (pb - pa) * (a - db) / (a - b);
    }
    return 1;
  }
  function dbAt(p) {
    if (p >= .995) return FLOOR;
    if (p <= 0) return TOP;
    for (let i = 0; i < MAP.length - 1; i++) {
      const [a, pa] = MAP[i], [b, pb] = MAP[i + 1];
      if (p >= pa && p <= pb) return a - (a - b) * (p - pa) / (pb - pa);
    }
    return FLOOR;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const signed = (v, digits) => (v > 0 ? '+' : v < 0 ? MINUS : '') + Math.abs(v).toFixed(digits);
  const fmtDb = db => !(db > FLOOR) ? MINUS + '∞' : signed(db, 1);
  const fmtPan = p => Math.abs(p) < .005 ? 'C' : (p < 0 ? 'L' : 'R') + Math.round(Math.abs(p) * 100);
  const spokenDb = db => !(db > FLOOR) ? 'minus infinity, off' : (db < 0 ? 'minus ' : db > 0 ? 'plus ' : '') + Math.abs(db).toFixed(1) + ' dB';
  function parseDb(text) {
    const t = String(text || '').trim().toLowerCase().replace(/−/g, '-').replace(/\s*db$/, '').trim();
    if (/^(-?inf(inity)?|-?∞|off)$/.test(t)) return FLOOR;
    if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
  }
  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const HEADPHONES = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 9V7a5 5 0 0 1 10 0v2M3 8H2v5h3V8Zm10 0h1v5h-3V8Z"/></svg>';
  function arcPath(r, a0, a1) {
    const pt = a => [(18 + r * Math.sin(a * Math.PI / 180)).toFixed(2), (18 - r * Math.cos(a * Math.PI / 180)).toFixed(2)];
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    return 'M' + x0 + ' ' + y0 + 'A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + x1 + ' ' + y1;
  }

  /* A rotary control (role slider): drag up or down, arrow keys, Page keys, Home or a double-click for the default. */
  function knob(parent, o) {
    const wrap = el('div', 'sac-knob', parent);
    const dial = el('div', 'sac-dial', wrap);
    dial.tabIndex = 0;
    dial.setAttribute('role', 'slider');
    dial.setAttribute('aria-valuemin', String(o.min));
    dial.setAttribute('aria-valuemax', String(o.max));
    dial.innerHTML = '<svg viewBox="0 0 36 36" aria-hidden="true"><path class="sac-arc-bg"/><path class="sac-arc"/>' +
      '<circle class="sac-face" cx="18" cy="18" r="11"/><path class="sac-ptr"/></svg>';
    const [bg, arc, , ptr] = dial.firstChild.children;
    bg.setAttribute('d', arcPath(15.5, -135, 135));
    const out = el('span', 'sac-knob-value', wrap);
    const k = { wrap, dial, value: o.def, drag: null, label: '' };
    k.show = v => {
      k.value = v;
      const f = clamp((v - o.min) / (o.max - o.min), 0, 1), a = -135 + 270 * f, z = o.bipolar ? 0 : -135;
      const lo = Math.min(z, a), hi = Math.max(z, a);
      arc.setAttribute('d', hi - lo > .5 ? arcPath(15.5, lo, hi) : '');
      const px = (18 + 8.5 * Math.sin(a * Math.PI / 180)).toFixed(2), py = (18 - 8.5 * Math.cos(a * Math.PI / 180)).toFixed(2);
      ptr.setAttribute('d', 'M18 18L' + px + ' ' + py);
      out.textContent = o.fmt(v);
      dial.setAttribute('aria-valuenow', String(v));
      dial.setAttribute('aria-valuetext', o.spoken ? o.spoken(v) : o.fmt(v));
    };
    k.setLabel = text => { if (k.label !== text) { k.label = text; dial.setAttribute('aria-label', text); } };
    const commit = v => { v = clamp(Math.round(v / o.step) * o.step, o.min, o.max); v = Number(v.toFixed(2)); if (v !== k.value) { k.show(v); o.set(v); } };
    dial.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); dial.focus();
      k.drag = { y: e.clientY, v: k.value, id: e.pointerId };
      try { dial.setPointerCapture(e.pointerId); } catch (_) {}
    });
    dial.addEventListener('pointermove', e => {
      if (!k.drag || e.pointerId !== k.drag.id) return;
      const range = (o.max - o.min) * (e.shiftKey ? .25 : 1);
      commit(k.drag.v + (k.drag.y - e.clientY) * range / 160);
    });
    const end = e => { if (k.drag && (!e || e.pointerId === k.drag.id)) k.drag = null; };
    dial.addEventListener('pointerup', end); dial.addEventListener('pointercancel', end); dial.addEventListener('lostpointercapture', end);
    dial.addEventListener('dblclick', () => commit(o.def));
    dial.addEventListener('keydown', e => {
      const map = { ArrowUp: o.step, ArrowRight: o.step, ArrowDown: -o.step, ArrowLeft: -o.step, PageUp: o.big, PageDown: -o.big };
      if (e.key in map) { e.preventDefault(); commit(k.value + map[e.key]); }
      else if (e.key === 'Home') { e.preventDefault(); commit(o.def); }
      else if (e.key === 'End') { e.preventDefault(); commit(o.min); }
    });
    return k;
  }

  /* A meter of two lanes (left, right) on the fader's scale. The bar shows the peak level with a fall of 20 dB a
     second; a thin line holds the highest peak for 1.5 s. No reading means no bar: nothing is invented. */
  function meter(parent, labelText) {
    const box = el('div', 'sac-meter', parent);
    box.setAttribute('role', 'meter');
    box.setAttribute('aria-label', labelText);
    box.setAttribute('aria-valuemin', String(FLOOR));
    box.setAttribute('aria-valuemax', '0');
    const lanes = [0, 1].map(() => {
      const lane = el('div', 'sac-lane', box);
      el('i', 'sac-zones', lane);
      const cover = el('i', 'sac-cover', lane), peak = el('i', 'sac-peak', lane);
      return { cover, peak, db: -Infinity, hold: -Infinity, holdAt: 0, lit: 0, shown: -1, t: 0 };
    });
    return { box, lanes, said: '', saidAt: 0, label: labelText };
  }
  function drawMeter(m, reading, now, height) {
    const values = reading ? [reading.left, reading.right] : [null, null];
    let loudest = -Infinity;
    m.lanes.forEach((lane, i) => {
      const v = values[i], input = v && Number.isFinite(v.peakDb) ? v.peakDb : -Infinity;
      const dt = lane.t ? Math.min(.2, (now - lane.t) / 1000) : 0; lane.t = now;
      lane.db = Math.max(input, Number.isFinite(lane.db) ? lane.db - 20 * dt : -Infinity);
      if (!(lane.db > FLOOR)) lane.db = -Infinity;
      if (input >= lane.hold || now - lane.holdAt > 1500) { lane.hold = input; lane.holdAt = now; }
      loudest = Math.max(loudest, input);
      const lit = Number.isFinite(lane.db) ? 1 - pos(lane.db) : 0;
      if (Math.abs(lit - lane.lit) > .004) { lane.lit = lit; lane.cover.style.transform = 'translateY(' + (-lit * 100).toFixed(1) + '%)'; }
      const hold = lane.hold > FLOOR ? 1 - pos(lane.hold) : -1;
      if (Math.abs(hold - lane.shown) > .004) {
        lane.shown = hold;
        if (hold < 0) lane.peak.style.opacity = '0';
        else { lane.peak.style.opacity = '1'; lane.peak.style.transform = 'translateY(' + (-hold * height).toFixed(1) + 'px)'; }
      }
    });
    if (now - m.saidAt > 500) {   // what a screen reader is told, twice a second at most
      m.saidAt = now;
      const said = loudest > FLOOR ? String(Math.round(loudest)) : String(FLOOR);
      if (said !== m.said) {
        m.said = said;
        m.box.setAttribute('aria-valuenow', said);
        m.box.setAttribute('aria-valuetext', loudest > FLOOR ? 'Peak ' + spokenDb(Math.round(loudest)) + 'FS' : 'No signal');
      }
    }
  }

  /* A fader (role slider) with its meter: drag anywhere on it (no jumps), arrow keys 0.5 dB, Page keys 6 dB, Home
     0 dB, End off, double-click 0 dB. A typed value box sits under it. */
  function fader(parent, o) {
    const wrap = el('div', 'sac-fader', parent);
    const scale = el('div', 'sac-scale', wrap);
    scale.setAttribute('aria-hidden', 'true');
    [0, -10, -20, -30, -50].forEach(db => { el('span', '', scale, String(Math.abs(db))).style.top = (pos(db) * 100).toFixed(1) + '%'; });
    el('div', 'sac-track', wrap);
    const cap = el('div', 'sac-cap', wrap);
    cap.tabIndex = 0;
    cap.setAttribute('role', 'slider');
    cap.setAttribute('aria-valuemin', String(FLOOR));
    cap.setAttribute('aria-valuemax', String(TOP));
    const m = meter(wrap, o.meterLabel);
    const input = el('input', 'sac-value', parent);
    input.type = 'text'; input.inputMode = 'decimal'; input.spellcheck = false; input.autocomplete = 'off';
    const f = { wrap, cap, meter: m, input, value: NaN, drag: null, editing: false, label: '' };
    const travel = () => Math.max(1, wrap.clientHeight - 8);
    f.show = db => {
      f.value = db;
      const p = pos(db);   // in % of the fader, so it is right before the console was ever shown
      cap.style.top = 'calc(' + (p * 100).toFixed(2) + '% + ' + (4 - 8 * p - 7).toFixed(2) + 'px)';
      cap.setAttribute('aria-valuenow', String(db > FLOOR ? db : FLOOR));
      cap.setAttribute('aria-valuetext', spokenDb(db));
      if (!f.editing) input.value = fmtDb(db);
    };
    f.setLabel = text => {
      if (f.label === text) return;
      f.label = text; cap.setAttribute('aria-label', text + ' level'); input.setAttribute('aria-label', text + ' level in dB');
      m.box.setAttribute('aria-label', text + ' ' + m.label);
    };
    const commit = db => {
      db = db <= FLOOR + .25 ? FLOOR : clamp(Math.round(db * 2) / 2, FLOOR, TOP);
      if (Math.abs(db) < .6 && Math.abs(f.value) >= .6) db = 0;      // a small detent at 0 dB
      if (db !== f.value) { f.show(db); o.set(db); }
    };
    wrap.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); cap.focus();
      f.drag = { y: e.clientY, p: pos(f.value), id: e.pointerId };
      try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
    });
    wrap.addEventListener('pointermove', e => {
      if (!f.drag || e.pointerId !== f.drag.id) return;
      const p = clamp(f.drag.p + (e.clientY - f.drag.y) * (e.shiftKey ? .25 : 1) / travel(), 0, 1);
      commit(dbAt(p));
    });
    const end = e => { if (f.drag && (!e || e.pointerId === f.drag.id)) f.drag = null; };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end); wrap.addEventListener('lostpointercapture', end);
    wrap.addEventListener('dblclick', () => commit(0));
    cap.addEventListener('keydown', e => {
      const cur = f.value > FLOOR ? f.value : null;
      let next = null;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = cur == null ? -50 : cur + .5;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = cur == null ? FLOOR : cur - .5;
      else if (e.key === 'PageUp') next = cur == null ? -50 : cur + 6;
      else if (e.key === 'PageDown') next = cur == null ? FLOOR : cur - 6;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = FLOOR;
      if (next == null) return;
      e.preventDefault();
      next = next <= FLOOR ? FLOOR : clamp(next, FLOOR, TOP);
      if (next !== f.value) { f.show(next); o.set(next); }
    });
    input.addEventListener('focus', () => { f.editing = true; input.select(); });
    const typed = () => {
      const db = parseDb(input.value);
      f.editing = false; input.removeAttribute('aria-invalid');
      if (db == null) { input.setAttribute('aria-invalid', 'true'); input.value = fmtDb(f.value); return; }
      const v = db <= FLOOR ? FLOOR : clamp(Math.round(db * 10) / 10, FLOOR, TOP);
      f.show(v); if (v !== o.get()) o.set(v);
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); typed(); input.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); f.editing = false; input.value = fmtDb(f.value); input.blur(); }
    });
    input.addEventListener('blur', () => { if (f.editing) typed(); });
    return f;
  }

  function toggleButton(parent, cls, text, onPress) {
    const b = el('button', cls, parent);
    b.type = 'button';
    if (text != null) b.textContent = text;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', onPress);
    return b;
  }
  const press = (b, on) => { const v = on ? 'true' : 'false'; if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); };
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const setTitle = (node, text) => { if (node.title !== text) node.title = text; };
  function toggleClass(node, cls, on) { if (node.classList.contains(cls) !== !!on) node.classList.toggle(cls, !!on); }

  /* ---- one strip per source ---------------------------------------------------------------------------------- */
  function buildStrip(c, ch) {
    const strip = { id: ch.id, ch };
    const root = strip.el = el('div', 'sac-strip');
    root.setAttribute('role', 'group');
    root.dataset.sourceId = ch.id;
    strip.name = el('div', 'sac-name', root);
    const call = (patch) => {
      try { c.studio.setAudioChannel(strip.id, patch); } catch (_) {}
      afterEdit(c);
    };
    strip.trim = knob(root, { min: -24, max: 24, def: 0, step: .5, big: 6, bipolar: true,
      fmt: v => signed(v, 1), spoken: v => spokenDb(v), set: v => call({ trim: v }) });
    const scene = strip.scene = el('div', 'sac-scene', root);
    strip.sceneRange = el('input', '', scene);
    strip.sceneRange.type = 'range'; strip.sceneRange.min = '0'; strip.sceneRange.max = '200'; strip.sceneRange.step = '1';
    strip.sceneRange.addEventListener('input', () => {
      const slot = strip.ch.slot; if (!slot) return;
      try { c.studio.setSlotGain(slot.sceneId, slot.index, Number(strip.sceneRange.value) / 100); } catch (_) {}
      strip.sceneRange.setAttribute('aria-valuetext', strip.sceneRange.value + '%');
      setTitle(strip.sceneRange, 'Level in ' + (slot.sceneName || 'this scene') + ': ' + strip.sceneRange.value + '%');
      afterEdit(c, true);
    });
    strip.sceneRange.addEventListener('dblclick', () => {
      const slot = strip.ch.slot; if (!slot) return;
      strip.sceneRange.value = '100';
      try { c.studio.setSlotGain(slot.sceneId, slot.index, 1); } catch (_) {}
      afterEdit(c, true);
    });
    strip.sceneMute = toggleButton(scene, 'sac-mute', 'M', () => {
      const slot = strip.ch.slot; if (!slot) return;
      try { c.studio.setSlotMute(slot.sceneId, slot.index, !slot.mute); } catch (_) {}
      afterEdit(c, true);
    });
    strip.sceneNone = el('span', 'sac-none', scene, '—');
    strip.fader = fader(root, { meterLabel: 'level after the fader', get: () => strip.ch.fader, set: v => call({ fader: v }) });
    strip.pan = knob(root, { min: -1, max: 1, def: 0, step: .05, big: .25, bipolar: true, small: true,
      fmt: fmtPan, spoken: v => Math.abs(v) < .005 ? 'centre' : Math.round(Math.abs(v) * 100) + ' percent ' + (v < 0 ? 'left' : 'right'),
      set: v => call({ pan: v }) });
    strip.pan.wrap.classList.add('small');
    const modes = el('div', 'sac-modes', root);
    strip.afv = toggleButton(modes, '', 'AFV', () => call({ mode: strip.ch.mode === 'afv' ? 'off' : 'afv' }));
    strip.on = toggleButton(modes, '', 'ON', () => call({ mode: strip.ch.mode === 'on' ? 'off' : 'on' }));
    strip.listen = toggleButton(root, 'sac-listen', null, () => {
      try { c.studio.setAudioListen(strip.id, !strip.ch.listen); } catch (_) {}
      afterEdit(c);
    });
    strip.listen.innerHTML = HEADPHONES;
    return strip;
  }
  function fillStrip(c, strip, ch, state) {
    strip.ch = ch;
    const name = ch.label;
    const air = ch.onAir, pvw = !air && c.ctx && c.ctx.studioMode && ch.inPreview && ch.mode !== 'off';
    toggleClass(strip.el, 'is-air', air);
    toggleClass(strip.el, 'is-pvw', pvw);
    toggleClass(strip.el, 'is-off', ch.mode === 'off');
    toggleClass(strip.el, 'is-silent', !ch.live);
    setText(strip.name, name);
    const where = air ? 'On Programme' : ch.mode === 'off' ? 'Off: kept out of Programme' :
      ch.mode === 'on' ? 'ON: in Programme whatever scene is up' : pvw ? 'In Preview' : 'AFV: heard when its scene is on Programme';
    setTitle(strip.name, name + ' · ' + where + (ch.note ? ' · ' + ch.note : ''));
    strip.el.setAttribute('aria-label', name + ' channel');
    strip.trim.setLabel(name + ' input level');
    if (!strip.trim.drag && document.activeElement !== strip.trim.dial) strip.trim.show(ch.trim);
    strip.fader.setLabel(name);
    if (!strip.fader.drag && !strip.fader.editing && strip.fader.value !== ch.fader) strip.fader.show(ch.fader);
    strip.pan.setLabel(name + ' balance');
    if (!strip.pan.drag && document.activeElement !== strip.pan.dial) strip.pan.show(ch.pan);
    const slot = ch.slot;
    strip.sceneRange.hidden = !slot; strip.sceneMute.hidden = !slot; strip.sceneNone.hidden = !!slot;
    if (slot) {
      const pct = String(Math.round(slot.gain * 100)), sceneName = slot.sceneName || 'this scene';
      if (document.activeElement !== strip.sceneRange && strip.sceneRange.value !== pct) strip.sceneRange.value = pct;
      strip.sceneRange.setAttribute('aria-label', name + ' level in ' + sceneName);
      strip.sceneRange.setAttribute('aria-valuetext', pct + '%' + (slot.mute ? ', muted in this scene' : ''));
      const applies = c.ctx && c.ctx.studioMode ? ' Reaches Programme at the next Cut or Take.' : '';
      setTitle(strip.sceneRange, ch.mode === 'on' ? 'Level in ' + sceneName + ': ' + pct + '%. ON ignores scene levels.' :
        'Level in ' + sceneName + ': ' + pct + '%.' + applies + ' Double-click for 100%.');
      press(strip.sceneMute, slot.mute);
      strip.sceneMute.setAttribute('aria-label', (slot.mute ? 'Unmute ' : 'Mute ') + name + ' in ' + sceneName);
      setTitle(strip.sceneMute, (slot.mute ? 'Muted in ' : 'Mute in ') + sceneName + (ch.mode === 'on' ? ' (ON ignores scene mute)' : ''));
      toggleClass(strip.scene, 'is-muted', slot.mute);
    } else setTitle(strip.sceneNone, name + ' is not in ' + (c.ctx && c.ctx.studioMode ? 'the Preview scene' : 'this scene'));
    press(strip.afv, ch.mode === 'afv');
    press(strip.on, ch.mode === 'on');
    strip.afv.setAttribute('aria-label', 'AFV, audio follows video: ' + name);
    strip.on.setAttribute('aria-label', 'ON, always in Programme: ' + name);
    setTitle(strip.afv, ch.mode === 'afv' ? 'AFV: heard when its scene is on Programme; the T-bar fades it. Press again for Off.' : 'AFV: follow the scene on Programme');
    setTitle(strip.on, ch.mode === 'on' ? 'ON: in Programme whatever scene is up. Press again for Off.' : 'ON: keep it in Programme whatever scene is up');
    press(strip.listen, ch.listen);
    strip.listen.setAttribute('aria-label', 'Listen to ' + name);
    const ls = state && state.listen;
    const warn = ch.listen && ls && ls.state !== 'running';
    strip.listen.dataset.warn = warn ? 'true' : 'false';
    setTitle(strip.listen, ch.listen ? (ls && ls.reason || 'Listening') : 'Listen to ' + name + ' before its fader, on this computer only (never the stream)');
  }

  /* ---- the Programme master ---------------------------------------------------------------------------------- */
  function buildMaster(c, host) {
    const m = { };
    const root = m.el = el('div', 'sac-master', host);
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Programme master');
    m.name = el('div', 'sac-name', root, 'Master');
    m.name.title = 'Programme master: what goes to the stream and recordings';
    m.gr = el('div', 'sac-gr', root, 'Limit');
    m.over = el('div', 'sac-over', root, 'Over');
    m.over.title = 'Lights for 2 seconds when the Programme reaches 0 dBFS before the limiter';
    m.fader = fader(root, { meterLabel: 'Programme level after the master', get: () => c.state ? c.state.master.fader : 0,
      set: v => { try { c.studio.setAudioMaster({ fader: v }); } catch (_) {} afterEdit(c); } });
    m.fader.setLabel('Master');
    const listen = m.listenBox = el('div', 'sac-master-listen', root);
    m.listenText = el('span', '', listen, '');
    m.clear = el('button', 'sac-clear', listen, 'Clear');
    m.clear.type = 'button';
    m.clear.setAttribute('aria-label', 'Stop listening to channels');
    m.clear.addEventListener('click', () => { try { c.studio.clearAudioListen(); } catch (_) {} afterEdit(c); });
    const modes = el('div', 'sac-modes', root);
    m.limit = toggleButton(modes, '', 'Limit', () => {
      try { c.studio.setAudioMaster({ limit: !(c.state && c.state.master.limit) }); } catch (_) {}
      afterEdit(c);
    });
    m.limit.setAttribute('aria-label', 'Limiter on the Programme master');
    el('span', 'sac-spacer', root);
    return m;
  }
  function fillMaster(c, state) {
    const m = c.master, ms = state.master;
    if (!m.fader.drag && !m.fader.editing && m.fader.value !== ms.fader) m.fader.show(ms.fader);
    press(m.limit, ms.limit);
    m.limit.disabled = !ms.limiter;
    setTitle(m.limit, !ms.limiter ? 'This browser offers no limiter.' : ms.limit ?
      'Limiter on: peaks stay under −1 dBFS; quieter sound is unchanged. Press to switch it off.' :
      'Limiter off: peaks above 0 dBFS will clip in the stream. Press to switch it on.');
    const ls = state.listen;
    m.listenBox.hidden = !ls.count;
    setText(m.listenText, ls.count ? 'Listen ' + ls.count : '');
    setTitle(m.listenBox, ls.reason || '');
    toggleClass(m.listenBox, 'is-warn', ls.count > 0 && ls.state !== 'running');
  }

  /* ---- its panel ------------------------------------------------------------------------------------------------
     Broadcast's panels (openlive-areas.js) give the console a panel of its own, "Audio console". Inside it the faders
     take the height the panel has. When no Audio console panel is shown, Sources offers a one-line "Open". */
  /* Shown on screen? Broadcast keeps hidden panels in an off-screen, invisible parking box, so a box with a size is
     not enough. */
  function onScreen(node) {
    if (!node || !node.isConnected || node.closest('.ol-area-parking')) return false;
    if (typeof node.checkVisibility === 'function' && !node.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })) return false;
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < (window.innerWidth || 1e9) && r.top < (window.innerHeight || 1e9);
  }
  /* The faders take whatever height the panel has left (one measuring pass: the strips grow 1:1 with the fader). */
  function fit(c) {
    const host = c.area && (c.area.parentElement || c.area);
    if (!host || !host.clientHeight || c.root.hidden || !onScreen(c.root)) return;
    const cur = c.faderH || 104, spare = host.getBoundingClientRect().bottom - c.root.getBoundingClientRect().bottom - 10;
    const h = Math.max(64, Math.min(460, Math.round(cur + spare)));
    if (Math.abs(h - cur) >= 2 || !c.faderH) { c.faderH = h; c.root.style.setProperty('--sac-h', h + 'px'); c.meterHeight = 0; }
  }
  function launcher(c) {
    if (!c.area) return null;
    if (c.launch && c.launch.isConnected) return c.launch;
    const dock = document.getElementById('sourcesDock');
    if (!dock || !dock.parentNode) return null;
    const bar = el('div', 'sac-launch');
    bar.hidden = true;
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Audio console');
    c.launchText = el('span', 'sac-launch-text', bar, 'Audio console');
    const open = el('button', 'sac-launch-open', bar, 'Open');
    open.type = 'button';
    open.title = 'Show the Audio console panel (under Production when it is there)';
    open.setAttribute('aria-label', 'Open the Audio console panel');
    open.addEventListener('click', () => openPanel(c, open));
    dock.after(bar);
    return (c.launch = bar);
  }
  function openPanel(c, anchor) {
    const areas = window.OpenLiveAreas, m = areas && typeof areas.get === 'function' ? areas.get('broadcast') : null;
    let ok = false;
    if (m && m.records && typeof m.reopen === 'function') {
      const records = [...m.records.values()], shown = r => onScreen(r.element);
      const mine = records.find(r => r.type === 'audio-console' && r.source === c.area) || records.find(r => r.type === 'audio-console');
      const target = records.find(r => r.type === 'production' && shown(r)) || records.find(r => r.type === 'layer-inspector' && shown(r)) || records.find(shown);
      try { ok = !!mine && m.reopen(mine.id, target ? target.id : undefined, target && target.type === 'production' ? 'bottom' : 'right'); } catch (_) { ok = false; }
    }
    if (!ok && areas && typeof areas.openPanelPicker === 'function') { try { areas.openPanelPicker('broadcast', anchor); } catch (_) {} return; }
    requestAnimationFrame(() => { fit(c); update(c); const cap = c.root.querySelector('.sac-cap'); if (cap) cap.focus(); });
  }

  /* ---- the console --------------------------------------------------------------------------------------------- */
  function afterEdit(c, slots) {
    update(c);
    try { if (slots && c.ctx && c.ctx.onSlotChange) c.ctx.onSlotChange(); } catch (_) {}
    try { if (c.ctx && c.ctx.onChange) c.ctx.onChange(); } catch (_) {}
  }
  function visible(c) {
    return document.visibilityState === 'visible' && (!c.details || (c.details.open && !c.details.hidden)) && onScreen(c.box);
  }
  function wake(c) {
    const on = visible(c);
    if (on && !c.open) {
      c.open = true; clearTimeout(c.offTimer);
      try { c.studio.setChannelMetering(true); } catch (_) {}
    } else if (!on && c.open) {
      c.open = false; clearTimeout(c.offTimer);
      c.offTimer = setTimeout(() => { if (!c.open) try { c.studio.setChannelMetering(false); } catch (_) {} }, 1500);
    }
    if (on && !c.raf) c.raf = requestAnimationFrame(t => frame(c, t));
  }
  function frame(c, now) {
    c.raf = 0;
    if (!visible(c)) { wake(c); return; }
    c.raf = requestAnimationFrame(t => frame(c, t));
    if (now - c.last < 30) return;
    c.last = now;
    const started = performance.now();
    let m = null;
    try { m = c.studio.audioConsoleMeters(); } catch (_) { m = null; }
    const h = c.meterHeight || (c.meterHeight = Math.max(1, (c.master.fader.meter.lanes[0].cover.parentNode.clientHeight || 92) - 2));
    for (const [id, strip] of c.map) drawMeter(strip.fader.meter, m && m.channels[id], now, h);
    drawMeter(c.master.fader.meter, m && m.programme, now, h);
    const over = !!(m && m.over);
    toggleClass(c.master.over, 'on', over);
    const red = m && m.reduction < -.1 ? m.reduction : 0;
    setText(c.master.gr, red ? 'GR ' + MINUS + Math.abs(red).toFixed(1) : 'Limit');
    toggleClass(c.master.gr, 'on', !!red);
    c.cost = performance.now() - started;
    if (now - c.stateAt > 500) update(c);
  }
  function syncFaderDesk(c, master) {
    let desk = c.faderDesk;
    if (!desk || !desk.root.isConnected) {
      const console = document.querySelector('.bc-transition-console') || document.querySelector('#broadcastCrossfader');
      if (!console) return;
      const root = el('div', 'tf-desk', console);
      const masterKey = el('button', 'tf-master-key', root);
      masterKey.type = 'button';
      el('span', 'tf-key-label', masterKey, 'Master');
      const reading = el('b', '', masterKey);
      const channels = el('button', 'tf-channels', root, 'Channels');
      channels.type = 'button';
      channels.title = 'Open channel strips in the Audio console';
      channels.addEventListener('click', () => openPanel(c, channels));
      const panel = el('section', 'tf-master-pop', root);
      panel.id = 'tf-programme-master';
      panel.popover = 'auto';
      panel.setAttribute('aria-label', 'Programme master');
      masterKey.popoverTargetElement = panel;
      const head = el('header', '', panel);
      el('strong', '', head, 'Programme master');
      const close = el('button', 'tf-dismiss', head, '×');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close Programme master');
      close.addEventListener('click', () => panel.hidePopover());
      const label = el('label', 'tf-gain-label', panel, 'Output gain');
      const gain = el('input', 'tf-master-gain', panel);
      gain.type = 'range'; gain.min = '-60'; gain.max = '10'; gain.step = '0.1';
      gain.id = 'tf-master-gain'; label.htmlFor = gain.id;
      const value = el('output', '', label);
      const limits = el('div', 'tf-scale', panel);
      for (const mark of ['−∞','−50','−40','−30','−20','−10','0','+10 dB']) el('span','',limits,mark);
      const limiter = el('button', 'tf-limit', panel, 'Limiter');
      limiter.type = 'button';
      gain.addEventListener('input', () => { c.studio.setAudioMaster({fader: gain.valueAsNumber}); afterEdit(c); });
      limiter.addEventListener('click', () => { c.studio.setAudioMaster({limit: !c.studio.audioMasterSettings().limit}); afterEdit(c); });
      panel.addEventListener('toggle', () => { if (panel.matches(':popover-open')) { update(c); gain.focus(); } });
      desk = c.faderDesk = {root, masterKey, reading, gain, value, limiter};
    }
    const db = master.fader <= -60 ? '−∞' : (master.fader > 0 ? '+' : '') + master.fader.toFixed(1);
    setText(desk.reading, db + ' dB');
    setText(desk.value, db + ' dB');
    desk.masterKey.setAttribute('aria-label', 'Programme master, ' + db + ' dB');
    if (desk.gain.valueAsNumber !== master.fader) desk.gain.value = String(master.fader);
    desk.gain.setAttribute('aria-valuetext', db + ' dB');
    desk.limiter.setAttribute('aria-pressed', String(master.limit));
  }


  function update(c) {
    if (!c.area) {   // Broadcast's panels may move the box into its own panel after the first draw
      const area = c.box.closest('.ol-broadcast-audio');
      if (area) {
        c.area = area;
        if (typeof ResizeObserver === 'function') { c.sizer = new ResizeObserver(() => { fit(c); wake(c); }); c.sizer.observe(area.parentElement || area); }
      }
    }
    let state = null;
    try { state = c.studio.audioConsoleState(c.ctx && c.ctx.controlSceneId || null); } catch (_) { state = null; }
    if (!state) return false;
    c.state = state; c.stateAt = performance.now();
    const ids = new Set(state.channels.map(ch => ch.id));
    for (const [id, strip] of c.map) if (!ids.has(id)) { strip.el.remove(); c.map.delete(id); }
    let before = c.strips.firstChild;
    for (const ch of state.channels) {
      let strip = c.map.get(ch.id);
      if (!strip) { strip = buildStrip(c, ch); c.map.set(ch.id, strip); }
      if (strip.el === before) before = before.nextSibling;
      else c.strips.insertBefore(strip.el, before);
      fillStrip(c, strip, ch, state);
    }
    fillMaster(c, state);
    syncFaderDesk(c, state.master);
    const n = state.channels.length, air = state.channels.filter(ch => ch.onAir).length;
    const summaryText = n + ' channel' + (n === 1 ? '' : 's') + ' · ' + air + ' on air' + (state.listen.count ? ' · listening' : '');
    const scope = c.ctx && c.ctx.scope;
    if (scope) setText(scope, summaryText);
    c.root.hidden = !n;
    c.empty.hidden = !!n || !c.area;
    if (c.area) {
      // In its own panel the console stays open and visible, with a short note when nothing has sound yet.
      if (c.details) { if (c.details.hidden) c.details.hidden = false; if (!c.details.open) c.details.open = true; }
      fit(c);
      const bar = launcher(c);
      if (bar) {
        const hide = !n || onScreen(c.box);
        if (bar.hidden !== hide) bar.hidden = hide;
        if (!hide) setText(c.launchText, 'Audio console · ' + summaryText);
      }
    } else if (c.details) c.details.hidden = !n;   // same rule as Broadcast's own render
    wake(c);
    if (c.open && state.metering === false) { try { c.studio.setChannelMetering(true); } catch (_) {} }   // meters belong to a shown console
    return c.area ? true : n > 0;
  }
  function create(box, studio) {
    box.textContent = '';
    box.classList.add('sac-host');
    const root = el('div', 'sac', box);
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Audio console');
    const labels = el('div', 'sac-labels', root);
    labels.setAttribute('aria-hidden', 'true');
    ['', 'Input', 'Scene', 'dB', '', 'Pan', '', ''].forEach(text => el('span', '', labels, text));
    const strips = el('div', 'sac-strips', root);
    const c = { box, root, strips, studio, ctx: null, map: new Map(), master: null, raf: 0, last: 0, stateAt: 0, open: false,
      offTimer: 0, state: null, details: box.closest('details'), cost: 0, meterHeight: 0, area: null,
      launch: null, launchText: null, faderH: 0, sizer: null };
    c.master = buildMaster(c, root);
    c.empty = el('p', 'sac-empty', box, 'No sources with sound yet. Add a camera with a microphone, a microphone or a video with sound: each one gets a channel here.');
    c.empty.hidden = true;
    if (c.details) c.details.addEventListener('toggle', () => { c.meterHeight = 0; update(c); });
    const summary = c.details && c.details.querySelector(':scope > summary');
    if (summary) summary.addEventListener('click', e => { if (c.area) e.preventDefault(); });   // its own panel stays open
    document.addEventListener('visibilitychange', () => wake(c));
    /* Sources with sound can arrive without a Broadcast redraw (a guest, a playlist, another tool): while the console's
       own loop is not running, look again every 2 s so it appears, counts and tallies by itself. */
    c.watch = setInterval(() => {
      if (!c.box.isConnected) { clearInterval(c.watch); return; }
      if (document.visibilityState === 'visible' && !c.raf) update(c);
    }, 2000);
    window.addEventListener('pagehide', () => { try { studio.setChannelMetering(false); } catch (_) {} });
    return c;
  }
  function render(box, ctx) {
    const studio = ctx && ctx.studio;
    if (!box || !studio || typeof studio.audioConsoleState !== 'function') return false;
    let c = box.__showaveAudioConsole;
    if (!c || c.studio !== studio) { c = create(box, studio); box.__showaveAudioConsole = c; }
    c.ctx = ctx;
    return update(c);
  }
  /* For checks: the last frame's cost in ms and whether meters run. */
  function probe(box) { const c = box && box.__showaveAudioConsole; return c ? { cost: c.cost, running: !!c.raf, open: c.open, strips: c.map.size } : null; }
  window.ShowaveAudioConsole = Object.freeze({ render, probe, version: 1 });
})();
