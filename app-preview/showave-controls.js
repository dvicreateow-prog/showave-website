/* SHOWAVE controls (showave-controls-2026-11-30): one family of knobs, faders, LED meters, keys, lamps, tiles and
   readouts that every SHOWAVE console builds from. Each control behaves like its counterpart on a broadcast audio
   desk: knobs and faders move by dragging (a click never jumps them; Shift drags fine), arrow keys step, Page keys
   take big steps, Home gives the default, End the minimum, a double-click gives the default, and every value can be
   typed into its readout. Nothing here makes sound or knows an app: the caller passes what to read and write.
   Meters and caps move by transform or one CSS variable; meter text for screen readers changes at most twice a
   second. ShowaveControls.loop() is one shared timer of about 30 a second that stops while the page is hidden. */
(function () {
  'use strict';
  if (window.ShowaveControls) return;
  const FLOOR = -60, MINUS = '−', INF = '∞';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const round = (v, step) => Number((Math.round(v / step) * step).toFixed(6));

  /* A scale maps a value to a position on a fader or meter: 0 = top, 1 = bottom. Points run from the top value
     down; between them the mapping is linear. */
  function scale(points) {
    const top = points[0][0], bottom = points[points.length - 1][0];
    return {
      top, bottom, points,
      pos(v) {
        if (!(v > bottom)) return 1;
        if (v >= top) return 0;
        for (let i = 0; i < points.length - 1; i++) {
          const [a, pa] = points[i], [b, pb] = points[i + 1];
          if (v <= a && v >= b) return pa + (pb - pa) * (a - v) / (a - b);
        }
        return 1;
      },
      at(p) {
        if (p >= .997) return bottom;
        if (p <= 0) return top;
        for (let i = 0; i < points.length - 1; i++) {
          const [a, pa] = points[i], [b, pb] = points[i + 1];
          if (p >= pa && p <= pb) return a - (a - b) * (p - pa) / (pb - pa);
        }
        return bottom;
      }
    };
  }
  const scales = Object.freeze({
    /* 0 dB at the top (a level that cannot boost, such as Resolume's Audio Volume) */
    dbTop0: scale([[0, 0], [-10, .25], [-20, .45], [-30, .62], [-40, .76], [-50, .88], [FLOOR, 1]]),
    /* +10 dB at the top (a channel fader with headroom) */
    dbTop10: scale([[10, 0], [0, .16], [-10, .34], [-20, .5], [-30, .64], [-40, .76], [-50, .88], [FLOOR, 1]]),
    percent: scale([[100, 0], [0, 1]])
  });

  const signed = (v, digits) => (v > 0 ? '+' : v < 0 ? MINUS : '') + Math.abs(v).toFixed(digits);
  function fmtDb(db, digits) {
    digits = digits == null ? 2 : digits;
    if (!(db > FLOOR)) return MINUS + INF;
    return signed(Math.abs(db) < Math.pow(10, -digits) / 2 ? 0 : db, digits);
  }
  const fmtPan = p => Math.abs(p) < .005 ? 'C' : (p < 0 ? 'L ' : 'R ') + Math.round(Math.abs(p) * 100);
  const spokenDb = db => !(db > FLOOR) ? 'minus infinity, off' : (db < 0 ? 'minus ' : db > 0 ? 'plus ' : '') + Math.abs(db).toFixed(1) + ' decibels';
  const spokenPan = p => Math.abs(p) < .005 ? 'centre' : Math.round(Math.abs(p) * 100) + ' percent ' + (p < 0 ? 'left' : 'right');
  function parseDb(text) {
    const t = String(text == null ? '' : text).trim().toLowerCase().replace(/−/g, '-').replace(/\s*db$/, '').trim();
    if (/^(-?inf(inity)?|-?∞|off)$/.test(t)) return FLOOR;
    if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
  }
  function parsePan(text) {
    const t = String(text == null ? '' : text).trim().toLowerCase();
    if (t === 'c' || t === 'centre' || t === 'center' || t === '0') return 0;
    const m = /^([lr])\s*(\d+(\.\d+)?)$/.exec(t) || /^(-|\+)?(\d+(\.\d+)?)$/.exec(t);
    if (!m) return null;
    const amount = clamp(Number(m[2]) / 100, 0, 1);
    return (m[1] === 'l' || m[1] === '-') ? -amount : amount;
  }

  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const ICONS = Object.freeze({
    headphones: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 9V7a5 5 0 0 1 10 0v2M3 8H2v5h3V8Zm10 0h1v5h-3V8Z"/></svg>',
    speaker: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l3-3v10l-3-3H2z"/><path d="M10.5 5.5c1.2 1.4 1.2 3.6 0 5"/></svg>',
    delay: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h9M8 5l3 3-3 3M13 3v10"/></svg>'
  });
  function arcPath(r, a0, a1) {
    const pt = a => [(20 + r * Math.sin(a * Math.PI / 180)).toFixed(2), (20 - r * Math.cos(a * Math.PI / 180)).toFixed(2)];
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    return 'M' + x0 + ' ' + y0 + 'A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + x1 + ' ' + y1;
  }
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const setAttr = (node, name, value) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };

  /* A readout: shows the value, takes a typed one (Enter or leaving it), Escape puts the shown value back. */
  function readout(o) {
    const input = el('input', 'swc-readout swc-root');
    input.type = 'text'; input.inputMode = 'decimal'; input.spellcheck = false; input.autocomplete = 'off';
    if (o.width) input.style.setProperty('--swc-readout-w', o.width + 'px');
    const r = { el: input, editing: false, shown: '' };
    r.show = text => { r.shown = text; if (!r.editing && input.value !== text) input.value = text; };
    const typed = () => {
      r.editing = false;
      const v = o.parse(input.value);
      if (v == null || !Number.isFinite(v)) { input.setAttribute('aria-invalid', 'true'); input.value = r.shown; return; }
      input.removeAttribute('aria-invalid');
      o.commit(v);
      input.value = r.shown;
    };
    input.addEventListener('focus', () => { r.editing = true; input.select(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); typed(); input.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); r.editing = false; input.removeAttribute('aria-invalid'); input.value = r.shown; input.blur(); }
    });
    input.addEventListener('blur', () => { if (r.editing) typed(); });
    return r;
  }

  /* Shared pointer and key handling for knobs and faders. f(value) gives the position 0..1 (1 = maximum), v(pos)
     the value; drag(dy) turns pixels into a change of position. */
  function gestures(target, ctl, o, pixels) {
    let drag = null;
    target.addEventListener('pointerdown', e => {
      if (e.button !== 0 || ctl.disabled) return;
      if (e.target && e.target.closest && e.target.closest('.swc-readout')) return;
      e.preventDefault();
      (ctl.focusNode || target).focus({ preventScroll: true });
      drag = { y: e.clientY, f: o.f(ctl.value), id: e.pointerId, moved: false };
      try { target.setPointerCapture(e.pointerId); } catch (_) { /* not capturable */ }
    });
    target.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = drag.y - e.clientY;
      if (!drag.moved) { if (Math.abs(dy) < 2) return; drag.moved = true; if (o.onStart) o.onStart(); ctl.dragging = true; }
      const f = clamp(drag.f + dy * (e.shiftKey ? .25 : 1) / pixels(), 0, 1);
      ctl.commit(o.v(f), 'drag');
    });
    const end = e => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      const moved = drag.moved; drag = null; ctl.dragging = false;
      if (moved && o.onEnd) o.onEnd();
    };
    target.addEventListener('pointerup', end); target.addEventListener('pointercancel', end); target.addEventListener('lostpointercapture', end);
    target.addEventListener('dblclick', e => { if (ctl.disabled) return; if (e.target && e.target.closest && e.target.closest('.swc-readout')) return; ctl.commit(o.def, 'reset'); });
    (ctl.focusNode || target).addEventListener('keydown', e => {
      if (ctl.disabled) return;
      const next = o.key(e.key, ctl.value, e.shiftKey);
      if (next == null) return;
      e.preventDefault();
      ctl.commit(next, 'key');
    });
  }

  /* A rotary control (role slider). Options: label, min, max, def, step, big, value, bipolar (the ring starts from
     the middle), size (px), legends [left, right], fmt, parse, spoken, toF / fromF (value <-> 0..1 travel),
     onChange(value, how), onStart(), onEnd(). */
  function knob(o) {
    o = Object.assign({ min: 0, max: 1, def: 0, step: .01, big: .1, size: 38, bipolar: false, readout: true,
      fmt: v => v.toFixed(2), parse: Number, spoken: null }, o);
    const toF = o.toF || (v => (v - o.min) / (o.max - o.min)), fromF = o.fromF || (f => o.min + f * (o.max - o.min));
    const wrap = el('div', 'swc-knob-wrap swc-root');
    const dial = el('div', 'swc-knob', wrap);
    dial.style.setProperty('--swc-knob', o.size + 'px');
    dial.tabIndex = 0;
    dial.setAttribute('role', 'slider');
    dial.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path class="swc-ring-bg"/><path class="swc-ring"/></svg>' +
      '<i class="swc-knob-skirt"></i><i class="swc-knob-cap"></i><i class="swc-knob-ptr"></i>';
    const [bg, ring] = dial.firstChild.children, ptr = dial.lastChild;
    bg.setAttribute('d', arcPath(18, -135, 135));
    if (o.legends) { const l = el('div', 'swc-legend', wrap); el('span', '', l, o.legends[0]); el('span', '', l, o.legends[1]); }
    const k = { el: wrap, dial, focusNode: dial, value: NaN, disabled: false, dragging: false, label: '' };
    if (o.readout) {
      k.readout = readout({ width: o.readoutWidth, parse: o.parse, commit: v => k.commit(v, 'type') });
      wrap.appendChild(k.readout.el);
    }
    let shownF = -1;
    k.set = v => {
      if (!Number.isFinite(v)) v = o.min;
      v = clamp(v, o.min, o.max);
      k.value = v;
      const f = clamp(toF(v), 0, 1);
      if (Math.abs(f - shownF) > .0005) {
        shownF = f;
        const a = -135 + 270 * f, z = o.bipolar ? 0 : -135, lo = Math.min(z, a), hi = Math.max(z, a);
        ring.setAttribute('d', hi - lo > .5 ? arcPath(18, lo, hi) : '');
        ptr.style.transform = 'rotate(' + (a - 180).toFixed(2) + 'deg)';
      }
      const text = o.fmt(v);
      setAttr(dial, 'aria-valuenow', String(Number(v.toFixed(3))));
      setAttr(dial, 'aria-valuetext', o.spoken ? o.spoken(v) : text);
      if (k.readout) k.readout.show(text);
    };
    k.commit = (v, how) => {
      if (k.disabled || !Number.isFinite(v)) return;
      v = clamp(how === 'type' ? v : round(v, o.step), o.min, o.max);
      if (v === k.value) { if (k.readout) k.readout.show(o.fmt(v)); return; }
      k.set(v);
      if (o.onChange) o.onChange(v, how);
    };
    k.setDisabled = on => { k.disabled = !!on; setAttr(dial, 'aria-disabled', on ? 'true' : 'false'); dial.tabIndex = on ? -1 : 0; if (k.readout) k.readout.el.disabled = !!on; };
    k.setLabel = text => {
      if (k.label === text) return; k.label = text;
      dial.setAttribute('aria-label', text);
      if (k.readout) k.readout.el.setAttribute('aria-label', text + ', type a value');
    };
    setAttr(dial, 'aria-valuemin', String(o.min)); setAttr(dial, 'aria-valuemax', String(o.max));
    gestures(dial, k, {
      f: v => clamp(toF(v), 0, 1), v: f => fromF(f), def: o.def, onStart: o.onStart, onEnd: o.onEnd,
      key: (key, v, shift) => {
        const step = shift ? o.step / 5 : o.step;
        if (key === 'ArrowUp' || key === 'ArrowRight') return v + step;
        if (key === 'ArrowDown' || key === 'ArrowLeft') return v - step;
        if (key === 'PageUp') return v + o.big;
        if (key === 'PageDown') return v - o.big;
        if (key === 'Home') return o.def;
        if (key === 'End') return o.min;
        return null;
      }
    }, () => 160);
    if (o.label) k.setLabel(o.label);
    k.set(o.value != null ? o.value : o.def);
    return k;
  }

  /* A meter of one or more lanes on a scale (dB). set([{db, hold}, ...]) draws the bar to db and a hold line at
     hold; null for a lane draws nothing; none(true) marks "no level" (nothing measures this source). */
  function meter(o) {
    o = Object.assign({ lanes: 2, scale: scales.dbTop0, label: 'Level', green: -20, amber: -9 }, o);
    const sc = o.scale;
    const box = el('div', 'swc-meter swc-root');
    box.setAttribute('role', 'meter');
    box.setAttribute('aria-label', o.label);
    box.setAttribute('aria-valuemin', String(FLOOR));
    box.setAttribute('aria-valuemax', String(sc.top));
    box.style.setProperty('--swc-z1', ((1 - sc.pos(o.green)) * 100).toFixed(2) + '%');
    box.style.setProperty('--swc-z2', ((1 - sc.pos(o.amber)) * 100).toFixed(2) + '%');
    const lanes = [];
    for (let i = 0; i < o.lanes; i++) {
      const lane = el('div', 'swc-lane', box);
      el('i', 'swc-lane-zones', lane);
      lanes.push({ cover: el('i', 'swc-lane-cover', lane), peak: el('i', 'swc-lane-peak', lane), lit: -1, hold: -2 });
    }
    const m = { el: box, lanes, height: 0, said: '', saidAt: 0, isNone: false };
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { m.height = box.clientHeight; lanes.forEach(l => { l.hold = -2; }); }).observe(box);
    m.none = on => { on = !!on; if (on !== m.isNone) { m.isNone = on; box.classList.toggle('is-none', on); setAttr(box, 'aria-valuetext', on ? 'No level' : ''); } };
    m.set = (readings, now) => {
      if (m.isNone) return;
      if (!m.height) m.height = box.clientHeight;
      let loudest = -Infinity;
      lanes.forEach((lane, i) => {
        const r = readings && readings[i];
        const db = r && Number.isFinite(r.db) ? r.db : -Infinity, hold = r && Number.isFinite(r.hold) ? r.hold : -Infinity;
        loudest = Math.max(loudest, db);
        const lit = db > FLOOR ? 1 - sc.pos(db) : 0;
        if (Math.abs(lit - lane.lit) > .003) { lane.lit = lit; lane.cover.style.transform = 'translateY(' + (-lit * 100).toFixed(2) + '%)'; }
        const h = hold > FLOOR ? 1 - sc.pos(hold) : -1;
        if (Math.abs(h - lane.hold) > .003) {
          lane.hold = h;
          if (h < 0) lane.peak.style.opacity = '0';
          else { lane.peak.style.opacity = '1'; lane.peak.style.transform = 'translateY(' + (-h * Math.max(0, m.height - 2)).toFixed(1) + 'px)'; }
        }
      });
      const t = now || performance.now();
      if (t - m.saidAt > 500) {
        m.saidAt = t;
        const said = loudest > FLOOR ? String(Math.round(loudest)) : String(FLOOR);
        if (said !== m.said) { m.said = said; box.setAttribute('aria-valuenow', said); box.setAttribute('aria-valuetext', loudest > FLOOR ? 'Peak ' + spokenDb(Math.round(loudest)) + ' full scale' : 'No signal'); }
      }
    };
    return m;
  }

  /* A fader (role slider) with optional meters beside it and a readout to place under it. Options: label, scale,
     def, step, big, value, marks [[value, text]], meter (number of lanes, 0 for none), detent (a value the fader
     rests on when dragged near it), onChange(value, how), onStart(), onEnd(). */
  function fader(o) {
    o = Object.assign({ scale: scales.dbTop0, def: 0, step: .5, big: 6, marks: null, meter: 2, detent: 0, fine: .1,
      fmt: v => fmtDb(v), parse: parseDb, spoken: spokenDb, label: 'Level' }, o);
    const sc = o.scale, min = sc.bottom, max = sc.top;
    const marks = o.marks || (max > 0 ? [[10, '+10'], [0, '0'], [-10, '10'], [-20, '20'], [-30, '30'], [-50, '50']] : [[0, '0'], [-10, '10'], [-20, '20'], [-30, '30'], [-50, '50']]);
    const root = el('div', 'swc-fader swc-root');
    root.setAttribute('role', 'group');
    el('i', 'swc-fader-slot', root);
    for (const [v, text] of marks) {
      const p = sc.pos(v), top = 'calc(var(--swc-in) + (100% - 2 * var(--swc-in)) * ' + p.toFixed(4) + ')';
      el('i', 'swc-fader-tick', root).style.top = top;
      el('span', 'swc-fader-mark', root, text).style.top = top;
    }
    const cap = el('div', 'swc-fader-cap', root);
    cap.tabIndex = 0;
    cap.setAttribute('role', 'slider');
    cap.setAttribute('aria-valuemin', String(min));
    cap.setAttribute('aria-valuemax', String(max));
    const f = { el: root, cap, focusNode: cap, value: NaN, disabled: false, dragging: false, label: '' };
    if (o.meter) { f.meter = meter({ lanes: o.meter, scale: sc, label: o.meterLabel || 'Level' }); root.appendChild(f.meter.el); if (o.meter === 2) el('span', 'swc-meter-legend', root, 'LR'); }
    f.readout = readout({ width: o.readoutWidth, parse: o.parse, commit: v => f.commit(v, 'type') });
    let shownP = -1;
    f.set = v => {
      if (!Number.isFinite(v)) v = min;
      v = clamp(v, min, max);
      f.value = v;
      const p = sc.pos(v);
      if (Math.abs(p - shownP) > .0002) { shownP = p; root.style.setProperty('--swc-p', p.toFixed(4)); }
      setAttr(cap, 'aria-valuenow', String(v > min ? Number(v.toFixed(2)) : min));
      setAttr(cap, 'aria-valuetext', o.spoken(v));
      f.readout.show(o.fmt(v));
    };
    f.commit = (v, how) => {
      if (f.disabled || !Number.isFinite(v)) return;
      if (how === 'drag') {
        v = v <= min + .25 ? min : round(v, o.fine);
        if (o.detent != null && Math.abs(v - o.detent) < .6 && Math.abs(f.value - o.detent) >= .6) v = o.detent;
      } else if (how === 'key') v = v <= min ? min : round(v, o.fine);
      v = clamp(v, min, max);
      if (v === f.value) { f.readout.show(o.fmt(v)); return; }
      f.set(v);
      if (o.onChange) o.onChange(v, how);
    };
    f.setDisabled = on => { f.disabled = !!on; setAttr(root, 'aria-disabled', on ? 'true' : 'false'); cap.tabIndex = on ? -1 : 0; f.readout.el.disabled = !!on; };
    f.setLabel = text => {
      if (f.label === text) return; f.label = text;
      root.setAttribute('aria-label', text);
      cap.setAttribute('aria-label', text + ' level');
      f.readout.el.setAttribute('aria-label', text + ' level in dB, type a value');
      if (f.meter) f.meter.el.setAttribute('aria-label', text + ' meter');
    };
    gestures(root, f, {
      f: v => 1 - sc.pos(v), v: q => sc.at(1 - q), def: o.def, onStart: o.onStart, onEnd: o.onEnd,
      key: (key, v, shift) => {
        const step = shift ? o.fine : o.step, cur = v > min ? v : null;
        if (key === 'ArrowUp' || key === 'ArrowRight') return cur == null ? -50 : cur + step;
        if (key === 'ArrowDown' || key === 'ArrowLeft') return cur == null ? min : cur - step;
        if (key === 'PageUp') return cur == null ? -50 : cur + o.big;
        if (key === 'PageDown') return cur == null ? min : cur - o.big;
        if (key === 'Home') return o.def;
        if (key === 'End') return min;
        return null;
      }
    }, () => Math.max(40, root.clientHeight - 12));
    f.setLabel(o.label);
    f.set(o.value != null ? o.value : o.def);
    return f;
  }

  /* A key. Toggle keys report aria-pressed; momentary keys (held) call onPress(true) on press and onPress(false)
     on release, by pointer or by Space / Enter. variant: 'cue' (listen), 'red' (warning); otherwise the accent. */
  function key(o) {
    o = Object.assign({ toggle: true, momentary: false }, o);
    const b = el('button', 'swc-key swc-root' + (o.variant ? ' is-' + o.variant : '') + (o.round ? ' swc-listen' : ''));
    b.type = 'button';
    if (o.html) b.innerHTML = o.html; else if (o.text != null) b.textContent = o.text;
    if (o.label) b.setAttribute('aria-label', o.label);
    if (o.title) b.title = o.title;
    const k = { el: b, pressed: false };
    k.set = on => { k.pressed = !!on; if (o.toggle && !o.momentary) setAttr(b, 'aria-pressed', on ? 'true' : 'false'); };
    k.setDisabled = on => { b.disabled = !!on; };
    k.setTitle = text => { if (b.title !== text) b.title = text; };
    k.setLabel = text => setAttr(b, 'aria-label', text);
    if (o.momentary) {
      let held = false;
      const down = () => { if (held || b.disabled) return; held = true; b.classList.add('is-held'); if (o.onPress) o.onPress(true); };
      const up = () => { if (!held) return; held = false; b.classList.remove('is-held'); if (o.onPress) o.onPress(false); };
      b.addEventListener('pointerdown', e => { if (e.button === 0) { e.preventDefault(); b.focus({ preventScroll: true }); try { b.setPointerCapture(e.pointerId); } catch (_) { /* fine */ } down(); } });
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(); } });
      b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); } });
      b.addEventListener('blur', up);
    } else b.addEventListener('click', e => { if (o.onPress) o.onPress(!k.pressed, e); });
    k.set(!!o.pressed);
    return k;
  }
  function pair(a, b) { const w = el('span', 'swc-pair swc-root'); w.append(a.el, b.el); return w; }
  function listen(o) { return key(Object.assign({ html: ICONS.headphones, variant: 'cue', round: true }, o)); }

  function lamp(o) {
    o = o || {};
    const i = el('i', 'swc-lamp swc-root');
    if (o.width) i.style.setProperty('--swc-lamp-w', o.width + 'px');
    i.setAttribute('aria-hidden', 'true');
    const l = { el: i, state: '' };
    l.set = state => { state = state || ''; if (state === l.state) return; if (l.state) i.classList.remove('is-' + l.state); l.state = state; if (state) i.classList.add('is-' + state); };
    l.set(o.state);
    return l;
  }
  function over(o) {
    const s = el('span', 'swc-over swc-root', null, (o && o.text) || 'Over');
    const v = { el: s, on: false };
    v.set = on => { on = !!on; if (on !== v.on) { v.on = on; s.classList.toggle('is-on', on); } };
    return v;
  }
  function card(cls) { return el('div', 'swc-card swc-root' + (cls ? ' ' + cls : '')); }

  /* A tile that shows a curve and opens its editor. eq([low, mid, high] in dB, on) draws a three-band response on a
     20 Hz - 20 kHz log scale; text() shows a short word instead; add() offers to add the processor. */
  const xOf = hz => Math.log10(hz / 20) / 3;
  function eqResponse(x, g) {
    const low = 1 / (1 + Math.exp((x - xOf(180)) / .045)), high = 1 / (1 + Math.exp(-(x - xOf(5000)) / .045));
    const bell = Math.exp(-Math.pow((x - xOf(1000)) / .085, 2));
    return g[0] * low + g[1] * bell + g[2] * high;
  }
  function tile(o) {
    o = Object.assign({ label: 'EQ', width: 38, height: 24 }, o);
    const b = el('button', 'swc-tile swc-root');
    b.type = 'button';
    b.style.setProperty('--swc-tile-w', o.width + 'px');
    b.style.setProperty('--swc-tile-h', o.height + 'px');
    if (o.title) b.title = o.title;
    if (o.ariaLabel) b.setAttribute('aria-label', o.ariaLabel);
    const label = el('span', 'swc-tile-label', b, o.label);
    b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 40 24" preserveAspectRatio="none" aria-hidden="true"><path class="swc-curve"/></svg>');
    const curve = b.querySelector('.swc-curve');
    const words = el('span', 'swc-tile-text', b);
    const addWords = el('span', 'swc-tile-add', b);
    addWords.hidden = true;
    const t = { el: b, sig: '' };
    const shape = (kind, text, on) => {
      b.classList.toggle('is-add', kind === 'add');
      b.classList.toggle('is-off', kind !== 'add' && !on);
      label.hidden = kind === 'add';
      addWords.hidden = kind !== 'add';
      setText(addWords, kind === 'add' ? text : '');
      setText(words, kind === 'text' ? text : '');
      if (kind !== 'eq') curve.setAttribute('d', '');
    };
    t.eq = (gains, on) => {
      const sig = 'eq|' + gains.map(v => v.toFixed(2)).join(',') + '|' + (on ? 1 : 0);
      if (sig === t.sig) return; t.sig = sig;
      shape('eq', '', on);
      let d = '';
      for (let i = 0; i <= 40; i++) { const x = i / 40, y = 12 - eqResponse(x, gains) * .75; d += (i ? 'L' : 'M') + (x * 40).toFixed(2) + ' ' + clamp(y, 1.5, 22.5).toFixed(2); }
      curve.setAttribute('d', d);
    };
    t.flat = () => t.eq([0, 0, 0], false);
    t.text = (text, on) => {
      const sig = 'text|' + text + '|' + (on ? 1 : 0);
      if (sig === t.sig) return; t.sig = sig;
      shape('text', text, on);
    };
    t.add = text => {
      const sig = 'add|' + text;
      if (sig === t.sig) return; t.sig = sig;
      shape('add', text, false);
    };
    t.setDisabled = on => { b.disabled = !!on; };
    t.setLabel = text => setAttr(b, 'aria-label', text);
    b.addEventListener('click', e => { if (o.onPress) o.onPress(e); });
    return t;
  }

  /* A delay field in milliseconds (typed, arrows step 1 ms, Page keys 10 ms). */
  function delay(o) {
    o = Object.assign({ min: 0, max: 500, value: 0, label: 'Delay' }, o);
    const w = el('div', 'swc-delay swc-root');
    w.innerHTML = ICONS.delay;
    const d = { el: w, value: o.value };
    d.readout = readout({ width: 46, parse: t => { const v = parseFloat(String(t).replace(/ms$/i, '')); return Number.isFinite(v) ? v : null; }, commit: v => d.commit(v) });
    w.appendChild(d.readout.el);
    d.readout.el.setAttribute('aria-label', o.label + ' in milliseconds');
    d.set = v => { d.value = clamp(Math.round(v), o.min, o.max); d.readout.show(d.value + ' ms'); };
    d.commit = v => { const before = d.value; d.set(v); if (d.value !== before && o.onChange) o.onChange(d.value); };
    d.readout.el.addEventListener('keydown', e => {
      const step = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : e.key === 'PageUp' ? 10 : e.key === 'PageDown' ? -10 : 0;
      if (step) { e.preventDefault(); d.commit(d.value + step); d.readout.el.select(); }
    });
    d.set(o.value);
    return d;
  }

  /* A small editor opened from a control: closes on Escape, on a press outside it, or with close(). */
  function popover(anchor, o) {
    o = o || {};
    const pop = el('div', 'swc-pop swc-root');
    pop.setAttribute('role', 'dialog');
    if (o.label) pop.setAttribute('aria-label', o.label);
    const head = el('div', 'swc-pop-head', pop);
    el('span', '', head, o.title || '');
    const body = el('div', 'swc-pop-body', pop);
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = clamp(r.left + r.width / 2 - w / 2, 4, window.innerWidth - w - 4) + 'px';
    pop.style.top = (r.bottom + 6 + h > window.innerHeight - 4 ? Math.max(4, r.top - h - 6) : r.bottom + 6) + 'px';
    const p = { el: pop, head, body, closed: false };
    const outside = e => { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) p.close(); };
    const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); p.close(); try { anchor.focus({ preventScroll: true }); } catch (_) { /* gone */ } } };
    p.place = () => {
      const a = anchor.getBoundingClientRect(), ww = pop.offsetWidth, hh = pop.offsetHeight;
      pop.style.left = clamp(a.left + a.width / 2 - ww / 2, 4, window.innerWidth - ww - 4) + 'px';
      pop.style.top = (a.bottom + 6 + hh > window.innerHeight - 4 ? Math.max(4, a.top - hh - 6) : a.bottom + 6) + 'px';
    };
    p.close = () => {
      if (p.closed) return; p.closed = true;
      document.removeEventListener('pointerdown', outside, true); pop.removeEventListener('keydown', esc, true);
      pop.remove(); if (o.onClose) o.onClose();
    };
    setTimeout(() => { if (!p.closed) document.addEventListener('pointerdown', outside, true); }, 0);
    pop.addEventListener('keydown', esc, true);
    return p;
  }

  /* One shared timer for meters: about 30 a second, only while the page is visible and someone listens. */
  const loopFns = new Set();
  let raf = 0, last = 0;
  function tick(now) {
    raf = 0;
    if (document.visibilityState !== 'visible' || !loopFns.size) return;
    if (now - last >= 32) { last = now; for (const fn of loopFns) { try { fn(now); } catch (e) { console.error('ShowaveControls loop', e); } } }
    raf = requestAnimationFrame(tick);
  }
  function wake() { if (!raf && loopFns.size && document.visibilityState === 'visible') raf = requestAnimationFrame(tick); }
  document.addEventListener('visibilitychange', wake);
  function loop(fn) { loopFns.add(fn); wake(); return () => { loopFns.delete(fn); }; }

  window.ShowaveControls = Object.freeze({
    version: 1, FLOOR, scale, scales, fmtDb, fmtPan, spokenDb, spokenPan, parseDb, parsePan, icons: ICONS,
    knob, fader, meter, readout, key, pair, listen, lamp, over, card, tile, delay, popover, loop
  });
})();
