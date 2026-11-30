/* SHOWAVE Parameter Bank (pro-shells-2026-11-15)
   -----------------------------------------------------------------------------------------------------------------
   Eight encoders for the selected object's parameters, as on a production desk: the Show, the selected Layer or the
   selected Clip. Page 1 holds the parameters an operator reaches for first; the next pages hold every other
   parameter the engine has for that object, and a Layer's Quick Controls dials get a page of their own under the names
   the user gave them. On/off parameters are latching keys with an LED. It is an optional panel type
   ('parameter-bank') in the Show's area manager (View > Panels > Add, or any panel's type menu), never a default.

   Every change goes through ArenaEngine exactly as SHOWAVE's own controls do: a drag is one gesture
   (beginParamGesture, applyNormalised with noUndo while moving, endParamGesture), so one drag is one undo step; keys
   and the wheel step the value; double-click or Delete is the engine's reset(). Values shown are read back from the
   engine, so the Properties panel, OSC, MIDI or the Show itself moving a value moves the knob too. */
(function installParameterBank(global) {
  'use strict';
  if (global.OpenLiveParameterBank) return;

  const TYPE = 'parameter-bank', TITLE = 'Parameter Bank', SLOTS = 8, POLL_MS = 400, SVGNS = 'http://www.w3.org/2000/svg';
  const MAIN = {
    layer: ['master', 'video/opacity', 'audio/volume', 'audio/pan', 'transition/duration', 'video/blend', 'crossfadergroup', 'maskmode'],
    clip: ['video/opacity', 'audio/volume', 'transport/speed', 'transport/position', 'audio/pan', 'video/blend', 'transition/duration', 'transport/direction'],
    show: ['master', 'video/opacity', 'audio/volume', 'speed', 'crossfader/phase', 'tempo/bpm', 'audio/pan', 'video/blend']
  };
  const KNOB = new Set(['range', 'number', 'choice']), USABLE = new Set(['range', 'number', 'choice', 'bool']);
  const NESTED = /(^|\/)(layers|groups|columns|decks|clips|effects)\//;
  const safe = (fn, fallback) => { try { const value = fn(); return value === undefined ? fallback : value; } catch (_) { return fallback; } };
  const EN = () => global.ArenaEngine;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* ------------------------------------------------------------------------------------------------- model */
  function targetOf(kind) {
    const E = EN(); if (!E) return null;
    const sel = safe(() => E.selection, {}) || {};
    if (kind === 'show') return { kind, node: safe(() => E.comp(), null), name: 'Show' };
    const layers = safe(() => E.layers(), []) || [];
    const layer = sel.layer || layers[layers.length - 1] || null;
    if (kind === 'layer') return layer ? { kind, node: layer, name: String(safe(() => E.displayName(layer), 'Layer')) } : null;
    const clip = sel.clip || (layer && layer.playing && layer.playing.clip) || null;
    if (kind === 'clip') return clip ? { kind, node: clip, name: String(safe(() => E.val(clip.name), '') || 'Clip') } : null;
    return null;
  }
  function paramsOf(target) {
    const E = EN(); if (!E || !target || !target.node) return null;
    const all = []; safe(() => E.walkParams(target.node, p => all.push(p)));
    const base = String(target.node.home || '').replace(/\/$/, '');
    const suffix = p => { const h = String(p.home || ''); return base && h.indexOf(base + '/') === 0 ? h.slice(base.length + 1) : h.replace(/^\/composition\/?/, ''); };
    const own = all.filter(p => p && p.id != null && USABLE.has(p.type) && !p.action && !NESTED.test(suffix(p)));
    const bySuffix = new Map(own.map(p => [suffix(p), p]));
    const label = p => {
      const s = suffix(p), dial = /^dashboard\/(\d+)$/.exec(s);
      if (dial) { const named = all.find(q => q.type === 'string' && suffix(q) === s + '/name'); const text = named && String(named.value || '').trim(); return text || ('Dial ' + dial[1]); }
      return String(p.name || s.split('/').pop() || 'Parameter');
    };
    const section = p => { const parts = suffix(p).split('/'); return parts.length > 1 ? parts[0] === 'dashboard' ? 'Quick Controls' : parts[0] : ''; };
    const main = (MAIN[target.kind] || []).map(s => bySuffix.get(s)).filter(Boolean);
    const used = new Set(main);
    const dials = own.filter(p => /^dashboard\/\d+$/.test(suffix(p)));
    dials.forEach(p => used.add(p));
    const rest = own.filter(p => !used.has(p));
    const pages = [];
    if (main.length) pages.push({ name: 'Main', params: main });
    for (let i = 0; i < rest.length; i += SLOTS) pages.push({ name: 'More ' + (i / SLOTS + 1), params: rest.slice(i, i + SLOTS) });
    for (let i = 0; i < dials.length; i += SLOTS) pages.push({ name: 'Quick Controls' + (dials.length > SLOTS ? ' ' + (i / SLOTS + 1) : ''), params: dials.slice(i, i + SLOTS) });
    return { pages, label, section, suffix };
  }
  function stepOf(p) {
    if (Number.isFinite(p.step) && p.step > 0) return p.step;
    const span = (p.max - p.min) || 1;
    return span <= 2 ? span / 100 : span > 100 ? 1 : 0.1;
  }
  function format(p, suffix) {
    const v = p.value;
    if (p.type === 'bool') return v ? 'On' : 'Off';
    if (p.type === 'choice') return String(v);
    if (!Number.isFinite(v)) return String(v);
    const s = suffix || '';
    if (p.min === 0 && p.max === 1) return Math.round(v * 100) + '%';
    if (p.min === -1 && p.max === 1 && /pan$/.test(s)) return Math.abs(v) < 0.005 ? 'C' : (v < 0 ? 'L ' : 'R ') + Math.round(Math.abs(v) * 100);
    if (/speed$/.test(s)) return v.toFixed(2) + '×';
    if (/duration$|seconds$/.test(s)) return v.toFixed(1) + ' s';
    if (/bpm$/.test(s)) return v.toFixed(1);
    if (/width$|height$/.test(s)) return Math.round(v) + ' px';
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  }

  /* -------------------------------------------------------------------------------------------------- view */
  function el(doc, tag, className, text) { const n = doc.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; }
  function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }
  const ARC_START = 135, ARC_SWEEP = 270, R = 24, C = 32;
  const point = deg => { const a = deg * Math.PI / 180; return [C + R * Math.cos(a), C + R * Math.sin(a)]; };
  function arc(from, to) {
    if (Math.abs(to - from) < 0.01) return '';
    const [x1, y1] = point(Math.min(from, to)), [x2, y2] = point(Math.max(from, to)), large = Math.abs(to - from) > 180 ? 1 : 0;
    return 'M' + x1.toFixed(2) + ' ' + y1.toFixed(2) + 'A' + R + ' ' + R + ' 0 ' + large + ' 1 ' + x2.toFixed(2) + ' ' + y2.toFixed(2);
  }

  function build(host) {
    const doc = host.ownerDocument, win = doc.defaultView || global;
    const root = el(doc, 'div', 'pb'); root.setAttribute('role', 'group'); root.setAttribute('aria-label', 'Parameter Bank');
    const plate = el(doc, 'div', 'pb-plate');
    plate.append(el(doc, 'span', 'pb-legend', 'Parameter bank'));
    const targets = el(doc, 'div', 'pb-targets'); targets.setAttribute('role', 'group'); targets.setAttribute('aria-label', 'Parameters of');
    const targetButtons = {};
    [['show', 'Show'], ['layer', 'Layer'], ['clip', 'Clip']].forEach(([kind, text]) => {
      const b = el(doc, 'button', 'pb-target', text); b.type = 'button'; b.addEventListener('click', () => { kindWanted = kind; page = 0; render(true); });
      targets.append(b); targetButtons[kind] = b;
    });
    const objectName = el(doc, 'span', 'pb-object');
    const nav = el(doc, 'div', 'pb-nav');
    const prev = el(doc, 'button', 'pb-page', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', 'Previous page');
    const pageName = el(doc, 'span', 'pb-page-name'); pageName.setAttribute('aria-live', 'polite');
    const next = el(doc, 'button', 'pb-page', '›'); next.type = 'button'; next.setAttribute('aria-label', 'Next page');
    nav.append(prev, pageName, next);
    plate.append(targets, objectName, nav);
    const bank = el(doc, 'div', 'pb-bank');
    const empty = el(doc, 'div', 'pb-empty'); empty.hidden = true;
    root.append(plate, bank, empty); host.append(root);

    let kindWanted = 'layer', page = 0, model = null, target = null, key = '', alive = true, poll = 0, pending = 0, intersecting = true;
    const slots = [];
    prev.addEventListener('click', () => { if (model && page > 0) { page--; render(true); } });
    next.addEventListener('click', () => { if (model && page < model.pages.length - 1) { page++; render(true); } });

    function makeSlot(p) {
      const E = EN(), slot = el(doc, 'div', 'pb-slot');
      const kicker = el(doc, 'span', 'pb-kicker'), lcd = el(doc, 'span', 'pb-lcd');
      const record = { p, slot, kicker, lcd };
      if (p.type === 'bool') {
        slot.dataset.kind = 'latch';
        const key = el(doc, 'button', 'pb-latch'); key.type = 'button';
        const led = el(doc, 'i', 'pb-led'), state = el(doc, 'span', 'pb-latch-state');
        key.append(led, state); slot.append(kicker, lcd, key);
        key.addEventListener('click', () => { safe(() => E.setParam(p, !p.value)); update(); });
        Object.assign(record, { key, state });
      } else {
        slot.dataset.kind = 'knob';
        const knob = el(doc, 'div', 'pb-knob'); knob.tabIndex = 0; knob.setAttribute('role', 'slider');
        const svg = doc.createElementNS(SVGNS, 'svg'); svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('aria-hidden', 'true');
        const track = doc.createElementNS(SVGNS, 'path'); track.setAttribute('class', 'pb-track'); track.setAttribute('d', arc(ARC_START, ARC_START + ARC_SWEEP));
        const value = doc.createElementNS(SVGNS, 'path'); value.setAttribute('class', 'pb-arc');
        const cap = doc.createElementNS(SVGNS, 'circle'); cap.setAttribute('class', 'pb-cap'); cap.setAttribute('cx', C); cap.setAttribute('cy', C); cap.setAttribute('r', 17);
        const pointer = doc.createElementNS(SVGNS, 'line'); pointer.setAttribute('class', 'pb-pointer');
        svg.append(track, value, cap, pointer); knob.append(svg);
        const readout = el(doc, 'output', 'pb-value');
        slot.append(kicker, lcd, knob, readout);
        Object.assign(record, { knob, value, pointer, readout });
        let gesture = null, drag = null;
        knob.addEventListener('pointerdown', event => {
          if (event.button !== 0) return;
          event.preventDefault(); knob.focus({ preventScroll: true });
          drag = { id: event.pointerId, y: event.clientY, n: safe(() => E.normalised(p), 0) };
          gesture = safe(() => E.beginParamGesture(p, 'Parameter Bank: ' + record.name), null);
          try { knob.setPointerCapture(event.pointerId); } catch (_) { /* the pointer already left; the drag still works */ }
          knob.classList.add('is-turning');
        });
        knob.addEventListener('pointermove', event => {
          if (!drag || drag.id !== event.pointerId) return;
          const n = clamp(drag.n + (drag.y - event.clientY) / (event.shiftKey ? 2000 : 200), 0, 1);
          safe(() => E.applyNormalised(p, n, { noUndo: true })); update();
        });
        const finish = event => {
          if (!drag || (event && event.pointerId !== drag.id)) return;
          drag = null; knob.classList.remove('is-turning');
          if (gesture) safe(() => E.endParamGesture(gesture)); gesture = null; update();
        };
        knob.addEventListener('pointerup', finish); knob.addEventListener('pointercancel', finish); knob.addEventListener('lostpointercapture', finish);
        knob.addEventListener('dblclick', () => { safe(() => E.reset(p)); update(); });
        let wheelGesture = null, wheelTimer = 0;
        knob.addEventListener('wheel', event => {
          event.preventDefault();
          if (!wheelGesture) wheelGesture = safe(() => E.beginParamGesture(p, 'Parameter Bank: ' + record.name), null);
          nudge(p, event.deltaY < 0 ? 1 : -1, event.shiftKey, true);
          win.clearTimeout(wheelTimer);
          wheelTimer = win.setTimeout(() => { if (wheelGesture) safe(() => E.endParamGesture(wheelGesture)); wheelGesture = null; }, 400);
        }, { passive: false });
        knob.addEventListener('keydown', event => {
          const steps = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[event.key];
          if (steps != null) nudge(p, steps, event.shiftKey, false);
          else if (event.key === 'Home') safe(() => (p.type === 'choice' ? E.setParam(p, p.options[0]) : E.setParam(p, p.min)));
          else if (event.key === 'End') safe(() => (p.type === 'choice' ? E.setParam(p, p.options[p.options.length - 1]) : E.setParam(p, p.max)));
          else if (event.key === 'Delete' || event.key === 'Backspace') safe(() => E.reset(p));
          else return;
          event.preventDefault(); event.stopPropagation(); update();
        });
      }
      return record;
    }
    function nudge(p, steps, fine, quiet) {
      const E = EN(); if (!E) return;
      if (p.type === 'choice') {
        /* Arrows move one option, PageUp/PageDown five. */
        const options = p.options || [], index = options.indexOf(p.value);
        const delta = Math.abs(steps) >= 10 ? Math.sign(steps) * 5 : Math.sign(steps);
        const next = options[clamp((index < 0 ? 0 : index) + delta, 0, options.length - 1)];
        if (next !== undefined) safe(() => E.setParam(p, next, quiet ? { noUndo: true } : undefined));
      } else {
        const step = stepOf(p) * (fine ? 0.1 : 1);
        safe(() => E.setParam(p, clamp(p.value + steps * step, p.min, p.max), quiet ? { noUndo: true } : undefined));
      }
      update();
    }
    /* Repaints a slot only when its value, name or section changed: the bank costs nothing while values stand still. */
    function paint(record) {
      const E = EN(), p = record.p, s = model.suffix(p);
      const name = model.label(p), section = model.section(p), signature = String(p.value) + '|' + name + '|' + section;
      if (record.signature === signature) return;
      record.signature = signature;
      setText(record.kicker, section.toUpperCase());
      record.name = name; setText(record.lcd, record.name);
      if (p.type === 'bool') {
        const on = !!p.value; record.slot.classList.toggle('is-on', on);
        record.key.setAttribute('aria-pressed', String(on)); record.key.setAttribute('aria-label', record.name + ', ' + (on ? 'on' : 'off'));
        setText(record.state, on ? 'ON' : 'OFF');
        return;
      }
      const n = clamp(safe(() => E.normalised(p), 0), 0, 1), deg = ARC_START + ARC_SWEEP * n;
      const bipolar = p.type !== 'choice' && p.min < 0 && p.max > 0;
      record.value.setAttribute('d', bipolar ? arc(ARC_START + ARC_SWEEP / 2, deg) : arc(ARC_START, deg));
      const a = deg * Math.PI / 180;
      record.pointer.setAttribute('x1', (C + 6 * Math.cos(a)).toFixed(2)); record.pointer.setAttribute('y1', (C + 6 * Math.sin(a)).toFixed(2));
      record.pointer.setAttribute('x2', (C + 15 * Math.cos(a)).toFixed(2)); record.pointer.setAttribute('y2', (C + 15 * Math.sin(a)).toFixed(2));
      const text = format(p, s); setText(record.readout, text);
      record.knob.setAttribute('aria-label', record.name + (model.section(p) ? ' (' + model.section(p) + ')' : ''));
      record.knob.setAttribute('aria-valuetext', text);
      if (p.type === 'choice') { record.knob.setAttribute('aria-valuemin', '0'); record.knob.setAttribute('aria-valuemax', String(Math.max(0, (p.options || []).length - 1))); record.knob.setAttribute('aria-valuenow', String(Math.max(0, (p.options || []).indexOf(p.value)))); }
      else { record.knob.setAttribute('aria-valuemin', String(p.min)); record.knob.setAttribute('aria-valuemax', String(p.max)); record.knob.setAttribute('aria-valuenow', String(p.value)); }
    }
    function render(force) {
      if (!alive) return;
      const E = EN();
      target = targetOf(kindWanted) || targetOf('layer') || targetOf('show');
      ['show', 'layer', 'clip'].forEach(kind => {
        const button = targetButtons[kind], disabled = !targetOf(kind), pressed = String(!!target && kind === target.kind);
        if (button.disabled !== disabled) button.disabled = disabled;
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      });
      if (!E || !target) { root.classList.add('is-empty'); empty.hidden = false; setText(empty, 'The bank appears once the Show engine has started.'); return; }
      const nextKey = target.kind + ':' + (target.node.home || '') + ':' + page;
      if (force || nextKey !== key || !model) {
        model = paramsOf(target);
        if (!model || !model.pages.length) { root.classList.add('is-empty'); empty.hidden = false; setText(empty, 'Nothing to control on this ' + target.kind + '.'); return; }
        page = clamp(page, 0, model.pages.length - 1);
        key = target.kind + ':' + (target.node.home || '') + ':' + page;
        root.classList.remove('is-empty'); empty.hidden = true;
        bank.replaceChildren(); slots.length = 0;
        const params = model.pages[page].params;
        for (let i = 0; i < SLOTS; i++) {
          if (params[i]) { const record = makeSlot(params[i]); slots.push(record); bank.append(record.slot); }
          else bank.append(el(doc, 'div', 'pb-slot pb-slot-empty'));
        }
      }
      setText(objectName, target.name);
      setText(pageName, model.pages[page].name + ' · ' + (page + 1) + '/' + model.pages.length);
      prev.disabled = page <= 0; next.disabled = page >= model.pages.length - 1;
      update();
    }
    function update() { if (model) slots.forEach(paint); }
    function visible() { return alive && !doc.hidden && intersecting && root.isConnected && root.clientWidth > 0; }
    const schedule = () => { if (pending) return; pending = win.setTimeout(() => { pending = 0; if (visible()) render(false); }, 100); };
    const unsubscribe = safe(() => EN().subscribe(schedule), null);
    poll = win.setInterval(() => { if (visible()) render(false); }, POLL_MS);
    const sight = typeof win.IntersectionObserver === 'function'
      ? new win.IntersectionObserver(entries => { intersecting = entries.some(entry => entry.isIntersecting); if (intersecting) render(false); }) : null;
    if (sight) sight.observe(root);
    render(true);
    return function dispose() {
      alive = false; win.clearInterval(poll); if (pending) win.clearTimeout(pending);
      if (typeof unsubscribe === 'function') safe(unsubscribe); if (sight) sight.disconnect(); root.remove();
    };
  }

  let tries = 0;
  function register() {
    const areas = global.OpenLiveAreas, manager = areas && typeof areas.get === 'function' ? areas.get('show') : null;
    if (!manager || !manager.types || typeof manager.types.set !== 'function') { if (tries++ < 240) global.setTimeout(register, 250); return; }
    if (!manager.types.has(TYPE)) manager.types.set(TYPE, { id: TYPE, title: TITLE, build, minWidth: 360, minHeight: 170 });
    (manager.root || global.document).querySelectorAll('.ol-area-header select').forEach(select => {
      if (select.querySelector('option[value="' + TYPE + '"]')) return;
      const option = select.ownerDocument.createElement('option'); option.value = TYPE; option.textContent = TITLE; select.append(option);
    });
  }
  function open() {
    const manager = safe(() => global.OpenLiveAreas.get('show'), null);
    if (!manager) return null;
    for (const [id, record] of manager.records) if (record.type === TYPE && !record.popup) return id;
    return manager.create(TYPE);
  }
  global.OpenLiveParameterBank = Object.freeze({ version: 1, type: TYPE, open, build });
  if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', register, { once: true });
  else register();
})(window);
