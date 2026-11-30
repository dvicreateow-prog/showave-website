/* SHOWAVE Forge: behaviour.
   Forge (Preview) lays nodes out on a patch. It does not join nodes, save patches or make a picture yet, and this
   file contains nothing that pretends to: every command here does what its name says, and can be undone. */
(() => {
'use strict';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const icon = name => { try { const I = window.OpenLiveControlIcons; return I && I.has(name) ? I.create(name, document) : null; } catch (_) { return null; } };
const value = t => FORGE_VALUES[t] || { label: t, color: '#888888' };
const groupOf = name => FORGE_GROUPS.find(g => g.group === name) || FORGE_GROUPS[FORGE_GROUPS.length - 1];
const KINDS = FORGE_GROUPS.flatMap(g => g.items.map(kind => ({ kind, group: g.group, color: g.color })));
function portsOf(kind, group) { const g = groupOf(group), own = FORGE_KIND_PORTS[kind] || {}; return { ins: (own.in || g.in).slice(), outs: (own.out || g.out).slice() }; }

const S = { zoom: 1, pan: { x: 0, y: 0 }, sel: null, nextId: 100, name: FORGE_EXAMPLE.name, dropAt: null, spot: 0, moved: false };
const graph = { nodes: [], cords: [] };
const wrap = $('#canvasWrap'), layer = $('#nodes'), svg = $('#wires');
const byId = id => graph.nodes.find(n => n.id === id);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/* ---------- one line of feedback in the status bar ---------- */
let sayTimer = 0;
function say(text) { const s = $('#forgeSay'); s.textContent = text; clearTimeout(sayTimer); if (text) sayTimer = setTimeout(() => { s.textContent = ''; }, 7000); }

/* ---------- undo and redo: a copy of the patch before each change ---------- */
const history = { past: [], future: [] };
const snapshot = () => JSON.stringify({ name: S.name, nextId: S.nextId, sel: S.sel ? S.sel.id : null, cords: graph.cords,
  nodes: graph.nodes.map(n => ({ id: n.id, kind: n.kind, group: n.group, name: n.name, color: n.color, x: n.x, y: n.y, ins: n.ins, outs: n.outs, off: n.off })) });
function remember() { history.past.push(snapshot()); if (history.past.length > 80) history.past.shift(); history.future.length = 0; syncHistory(); }
function restore(text) {
  const d = JSON.parse(text);
  layer.textContent = ''; graph.nodes = []; graph.cords = d.cords; S.nextId = d.nextId; S.sel = null;
  d.nodes.forEach(build);
  namePatch(d.name); select(byId(d.sel) || null); refresh();
}
function undo() { if (!history.past.length) return; history.future.push(snapshot()); restore(history.past.pop()); syncHistory(); say('Undone'); }
function redo() { if (!history.future.length) return; history.past.push(snapshot()); restore(history.future.pop()); syncHistory(); say('Redone'); }
function syncHistory() { $('#undoBtn').disabled = !history.past.length; $('#redoBtn').disabled = !history.future.length; }

/* ---------- menus ---------- */
const open = [];
function closeMenus(from = 0) {
  while (open.length > from) open.pop().remove();
  if (!from) $$('.menu-top.open').forEach(t => { t.classList.remove('open'); t.setAttribute('aria-expanded', 'false'); });
}
const focusFirst = d => { const f = d && d.querySelector('.dd-item:not(.disabled), .swatch'); if (f) f.focus(); };
function swatch(c, pick) {
  const s = el('span', 'swatch' + (c === 'none' ? ' none' : '')); if (c !== 'none') s.style.background = c;
  s.tabIndex = 0; s.setAttribute('role', 'button'); s.setAttribute('aria-label', c === 'none' ? 'The colour of its group' : 'Colour ' + c);
  if (c === 'none') s.title = 'The colour of its group';
  s.addEventListener('click', pick);
  s.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  return s;
}
function dropdown(items, x, y, level = 0, opener = null) {
  closeMenus(level);
  const d = el('div', 'dropdown'); d.setAttribute('role', 'menu');
  for (const it of items) {
    if (it.sep) { d.appendChild(el('div', 'dd-sep')); continue; }
    if (it.hdr) { d.appendChild(el('div', 'dd-hdr', it.hdr)); continue; }
    if (it.colors) {
      const row = el('div', 'dd-colors'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Node colour');
      FORGE_COLORS.forEach(c => row.appendChild(swatch(c, () => { closeMenus(); it.colors(c); })));
      d.appendChild(row); continue;
    }
    const dis = typeof it.dis === 'function' ? it.dis() : !!it.dis;
    const e = el('div', 'dd-item' + (dis ? ' disabled' : '')); e.setAttribute('role', 'menuitem'); e.tabIndex = -1;
    if (dis) e.setAttribute('aria-disabled', 'true');
    e.append(el('span', 'chk', it.on ? '✓' : ''), el('span', '', it.l));
    if (it.k) e.appendChild(el('span', 'kbd', it.k));
    if (it.sub) {
      e.appendChild(el('span', 'arrow', '▸')); e.setAttribute('aria-haspopup', 'menu');
      e._open = () => { const r = e.getBoundingClientRect(); return dropdown(typeof it.sub === 'function' ? it.sub() : it.sub, r.right - 2, r.top - 3, level + 1, e); };
      e.addEventListener('mouseenter', e._open); e.addEventListener('click', e._open);
    } else {
      e.addEventListener('mouseenter', () => closeMenus(level + 1));
      if (!dis) { e._run = () => { closeMenus(); it.run(); }; e.addEventListener('click', e._run); }
    }
    d.appendChild(e);
  }
  d.addEventListener('keydown', ev => {
    const rows = [...d.querySelectorAll('.dd-item:not(.disabled), .swatch')], here = document.activeElement, at = rows.indexOf(here);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { const next = rows[(at + (ev.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]; if (next) next.focus(); }
    else if ((ev.key === 'Enter' || ev.key === ' ') && here && here._open) focusFirst(here._open());
    else if ((ev.key === 'Enter' || ev.key === ' ') && here && here._run) here._run();
    else if (ev.key === 'ArrowRight' && here && here._open) focusFirst(here._open());
    else if (ev.key === 'ArrowLeft' && level) { closeMenus(level); if (opener) opener.focus(); }
    else if (ev.key === 'Escape') { closeMenus(level); if (opener) opener.focus(); }
    else return;
    ev.preventDefault(); ev.stopPropagation();
  });
  document.body.appendChild(d);
  const r = d.getBoundingClientRect();
  d.style.left = Math.max(0, Math.min(x, innerWidth - r.width - 4)) + 'px';
  d.style.top = Math.max(0, Math.min(y, innerHeight - r.height - 4)) + 'px';
  open.push(d); return d;
}
addEventListener('mousedown', e => { if (!e.target.closest('.dropdown') && !e.target.closest('.menu-top')) closeMenus(); }, true);

const MENUS = [
  { label: 'Edit', items: () => [
    { l: 'Undo', k: 'Ctrl+Z', run: undo, dis: !history.past.length },
    { l: 'Redo', k: 'Ctrl+Shift+Z', run: redo, dis: !history.future.length },
    { sep: 1 },
    { l: 'Add node…', k: 'Shift+A', run: () => openAdd() },
    { l: 'Rename', k: 'F2', run: rename, dis: !S.sel },
    { l: 'Duplicate', k: 'Ctrl+D', run: duplicate, dis: !S.sel },
    { l: 'Delete', k: 'Del', run: remove, dis: !S.sel },
    { sep: 1 },
    { l: 'Find node', k: 'Ctrl+F', run: find },
    { l: 'Tidy', k: 'Ctrl+L', run: tidy, dis: !graph.nodes.length }
  ] },
  { label: 'View', items: () => [
    { l: 'Zoom in', k: 'Ctrl++', run: () => zoomBy(1.25) },
    { l: 'Zoom out', k: 'Ctrl+-', run: () => zoomBy(0.8) },
    { l: 'Fit', k: 'Ctrl+0', run: () => fit() },
    { l: '100%', k: 'Ctrl+1', run: () => zoomTo(1) }
  ] }
];
MENUS.forEach(m => {
  const t = el('div', 'menu-top', m.label);
  t.setAttribute('role', 'menuitem'); t.setAttribute('aria-haspopup', 'menu'); t.setAttribute('aria-expanded', 'false'); t.tabIndex = 0;
  const show = () => { closeMenus(); t.classList.add('open'); t.setAttribute('aria-expanded', 'true'); const r = t.getBoundingClientRect(); return dropdown(m.items(), r.left, r.bottom + 1, 0, t); };
  t.addEventListener('mousedown', e => { if (e.button !== 0) return; e.preventDefault(); t.focus({ preventScroll: true }); if (t.classList.contains('open')) closeMenus(); else show(); });
  t.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); focusFirst(show()); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const tops = $$('#menubarMenus .menu-top'), next = tops[(tops.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1) + tops.length) % tops.length]; e.preventDefault(); closeMenus(); next.focus(); }
    else if (e.key === 'Escape') closeMenus();
  });
  t.addEventListener('mouseenter', () => { if (open.length && $('.menu-top.open') && !t.classList.contains('open')) show(); });
  $('#menubarMenus').appendChild(t);
});

/* ---------- side tabs ---------- */
function showTab(pane, focus) {
  const tabs = $('#sideTabs');
  tabs.querySelectorAll('.ptab').forEach(x => { const on = x.dataset.pane === pane; x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; if (on && focus) x.focus({ preventScroll: true }); });
  $$('.w-side .pane').forEach(p => p.classList.toggle('active', p.id === pane));
}
(() => {
  const tabs = $('#sideTabs'), items = [...tabs.querySelectorAll('.ptab')];
  tabs.setAttribute('role', 'tablist');
  items.forEach(t => { t.setAttribute('role', 'tab'); t.setAttribute('aria-controls', t.dataset.pane); $('#' + t.dataset.pane).setAttribute('role', 'tabpanel'); });
  tabs.addEventListener('click', e => { const t = e.target.closest('.ptab'); if (t) showTab(t.dataset.pane, false); });
  tabs.addEventListener('keydown', e => {
    const at = items.indexOf(e.target.closest('.ptab')); if (at < 0) return;
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : -2;
    if (to === -2) return;
    e.preventDefault(); showTab(items[(to + items.length) % items.length].dataset.pane, true);
  });
  showTab('pNode', false);
})();

/* ---------- nodes ---------- */
function port(n, type, i, dir) {
  const v = value(type), p = el('div', 'port' + (dir === 'out' ? ' out' : '') + (n.off.includes(dir + i) ? ' off' : ''));
  p.dataset[dir] = i; p.title = v.label + (dir === 'in' ? ' input' : ' output');
  const dot = el('span', 'dot'); dot.style.background = v.color;
  p.append(dot, document.createTextNode(v.label));
  return p;
}
function paint(n) {
  const g = groupOf(n.group), stripe = el('div', 'stripe'), h = el('h4'), ports = el('div', 'ports'), a = el('div', 'col'), b = el('div', 'col');
  stripe.style.background = n.color || g.color;
  h.append(el('span', '', n.name), el('span', 'cat', n.group));
  n.ins.forEach((t, i) => a.appendChild(port(n, t, i, 'in')));
  n.outs.forEach((t, i) => b.appendChild(port(n, t, i, 'out')));
  ports.append(a, b);
  n.el.textContent = ''; n.el.append(stripe, h, ports);
  n.el.setAttribute('aria-label', n.name + ', ' + n.group + ' node');
}
function build(d) {
  const n = { id: d.id, kind: d.kind, group: d.group, name: d.name || d.kind, color: d.color || null, x: d.x, y: d.y, ins: d.ins.slice(), outs: d.outs.slice(), off: (d.off || []).slice() };
  n.el = el('div', 'node'); n.el.style.left = n.x + 'px'; n.el.style.top = n.y + 'px'; n.el.tabIndex = 0; n.el.setAttribute('role', 'group'); n.el.dataset.id = n.id;
  paint(n); layer.appendChild(n.el); graph.nodes.push(n);
  return n;
}
function create(kind, group, x, y) { const p = portsOf(kind, group); return build({ id: S.nextId++, kind, group, x: Math.round(x), y: Math.round(y), ins: p.ins, outs: p.outs }); }
function place(n) { n.el.style.left = n.x + 'px'; n.el.style.top = n.y + 'px'; }
const nodeAt = target => { const e = target.closest && target.closest('.node'); return e ? byId(+e.dataset.id) : null; };

function select(n) {
  S.sel = n || null;
  graph.nodes.forEach(x => x.el.classList.toggle('sel', x === S.sel));
  $('#nNone').hidden = !!S.sel; $('#nSect').hidden = !S.sel;
  if (S.sel) { if (document.activeElement !== $('#nName')) $('#nName').value = S.sel.name; $('#nKind').textContent = S.sel.kind + ' · ' + S.sel.group; }
  $('#selInfo').textContent = S.sel ? S.sel.name + ' · ' + S.sel.group : 'Nothing selected';
  $$('#listBody tr').forEach(tr => tr.classList.toggle('selected', !!S.sel && +tr.dataset.id === S.sel.id));
}

function drawCords() {
  /* plain pixels, measured from the cord layer's own corner: no viewBox, so the layer cannot shrink and cut cords off */
  const wr = svg.getBoundingClientRect();
  let out = '';
  for (const c of graph.cords) {
    const a = byId(c.from), b = byId(c.to); if (!a || !b) continue;
    const ap = a.el.querySelector('[data-out="' + c.fo + '"] .dot'), bp = b.el.querySelector('[data-in="' + c.ti + '"] .dot'); if (!ap || !bp) continue;
    const ar = ap.getBoundingClientRect(), br = bp.getBoundingClientRect();
    const x1 = ar.left - wr.left + ar.width / 2, y1 = ar.top - wr.top + ar.height / 2, x2 = br.left - wr.left + br.width / 2, y2 = br.top - wr.top + br.height / 2;
    const dx = Math.max(30 * S.zoom, Math.abs(x2 - x1) * 0.5);
    out += '<path d="M' + x1 + ',' + y1 + ' C' + (x1 + dx) + ',' + y1 + ' ' + (x2 - dx) + ',' + y2 + ' ' + x2 + ',' + y2 + '" fill="none" stroke="' + value(a.outs[c.fo]).color + '" stroke-width="1.6" opacity="0.85"/>';
  }
  svg.innerHTML = out;
}

/* ---------- what follows the patch: the count, the list, the controls ---------- */
function refresh() {
  $('#nodeCount').textContent = plural(graph.nodes.length, 'node');
  drawList(); drawControls(); drawCords();
}
function drawList() {
  const q = $('#listSearch').value.trim().toLowerCase(), body = $('#listBody'); body.textContent = '';
  const rows = graph.nodes.filter(n => !q || n.name.toLowerCase().includes(q) || n.kind.toLowerCase().includes(q));
  rows.forEach(n => {
    const tr = el('tr', S.sel === n ? 'selected' : ''); tr.dataset.id = n.id; tr.tabIndex = 0;
    tr.append(el('td', '', n.name), el('td', '', n.group));
    const go = () => { select(n); reveal(n); };
    tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    body.appendChild(tr);
  });
  $('#listNone').hidden = !!rows.length;
  $('#listNone').textContent = graph.nodes.length ? 'No node in this patch matches.' : 'This patch has no nodes yet.';
}
function drawControls() {
  const box = $('#dashList'), inputs = graph.nodes.filter(n => n.group === 'Input'); box.textContent = '';
  inputs.forEach(n => {
    const row = el('div', 'prow forge-row'), v = value(n.outs[0]), dot = el('span', 'dot'); dot.style.background = v.color; row.tabIndex = 0;
    row.append(el('label', '', n.name), dot, el('span', 'forge-kind', v.label));
    const go = () => { select(n); reveal(n); };
    row.addEventListener('click', go); row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    box.appendChild(row);
  });
  $('#dashNone').hidden = !!inputs.length;
}

/* ---------- commands ---------- */
function nextSpot() {
  const r = wrap.getBoundingClientRect(), k = S.spot++ % 8;
  return { x: (r.width / 2 - S.pan.x) / S.zoom - 70 + k * 26, y: (r.height / 2 - S.pan.y) / S.zoom - 50 + k * 26 };
}
function addKind(kind, x, y) {
  const info = KINDS.find(k => k.kind === kind); if (!info) return null;
  const at = x === undefined ? nextSpot() : { x, y };
  remember();
  const n = create(info.kind, info.group, at.x, at.y);
  select(n); refresh(); say('Added ' + n.name);
  return n;
}
function rename() { if (!S.sel) return; showTab('pNode', false); const f = $('#nName'); f.focus(); f.select(); }
function duplicate() {
  if (!S.sel) return; const s = S.sel; remember();
  const n = build({ id: S.nextId++, kind: s.kind, group: s.group, name: s.name, color: s.color, x: s.x + 30, y: s.y + 30, ins: s.ins, outs: s.outs, off: s.off });
  select(n); refresh(); say('Duplicated ' + n.name);
}
function remove() {
  if (!S.sel) return; const n = S.sel; remember();
  graph.cords = graph.cords.filter(c => c.from !== n.id && c.to !== n.id);
  n.el.remove(); graph.nodes = graph.nodes.filter(x => x !== n);
  select(null); refresh(); say('Deleted ' + n.name + '. Ctrl+Z brings it back.');
}
function find() { showTab('pPatch', false); const f = $('#listSearch'); f.focus(); f.select(); }
function recolor(c) { if (!S.sel) return; remember(); S.sel.color = c === 'none' ? null : c; S.sel.el.querySelector('.stripe').style.background = S.sel.color || groupOf(S.sel.group).color; }
function setPorts(n, change) { remember(); change(); paint(n); n.el.classList.toggle('sel', n === S.sel); drawCords(); }
function tidy() {
  if (!graph.nodes.length) return; remember();
  /* Columns follow the cords from left to right. In each column a node sits level with the middle of the nodes that
     feed it, so cords run straight and clear of other nodes; nodes never overlap. Nodes with no cord at all wait in
     rows underneath. */
  const GAP = 24, COLUMN_GAP = 64;
  const depth = new Map(), busy = new Set();
  const deep = n => { if (depth.has(n.id)) return depth.get(n.id); if (busy.has(n.id)) return 0; busy.add(n.id);
    const from = graph.cords.filter(c => c.to === n.id).map(c => byId(c.from)).filter(Boolean), v = from.length ? 1 + Math.max(...from.map(deep)) : 0; depth.set(n.id, v); return v; };
  const joined = graph.nodes.filter(n => graph.cords.some(c => c.from === n.id || c.to === n.id)), loose = graph.nodes.filter(n => !joined.includes(n));
  joined.forEach(deep);
  const cols = []; joined.forEach(n => { (cols[depth.get(n.id)] = cols[depth.get(n.id)] || []).push(n); });
  const middle = n => n.y + n.el.offsetHeight / 2;
  let x = 30, bottom = 30;
  cols.forEach((col, i) => {
    if (!col) return;
    const want = new Map(col.map(n => {
      const from = graph.cords.filter(c => c.to === n.id).map(c => byId(c.from)).filter(m => m && depth.get(m.id) < i);
      return [n.id, i && from.length ? from.reduce((s, m) => s + middle(m), 0) / from.length - n.el.offsetHeight / 2 : n.y];
    }));
    col.sort((a, b) => want.get(a.id) - want.get(b.id) || a.y - b.y);
    let y = 40, wide = 0;
    col.forEach(n => { n.x = x; n.y = Math.round(Math.max(i ? want.get(n.id) : y, y)); place(n); y = n.y + n.el.offsetHeight + GAP; wide = Math.max(wide, n.el.offsetWidth); });
    x += wide + COLUMN_GAP; bottom = Math.max(bottom, y);
  });
  let lx = 30, ly = bottom + 16, tall = 0;
  loose.forEach((n, i) => { if (i && i % 5 === 0) { lx = 30; ly += tall + 20; tall = 0; } n.x = lx; n.y = ly; place(n); lx += n.el.offsetWidth + 24; tall = Math.max(tall, n.el.offsetHeight); });
  drawCords(); fit(true); say('Tidied ' + plural(graph.nodes.length, 'node') + '. Ctrl+Z puts them back.');
}

/* ---------- the view: zoom, fit, move ---------- */
let grid = null;
function readGrid() {
  wrap.style.backgroundSize = ''; wrap.style.backgroundPosition = '';
  const c = getComputedStyle(wrap), pairs = s => s.split(',').map(p => p.trim().split(/\s+/).map(parseFloat));
  const size = pairs(c.backgroundSize), pos = pairs(c.backgroundPosition), ok = list => list.every(p => p.length === 2 && p.every(Number.isFinite));
  grid = ok(size) && ok(pos) && size.length === pos.length ? { size, pos } : null;
}
function apply() {
  layer.style.transform = 'translate(' + S.pan.x + 'px,' + S.pan.y + 'px) scale(' + S.zoom + ')';
  $('#zLevel').textContent = Math.round(S.zoom * 100) + '%';
  if (grid) {
    wrap.style.backgroundSize = grid.size.map(p => p[0] * S.zoom + 'px ' + p[1] * S.zoom + 'px').join(', ');
    wrap.style.backgroundPosition = grid.pos.map(p => (p[0] * S.zoom + S.pan.x) + 'px ' + (p[1] * S.zoom + S.pan.y) + 'px').join(', ');
  }
  drawCords();
}
function zoomAt(z, cx, cy) {
  const r = wrap.getBoundingClientRect(), px = cx === undefined ? r.width / 2 : cx - r.left, py = cy === undefined ? r.height / 2 : cy - r.top, z1 = clamp(z, 0.25, 4);
  S.pan.x = px - (px - S.pan.x) * (z1 / S.zoom); S.pan.y = py - (py - S.pan.y) * (z1 / S.zoom); S.zoom = z1; S.moved = true; apply();
}
const zoomBy = (f, cx, cy) => zoomAt(S.zoom * f, cx, cy);
const zoomTo = z => zoomAt(z);
function bounds() {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  graph.nodes.forEach(n => { l = Math.min(l, n.x); t = Math.min(t, n.y); r = Math.max(r, n.x + n.el.offsetWidth); b = Math.max(b, n.y + n.el.offsetHeight); });
  return { l, t, w: r - l, h: b - t };
}
/* Fit shows every node. With `whenNeeded` it leaves the view alone if every node is already in sight. */
function fit(whenNeeded) {
  const r = wrap.getBoundingClientRect(), m = 36; if (!r.width || !r.height) return;
  if (!graph.nodes.length) { if (!whenNeeded) { S.zoom = 1; S.pan = { x: 0, y: 0 }; apply(); } return; }
  const b = bounds();
  if (whenNeeded) {
    const inSight = b.l * S.zoom + S.pan.x >= 0 && b.t * S.zoom + S.pan.y >= 0 && (b.l + b.w) * S.zoom + S.pan.x <= r.width && (b.t + b.h) * S.zoom + S.pan.y <= r.height;
    if (inSight) return;
  }
  S.zoom = clamp(Math.min(1, (r.width - 2 * m) / b.w, (r.height - 2 * m) / b.h), 0.25, 1);
  S.pan.x = Math.round((r.width - b.w * S.zoom) / 2 - b.l * S.zoom); S.pan.y = Math.round(Math.max(m, (r.height - b.h * S.zoom) / 2) - b.t * S.zoom);
  apply();
}
function reveal(n) {
  const r = wrap.getBoundingClientRect(), x = n.x * S.zoom + S.pan.x, y = n.y * S.zoom + S.pan.y, w = n.el.offsetWidth * S.zoom, h = n.el.offsetHeight * S.zoom;
  if (x >= 0 && y >= 0 && x + w <= r.width && y + h <= r.height) return;
  S.pan.x = Math.round(r.width / 2 - (n.x + n.el.offsetWidth / 2) * S.zoom); S.pan.y = Math.round(r.height / 2 - (n.y + n.el.offsetHeight / 2) * S.zoom); S.moved = true; apply();
}
const toPatch = (cx, cy) => { const r = wrap.getBoundingClientRect(); return { x: (cx - r.left - S.pan.x) / S.zoom, y: (cy - r.top - S.pan.y) / S.zoom }; };

/* ---------- pointer on the patch ---------- */
let space = false;
layer.addEventListener('mousedown', e => {
  const n = nodeAt(e.target); if (!n || e.button !== 0 || space) return;
  if (e.target.closest('.port')) { select(n); say('Joining nodes is not built yet in this preview.'); return; }
  select(n);
  const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y; let moved = false;
  const move = ev => {
    if (!moved) { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 3) return; moved = true; remember(); }
    n.x = Math.round(ox + (ev.clientX - sx) / S.zoom); n.y = Math.round(oy + (ev.clientY - sy) / S.zoom); place(n); drawCords();
  };
  const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
  addEventListener('mousemove', move); addEventListener('mouseup', up);
});
layer.addEventListener('focusin', e => { const n = nodeAt(e.target); if (n && n !== S.sel) select(n); });
layer.addEventListener('dblclick', e => { const n = nodeAt(e.target); if (n && e.target.closest('h4')) { e.stopPropagation(); select(n); rename(); } });
layer.addEventListener('contextmenu', e => {
  const n = nodeAt(e.target); if (!n) return;
  e.preventDefault(); e.stopPropagation(); select(n);
  const portItems = () => {
    const rows = [{ l: 'Hide all', run: () => setPorts(n, () => { n.off = n.ins.map((_, i) => 'in' + i).concat(n.outs.map((_, i) => 'out' + i)); }) },
      { l: 'Show all', run: () => setPorts(n, () => { n.off = []; }) }];
    const one = (dir, t, i) => ({ l: value(t).label + (dir === 'in' ? ' input' : ' output'), on: !n.off.includes(dir + i),
      run: () => setPorts(n, () => { n.off = n.off.includes(dir + i) ? n.off.filter(k => k !== dir + i) : n.off.concat(dir + i); }) });
    if (n.ins.length || n.outs.length) rows.push({ sep: 1 });
    n.ins.forEach((t, i) => rows.push(one('in', t, i))); n.outs.forEach((t, i) => rows.push(one('out', t, i)));
    return rows;
  };
  dropdown([{ l: 'Rename', k: 'F2', run: rename }, { l: 'Duplicate', k: 'Ctrl+D', run: duplicate }, { l: 'Delete', k: 'Del', run: remove }, { sep: 1 },
    { l: 'Ports', sub: portItems, dis: !(n.ins.length || n.outs.length) }, { sep: 1 }, { colors: recolor }], e.clientX, e.clientY);
});
wrap.addEventListener('mousedown', e => {
  if (e.target.closest('.node') || e.target.closest('.w-tr')) return;
  if (space || e.button === 1) {
    e.preventDefault(); const sx = e.clientX, sy = e.clientY, p = { x: S.pan.x, y: S.pan.y };
    const move = ev => { S.pan.x = p.x + (ev.clientX - sx); S.pan.y = p.y + (ev.clientY - sy); S.moved = true; apply(); };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
    addEventListener('mousemove', move); addEventListener('mouseup', up); return;
  }
  if (e.button === 0) select(null);
});
wrap.addEventListener('dblclick', e => { if (e.target.closest('.node') || e.target.closest('.w-tr')) return; openAdd(toPatch(e.clientX, e.clientY)); });
wrap.addEventListener('contextmenu', e => {
  if (e.target.closest('.node') || e.target.closest('.w-tr')) return;
  e.preventDefault(); const at = toPatch(e.clientX, e.clientY);
  dropdown([{ l: 'Add node here…', run: () => openAdd(at) }, { sep: 1 }, { l: 'Fit', k: 'Ctrl+0', run: () => fit() }, { l: 'Tidy', k: 'Ctrl+L', run: tidy, dis: !graph.nodes.length }], e.clientX, e.clientY);
});
wrap.addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); }, { passive: false });

/* ---------- the zoom control in the corner ---------- */
$('#zIn').addEventListener('click', () => zoomBy(1.25));
$('#zOut').addEventListener('click', () => zoomBy(0.8));
$('#zLevel').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  focusFirst(dropdown([25, 50, 100, 200, 400].map(v => ({ l: v + '%', on: Math.round(S.zoom * 100) === v, run: () => zoomTo(v / 100) })).concat([{ sep: 1 }, { l: 'Fit', k: 'Ctrl+0', run: () => fit() }]), r.left - 40, r.bottom + 4, 0, e.currentTarget));
});

/* ---------- the library ---------- */
const lib = $('#library');
FORGE_GROUPS.forEach(g => {
  const head = el('div', 'tgroup', g.group); head.dataset.group = g.group; lib.appendChild(head);
  g.items.forEach(kind => {
    const item = el('div', 'titem'), dot = el('span', 'dot'); dot.style.background = g.color;
    item.dataset.kind = kind; item.dataset.group = g.group; item.draggable = true; item.tabIndex = 0;
    item.append(dot, el('span', '', kind)); lib.appendChild(item);
  });
});
const pick = item => { lib.querySelectorAll('.titem.selected').forEach(x => x.classList.remove('selected')); item.classList.add('selected'); };
lib.addEventListener('click', e => { const item = e.target.closest('.titem'); if (item) pick(item); });
lib.addEventListener('dblclick', e => { const item = e.target.closest('.titem'); if (item) addKind(item.dataset.kind); });
lib.addEventListener('keydown', e => { const item = e.target.closest('.titem'); if (item && e.key === 'Enter') { e.preventDefault(); pick(item); addKind(item.dataset.kind); } });
$('#libSearch').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase(); let any = false;
  FORGE_GROUPS.forEach(g => {
    let shown = 0;
    lib.querySelectorAll('.titem[data-group="' + g.group + '"]').forEach(i => { const on = !q || i.dataset.kind.toLowerCase().includes(q); i.hidden = !on; if (on) shown++; });
    lib.querySelector('.tgroup[data-group="' + g.group + '"]').hidden = !shown; any = any || !!shown;
  });
  $('#libNone').hidden = any;
});
let dragKind = null;
lib.addEventListener('dragstart', e => { const item = e.target.closest('.titem'); if (!item) return; dragKind = item.dataset.kind; e.dataTransfer.effectAllowed = 'copy'; try { e.dataTransfer.setData('text/plain', dragKind); } catch (_) {} });
lib.addEventListener('dragend', () => { dragKind = null; wrap.classList.remove('drop'); });
wrap.addEventListener('dragover', e => { if (!dragKind) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; wrap.classList.add('drop'); });
wrap.addEventListener('dragleave', e => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('drop'); });
wrap.addEventListener('drop', e => { wrap.classList.remove('drop'); const kind = dragKind; dragKind = null; if (!kind) return; e.preventDefault(); const p = toPatch(e.clientX, e.clientY); addKind(kind, p.x - 16, p.y - 12); });

/* ---------- Add node: a search that opens on the patch ---------- */
function drawFound(q) {
  const box = $('#qsResults'); box.textContent = '';
  const found = KINDS.filter(k => k.kind.toLowerCase().includes(q.trim().toLowerCase()));
  found.forEach((k, i) => {
    const row = el('div', 'titem' + (i ? '' : ' selected')), dot = el('span', 'dot'); dot.style.background = k.color;
    row.dataset.kind = k.kind; row.append(dot, el('span', '', k.kind), el('span', 'forge-kind', k.group));
    row.addEventListener('click', () => addFound(k.kind));
    box.appendChild(row);
  });
  $('#qsNone').hidden = !!found.length;
}
function openAdd(at) { S.dropAt = at || null; $('#quickSearch').classList.add('show'); const f = $('#qsInput'); f.value = ''; drawFound(''); f.focus(); }
function closeAdd() { $('#quickSearch').classList.remove('show'); }
function addFound(kind) { closeAdd(); if (S.dropAt) addKind(kind, S.dropAt.x, S.dropAt.y); else addKind(kind); }
$('#qsInput').addEventListener('input', e => drawFound(e.target.value));
$('#qsInput').addEventListener('keydown', e => {
  const rows = $$('#qsResults .titem'), at = rows.findIndex(r => r.classList.contains('selected'));
  if (e.key === 'Enter') { e.preventDefault(); if (rows[at]) addFound(rows[at].dataset.kind); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!rows.length) return; const next = rows[(at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]; rows.forEach(r => r.classList.toggle('selected', r === next)); next.scrollIntoView({ block: 'nearest' }); }
});
$$('[data-qclose]').forEach(b => { b.addEventListener('click', closeAdd); b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closeAdd(); } }); });

/* ---------- sections fold from their heading ---------- */
$$('#wireRoot .sect > h3').forEach(h => {
  const body = h.parentElement.querySelector(':scope > .sect-body'); if (!body) return;
  h.tabIndex = 0; h.setAttribute('role', 'button'); h.setAttribute('aria-expanded', 'true');
  const fold = () => { const folded = h.parentElement.classList.toggle('folded'); h.setAttribute('aria-expanded', String(!folded)); };
  h.addEventListener('click', fold);
  h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fold(); } });
});
$('#quickSearch').addEventListener('mousedown', e => { if (e.target === e.currentTarget) closeAdd(); });

/* ---------- the tool row ---------- */
[['#undoBtn', 'undo'], ['#redoBtn', 'redo'], ['#addBtn', 'plus'], ['#findBtn', 'search'], ['#tidyBtn', 'autosize']].forEach(([sel, name]) => { const i = icon(name); if (i) { i.classList.add('forge-ic'); $(sel).prepend(i); } });
$('#undoBtn').addEventListener('click', undo); $('#redoBtn').addEventListener('click', redo);
$('#addBtn').addEventListener('click', () => openAdd()); $('#findBtn').addEventListener('click', find); $('#tidyBtn').addEventListener('click', tidy);

/* ---------- the Node and Patch panels ---------- */
FORGE_COLORS.forEach(c => $('#nColors').appendChild(swatch(c, () => recolor(c))));
let editing = false;
$('#nName').addEventListener('focus', () => { editing = false; });
$('#nName').addEventListener('input', e => {
  if (!S.sel) return; if (!editing) { remember(); editing = true; }
  S.sel.name = e.target.value.trim() || S.sel.kind;
  S.sel.el.querySelector('h4 span').textContent = S.sel.name; S.sel.el.setAttribute('aria-label', S.sel.name + ', ' + S.sel.group + ' node');
  $('#selInfo').textContent = S.sel.name + ' · ' + S.sel.group; drawList(); drawControls(); drawCords();
});
$('#nName').addEventListener('blur', e => { if (S.sel && !e.target.value.trim()) e.target.value = S.sel.name; });
$('#nName').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
function namePatch(name) { S.name = name; $('#patchName').textContent = name; if (document.activeElement !== $('#pName')) $('#pName').value = name; }
let naming = false;
$('#pName').addEventListener('focus', () => { naming = false; });
$('#pName').addEventListener('input', e => { if (!naming) { remember(); naming = true; } S.name = e.target.value.trim() || 'Untitled'; $('#patchName').textContent = S.name; });
$('#pName').addEventListener('blur', e => { if (!e.target.value.trim()) e.target.value = S.name; });
$('#pName').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
$('#listSearch').addEventListener('input', drawList);

/* ---------- keys ---------- */
addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable, k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape') {
    if (open.length) { const top = $('.menu-top.open'); closeMenus(); if (top) top.focus(); return; }
    if ($('#quickSearch').classList.contains('show')) { closeAdd(); return; }
    if (typing) { e.target.blur(); return; }
    select(null); return;
  }
  if (typing) return;
  if (e.code === 'Space' && !e.target.closest('button, .menu-top, .ptab, .titem, .swatch, tr, .forge-row')) { space = true; wrap.style.cursor = 'grab'; e.preventDefault(); return; }
  if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if (mod && k === 'y') { e.preventDefault(); redo(); }
  else if (mod && k === 'd') { e.preventDefault(); duplicate(); }
  else if (mod && k === 'f') { e.preventDefault(); find(); }
  else if (mod && k === 'l') { e.preventDefault(); tidy(); }
  else if (mod && e.key === '0') { e.preventDefault(); fit(); }
  else if (mod && e.key === '1') { e.preventDefault(); zoomTo(1); }
  else if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomBy(1.25); }
  else if (mod && e.key === '-') { e.preventDefault(); zoomBy(0.8); }
  else if (!mod && !e.altKey && e.shiftKey && k === 'a') { e.preventDefault(); openAdd(); }
  else if (e.key === 'F2') { e.preventDefault(); rename(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); remove(); }
});
addEventListener('keyup', e => { if (e.code === 'Space') { space = false; wrap.style.cursor = ''; } });
addEventListener('blur', () => { space = false; wrap.style.cursor = ''; });

/* ---------- start: the example patch ---------- */
FORGE_EXAMPLE.nodes.forEach(d => { const p = portsOf(d.kind, d.group); build({ id: d.id, kind: d.kind, group: d.group, x: d.x, y: d.y, ins: p.ins, outs: p.outs }); });
graph.cords = FORGE_EXAMPLE.cords.map(c => ({ from: c.from, fo: c.fo, to: c.to, ti: c.ti }));
namePatch(S.name); select(null); syncHistory(); refresh();
/* The panels settle after the page loads (the workspace lays its areas out); the patch is drawn again then, and
   brought into sight if the window is too small for it. Nothing here runs on a timer. */
const settle = () => { if (!S.moved) fit(true); drawCords(); };
addEventListener('resize', settle);
addEventListener('load', () => { readGrid(); apply(); settle(); });
addEventListener('openlive:appearancechange', () => requestAnimationFrame(() => { readGrid(); apply(); }));
requestAnimationFrame(drawCords);
})();
