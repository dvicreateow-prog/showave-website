/* SHOWAVE Broadcast switcher surface (broadcast-switcher-2026-11-15)
   -----------------------------------------------------------------------------------------------------------------
   An M/E module for Broadcast: a Programme bus and a Preview bus (one key per scene, each topped by a name strip), a
   transition block (the style keys from Broadcast's own transition list, a RATE readout, CUT and AUTO) and a vertical
   T-bar with an LED ladder. It is an optional panel type ('broadcast-switcher') in Broadcast's area manager: open it
   from View > Panels > Add or from any panel's type menu. It is never part of a default layout.

   It switches nothing by itself and invents no switching logic:
     - Preview and Take go through the driver broadcast.html mounts (window.OpenLiveBroadcastSwitcher.mount), which is
       Broadcast's own guarded path, the same one the SHOWAVE Sign bridge uses: setPreview(id) makes a scene the
       Preview exactly as clicking its scene card does, take(id, {mode, ms}) runs preparePreviewTransition with all of
       Broadcast's refusals and status messages;
     - the style keys, RATE and the T-bar write Broadcast's own controls (#transitionType, #transitionMs,
       #transitionTbar) and fire the same events a person's input fires, so Broadcast's handlers run unchanged;
     - Programme, Preview, transition progress and availability are read back from OpenLiveStudio and those controls.
   A Programme key is a hot cut: Broadcast takes only its Preview, so the key cuts that scene through the Preview and
   then gives the previous Preview back, which is how a switcher's Programme bus behaves.

   Tally: Programme red with a white legend, Preview green with a dark legend, both red while a transition is on air,
   AUTO red during a transition, transition style amber. No CSS animation; a frame loop runs only while a transition is
   in progress and the panel is visible. */
(function installBroadcastSwitcher(global) {
  'use strict';
  if (global.OpenLiveBroadcastSwitcher) return;

  const TYPE = 'broadcast-switcher', TITLE = 'Switcher', LEDS = 20, POLL_MS = 300;
  let driver = null;
  const instances = new Set();
  const safe = (fn, fallback) => { try { const value = fn(); return value === undefined ? fallback : value; } catch (_) { return fallback; } };
  const control = id => global.document.getElementById(id);

  function studio() { return (driver && driver.studio) || global.OpenLiveStudio || null; }
  function read() {
    const ST = studio();
    if (!ST || !driver) return null;
    const scenes = (safe(() => ST.scenes(), []) || []).map(scene => ({ id: scene.id, name: String(scene.name || 'Scene') }));
    const type = control('transitionType'), ms = control('transitionMs'), tbar = control('transitionTbar');
    const take = control('takeScene'), status = control('transitionStatus'), reset = control('resetTransition');
    const transition = safe(() => ST.transitionState(), { state: 'idle', progress: 0 }) || { state: 'idle', progress: 0 };
    return {
      scenes, programmeId: safe(() => ST.active().id, null), previewId: safe(() => driver.getPreview(), null), transition,
      styles: type ? [...type.options].map(option => ({ value: option.value, label: option.textContent.trim() })) : [],
      style: type ? type.value : '0', styleDisabled: !type || type.disabled,
      ms: ms ? Number(ms.value) || 0 : 0, msMin: ms ? Number(ms.min) || 50 : 50, msMax: ms ? Number(ms.max) || 5000 : 5000,
      msStep: ms ? Number(ms.step) || 50 : 50, msDisabled: !ms || ms.disabled,
      tbar: tbar ? Number(tbar.value) || 0 : 0, tbarDisabled: !tbar || tbar.disabled,
      takeDisabled: !take || take.disabled, status: status ? status.textContent.trim() : '', resetDisabled: !reset || reset.disabled
    };
  }
  /* Write one of Broadcast's own controls and fire the events a person's input fires. */
  function writeControl(id, value, events) {
    const node = control(id); if (!node || node.disabled) return false;
    node.value = String(value);
    (events || ['input', 'change']).forEach(type => node.dispatchEvent(new Event(type, { bubbles: true })));
    return true;
  }
  const inTransition = t => t && (t.state === 'fade' || t.state === 'manual' || t.state === 'preparing');
  const rateText = ms => (Math.max(0, ms) / 1000).toFixed(2) + ' s';

  function el(doc, tag, className, text) {
    const node = doc.createElement(tag); if (className) node.className = className;
    if (text != null) node.textContent = text; return node;
  }
  function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }

  function build(host) {
    const doc = host.ownerDocument, win = doc.defaultView || global;
    const root = el(doc, 'div', 'bsw'); root.setAttribute('role', 'group'); root.setAttribute('aria-label', 'Switcher: Programme and Preview buses, transition and T-bar');
    const plate = el(doc, 'div', 'bsw-plate');
    const legend = el(doc, 'span', 'bsw-legend', 'M/E 1');
    const status = el(doc, 'span', 'bsw-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    plate.append(legend, status);
    const body = el(doc, 'div', 'bsw-body');

    const buses = el(doc, 'div', 'bsw-buses');
    const busRow = (label, kind) => {
      const row = el(doc, 'div', 'bsw-bus bsw-bus-' + kind);
      const name = el(doc, 'span', 'bsw-bus-name', label);
      const keys = el(doc, 'div', 'bsw-keys'); keys.setAttribute('role', 'group'); keys.setAttribute('aria-label', label + ' bus');
      row.append(name, keys); buses.append(row);
      return { row, keys, kind, records: new Map() };
    };
    const pgm = busRow('Program', 'pgm'), pvw = busRow('Preview', 'pvw');

    const trans = el(doc, 'div', 'bsw-trans');
    const styleBox = el(doc, 'div', 'bsw-box'); styleBox.append(el(doc, 'span', 'bsw-box-name', 'Transition style'));
    const styleKeys = el(doc, 'div', 'bsw-style-keys'); styleKeys.setAttribute('role', 'group'); styleKeys.setAttribute('aria-label', 'Transition style');
    styleBox.append(styleKeys);
    const rateBox = el(doc, 'div', 'bsw-box'); rateBox.append(el(doc, 'span', 'bsw-box-name', 'Rate'));
    const rateRow = el(doc, 'div', 'bsw-rate');
    const rateDown = el(doc, 'button', 'bsw-key bsw-key-small', '−'); rateDown.type = 'button'; rateDown.setAttribute('aria-label', 'Shorter fade');
    const rateLcd = el(doc, 'output', 'bsw-lcd bsw-rate-lcd', '0.30 s'); rateLcd.setAttribute('aria-label', 'Fade rate');
    const rateUp = el(doc, 'button', 'bsw-key bsw-key-small', '+'); rateUp.type = 'button'; rateUp.setAttribute('aria-label', 'Longer fade');
    rateRow.append(rateDown, rateLcd, rateUp); rateBox.append(rateRow);
    const actions = el(doc, 'div', 'bsw-actions');
    const cutKey = el(doc, 'button', 'bsw-key bsw-key-action bsw-cut', 'CUT'); cutKey.type = 'button';
    cutKey.title = 'Cut Preview to Programme'; cutKey.setAttribute('aria-label', 'Cut: send Preview to Programme now');
    const autoKey = el(doc, 'button', 'bsw-key bsw-key-action bsw-auto', 'AUTO'); autoKey.type = 'button';
    autoKey.title = 'Send Preview to Programme with the selected transition and rate'; autoKey.setAttribute('aria-label', 'Auto: send Preview to Programme with the selected transition');
    actions.append(cutKey, autoKey);
    trans.append(styleBox, rateBox, actions);

    const tbarBox = el(doc, 'div', 'bsw-tbar');
    const endTop = el(doc, 'span', 'bsw-tbar-end', 'PVW'), endBottom = el(doc, 'span', 'bsw-tbar-end', 'PGM');
    const slotRow = el(doc, 'div', 'bsw-tbar-row');
    const ladder = el(doc, 'div', 'bsw-ladder'); ladder.setAttribute('aria-hidden', 'true');
    const leds = Array.from({ length: LEDS }, () => { const led = el(doc, 'i'); ladder.append(led); return led; });
    const slot = el(doc, 'div', 'bsw-slot');
    const grip = el(doc, 'div', 'bsw-grip'); grip.tabIndex = 0;
    grip.setAttribute('role', 'slider'); grip.setAttribute('aria-label', 'T-bar: manual transition');
    grip.setAttribute('aria-orientation', 'vertical'); grip.setAttribute('aria-valuemin', '0'); grip.setAttribute('aria-valuemax', '100');
    slot.append(grip); slotRow.append(ladder, slot);
    tbarBox.append(endTop, slotRow, endBottom);

    body.append(buses, trans, tbarBox);
    const empty = el(doc, 'div', 'bsw-empty'); empty.hidden = true;
    root.append(plate, body, empty);
    host.append(root);

    let state = null, alive = true, dragging = false, raf = 0, poll = 0, intersecting = true, busy = false;
    const styleRecords = new Map();

    /* Broadcast's own status line, or for a few seconds the reason Broadcast gave for refusing a take. */
    let sticky = null;
    function message(text) {
      const now = win.performance.now();
      setText(status, sticky && now < sticky.until ? sticky.text : (text || (state ? state.status : '')));
    }
    const refuseWith = text => { sticky = { text, until: win.performance.now() + 4000 }; message(text); };
    async function run(fn) {
      if (busy) return; busy = true; root.classList.add('is-busy');
      try { const outcome = await fn(); if (outcome && outcome.ok === false && outcome.message) refuseWith(outcome.message); }
      catch (error) { refuseWith((error && error.message) || String(error)); }
      finally { busy = false; root.classList.remove('is-busy'); refresh(); }
    }
    function selectPreview(id) { if (!driver) return; safe(() => driver.setPreview(id), false); refresh(); }
    function hotCut(id) {
      if (!driver || !state || inTransition(state.transition) || state.takeDisabled || id === state.programmeId) return;
      const previous = safe(() => driver.getPreview(), null);
      run(async () => {
        const outcome = await driver.take(id, { mode: 'cut' });
        if (previous && previous !== id) safe(() => driver.setPreview(previous), false);
        return outcome;
      });
    }
    function take(mode) {
      if (!driver || !state || state.takeDisabled || !state.previewId) return;
      const id = state.previewId;
      if (mode === 'cut') { cutKey.classList.add('is-flash'); win.setTimeout(() => cutKey.classList.remove('is-flash'), 80); }
      run(() => driver.take(id, mode === 'cut' ? { mode: 'cut' } : { mode: state.style === '0' ? 'cut' : 'fade', ms: state.ms }));
    }
    cutKey.addEventListener('click', () => take('cut'));
    autoKey.addEventListener('click', () => take('auto'));
    const nudgeRate = sign => { if (!state || state.msDisabled) return; const next = Math.max(state.msMin, Math.min(state.msMax, state.ms + sign * state.msStep)); writeControl('transitionMs', next); refresh(); };
    rateDown.addEventListener('click', () => nudgeRate(-1)); rateUp.addEventListener('click', () => nudgeRate(1));

    /* T-bar: drag or keys write Broadcast's own T-bar; Escape is its Reset. Value 0 sits at the bottom (PGM end), 100 at
       the top (PVW end), matching the ends Broadcast labels on its own T-bar. */
    const travel = () => Math.max(1, slot.clientHeight - grip.offsetHeight);
    const valueAt = clientY => { const r = slot.getBoundingClientRect(); const y = clientY - r.top - grip.offsetHeight / 2; return Math.round(Math.max(0, Math.min(100, (1 - y / travel()) * 100))); };
    const setTbar = value => { if (!state || state.tbarDisabled) return; writeControl('transitionTbar', Math.max(0, Math.min(100, value)), ['input']); refresh(); };
    let dragId = null;
    slot.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !state || state.tbarDisabled) return;
      dragId = event.pointerId; dragging = true; slot.setPointerCapture(event.pointerId); grip.focus({ preventScroll: true });
      setTbar(valueAt(event.clientY)); event.preventDefault();
    });
    slot.addEventListener('pointermove', event => { if (dragId === event.pointerId) setTbar(valueAt(event.clientY)); });
    const endDrag = event => { if (dragId === event.pointerId) { dragId = null; dragging = false; refresh(); } };
    slot.addEventListener('pointerup', endDrag); slot.addEventListener('pointercancel', endDrag);
    grip.addEventListener('keydown', event => {
      if (!state) return;
      const v = state.tbar, step = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5, PageUp: 20, PageDown: -20 }[event.key];
      if (step != null) setTbar(v + step);
      else if (event.key === 'Home') setTbar(0);
      else if (event.key === 'End') setTbar(100);
      else if (event.key === 'Escape') { const reset = control('resetTransition'); if (reset && !reset.disabled) reset.click(); refresh(); }
      else return;
      event.preventDefault(); event.stopPropagation();
    });

    function keyFor(bus, scene, index) {
      let record = bus.records.get(scene.id);
      if (!record) {
        const button = el(doc, 'button', 'bsw-key bsw-source'); button.type = 'button';
        const lcd = el(doc, 'span', 'bsw-lcd bsw-name'), cap = el(doc, 'span', 'bsw-cap');
        button.append(lcd, cap);
        button.addEventListener('click', () => (bus.kind === 'pgm' ? hotCut(record.id) : selectPreview(record.id)));
        record = { button, lcd, cap, id: scene.id };
        bus.records.set(scene.id, record);
      }
      setText(record.lcd, scene.name); setText(record.cap, String(index + 1));
      return record;
    }
    function renderBus(bus, onId, alsoRed) {
      const live = new Set(state.scenes.map(scene => scene.id));
      bus.records.forEach((record, id) => { if (!live.has(id)) { record.button.remove(); bus.records.delete(id); } });
      state.scenes.forEach((scene, index) => {
        const record = keyFor(bus, scene, index);
        if (bus.keys.children[index] !== record.button) bus.keys.insertBefore(record.button, bus.keys.children[index] || null);
        const lit = scene.id === onId;
        record.button.classList.toggle('is-lit', lit);
        record.button.classList.toggle('is-onair', lit && (bus.kind === 'pgm' || alsoRed));
        record.button.setAttribute('aria-pressed', String(lit));
        record.button.disabled = bus.kind === 'pgm' && !lit && (state.takeDisabled || inTransition(state.transition));
        record.button.title = (bus.kind === 'pgm' ? (lit ? 'On Programme: ' : 'Cut to Programme: ') : (lit ? 'In Preview: ' : 'Make Preview: ')) + scene.name;
        record.button.setAttribute('aria-label', (bus.kind === 'pgm' ? 'Programme ' : 'Preview ') + (index + 1) + ', ' + scene.name +
          (lit ? (bus.kind === 'pgm' ? ', on air' : alsoRed ? ', on air in the transition' : ', selected') : ''));
      });
    }
    function renderStyles() {
      const live = new Set(state.styles.map(style => style.value));
      styleRecords.forEach((button, value) => { if (!live.has(value)) { button.remove(); styleRecords.delete(value); } });
      state.styles.forEach(style => {
        let button = styleRecords.get(style.value);
        if (!button) {
          button = el(doc, 'button', 'bsw-key bsw-style'); button.type = 'button';
          button.addEventListener('click', () => { writeControl('transitionType', style.value, ['change']); refresh(); });
          styleRecords.set(style.value, button); styleKeys.append(button);
        }
        setText(button, style.label.toUpperCase());
        const lit = style.value === state.style;
        button.classList.toggle('is-lit', lit); button.setAttribute('aria-pressed', String(lit));
        button.disabled = state.styleDisabled; button.setAttribute('aria-label', 'Transition style ' + style.label + (lit ? ', selected' : ''));
      });
    }
    function renderTransition() {
      const t = state.transition, on = inTransition(t);
      const progress = on ? Math.max(0, Math.min(1, Number(t.progress) || 0)) : 0;
      const lit = Math.round(progress * LEDS);
      leds.forEach((led, i) => led.classList.toggle('is-on', LEDS - 1 - i < lit));
      root.classList.toggle('is-transition', on);
      autoKey.classList.toggle('is-onair', on && t.state !== 'manual');
      /* The grip shows Broadcast's own T-bar value, during a drag too: a value Broadcast refuses snaps back. */
      const y = (1 - state.tbar / 100) * travel();
      grip.style.transform = 'translateY(' + y.toFixed(1) + 'px)';
      grip.classList.toggle('is-dragging', dragging);
      grip.setAttribute('aria-valuenow', String(state.tbar)); grip.setAttribute('aria-valuetext', state.tbar + '%' + (on ? ', transition ' + Math.round(progress * 100) + '%' : ''));
      grip.setAttribute('aria-disabled', String(state.tbarDisabled)); slot.classList.toggle('is-disabled', state.tbarDisabled);
    }
    function refresh() {
      if (!alive) return;
      const next = read();
      if (!next) { root.classList.add('is-empty'); empty.hidden = false; setText(empty, 'The switcher appears once Broadcast has started.'); return; }
      state = next;
      const none = !state.scenes.length;
      root.classList.toggle('is-empty', none); empty.hidden = !none;
      if (none) { setText(empty, 'Add a scene in Broadcast to switch it here.'); return; }
      const on = inTransition(state.transition);
      renderBus(pgm, state.programmeId, false);
      renderBus(pvw, state.previewId, on);
      renderStyles();
      setText(rateLcd, state.style === '0' ? '—' : rateText(state.ms));
      rateDown.disabled = rateUp.disabled = state.msDisabled || state.style === '0';
      cutKey.disabled = autoKey.disabled = state.takeDisabled || !state.previewId || busy;
      renderTransition();
      if (!busy) message(state.status);
      if (on) kick();
    }
    function visible() { return alive && !doc.hidden && intersecting && root.isConnected && root.clientWidth > 0; }
    function frame() { raf = 0; if (!visible()) return; refresh(); }
    function kick() { if (!raf && visible()) raf = win.requestAnimationFrame(frame); }
    const onTransition = () => kick();
    global.addEventListener('showave:studio-transition', onTransition);
    const sight = typeof win.IntersectionObserver === 'function'
      ? new win.IntersectionObserver(entries => { intersecting = entries.some(entry => entry.isIntersecting); if (intersecting) refresh(); }) : null;
    if (sight) sight.observe(root);
    const resize = new win.ResizeObserver(() => { if (state) renderTransition(); });
    resize.observe(slot);
    poll = win.setInterval(() => { if (visible()) refresh(); }, POLL_MS);
    const instance = { refresh };
    instances.add(instance);
    refresh();
    return function dispose() {
      alive = false; instances.delete(instance);
      if (raf) win.cancelAnimationFrame(raf); win.clearInterval(poll);
      global.removeEventListener('showave:studio-transition', onTransition);
      if (sight) sight.disconnect(); resize.disconnect(); root.remove();
    };
  }

  let tries = 0;
  function register() {
    const areas = global.OpenLiveAreas, manager = areas && typeof areas.get === 'function' ? areas.get('broadcast') : null;
    if (!manager || !manager.types || typeof manager.types.set !== 'function') { if (tries++ < 240) global.setTimeout(register, 250); return; }
    if (!manager.types.has(TYPE)) manager.types.set(TYPE, { id: TYPE, title: TITLE, build, minWidth: 520, minHeight: 200 });
    (manager.root || global.document).querySelectorAll('.ol-area-header select').forEach(select => {
      if (select.querySelector('option[value="' + TYPE + '"]')) return;
      const option = select.ownerDocument.createElement('option'); option.value = TYPE; option.textContent = TITLE; select.append(option);
    });
  }
  function mount(next) { driver = next || null; instances.forEach(instance => instance.refresh()); register(); }
  function open() {
    const manager = safe(() => global.OpenLiveAreas.get('broadcast'), null);
    if (!manager) return null;
    for (const [id, record] of manager.records) if (record.type === TYPE && !record.popup) return id;
    return manager.create(TYPE);
  }
  global.OpenLiveBroadcastSwitcher = Object.freeze({ version: 1, type: TYPE, mount, open, build, read });
  if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', register, { once: true });
  else register();
})(window);
