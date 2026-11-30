/* SHOWAVE Stage shell (kit build-view, 2026-11-18)
   ==========================================================================
   The menu row docked above the 3D view (View, Select, Add, Item, the gizmo,
   magnet and symmetry switches, Show / hide, Overlays, and the Build / Show
   view switch) and the status bar's key hints and counts.

   It is a second face on what the Stage already does: a menu entry presses the
   Stage's own key or its own button, so a command behaves the same from the
   menu, from the keyboard and from the classic toolbars. Commands that have no
   key in the SHOWAVE key set go through ShowaveStage.commands. */
(function installShowaveStageShell(global) {
  'use strict';
  const doc = global.document, S = global.ShowaveStage;
  const head = doc && doc.getElementById('stageViewHead');
  if (!S || !S.commands || !head || global.ShowaveStageShell) return;
  const byId = id => doc.getElementById(id), C = S.commands;
  const rootEl = byId('stageRoot') || doc.body;
  const safe = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const press = (key, mods) => doc.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, mods || {})));
  const click = selector => { const el = doc.querySelector(selector); if (el) el.click(); };
  const angle = name => { const sel = byId('stageCamMore'); if (sel) { sel.value = name; sel.dispatchEvent(new Event('change', { bubbles: true })); } };

  /* ---- what each menu holds: label, key shown, whether it can run now, whether it is ticked, what it does */
  function menus() {
    const s = S.shell, b = s.keymap === 'blender';
    return {
      view: [
        { label: 'Front', key: '1', run: () => press('1') }, { label: 'Top', key: '2', run: () => press('2') }, { label: 'Side', key: '3', run: () => press('3') },
        { label: '3D', key: '4', run: () => press('4') }, { label: 'Audience', key: '5', run: () => press('5') }, { label: 'Front of house', key: b ? 'Numpad 0' : 'H', run: () => click('#stageFoh') },
        null,
        { label: 'Frame everything', key: b ? 'Home' : '', run: () => C.frame(false) }, { label: 'Frame the selection', key: 'F', off: !s.selection, run: () => C.frame(true) },
        null, { head: 'Angles' },
        { label: 'Stage left wing', run: () => angle('stage-left') }, { label: 'Stage right wing', run: () => angle('stage-right') }, { label: 'Centre, close up', run: () => angle('dj-close') }, { label: 'Roof grid, high', run: () => angle('roof-catwalk') },
        { label: 'Camera tour', on: s.tour, run: () => click('#stageAutoOrbit') },
        null,
        { label: 'Build view', on: s.shading === 'build', run: () => C.setShading('build') }, { label: 'Show view', on: s.shading === 'show', run: () => C.setShading('show') },
        null,
        { label: 'Clean presentation view', key: 'Tab', run: () => press('Tab') }, { label: 'Keys…', key: '?', run: () => click('#stageKeys') },
        { label: 'Start page…', run: () => C.openStartPage() },
        { label: 'Stage templates…', run: () => C.welcome(true) },
        { label: 'Classic toolbars', on: s.classic, run: () => C.setBars(s.classic ? 'new' : 'classic') }
      ],
      select: [
        { label: 'All', key: b ? 'A' : '', run: () => C.selectAll() }, { label: 'None', key: b ? 'Alt A' : 'Esc', off: !s.selection, run: () => S.select(null) }, { label: 'Invert', key: b ? 'Ctrl I' : '', run: () => C.selectInvert() },
        null, { label: 'Box select', key: b ? 'B' : '', run: () => C.box() }
      ],
      item: [
        { label: 'Move', key: 'G', off: !s.items, run: () => C.modal('grab') }, { label: 'Rotate', key: b ? 'R' : '', off: !s.items, run: () => C.modal('rotate') }, { label: 'Scale', key: b ? 'S' : '', off: !s.items, run: () => C.modal('scale') },
        null,
        { label: 'Duplicate', key: 'Ctrl D', off: !s.items, run: () => press('d', { ctrlKey: true }) }, { label: 'Copy', key: 'Ctrl C', off: !s.items, run: () => press('c', { ctrlKey: true }) }, { label: 'Paste', key: 'Ctrl V', off: !s.clipboard, run: () => press('v', { ctrlKey: true }) },
        { label: 'Mirror across the centre line', key: 'Ctrl M', off: !s.items, run: () => press('m', { ctrlKey: true }) },
        { label: 'Group', key: 'Ctrl G', off: s.items < 2, run: () => press('g', { ctrlKey: true }) }, { label: 'Ungroup', key: 'Ctrl Shift G', off: !s.items, run: () => press('g', { ctrlKey: true, shiftKey: true }) },
        null,
        { label: 'Hide', key: b ? 'H' : '', off: !s.items, run: () => C.hide('selected') }, { label: 'Hide the others', key: b ? 'Shift H' : '', off: !s.items, run: () => C.hide('others') }, { label: 'Show everything', key: b ? 'Alt H' : '', off: !s.hidden, run: () => S.showEverything() },
        { label: 'Lock or unlock', off: !s.items, run: () => C.lock() },
        null,
        { label: 'Measure', key: 'Shift M', run: () => press('M', { shiftKey: true }) },
        null,
        { label: 'Delete', key: b ? 'X' : 'Del', off: !s.selection, run: () => press('Delete') }
      ],
      displays: displayItems(s.displays),
      overlays: [
        { label: 'Floor grid', on: s.grid, keep: true, run: () => C.overlay('grid', !s.grid) }, { label: 'Axis lines', on: s.axes, keep: true, run: () => C.overlay('axes', !s.axes) },
        { label: 'Name tags', on: s.labels, keep: true, run: () => C.overlay('labels', !s.labels) },
        null,
        { label: 'PA coverage', on: s.pa, keep: true, run: () => click('#stagePaCoverage') }, { label: 'Bloom (Show view)', on: s.bloom, off: s.shading !== 'show', keep: true, run: () => click('#stageBloom') }
      ]
    };
  }
  /* The Add menu is the Stage's own list of things to add, so it always agrees with it (kept equipment included). */
  function addItems() {
    const out = [];
    doc.querySelectorAll('#stageAddMenu > div').forEach(group => {
      const title = group.querySelector('h3'), rows = [...group.querySelectorAll('[data-add]')];
      if (!rows.length) return;
      if (out.length) out.push(null);
      if (title) out.push({ head: title.textContent.trim() });
      rows.forEach(button => out.push({ label: button.textContent.trim(), run: () => button.click() }));
    });
    return out;
  }

  /* ---- Displays switch (kit displays-switch, 2026-11-18): Off, Test and Live for the LED screens, with a menu of
     every choice, the live ones first. It drives the same Screens choice as the show console, through one command. */
  const DISPLAY_FULL = { show: 'SHOWAVE Live programme', preview: 'SHOWAVE Live preview', broadcast: 'Broadcast programme', sign: 'Sign', grid: 'Grid Tool pixel map', file: 'your video or picture', colour: 'screen colours' };
  const DISPLAY_SHORT = { show: 'Live', preview: 'Preview', broadcast: 'Broadcast', sign: 'Sign', grid: 'Pixel map', file: 'Picture', colour: 'Colours' };
  const displayFull = mode => DISPLAY_FULL[mode] || (/^hold:/.test(mode) ? 'a holding slide' : /^visual-/.test(mode) ? 'a visual' : 'SHOWAVE Live programme');
  const displayShort = mode => DISPLAY_SHORT[mode] || (/^hold:/.test(mode) ? 'Holding slide' : /^visual-/.test(mode) ? 'Visual' : 'Live');
  function displayItems(d) {
    const state = value => (d.mode === value ? (d.feed === 'live' ? 'live' : d.feed === 'waiting' ? 'waiting' : '') : '');
    const pick = (label, value) => ({ label, key: state(value), on: d.mode === value, run: () => C.displays(value) });
    return [{ head: 'Live' },
      pick('SHOWAVE Live programme', 'show'), pick('SHOWAVE Live preview', 'preview'), pick('Broadcast programme', 'broadcast'), pick('Sign', 'sign'), pick('Grid Tool pixel map', 'grid'),
      null, { head: 'Holding slide' },
      pick('Small checks', 'hold:checks'), pick('Modules', 'hold:modules'), pick('Cabinets', 'hold:cabinets'), pick('Panel mask', 'hold:mask'), pick('Plain', 'hold:plain'),
      null, { head: 'Your own and visuals' },
      pick('Your video or picture…', 'file'), pick('Prism pulse', 'visual-prism'), pick('Audio spectrum', 'visual-spectrum'), pick('Neon flow', 'visual-plasma'), pick('Show slate', 'visual-banner'), pick('Screen colours', 'colour'),
      null,
      pick('Test card', 'test'), pick('Off', 'off')];
  }
  const displaysEl = byId('stageDisplays');
  let displaysKey = '';
  function syncDisplays(d) {
    if (!displaysEl || !d) return;
    const key = [d.mode, d.feed, d.text, d.last].join('|');
    if (key === displaysKey) return;
    displaysKey = key;
    const which = d.mode === 'off' ? 'off' : d.mode === 'test' ? 'test' : 'live', shown = which === 'live' ? d.mode : d.last;
    displaysEl.querySelectorAll('[data-displays]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.displays === which)));
    displaysEl.dataset.feed = which === 'live' ? d.feed : '';
    const label = displaysEl.querySelector('[data-displays-label]'); if (label) label.textContent = displayShort(shown);
    const live = displaysEl.querySelector('[data-displays="live"]');
    if (live) live.title = which === 'live' ? `The displays show ${displayFull(shown)}.${d.text ? ' ' + d.text : ''}` : `Turn the displays on: ${displayFull(shown)}`;
  }

  /* ---- one pop-up serves every menu */
  const pop = doc.createElement('div');
  pop.className = 'stage-menu'; pop.id = 'stageMenuPop'; pop.setAttribute('role', 'menu'); pop.hidden = true;
  (byId('stageRoot') || doc.body).appendChild(pop);
  let open = '', items = [], openAnchor = null;
  const buttonOf = name => head.querySelector(`[data-menu="${name}"]`);
  const menuNames = () => [...head.querySelectorAll('[data-menu]')].map(b => b.dataset.menu);
  function draw() {
    pop.innerHTML = items.map((it, i) => !it ? '<hr>' : it.head ? `<h3>${safe(it.head)}</h3>`
      : `<button type="button" role="${it.on == null ? 'menuitem' : 'menuitemcheckbox'}" data-i="${i}"${it.off ? ' aria-disabled="true"' : ''}${it.on == null ? '' : ` aria-checked="${!!it.on}"`}><i aria-hidden="true">${it.on ? '✓' : ''}</i><span>${safe(it.label)}</span>${it.key ? `<kbd>${safe(it.key)}</kbd>` : ''}</button>`).join('');
  }
  function openMenu(name, focusFirst, anchor) {
    const button = anchor || buttonOf(name); if (!button) return;
    openAnchor = anchor || null;
    items = name === 'add' ? addItems() : menus()[name] || [];
    draw();
    pop.setAttribute('aria-label', button.textContent.trim()); pop.dataset.menu = name; pop.hidden = false;
    const r = button.getBoundingClientRect();
    pop.style.maxHeight = Math.max(140, global.innerHeight - r.bottom - 12) + 'px';
    if (anchor) { pop.style.maxHeight = Math.max(140, global.innerHeight - 16) + 'px'; pop.style.left = Math.min(r.right + 4, global.innerWidth - pop.offsetWidth - 4) + 'px'; pop.style.top = Math.max(4, Math.min(r.top, global.innerHeight - pop.offsetHeight - 8)) + 'px'; }
    else { pop.style.left = Math.max(4, Math.min(r.left, global.innerWidth - pop.offsetWidth - 4)) + 'px'; pop.style.top = r.bottom + 2 + 'px'; }
    head.querySelectorAll('[data-menu]').forEach(b => b.setAttribute('aria-expanded', String(b === button)));
    open = name;
    if (focusFirst) { const first = pop.querySelector('button:not([aria-disabled="true"])'); if (first) first.focus(); }
  }
  function closeMenu(refocus) {
    if (!open) return;
    const button = openAnchor || buttonOf(open);
    pop.hidden = true; open = ''; openAnchor = null;
    head.querySelectorAll('[data-menu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    if (refocus && button) button.focus();
  }
  function runItem(index) {
    const it = items[index]; if (!it || it.off || !it.run) return;
    const name = open;
    if (!it.keep) closeMenu(false);
    it.run();
    if (it.keep) global.requestAnimationFrame(() => { if (open !== name) return; const at = doc.activeElement && doc.activeElement.dataset ? doc.activeElement.dataset.i : null; items = menus()[name] || []; draw(); const again = at == null ? null : pop.querySelector(`[data-i="${at}"]`); if (again) again.focus(); });
    later();
  }
  head.addEventListener('click', event => {
    const menu = event.target.closest('[data-menu]');
    if (menu) { if (open === menu.dataset.menu) closeMenu(false); else openMenu(menu.dataset.menu, event.detail === 0); return; }
    const disp = event.target.closest('[data-displays]');
    if (disp) { const want = disp.dataset.displays; C.displays(want === 'live' ? S.shell.displays.last : want); later(); return; }
    const pressOld = event.target.closest('[data-click]');
    if (pressOld) { click(pressOld.dataset.click); later(); return; }
    const shade = event.target.closest('[data-shade]');
    if (shade) { C.setShading(shade.dataset.shade); later(); return; }
    if (event.target.closest('[data-shell="showhide"]')) { click('[data-show-toggle]'); const again = doc.querySelector('[data-show-toggle]'); if (again) again.scrollIntoView({ block: 'nearest' }); }
  });
  head.addEventListener('mouseover', event => { const menu = event.target.closest('[data-menu]'); if (menu && open && open !== menu.dataset.menu) openMenu(menu.dataset.menu, false); });
  head.addEventListener('keydown', event => {
    const menu = event.target.closest('[data-menu]'); if (!menu) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); openMenu(menu.dataset.menu, true); }
  });
  pop.addEventListener('click', event => { const row = event.target.closest('button[data-i]'); if (row) runItem(Number(row.dataset.i)); });
  /* Keys inside an open menu stay in the menu: the Stage's own keys must not run under it. */
  pop.addEventListener('keydown', event => {
    const rows = [...pop.querySelectorAll('button:not([aria-disabled="true"])')], at = rows.indexOf(doc.activeElement), key = event.key;
    const names = menuNames(), here = names.indexOf(open);
    if (key === 'ArrowDown' || key === 'ArrowUp') { const next = rows[(at + (key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length] || rows[0]; if (next) next.focus(); }
    else if (key === 'Home' || key === 'End') { const next = rows[key === 'Home' ? 0 : rows.length - 1]; if (next) next.focus(); }
    else if (key === 'ArrowRight' || key === 'ArrowLeft') openMenu(names[(here + (key === 'ArrowRight' ? 1 : names.length - 1)) % names.length], true);
    else if (key === 'Escape') closeMenu(true);
    else if (key === 'Tab') { closeMenu(false); return; }
    else if (key === 'Enter' || key === ' ') { event.stopPropagation(); return; }
    else { event.stopPropagation(); return; }
    event.preventDefault(); event.stopPropagation();
  });
  doc.addEventListener('mousedown', event => { if (open && !pop.contains(event.target) && !event.target.closest('#stageViewHead [data-menu]') && !event.target.closest('[data-tool-run="add"]')) closeMenu(false); }, true);
  global.addEventListener('blur', () => closeMenu(false));
  global.addEventListener('resize', () => closeMenu(false));

  /* ---- the row's switches, and the status bar */
  const hints = byId('stageHints'), counts = byId('stageCounts');
  let hintsText = '', countsText = '';
  function sync() {
    const s = S.shell, set = (selector, on) => { const el = rootEl.querySelector(selector); if (el) el.setAttribute('aria-pressed', String(!!on)); };
    set('[data-shell="select"]', s.gizmo === 'select');
    set('[data-shell="move"]', s.gizmo === 'move'); set('[data-shell="turn"]', s.gizmo === 'rotate'); set('[data-shell="magnet"]', s.snap); set('[data-shell="symmetry"]', s.symmetry);
    set('[data-shade="build"]', s.shading === 'build'); set('[data-shade="show"]', s.shading === 'show');
    const eye = head.querySelector('[data-shell="showhide"] em'); if (eye) { eye.textContent = s.hidden ? String(s.hidden) : ''; eye.hidden = !s.hidden; }
    if (hints) { const next = s.hints.map(([k, label]) => `<span><kbd>${safe(k)}</kbd>${safe(label)}</span>`).join(''); if (next !== hintsText) { hintsText = next; hints.innerHTML = next; } }
    if (counts) { const next = s.counts + (s.fps ? ` · ${s.fps} fps` : ''); if (next !== countsText) { countsText = next; counts.textContent = next; } }
    syncRegions(s);
    syncDisplays(s.displays);
  }
  let queued = false;
  function later() { if (queued) return; queued = true; global.requestAnimationFrame(() => { queued = false; sync(); }); }
  doc.addEventListener('showave-stage:change', later);
  doc.addEventListener('keydown', later, true); doc.addEventListener('keyup', later, true); doc.addEventListener('click', later, true);
  global.setInterval(() => { if (!doc.hidden) sync(); }, 700);

  /* ---- regions kit (2026-11-18): the tool column, the axis ball, folding and the side panel's width */
  const tools = byId('stageTools'), ball = byId('stageBall'), ballNav = byId('stageBallNav'), split = byId('stageSideSplit');
  const foldSide = byId('stageSideFold'), foldTools = byId('stageToolsFold'), addPanel = byId('stageAddPanel');
  /* The Add menu and the tool column add things now; the Add to Stage panel is still there, folded. */
  if (addPanel && !S.shell.classic) addPanel.open = false;
  if (tools) tools.addEventListener('click', event => {
    const b = event.target.closest('button'); if (!b) return;
    const mode = { select: 'select', move: 'move', turn: 'rotate' }[b.dataset.shell || ''], run = b.dataset.toolRun;
    if (mode) C.gizmo(mode);
    else if (run === 'box') C.box();
    else if (run === 'scale') C.modal('scale');
    else if (run === 'measure') press('M', { shiftKey: true });
    else if (run === 'add') { if (open === 'add') closeMenu(false); else openMenu('add', event.detail === 0, b); }
    later();
  });
  if (foldSide) foldSide.addEventListener('click', () => { C.region('side'); later(); });
  if (foldTools) foldTools.addEventListener('click', () => { C.region('tools'); later(); });
  function syncRegions(s) {
    if (foldSide) { const t = s.sideFolded ? 'Show the side panel (N)' : 'Fold the side panel away (N)'; foldSide.textContent = s.sideFolded ? '‹' : '›'; foldSide.title = t; foldSide.setAttribute('aria-label', t); }
    if (foldTools) { const t = s.toolsFolded ? 'Show the tool column' : 'Fold the tool column away'; foldTools.textContent = s.toolsFolded ? '›' : '‹'; foldTools.title = t; foldTools.setAttribute('aria-label', t); }
    const flat = ballNav && ballNav.querySelector('[data-nav="ortho"]'); if (flat) flat.setAttribute('aria-pressed', String(!!S.camera.ortho));
    if (s.tour) settleBall(); else drawBall();
  }
  if (split) {
    split.addEventListener('pointerdown', event => {
      event.preventDefault(); split.setPointerCapture(event.pointerId); split.classList.add('dragging');
      const x0 = event.clientX, w0 = S.shell.sideWidth;
      const move = ev => C.sideWidth(w0 + (x0 - ev.clientX), false);
      const up = ev => { split.classList.remove('dragging'); split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); split.removeEventListener('pointercancel', up); C.sideWidth(w0 + (x0 - ev.clientX), true); global.dispatchEvent(new Event('resize')); later(); };
      split.addEventListener('pointermove', move); split.addEventListener('pointerup', up); split.addEventListener('pointercancel', up);
    });
    split.addEventListener('keydown', event => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return; event.preventDefault(); event.stopPropagation(); C.sideWidth(S.shell.sideWidth + (event.key === 'ArrowLeft' ? 16 : -16), true); global.dispatchEvent(new Event('resize')); });
  }

  /* Axis ball: the three axes as the view sees them (X red, Y green, Z blue; the far ends are rings). Click an end to
     look along that axis in a flat view; drag the ball to turn the view. The buttons under it zoom, move the view and
     switch between a flat view and perspective. It is redrawn only when the view has changed. */
  const AX = { x: '#ff3352', y: '#8bdc00', z: '#2890ff' };
  const LOOK = { 'X': [90, 0, 'View from the right'], '-X': [-90, 0, 'View from the left'], 'Y': [180, 0, 'View from the back'], '-Y': [0, 0, 'View from the front'], 'Z': [0, 90, 'View from the top'], '-Z': [0, -90, 'View from below'] };
  const FLAT = 0.77;   /* a flat view this many times the distance tall shows about what the perspective view showed */
  let ballKey = '', kicked = false, settleUntil = 0, settling = false;
  function drawBall() {
    if (!ball || rootEl.classList.contains('classic-bars')) return;
    const cam = S.camera, key = `${cam.yaw.toFixed(1)}|${cam.pitch.toFixed(1)}`;
    if (key === ballKey) return;
    ballKey = key;
    /* Drawn from the picture's own directions (right, up, toward the viewer), so the ball cannot disagree with the 3D view. */
    const b = S.viewBasis, R = 30, c = 42, parts = [];
    [['x', 'X'], ['y', 'Y'], ['z', 'Z']].forEach(([id, label], i) => [1, -1].forEach(sign => parts.push({ id, label, sign, x: c + b.right[i] * R * sign, y: c - b.up[i] * R * sign, d: b.toward[i] * sign })));
    parts.sort((a, b) => a.d - b.d);
    ball.innerHTML = '<svg viewBox="0 0 84 84">' + parts.map(q => {
      const col = AX[q.id], name = (q.sign > 0 ? '' : '-') + q.label, x = q.x.toFixed(1), y = q.y.toFixed(1);
      return (q.sign > 0 ? `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>` : '')
        + `<g data-axis="${name}" role="button" tabindex="0" aria-label="${LOOK[name][2]}"><title>${LOOK[name][2]}</title>`
        + (q.sign > 0 ? `<circle cx="${x}" cy="${y}" r="8.5" fill="${col}"/><text x="${x}" y="${(q.y + 3.2).toFixed(1)}" font-size="9" font-weight="700" text-anchor="middle" fill="#111" style="pointer-events:none">${q.label}</text>`
          : `<circle cx="${x}" cy="${y}" r="7" fill="${col}" fill-opacity=".3" stroke="${col}" stroke-width="1.3"/>`) + '</g>';
    }).join('') + '</svg>';
  }
  function settleBall() { settleUntil = global.performance.now() + 750; if (settling) return; settling = true; (function tick() { drawBall(); if (global.performance.now() < settleUntil) global.requestAnimationFrame(tick); else settling = false; })(); }
  function kickBall() { if (kicked) return; kicked = true; global.requestAnimationFrame(() => { kicked = false; drawBall(); }); }
  function lookAlong(name) {
    const v = LOOK[name]; if (!v) return;
    const cam = S.camera;
    S.setCamera({ yaw: v[0], pitch: v[1], ortho: true, orthoHeight: cam.ortho ? cam.orthoHeight : Math.max(4, cam.dist * FLAT) });
    settleBall(); later();
  }
  function flatOrPerspective() { const cam = S.camera; S.setCamera(cam.ortho ? { ortho: false, dist: Math.max(2, cam.orthoHeight / FLAT) } : { ortho: true, orthoHeight: Math.max(4, cam.dist * FLAT) }); settleBall(); later(); }
  function zoomBy(k) { const cam = S.camera; S.setCamera(cam.ortho ? { orthoHeight: Math.max(2, Math.min(900, cam.orthoHeight * k)) } : { dist: Math.max(2, Math.min(400, cam.dist * k)) }); }
  function panBy(dx, dy, from) {
    const c0 = from || S.camera, yaw = c0.yaw * Math.PI / 180, p = c0.pitch * Math.PI / 180, s = (c0.ortho ? c0.orthoHeight : c0.dist) * 0.0016;
    const right = [Math.cos(yaw), Math.sin(yaw), 0], up = [-Math.sin(yaw) * Math.sin(p), Math.cos(yaw) * Math.sin(p), Math.cos(p)];
    S.setCamera({ target: [0, 1, 2].map(i => c0.target[i] - right[i] * dx * s + up[i] * dy * s) });
  }
  if (ball) {
    let dragBall = null;
    ball.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      const cam = S.camera, g = event.target.closest('[data-axis]');
      dragBall = { x: event.clientX, y: event.clientY, yaw: cam.yaw, pitch: cam.pitch, moved: false, axis: g ? g.dataset.axis : '' };
      ball.setPointerCapture(event.pointerId); event.preventDefault();
    });
    ball.addEventListener('pointermove', event => {
      if (!dragBall) return;
      const dx = event.clientX - dragBall.x, dy = event.clientY - dragBall.y;
      if (!dragBall.moved && Math.hypot(dx, dy) < 4) return;
      const cam = S.camera, next = { yaw: dragBall.yaw - dx * 0.6, pitch: Math.max(-89.9, Math.min(89.9, dragBall.pitch + dy * 0.6)) };
      if (!dragBall.moved && cam.ortho) { next.ortho = false; next.dist = Math.max(2, cam.orthoHeight / FLAT); }
      dragBall.moved = true; ball.classList.add('dragging');
      S.setCamera(next); drawBall();
    });
    const endBall = () => { if (!dragBall) return; const d = dragBall; dragBall = null; ball.classList.remove('dragging'); if (!d.moved && d.axis) lookAlong(d.axis); later(); };
    ball.addEventListener('pointerup', endBall); ball.addEventListener('pointercancel', endBall);
    ball.addEventListener('keydown', event => { const g = event.target.closest('[data-axis]'); if (g && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); lookAlong(g.dataset.axis); } });
  }
  if (ballNav) {
    const icon = d => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
    ballNav.innerHTML = `<button type="button" data-nav="zoom" title="Zoom: drag up or down" aria-label="Zoom the view: drag up or down, or use the up and down arrow keys">${icon('<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2 14 14M5 7h4M7 5v4"/>')}</button>`
      + `<button type="button" data-nav="pan" title="Move the view: drag" aria-label="Move the view: drag, or use the arrow keys">${icon('<path d="M8 1.500v13M1.500 8h13M8 1.500 6.200 3.500M8 1.500l1.800 2M8 14.500l-1.800-2M8 14.500l1.800-2M1.500 8l2-1.800M1.500 8l2 1.800M14.500 8l-2-1.800M14.500 8l-2 1.800"/>')}</button>`
      + `<button type="button" data-nav="ortho" aria-pressed="false" title="Flat view or perspective" aria-label="Flat view or perspective">${icon('<path d="M2 4.500h12M2 8h12M2 11.500h12M4.500 2v12M8 2v12M11.500 2v12"/>')}</button>`;
    let dragNav = null, justDragged = false;
    ballNav.addEventListener('pointerdown', event => {
      const b = event.target.closest('[data-nav]'); if (!b || event.button !== 0 || b.dataset.nav === 'ortho') return;
      const cam = S.camera;
      dragNav = { kind: b.dataset.nav, x: event.clientX, y: event.clientY, moved: false, cam: { dist: cam.dist, orthoHeight: cam.orthoHeight, target: cam.target.slice(), yaw: cam.yaw, pitch: cam.pitch, ortho: cam.ortho } };
      b.setPointerCapture(event.pointerId);
    });
    ballNav.addEventListener('pointermove', event => {
      if (!dragNav) return;
      const dx = event.clientX - dragNav.x, dy = event.clientY - dragNav.y, c0 = dragNav.cam;
      if (!dragNav.moved && Math.hypot(dx, dy) < 3) return;
      dragNav.moved = true;
      if (dragNav.kind === 'zoom') { const k = Math.exp(dy * 0.01); S.setCamera(c0.ortho ? { orthoHeight: Math.max(2, Math.min(900, c0.orthoHeight * k)) } : { dist: Math.max(2, Math.min(400, c0.dist * k)) }); }
      else panBy(dx, dy, c0);
    });
    const endNav = () => { if (!dragNav) return; justDragged = dragNav.moved; dragNav = null; later(); };
    ballNav.addEventListener('pointerup', endNav); ballNav.addEventListener('pointercancel', endNav);
    ballNav.addEventListener('click', event => {
      const b = event.target.closest('[data-nav]'); if (!b) return;
      if (justDragged) { justDragged = false; return; }
      if (b.dataset.nav === 'ortho') flatOrPerspective(); else if (b.dataset.nav === 'zoom') zoomBy(0.8);
      later();
    });
    /* Arrow keys on these buttons zoom or move the view; they stay here, so the Stage does not nudge things under them. */
    ballNav.addEventListener('keydown', event => {
      const b = event.target.closest('[data-nav]'), k = event.key; if (!b || !/^Arrow/.test(k)) return;
      event.preventDefault(); event.stopPropagation();
      if (b.dataset.nav === 'zoom') zoomBy(k === 'ArrowUp' ? 0.9 : k === 'ArrowDown' ? 1.1 : 1);
      else if (b.dataset.nav === 'pan') panBy(k === 'ArrowLeft' ? 40 : k === 'ArrowRight' ? -40 : 0, k === 'ArrowUp' ? 40 : k === 'ArrowDown' ? -40 : 0);
    });
  }
  /* The view also changes from the picture, the keys and the menus: redraw the ball after those, never on a timer of its own. */
  doc.addEventListener('pointermove', event => { if (event.buttons) kickBall(); }, true);
  doc.addEventListener('wheel', kickBall, { capture: true, passive: true });
  doc.addEventListener('keydown', settleBall, true); doc.addEventListener('click', settleBall, true);
  sync();

  global.ShowaveStageShell = Object.freeze({ open: openMenu, close: closeMenu, get openMenu() { return open; }, menus, sync, lookAlong, get ball() { return ballKey; } });
})(typeof window !== 'undefined' ? window : globalThis);
