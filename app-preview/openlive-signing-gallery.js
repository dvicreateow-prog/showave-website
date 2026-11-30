/* SHOWAVE Sign · Templates gallery (module "gallery"; openlive-signing-gallery.js + openlive-signing-gallery.css).

   One dialog for every template pack (.signtemplate) in the template folders on this computer, plus single pack files
   the operator imports or drops. A template is any designed page: a cover, a launch page, a programme, an agreement or
   a certificate, in any document size. The user-facing name is "Templates" everywhere.

   - Lists through the Sign service (GET templates: metadata only, never the packs), with search, category and
     orientation filters. The grid is virtualised: only the visible cards exist, and their thumbnails come lazily from
     template-thumb/<id>, decoded off the main thread by createImageBitmap at no more than 360 px and drawn on canvases.
   - The detail view shows a large preview, which project details the design shows, its fonts and honest notes. The
     pack itself (template-file/<id>) is read only after the selection settles, and that read is reused by the import.
   - Use as: New page (default) or Replace current page. Text: Everything editable (default) or As designed. Optional
     cover details (heading, title, subtitle, organisation, date, venue, logo) follow SS.templates.COVER_MAP.
   - One commit through SS.templates.importPack, so one undo step. The commit is rewritten here only to make every
     baked line editable, to replace the current page in place, and to name the page and its media without the pack's
     "Certificate" wording.
   - Commands (STUDIO-API §9): gallery.open({mode: 'page' | 'project', use: 'new' | 'replace', after: pageId,
     returnFocus: element | selector}), gallery.importPack({file | files, editable}). Without a project open the gallery
     creates one (mode 'project', a neutral "ceremony" project, never a certificate one). `after` adds the new page after
     that page instead of at the end (Library › + Page and Insert page after).
   - Templates where a project starts (2026-11-12). row() builds the "Templates" row of the New project form
     (openlive-signing-studio.js): a count, a search field and one horizontally scrolling listbox of cards, virtualised
     like the grid (only the cards in view exist, ask for a thumbnail and hold pixels), and "All templates…", which
     opens this dialog in pick mode: its main key reads "Use this template" and only returns the choice (nothing is
     imported, no project is created, and the Add as, Text and cover controls are not shown). startFrom(item) then makes
     the chosen pack page 1 of the project the form created, through the dialog's own read, import and commit code and
     without a dialog: toasts carry the progress and the result.
   - gallery.scene ("Scene from a template…", needs a project): the dialog adds the design as a new page and, in the
     same commit (one undo step), a Signing scene that shows that page, placed after the operator's PVW scene as
     + Scene does.
   Round 2 (ROUND2.md T01-T05) extends this file; keep the command ids and the class prefix sg-gal-. */
(function (global) {
  'use strict';
  const Studio = global.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;              // engine missing: the core already shows the error
  const SS = global.ShowaveSigning;
  if (!SS || !SS.templates || typeof SS.templates.importPack !== 'function') return;
  const M = SS.model, OPS = SS.ops;

  // Prefilled in Add folder…: where the template packs are kept on this computer (SIGN-TEMPLATES §12.4.3).
  const DEFAULT_FOLDER = 'C:\\Users\\dviug\\Music\\SHOWAVE\\Sign Templates';
  const CARD_MIN = 172, GAP = 10, PAD = 12, META_H = 38;
  const THUMB_MAX = 360;            // card thumbnails are decoded at most this wide (HARDWARE: thumbnails <= 360 px)
  const PREVIEW_MAX = 720;
  const BITMAPS_MAX = 160;          // decoded card thumbnails kept (LRU, closed on eviction)
  const THUMB_BLOBS_MAX = 64;       // downloaded thumbnails kept, shared by the cards and the large preview (LRU)
  const READS_MAX = 3;              // read packs kept for the detail view and the import
  const THUMB_JOBS = 4;
  const POOL_MAX = 48;              // card nodes kept for reuse while scrolling (more are released with their canvas)
  const DETAIL_READ_MS = 320;       // the pack is read once the selection rests this long
  // The Templates row (New project): card and thumbnail box in CSS px, and the cards kept either side of the view.
  const ROW_CARD = 96, ROW_THUMB = 68, ROW_GAP = 8, ROW_MARGIN = 1, ROW_POOL = 12, ROW_BLOBS = 16;
  // Every cache below is emptied when its last user goes (the dialog, a Templates row, a running startFrom): nothing
  // decoded or downloaded outlives them. The dialog's decoded thumbnails go when the dialog closes.

  const ROLE_WORDS = {
    heading: 'heading', subheading: 'subheading', kicker: 'top line', presented: 'presentation line', clause: 'clause',
    witnessLine: 'witness line', recipient: 'name', eventTitle: 'event title', headline: 'headline', citation: 'citation',
    message: 'message', org: 'organisation', date: 'date', venue: 'venue', ref: 'reference'
  };
  const DETAILS = [
    ['heading', 'Heading'], ['title', 'Title'], ['subtitle', 'Subtitle'], ['org', 'Organisation'], ['date', 'Date'], ['venue', 'Venue']
  ];

  let G = null, seq = 0;
  const bitmaps = new Map();        // key -> ImageBitmap (LRU): the dialog's decoded card thumbnails
  const thumbBlobs = new Map();     // key -> Blob (LRU)
  const thumbsInFlight = new Map(); // key -> Promise<Blob>
  const reads = new Map();          // read key -> {pack, blob} (LRU)
  const readsInFlight = new Map();  // read key -> {p, ac, users, onBytes}
  const rows = new Set();           // the Templates rows on screen (New project)
  let cacheUsers = 0;               // the dialog, each Templates row and a running startFrom
  function retain() { cacheUsers++; }
  /* The last user empties every cache. While another remains (a Templates row under the dialog that just closed),
     only a row's worth of downloaded thumbnails is kept. */
  function release() {
    if (cacheUsers > 0) cacheUsers--;
    if (!cacheUsers) { releaseCaches(); return; }
    while (thumbBlobs.size > ROW_BLOBS) thumbBlobs.delete(thumbBlobs.keys().next().value);
  }
  function releaseBitmaps() {
    bitmaps.forEach(b => { try { b.close(); } catch (e) { /* closed */ } });
    bitmaps.clear();
  }
  function releaseCaches() {
    releaseBitmaps(); thumbBlobs.clear(); reads.clear();
    readsInFlight.forEach(f => { try { f.ac.abort(); } catch (e) { /* done */ } });
    readsInFlight.clear(); thumbsInFlight.clear();
  }
  // A canvas keeps its pixels until it is collected: zero it as soon as it is no longer shown.
  function zeroCanvases(node) { if (node) node.querySelectorAll('canvas').forEach(c => { c.width = 0; c.height = 0; }); }
  /* SHOWAVE's interface typography (openlive-interface-typography.js, installed by openlive-appearance.js) queues every
     inserted element for its next pass, and with the default typography that pass never runs, so a closed dialog's
     nodes stayed reachable from its queue. With the default typography its public refresh() only empties that queue
     (there is nothing to restyle), so the gallery calls it once after closing. Any other typography runs its passes
     every frame and empties the queue itself. */
  function releaseTypographyQueue() {
    const T = global.OpenLiveInterfaceTypography, root = global.document && global.document.documentElement;
    // Only where the appearance already installed it for this document: never install it from here.
    if (!T || typeof T.install !== 'function' || !root || !root.hasAttribute('data-appearance-font-scale')) return;
    try {
      const c = T.install(global.document), s = c && typeof c.getState === 'function' ? c.getState() : null;
      if (s && s.family === 'system' && s.scale === 100 && s.weight === 'default' && !s.italic) c.refresh();
    } catch (e) { /* the typography keeps its own state */ }
  }

  /* ================================================================ helpers */
  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  function lruPut(map, key, value, max, drop) {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > max) {
      const k = map.keys().next().value, v = map.get(k);
      map.delete(k);
      if (drop) try { drop(v); } catch (e) { /* closed */ }
    }
  }
  function lruGet(map, key) { if (!map.has(key)) return undefined; const v = map.get(key); map.delete(key); map.set(key, v); return v; }
  function mb(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function listWords(a) { return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function uniq(a) { return a.filter((x, i) => x && a.indexOf(x) === i); }
  // "The heading stays…" / "The heading and date stay…"
  function theStay(a, rest) { return 'The ' + listWords(a) + (a.length > 1 ? ' stay ' : ' stays ') + rest; }
  function roleWord(r) {
    const m = /^sig(\d+)_(name|role|sample)$/.exec(r || '');
    if (m) return 'signatory ' + m[1] + ' ' + (m[2] === 'name' ? 'name' : m[2] === 'role' ? 'title' : 'sample signature');
    return own(ROLE_WORDS, r) ? ROLE_WORDS[r] : clean(r) || 'text';
  }
  function longDate() { try { return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; } }
  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /* Text from a pack file (names, categories, file names, font names, notes, warnings, the licence) is shown as it is
     stored: control characters become spaces and invisible format characters (bidi overrides and isolates, zero-width
     marks) are dropped, so no text can display reversed or hide part of itself. */
  const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
  const FORMAT_CHARS = /[؜​-‏‪-‮⁠-⁩﻿]/g;
  function clean(s) { return String(s == null ? '' : s).replace(FORMAT_CHARS, '').replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim(); }

  /* Names. Templates apply anywhere, so a pack name that still says "Certificate" (an older or a user's own pack) is
     shown without it: "Blue and Gold Elegant Appreciation Certificate" becomes "Blue and Gold Elegant · Appreciation".
     The full name stays in the details as "Original name". Names already free of it are shown as they are. */
  function displayName(name, category) {
    const orig = clean(name);
    category = clean(category);
    if (!/\bcerti?ficates?\b/i.test(orig)) return orig || category || 'Template';
    let n = orig
      .replace(/\bcerti?ficates?\s+of\b/gi, ' ')
      .replace(/\bcerti?ficates?\b/gi, ' ')
      .replace(/\bA[3-5]\b(\s*\((?:landscape|portrait)\))?/gi, ' ')
      .replace(/\((?:landscape|portrait)\)/gi, ' ')
      .replace(/\s+(?:landscape|portrait)\s*$/i, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,·:–-]+|[\s,·:–-]+$/g, '')
      .replace(/\s+(?:of|and|&)$/i, '')
      .replace(/ And /g, ' and ').replace(/ Of /g, ' of ').replace(/ The /g, ' the ')
      .trim();
    if (category && n.indexOf('·') < 0) {
      const re = new RegExp('\\s+' + esc(category) + '$', 'i');
      if (re.test(n) && n.split(' ').length > 1) n = n.replace(re, '') + ' · ' + category;
    }
    return n || category || 'Template';
  }
  /* A document size in words: the preset within 0.5 mm (either orientation), else its millimetres. */
  function presetFor(d) {
    const land = d.w >= d.h, lo = Math.min(d.w, d.h), hi = Math.max(d.w, d.h);
    for (const P of SS.DOC_PRESETS) {
      const plo = Math.min(P.w, P.h), phi = Math.max(P.w, P.h);
      if (Math.abs(plo - lo) <= 0.5 && Math.abs(phi - hi) <= 0.5) return { preset: P.id, label: P.label, w: land ? phi : plo, h: land ? plo : phi, land };
    }
    const clamp = v => Math.max(SS.DOC_LIMITS.min, Math.min(SS.DOC_LIMITS.max, Math.round(v * 10) / 10));
    return { preset: 'custom', label: '', w: clamp(d.w), h: clamp(d.h), land };
  }
  function sizeWords(d, withMm) {
    if (!d || !(d.w > 0) || !(d.h > 0)) return '';
    const p = presetFor(d), o = d.w === d.h ? 'square' : p.land ? 'landscape' : 'portrait';
    const mm = Studio.units.dims(p.w, p.h, 'mm', true);
    return (p.label ? p.label + ' ' + o : o.charAt(0).toUpperCase() + o.slice(1)) + (withMm || !p.label ? ' · ' + mm : '');
  }
  /* The category for a meta line, unless the name already ends with it ("Beige and Brown Classic · Appreciation"). */
  function catShown(it) {
    const c = it.category;
    return c && !new RegExp('\\s·\\s' + esc(c) + '$', 'i').test(it.name) ? c : '';
  }
  /* Which project details a design shows (SS.templates.COVER_MAP over its live text roles): a detail without a place on
     the page is left out of a cover, so the gallery says so (ROUND2-ADDENDA). */
  function detailsOf(meta) {
    const live = new Set(meta && meta.live || []), has = r => live.has(r);
    const titleArea = has('recipient') || has('eventTitle') || has('headline');
    return {
      heading: meta && meta.cover ? meta.cover.heading !== 'art' : false,
      title: titleArea,
      subtitle: has('citation') || has('message') || (has('recipient') && (has('eventTitle') || has('headline'))),
      org: has('org'), date: has('date'), venue: has('venue')
    };
  }
  /* The engine's own "empty project" test (tplProjectEmpty): an empty project takes the design's document size. */
  function projectEmpty(st) {
    const pages = st.content.pages || [];
    if (pages.length > 1 || (pages[0] && pages[0].layers && pages[0].layers.length)) return false;
    return M.list(st).every(s => !s.signature && !(s.marker && M.page(st, s.marker.page)));
  }
  function waitFor(test, ms, message) {
    return new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        let ok = false;
        try { ok = test(); } catch (e) { ok = false; }
        if (ok) return resolve(ok);
        if (Date.now() - t0 > ms) return reject(new Error(message));
        setTimeout(tick, 60);
      };
      tick();
    });
  }

  /* ================================================================ service */
  function apiError(e, fallback) {
    if (e && e.status === 403) return 'Templates are opened on the event computer.';
    // The service did not answer at all: the browser's own words ("Failed to fetch") say nothing useful.
    if (e && !e.status && /failed to fetch|networkerror|load failed/i.test(e.message || '')) return 'The Signing service is not answering.';
    return (e && e.message) || fallback;
  }
  /* The pack's bytes, with real download progress. Never called to list: only for the selected template. */
  async function fetchPack(item, signal, onBytes) {
    const r = await fetch(SS.apiUrl('template-file/' + encodeURIComponent(item.id)), { signal, cache: 'no-store' });
    if (!r.ok) {
      let m = {};
      try { m = await r.json(); } catch (e) { /* not JSON */ }
      const e = new Error(m.error || 'The template could not be opened (' + r.status + ').');
      e.status = r.status;
      throw e;
    }
    const total = +r.headers.get('Content-Length') || item.bytes || 0;
    if (!r.body || !r.body.getReader) return new File([await r.blob()], item.file, { type: 'application/zip' });
    const reader = r.body.getReader(), chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      if (onBytes) onBytes(got, total);
    }
    return new File(chunks, item.file, { type: 'application/zip' });
  }
  function readKey(item) { return item.source === 'file' ? item.key : item.key + '|' + item.bytes + '|' + item.mtime; }
  function abortError() { return Object.assign(new Error('Stopped.'), { name: 'AbortError' }); }
  /* read(item, {signal, onBytes}) -> {pack, blob}: SS.templates.read of the pack, cached (the import reuses it).
     One download per pack: callers share it, and it is aborted only when every caller that passed a signal has
     stopped (the detail view moving on never stops an import of the same pack). */
  function readItem(item, o) {
    o = o || {};
    const k = readKey(item), hit = lruGet(reads, k);
    if (hit) return Promise.resolve(hit);
    let f = readsInFlight.get(k);
    if (!f) {
      const ac = new AbortController();
      f = { ac, users: 0, onBytes: null };
      const self = f;
      f.p = (async () => {
        const blob = item.blob || await fetchPack(item, ac.signal, (got, total) => { if (self.onBytes) self.onBytes(got, total); });
        const pack = await SS.templates.read(blob, { signal: ac.signal });
        const rec = { pack, blob };
        if (!ac.signal.aborted) lruPut(reads, k, rec, READS_MAX);
        return rec;
      })();
      readsInFlight.set(k, f);
      const done = () => { if (readsInFlight.get(k) === self) readsInFlight.delete(k); };
      f.p.then(done, done);
    }
    if (o.onBytes) f.onBytes = o.onBytes;
    if (!o.signal) { f.users = Infinity; return f.p; }
    if (o.signal.aborted) return Promise.reject(abortError());
    f.users++;
    const fl = f;
    return new Promise((resolve, reject) => {
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        if (--fl.users <= 0) { fl.ac.abort(); if (readsInFlight.get(k) === fl) readsInFlight.delete(k); }
        reject(abortError());
      };
      o.signal.addEventListener('abort', leave, { once: true });
      fl.p.then(v => { if (left) return; left = true; o.signal.removeEventListener('abort', leave); resolve(v); },
        e => { if (left) return; left = true; o.signal.removeEventListener('abort', leave); reject(e); });
    });
  }
  /* A read that failed because of the pack itself (the engine refused it, or the service no longer has it), not
     because it was stopped or the network dropped: the template is marked unusable. */
  function packFault(e) {
    if (!e || e.name === 'AbortError' || e.code === 'aborted') return false;
    return !!e.code || [404, 410, 413, 422].indexOf(e.status) >= 0;
  }
  /* thumbBlob(item) -> Blob | null: one download per thumbnail, shared by its card (in the dialog and in the Templates
     row) and the large previews. Kept only while something that shows templates is open. */
  function thumbBlob(it) {
    if (typeof it.thumb !== 'string') return Promise.resolve(it.thumb || null);
    const k = it.key + '|' + it.version, hit = lruGet(thumbBlobs, k);
    if (hit) return Promise.resolve(hit);
    if (thumbsInFlight.has(k)) return thumbsInFlight.get(k);
    const p = fetch(it.thumb).then(r => { if (!r.ok) throw new Error('thumb ' + r.status); return r.blob(); })
      .then(b => { if (cacheUsers > 0) lruPut(thumbBlobs, k, b, THUMB_BLOBS_MAX); return b; });
    thumbsInFlight.set(k, p);
    const done = () => { if (thumbsInFlight.get(k) === p) thumbsInFlight.delete(k); };
    p.then(done, done);
    return p;
  }
  /* A card thumbnail, decoded off the main thread at the card's own size and never wider than THUMB_MAX. */
  function decodeThumb(blob, cssWidth) {
    const w = Math.min(THUMB_MAX, Math.round(cssWidth * Math.min(2, global.devicePixelRatio || 1)));
    return global.createImageBitmap(blob, { resizeWidth: Math.max(48, w), resizeQuality: 'medium' });
  }
  /* The large preview of a template (the dialog's detail view, the New project form's Document preview): its
     thumbnail decoded off the main thread at the box's size, never wider than PREVIEW_MAX. -> ImageBitmap | null;
     the caller closes it. */
  async function previewBitmap(it, cssWidth) {
    const blob = await thumbBlob(it).catch(() => null);
    if (!blob) return null;
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    return global.createImageBitmap(blob, { resizeWidth: Math.max(48, Math.min(PREVIEW_MAX, Math.round(cssWidth * dpr))), resizeQuality: 'high' });
  }
  /* Informational keys the importer does not carry (converter v2.5/v2.6): read from the pack's own template.json. */
  function packNotes(pack) {
    const out = [];
    let raw = null;
    try { const f = pack.files.get('template.json'); raw = f && f.text ? JSON.parse(f.text) : null; } catch (e) { raw = null; }
    const page = raw && Array.isArray(raw.pages) && raw.pages[0] && typeof raw.pages[0] === 'object' ? raw.pages[0] : {};
    const removed = Array.isArray(page.sampleSignaturesRemoved) ? page.sampleSignaturesRemoved : page.sampleSignaturesRemoved ? [true] : [];
    if (removed.length) out.push(['info', removed.length === 1 ? 'A sample signature was removed from the artwork.' : 'Sample signatures were removed from the artwork.']);
    const inArt = (pack.template.pages[0].sampleSignatures || []).filter(s => s && s.inArt).map(s => s.slot);
    if (inArt.length === 1) out.push(['warn', 'A sample signature is still part of the artwork under field ' + inArt[0] + '. Real ink is drawn over it.']);
    else if (inArt.length > 1) out.push(['warn', 'Sample signatures are still part of the artwork under fields ' + listWords(inArt.map(String)) + '. Real ink is drawn over them.']);
    const lost = (Array.isArray(page.layers) ? page.layers : []).filter(l => l && l.justifyLost && !l.hidden).map(l => roleWord(l.role));
    if (lost.length) out.push(['info', 'The ' + listWords(lost) + (lost.length === 1 ? ' was' : ' were') + ' justified in the original design. Here the lines are set left-aligned.']);
    const fx = [];
    pack.template.pages[0].layers.forEach(l => { if (l.type === 'text' && !l.hidden && l.tpl && l.tpl.effects && l.tpl.effects.length && fx.indexOf(roleWord(l.role)) < 0) fx.push(roleWord(l.role)); });
    if (fx.length) out.push(['info', 'A layered text effect on the ' + listWords(fx) + ' is not drawn.']);
    (pack.warnings || []).slice(0, 4).forEach(w => { const t = clean(w); if (t) out.push(['warn', t]); });
    return out;
  }

  /* ================================================================ items */
  function itemFromListing(it, folders) {
    const meta = it.meta || null, folder = folders.find(f => f.id === it.folder);
    const file = clean(it.file), base = file.replace(/\.signtemplate$/i, '').replace(/\s*\[[^\]]*\]\s*$/, '');
    const original = clean(meta && meta.name) || base;
    const category = clean(meta && meta.category);
    return finishItem({ key: 't:' + it.id, id: it.id, source: 'folder', file, folder: folder ? clean(folder.path) : '', folderId: it.folder,
      bytes: it.bytes || 0, mtime: it.mtime || 0, meta, error: clean(it.error) || (meta ? null : 'This template pack could not be read.'), original, category,
      thumb: meta && meta.thumb ? SS.apiUrl('template-thumb/' + encodeURIComponent(it.id)) : null });
  }
  function finishItem(item) {
    const meta = item.meta;
    item.name = displayName(item.original, item.category);
    item.orientation = meta ? (meta.orientation || (meta.doc && meta.doc.w >= meta.doc.h ? 'landscape' : 'portrait')) : '';
    item.version = item.bytes + ':' + item.mtime;
    item.search = [item.name, item.original, item.category, item.file, meta ? (meta.fonts || []).map(f => clean(f && f.family)).join(' ') : ''].join(' ').toLowerCase();
    return item;
  }
  /* The folder packs of a listing as items, in the gallery's order: the usable ones by name, then the unreadable. */
  function itemsOf(listing) {
    const folders = listing ? listing.folders || [] : [];
    const listed = listing ? (listing.items || []).map(it => itemFromListing(it, folders)) : [];
    listed.sort((a, b) => (a.error ? 1 : 0) - (b.error ? 1 : 0) || a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
    return listed;
  }
  /* A search field's words, and whether an item has them all (the dialog's field and the row's). */
  function wordsOf(q) { return q ? q.split(/\s+/).filter(Boolean) : []; }
  function hasWords(it, words) { return words.every(w => it.search.indexOf(w) >= 0); }

  /* ================================================================ the import (the dialog's main key, startFrom) */
  /* The field being signed right now (a signing session open on a tablet or the guest screen) when it is on this
     page: replacing the page would leave that signature unplaced when it is confirmed. */
  function signingOn(st, pageId) {
    const sid = st && st.session && st.session.signerId, s = sid && st.signers && st.signers[sid];
    return s && s.marker && s.marker.page === pageId ? s : null;
  }
  const PHASE_TEXT = { fonts: 'Copying fonts into the project', patches: 'Copying the editable text areas', art: 'Copying the artwork' };
  /* The engine's progress as a line, a fraction and, where a phase starts, the sentence a screen reader hears once:
     -> {text, frac, say: [phase key, sentence] | null} | null */
  function progressLine(p) {
    if (p.phase === 'read') return { text: 'Template read.', frac: 0.08, say: null };
    if (PHASE_TEXT[p.phase]) return { text: PHASE_TEXT[p.phase] + ' · file ' + Math.min(p.total, p.loaded + 1) + ' of ' + p.total,
      frac: 0.1 + 0.75 * (p.total ? p.loaded / p.total : 1), say: [p.phase, PHASE_TEXT[p.phase] + '…'] };
    if (p.phase === 'thumb') return { text: 'Making a preview for the Library…', frac: 0.88, say: null };
    if (p.phase === 'commit') return { text: p.loaded ? 'Added.' : 'Adding the page…', frac: p.loaded ? 1 : 0.95, say: p.loaded ? null : ['commit', 'Adding the page…'] };
    return null;
  }
  function errorText(e, w) {
    if (!e) return 'The template could not be added.';
    if (e.name === 'AbortError' || e.code === 'aborted') return 'Stopped. Nothing was added.';
    if (e.result) {
      const r = e.result;
      if (r.conflict && w && w.replace && w.oldId && Studio.state) {
        // Someone signed on the page being replaced while the template was read and copied: it is not replaced.
        const st = Studio.state, i = M.pageIndex(st, w.oldId);
        if (i >= 0 && M.onPage(st, w.oldId).some(s => s.signature)) return 'Someone signed on page ' + (i + 1) + ' while the template was being added, so the page was not replaced. Add the template as a new page.';
        const signing = i >= 0 && signingOn(st, w.oldId);
        if (signing) return clean(M.displayName(st, signing)) + ' started signing on page ' + (i + 1) + ' while the template was being added, so the page was not replaced. Add the template as a new page.';
      }
      if (r.conflict) return 'The project changed on another screen while the template was being added. Add it again: files already copied are reused.';
      if (r.offline) return 'Editing is paused while offline.';
      return r.error || e.message;
    }
    return apiError(e, 'The template could not be added.');
  }
  /* The import itself. The pack was read (rec, from readItem); SS.templates.importPack copies it into the open project
     and commits once through commitRewritten, then the new page (or the new scene) is shown and selected.
     o: {created (the project was made for this template, so page 1 takes it), replace, after, editable, cover, scene,
     placement, signal, onProgress}. w is the caller's record of the import: commitRewritten and the error sentences
     read it. -> the engine's result */
  async function addToProject(it, rec, o, w) {
    const st = Studio.state, pack = rec.pack, cover = o.cover || null, replace = !!o.replace;
    if (!st) throw new Error('Open or create a project first.');
    const ce = Studio.canEdit();
    if (ce !== true) throw new Error(ce);
    const oldId = replace ? (o.created ? st.content.pages[0].id : Studio.page) : null;
    // Every page is one scene (sign-scenes-pages-2026-11-23): a template added as a page comes with its scene too.
    const scene = !replace && !o.created;
    Object.assign(w, { replace, oldId, created: !!o.created, after: !replace && !o.created ? o.after || null : null, editable: !!o.editable, cover: !!cover, display: it.name,
      origName: pack.template.name, madeLive: [], scene: scene ? {} : null });
    const label = (o.created ? 'Start from template: ' : replace ? (cover ? 'Replace page with cover: ' : 'Replace page with template: ')
      : o.scene ? 'Add scene from template: ' : (cover ? 'Create cover page: ' : 'Add page from template: ')) + it.name;
    const opts = { read: pack, packName: it.file, signal: o.signal, cover, label, name: cover ? 'Cover' : it.name, onProgress: o.onProgress,
      commit: (l, ops, x) => commitRewritten(w, l, ops, x) };
    if (o.placement) opts.placement = o.placement;
    const res = await SS.templates.importPack(Studio.store, rec.blob, opts);
    await waitFor(() => Studio.state && M.page(Studio.state, res.pageId), 5000, 'The page was added but has not arrived yet. It appears in a moment.').catch(() => null);
    if (Studio.state && M.page(Studio.state, res.pageId)) {
      Studio.setPage(res.pageId);
      const sc = w.scene && w.scene.id ? M.scene(Studio.state, w.scene.id) : null;
      if (sc) {
        // The new scene goes to PVW, is brought into view and selected, as + Scene leaves a scene it added.
        const scenes = Studio.module('scenes');
        if (scenes && typeof scenes.armPvw === 'function') try { scenes.armPvw(sc.id); } catch (e) { /* the scene is there all the same */ }
        Studio.select({ kind: 'scene', id: sc.id }, { source: 'gallery' });
      } else Studio.select({ kind: 'page', id: res.pageId }, { source: 'gallery' });
    }
    return res;
  }
  /* What an import did, in the gallery's sentences: -> {main, notes}. o: {created (a project the gallery made), cover} */
  function resultText(it, res, w, o) {
    o = o || {};
    const st = Studio.state, n = st ? M.pageIndex(st, res.pageId) + 1 : 0, cover = o.cover || null;
    const si = st && w.scene && w.scene.id ? (st.scenes || []).findIndex(s => s && s.id === w.scene.id) : -1;
    const main = o.created ? 'Created a project from ' + it.name + '.'
      : w.replace ? 'Page ' + (n || '') + ' is now ' + it.name + '.'
        : 'Added ' + it.name + (n ? ' as page ' + n : '') + (si >= 0 ? ' and as scene ' + String(si + 1).padStart(2, '0') : '') + '.';
    const notes = [], art = uniq((res.report.bakedInArt || []).map(roleWord).concat(res.report.heading === 'art' ? ['heading'] : []));
    if (w.editable && art.length) notes.push(theStay(art, 'part of the artwork.'));
    if (w.duplicates && w.duplicates.length && cover && cover.subtitle) notes.push('The subtitle is shown once, on the ' + listWords(uniq(w.duplicates.map(x => roleWord(x.kept)))) + ' line; the ' + listWords(uniq(w.duplicates.map(x => roleWord(x.hid)))) + ' is hidden. Show it in the Inspector.');
    if (res.placement === 'fit') notes.push('The design was fitted inside the page because the shapes differ.');
    if (res.placement === 'own') { const z = st && M.pageSize && M.pageSize(M.page(st, res.pageId)); notes.push('The page has the design’s own size' + (z ? ', ' + sizeWords(z, true) : '') + '; the other pages keep theirs.'); }   // sign-page-sizes
    // Its own signatories (sign-template-people-2026-11-23): said first (the window shows the first two notes).
    if (w.ownPeople && w.ownPeople.length) notes.unshift('Its signature ' + (w.ownPeople.length === 1 ? 'line has a signatory of its own, ' : 'lines have signatories of their own, ') + listWords(w.ownPeople)
      + ': give ' + (w.ownPeople.length === 1 ? 'them a name' : 'them their names') + ' in Signatories.' + (w.keptPeople && w.keptPeople.length ? ' ' + listWords(w.keptPeople) + (w.keptPeople.length === 1 ? ' stays' : ' stay') + ' on it.' : ''));
    else if (w.keptPeople && w.keptPeople.length) notes.unshift(listWords(w.keptPeople) + (w.keptPeople.length === 1 ? ' stays on it as its signatory.' : ' stay on it as its signatories.'));
    (res.warnings || []).slice(0, 2).forEach(x => notes.push(x));
    return { main: main + (w.editable ? (art.length ? ' Its wording is editable.' : ' Everything on it is editable.') : ''), notes };
  }

  /* ================================================================ template folders (the dialog and the row) */
  /* The Template folders dialog. host: {listing() -> the current listing | null, load(action) -> Promise (posts a
     folder action; the answer is the new listing), say(text, assertive), closed(opener)}. The gallery dialog and the
     Templates row (New project) each bring their own. */
  function foldersDialogFor(host) {
    const ui = Studio.ui, el = ui.el, d = global.document;
    const listing = () => host.listing(), load = action => host.load(action), say = (text, assertive) => host.say(text, assertive);
    const list = el('div', 'sg-gal-folders', { role: 'list', 'aria-label': 'Template folders' });
    const registered = () => (listing() && listing().folders || []).some(f => normPath(f.path) === normPath(DEFAULT_FOLDER));
    const input = ui.text({ value: registered() ? '' : DEFAULT_FOLDER, placeholder: DEFAULT_FOLDER, ariaLabel: 'Folder', spellcheck: false });
    input.classList.add('sg-gal-path');
    // Once Sign Templates is listed the placeholder is a generic example, so an empty field never looks prefilled.
    const paintPlaceholder = () => { input.placeholder = registered() ? 'Full folder path, for example D:\\Designs\\Templates' : DEFAULT_FOLDER; };
    paintPlaceholder();
    // Not role=alert: the sentence is spoken once through announce (say), shown here under the path field.
    const err = el('div', 'sg-note is-warn', { hidden: true });
    const showErr = text => { text = clean(text); err.className = 'sg-note is-warn'; err.hidden = false; err.textContent = text; say(text, true); };
    const showInfo = text => { err.className = 'sg-note'; err.hidden = false; err.textContent = text; say(text); };
    // While Sign Templates is not listed, an empty field is refilled with it (after Remove, too), so it is never a
    // placeholder that only looks prefilled.
    const refill = () => { if (!registered() && !input.value.trim()) input.value = DEFAULT_FOLDER; };
    let dlg2 = null;
    const busy = on => { addBtn.setDisabled(on ? 'Working…' : false); if (dlg2) dlg2.buttons[0].setDisabled(on ? 'Working…' : false); };
    const act = (body, done) => {
      err.hidden = true; busy(true);
      return load(body).then(res => { busy(false); paintList(); if (done) done(res); paintPlaceholder(); refill(); }, e => {
        busy(false);
        let text = apiError(e, 'That did not work.');
        if (body.action === 'addFolder' && /does not exist/i.test(text)) text += ' Check the path, or create the folder first.';
        showErr(text); paintList();
      });
    };
    /* A folder is a full path on this computer: a drive letter (C:\…) or a network share (\\server\share\…). A
       relative path or .. would be resolved against SHOWAVE's own folder, so it is refused here with the reason. The
       same folder must not be listed twice: the \\?\ long-path prefix is removed, a folder already listed (compared
       without case, slash direction or a trailing slash) is not added again, and a short 8.3 name (REVIEW~1), which
       the service cannot match to its long name, is refused with the reason. */
    function normPath(raw) {
      let s = String(raw || '').trim().replace(/\//g, '\\');
      if (/^\\\\\?\\UNC\\/i.test(s)) s = '\\\\' + s.slice(8);
      else if (/^\\\\\?\\/.test(s)) s = s.slice(4);
      const unc = /^\\\\/.test(s);
      s = s.replace(/\\{2,}/g, '\\').replace(/\\+$/, '');
      return ((unc ? '\\' : '') + s).toLowerCase();
    }
    const SHORT_NAME = /^[^\\/\s.~]{1,6}~[1-9]\d{0,5}(?:\.[^\\/\s.]{0,3})?$/;
    function folderPath(raw) {
      let p = String(raw || '').trim().replace(/^"(.*)"$/, '$1').trim();
      if (/^\\\\\?\\UNC\\/i.test(p)) p = '\\\\' + p.slice(8);
      else if (/^\\\\\?\\/.test(p)) p = p.slice(4);
      if (!p) return { error: 'Type the folder\'s full path, for example ' + (registered() ? 'D:\\Designs\\Templates' : DEFAULT_FOLDER) + '.' };
      if (!/^[A-Za-z]:[\\/]/.test(p) && !/^\\\\[^\\/?.][^\\/]*\\[^\\/]+/.test(p)) return { error: 'Type the folder\'s full path, starting with its drive letter, for example D:\\Designs\\Templates.' };
      const parts = p.split(/[\\/]+/);
      if (parts.some(s => s === '..' || s === '.')) return { error: 'Type the folder\'s full path without . or .. in it.' };
      const short = parts.slice(1).find(s => SHORT_NAME.test(s) && s.split('.')[0].length <= 8);
      if (short) return { error: 'The path has a short folder name (' + clean(short) + '). Type each folder\'s full name as File Explorer shows it, so a folder is not listed twice.' };
      const key = normPath(p), listed = (listing() && listing().folders || []).find(f => normPath(f.path) === key);
      if (listed) return { listed: true };
      return { path: p };
    }
    // Add folder is a plain button: Done is the dialog's one primary action (DESIGN law 3).
    const addBtn = ui.button({ label: 'Add folder', onClick: () => {
      const r = folderPath(input.value);
      if (r.error) { showErr(r.error); input.focus(); return; }
      // Already listed: nothing is sent (the service would replace the stored spelling and move it to the end).
      if (r.listed) { showInfo('That folder is already listed.'); input.focus(); return; }
      act({ action: 'addFolder', path: r.path }, () => { input.value = ''; say('Folder added.'); });
    } });
    const rescan = () => act({ action: 'rescan' }, () => say('Templates rescanned.'));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addBtn.click(); } });
    function paintList() {
      list.replaceChildren();
      const folders = listing() && listing().folders || [];
      if (!folders.length) { list.append(el('div', 'sg-gal-folder-empty', { text: listing() ? 'No folders.' : 'The folders could not be listed.' })); return; }
      folders.forEach((f, i) => {
        const items = listing().items.filter(x => x.folder === f.id), bad = items.filter(x => x.error).length;
        const shown = clean(f.path), base = i === 0 ? 'Sign\'s own templates folder' : shown.split(/[\\/]/).filter(Boolean).pop() || shown;
        const countText = items.length ? plural(items.length - bad, 'template') + (bad ? ' · ' + bad + ' cannot be read' : '') : 'No templates';
        const remove = i === 0 ? el('span', 'sg-gal-folder-fixed', { text: 'Always listed' })
          : ui.button({ label: 'Remove', small: true, title: 'Stop listing this folder. Nothing is deleted.', onClick: () => act({ action: 'removeFolder', path: f.path }, () => { say('Folder removed from the list.'); input.focus({ preventScroll: true }); }) });
        list.append(el('div', 'sg-gal-folder', { role: 'listitem' }, [
          el('div', 'sg-gal-folder-text', null, [el('div', 'sg-gal-folder-name', { text: base }), el('div', 'sg-gal-folder-path', { text: shown })]),
          el('span', 'sg-gal-folder-count', { text: countText }), remove]));
      });
    }
    const body = el('div', 'sg-gal-folders-body', null, [
      el('p', 'sg-dlg-text', { text: 'Sign lists the template packs (.signtemplate) in these folders on this computer. Nothing is copied or changed there. A template is copied into a project only when you use it.' }),
      list,
      el('div', 'sg-gal-addrow', null, [input, addBtn]),
      err
    ]);
    paintList();
    const from = d.activeElement;
    dlg2 = ui.dialog({ title: 'Template folders', width: 600, body, className: 'sg-gal-folders-dialog', focus: input,
      buttons: [{ label: 'Rescan', run: () => { rescan(); return false; } }, { label: 'Done', primary: true, value: true }],
      onClose: () => host.closed(from) });
    dlg2.buttons[0].title = 'Read the folders again: new, changed or removed packs';
  }

  /* ================================================================ the gallery dialog */
  function open(arg) {
    arg = arg || {};
    if (G) { G.reopen(arg); return G; }
    G = makeGallery(arg);
    return G;
  }

  function makeGallery(arg) {
    const ui = Studio.ui, el = ui.el, d = global.document;
    // Every opening starts with all templates shown, New page and Everything editable (the user's defaults).
    // opt.after: a page id when the gallery was opened to add a page after it (Library › + Page, Insert page after).
    // pick: the dialog only returns a choice (New project › All templates…); wantKey is the template to open on.
    // opt.scene: the page is added together with a new Signing scene that shows it (gallery.scene).
    const g = {
      arg, items: [], view: [], sel: null, listing: null, loadError: null, busy: false, ac: null, closed: false,
      pick: !!arg.pick, picked: null, wantKey: typeof arg.selected === 'string' ? arg.selected : null,
      filter: { q: '', cat: '', orient: '' },
      opt: { use: arg.use === 'replace' && !arg.scene ? 'replace' : 'new', after: arg.use !== 'replace' && !arg.scene && typeof arg.after === 'string' ? arg.after : null,
        text: arg.text === 'designed' ? 'designed' : 'all', cover: false, scene: !!arg.scene && !arg.pick },
      cover: { heading: '', title: '', subtitle: '', org: '', date: '', venue: '', logo: '' },
      layout: { cols: 1, cardW: CARD_MIN, thumbH: 120, rowH: 168, rows: 0 },
      cards: new Map(), pool: [], want: [], pending: new Set(), failed: new Set(), jobs: 0, raf: 0, readT: 0, detailToken: 0,
      detailKey: null, detailAc: null, spoken: { text: '', at: 0 }, phase: ''
    };
    retain();
    prefillCover();

    /* ---- toolbar ---- */
    const q = ui.search({ placeholder: 'Search templates', ariaLabel: 'Search templates', debounce: 80, onInput: v => { g.filter.q = v.trim().toLowerCase(); applyFilter(); } });
    const cat = ui.select({ ariaLabel: 'Category', options: [['', 'All categories']], value: '', onChange: v => { g.filter.cat = v; applyFilter(); } });
    const orient = ui.seg({ ariaLabel: 'Orientation', value: g.filter.orient, options: [
      { value: '', label: 'Any', title: 'Any orientation' }, { value: 'landscape', label: 'Landscape' }, { value: 'portrait', label: 'Portrait' }],
      onChange: v => { g.filter.orient = v; applyFilter(); } });
    const count = el('span', 'sg-gal-count', { role: 'status' });
    const folderBtn = ui.button({ label: 'Add folder…', icon: 'folder', small: true, title: 'Choose the folders Sign lists templates from', onClick: () => foldersDialog() });
    const fileBtn = ui.button({ label: 'Import pack file…', icon: 'import', small: true, title: 'Use one template pack file (.signtemplate) from anywhere on this computer', onClick: () => pickPackFiles() });
    const bar = el('div', 'sg-gal-bar', { role: 'toolbar', 'aria-label': 'Find templates' }, [q, cat, orient, count, el('span', 'sg-gal-spacer'), folderBtn, fileBtn]);

    /* ---- grid (virtualised listbox) ---- */
    const grid = el('div', 'sg-gal-grid', { role: 'listbox', tabindex: '0', 'aria-label': 'Templates' });
    const space = el('div', 'sg-gal-space');
    grid.append(space);
    const emptyBox = el('div', 'sg-gal-empty', { hidden: true });
    const gridWrap = el('div', 'sg-gal-gridwrap', null, [grid, emptyBox]);

    /* ---- detail ---- */
    const detail = el('div', 'sg-gal-detail', { role: 'region', 'aria-label': 'Template details' });
    const root = el('div', 'sg-gal', null, [bar, el('div', 'sg-gal-main', null, [gridWrap, detail])]);

    const dlg = ui.dialog({ title: 'Templates', body: root, className: 'sg-gal-dialog', hint: ' ', focus: q, width: 'min(1180px, calc(100vw - 48px))',
      buttons: [
        { label: 'Cancel', value: null, run: () => { if (g.busy) { stop(); return false; } return true; } },
        { label: 'Add page', primary: true, run: () => { use(); return false; } }
      ],
      onClose: () => {
        g.closed = true;
        g.detailToken++;                 // a preview or detail read still in flight draws nothing
        if (g.ac) g.ac.abort();
        if (g.detailAc) g.detailAc.abort();
        clearTimeout(g.readT);
        cancelAnimationFrame(g.raf); cancelAnimationFrame(g.lr); cancelAnimationFrame(g.stRaf);
        if (g.ro) g.ro.disconnect();
        d.removeEventListener('keydown', onDocKey, true);
        landFocus();
        /* Nothing the dialog made outlives it (HARDWARE: repeated open/close must not grow memory): the canvases'
           backing stores (cards and large previews), its DOM, its data and every cache (decoded thumbnails,
           downloads, read packs). */
        g.cards.forEach(c => releaseCard(c)); g.cards.clear();
        g.pool.forEach(c => releaseCard(c)); g.pool.length = 0;
        zeroCanvases(root);
        [space, detail, emptyBox, root].forEach(n => n.replaceChildren());
        Object.keys(D).forEach(k => { delete D[k]; });
        g.items = []; g.view = []; g.sel = null; g.listing = null; g.want = []; g.visible = null;
        g.pending.clear(); g.failed.clear();
        if (G === g) G = null;
        releaseBitmaps();
        release();
        setTimeout(releaseTypographyQueue, 0);
        // Pick mode hands the choice back last (null when the dialog was cancelled): nothing was imported or created.
        if (g.pick && typeof g.arg.onPick === 'function') { const picked = g.picked; g.picked = null; try { g.arg.onPick(picked); } catch (e) { console.error(e); } }
      } });
    g.dlg = dlg;
    const [cancelBtn, useBtn] = dlg.buttons;
    const hint = dlg.foot.querySelector('.sg-dlg-hint');
    // Not a live region: progress is spoken once per phase and the result once (announce), and the progress bar
    // carries its own value.
    const statusText = el('span', 'sg-gal-status-text');
    const bar2 = ui.progress(0, { label: 'Adding the template' });
    bar2.hidden = true;
    const status = el('span', 'sg-gal-status', null, [bar2, statusText]);
    hint.replaceChildren(status);
    /* Focus that fell to <body> (a control removed under it) still belongs to this dialog: Esc closes it and Tab comes
       back in. Keys inside the dialog are handled by the dialog itself. */
    function onDocKey(e) {
      if (g.closed || e.defaultPrevented) return;
      if (e.target !== d.body && e.target !== d.documentElement) return;
      const overlays = d.querySelectorAll('.sg-overlay');
      if (overlays[overlays.length - 1] !== dlg.overlay || d.querySelector('.sg-menu')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dlg.close(null); }
      else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); q.focus({ preventScroll: true }); }
    }
    d.addEventListener('keydown', onDocKey, true);
    /* Speak a sentence once: the same text again within two seconds (a repaint, a second path) is not repeated. */
    function say(text, assertive) {
      if (!text) return;
      const now = Date.now();
      if (g.spoken.text === text && now - g.spoken.at < 2000) return;
      g.spoken = { text, at: now };
      Studio.announce(text, !!assertive);
    }
    /* After closing, focus is on its opener (the dialog restores it). When the opener went away while the gallery was
       open (the first-run panel's Create project, removed when the project opened), focus would be left on <body>: it
       goes to arg.returnFocus (an element or a selector), else the page canvas, else the toolbar's Templates button. */
    const canFocus = n => !!n && n.nodeType === 1 && n.isConnected && typeof n.focus === 'function' && !n.disabled && n.offsetParent !== null && !(n.closest && n.closest('[hidden],[inert]'));
    function landFocus() {
      const a = d.activeElement;
      if (a && a !== d.body && a !== d.documentElement && a.isConnected) return;
      let want = g.arg.returnFocus;
      try { if (typeof want === 'string') want = d.querySelector(want); } catch (e) { want = null; }
      const t = [want, d.querySelector('.sg-cv-stage'), d.querySelector('.sg-tb-templates')].find(canFocus);
      if (t) try { t.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    }

    /* ================================================================ listing */
    /* GET templates (or a folder action, which answers with the same listing). A failed folder action leaves the
       gallery as it was; its sentence is shown where the action was asked for. */
    function load(action) {
      if (!action || !g.listing) showEmpty('loading');
      const p = action ? SS.postJSON('templates', null, action) : SS.getJSON('templates');
      return p.then(res => { if (action) foldersChanged(null); if (g.closed) return res; g.listing = res; g.loadError = null; buildItems(); return res; }, e => {
        // The failure is kept, so every place that says why nothing can be used says it (not "still loading").
        if (!g.closed && (!action || !g.listing)) {
          g.listing = null; g.loadError = clean(apiError(e, 'The templates could not be listed.'));
          if (g.items.length) { applyFilter(); paintUse(); setStatus('Templates are not available. ' + g.loadError, 'error', null); }
          else { showEmpty('error', g.loadError); paintUse(); }
        }
        throw e;
      });
    }
    function buildItems() {
      const files = g.items.filter(it => it.source === 'file');
      g.items = files.concat(itemsOf(g.listing));
      // A rescan makes new item objects: the cards are rebuilt, the selection follows its key.
      g.cards.forEach(c => recycleCard(c)); g.cards.clear();
      paintCategories();
      applyFilter();
    }
    /* Counts are of templates that can be used; unreadable packs are counted apart ("· 2 cannot be read"). */
    function usable(list) { return list.filter(it => !it.error).length; }
    function badText() { const bad = g.items.length - usable(g.items); return bad ? ' · ' + bad + ' cannot be read' : ''; }
    function paintCategories() {
      const counts = new Map();
      g.items.forEach(it => { if (it.category && !it.error) counts.set(it.category, (counts.get(it.category) || 0) + 1); });
      const cats = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (g.filter.cat && !counts.has(g.filter.cat)) g.filter.cat = '';
      cat.setOptions([['', 'All categories (' + usable(g.items) + ')']].concat(cats.map(([c, n]) => [c, c + ' (' + n + ')'])), g.filter.cat);
      cat.setDisabled(cats.length ? false : 'No categories yet');
    }
    function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
    function paintCount() {
      const total = usable(g.items), shown = usable(g.view);
      setText(count, !g.items.length ? '' : (shown === total ? plural(total, 'template') : shown + ' of ' + plural(total, 'template')) + badText());
    }
    function applyFilter() {
      const words = wordsOf(g.filter.q);
      g.view = g.items.filter(it => (!g.filter.cat || it.category === g.filter.cat) && (!g.filter.orient || it.orientation === g.filter.orient || it.source === 'file' && !it.meta) &&
        hasWords(it, words));
      paintCount();
      if (!g.items.length) showEmpty(g.listing ? 'none' : g.loadError ? 'error' : 'loading', g.loadError);
      else if (!g.view.length) showEmpty('filtered');
      else showEmpty(null);
      layout();
      // The template the dialog was opened on (pick mode: the form's current choice) is selected once it is listed.
      const want = !g.sel && g.wantKey ? g.view.find(it => it.key === g.wantKey) : null;
      if (want) g.wantKey = null;
      const same = g.sel ? g.view.find(it => it.key === g.sel.key) : want;
      if (same && same === g.sel) { ensureVisible(g.sel); paintSelection(); }
      else select(same || g.view[0] || null, false);
      paintFootHint();
    }
    function showEmpty(kind, message) {
      if (emptyBox.dataset.kind === (kind || '') && (kind !== 'error' || emptyBox.dataset.msg === message)) return;
      // A button removed under the keyboard focus (Clear filters, Try again) hands focus to the search field.
      const hadFocus = emptyBox.contains(d.activeElement);
      emptyBox.dataset.kind = kind || '';
      emptyBox.dataset.msg = kind === 'error' ? message || '' : '';
      emptyBox.replaceChildren();
      emptyBox.hidden = !kind;
      grid.hidden = !!kind;
      if (kind) { g.cards.forEach(c => recycleCard(c)); g.cards.clear(); }
      if (!kind) { if (hadFocus) q.focus({ preventScroll: true }); return; }
      if (kind === 'loading') emptyBox.append(el('div', 'sg-gal-loading', { text: 'Loading templates…' }));
      else if (kind === 'error') {
        emptyBox.append(ui.empty({ mark: 'help', title: 'Templates are not available', body: message,
          actions: [ui.button({ label: 'Try again', small: true, onClick: () => load().then(() => q.focus({ preventScroll: true }), () => {}) })] }));
        // Heard once, assertively: focus stays in the search field, so the failure would otherwise go unsaid.
        say('Templates are not available. ' + (message || ''), true);
      }
      else if (kind === 'none') emptyBox.append(ui.empty({ mark: 'folder', title: 'No templates yet',
        body: 'Add the folder that holds your template packs (.signtemplate), or import one pack file.',
        actions: [ui.button({ label: 'Add folder…', icon: 'folder', primary: true, small: true, onClick: () => foldersDialog() }),
          ui.button({ label: 'Import pack file…', icon: 'import', small: true, onClick: () => pickPackFiles() })],
        small: 'Templates stay on this computer. A template is copied into a project only when you use it.' }));
      else if (kind === 'filtered') emptyBox.append(ui.empty({ mark: 'search', title: 'No templates match', body: 'Try other words, or show every category and orientation.',
        actions: [ui.button({ label: 'Clear filters', small: true, onClick: () => clearFilters() })] }));
      if (hadFocus) { const b = emptyBox.querySelector('button'); (b || q).focus({ preventScroll: true }); }
    }
    function clearFilters() {
      g.filter = { q: '', cat: '', orient: '' };
      q.value = ''; cat.setValue(''); orient.setValue('');
      applyFilter();
      q.focus({ preventScroll: true });
    }

    /* ================================================================ grid */
    function layout() {
      const W = grid.clientWidth;
      if (!W) return;
      const L = g.layout;
      L.cols = Math.max(1, Math.floor((W - PAD * 2 + GAP) / (CARD_MIN + GAP)));
      L.cardW = Math.floor((W - PAD * 2 - GAP * (L.cols - 1)) / L.cols);
      L.thumbH = Math.round(L.cardW * 0.72);
      L.rowH = L.thumbH + META_H + GAP;
      L.rows = Math.ceil(g.view.length / L.cols);
      space.style.height = Math.max(0, PAD * 2 + L.rows * L.rowH - GAP) + 'px';
      g.cards.forEach(c => { c.sized = ''; });
      render();
    }
    function schedule() { if (g.raf) return; g.raf = requestAnimationFrame(() => { g.raf = 0; render(); }); }
    /* Only the visible rows (plus one either side) have cards. They sit in the listbox in template order, each with
       its position in the whole list (aria-posinset / aria-setsize), so a screen reader says "5 of 92" in the order
       seen. Card nodes are reused while scrolling instead of being made again. */
    function render() {
      const L = g.layout, top = grid.scrollTop, H = grid.clientHeight || 600, n = g.view.length;
      const r0 = Math.max(0, Math.floor((top - PAD) / L.rowH) - 1), r1 = Math.min(L.rows - 1, Math.ceil((top + H - PAD) / L.rowH) + 1);
      const show = [];
      for (let i = r0 * L.cols, end = Math.min(n - 1, (r1 + 1) * L.cols - 1); i <= end; i++) show.push(i);
      // The selected card stays while the listbox has focus: it is the active descendant.
      const si = g.sel ? g.view.indexOf(g.sel) : -1;
      if (si >= 0 && d.activeElement === grid && show.indexOf(si) < 0) { show.push(si); show.sort((a, b) => a - b); }
      const keep = new Set(show.map(i => g.view[i].key));
      g.cards.forEach((card, key) => { if (!keep.has(key)) { recycleCard(card); g.cards.delete(key); } });
      let prev = null;
      for (const i of show) {
        const it = g.view[i], r = Math.floor(i / L.cols), c = i % L.cols;
        let card = g.cards.get(it.key);
        if (!card) { card = cardFor(it); g.cards.set(it.key, card); }
        const x = PAD + c * (L.cardW + GAP), y = PAD + r * L.rowH, size = L.cardW + 'x' + L.thumbH, xy = x + ',' + y;
        if (card.xy !== xy) { card.xy = xy; card.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
        if (card.sized !== size) {
          card.sized = size;
          card.style.width = L.cardW + 'px';
          card.thumbBox.style.height = L.thumbH + 'px';
          card.painted = '';
        }
        const pos = (i + 1) + '/' + n;
        if (card.pos !== pos) { card.pos = pos; card.setAttribute('aria-posinset', String(i + 1)); card.setAttribute('aria-setsize', String(n)); }
        const at = prev ? prev.nextSibling : space.firstChild;
        if (card !== at) space.insertBefore(card, at);
        prev = card;
        paintThumb(card, it);
      }
      g.visible = keep;
      // The listbox's active option is the selected card, whenever it exists.
      const active = g.sel && g.cards.get(g.sel.key);
      if (active) grid.setAttribute('aria-activedescendant', active.id); else grid.removeAttribute('aria-activedescendant');
      pump();
    }
    /* A card for an item: a pooled node when there is one, else a new one. Its handlers read card.item, so a reused
       node needs no new listeners. */
    function cardFor(it) {
      let card = g.pool.pop();
      if (!card) {
        const cv = el('canvas', 'sg-gal-thumb-cv', { 'aria-hidden': 'true', 'data-preserve-typography': '' });
        const thumbBox = el('div', 'sg-gal-thumb', null, [cv]);
        const nameEl = el('div', 'sg-gal-card-name'), metaEl = el('div', 'sg-gal-card-meta');
        card = el('div', 'sg-gal-card', { role: 'option', id: 'sg-gal-o-' + (++seq) }, [thumbBox, nameEl, metaEl]);
        card.cv = cv; card.thumbBox = thumbBox; card.nameEl = nameEl; card.metaEl = metaEl;
        card.addEventListener('pointerdown', e => { if (e.button === 0) e.preventDefault(); });   // keep focus on the listbox
        card.addEventListener('click', () => { if (!card.item) return; select(card.item, true); grid.focus({ preventScroll: true }); });
        card.addEventListener('dblclick', () => { if (!card.item) return; select(card.item, true); use(); });
      }
      bindCard(card, it);
      return card;
    }
    function bindCard(card, it) {
      const metaLine = [catShown(it), it.meta && it.meta.doc ? sizeWords(it.meta.doc) : ''].filter(Boolean).join(' · ');
      card.item = it;
      card.className = 'sg-gal-card' + (it.error ? ' is-error' : '') + (it.source === 'file' ? ' is-file' : '');
      card.dataset.key = it.key;
      // One phrase for an unusable pack everywhere (card, well, counts, folders): "cannot be read", with the reason.
      card.setAttribute('aria-label', [it.name, it.source === 'file' ? 'pack file' : '', metaLine, it.error ? 'cannot be read: ' + it.error : ''].filter(Boolean).join(', '));
      card.title = it.error ? it.name + ': ' + it.error : it.name;
      card.nameEl.textContent = it.name;
      card.metaEl.textContent = it.error ? (it.source === 'file' ? 'Pack file · ' : '') + 'Cannot be read' : it.source === 'file' ? 'Pack file' + (metaLine ? ' · ' + metaLine : '') : metaLine;
      const on = !!g.sel && g.sel.key === it.key;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-selected', String(on));
      card.painted = ''; card.pos = '';
      card.cv.hidden = true;
      if (card.ph) { card.ph.hidden = false; card.ph.textContent = it.error ? 'Cannot be read' : 'Loading…'; card.ph.classList.toggle('is-warn', !!it.error); }
    }
    function recycleCard(card) {
      card.remove();
      card.item = null;
      if (g.pool.length < POOL_MAX && !g.closed) g.pool.push(card); else releaseCard(card);
    }
    function releaseCard(card) { card.remove(); card.item = null; card.cv.width = 0; card.cv.height = 0; }
    function paintThumb(card, it) {
      const L = g.layout, bmp = lruGet(bitmaps, it.key + '|' + it.version);
      if (!bmp) {
        if (card.painted !== 'ph') { card.painted = 'ph'; card.cv.hidden = true; if (!card.ph) { card.ph = el('span', 'sg-gal-ph' + (it.error ? ' is-warn' : ''), { text: it.error ? 'Cannot be read' : 'Loading…' }); card.thumbBox.append(card.ph); } card.ph.hidden = false; }
        if (it.thumb && !it.error) wantThumb(it);
        else if (card.ph) card.ph.textContent = it.error ? 'Cannot be read' : 'No preview';
        return;
      }
      const dpr = Math.min(2, global.devicePixelRatio || 1), bw = L.cardW - 12, bh = L.thumbH - 12;
      const s = Math.min(bw / bmp.width, bh / bmp.height), w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      const sig = it.key + '|' + w + 'x' + h + '|' + dpr;
      if (card.painted === sig) return;
      card.painted = sig;
      const cv = card.cv;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const c2 = cv.getContext('2d', { alpha: false });
      c2.imageSmoothingQuality = 'high';
      c2.drawImage(bmp, 0, 0, cv.width, cv.height);
      cv.hidden = false;
      if (card.ph) card.ph.hidden = true;
    }
    function wantThumb(it) {
      const k = it.key + '|' + it.version;
      if (g.pending.has(k) || g.failed.has(k) || bitmaps.has(k)) return;
      g.pending.add(k);
      g.want.push(it);
    }
    /* At most THUMB_JOBS thumbnails in flight, visible cards only: a card scrolled away before its turn is skipped. */
    function pump() {
      while (g.jobs < THUMB_JOBS && g.want.length) {
        const it = g.want.shift(), k = it.key + '|' + it.version;
        if (!g.visible || !g.visible.has(it.key)) { g.pending.delete(k); continue; }
        g.jobs++;
        loadThumb(it).then(bmp => {
          if (g.closed) { try { bmp.close(); } catch (e) { /* closed */ } return; }
          lruPut(bitmaps, k, bmp, BITMAPS_MAX, b => b && b.close && b.close());
          const card = g.cards.get(it.key);
          if (card) { card.painted = ''; paintThumb(card, it); }
        }, () => {
          g.failed.add(k);
          const card = g.cards.get(it.key);
          if (card && card.ph) card.ph.textContent = 'No preview';
        }).then(() => { g.jobs--; g.pending.delete(k); if (!g.closed) pump(); });
      }
    }
    async function loadThumb(it) {
      const blob = await thumbBlob(it);
      if (!blob) throw new Error('no thumb');
      return decodeThumb(blob, g.layout.cardW);
    }
    function ensureVisible(it) {
      const i = g.view.indexOf(it), L = g.layout;
      if (i < 0 || !grid.clientHeight) return;
      const r = Math.floor(i / L.cols), y0 = PAD + r * L.rowH, y1 = y0 + L.rowH - GAP;
      if (y0 < grid.scrollTop) grid.scrollTop = Math.max(0, y0 - PAD);
      else if (y1 > grid.scrollTop + grid.clientHeight) grid.scrollTop = y1 - grid.clientHeight + PAD;
      render();
    }
    grid.addEventListener('scroll', schedule, { passive: true });
    grid.addEventListener('focus', () => { if (!g.sel && g.view.length) select(g.view[0], true); else if (g.sel) ensureVisible(g.sel); });
    grid.addEventListener('keydown', e => {
      const n = g.view.length;
      if (!n) return;
      const L = g.layout, i = Math.max(0, g.view.indexOf(g.sel)), page = Math.max(1, Math.floor((grid.clientHeight || L.rowH) / L.rowH)) * L.cols;
      let j = null;
      if (e.key === 'ArrowRight') j = Math.min(n - 1, i + 1);
      else if (e.key === 'ArrowLeft') j = Math.max(0, i - 1);
      else if (e.key === 'ArrowDown') j = Math.min(n - 1, i + L.cols);
      else if (e.key === 'ArrowUp') j = Math.max(0, i - L.cols);
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = n - 1;
      else if (e.key === 'PageDown') j = Math.min(n - 1, i + page);
      else if (e.key === 'PageUp') j = Math.max(0, i - page);
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); use(); return; }
      if (j == null) return;
      e.preventDefault();
      select(g.view[j], true);
    });
    q.addEventListener('keydown', e => { if (e.key === 'ArrowDown' && g.view.length) { e.preventDefault(); grid.focus(); } });
    g.ro = new ResizeObserver(() => { cancelAnimationFrame(g.lr); g.lr = requestAnimationFrame(layout); });
    g.ro.observe(grid);

    /* ================================================================ selection and detail */
    function select(it, user) {
      const prev = g.sel;
      g.sel = it || null;
      if (user && !g.busy && status.classList.contains('is-error')) { status.classList.remove('is-error'); paintFootHint(); }
      if (it) ensureVisible(it);
      paintSelection();
      if (prev !== g.sel || !user) renderDetail();
      paintUse();
    }
    function paintSelection() {
      g.cards.forEach((card, key) => {
        const on = !!g.sel && g.sel.key === key;
        card.classList.toggle('is-selected', on);
        card.setAttribute('aria-selected', String(on));
      });
      const card = g.sel && g.cards.get(g.sel.key);
      if (card) grid.setAttribute('aria-activedescendant', card.id); else grid.removeAttribute('aria-activedescendant');
    }

    const D = {};      // detail controls that outlive one template (the options and the cover form)
    function renderDetail() {
      const it = g.sel, token = ++g.detailToken;
      clearTimeout(g.readT);
      // The previous template's read stops here unless an import is using it (readItem shares downloads).
      if (g.detailAc) g.detailAc.abort();
      g.detailAc = null;
      g.logoSlot = undefined;
      zeroCanvases(detail);              // the previous large preview's pixels go now, not when it is collected
      detail.replaceChildren();
      // A different template starts at the top of the detail column (its preview and name).
      const key = it ? it.key : null;
      if (key !== g.detailKey) { g.detailKey = key; detail.scrollTop = 0; }
      // With no templates (or none matching) the grid's empty state says what to do; the detail stays quiet.
      if (!it) { if (g.view.length) detail.append(el('div', 'sg-gal-quiet', { text: 'Choose a template to see its preview and the ways to use it.' })); return; }
      const meta = it.meta, det = detailsOf(meta);
      const cv = el('canvas', 'sg-gal-preview-cv', { role: 'img', 'aria-label': 'Preview of ' + it.name, 'data-preserve-typography': '' });
      const previewBox = el('div', 'sg-gal-preview', null, [cv]);
      // Not an <h3>: the window theme restyles dialog h3s as small labels (DESIGN §5.3 wants 13/700 here).
      detail.append(previewBox, el('div', 'sg-gal-title', { role: 'heading', 'aria-level': '3', text: it.name }));
      const sub = [catShown(it), meta && meta.doc ? sizeWords(meta.doc, true) : '', meta ? (meta.signers ? plural(meta.signers, 'signature field') : 'No signature fields') : ''].filter(Boolean).join(' · ');
      if (sub) detail.append(el('div', 'sg-gal-sub', { text: sub }));
      if (it.error) {
        previewBox.append(el('span', 'sg-gal-ph is-warn', { text: 'Cannot be read' }));
        detail.append(ui.note(it.error, 'warn'));
        // The next step: list the folders again (a pack being copied may be complete now), or choose another file.
        const next = it.source === 'file'
          ? [ui.button({ label: 'Import pack file…', icon: 'import', small: true, onClick: () => pickPackFiles() })]
          : [ui.button({ label: 'Rescan', small: true, title: 'Read the template folders again', onClick: () => rescanFolders() }),
            ui.button({ label: 'Template folders…', icon: 'folder', small: true, onClick: () => foldersDialog() })];
        detail.append(el('div', 'sg-gal-actions', null, next));
        appendFacts(it, null);
        return;
      }
      // Which project details this design shows.
      const shows = el('div', 'sg-gal-shows', { role: 'list', 'aria-label': 'Project details this design shows' });
      DETAILS.forEach(([k, label]) => {
        if (k === 'heading') return;
        shows.append(el('span', 'sg-gal-tag' + (det[k] ? '' : ' is-off'), { role: 'listitem', text: label, title: det[k] ? 'This design has a place for the ' + label.toLowerCase() + '.' : 'This design has no place for the ' + label.toLowerCase() + '.' }));
      });
      // Group titles are headings under the template's name, for heading navigation (not <h4>: the window theme
      // restyles dialog headings).
      const groupTitle = text => el('div', 'sg-gal-group-title', { role: 'heading', 'aria-level': '4', text });
      detail.append(groupTitle('Shows your details'), shows);
      if (g.pick) {
        // Pick mode (New project): the form creates the project and puts the design on page 1, so there is nothing
        // to set here. One line says what Use this template leads to.
        const inArt = uniq((meta && meta.bakedInArt || []).map(roleWord).concat(meta && meta.cover && meta.cover.heading === 'art' ? ['heading'] : []));
        detail.append(groupTitle('Use'), el('div', 'sg-gal-hint is-flush', { text: 'Starts the new project with this design as page 1' +
          (meta && meta.doc ? ', ' + sizeWords(meta.doc, true) : '') + '. Every line of wording becomes text you can change.' + (inArt.length ? ' ' + theStay(inArt, 'part of the artwork.') : '') }));
      } else {
        // Use
        detail.append(groupTitle('Use'), useControls(it, det));
        // Cover details
        detail.append(coverControls(it, det));
      }
      // About
      const notesBox = el('div', 'sg-gal-notes');
      detail.append(groupTitle('About this design'));
      appendFacts(it, notesBox);
      paintPreview(it, cv, previewBox, token);
      paintNotes(it, notesBox, null);
      const cached = lruGet(reads, readKey(it));
      if (cached) afterRead(it, cached.pack, notesBox, token);
      else g.readT = setTimeout(() => {
        const ac = g.detailAc = new AbortController();
        readItem(it, { signal: ac.signal }).then(r => { if (token === g.detailToken && !g.closed) afterRead(it, r.pack, notesBox, token); },
          e => {
            if (token !== g.detailToken || g.closed || (e && (e.name === 'AbortError' || e.code === 'aborted'))) return;
            const text = apiError(e, 'The template could not be read.');
            // The pack itself is the problem (too large, damaged, gone): it cannot be used, and the gallery says so
            // everywhere (card, counts, the Add button) instead of offering it until the import fails.
            if (packFault(e)) { markBroken(it, text); return; }
            notesBox.querySelectorAll('.sg-gal-reading').forEach(n => n.remove());
            notesBox.append(ui.note(clean(text), 'warn'));
          });
      }, DETAIL_READ_MS);
    }
    function markBroken(it, text) {
      if (it.error) return;
      it.error = clean(text) || 'This template pack could not be read.';
      const card = g.cards.get(it.key);
      if (card) bindCard(card, it);
      paintCategories();
      paintCount();
      paintFootHint();
      if (g.sel === it) { renderDetail(); paintUse(); }
      render();
    }
    function rescanFolders() {
      setStatus('Reading the template folders…', null, null);
      return load({ action: 'rescan' }).then(() => { setText(statusText, ''); paintFootHint(); say('Templates rescanned.'); },
        e => setStatus(apiError(e, 'The folders could not be read.'), 'error', null));
    }
    function appendFacts(it, notesBox) {
      const meta = it.meta, dl = el('dl', 'sg-gal-facts');
      // Every value comes from the pack or the service: shown through clean() (bidi-safe).
      const fact = (k, v) => { v = clean(v); if (v) dl.append(el('dt', '', { text: k }), el('dd', '', { text: v })); };
      if (meta && meta.fonts && meta.fonts.length) {
        const subs = meta.substitutes || [];
        fact('Fonts', meta.fonts.map(f => { const name = clean(f && f.family); return name ? name + (f.exact ? '' : ' (close match)') : ''; }).filter(Boolean).join(' · '));
        const pairs = [];
        subs.forEach(s => { const a = clean(s && s.family), b = clean(s && s.canvaFont), p = a + ' in place of ' + b; if (a && b && pairs.indexOf(p) < 0) pairs.push(p); });
        if (pairs.length) fact('Close matches', pairs.join(' · '));
      }
      if (it.original && it.original !== it.name) fact('Original name', it.original);
      fact('File', clean(it.file) + (it.bytes ? ' · ' + mb(it.bytes) : ''));
      fact(it.source === 'file' ? 'From' : 'Folder', it.source === 'file' ? 'A pack file you imported' : it.folder);
      detail.append(dl);
      if (notesBox) detail.append(notesBox);
    }
    function paintNotes(it, box, pack) {
      const meta = it.meta, list = [];
      if (meta && meta.cover && meta.cover.heading === 'art') list.push(['info', 'The heading is part of this design\'s artwork. It stays as designed.']);
      const inArt = uniq((meta && meta.bakedInArt || []).filter(r => r !== 'heading').map(roleWord));
      if (inArt.length) list.push(['info', 'The ' + listWords(inArt) + ' wording is part of the artwork, so it stays as designed.']);
      if (pack) packNotes(pack).forEach(n => list.push(n));
      box.replaceChildren(...list.map(([kind, text]) => ui.note(clean(text), kind)));
      if (!pack && it.source !== 'file') box.append(el('div', 'sg-gal-reading', { text: 'Reading the template for more details…' }));
    }
    function afterRead(it, pack, notesBox, token) {
      if (token !== g.detailToken) return;
      paintNotes(it, notesBox, pack);
      const slots = pack.template.pages[0].slots || {};
      g.logoSlot = !!slots.logo;
      paintCoverFields();
      const extra = [];
      if (pack.licenceText) extra.push(ui.button({ label: 'Licence…', small: true, onClick: () => showLicence('Licence · ' + it.name, pack.licenceText) }));
      const src = pack.template.source || {}, srcNote = clean(src.note);
      if (srcNote) notesBox.append(ui.note(srcNote, 'info'));
      if (extra.length) notesBox.append(el('div', 'sg-gal-actions', null, extra));
    }
    /* The pack's licence file, set as dialog text (DESIGN §14: 12/1.5): its hard-wrapped lines are joined into
       paragraphs (a blank line ends one), and list lines ("- ", "* ", "• ", "1. ") keep their own line. */
    function licenceParagraphs(text) {
      const LIST = /^\s*(?:[-*•‣–]\s+|\(?\d{1,3}[.)]\s+|\(?[a-z][.)]\s+)/i;
      const out = [];
      String(text || '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).forEach(block => {
        let cur = '';
        block.split('\n').forEach(line => {
          const t = clean(line);
          if (!t) return;
          if (cur && LIST.test(line)) { out.push(cur); cur = t; }
          else cur = cur ? cur + ' ' + t : t;
        });
        if (cur) out.push(cur);
      });
      return out.length ? out : ['This pack has an empty licence file.'];
    }
    function showLicence(title, text) {
      const body = el('div', 'sg-gal-licence', { tabindex: '0', role: 'document', 'aria-label': title },
        licenceParagraphs(text).map(p => el('p', 'sg-dlg-text', { text: p })));
      ui.dialog({ title: clean(title), width: 600, body, buttons: [{ label: 'Close', primary: true, default: true, value: true }] });
    }
    async function paintPreview(it, cv, box, token) {
      try {
        // The card's download is reused (thumbBlob): selecting a template does not fetch its thumbnail again.
        const dpr = Math.min(2, global.devicePixelRatio || 1), bw = (box.clientWidth || 316) - 24, bh = (box.clientHeight || 232) - 24;
        const bmp = await previewBitmap(it, bw);
        if (token !== g.detailToken) { if (bmp) bmp.close(); return; }
        if (!bmp) { box.append(el('span', 'sg-gal-ph', { text: it.error ? 'Cannot be read' : 'No preview' })); return; }
        const s = Math.min(bw / bmp.width, bh / bmp.height), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px';
        const c2 = cv.getContext('2d', { alpha: false });
        c2.imageSmoothingQuality = 'high';
        c2.drawImage(bmp, 0, 0, cv.width, cv.height);
        bmp.close();
        cv.classList.add('is-ready');
      } catch (e) { if (token === g.detailToken) box.append(el('span', 'sg-gal-ph', { text: 'No preview' })); }
    }

    /* ---- Use: page or project, text mode ---- */
    function projectMode() { return g.arg.mode === 'project' || !Studio.state; }
    function useControls(it, det) {
      const box = el('div', 'sg-gal-use');
      D.useSeg = ui.seg({ ariaLabel: 'Add as', value: g.opt.use, options: [
        { value: 'new', label: 'New page', title: 'Add the template as a new page' },
        { value: 'replace', label: 'Replace current page', title: 'Put the template in place of the page you are on' }],
        onChange: v => { g.opt.use = v; paintUse(); } });
      D.useHint = el('div', 'sg-gal-hint');
      D.useRow = ui.row('Add as', D.useSeg);
      D.projectHint = el('div', 'sg-gal-hint');
      D.textSeg = ui.seg({ ariaLabel: 'Text', value: g.opt.text, options: [
        { value: 'all', label: 'Everything editable', title: 'Every line of wording becomes text you can change' },
        { value: 'designed', label: 'As designed', title: 'Wording drawn into the artwork stays as designed' }],
        onChange: v => { g.opt.text = v; paintUse(); } });
      D.textHint = el('div', 'sg-gal-hint');
      D.placeHint = el('div', 'sg-gal-hint');
      box.append(D.useRow, D.useHint, D.projectHint, ui.row('Text', D.textSeg), D.textHint, D.placeHint);
      return box;
    }
    function currentPage() {
      const st = Studio.state, pid = Studio.page;
      if (!st || !pid) return null;
      const i = M.pageIndex(st, pid);
      return i < 0 ? null : { st, i, page: st.content.pages[i], id: pid };
    }
    function replaceReason() {
      const cp = currentPage();
      if (!cp) return 'Open a page first.';
      const fields = M.onPage(cp.st, cp.id);
      if (fields.some(s => s.signature)) return 'Page ' + (cp.i + 1) + ' has signatures. Add the template as a new page.';
      const signing = signingOn(cp.st, cp.id);
      if (signing) return clean(M.displayName(cp.st, signing)) + ' is signing on page ' + (cp.i + 1) + '. Wait for them to confirm, or add the template as a new page.';
      const why = Studio.lockReason([OPS.set(['content', 'pages', cp.i], cp.page)]);
      return why || null;
    }
    /* New page after a given page (opened from Library › + Page or Insert page after): its index when that page is
       still there and not the last one, else -1 (the page is added at the end). */
    function afterIndex(st) {
      const i = st && g.opt.after ? M.pageIndex(st, g.opt.after) : -1;
      return i >= 0 && i < st.content.pages.length - 1 ? i : -1;
    }
    function useReason() {
      if (!g.sel) return !g.items.length ? (g.listing ? 'Add a templates folder first.' : g.loadError ? 'Templates are not available. Try again.' : 'The templates are still loading.')
        : !g.view.length ? 'No templates match the filters.' : 'Choose a template first.';
      if (g.sel.error) return g.sel.error;
      if (g.busy) return 'Adding the template…';
      if (g.pick) return true;                // only a choice is returned: no project or page is needed yet
      if (projectMode()) return Studio.status && Studio.project && !Studio.state ? 'The project is still opening.' : true;
      const ce = Studio.canEdit();
      if (ce !== true) return ce;
      if (g.opt.use === 'replace') { const r = replaceReason(); if (r) return r; }
      return true;
    }
    function paintUse() {
      if (g.closed) return;
      const it = g.sel, pm = projectMode(), st = Studio.state, scene = g.opt.scene && !pm;
      useBtn.setLabel(g.pick ? 'Use this template' : pm ? 'Create project' : scene ? 'Add scene' : g.opt.use === 'replace' ? 'Replace page' : 'Add page');
      const why = useReason();
      useBtn.setDisabled(why === true ? false : why);
      cancelBtn.setLabel(g.busy ? 'Stop' : 'Cancel');
      if (!it || it.error || !D.useSeg || !D.useSeg.isConnected) return;
      const meta = it.meta || {};
      D.useRow.hidden = pm || scene; D.useHint.hidden = pm; D.projectHint.hidden = !pm;
      if (pm) D.projectHint.textContent = 'Creates a new project with this design as page 1' + (meta.doc ? ', ' + sizeWords(meta.doc, true) : '') + '.';
      // Scene from a template: always a new page, and a new Signing scene that shows it (one undo step).
      else if (scene) D.useHint.textContent = st ? 'Adds it as page ' + (st.content.pages.length + 1) + ', with a new Signing scene that shows it.' : '';
      else {
        D.useSeg.setValue(g.opt.use);
        const rr = replaceReason();
        D.useSeg.setOptionDisabled('replace', rr || false);
        const cp = currentPage();
        if (g.opt.use === 'replace') D.useHint.textContent = rr ? rr : cp ? (cp.page.layers.length || M.onPage(cp.st, cp.id).length
          ? 'Page ' + (cp.i + 1) + ' (' + (cp.page.name || 'Page ' + (cp.i + 1)) + ') is replaced. You can undo this.' : 'Fills the blank page ' + (cp.i + 1) + '.') : '';
        else {
          const ai = afterIndex(st);
          D.useHint.textContent = !st ? '' : ai >= 0 ? 'Adds it after page ' + (ai + 1) + ', as page ' + (ai + 2) + '.' : 'Adds it as page ' + (st.content.pages.length + 1) + '.';
        }
      }
      D.textSeg.setValue(g.opt.text);
      const baked = uniq((meta.baked || []).map(roleWord)), inArt = uniq((meta.bakedInArt || []).map(roleWord).concat(meta.cover && meta.cover.heading === 'art' ? ['heading'] : []));
      D.textHint.textContent = g.opt.text === 'all'
        ? 'Every line of wording becomes text you can change: words, font, size, colour and position.' + (inArt.length ? ' ' + theStay(inArt, 'part of the artwork.') : '')
        : (baked.length ? theStay(baked, 'in the artwork as designed. ') : '') + 'Names, dates and other details stay editable.';
      // Placement, as the engine will decide it (SS.templates.plan).
      let place = '';
      if (meta.doc && meta.doc.w && st && !pm) {
        const same = Math.abs((meta.doc.w / meta.doc.h) / (st.doc.w / st.doc.h) - 1) <= 0.005, empty = projectEmpty(st);
        place = same ? 'It fills the ' + sizeWords(st.doc) + ' page.'
          : empty ? 'The document becomes ' + sizeWords(meta.doc, true) + ' to match it.'
            : 'It gets a page of its own size, ' + sizeWords(meta.doc, true) + '. The other pages keep theirs.';   // sign-page-sizes
      }
      D.placeHint.textContent = place;
      D.placeHint.hidden = !place;
      paintCoverFields();
    }

    /* ---- Cover details ---- */
    function prefillCover() {
      const st = Studio.state, ev = st && st.event || {};
      Object.assign(g.cover, { title: ev.title || '', subtitle: ev.subtitle || '', org: ev.org || '', date: ev.date || (st ? '' : longDate()), venue: ev.venue || '' });
    }
    /* The engine's default cover heading (pageOps): the first title card's headline, else by project kind. A project the
       gallery creates for a cover is a launch. */
    function defaultHeading() {
      const st = Studio.state;
      if (!st) return 'Official Launch';
      const card = (st.scenes || []).filter(s => s && s.type === 'title' && s.card && s.card.headline)[0];
      return card ? card.card.headline : st.event && st.event.kind === 'launch' ? 'Official Launch' : 'Signing Ceremony';
    }
    function coverControls(it, det) {
      const box = el('div', 'sg-gal-cover');
      D.coverToggle = ui.toggle({ checked: g.opt.cover, label: 'Use my cover details', onChange: v => { g.opt.cover = v; paintCoverFields(); } });
      const head = el('div', 'sg-gal-cover-head', null, [D.coverToggle]);
      D.coverHint = el('div', 'sg-gal-hint is-flush', { text: 'Your details replace the design\'s sample wording, and fixed phrases (like "Presented to") are removed. They are saved in the project\'s Details, so later changes there update the page.' });
      D.fields = {};
      const rows = el('div', 'sg-gal-cover-fields');
      DETAILS.forEach(([k, label]) => {
        const c = ui.text({ value: g.cover[k], placeholder: k === 'heading' ? defaultHeading() : k === 'date' ? longDate() : '', ariaLabel: label, onInput: v => { g.cover[k] = v; paintCoverFields(true); } });
        D.fields[k] = c;
        rows.append(ui.row(label, c));
      });
      D.logo = ui.select({ ariaLabel: 'Logo', options: [['', 'None']], value: '', onChange: v => { g.cover.logo = v; } });
      rows.append(ui.row('Logo', D.logo));
      D.subNote = el('div', 'sg-gal-hint');
      rows.append(D.subNote);
      D.coverRows = rows;
      box.append(head, D.coverHint, rows);
      g.det = det;
      paintCoverFields();
      return box;
    }
    function paintCoverFields(typing) {
      if (!D.coverRows || !D.coverRows.isConnected || !g.sel) return;
      const det = detailsOf(g.sel.meta), on = g.opt.cover, pm = projectMode();
      D.coverRows.hidden = !on; D.coverHint.hidden = !on;
      if (!on) return;
      DETAILS.forEach(([k, label]) => {
        const c = D.fields[k];
        const why = det[k] ? false : k === 'heading' ? 'The heading is part of this design\'s artwork.' : 'This design has no place for the ' + label.toLowerCase() + '.';
        c.setDisabled(why);
        if (!typing) c.setValue(g.cover[k]);
      });
      // Logo: an image already in the project (Library › Content); template patches are left out.
      const st = Studio.state, imgs = st ? (st.content.media || []).filter(m => m && m.kind === 'image' && !(m.from && (m.from.part === 'patch' || m.from.part === 'art'))) : [];
      if (!typing) D.logo.setOptions([['', imgs.length ? 'None' : 'No images in this project']].concat(imgs.map(m => [m.id, m.name || 'Image'])), imgs.some(m => m.id === g.cover.logo) ? g.cover.logo : '');
      D.logo.setDisabled(pm ? 'Import a logo in Library › Content after the project is created.' : g.logoSlot === false ? 'This design has no logo area.' : imgs.length ? false : 'Import a logo in Library › Content first.');
      D.subNote.textContent = det.subtitle && !String(g.cover.subtitle || '').trim() ? 'This design has a tagline area. Without a subtitle it stays blank.' : '';
      D.subNote.hidden = !D.subNote.textContent;
    }

    /* ================================================================ Use */
    /* The footer line. It is not a live region: errors are spoken once (assertive), progress once per phase. */
    function setStatus(text, kind, frac) {
      status.classList.toggle('is-error', kind === 'error');
      text = clean(text);
      setText(statusText, text);
      if (frac == null) bar2.hidden = true; else { bar2.hidden = false; bar2.setValue(frac); }
      if (kind === 'error') say(text, true);
    }
    function paintFootHint() {
      if (g.busy || status.classList.contains('is-error')) return;
      const folders = g.listing ? (g.listing.folders || []).length : 0, listed = g.items.filter(it => it.source !== 'file');
      setStatus(listed.length ? plural(usable(listed), 'template') + ' in ' + plural(folders, 'folder') + (listed.length > usable(listed) ? ' · ' + (listed.length - usable(listed)) + ' cannot be read' : '') : '', null, null);
    }
    function stop() { if (g.ac) g.ac.abort(); }
    /* Progress: the line and the bar follow every file; a screen reader hears each phase once as it starts. */
    function phase(key, text) { if (g.phase === key) return; g.phase = key; say(text); }
    function onProgress(p) {
      const line = progressLine(p);
      if (!line) return;
      if (line.say) phase(line.say[0], line.say[1]);
      setStatus(line.text, null, line.frac);
    }
    async function use() {
      if (g.busy || g.closed) return;
      const it = g.sel, why = useReason();
      if (why !== true) { setStatus(typeof why === 'string' ? why : 'Choose a template first.', 'error', null); return; }
      // Pick mode: the choice goes back to the New project form. Nothing is read, imported or created here.
      if (g.pick) { g.picked = it; dlg.close(true); return; }
      const pm = projectMode();
      let replace = !pm && g.opt.use === 'replace';
      // Replacing a page that has content asks first (its unsigned fields become unplaced, like Delete page).
      if (replace) {
        const cp = currentPage(), fields = M.onPage(cp.st, cp.id);
        if (cp.page.layers.length || fields.length) {
          const name = cp.page.name || 'Page ' + (cp.i + 1);
          const ok = await ui.confirm({ title: 'Replace "' + name + '"?', ok: 'Replace page',
            // Its signatories stay with it, on the new design (sign-guest-onair moves the project's people there;
            // sign-template-people-2026-11-23 keeps a page's own people on the new design's lines).
            body: 'Its layers are replaced by ' + it.name + '.' + (fields.length ? ' ' + (fields.length <= 3 ? listWords(fields.map(s => clean(M.displayName(cp.st, s)))) : fields.length + ' signatories')
              + (fields.length === 1 ? ' stays' : ' stay') + ' on it, on the new design.' : '') + ' You can undo this.' });
          if (!ok || g.closed) return;
        }
      }
      // One scene per page, no accidental copies (sign-scenes-pages-2026-11-23; the user: "Ask: go to it or copy"): a
      // design that is already in the project is gone to, unless another copy is asked for (for another recipient).
      if (!pm && !replace) {
        const st0 = Studio.state, have = st0 ? st0.content.pages.find(p => p && p.template && p.template.pack === it.file) : null;
        if (have) {
          const n = M.pageIndex(st0, have.id) + 1, hs = (st0.scenes || []).find(s => s && s.type === 'signing' && s.follow !== 'signer' && s.page === have.id);
          const v = await ui.dialog({ title: clean(it.name) + ' is already in this project', width: 460, className: 'sg-confirm', cancelValue: false,
            body: el('p', 'sg-dlg-text', { text: 'It is page ' + n + (hs ? ', scene ' + clean(hs.name) : '') + '. Go to it, or add another copy (for another recipient, say).' }),
            buttons: [{ label: 'Cancel', value: false }, { label: 'Add another copy', value: 'copy' }, { label: 'Go to it', value: 'go', primary: true, default: true }] }).result;
          if (!v || g.closed) return;
          if (v === 'go') {
            dlg.close(true);
            Studio.setPage(have.id);
            const scenes = Studio.module('scenes');
            if (hs && scenes && typeof scenes.armPvw === 'function') try { scenes.armPvw(hs.id); } catch (e) { /* the page is shown all the same */ }
            Studio.select(hs ? { kind: 'scene', id: hs.id } : { kind: 'page', id: have.id }, { source: 'gallery' });
            Studio.ui.toast(clean(it.name) + ' is page ' + n + (hs ? ', scene ' + clean(hs.name) : '') + '.', { kind: 'info' });
            return;
          }
        }
      }
      g.busy = true; g.ac = new AbortController(); g.phase = '';
      const signal = g.ac.signal;
      let w = null;
      paintUse();
      try {
        phase('open', 'Adding ' + it.name + '…');
        setStatus('Opening the template…', null, 0.02);
        const rec = await readItem(it, { signal, onBytes: (got, total) => setStatus('Opening the template · ' + mb(got) + (total ? ' of ' + mb(total) : ''), null, total ? 0.02 + 0.05 * got / total : 0.04) });
        if (signal.aborted) throw Object.assign(new Error('Stopped.'), { name: 'AbortError' });
        const pack = rec.pack, cover = g.opt.cover ? coverOpts(pack) : null;
        if (pm) {
          await createProjectFor(it, pack, cover, signal);
          replace = true;
        }
        w = {};
        const res = await addToProject(it, rec, { created: pm, replace, after: g.opt.after, editable: g.opt.text === 'all', cover, scene: g.opt.scene, signal, onProgress }, w);
        const said = resultText(it, res, w, { created: pm, cover });
        g.busy = false;
        dlg.close(true);
        // The toasts speak for themselves (announce): the result is heard once.
        Studio.ui.toast(said.main, { kind: 'info' });
        if (said.notes.length) Studio.ui.toast(said.notes.slice(0, 2).join(' '), { kind: 'warn' });
      } catch (e) {
        g.busy = false;
        // The pack itself failed (too large, damaged, gone): mark it, so it is not offered again.
        if (!g.closed && packFault(e) && !e.result) markBroken(it, errorText(e, w));
        if (!g.closed) { setStatus(errorText(e, w), 'error', null); paintUse(); }
        else if (!(e && (e.name === 'AbortError' || e.code === 'aborted'))) Studio.ui.toast(errorText(e, w), { kind: 'error' });
      } finally {
        g.ac = null;
        if (!g.closed) paintUse();
      }
    }
    function coverOpts(pack) {
      const det = detailsOf(pack.meta || SS.templates.meta(pack.template)), c = g.cover, out = { writeEvent: true, signers: 'keep' };
      DETAILS.forEach(([k]) => { const v = String(c[k] || '').trim(); if (det[k] && v) out[k] = v; });
      const st = Studio.state;
      if (c.logo && st && M.media(st, c.logo)) out.logoMediaId = c.logo;
      return out;
    }
    async function createProjectFor(it, pack, cover, signal) {
      const p = presetFor(pack.template.doc);
      const title = (cover && cover.title) || it.name;
      setStatus('Creating the project…', null, 0.08);
      // A template can be any page, so the project is a neutral signing ceremony (the guest screen then says "the
      // document"), or a launch for a cover; never a certificate project.
      const ok = await Studio.createProject({ kind: cover ? 'launch' : 'ceremony', title, org: cover && cover.org || '', venue: cover && cover.venue || '',
        date: cover && cover.date || longDate(), preset: p.preset, w: p.w, h: p.h, dpi: 300, template: 'blank' });
      if (!ok) throw new Error('The project could not be created.');
      const pid = Studio.project && Studio.project.id;
      setStatus('Opening the new project…', null, 0.09);
      await waitFor(() => { if (signal.aborted) throw new Error('stopped'); return Studio.state && Studio.project && Studio.project.id === pid && Studio.status.ok; },
        15000, 'The new project did not open. Open it from the project switcher, then add the template.');
      if (signal.aborted) throw Object.assign(new Error('Stopped.'), { name: 'AbortError' });
      g.arg = Object.assign({}, g.arg, { mode: 'page' });
    }

    /* ================================================================ folders and files */
    function foldersDialog() {
      foldersDialogFor({ listing: () => g.listing, load, say,
        // The opener can be the empty state's Add folder…, which is gone once templates are listed: focus then goes to
        // the templates (or the search field), not to the gallery's Close button.
        closed: from => { if (!g.closed && !(from && from.isConnected && dlg.el.contains(from))) (g.view.length && !grid.hidden ? grid : q).focus({ preventScroll: true }); } });
    }
    function pickPackFiles() {
      const Dk = global.OpenLiveDesktop;
      if (Dk && typeof Dk.selectOriginalFiles === 'function') {
        Promise.resolve().then(() => Dk.selectOriginalFiles({ kind: 'files' })).then(r => {
          if (!r || r.canceled || r.cancelled) return;
          if (r.error) throw new Error(r.error);
          addFiles((Array.isArray(r.files) ? r.files : []).map(rec => ({ name: rec.name || 'template.signtemplate', size: rec.size || 0, desktop: true,
            read() { return fetch(rec.url, { cache: 'no-store' }).then(x => { if (!x.ok) throw new Error('SHOWAVE could not read ' + rec.name + ' (' + x.status + ').'); return x.blob(); }).then(b => new File([b], rec.name, { type: 'application/zip' })); } })));
        }).catch(e => setStatus(e.message || 'The file picker failed.', 'error', null));
        return;
      }
      d.querySelectorAll('.sg-gal-file-input').forEach(n => n.remove());
      const input = el('input', 'sg-gal-file-input', { type: 'file', accept: '.signtemplate', multiple: true, tabindex: '-1', 'aria-hidden': 'true' });
      input.addEventListener('change', () => { const files = [...(input.files || [])]; input.remove(); if (files.length) addFiles(files); });
      input.addEventListener('cancel', () => input.remove());
      d.body.append(input);
      input.click();
    }
    /* Pack files from anywhere (the picker, a drop, Library › Import): read here, listed first, selected. */
    async function addFiles(files) {
      const added = [];
      let at = 0;
      for (const f0 of files) {
        const name = clean(f0 && f0.name) || 'file';
        if (!/\.signtemplate$/i.test(name)) { setStatus(name + ' is not a template pack (.signtemplate).', 'error', null); continue; }
        const item = { key: 'f:' + (++seq), id: null, source: 'file', file: name, folder: '', bytes: f0.size || 0, mtime: f0.lastModified || 0, meta: null, error: null,
          original: name.replace(/\.signtemplate$/i, '').replace(/\s*\[[^\]]*\]\s*$/, ''), category: '', thumb: null, blob: null };
        finishItem(item);
        g.items.splice(at++, 0, item);
        added.push(item);
        setStatus('Reading ' + name + '…', null, null);
        try {
          item.blob = typeof f0.read === 'function' ? await f0.read() : f0;
          item.bytes = item.blob.size;
          const pack = await SS.templates.read(item.blob);
          if (!g.closed) lruPut(reads, readKey(item), { pack, blob: item.blob }, READS_MAX);
          item.meta = Object.assign({}, pack.meta);
          item.original = clean(pack.template.name) || item.original;
          item.category = clean(pack.template.category);
          item.thumb = pack.thumb || null;
        } catch (e) {
          item.error = clean(e && e.message) || 'This template pack could not be read.';
        }
        if (g.closed) return;            // closed while reading: nothing is listed or kept
        finishItem(item);
        const card = g.cards.get(item.key);
        if (card) { recycleCard(card); g.cards.delete(item.key); }
      }
      if (!added.length) return;
      g.filter = { q: '', cat: '', orient: '' };
      q.value = ''; cat.setValue(''); orient.setValue('');
      paintCategories();
      applyFilter(true);
      select(added[0], false);
      const bad = added.filter(x => x.error);
      if (bad.length) setStatus(bad[0].file + ': ' + bad[0].error, 'error', null); else paintFootHint();
      grid.focus({ preventScroll: true });
    }

    /* ================================================================ lifecycle */
    g.reopen = a => {
      a = a || {};
      if (a.use === 'replace' || a.use === 'new') { g.opt.use = a.use; g.opt.after = a.use === 'new' && typeof a.after === 'string' ? a.after : null; }
      // gallery.scene asked while the dialog is open: the page is added with its scene (always a new page).
      if (!g.pick && typeof a.scene === 'boolean') { g.opt.scene = a.scene; if (a.scene) { g.opt.use = 'new'; g.opt.after = null; } }
      if (a.mode) g.arg = Object.assign({}, g.arg, { mode: a.mode });
      if (a.text === 'all' || a.text === 'designed') g.opt.text = a.text;
      if (a.files && a.files.length) addFiles(a.files);
      paintUse();
      setTimeout(() => { if (!g.closed) (g.sel ? grid : q).focus({ preventScroll: true }); }, 0);
    };
    // Record changes repaint only the Use controls, once per frame.
    g.onState = () => { if (g.stRaf || g.closed) return; g.stRaf = requestAnimationFrame(() => { g.stRaf = 0; if (!g.busy && !g.closed) paintUse(); }); };
    g.close = () => dlg.close(null);

    setTimeout(layout, 0);
    load().catch(() => {});
    if (arg.files && arg.files.length) addFiles(arg.files);
    paintUse();
    return g;
  }

  /* The import batch, as the gallery wants it (still ONE commit, so one undo step):
     - the page and its media are named after the template's display name (never the pack's "Certificate" wording);
     - Everything editable: every baked line with an un-bake patch becomes live text over its patch (the engine's
       unbakeOps, applied inside the same batch); a cover's hidden roles stay hidden;
     - a cover shows the subtitle once: the engine's COVER_MAP gives both an event-title line (when the design also has
       a name line) and a citation {subtitle}, so the citation is hidden when it would repeat the event-title line;
     - Replace current page: the new page takes the current page's place (same index), scenes and the shared current
       page that showed the old page show the new one, guarded by a require on the old page's id, on each of its
       fields still being unsigned and on the signing session being the one seen here (a signature that lands, or a
       signing session that opens on the page, during the read and upload gives a conflict, never an unplaced signed
       field). A page being signed right now is not replaced at all;
     - New page after a given page: the page list is set with the new page after it, guarded by every page's id and
       the list's length (as Library › Insert page after does), so a page added elsewhere meanwhile gives a conflict;
     - Scene from a template (w.scene): a Signing scene from the engine's SS.newScene shows the new page. It is set
       into the scene list after the operator's PVW scene (else at the end), guarded by the scene list as it is now,
       exactly as the Scenes module adds a scene (+ Scene), so a scene added elsewhere meanwhile gives a conflict. */
  function sceneName(st, base) {
    base = clean(base).slice(0, 48).trim() || SS.SCENE_TYPES.signing.label;
    const names = new Set((st.scenes || []).map(s => String(s && s.name || '').trim().toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let n = 2; n < 10000; n++) { const t = base + ' ' + n; if (!names.has(t.toLowerCase())) return t; }
    return base;
  }
  /* Templates place the project's own signatories (sign-guest-onair-2026-11-22). For each signature line of a design the
     engine makes a placeholder signatory named after the design's sample text (Korina Villanueva). Here the lines go to
     the project's own people instead, in their order, and each line's name and title print that person. Every signatory
     gets a place on the new page (their line, else a free place, never on top of another field: places[page]), so the
     signing shows on it as on every page (M.fieldsOn in the engine), each page with its own positions. Nobody's field
     moves off the page they sign on: the Take of a Signing scene of the new page makes it the page they sign on
     (M.airPlaceOps). Only when the new page replaces the one they sign on (Replace current page, a template that starts
     the project) do their fields move onto it, unless that page is on air and locked (Lock on air).
     A line with nobody for it prints nothing. A project with nobody in it yet gets Signatory 1, Signatory 2... on the
     lines, ready to be renamed. The lines stay on the page (template.fields: the place, who has it, its name and title
     layers) for later Takes. -> the batch's ops
     Since sign-template-people-2026-11-23 (the user: "remember templates usually have their own signatories" -> "Its
     own signatories") that is how a template starts a project, or takes the place of a page of the project's people
     (Replace current page). A template added as a page or as a scene has its own signatories instead: the people the
     engine made for its lines, named Signatory N (never the design's sample names) and ready to be renamed, sign that
     page only, and the page carries people: 'own' (the engine's M.signsOn), so nobody else gets a place on it.
     Replacing a page that has its own people keeps them, on the new design's lines. */
  function ownSignatories(st, ops, page, w) {
    const U = SS.util;
    const made = ops.filter(op => op && op.op === 'set' && Array.isArray(op.path) && op.path.length === 2 && op.path[0] === 'signers'
      && op.value && op.value.placeholder === true && op.value.marker && op.value.marker.page === page.id);
    if (!made.length || !page.template) return ops;
    const layerOf = (sid, key) => (page.layers || []).find(l => l && l.bind === 'signer.' + sid + '.' + key) || null;
    const lines = made.map(op => ({ sid: op.path[1], marker: op.value.marker, name: layerOf(op.path[1], 'name'), title: layerOf(op.path[1], 'title'), who: null }));
    const fieldsOf = () => lines.map(f => ({ cx: f.marker.cx, cy: f.marker.cy, h: f.marker.h, aspect: f.marker.aspect, signer: f.who || null,
      name: f.name && f.name.id || null, title: f.title && f.title.id || null }));
    // Its own signatories (sign-template-people-2026-11-23): a template added as a page or a scene, or put in place of
    // a page that has its own people. Those people stay with the page: they take the new design's lines in order
    // (more lines than people: new ones for the rest; more people than lines: free places on the new page).
    const old = w.replace && w.oldId ? M.page(st, w.oldId) : null;
    // The people whose field is on the page it takes the place of stay with it (sign-template-lines-2026-11-23). A page
    // nobody signs now gets the template's own people, as Add page does.
    const onOld = old ? M.list(st).filter(s => s.marker && s.marker.page === old.id) : [];
    if (!w.created && (!w.replace || (old && (old.people === 'own' || !onOld.length)))) {
      const keep = onOld;
      const taken = new Set(), spot = {};
      const bindTo = (layer, id, key) => { if (!layer) return; layer.text = '{signer.' + id + '.' + key + '}'; layer.bind = 'signer.' + id + '.' + key; layer.hidden = false; };
      lines.forEach((f, i) => {
        const s = keep[i];
        if (s) { f.who = s.id; taken.add(f.sid); spot[s.id] = Object.assign({}, f.marker); bindTo(f.name, s.id, 'name'); bindTo(f.title, s.id, 'title'); }
        else f.who = f.sid;
      });
      // Names are Signatory N (a design's sample names are not people); each keeps its line's role as the design gives it
      // (Manager, Director...) as a title to start from, so a line that prints only the role looks as designed.
      let n = (st.order || []).length;
      made.forEach(op => { if (!taken.has(op.path[1])) op.value.name = 'Signatory ' + (++n); });
      page.people = 'own';
      page.template.fields = fieldsOf();
      const out = ops.filter(op => !((made.indexOf(op) >= 0 && taken.has(op.path[1])) || (op && op.op === 'push' && Array.isArray(op.path) && op.path.join('.') === 'order' && taken.has(op.value))));
      const rest = keep.slice(lines.length);
      if (rest.length) {
        const temp = U.clone(st);
        temp.content.pages = temp.content.pages.concat([U.clone(page)]);
        Object.keys(spot).forEach(id => { temp.signers[id].marker = spot[id]; });
        made.forEach(op => { if (!taken.has(op.path[1])) { temp.signers[op.path[1]] = U.clone(op.value); temp.order = (temp.order || []).concat([op.path[1]]); } });
        const r = M.placeFields(temp, page.id, rest.length);
        rest.forEach((s, k) => { if (r && r.markers && r.markers[k]) spot[s.id] = r.markers[k]; });
      }
      keep.forEach(s => { if (spot[s.id]) out.push(OPS.set(['signers', s.id, 'marker'], spot[s.id])); });
      w.ownPeople = made.filter(op => !taken.has(op.path[1])).map(op => op.value.name);
      w.keptPeople = keep.filter(s => spot[s.id]).map(s => clean(M.displayName(st, s)));
      return out;
    }
    const all = M.list(st);
    if (!all.length) {
      // Nobody yet: the lines keep their placeholders, as Signatory 1, Signatory 2..., never the design's sample names.
      // Each keeps the role the design gives its line (sign-template-lines-2026-11-23: it was cleared, so the design's
      // role lines printed blank).
      made.forEach((op, i) => { op.value.name = 'Signatory ' + (i + 1); });
      lines.forEach(f => { f.who = f.sid; });
      page.template.fields = fieldsOf();
      w.ownPeople = made.map(op => op.value.name);
      return ops;
    }
    // Every line gets somebody (sign-template-lines-2026-11-23; the user: "some templates have their own default
    // signatories always the user should just add in case they want more"). The people whose field is on the page it
    // takes the place of take its lines in order; every other line keeps the template's own signatory (Signatory N, the
    // role its design gives it), who signs this page only (own: true, the engine's M.signsOn) unless the template starts
    // the project (they are then the project's first people). Nobody is dropped and no line prints nothing. The
    // project's people keep a place on it, as before (sign-guest-onair).
    const proj = all.filter(s => s.marker && !M.ownPerson(st, s)), real = proj.filter(s => !s.placeholder), people = real.length ? real : proj;
    const bind = (layer, id, key) => { if (!layer) return; layer.text = '{signer.' + id + '.' + key + '}'; layer.bind = 'signer.' + id + '.' + key; layer.hidden = false; };
    const taken = new Set(), spot = {};
    lines.forEach((f, i) => {
      const s = onOld[i];
      if (s) { f.who = s.id; taken.add(f.sid); spot[s.id] = Object.assign({}, f.marker); bind(f.name, s.id, 'name'); bind(f.title, s.id, 'title'); }
      else f.who = f.sid;
    });
    let n = (st.order || []).length;
    made.forEach(op => { if (taken.has(op.path[1])) return; op.value.name = 'Signatory ' + (++n); if (!w.created) op.value.own = true; });
    // Everyone else's place on the new page: a free place found with the lines already taken.
    const rest = onOld.slice(lines.length).concat(people.filter(s => onOld.indexOf(s) < 0));
    if (rest.length) {
      const temp = U.clone(st);
      temp.content.pages = temp.content.pages.concat([U.clone(page)]);
      Object.keys(spot).forEach(id => { temp.signers[id].marker = spot[id]; });
      made.forEach(op => { if (!taken.has(op.path[1])) { temp.signers[op.path[1]] = U.clone(op.value); temp.order = (temp.order || []).concat([op.path[1]]); } });
      const r = M.placeFields(temp, page.id, rest.length);
      rest.forEach((s, k) => { if (r && r.markers && r.markers[k]) spot[s.id] = r.markers[k]; });
    }
    page.template.fields = fieldsOf();
    const out = ops.filter(op => !((made.indexOf(op) >= 0 && taken.has(op.path[1])) || (op && op.op === 'push' && Array.isArray(op.path) && op.path.join('.') === 'order' && taken.has(op.value))));
    w.ownPeople = made.filter(op => !taken.has(op.path[1])).map(op => op.value.name);
    w.keptPeople = onOld.filter(s => spot[s.id]).map(s => clean(M.displayName(st, s)));
    // A field on a page that is on air and locked stays there (the lock's own question, asked of the move itself).
    const held = id => { try { return !!Studio.lockReason([OPS.set(['signers', id, 'marker'], Object.assign({}, st.signers[id].marker, { page: page.id }))]); } catch (e) { return false; } };
    const gone = (w.replace || w.created) && w.oldId ? w.oldId : null;      // the page they sign on goes away
    Object.keys(spot).forEach(id => {
      const s = st.signers[id];
      if (gone && s.marker.page === gone && !s.signature && !held(id)) out.push(OPS.set(['signers', id, 'marker'], spot[id]));
      else out.push(OPS.set(['signers', id, 'places', page.id], spot[id]));
    });
    return out;
  }
  function commitRewritten(w, label, ops, x) {
    const st = Studio.state;
    if (!st) return Promise.resolve({ ok: false, error: 'Open or create a project first.' });
    ops = ops.slice();
    const pi = ops.findIndex(op => op && op.op === 'push' && Array.isArray(op.path) && op.path.join('.') === 'content.pages');
    const require = (x && x.require || []).slice();
    if (pi >= 0) {
      const page = ops[pi].value;
      ops.forEach(op => {
        if (op && op.op === 'push' && op.path.join('.') === 'content.media' && op.value && typeof op.value.name === 'string' && w.origName && w.display !== w.origName && op.value.name.indexOf(w.origName) === 0) {
          op.value.name = w.display + op.value.name.slice(w.origName.length);
        }
      });
      if (w.editable) w.madeLive = makeEditable(page, w.cover);
      if (w.cover) w.duplicates = coverOnce(page);
      ops = ownSignatories(st, ops, page, w);              // the project's own people, never the design's sample names
      if (w.replace) {
        const i = M.pageIndex(st, w.oldId);
        if (i < 0) return Promise.resolve({ ok: false, error: 'The page to replace is no longer in the project.' });
        const fieldIds = (st.order || []).filter(id => { const s = st.signers && st.signers[id]; return s && s.marker && s.marker.page === w.oldId; });
        if (fieldIds.some(id => st.signers[id].signature)) return Promise.resolve({ ok: false, error: 'Page ' + (i + 1) + ' has signatures now, so it was not replaced. Add the template as a new page.' });
        const sid = st.session && typeof st.session.signerId === 'string' ? st.session.signerId : null;
        if (sid && fieldIds.indexOf(sid) >= 0) {
          return Promise.resolve({ ok: false, error: clean(M.displayName(st, st.signers[sid])) + ' is signing on page ' + (i + 1) + ' now, so it was not replaced. Add the template as a new page.' });
        }
        fieldIds.forEach(id => require.push({ path: ['signers', id, 'signature'], eq: null }));
        require.push({ path: ['session', 'signerId'], eq: sid });
        ops[pi] = OPS.set(['content', 'pages', i], page);
        require.push({ path: ['content', 'pages', i, 'id'], eq: w.oldId });
        (st.scenes || []).forEach((s, j) => {
          if (!s) return;
          if (s.page === w.oldId) {
            ops.push(OPS.set(['scenes', j, 'page'], page.id)); require.push({ path: ['scenes', j, 'id'], eq: s.id });
            // The page's own scene is named after the page (sign-scenes-pages-2026-11-23): it takes the new design's name.
            const was = String(st.content.pages[i].name || '');
            if (s.type === 'signing' && s.follow !== 'signer' && (s.name === was || /^Page \d+$/.test(String(s.name || '')))) ops.push(OPS.set(['scenes', j, 'name'], sceneName(st, w.display)));
          }
          if (s.card && s.card.page === w.oldId) { ops.push(OPS.set(['scenes', j, 'card', 'page'], page.id)); require.push({ path: ['scenes', j, 'id'], eq: s.id }); }
        });
        if (st.settings && st.settings.page === w.oldId) ops.push(OPS.set(['settings', 'page'], page.id));
      } else if (w.after) {
        const pages = st.content.pages, ai = M.pageIndex(st, w.after);
        if (ai >= 0 && ai < pages.length - 1) {
          ops[pi] = OPS.set(['content', 'pages'], pages.slice(0, ai + 1).concat([page], pages.slice(ai + 1)));
          pages.forEach((p, i) => require.push({ path: ['content', 'pages', i, 'id'], eq: p.id }));
          require.push({ path: ['content', 'pages', pages.length], eq: null });
        }
      }
      if (w.scene && !w.replace) {
        const list = (st.scenes || []).slice(), scenes = Studio.module('scenes');
        const pvw = scenes && typeof scenes.pvw === 'function' ? scenes.pvw() : null, at = pvw ? list.findIndex(s => s && s.id === pvw) : -1;
        const sc = SS.newScene('signing', { page: page.id, name: sceneName(st, w.display) });
        list.splice(at >= 0 ? at + 1 : list.length, 0, sc);
        ops.push(OPS.set(['scenes'], list));
        require.push({ path: ['scenes'], eq: st.scenes });
        w.scene = { id: sc.id, name: sc.name };
      }
    }
    const why = Studio.lockReason(ops);
    if (why) return Promise.resolve({ ok: false, locked: true, error: String(why) });
    return Studio.commit(label, ops, Object.assign({}, x, { require, quiet: true }));
  }
  function makeEditable(page, cover) {
    const live = [], byId = Object.create(null), MAP = SS.templates.COVER_MAP || {};
    (page.layers || []).forEach(l => { if (l && l.id) byId[l.id] = l; });
    (page.layers || []).forEach(l => {
      if (!l || l.type !== 'text' || !l.baked || !l.baked.patch || l.baked.live) return;
      if (cover && own(MAP, l.role) && MAP[l.role] === 'hide') return;
      const patch = byId[l.baked.patch];
      if (!patch) return;
      l.hidden = false;
      l.baked = { patch: l.baked.patch, live: true };
      patch.hidden = false;
      if (l.role && live.indexOf(l.role) < 0) live.push(l.role);
    });
    return live;
  }
  /* Cover pages: a citation or message line that would print the same words as a visible event-title or headline
     line (both {subtitle}, or the same literal subtitle) is hidden, so the subtitle appears once. -> [{kept, hid}] */
  function coverOnce(page) {
    const text = l => String(l.text == null ? '' : l.text).trim();
    const lines = (page.layers || []).filter(l => l && l.type === 'text' && !l.hidden);
    const titleLines = lines.filter(l => (l.role === 'eventTitle' || l.role === 'headline') && text(l));
    const out = [];
    lines.forEach(l => {
      if (l.role !== 'citation' && l.role !== 'message') return;
      const twin = titleLines.find(t => text(t) === text(l));
      if (!twin) return;
      // Hidden, not deleted: the Inspector can show it again. A live twin keeps its patch, so the area stays clear.
      l.hidden = true;
      out.push({ kept: twin.role, hid: l.role });
    });
    return out;
  }

  /* ================================================================ the Templates row (New project › Start from) */
  /* row({onChoose(item | null, {user, gone})}) -> {el, value, count, setValue(item | null), refresh(), pickAll(),
     focus(), dispose()}. The usable packs of the template folders as one horizontally scrolling listbox for the New
     project form: arrow keys move the active card, Enter or Space chooses it, a click chooses. "All templates…" at the
     end of the row opens the dialog in pick mode. Only the cards in view (and ROW_MARGIN either side) exist. They get
     their thumbnail through the dialog's pipeline (thumbBlob, decodeThumb, at most THUMB_JOBS at once); the decoded
     bitmap is drawn and closed at once and a card's canvas is zeroed when it leaves, so the row never holds more
     pixels than it shows. No pack is read here. The row lets go of everything when it leaves the document. */
  function makeRow(o) {
    o = o || {};
    const ui = Studio.ui, el = ui.el, d = global.document, STEP = ROW_CARD + ROW_GAP;
    const r = { items: [], files: [], view: [], chosen: null, active: -1, listing: null, error: null, loading: true, q: '', state: '',
      cards: new Map(), pool: [], want: [], pending: new Set(), failed: new Set(), jobs: 0, raf: 0, visible: null, disposed: false, shown: false, ro: null };
    retain();
    rows.add(r);

    const count = el('span', 'sg-gal-row-count');
    const q = ui.search({ placeholder: 'Search templates', ariaLabel: 'Search templates', debounce: 80, onInput: v => { r.q = v.trim().toLowerCase(); applyFilter(true); } });
    const head = el('div', 'sg-gal-row-head', null, [el('span', 'sg-gal-row-title', { text: 'Templates' }), count, q]);
    const list = el('div', 'sg-gal-row-list', { role: 'listbox', tabindex: '0', 'aria-label': 'Templates', 'aria-orientation': 'horizontal' });
    const space = el('div', 'sg-gal-row-space');
    list.append(space);
    const stateBox = el('div', 'sg-gal-row-state', { hidden: true });
    const all = ui.button({ label: 'All templates…', icon: 'layers', className: 'sg-gal-row-all', title: 'See every template, with search, filters and a large preview', onClick: () => pickAll() });
    const root = el('div', 'sg-gal-row', { role: 'group', 'aria-label': 'Templates' }, [head, el('div', 'sg-gal-row-body', null, [list, stateBox, all])]);

    /* ---- listing ---- */
    /* GET templates, or a folder action from the Template folders dialog (its answer is the new listing). A failed
       folder action leaves the row as it was; the folders dialog shows its sentence. */
    function load(action) {
      const p = action ? SS.postJSON('templates', null, action) : SS.getJSON('templates');
      return p.then(res => {
        if (action) foldersChanged(r);
        if (r.disposed) return res;
        r.listing = res; r.error = null; r.loading = false;
        build();
        return res;
      }, e => {
        if (!r.disposed && (!action || !r.listing)) { r.listing = null; r.loading = false; r.error = clean(apiError(e, 'The templates could not be listed.')); build(); }
        throw e;
      });
    }
    function refresh() { return load().then(() => true, () => false); }
    function build() {
      // Packs that cannot be read are not offered here (the Templates dialog lists them, with the reason).
      r.items = r.files.concat(itemsOf(r.listing).filter(it => !it.error));
      // A new listing makes new items: the choice follows its key. A chosen pack that is no longer listed is dropped,
      // and the form is told, so it never creates a project from a pack that has gone.
      if (r.chosen) {
        const same = r.items.find(it => it.key === r.chosen.key);
        if (same) r.chosen = same;
        else if (r.listing) { r.chosen = null; if (o.onChoose) o.onChoose(null, { user: false, gone: true }); }
      }
      r.cards.forEach(c => recycle(c)); r.cards.clear();
      applyFilter(false);
    }
    function applyFilter(typed) {
      const words = wordsOf(r.q);
      r.view = r.items.filter(it => hasWords(it, words));
      const total = r.items.length, n = r.view.length;
      count.textContent = !total ? '' : n === total ? total + ' on this computer' : n + ' of ' + total;
      q.hidden = !total;
      paintState(r.loading ? 'loading' : r.error ? 'error' : !total ? 'none' : !n ? 'filtered' : '');
      r.active = -1;
      if (typed) list.scrollLeft = 0;
      layout();
    }
    /* What the row says when it has no cards to show, in plain words, with the one key that helps. */
    function paintState(kind) {
      const key = kind + '|' + (kind === 'error' ? r.error : '');
      if (r.state === key) return;
      r.state = key;
      const had = stateBox.contains(d.activeElement);
      stateBox.replaceChildren();
      stateBox.hidden = !kind; list.hidden = !!kind;
      all.hidden = kind === 'loading' || kind === 'error' || kind === 'none';
      if (!kind) { if (had) list.focus({ preventScroll: true }); return; }
      r.cards.forEach(c => recycle(c)); r.cards.clear();
      const msg = text => el('span', 'sg-gal-row-msg', { text });
      if (kind === 'loading') stateBox.append(msg('Loading templates…'));
      else if (kind === 'error') stateBox.append(msg('Templates are not available. ' + (r.error || '')), ui.button({ label: 'Try again', small: true, onClick: () => refresh() }));
      else if (kind === 'none') stateBox.append(msg('No template packs on this computer yet.'),
        ui.button({ label: 'Add folder…', icon: 'folder', small: true, title: 'Choose the folders Sign lists templates from', onClick: () => folders() }));
      else if (kind === 'filtered') stateBox.append(msg('No templates match.'),
        ui.button({ label: 'Clear search', small: true, onClick: () => { q.value = ''; r.q = ''; applyFilter(true); q.focus({ preventScroll: true }); } }));
      if (kind === 'error') Studio.announce('Templates are not available. ' + (r.error || ''));
      if (had) { const b = stateBox.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
    }
    function folders() {
      foldersDialogFor({ listing: () => r.listing, load, say: (text, assertive) => Studio.announce(text, !!assertive),
        closed: () => { if (!r.disposed) focus(); } });
    }
    function focus() {
      const t = !list.hidden && r.view.length ? list : stateBox.querySelector('button') || (q.hidden ? null : q);
      if (t) t.focus({ preventScroll: true });
    }

    /* ---- cards (virtualised: a card exists only while it is in view) ---- */
    function layout() {
      space.style.width = Math.max(0, r.view.length * STEP - ROW_GAP) + 'px';
      render();
    }
    function schedule() { if (r.raf || r.disposed) return; r.raf = requestAnimationFrame(() => { r.raf = 0; render(); }); }
    function render() {
      if (r.disposed || list.hidden) return;
      const n = r.view.length, W = list.clientWidth, left = list.scrollLeft;
      if (!W) return;                          // not laid out: the form is not in the document yet, or is hidden
      const i0 = Math.max(0, Math.floor(left / STEP) - ROW_MARGIN), i1 = Math.min(n - 1, Math.floor((left + W - 1) / STEP) + ROW_MARGIN);
      const show = [];
      for (let i = i0; i <= i1; i++) show.push(i);
      // The active card stays while the listbox has focus: it is the active descendant.
      if (r.active >= 0 && r.active < n && d.activeElement === list && show.indexOf(r.active) < 0) { show.push(r.active); show.sort((a, b) => a - b); }
      const keep = new Set(show.map(i => r.view[i].key));
      r.cards.forEach((card, key) => { if (!keep.has(key)) { recycle(card); r.cards.delete(key); } });
      let prev = null;
      for (const i of show) {
        const it = r.view[i];
        let card = r.cards.get(it.key);
        if (!card) { card = cardFor(it); r.cards.set(it.key, card); }
        const x = i * STEP;
        if (card.x !== x) { card.x = x; card.style.transform = 'translateX(' + x + 'px)'; }
        const pos = (i + 1) + '/' + n;
        if (card.pos !== pos) { card.pos = pos; card.setAttribute('aria-posinset', String(i + 1)); card.setAttribute('aria-setsize', String(n)); }
        const at = prev ? prev.nextSibling : space.firstChild;
        if (card !== at) space.insertBefore(card, at);
        prev = card;
        paintCard(card, it, i);
      }
      r.visible = keep;
      const active = r.active >= 0 && r.view[r.active] ? r.cards.get(r.view[r.active].key) : null;
      if (active) list.setAttribute('aria-activedescendant', active.id); else list.removeAttribute('aria-activedescendant');
      pump();
    }
    function cardFor(it) {
      let card = r.pool.pop();
      if (!card) {
        const cv = el('canvas', 'sg-gal-thumb-cv', { 'aria-hidden': 'true', 'data-preserve-typography': '' });
        const ph = el('span', 'sg-gal-ph');
        const nameEl = el('div', 'sg-gal-card-name');
        card = el('div', 'sg-gal-row-card', { role: 'option', id: 'sg-gal-r-' + (++seq) }, [el('div', 'sg-gal-thumb', null, [cv, ph]), nameEl]);
        card.cv = cv; card.ph = ph; card.nameEl = nameEl;
        card.addEventListener('pointerdown', e => { if (e.button === 0) e.preventDefault(); });   // keep focus on the listbox
        card.addEventListener('click', () => {
          if (!card.item) return;
          r.active = r.view.indexOf(card.item);
          list.focus({ preventScroll: true });
          choose(card.item, true);
        });
      }
      const size = it.meta && it.meta.doc ? sizeWords(it.meta.doc) : '';
      card.item = it; card.x = -1; card.pos = ''; card.drawn = false; card.on = null; card.act = null;
      card.dataset.key = it.key;
      card.setAttribute('aria-label', [it.name, it.source === 'file' ? 'pack file' : '', size].filter(Boolean).join(', '));
      card.title = it.name + (size ? ' · ' + size : '');
      card.nameEl.textContent = it.name;
      card.cv.hidden = true; card.ph.hidden = false; card.ph.textContent = it.thumb ? 'Loading…' : 'No preview';
      return card;
    }
    /* A card that left the view: its pixels go now, and its node waits to be used again. */
    function recycle(card) {
      card.remove(); card.item = null;
      card.cv.width = 0; card.cv.height = 0;
      if (r.pool.length < ROW_POOL && !r.disposed) r.pool.push(card);
    }
    function paintCard(card, it, i) {
      const on = !!r.chosen && r.chosen.key === it.key, act = i === r.active;
      if (card.on !== on) { card.on = on; card.classList.toggle('is-selected', on); card.setAttribute('aria-selected', String(on)); }
      if (card.act !== act) { card.act = act; card.classList.toggle('is-active', act); }
      if (!card.drawn && it.thumb) wantThumb(it);
    }
    function wantThumb(it) {
      const k = it.key + '|' + it.version;
      if (r.pending.has(k) || r.failed.has(k)) return;
      r.pending.add(k);
      r.want.push(it);
    }
    /* At most THUMB_JOBS thumbnails in flight, for cards in view only: a card scrolled away before its turn is
       skipped. The decoded bitmap is drawn and closed at once, so the card's canvas is the only place its pixels are. */
    function pump() {
      while (r.jobs < THUMB_JOBS && r.want.length) {
        const it = r.want.shift(), k = it.key + '|' + it.version;
        if (!r.visible || !r.visible.has(it.key)) { r.pending.delete(k); continue; }
        r.jobs++;
        thumbBlob(it).then(blob => { if (!blob) throw new Error('no thumb'); return decodeThumb(blob, ROW_CARD); }).then(bmp => {
          const card = r.disposed ? null : r.cards.get(it.key);
          if (card && card.item === it) drawThumb(card, bmp);
          try { bmp.close(); } catch (e) { /* closed */ }
        }, () => {
          r.failed.add(k);
          const card = r.cards.get(it.key);
          if (card && card.item === it) card.ph.textContent = 'No preview';
        }).then(() => { r.jobs--; r.pending.delete(k); if (!r.disposed) pump(); });
      }
    }
    function drawThumb(card, bmp) {
      const dpr = Math.min(2, global.devicePixelRatio || 1), bw = ROW_CARD - 10, bh = ROW_THUMB - 10;
      const s = Math.min(bw / bmp.width, bh / bmp.height), w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      const cv = card.cv;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const c2 = cv.getContext('2d', { alpha: false });
      c2.imageSmoothingQuality = 'high';
      c2.drawImage(bmp, 0, 0, cv.width, cv.height);
      cv.hidden = false; card.ph.hidden = true; card.drawn = true;
    }

    /* ---- choosing ---- */
    function repaint() { r.cards.forEach(card => { if (card.item) paintCard(card, card.item, r.view.indexOf(card.item)); }); }
    function choose(it, user) {
      if (!it || it.error) return;
      r.chosen = it;
      repaint();
      if (o.onChoose) o.onChoose(it, { user: !!user, gone: false });
    }
    function reveal(i) {
      const x0 = i * STEP, x1 = x0 + ROW_CARD, W = list.clientWidth;
      if (x0 < list.scrollLeft) list.scrollLeft = x0;
      else if (W && x1 > list.scrollLeft + W) list.scrollLeft = x1 - W;
    }
    function setActive(i, scroll) {
      const n = r.view.length;
      r.active = n ? Math.max(0, Math.min(n - 1, i)) : -1;
      if (r.active >= 0 && scroll !== false) reveal(r.active);
      render();
    }
    /* A choice made in the dialog (pick mode): the row's own item for it, or a pack file the operator imported there,
       which is listed first. */
    function take(it, user) {
      let mine = r.items.find(x => x.key === it.key);
      if (!mine && it.source === 'file' && !it.error) { r.files.unshift(it); r.items.unshift(it); mine = it; }
      if (!mine) return null;
      if (r.q) { q.value = ''; r.q = ''; }
      applyFilter(false);
      r.active = r.view.indexOf(mine);
      reveal(r.active);
      choose(mine, user);
      render();
      return mine;
    }
    function pickAll() {
      return pick({ selected: r.chosen }).then(it => {
        if (r.disposed) return it;
        // Folders may have been added or removed in the dialog: list again, then mark the choice.
        return refresh().then(() => { if (it && !r.disposed) take(it, true); return it; });
      });
    }
    list.addEventListener('scroll', schedule, { passive: true });
    // The keyboard starts on the chosen card when it is listed, else on the first card in view.
    list.addEventListener('focus', () => {
      const n = r.view.length;
      if (!n) return;
      const ci = r.chosen ? r.view.findIndex(it => it.key === r.chosen.key) : -1;
      if (r.active < 0 || r.active >= n) setActive(ci >= 0 ? ci : Math.ceil(list.scrollLeft / STEP), ci >= 0);
      else render();
    });
    list.addEventListener('blur', () => render());
    list.addEventListener('keydown', e => {
      const n = r.view.length;
      if (!n || e.altKey || e.ctrlKey || e.metaKey) return;
      const i = r.active < 0 ? 0 : r.active, page = Math.max(1, Math.floor(list.clientWidth / STEP));
      let j = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = i + 1;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = i - 1;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = n - 1;
      else if (e.key === 'PageDown') j = i + page;
      else if (e.key === 'PageUp') j = i - page;
      else if (e.key === 'Enter' || e.key === ' ') {
        // Chooses the active card. The form's own Enter (Create project) and the dialog's never see it.
        e.preventDefault(); e.stopPropagation();
        if (r.view[i]) { r.active = i; choose(r.view[i], true); }
        return;
      }
      if (j == null) return;
      e.preventDefault(); e.stopPropagation();
      setActive(j);
    });
    // A mouse wheel moves the row sideways. At either end the wheel is left alone, so the form scrolls as usual.
    list.addEventListener('wheel', e => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const max = list.scrollWidth - list.clientWidth, next = Math.max(0, Math.min(max, list.scrollLeft + e.deltaY));
      if (next === list.scrollLeft) return;
      e.preventDefault();
      list.scrollLeft = next;
    }, { passive: false });
    // Enter in the search field goes to the cards; it never creates the project.
    q.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
      e.preventDefault(); e.stopPropagation();
      if (r.view.length) list.focus({ preventScroll: true });
    });

    /* ---- lifecycle ---- */
    function dispose() {
      if (r.disposed) return;
      r.disposed = true;
      rows.delete(r);
      cancelAnimationFrame(r.raf);
      if (r.ro) r.ro.disconnect();
      r.cards.forEach(c => recycle(c)); r.cards.clear();
      r.pool.length = 0;
      space.replaceChildren(); stateBox.replaceChildren();
      r.items = []; r.files = []; r.view = []; r.chosen = null; r.listing = null; r.want = []; r.visible = null;
      r.pending.clear(); r.failed.clear();
      release();
    }
    r.dispose = dispose;
    r.refresh = refresh;
    r.el = root;
    r.born = Date.now();
    /* The row is laid out again when its width changes, and lets go when it has left the document (the project
       opened, the dialog closed): a removed element reports a size of zero. A row in a hidden area has no size to
       lose, so sweepRows also looks whenever the record or the project changes. shown: it has been in the document. */
    r.ro = new ResizeObserver(() => {
      if (!root.isConnected) { if (r.shown) dispose(); return; }
      r.shown = true;
      schedule();
    });
    setTimeout(() => { if (!r.disposed && root.isConnected) r.shown = true; }, 0);
    r.ro.observe(root);
    r.ro.observe(list);

    applyFilter(false);
    load().catch(() => {});
    return {
      el: root,
      get value() { return r.chosen; },
      get count() { return r.items.length; },
      /* The form's choice, marked (an item) or cleared (null). The form is not called back. */
      setValue(it) {
        const key = it ? it.key : null;
        if ((r.chosen ? r.chosen.key : null) === key) return;
        r.chosen = it ? r.items.find(x => x.key === key) || it : null;
        repaint();
      },
      refresh, pickAll, focus, dispose
    };
  }

  /* A folder was added, removed or rescanned (in the dialog or in a row): every other row lists again, so the start
     screen and the New project dialog never disagree about what is on this computer. */
  function foldersChanged(from) { rows.forEach(r => { if (r !== from && !r.disposed) r.refresh(); }); }
  /* Rows whose form is no longer in the document let go (see the row's ResizeObserver). A row that never reached the
     document goes after half a minute. */
  function sweepRows() {
    rows.forEach(r => {
      if (r.el.isConnected) { r.shown = true; return; }
      if (r.shown || Date.now() - r.born > 30000) r.dispose();
    });
  }

  /* fillLines() -> Promise<{ok, added: [{name, title, page}], skipped: [page numbers], error}> (sign-template-lines-
     2026-11-23; the user: "some templates have their own default signatories always the user should just add in case
     they want more" -> "Yes, fill them"). A template page added before this may have a signature line with nobody
     (M.emptyLines). Each such line gets its own signatory, as a template brings them now: Signatory N with the role the
     design gives that line (read from its template when the pack is listed, else no title), on that line, signing that
     page only (own: true), and the line prints them again. One undoable step. A line on a page that is on air and
     locked is left as it is. Library › Signatories offers it. */
  async function lineRoles(st, empty) {
    const ids = new Set(empty.map(e => { const p = M.page(st, e.page); return p && p.template && p.template.id; }).filter(Boolean)), out = {};
    if (!ids.size) return out;
    let items = [];
    try { items = itemsOf(await SS.getJSON('templates')).filter(it => !it.error && it.meta && ids.has(it.meta.id)); } catch (e) { return out; }
    for (const it of items) {
      if (out[it.meta.id]) continue;
      try {
        const pack = await SS.templates.read(await fetchPack(it, undefined, () => {}), {});
        const pg = pack && pack.template && (pack.template.pages || [])[0];
        if (!pg) continue;
        // The engine's own choice of a line's title: the text of its role layer, else the field's title.
        out[it.meta.id] = (pg.fields || []).map(f => {
          const l = (pg.layers || []).find(x => x && x.type === 'text' && x.role === 'sig' + f.slot + '_role');
          return clean(l ? l.text : f.title).slice(0, 200);
        });
      } catch (e) { /* the role stays unknown */ }
    }
    return out;
  }
  async function fillLines() {
    if (!Studio.state) return { ok: false, added: [], skipped: [], error: 'Open or create a project first.' };
    const ce = Studio.canEdit();
    if (ce !== true) return { ok: false, added: [], skipped: [], error: String(ce) };
    if (!M.emptyLines || !M.emptyLines(Studio.state).length) return { ok: true, added: [], skipped: [] };
    const roles = await lineRoles(Studio.state, M.emptyLines(Studio.state));
    const st = Studio.state;                               // as it is now: the templates take a moment to read
    if (!st) return { ok: false, added: [], skipped: [], error: 'Open or create a project first.' };
    const U = SS.util, ops = [], require = [], added = [], skipped = [];
    let n = (st.order || []).length;
    M.emptyLines(st).forEach(e => {
      const page = st.content.pages[e.index], f = e.field, sid = U.uid('s'), name = 'Signatory ' + (n + 1);
      const title = (roles[page.template.id] || [])[e.line] || '';
      const marker = { page: page.id, cx: f.cx, cy: f.cy, h: f.h, aspect: +f.aspect || 3 };
      const add = [OPS.set(['signers', sid], { id: sid, name, title, org: '', placeholder: true, own: true, marker, signature: null }),
        OPS.push(['order'], sid), OPS.set(['content', 'pages', e.index, 'template', 'fields', e.line, 'signer'], sid)];
      ['name', 'title'].forEach(key => {
        const li = f[key] ? (page.layers || []).findIndex(l => l && l.id === f[key]) : -1;
        if (li < 0) return;
        add.push(OPS.set(['content', 'pages', e.index, 'layers', li, 'text'], '{signer.' + sid + '.' + key + '}'),
          OPS.set(['content', 'pages', e.index, 'layers', li, 'bind'], 'signer.' + sid + '.' + key),
          OPS.set(['content', 'pages', e.index, 'layers', li, 'hidden'], false));
      });
      let locked = null;
      try { locked = Studio.lockReason ? Studio.lockReason(add) : null; } catch (x) { locked = null; }
      if (locked) { if (skipped.indexOf(e.index + 1) < 0) skipped.push(e.index + 1); return; }
      n++;
      ops.push(...add);
      require.push({ path: ['content', 'pages', e.index, 'template', 'fields', e.line, 'signer'], eq: null });
      added.push({ name, title, page: e.index + 1 });
    });
    if (!ops.length) return { ok: false, added, skipped, error: skipped.length ? (skipped.length === 1 ? 'Page ' : 'Pages ') + listWords(skipped) + (skipped.length === 1 ? ' is' : ' are') + ' on air and locked. Unlock it, then add the signatories.' : 'Every signature line has somebody.' };
    const r = await Studio.commit(added.length === 1 ? 'Add a template signatory' : 'Add template signatories', ops, { require });
    if (!r || r.ok === false) return { ok: false, added: [], skipped, error: (r && r.error) || 'The signatories could not be added.' };
    return { ok: true, added, skipped };
  }

  /* pick({selected: item | key}) -> Promise<item | null>: the Templates dialog in pick mode. It returns the template
     the operator chose with Use this template, or null (Cancel, Esc, the close box). Nothing is imported or created. */
  function pick(o) {
    o = o || {};
    return new Promise(resolve => {
      if (G) G.close();
      const sel = o.selected;
      open({ pick: true, selected: sel && typeof sel === 'object' ? sel.key : sel || null, returnFocus: o.returnFocus, onPick: resolve });
    });
  }

  /* startFrom(item, {editable}) -> Promise<{ok: true, pageId} | {ok: false, error}>: the pack becomes page 1 of the
     project that is open (the New project form made it for this design), with Everything editable unless editable is
     false. It runs the dialog's own read, import and commit (readItem, addToProject, commitRewritten) without a
     dialog: one toast says "Adding <name>…" and carries the progress, then the result is said in the gallery's
     sentences. The document keeps the size the form gave it: the design fills the page when the shapes agree and is
     fitted inside it when they differ. If the pack cannot be added the project keeps its blank page 1 and the reason
     is shown with a Templates… action. A page 1 that already has content is left alone (the design is then added as a
     new page). */
  let starting = null;
  async function startFrom(item, o) {
    o = o || {};
    const it = item, ui = Studio.ui, w = {}, ac = new AbortController();
    const fail = text => { ui.toast(text, { kind: 'error', timeout: 20000, action: { label: 'Templates…', run: () => open({ use: 'replace' }) } }); return { ok: false, error: text }; };
    if (!it || it.error) return fail((it && it.error) || 'Choose a template first.');
    const job = starting = { ac, project: Studio.project && Studio.project.id };
    retain();
    const note = ui.toast('Adding ' + it.name + '…', { timeout: 180000 });
    const line = note && note.el ? note.el.querySelector('.sg-toast-text') : null;
    const show = text => { if (line && text) line.textContent = 'Adding ' + it.name + ' · ' + text; };
    let spoken = '';
    try {
      const rec = await readItem(it, { signal: ac.signal, onBytes: (got, total) => show('Opening the template · ' + mb(got) + (total ? ' of ' + mb(total) : '')) });
      if (ac.signal.aborted) throw abortError();
      const st = Studio.state, first = st && st.content.pages[0];
      const blank = !!first && !first.layers.length && !M.onPage(st, first.id).length;
      const res = await addToProject(it, rec, { created: blank, replace: blank, editable: o.editable !== false, placement: 'page', signal: ac.signal,
        onProgress: p => {
          const l = progressLine(p);
          if (!l) return;
          if (l.say && spoken !== l.say[0]) { spoken = l.say[0]; Studio.announce(l.say[1]); }
          show(l.text);
        } }, w);
      const said = resultText(it, res, w, {});
      if (note) note.close();
      ui.toast(said.main, { kind: 'info' });
      if (said.notes.length) ui.toast(said.notes.slice(0, 2).join(' '), { kind: 'warn' });
      return { ok: true, pageId: res.pageId };
    } catch (e) {
      if (note) note.close();
      const text = errorText(e, w);
      // Stopped because another project was opened meanwhile: nothing to say there.
      if (e && (e.name === 'AbortError' || e.code === 'aborted')) return { ok: false, error: text };
      return fail(it.name + ' was not added, so page 1 is blank. ' + text);
    } finally {
      if (starting === job) starting = null;
      release();
    }
  }

  /* ================================================================ module */
  Studio.register('gallery', {
    mount(c) {
      c.command('gallery.open', { label: 'Templates…', needsProject: false, run: arg => {
        const live = Studio.module && Studio.module('live'), inShow = !!(live && typeof live.layout === 'function' && live.layout() === 'show');
        open(!arg && inShow && Studio.state ? { use: 'new', scene: true } : (arg || {}));
        return true;
      } });
      c.command('gallery.importPack', { label: 'Import a template pack…', needsProject: false, run: arg => {
        arg = arg || {};
        const files = arg.files ? [...arg.files] : arg.file ? [arg.file] : [];
        open({ files, text: arg.editable === false ? 'designed' : arg.editable === true ? 'all' : undefined });
        return true;
      } });
      // + Scene › From a template…: the dialog adds the design as a new page and a Signing scene that shows it.
      c.command('gallery.scene', { label: 'Scene from a template…', run: () => { open({ use: 'new', scene: true }); return true; }, enabled: () => Studio.canEdit() });
      c.on('page', () => { if (G) G.onState(); });
      c.on('onair', () => { if (G) G.onState(); });
      c.on('project', p => {
        if (G) G.onState();
        // A design on its way into a new project stops when another project is opened instead.
        if (starting && (!p || p.id !== starting.project)) starting.ac.abort();
        sweepRows();
      });
    },
    update() { if (G) G.onState(); sweepRows(); },
    dispose() {
      if (G) G.close();
      [...rows].forEach(r => r.dispose());
      if (starting) starting.ac.abort();
      cacheUsers = 0;
      releaseCaches();
    },
    // Public (Studio.module('gallery')): open the gallery, or hand it template pack files.
    open: arg => open(arg),
    importFiles: files => open({ files: [...files] }),
    displayName,
    // Templates where a project starts (the New project form, openlive-signing-studio.js): the row of cards, the
    // dialog in pick mode, the chosen pack as page 1 without a dialog, its preview and its size in words.
    row: o => makeRow(o),
    pick: o => pick(o),
    startFrom: (item, o) => startFrom(item, o),
    // Library › Signatories: the template's own signatory for every template line that has nobody (sign-template-lines).
    fillLines: () => fillLines(),
    preview: (item, cssWidth) => previewBitmap(item, cssWidth),
    presetFor, sizeWords,
    // What is held right now (the tests read it): nothing outlives the dialog, the rows and a running startFrom.
    stats: () => ({ users: cacheUsers, rows: rows.size, open: !!G, bitmaps: bitmaps.size, thumbBlobs: thumbBlobs.size, reads: reads.size, readsInFlight: readsInFlight.size })
  });
})(window);
