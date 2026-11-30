/* SHOWAVE equipment records: the card and the spec sheet (kit equipment-passport-20261128, 2026-11-28).
   One record per product (showave-equipment-data.js), every figure with its source. This file draws it:
   - ShowaveEquipment.cardHtml(profileOrSlug): a short card (the product's own picture where DVI has made its 3D master,
     the key figures, and four plain badges: Body, Optics, DMX, DVI's own). '' when there is no record.
   - ShowaveEquipment.openSheet(slug): the whole record over the page, each figure with its source under it.
   - Any element with data-equipment-sheet="SLUG" opens the sheet when clicked.
   The Body badge asks the app which real bodies it holds (showave-fixture-models\index.json), so it says what the
   Stage will really draw here. Nothing here changes a light, a show or a file. */
(function (global) {
  'use strict';
  if (global.ShowaveEquipment) return;
  const doc = global.document, DATA = global.ShowaveEquipmentData || { products: {}, modelsAtBuild: [] };
  const P = DATA.products || {};
  /* Its own sheet, so any page that loads this file (the Show, the Stage, GSL5) draws the card the same way. */
  try {
    if (doc && !doc.querySelector('link[data-showave-equipment]')) {
      const link = doc.createElement('link'); link.rel = 'stylesheet'; link.href = 'showave-equipment.css?v=equipment-1'; link.dataset.showaveEquipment = '';
      (doc.head || doc.documentElement).appendChild(link);
    }
  } catch (_) { /* unstyled, still readable */ }
  let inApp = new Set(DATA.modelsAtBuild || []);
  try {
    fetch('showave-fixture-models/index.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null))
      .then(j => { if (j && j.models) inApp = new Set(Object.keys(j.models)); }).catch(() => {});
  } catch (_) { /* the list made at build time stands */ }

  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* Which product a profile is: an ACME mode carries its product; a slug is itself. */
  function slugOf(x) {
    if (!x) return '';
    if (typeof x === 'string') return P[x] ? x : (Object.values(P).find(p => p.modes.some(m => m.id === x)) || {}).slug || '';
    const source = x.source || {};
    if (source.product && P[source.product]) return source.product;
    const id = String(x.id || '');
    return (Object.values(P).find(p => p.modes.some(m => m.id === id)) || {}).slug || '';
  }
  const record = x => P[slugOf(x)] || null;
  const fig = (rec, label) => rec.figures.find(f => f.label === label);
  /* Which of ACME's papers a figure comes from, for the badge: the first one its source names. */
  const paperOf = source => ([[/leaflet|spec sheet/i, 'leaflet'], [/manual/i, 'user manual'], [/product page/i, 'product page'], [/dmx[- ]chart/i, 'DMX chart']]
    .find(([re]) => re.test(String(source))) || [null, 'stated'])[1];
  function family(rec) {
    const parts = String(rec.family || '').split(' · ');
    return parts.length === 2 && parts[0].toLowerCase() === parts[1].toLowerCase() ? parts[0] : rec.family;
  }
  function badges(rec) {
    const out = [], body = rec.body || {};
    if (body.master && inApp.has(rec.slug)) {
      const m = body.match;
      out.push({ tone: 'ok', text: 'Body: DVI master', title: 'DVI\'s own 3D master, built from ACME\'s drawings' + (m ? ` (outline match ${m.front}% front, ${m.side}% side)` : '') + '. The Stage draws this body.' });
    } else if (body.master) out.push({ tone: 'std', text: 'Body: DVI master, not in this app', title: 'DVI has made this light\'s 3D master, but this copy of SHOWAVE does not hold it yet; the Stage draws the standard shape.' });
    else out.push({ tone: 'std', text: 'Body: standard shape', title: 'No DVI master yet: the Stage draws a standard shape of this kind of light.' });
    const beam = fig(rec, 'Beam') || fig(rec, 'Zoom'), field = fig(rec, 'Field');
    if (beam) out.push({ tone: 'ok', text: 'Optics: ' + paperOf(beam.source), title: beam.source });
    else if (field) out.push({ tone: 'std', text: 'Optics: field angle only', title: field.source + '. ' + (rec.gaps.find(g => /^Beam angle/.test(g)) || '') });
    else out.push({ tone: 'gap', text: 'Beam angle: not stated', title: rec.gaps.find(g => /^Beam angle/.test(g)) || 'No beam angle in ACME\'s papers that SHOWAVE has read.' });
    const warn = (rec.dmxNotes || []).find(x => x.warn);
    if (warn) out.push({ tone: 'gap', text: 'DMX: check profile', title: warn.text });
    else out.push({ tone: 'ok', text: 'DMX: chart', title: rec.dmx.source + ' · ' + rec.modes.length + ' mode' + (rec.modes.length === 1 ? '' : 's') });
    if (body.owned) out.push({ tone: 'own', text: 'DVI\'s own', title: 'Listed as DVI\'s own on ' + body.owned + '.' });
    return out;
  }
  const badgesHtml = rec => '<div class="eq-badges">' + badges(rec).map(b => `<span class="eq-b ${b.tone}" title="${esc(b.title)}">${esc(b.text)}</span>`).join('') + '</div>';
  function keyFigures(rec) {
    return ['Beam', 'Zoom', 'Output', 'Weight', 'Power', 'Protection'].map(label => fig(rec, label)).filter(Boolean).map(f => f.short || f.value.replace(/^zoom /, '')).join(' · ');
  }
  function thumbHtml(rec, cls) {
    return rec.body && rec.body.thumb ? `<div class="${cls}" style="background-image:url('${esc(rec.body.thumb)}')" role="img" aria-label="${esc(rec.maker + ' ' + rec.name)}, DVI's 3D master"></div>`
      : `<div class="${cls} none" aria-hidden="true"><span>${esc((rec.family || '').split(' · ')[0] || 'Light')}</span></div>`;
  }
  function cardHtml(x) {
    const rec = record(x); if (!rec) return '';
    return `<div class="eq-card" data-equipment="${esc(rec.slug)}">${thumbHtml(rec, 'eq-thumb')}` +
      `<div class="eq-id"><strong>${esc(rec.maker + ' ' + rec.name)}</strong><span>${esc(family(rec))} · ${rec.modes.length} mode${rec.modes.length === 1 ? '' : 's'}</span>` +
      `<span class="eq-figs">${esc(keyFigures(rec))}</span></div>${badgesHtml(rec)}` +
      `<button type="button" class="eq-sheet-btn" data-equipment-sheet="${esc(rec.slug)}" title="The whole record, each figure with its source">Spec sheet</button></div>`;
  }

  /* ---------------------------------------------------------------- the sheet */
  let open = null;
  const row = f => `<div class="eq-row"><i>${esc(f.label)}</i><span>${esc(f.value)}</span><small${f.via ? ` title="${esc(f.source)}"` : ''}>${esc(f.via || f.source)}</small>` +
    (f.note ? `<small class="eq-why">${esc(f.note)}</small>` : '') + '</div>';
  const noteHtml = x => `<p class="eq-note${x.warn ? ' eq-warn' : ''}">${esc(x.text)}<small>${esc(x.source)}</small></p>`;
  /* A mode named "39ch" already says its count; others ("5 Channels", "Standard") get it beside them. */
  const countShown = m => /^\d+\s*ch\b/i.test(m.name) && parseInt(m.name, 10) === m.channels ? '' : m.channels + ' ch';
  function sheetHtml(rec) {
    const body = rec.body || {}, groups = ['Body', 'Optics', 'Movement', 'Power'];
    const sections = groups.map(g => {
      const list = rec.figures.filter(f => f.group === g);
      let extra = '';
      if (g === 'Body' && body.master) {
        extra += `<div class="eq-row"><i>3D</i><span>DVI master ${esc(body.asset)}</span><small>${esc(body.built)}${body.hung ? ' · with its own hanging pose' : ''}</small></div>`;
        if (body.match) extra += `<div class="eq-row"><i>Outline check</i><span>${body.match.front}% front · ${body.match.side}% side</span><small>against ACME's dimension drawing; average gap ${body.match.gapFront} mm front, ${body.match.gapSide} mm side</small></div>`;
        if (body.basis) extra += `<div class="eq-row"><i>Built from</i><span class="eq-long">${esc(body.basis)}</span></div>`;
      }
      if (g === 'Optics' && rec.opticsNote) extra += `<p class="eq-note">${esc(rec.opticsNote)}</p>`;
      if (!list.length && !extra) return '';
      return `<section><h3>${g === 'Movement' ? 'Movement' : g}</h3>${list.map(row).join('')}${extra}</section>`;
    }).join('');
    const notesIn = g => (rec.notes || []).filter(x => x.group === g).map(noteHtml).join('');
    const has = rec.has.length ? `<section><h3>What it has</h3><div class="eq-chips">${rec.has.map(h => `<span>${esc(h)}</span>`).join('')}</div>` +
      (rec.lacks.length ? `<p class="eq-note">No DMX channel for: ${esc(rec.lacks.join(', '))}. SHOWAVE never offers them for it.</p>` : '') + notesIn('What it has') +
      '<small class="eq-src">From the channels in every mode of its DMX chart.</small></section>' : '';
    const modes = `<section><h3>DMX modes</h3><table>${rec.modes.map(m => `<tr><td>${esc(m.name)}</td><td>${countShown(m)}</td></tr>`).join('')}</table><small class="eq-src">${esc(rec.dmx.source)}</small>` +
      (rec.dmxNotes || []).map(noteHtml).join('') + '</section>';
    const gaps = rec.gaps.length ? `<section><h3>Gaps</h3><ul>${rec.gaps.map(g => `<li>${esc(g)}</li>`).join('')}</ul><small class="eq-src">Each says which of ACME's papers were read. Shown as gaps, never estimated.</small></section>` : '';
    return `<div class="eq-sheet" role="dialog" aria-modal="true" aria-labelledby="eqSheetTitle">` +
      `<header>${thumbHtml(rec, 'eq-hero')}<div class="eq-head"><h2 id="eqSheetTitle">${esc(rec.maker + ' ' + rec.name)}</h2>` +
      `<p>${esc(family(rec))} · ${rec.modes.length} DMX mode${rec.modes.length === 1 ? '' : 's'}${rec.page ? ` · <a href="${esc(rec.page)}" target="_blank" rel="noopener">ACME's product page</a>` : ''}</p>${badgesHtml(rec)}</div>` +
      `<button type="button" class="eq-x" data-eq-close aria-label="Close the spec sheet">×</button></header>` +
      `<div class="eq-body">${sections}${has}${modes}${gaps}<footer>Every figure carries its source under it: ACME's leaflet, manual or DMX chart, and for the body DVI's asset library. Nothing is estimated.</footer></div></div>`;
  }
  function openSheet(x, from) {
    const rec = record(x); if (!rec || !doc.body) return false;
    closeSheet(true);
    const back = doc.createElement('div');
    back.className = 'eq-sheet-back'; back.dataset.eqClose = ''; back.innerHTML = sheetHtml(rec);
    doc.body.appendChild(back);
    open = { back, from: from || doc.activeElement, slug: rec.slug };
    const x2 = back.querySelector('.eq-x'); if (x2) x2.focus({ preventScroll: true });
    return true;
  }
  function closeSheet(quiet) {
    if (!open) return;
    const { back, from } = open; open = null; back.remove();
    if (!quiet && from && from.isConnected && typeof from.focus === 'function') from.focus({ preventScroll: true });
  }
  if (doc) {
    doc.addEventListener('click', event => {
      const t = event.target;
      const btn = t && t.closest && t.closest('[data-equipment-sheet]');
      if (btn) { event.preventDefault(); event.stopPropagation(); openSheet(btn.dataset.equipmentSheet, btn); return; }
      if (open && t && (t === open.back || (t.closest && t.closest('[data-eq-close]') && !t.closest('.eq-sheet')) || (t.closest && t.closest('.eq-x')))) closeSheet();
    }, true);
    doc.addEventListener('keydown', event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSheet(); } }, true);
  }

  global.ShowaveEquipment = Object.freeze({
    version: 1, record, slugOf, badges, cardHtml, sheetHtml, openSheet, closeSheet,
    get count() { return Object.keys(P).length; }, get open() { return open ? open.slug : ''; }, get inApp() { return [...inApp]; }
  });
})(window);
