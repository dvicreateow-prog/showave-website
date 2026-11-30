/* SHOWAVE Sign: print-ready exports (window.ShowaveSigning.Export) and the Sign workspace's "export" module.

   Every file is drawn by the engine (SS.compose.renderPrint / renderSigned) from the project record, exactly as the
   page is designed and signed, never from a screenshot of the workspace. In-progress ink never reaches a file.
     PNG  one image per page at the export dpi, with a pHYs chunk so layout and print apps place it at its mm size
     PDF  one page per document page, sized exactly in millimetres, each carrying one JPEG (quality 0.95)
     ZIP  stored (PNG and PDF are already compressed): pages as PNG, the PDF, signing-record.json and README.txt
   Files are saved into the project's exports folder (POST api/signing/export?name=) and downloaded from there:
   SHOWAVE's session policy cancels blob downloads (a[download]) inside workspaces, so the download is the service's
   export-file URL (an attachment) opened in a hidden frame.

   Ported from C:\Users\dviug\Music\signing\app\dfcu-export.js. Studio contract: STUDIO-API.md (module "export";
   Inspector > Deliver > Export through ctx.contribute('inspector.section')). The byte writers (pngWithDpi, pdf,
   zip) need no DOM, so they also run in node for self-tests. */
(function (global) {
  'use strict';
  const SS = global.ShowaveSigning || (global.ShowaveSigning = {});
  if (SS.Export && SS.Export.version) return;
  const X = SS.Export = {};
  X.version = 'signing-export-1';

  const MM_PER_IN = 25.4, PT_PER_IN = 72;
  // Canvas limits every engine shares: no side over 16384 px, no more than 268 M pixels.
  X.LIMITS = { side: 16384, area: 268435456 };

  /* ================================================================ bytes (no DOM) */
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crcUpdate(bytes, crc) {
    crc = crc == null ? 0xFFFFFFFF : crc;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return crc;
  }
  X.crc32 = function (bytes) { return (crcUpdate(toU8(bytes)) ^ 0xFFFFFFFF) >>> 0; };
  function toU8(b) {
    if (b instanceof Uint8Array) return b;
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    if (typeof b === 'string') return utf8(b);
    throw new TypeError('Expected bytes');
  }
  function ascii(s) { const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 0xFF; return a; }
  function utf8(s) { return new TextEncoder().encode(String(s)); }
  function u32be(v) { return new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); }
  function concat(parts) {
    let len = 0;
    parts.forEach(p => { len += p.length; });
    const out = new Uint8Array(len);
    let o = 0;
    parts.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }
  const pad2 = n => String(n).padStart(2, '0');

  /* PNG with physical size metadata: a pHYs chunk (pixels per metre) right after IHDR, replacing any existing one.
     Print and layout apps then place a 3508 px wide page at 297 mm (300 dpi). */
  X.pngWithDpi = function (bytes, dpi) {
    bytes = toU8(bytes);
    const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 45 || !SIG.every((v, i) => bytes[i] === v)) throw new Error('Not a PNG file.');
    if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') throw new Error('The PNG has no IHDR chunk.');
    const ihdrEnd = 8 + 12 + (((bytes[8] << 24) | (bytes[9] << 16) | (bytes[10] << 8) | bytes[11]) >>> 0);
    const ppm = Math.round(dpi / (MM_PER_IN / 1000));
    const type = ascii('pHYs'), data = concat([u32be(ppm), u32be(ppm), new Uint8Array([1])]);
    const chunk = concat([u32be(9), type, data, u32be((crcUpdate(data, crcUpdate(type)) ^ 0xFFFFFFFF) >>> 0)]);
    const parts = [bytes.subarray(0, ihdrEnd), chunk];
    let o = ihdrEnd;
    while (o + 12 <= bytes.length) {
      const len = ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
      const name = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
      if (o + 12 + len > bytes.length) throw new Error('The PNG is truncated.');
      if (name !== 'pHYs') parts.push(bytes.subarray(o, o + 12 + len));
      o += 12 + len;
      if (name === 'IEND') break;
    }
    return concat(parts);
  };

  // Width, height and component count from a JPEG's frame header (SOFn).
  X.jpegInfo = function (b) {
    b = toU8(b);
    if (b[0] !== 0xFF || b[1] !== 0xD8) throw new Error('Not a JPEG image.');
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xFF) { o++; continue; }
      const m = b[o + 1];
      if (m === 0xFF) { o++; continue; }
      if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { o += 2; continue; }
      const len = (b[o + 2] << 8) | b[o + 3];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: (b[o + 5] << 8) | b[o + 6], w: (b[o + 7] << 8) | b[o + 8], comps: b[o + 9] };
      o += 2 + len;
    }
    throw new Error('The JPEG has no frame header.');
  };

  function pdfNum(v) { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; }
  function pdfText(s) {
    // UTF-16BE with a byte-order mark, so titles in any language survive.
    let hex = 'FEFF';
    String(s == null ? '' : s).split('').forEach(ch => { hex += ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'); });
    return '<' + hex + '>';
  }
  function pdfDate(d) {
    const off = -d.getTimezoneOffset(), a = Math.abs(off);
    return 'D:' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) +
      (off === 0 ? 'Z' : (off > 0 ? '+' : '-') + pad2(Math.floor(a / 60)) + "'" + pad2(a % 60) + "'");
  }

  /* Minimal PDF 1.4: one JPEG per page, each page sized in millimetres.
     pages: [{jpeg: Uint8Array, mmW, mmH, px?: {w, h}, place?: {x, y, w, h} (mm from the page's top-left; default:
     the whole page)}]. info: {title, author, subject, creator, date}. */
  X.pdf = function (pages, info) {
    info = info || {};
    if (!pages || !pages.length) throw new Error('A PDF needs at least one page.');
    const chunks = [], offsets = [];
    let pos = 0;
    const add = b => { if (typeof b === 'string') b = ascii(b); chunks.push(b); pos += b.length; };
    const obj = n => { offsets[n] = pos; add(n + ' 0 obj\n'); };
    const pt = mm => mm / MM_PER_IN * PT_PER_IN;
    const n = pages.length, kids = [];
    for (let i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1); add('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    obj(2); add('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>\nendobj\n');
    pages.forEach((p, i) => {
      const jpeg = toU8(p.jpeg), meta = X.jpegInfo(jpeg);
      const pw = p.px && p.px.w || meta.w, ph = p.px && p.px.h || meta.h;
      const cs = meta.comps === 1 ? '/DeviceGray' : meta.comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
      const pn = 3 + i * 3, im = pn + 1, ct = pn + 2;
      const W = pt(p.mmW), H = pt(p.mmH);
      const pl = p.place || { x: 0, y: 0, w: p.mmW, h: p.mmH };
      const iw = pt(pl.w), ih = pt(pl.h), ix = pt(pl.x), iy = H - pt(pl.y + pl.h);
      obj(pn); add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pdfNum(W) + ' ' + pdfNum(H) + '] /Resources << /XObject << /Im0 ' + im +
        ' 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ' + ct + ' 0 R >>\nendobj\n');
      obj(im); add('<< /Type /XObject /Subtype /Image /Width ' + pw + ' /Height ' + ph + ' /ColorSpace ' + cs + ' /BitsPerComponent 8 /Filter /DCTDecode' +
        (meta.comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : '') + ' /Length ' + jpeg.length + ' >>\nstream\n');
      add(jpeg); add('\nendstream\nendobj\n');
      const content = 'q ' + pdfNum(iw) + ' 0 0 ' + pdfNum(ih) + ' ' + pdfNum(ix) + ' ' + pdfNum(iy) + ' cm /Im0 Do Q';
      obj(ct); add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\nendobj\n');
    });
    const infoN = 3 + n * 3;
    obj(infoN);
    add('<< /Title ' + pdfText(info.title || 'SHOWAVE Sign') + (info.author ? ' /Author ' + pdfText(info.author) : '') +
      (info.subject ? ' /Subject ' + pdfText(info.subject) : '') + ' /Creator ' + pdfText(info.creator || 'SHOWAVE Sign') +
      ' /Producer ' + pdfText('SHOWAVE Sign ' + X.version) + ' /CreationDate (' + pdfDate(info.date || new Date()) + ') >>\nendobj\n');
    const xref = pos;
    add('xref\n0 ' + (infoN + 1) + '\n0000000000 65535 f \n');
    for (let k = 1; k <= infoN; k++) add(String(offsets[k]).padStart(10, '0') + ' 00000 n \n');
    add('trailer\n<< /Size ' + (infoN + 1) + ' /Root 1 0 R /Info ' + infoN + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return concat(chunks);
  };

  /* Stored (uncompressed) ZIP. files: [{name, bytes}]; names are UTF-8 (flag bit 11). */
  X.zip = function (files, date) {
    const d = date || new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const day = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const le16 = v => [v & 255, (v >>> 8) & 255];
    const le32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    if (files.length > 0xFFFF) throw new Error('A ZIP holds at most 65535 files.');
    const local = [], central = [];
    let offset = 0;
    files.forEach(f => {
      const name = utf8(f.name), data = toU8(f.bytes), crc = X.crc32(data);
      if (data.length > 0xFFFFFFFE || offset > 0xFFFFFFFE) throw new Error('The ZIP would be over 4 GB. Export fewer pages or use a lower dpi.');
      const head = new Uint8Array([].concat([0x50, 0x4B, 3, 4], le16(20), le16(0x0800), le16(0), le16(time), le16(day), le32(crc), le32(data.length), le32(data.length), le16(name.length), le16(0)));
      local.push(head, name, data);
      central.push(new Uint8Array([].concat([0x50, 0x4B, 1, 2], le16(20), le16(20), le16(0x0800), le16(0), le16(time), le16(day), le32(crc), le32(data.length), le32(data.length),
        le16(name.length), le16(0), le16(0), le16(0), le16(0), le32(0), le32(offset))), name);
      offset += head.length + name.length + data.length;
    });
    const cd = concat(central);
    const end = new Uint8Array([].concat([0x50, 0x4B, 5, 6], le16(0), le16(0), le16(files.length), le16(files.length), le32(cd.length), le32(offset), le16(0)));
    return concat(local.concat([cd, end]));
  };

  /* ================================================================ names, papers, dpi (no DOM) */
  X.today = function (d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  // Plain ASCII for file names (the service accepts [A-Za-z0-9 _.()-]); accents fold to their letters.
  X.slug = function (text, fallback, max) {
    let s = String(text == null ? '' : text);
    try { s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* old engines */ }
    s = s.replace(/ß/g, 'ss').replace(/[Ææ]/g, 'ae').replace(/[Øø]/g, 'o').replace(/[Łł]/g, 'l').replace(/[Œœ]/g, 'oe');
    s = s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max || 48).replace(/-+$/, '');
    return s || fallback || 'Project';
  };

  // Papers the Export section offers. Presets follow the document's orientation.
  X.PAPERS = [
    { id: 'doc', label: 'Document size' },
    { id: 'a4', w: 210, h: 297, label: 'A4' },
    { id: 'a3', w: 297, h: 420, label: 'A3' },
    { id: 'letter', w: 215.9, h: 279.4, label: 'US Letter' },
    { id: 'frame8x10', w: 203.2, h: 254, label: 'Frame 8 × 10 in' },
    { id: 'frame11x14', w: 279.4, h: 355.6, label: 'Frame 11 × 14 in' },
    { id: 'custom', label: 'Custom…' }
  ];
  const LIMITS_MM = { min: 50, max: 1500 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fmtMm = v => { const r = Math.round((+v || 0) * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
  X.dims = (w, h) => fmtMm(w) + ' × ' + fmtMm(h) + ' mm';

  /* The paper a page prints on: {id, w, h (mm), label, differs, fit: {x, y, w, h} (mm, the page contained and centred)}.
     opts: {paper: id | {w, h}, paperW, paperH}. */
  X.paperFor = function (state, opts, pageId) {
    opts = opts || {};
    // With a page, that page's own size (sign-page-sizes-2026-11-22): Document size is then the page's size, and a paper
    // follows the page's orientation.
    const doc = (pageId && model().pageDoc && model().pageDoc(state, pageId)) || state.doc, landscape = doc.w > doc.h;
    let id = typeof opts.paper === 'string' ? opts.paper : 'doc', w = doc.w, h = doc.h;
    if (opts.paper && typeof opts.paper === 'object' && opts.paper.w > 0 && opts.paper.h > 0) { id = opts.paper.id || 'custom'; w = +opts.paper.w; h = +opts.paper.h; }
    else if (id === 'custom') { w = clamp(+opts.paperW || doc.w, LIMITS_MM.min, LIMITS_MM.max); h = clamp(+opts.paperH || doc.h, LIMITS_MM.min, LIMITS_MM.max); }
    else if (id !== 'doc') {
      const p = X.PAPERS.find(x => x.id === id && x.w);
      if (!p) id = 'doc';
      else { const a = Math.min(p.w, p.h), b = Math.max(p.w, p.h); w = landscape ? b : a; h = landscape ? a : b; }
    }
    const same = Math.abs(w - doc.w) < 0.05 && Math.abs(h - doc.h) < 0.05;
    const aspect = doc.w / doc.h;
    let fw = h * aspect, fh = h;
    if (fw > w) { fw = w; fh = w / aspect; }
    const fit = same ? { x: 0, y: 0, w: doc.w, h: doc.h } : { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh };
    const differs = !same && Math.abs(w / h - aspect) / aspect > 0.004;
    const preset = X.PAPERS.find(x => x.id === id);
    return { id, w, h, same, differs, fit, label: id === 'doc' ? 'Document size' : id === 'custom' ? 'Custom' : preset ? preset.label : 'Paper' };
  };
  X.paperPx = function (paper, dpi) { return { w: Math.max(1, Math.round(paper.w / MM_PER_IN * dpi)), h: Math.max(1, Math.round(paper.h / MM_PER_IN * dpi)) }; };
  X.dpiOptions = function (state) {
    const list = ((SS.DOC_LIMITS && SS.DOC_LIMITS.dpi) || [150, 200, 300, 400, 600]).slice();
    const own = state && state.doc && Math.round(+state.doc.dpi);
    if (own && list.indexOf(own) < 0 && own >= 72 && own <= 1200) list.push(own);
    return list.sort((a, b) => a - b);
  };
  const probeCache = new Map();
  // Why a canvas of w x h px cannot be made, or null. A size that failed the real allocation probe says so.
  X.sizeReason = function (px) {
    const L = X.LIMITS;
    if (px.w > L.side || px.h > L.side) return 'Too large: ' + px.w + ' × ' + px.h + ' px. The limit is ' + L.side + ' px per side.';
    if (px.w * px.h > L.area) return 'Too large: ' + (px.w * px.h / 1e6).toFixed(0) + ' MP. The limit is ' + Math.floor(L.area / 1e6) + ' MP.';
    if (probeCache.get(px.w + 'x' + px.h) === false) return 'Too large for this computer\'s graphics memory';
    return null;
  };
  /* The dpi an export really uses: the requested one, or the next lower option that fits (stepped down with a reason).
     -> {value, requested, stepped, reason, px} or {error}. */
  X.chooseDpi = function (state, paper, requested) {
    const opts = X.dpiOptions(state);
    requested = Math.round(+requested || +state.doc.dpi || 300);
    const px = X.paperPx(paper, requested), why = X.sizeReason(px);
    if (!why) return { value: requested, requested, stepped: false, reason: '', px };
    const lower = opts.filter(v => v < requested).sort((a, b) => b - a);
    for (let i = 0; i < lower.length; i++) {
      const p = X.paperPx(paper, lower[i]);
      if (!X.sizeReason(p)) {
        const memory = probeCache.get(px.w + 'x' + px.h) === false;
        return { value: lower[i], requested, stepped: true, px: p,
          reason: memory ? requested + ' dpi is too large for this computer\'s graphics memory. Exports at ' + lower[i] + ' dpi.'
            : requested + ' dpi would be ' + px.w + ' × ' + px.h + ' px, over the canvas limit. Exports at ' + lower[i] + ' dpi.' };
      }
    }
    // Even the lowest option is too large: the highest whole dpi inside the side and area limits.
    const L = X.LIMITS, inW = paper.w / MM_PER_IN, inH = paper.h / MM_PER_IN;
    let best = Math.floor(Math.min(L.side / inW, L.side / inH, Math.sqrt(L.area / (inW * inH))));
    while (best >= 36 && X.sizeReason(X.paperPx(paper, best))) best = Math.floor(best * 0.85);
    if (best < 36) return { error: 'This paper is too large for this computer, even at a low dpi. Choose a smaller paper.' };
    return { value: best, requested, stepped: true, px: X.paperPx(paper, best), reason: requested + ' dpi would be ' + px.w + ' × ' + px.h + ' px, over the canvas limit. Exports at ' + best + ' dpi.' };
  };

  /* ================================================================ plan (what an export will make; no rendering) */
  function model() { return SS.model; }
  function pageLabel(state, id) {
    const M = model(), i = M.pageIndex(state, id), p = state.content.pages[i];
    return X.slug(p && p.name, 'Page-' + (i + 1));
  }
  function parseRange(text, count) {
    const out = [], seen = {};
    const parts = String(text || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return { error: 'Type the pages to export, for example 1-3, 5.' };
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i].match(/^(\d+)(?:[-–](\d+))?$/);
      if (!m) return { error: 'Type pages like 1-3, 5.' };
      let a = +m[1], b = m[2] ? +m[2] : a;
      if (a > b) { const t = a; a = b; b = t; }
      if (a < 1 || b > count) return { error: count === 1 ? 'This document has 1 page.' : 'This document has ' + count + ' pages.' };
      for (let k = a; k <= b; k++) if (!seen[k]) { seen[k] = true; out.push(k); }
    }
    return { pages: out.sort((x, y) => x - y) };
  }
  // "1, 2, 3, 5" -> "1-3, 5"
  function compactRange(nums) {
    const out = [];
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      out.push(j > i ? nums[i] + '-' + nums[j] : String(nums[i]));
      i = j;
    }
    return out.join(', ');
  }
  X.parseRange = parseRange;
  function fieldCounts(state, pageIds) {
    const set = {};
    pageIds.forEach(id => { set[id] = true; });
    const list = model().list(state).filter(s => s.marker && set[s.marker.page]);
    return { signed: list.filter(s => !!s.signature).length, total: list.length };
  }
  function suffix(counts, channel) {
    let s = '';
    if (counts.total && !counts.signed) s += '_UNSIGNED-PREVIEW';
    else if (counts.signed < counts.total) s += '_PARTIAL-' + counts.signed + 'of' + counts.total;
    if (channel === 'rehearsal') s += '_REHEARSAL';
    return s;
  }
  X.normalize = function (opts) {
    const o = Object.assign({ format: 'pdf', pages: 'current', range: '', paper: 'doc', dpi: null, unsigned: 'line',
      zip: { png: true, pdf: true, record: true }, perSigner: false }, opts || {});
    o.format = ['pdf', 'png', 'zip'].indexOf(o.format) >= 0 ? o.format : 'pdf';
    if (o.pages === 'this') o.pages = 'current';
    o.zip = Object.assign({ png: true, pdf: true, record: true }, o.zip || {});
    o.unsigned = o.unsigned === 'blank' ? 'blank' : 'line';
    return o;
  };

  /* plan(state, opts, env) -> {error, pages, label, paper, dpi, files, deliver, signers, counts}
     opts: {format, pages: 'signed'|'current'|'all'|'range'|'selected'|[pageIds], range, ids, pageId, paper, paperW,
            paperH, dpi, unsigned, zip {png, pdf, record}, perSigner}
     env: {channel, pageId (the operator's current page), date}. Files are [{kind, name, type, pages, signerId?}]. */
  X.plan = function (state, opts, env) {
    const M = model(), o = X.normalize(opts);
    env = env || {};
    const out = { error: null, pages: [], label: '', files: [], deliver: null, signers: [], counts: { signed: 0, total: 0 }, opts: o };
    if (!state || !state.content) { out.error = 'Open or create a project first.'; return out; }
    const all = state.content.pages.map(p => p.id);
    if (!all.length) { out.error = 'This project has no pages.'; return out; }
    const current = M.page(state, o.pageId || env.pageId) ? (o.pageId || env.pageId) : (M.page(state, state.settings && state.settings.page) ? state.settings.page : all[0]);
    let ids = [], label = '';
    if (Array.isArray(o.pages) || o.pages === 'selected') {
      const want = Array.isArray(o.pages) ? o.pages : (o.ids || []);
      ids = all.filter(id => want.indexOf(id) >= 0);
      if (!ids.length) out.error = 'Select the pages to export.';
      label = ids.length === 1 ? pageLabel(state, ids[0]) : 'Pages-' + compactRange(ids.map(id => M.pageIndex(state, id) + 1)).replace(/\s+/g, '').replace(/,/g, '_');
    } else if (o.pages === 'signed') {
      ids = M.pagesWithAutographs(state).filter(id => M.page(state, id));
      if (!ids.length) out.error = 'No page has a signature yet. Choose This page or All to export an unsigned preview.';
      label = ids.length === 1 ? pageLabel(state, ids[0]) : 'Signed-pages';
    } else if (o.pages === 'all') {
      ids = all.slice();
      label = ids.length === 1 ? pageLabel(state, ids[0]) : 'All-pages';
    } else if (o.pages === 'range') {
      const r = parseRange(o.range, all.length);
      if (r.error) out.error = r.error;
      else { ids = r.pages.map(n => all[n - 1]); label = ids.length === 1 ? pageLabel(state, ids[0]) : 'Pages-' + compactRange(r.pages).replace(/\s+/g, '').replace(/,/g, '_'); }
    } else {
      ids = [current];
      label = pageLabel(state, current);
    }
    out.pages = ids; out.label = label;
    out.paper = X.paperFor(state, o);
    // Each page on its own paper (sign-page-sizes-2026-11-22); out.paper is the largest of them (the dpi and the memory
    // check go by it): the same paper as before when every page has the document's size.
    out.papers = {};
    ids.forEach(id => { if (M.page(state, id)) out.papers[id] = X.paperFor(state, o, id); });
    const sized = ids.map(id => out.papers[id]).filter(Boolean);
    if (sized.length) out.paper = sized.reduce((a, b) => (b.w * b.h > a.w * a.h + 1e-6 ? b : a));
    out.mixed = sized.some(p => Math.abs(p.w - out.paper.w) > 0.05 || Math.abs(p.h - out.paper.h) > 0.05);
    const dpi = X.chooseDpi(state, out.paper, o.dpi);
    if (dpi.error) { out.error = out.error || dpi.error; out.dpi = { value: null, requested: +o.dpi || state.doc.dpi, stepped: false, reason: dpi.error, px: X.paperPx(out.paper, +o.dpi || state.doc.dpi) }; }
    else out.dpi = dpi;
    if (o.format === 'zip' && !o.zip.png && !o.zip.pdf) out.error = out.error || 'Choose Pages as PNG or PDF for the ZIP.';
    out.counts = fieldCounts(state, ids);
    if (out.error) return out;

    const proj = X.slug(state.event && state.event.title, 'Project'), date = X.today(env.date), ch = env.channel;
    const used = {};
    const unique = base => { let n = base, k = 2; while (used[n.toLowerCase()]) n = base + '-' + (k++); used[n.toLowerCase()] = true; return n; };
    const baseFor = (lab, pages) => unique(proj + '_' + lab + '_' + date + suffix(fieldCounts(state, pages), ch));
    const TYPES = { pdf: 'application/pdf', png: 'image/png', zip: 'application/zip' };
    const zipEntries = (items) => {
      const e = [];
      items.forEach(it => {
        if (o.zip.png) it.pages.forEach(pid => e.push({ kind: 'png', page: pid, name: (it.pages.length === 1 ? it.base : it.base + '_' + pageLabel(state, pid)) + '.png' }));
        if (o.zip.pdf) e.push({ kind: 'pdf', pages: it.pages, name: it.base + '.pdf' });
      });
      return e;
    };

    if (o.perSigner) {
      const set = {};
      ids.forEach(id => { set[id] = true; });
      out.signers = M.list(state).filter(s => s.marker && set[s.marker.page] && (o.pages !== 'signed' || s.signature));
      if (!out.signers.length) { out.error = o.pages === 'signed' ? 'Nobody on these pages has signed yet.' : 'No signatories are placed on these pages.'; return out; }
      // A signatory's own file says UNSIGNED-PREVIEW until they have signed; once they have, it reports its page.
      const items = out.signers.map(s => {
        const cap = M.caption(s), who = X.slug(cap ? cap.name : M.displayName(state, s), 'Signatory-' + M.number(state, s.id), 40);
        const base = s.signature ? baseFor(who, [s.marker.page]) : unique(proj + '_' + who + '_' + date + suffix({ signed: 0, total: 1 }, ch));
        return { signerId: s.id, pages: [s.marker.page], base };
      });
      if (o.format === 'zip') {
        const name = unique(proj + '_Per-signatory_' + date + suffix(out.counts, ch)) + '.zip';
        out.files.push({ kind: 'zip', name, type: TYPES.zip, pages: ids, entries: zipEntries(items) });
      } else items.forEach(it => out.files.push({ kind: o.format, name: it.base + '.' + o.format, type: TYPES[o.format], pages: it.pages, signerId: it.signerId }));
      out.bundleName = unique(proj + '_Per-signatory_' + date + suffix(out.counts, ch)) + '.zip';
    } else if (o.format === 'png') {
      if (ids.length === 1) out.files.push({ kind: 'png', name: baseFor(label, ids) + '.png', type: TYPES.png, pages: ids });
      else {
        ids.forEach(pid => out.files.push({ kind: 'png', name: baseFor(pageLabel(state, pid), [pid]) + '.png', type: TYPES.png, pages: [pid] }));
        out.bundleName = unique(proj + '_' + label + '-PNG_' + date + suffix(out.counts, ch)) + '.zip';
      }
    } else {
      const base = baseFor(label, ids);
      if (o.format === 'pdf') out.files.push({ kind: 'pdf', name: base + '.pdf', type: TYPES.pdf, pages: ids });
      else out.files.push({ kind: 'zip', name: base + '.zip', type: TYPES.zip, pages: ids, entries: zipEntries([{ base, pages: ids }]) });
    }
    if (o.format === 'zip') {
      const z = out.files[0];
      if (o.zip.record) z.entries.push({ kind: 'record', name: 'signing-record.json' });
      z.entries.push({ kind: 'readme', name: 'README.txt' });
    }
    out.deliver = out.files.length === 1 ? { name: out.files[0].name, bundle: false } : { name: out.bundleName, bundle: true, count: out.files.length };
    // Pages to render, in document order, each once.
    const need = {};
    out.files.forEach(f => (f.entries ? f.entries.filter(e => e.kind === 'png' || e.kind === 'pdf').reduce((a, e) => a.concat(e.pages || [e.page]), []) : f.pages).forEach(id => { need[id] = true; }));
    out.render = all.filter(id => need[id]);
    return out;
  };

  /* ================================================================ record and readme */
  X.record = function (state, info) {
    const M = model();
    info = info || {};
    const pageInfo = id => { const i = M.pageIndex(state, id), p = state.content.pages[i]; return p ? { id, number: i + 1, name: p.name } : { id, number: null, name: null }; };
    const d = state.doc || {};
    return {
      kind: 'SHOWAVE Sign signing record',
      schema: 1,
      engine: SS.VERSION || '',
      exportedAt: new Date().toISOString(),
      project: { id: info.project || '', title: state.event && state.event.title || '', channel: info.channel || 'live' },
      event: Object.assign({}, state.event || {}),
      document: { width: d.w, height: d.h, unit: 'mm', orientation: d.w > d.h ? 'landscape' : d.w < d.h ? 'portrait' : 'square', dpi: d.dpi, preset: d.preset || null },
      export: info.export || null,
      look: { ink: state.settings.ink, captions: state.settings.captions, captionFont: state.settings.captionFont, fieldStyle: state.settings.fieldStyle, pageDarkness: state.settings.darkness },
      coordinates: 'Field markers are normalised page coordinates: cx and cy are the field centre (0 to 1 of the page width and height), h is the field height (0 to 1 of the page height) and aspect is the field width divided by its height. Handwriting points are [x, y, width] inside the field box.',
      pages: state.content.pages.map((p, i) => { const z = M.pageSize && M.pageSize(p);   // a page of its own size says so (sign-page-sizes)
        return z ? { id: p.id, number: i + 1, name: p.name, width: z.w, height: z.h, unit: 'mm', orientation: z.w > z.h ? 'landscape' : z.w < z.h ? 'portrait' : 'square' } : { id: p.id, number: i + 1, name: p.name }; }),
      signatories: M.list(state).map((s, i) => ({
        number: i + 1, id: s.id, name: s.placeholder ? '' : (s.name || ''), title: s.title || '', organisation: s.org || '',
        nameToBeConfirmed: !!s.placeholder, page: s.marker ? pageInfo(s.marker.page) : null, marker: s.marker || null,
        status: s.signature ? 'signed' : 'waiting', signedAt: s.signature && s.signature.signedAt ? new Date(s.signature.signedAt).toISOString() : null,
        // The ink the signature is printed in (its own, or the project ink when signatures do not keep their own).
        ink: s.signature && M.signatureInk ? M.signatureInk(state, s.signature) : null,
        signature: s.signature || null
      }))
    };
  };
  X.readme = function (state, plan, info) {
    info = info || {};
    const lines = [], dpi = plan.dpi.value, paper = plan.paper, px = X.paperPx(paper, dpi), M = model();
    const title = state.event && state.event.title || 'SHOWAVE Sign project';
    const d = info.date || new Date();
    lines.push('SHOWAVE Sign - ' + title);
    lines.push('Exported ' + X.today(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + (info.channel === 'rehearsal' ? ' from REHEARSAL (not the live record)' : ' from the live record') + '.');
    lines.push('');
    lines.push('Pages: ' + plan.pages.map(id => (M.pageIndex(state, id) + 1) + ' ' + (M.page(state, id).name || '')).join(', '));
    lines.push('Signed on these pages: ' + plan.counts.signed + ' of ' + plan.counts.total + ' fields.');
    lines.push('');
    // Our own words stay plain ASCII (names the operator typed are kept as UTF-8).
    const dims = (w, h) => X.dims(w, h).replace(/×/g, 'x'), size = dims(paper.w, paper.h);
    if (plan.mixed && plan.papers) {
      // Pages of their own size (sign-page-sizes-2026-11-22): each prints at its own size.
      lines.push('Page sizes: each page has its own (' + plan.pages.map(id => (M.pageIndex(state, id) + 1) + ': ' + dims(plan.papers[id].w, plan.papers[id].h)).join(', ') + ').');
      if (plan.opts.zip.png) lines.push('PNG: one per page at ' + dpi + ' dpi, each at its own size. The dpi is stored in the file, so layout apps place it at its size.');
      if (plan.opts.zip.pdf) lines.push('PDF: one page per document page, each at its own size, each a ' + dpi + ' dpi image.');
      lines.push('');
      lines.push('Printing: choose Actual size or 100 % (not Fit). Each page then prints at exactly its own size.');
    } else {
      lines.push('Page size: ' + size + (paper.same ? ' (the document size).' : ' (' + String(paper.label).replace(/×/g, 'x') + '). The ' + dims(state.doc.w, state.doc.h) + ' document is centred on white.'));
      if (plan.opts.zip.png) lines.push('PNG: ' + px.w + ' x ' + px.h + ' px per page at ' + dpi + ' dpi. The dpi is stored in the file, so layout apps place it at ' + size + '.');
      if (plan.opts.zip.pdf) lines.push('PDF: one page per document page, ' + size + ', each a ' + dpi + ' dpi image.');
      lines.push('');
      lines.push('Printing: choose Actual size or 100 % (not Fit). The page then prints at exactly ' + size + '.');
    }
    if (plan.opts.zip.record) {
      lines.push('');
      lines.push('signing-record.json holds the signatories, their field positions (normalised page coordinates) and the');
      lines.push('original handwriting strokes, so the signatures can be checked or drawn again at any size.');
    }
    lines.push('');
    lines.push('Made with SHOWAVE Sign (' + X.version + ').');
    return lines.join('\r\n') + '\r\n';
  };

  /* ================================================================ rendering (DOM) */
  const C = () => SS.compose;
  function abortError() { try { return new DOMException('Export cancelled.', 'AbortError'); } catch (e) { const er = new Error('Export cancelled.'); er.name = 'AbortError'; return er; } }
  function checkAbort(signal) { if (signal && signal.aborted) throw abortError(); }
  const tick = () => new Promise(r => setTimeout(r, 0));
  function fontsReady(doc) {
    const f = (doc || global.document).fonts;
    if (!f || !f.ready) return Promise.resolve();
    return Promise.race([f.ready, new Promise(r => setTimeout(r, 2000))]).catch(() => {});
  }
  function canvasBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob(b => { if (b) resolve(b); else reject(new Error('The browser could not encode the image. Choose a lower dpi.')); }, type, quality);
      } catch (e) { reject(e); }
    });
  }
  const blobBytes = blob => blob.arrayBuffer().then(b => new Uint8Array(b));
  // Unsigned fields left blank: their markers move off every page for this render only (the record is untouched,
  // so {signed} and {total} in text layers still count everyone).
  function prepState(state, unsigned) {
    if (unsigned !== 'blank') return state;
    const signers = {};
    Object.keys(state.signers || {}).forEach(id => {
      const s = state.signers[id];
      signers[id] = s && !s.signature && s.marker ? Object.assign({}, s, { marker: Object.assign({}, s.marker, { page: null }) }) : s;
    });
    return Object.assign({}, state, { signers });
  }
  // Full-resolution images for one page of `state` (media looked up in that state, then the live record).
  function assetsFor(store, state, pageId, missing) {
    const M = model(), page = M.page(state, pageId), out = {};
    if (!page) return Promise.resolve(out);
    const ids = [];
    page.layers.forEach(l => { if (l.type === 'image' && l.mediaId && !l.hidden && ids.indexOf(l.mediaId) < 0) ids.push(l.mediaId); });
    return Promise.all(ids.map(id => {
      const m = M.media(state, id) || (store.state && M.media(store.state, id));
      if (!m || m.kind !== 'image' || !m.file) { if (missing) missing.push(m && m.name || 'an image'); return null; }
      return SS.image(SS.mediaUrl(store.project, m.file)).then(img => { out[id] = img; }, () => { if (missing) missing.push(m.name || m.file); });
    })).then(() => out);
  }
  // One page on its paper, as a canvas of size px (the page contained and centred on white when the paper differs).
  function drawPaper(state, pageId, assets, paper, px, o) {
    const doc = global.document;
    // Empty-field boxes come from the studio's drawWaitingFields when it is loaded: the engine's placeholder repeats the
    // name the certificate line already prints, and the line ran through that copy.
    const Studio = global.ShowaveSigningStudio, waiting = !!(o && o.placeholders), own = waiting && Studio && typeof Studio.drawWaitingFields === 'function';
    let canvas;
    if (paper.same) {
      canvas = C().renderPrint(state, pageId, assets, { size: px, placeholders: waiting && !own });
      const g = own && canvas.getContext('2d');
      if (g) Studio.drawWaitingFields(g, state, pageId, { x: 0, y: 0, w: canvas.width, h: canvas.height });
    } else {
      canvas = doc.createElement('canvas');
      canvas.width = px.w; canvas.height = px.h;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('Too large for this computer\'s graphics memory');
      g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, px.w, px.h);
      const kx = px.w / paper.w, ky = px.h / paper.h;
      const x = Math.round(paper.fit.x * kx), y = Math.round(paper.fit.y * ky);
      const rect = { x, y, w: Math.round((paper.fit.x + paper.fit.w) * kx) - x, h: Math.round((paper.fit.y + paper.fit.h) * ky) - y };
      C().renderSigned(g, state, pageId, rect, assets, { placeholders: waiting && !own });
      if (own) Studio.drawWaitingFields(g, state, pageId, rect);
    }
    return canvas;
  }
  // A canvas the browser failed to allocate draws nothing; read one pixel back to know.
  function canvasWorks(canvas) {
    try {
      const g = canvas.getContext('2d');
      if (!g) return false;
      const d = g.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data;
      return d[3] === 255;
    } catch (e) { return false; }
  }
  function release(canvas) { if (canvas) { canvas.width = 0; canvas.height = 0; } }

  /* A real allocation probe of a w x h canvas (cached): DESIGN §13.3 disables a dpi that fails it. */
  X.probeCanvas = function (w, h) {
    const key = w + 'x' + h;
    if (probeCache.has(key)) return probeCache.get(key);
    if (w > X.LIMITS.side || h > X.LIMITS.side || w * h > X.LIMITS.area) { probeCache.set(key, false); return false; }
    let ok = false;
    try {
      const c = global.document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (g) {
        g.fillStyle = '#010203'; g.fillRect(w - 1, h - 1, 1, 1);
        const d = g.getImageData(w - 1, h - 1, 1, 1).data;
        ok = d[3] === 255 && d[0] === 1 && d[2] === 3;
      }
      release(c);
    } catch (e) { ok = false; }
    probeCache.set(key, ok);
    return ok;
  };
  X.probed = (w, h) => probeCache.get(w + 'x' + h);

  /* previewCanvas(store, pageId, opts) -> Promise<canvas>: the page as it will export (paper, unsigned fields),
     scaled to opts.maxSide (default 1600 px) or drawn at opts.dpi. opts.placeholders draws "Awaiting signature" boxes on
     unsigned fields (preview only: exports never include them). opts.state previews another record (for example a
     History item) with this store's media. */
  X.previewCanvas = function (store, pageId, opts) {
    opts = opts || {};
    const state = opts.state || store.state;
    if (!state || !model().page(state, pageId)) return Promise.reject(new Error('That page is not in this project.'));
    const paper = opts.paper && opts.paper.fit ? opts.paper : X.paperFor(state, opts, pageId);   // the page's own paper (sign-page-sizes)
    let px;
    if (opts.dpi) px = X.paperPx(paper, opts.dpi);
    else { const k = (opts.maxSide || 1600) / Math.max(paper.w, paper.h); px = { w: Math.max(1, Math.round(paper.w * k)), h: Math.max(1, Math.round(paper.h * k)) }; }
    const st = prepState(state, opts.unsigned);
    return Promise.all([assetsFor(store, state, pageId), fontsReady()]).then(r => drawPaper(st, pageId, r[0], paper, px, { placeholders: !!opts.placeholders }));
  };

  /* build(store, opts) -> Promise<[{name, bytes, type, pages, signerId?}]> (see plan() for opts). Extra opts: state
     (another record), signal (AbortSignal), onProgress({phase, text, done, total, frac}), onWarn(text).
     The array also carries .meta = {dpi, requestedDpi, paper, px, warnings, deliver, bundleName, plan}.
     Empty-field placeholders are preview only and never exported. */
  X.build = async function (store, opts) {
    opts = opts || {};
    const state = opts.state || store.state;
    const signal = opts.signal, warnings = [];
    const progress = p => { if (opts.onProgress) try { opts.onProgress(p); } catch (e) { /* UI */ } };
    const warn = t => { warnings.push(t); if (opts.onWarn) try { opts.onWarn(t); } catch (e) { /* UI */ } };
    const plan = X.plan(state, opts, { channel: store.channel, pageId: opts.pageId, date: opts.date });
    if (plan.error) throw new Error(plan.error);
    const M = model(), o = plan.opts;
    let dpi = plan.dpi.value, px = X.paperPx(plan.paper, dpi);
    if (plan.dpi.stepped) warn(plan.dpi.reason);
    // The real allocation probe, stepping down until a size works.
    while (!X.probeCanvas(px.w, px.h)) {
      const again = X.chooseDpi(state, plan.paper, dpi);
      if (again.error || again.value >= dpi) throw new Error('This page is too large for this computer\'s graphics memory. Choose a lower dpi or a smaller paper.');
      warn(dpi + ' dpi is too large for this computer\'s graphics memory. Exports at ' + again.value + ' dpi.');
      dpi = again.value; px = again.px;
    }
    progress({ phase: 'prepare', text: 'Preparing ' + plan.render.length + (plan.render.length === 1 ? ' page' : ' pages') + ' · ' + dpi + ' dpi', done: 0, total: plan.render.length, frac: 0 });
    await fontsReady();
    checkAbort(signal);
    const st = prepState(state, o.unsigned);
    // What each rendered page must be encoded as.
    const wantPng = {}, wantJpeg = {};
    plan.files.forEach(f => {
      if (f.kind === 'png') f.pages.forEach(id => { wantPng[id] = true; });
      else if (f.kind === 'pdf') f.pages.forEach(id => { wantJpeg[id] = true; });
      else f.entries.forEach(e => { if (e.kind === 'png') wantPng[e.page] = true; else if (e.kind === 'pdf') e.pages.forEach(id => { wantJpeg[id] = true; }); });
    });
    const png = {}, jpeg = {}, total = plan.render.length, missing = [];
    for (let i = 0; i < total; i++) {
      const id = plan.render[i];
      checkAbort(signal);
      const n = i + 1;
      progress({ phase: 'render', text: 'Rendering page ' + n + ' of ' + total + ' · ' + dpi + ' dpi', done: i, total, frac: i / total });
      await tick();
      const assets = await assetsFor(store, state, id, missing);
      checkAbort(signal);
      let canvas = null;
      try {
        const pp = (plan.papers && plan.papers[id]) || plan.paper;   // its own paper (sign-page-sizes)
        canvas = drawPaper(st, id, assets, pp, pp === plan.paper ? px : X.paperPx(pp, dpi));
        if (!canvasWorks(canvas)) { probeCache.set(px.w + 'x' + px.h, false); throw new Error('Page ' + (M.pageIndex(state, id) + 1) + ' is too large for this computer\'s graphics memory at ' + dpi + ' dpi. Choose a lower dpi.'); }
        if (wantPng[id]) png[id] = X.pngWithDpi(await blobBytes(await canvasBlob(canvas, 'image/png')), dpi);
        checkAbort(signal);
        if (wantJpeg[id]) jpeg[id] = await blobBytes(await canvasBlob(canvas, 'image/jpeg', 0.95));
      } finally { release(canvas); }
    }
    if (missing.length) warn('Some artwork could not be loaded and is left out: ' + missing.slice(0, 3).join(', ') + (missing.length > 3 ? ' and ' + (missing.length - 3) + ' more' : '') + '.');
    checkAbort(signal);
    const title = state.event && state.event.title || 'SHOWAVE Sign';
    const pdfOf = pages => X.pdf(pages.map(id => { const pp = (plan.papers && plan.papers[id]) || plan.paper;   // each page at its own size (sign-page-sizes)
      return { jpeg: jpeg[id], mmW: pp.w, mmH: pp.h, px: pp === plan.paper ? px : X.paperPx(pp, dpi) }; }), {
      title: title + (pages.length === 1 ? ' - ' + (M.page(state, pages[0]).name || 'Page') : ''), author: state.event && state.event.org || '',
      subject: (store.channel === 'rehearsal' ? 'Rehearsal export' : 'Signed export') + ' · ' + fieldCounts(state, pages).signed + ' of ' + fieldCounts(state, pages).total + ' signed'
    });
    const date = new Date();
    const exportInfo = { format: o.format, dpi, requestedDpi: plan.dpi.requested, paper: { width: +plan.paper.w.toFixed(2), height: +plan.paper.h.toFixed(2), unit: 'mm', name: plan.paper.label },
      unsignedFields: o.unsigned === 'blank' ? 'blank' : 'line', perSignatory: !!o.perSigner, pages: plan.pages.map(id => ({ id, number: M.pageIndex(state, id) + 1, name: M.page(state, id).name })) };
    const files = [];
    for (let i = 0; i < plan.files.length; i++) {
      const f = plan.files[i];
      checkAbort(signal);
      if (f.kind === 'png') files.push({ name: f.name, type: f.type, bytes: png[f.pages[0]], pages: f.pages, signerId: f.signerId });
      else if (f.kind === 'pdf') {
        progress({ phase: 'pdf', text: 'Writing ' + f.name, done: total, total, frac: 1 });
        files.push({ name: f.name, type: f.type, bytes: pdfOf(f.pages), pages: f.pages, signerId: f.signerId });
      } else {
        progress({ phase: 'zip', text: 'Packing ' + f.name, done: total, total, frac: 1 });
        await tick();
        const entries = f.entries.map(e => {
          if (e.kind === 'png') return { name: e.name, bytes: png[e.page] };
          if (e.kind === 'pdf') return { name: e.name, bytes: pdfOf(e.pages) };
          if (e.kind === 'record') return { name: e.name, bytes: utf8(JSON.stringify(X.record(state, { project: store.project, channel: store.channel, export: exportInfo }), null, 1)) };
          return { name: e.name, bytes: utf8(X.readme(state, Object.assign({}, plan, { dpi: { value: dpi } }), { channel: store.channel, date })) };
        });
        files.push({ name: f.name, type: f.type, bytes: X.zip(entries, date), pages: f.pages });
      }
    }
    files.meta = { dpi, requestedDpi: plan.dpi.requested, paper: plan.paper, px, warnings, deliver: plan.deliver, bundleName: plan.bundleName || null, plan };
    return files;
  };

  /* ================================================================ save, download, list (service) */
  /* save(store, file, {onProgress({loaded, total}), signal}) -> {ok, name, bytes, url}: a copy in the channel's
     exports folder (POST export?name=). The service may rename it (_HHMMSS) when the name is taken. */
  X.save = function (store, file, o) {
    o = o || {};
    const blob = file.bytes instanceof Blob ? file.bytes : new Blob([file.bytes], { type: file.type || 'application/octet-stream' });
    const params = store.params({ name: file.name });
    if (!o.onProgress && !o.signal) return SS.postBlob('export', params, blob).then(r => { file.url = r.url; file.savedAs = r.name; return r; });
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', SS.apiUrl('export', params));
      xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
      xhr.responseType = 'json';
      if (o.onProgress) xhr.upload.onprogress = e => { try { o.onProgress({ loaded: e.loaded, total: e.lengthComputable ? e.total : blob.size }); } catch (er) { /* UI */ } };
      const onAbort = () => xhr.abort();
      if (o.signal) { if (o.signal.aborted) { reject(abortError()); return; } o.signal.addEventListener('abort', onAbort, { once: true }); }
      const done = () => { if (o.signal) o.signal.removeEventListener('abort', onAbort); };
      xhr.onload = () => {
        done();
        const m = xhr.response || {};
        if (xhr.status >= 200 && xhr.status < 300 && m.ok !== false) { file.url = m.url; file.savedAs = m.name; resolve(m); }
        else { const e = new Error(m.error || 'The Signing service could not save ' + file.name + ' (' + xhr.status + ').'); e.status = xhr.status; reject(e); }
      };
      xhr.onerror = () => { done(); reject(new Error('The Signing service is not reachable. The export was not saved.')); };
      xhr.onabort = () => { done(); reject(abortError()); };
      xhr.send(blob);
    });
  };
  /* download(file): file.url (an export-file URL from save or the exports list) opens in a hidden frame, so the
     browser (or SHOWAVE's desktop app) downloads the attachment without leaving the page. Outside SHOWAVE a file
     with only bytes falls back to a blob link; inside SHOWAVE the session policy forbids that, so save it first. */
  X.download = function (file) {
    const doc = global.document;
    if (file && file.url) {
      const f = doc.createElement('iframe');
      f.hidden = true; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.title = 'Download';
      f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
      f.src = file.url;
      doc.body.append(f);
      setTimeout(() => f.remove(), 120000);
      return Promise.resolve({ name: file.savedAs || file.name, url: file.url });
    }
    if (file && file.bytes) {
      if (global.OpenLiveSessionPolicy) return Promise.reject(new Error('SHOWAVE downloads exports from the project. Save the file first.'));
      const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type || 'application/octet-stream' }));
      const a = doc.createElement('a');
      a.href = url; a.download = file.name; a.rel = 'noopener'; a.hidden = true;
      doc.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return Promise.resolve({ name: file.name });
    }
    return Promise.reject(new Error('Nothing to download.'));
  };
  X.list = store => SS.getJSON('exports', store.params()).then(m => m.files || []);
  X.shareInfo = store => SS.getJSON('share', store.params());
  X.publish = (store, names) => SS.postJSON('share', store.params(), { published: names });

  /* ================================================================ the studio module (Inspector › Deliver › Export) */
  const doc0 = global.document;
  if (!doc0) return;
  const PREF_KEY = 'showave.signing.export';
  // paperW / paperH null: a custom paper starts at the document size.
  const DEFAULTS = { format: null, pages: 'signed', range: '', paper: 'doc', paperW: null, paperH: null, dpi: null, unsigned: 'line',
    zipPng: true, zipPdf: true, zipRecord: true, perSigner: false };
  let ctx = null, prefs = Object.assign({}, DEFAULTS), prefsRead = false, runState = null, frame = 0, probeTimer = 0, pollTimer = 0;
  const forms = new Set();
  const recent = { key: '', files: [], published: [], loading: false, error: '', at: 0, fresh: {} };
  const U = () => SS.util;

  function readPrefs() {
    if (prefsRead) return;
    prefsRead = true;
    const saved = U().store.get(PREF_KEY, {}) || {};
    Object.keys(DEFAULTS).forEach(k => { if (saved[k] !== undefined) prefs[k] = saved[k]; });
  }
  function setPref(patch) {
    Object.assign(prefs, patch);
    U().store.set(PREF_KEY, prefs);
    schedule();
  }
  function format() { return prefs.format || (ctx && ctx.state && ctx.state.settings.exportFormat) || 'pdf'; }
  function buildOpts() {
    return { format: format(), pages: prefs.pages, range: prefs.range, paper: prefs.paper, paperW: prefs.paperW, paperH: prefs.paperH,
      dpi: prefs.dpi, unsigned: prefs.unsigned, zip: { png: prefs.zipPng, pdf: prefs.zipPdf, record: prefs.zipRecord },
      perSigner: !!prefs.perSigner && !!ctx.state && SS.model.list(ctx.state).some(s => s.marker), pageId: ctx.studio.page };
  }
  function currentPlan() {
    const st = ctx && ctx.state;
    if (!st) return null;
    return X.plan(st, buildOpts(), { channel: ctx.channel, pageId: ctx.studio.page });
  }
  function exportReason(plan) {
    const store = ctx.store;
    if (!store || !store.state) return 'Open or create a project first.';
    if (!store.status.ok) return 'The Signing service is not connected.';
    if (runState) return 'An export is running.';
    if (!plan) return 'Open or create a project first.';
    if (plan.error) return plan.error;
    return true;
  }

  /* ---- styles (this module has no CSS file: STUDIO-API §16; injected once per document, scoped, tokens only) ---- */
  const CSS = `
:is(#signingRoot,.sg-root) .sg-ex { display:flex; flex-direction:column; gap:2px; }
:is(#signingRoot,.sg-root) .sg-ex [hidden] { display:none !important; }
:is(#signingRoot,.sg-root) .sg-ex-fill { display:flex; width:100%; min-width:0; }
:is(#signingRoot,.sg-root) .sg-ex-fill > .sg-seg-btn { flex:1 1 auto; min-width:0; padding:0 6px; }
:is(#signingRoot,.sg-root) .sg-ex-fill.is-equal > .sg-seg-btn { flex-basis:0; }
html body .overlay.sg-overlay:is(#signingRoot,.sg-overlay) .sg-dialog.sg-dialog.sg-dialog .sg-ex-fill > .sg-seg-btn.sg-seg-btn { padding:0 6px; }
:is(#signingRoot,.sg-root) .sg-ex-dpi-host { display:flex; flex:1 1 auto; min-width:0; }
:is(#signingRoot,.sg-root) .sg-ex-fill > .sg-seg-btn > span { min-width:0; overflow:hidden; text-overflow:ellipsis; }
:is(#signingRoot,.sg-root) .sg-ex-note { margin:2px 8px 4px calc(var(--sg-label-w) + 8px); }
:is(#signingRoot,.sg-root) .sg-ex-hint { color:var(--n500); font-size:10.5px; line-height:1.4; font-variant-numeric:tabular-nums; }
:is(#signingRoot,.sg-root) .sg-ex-readout { color:var(--n500); font-size:10.5px; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
:is(#signingRoot,.sg-root) .sg-ex-size { display:inline-flex; align-items:center; gap:4px; min-width:0; }
:is(#signingRoot,.sg-root) .sg-ex-size .sg-unit-input { width:54px; flex:0 0 54px; }
:is(#signingRoot,.sg-root) .sg-ex-x { color:var(--n500); font-size:10.5px; }
:is(#signingRoot,.sg-root) .sg-ex-checks { display:flex; flex-direction:column; align-items:flex-start; gap:0; padding:1px 0; }
:is(#signingRoot,.sg-root) .sg-ex-name { min-width:0; padding:3px 0; color:var(--n500); font-size:10.5px; line-height:15px; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; user-select:text; }
:is(#signingRoot,.sg-root) .sg-ex-name-row { align-items:start; }
:is(#signingRoot,.sg-root) .sg-ex-name-row > .sg-row-label { padding-top:3px; line-height:15px; }
:is(#signingRoot,.sg-root) .sg-ex-name b { color:var(--n300); font-weight:600; }
:is(#signingRoot,.sg-root) .sg-ex-actions .btn { min-width:72px; justify-content:center; }
:is(#signingRoot,.sg-root) .sg-ex-run { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:3px 8px; padding:0 8px 8px; }
:is(#signingRoot,.sg-root) .sg-ex-run-text { min-width:0; color:var(--n300); font-size:10.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums; }
:is(#signingRoot,.sg-root) .sg-ex-run .sg-progress { grid-column:1; }
:is(#signingRoot,.sg-root) .sg-ex-run .btn { grid-column:2; grid-row:1 / span 2; }
:is(#signingRoot,.sg-root) .sg-ex-recent { margin-top:2px; border-top:1px solid var(--line); }
:is(#signingRoot,.sg-root) .sg-ex-recent-head { display:flex; align-items:center; gap:6px; height:22px; padding:0 8px; color:var(--n300); font-size:10.5px; font-weight:700; }
:is(#signingRoot,.sg-root) .sg-ex-recent-count { margin-left:auto; color:var(--n500); font-size:10px; font-weight:600; font-variant-numeric:tabular-nums; }
:is(#signingRoot,.sg-root) .sg-ex-list { max-height:155px; overflow:auto; margin:0 8px 8px; border:1px solid var(--line); border-radius:2px; background:var(--inset); }
:is(#signingRoot,.sg-root) table.datatable.sg-ex-files { table-layout:fixed; width:100%; border-collapse:separate; border-spacing:0; font-size:11px; }
:is(#signingRoot,.sg-root) .sg-ex-files th { height:20px; box-sizing:border-box; padding:0 5px; background:var(--head); color:var(--n500); font-size:10px; font-weight:600; text-align:left; border-bottom:1px solid var(--line); position:sticky; top:0; z-index:1; white-space:nowrap; overflow:hidden; }
:is(#signingRoot,.sg-root) .sg-ex-files td { height:22px; box-sizing:border-box; padding:0 5px; border-bottom:1px solid var(--line); color:var(--n300); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
:is(#signingRoot,.sg-root) .sg-ex-files tr:last-child td { border-bottom:0; }
:is(#signingRoot,.sg-root) .sg-ex-files :is(td,th).num { text-align:right; font-variant-numeric:tabular-nums; color:var(--n500); }
:is(#signingRoot,.sg-root) .sg-ex-files :is(td,th).is-c { text-align:center; padding:0; }
:is(#signingRoot,.sg-root) .sg-ex-files td.is-name { color:var(--n200); }
:is(#signingRoot,.sg-root) .sg-ex-fname { display:flex; min-width:0; }
:is(#signingRoot,.sg-root) .sg-ex-fname-a { flex:0 1 auto; min-width:min(44px,100%); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:is(#signingRoot,.sg-root) .sg-ex-fname-b { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--n500); white-space:nowrap; }
:is(#signingRoot,.sg-root) .sg-ex-files th .sg-icon { width:12px; height:12px; margin:0 auto; color:var(--n500); }
:is(#signingRoot,.sg-root) .sg-ex-files tbody tr:hover td { background:var(--sg-hover-wash); }
:is(#signingRoot,.sg-root) .sg-ex-files tbody tr.is-new td { background:var(--sg-sel-wash); }
:is(#signingRoot,.sg-root) .sg-ex-files tbody tr.is-new td:first-child { box-shadow:inset 3px 0 0 var(--color-accent); }
:is(#signingRoot,.sg-root) .sg-ex-files input[type=checkbox] { margin:0; vertical-align:middle; accent-color:var(--color-accent); cursor:pointer; }
:is(#signingRoot,.sg-root) .sg-ex-files .btn.sq { width:20px; min-width:20px; height:18px; padding:0; vertical-align:middle; }
:is(#signingRoot,.sg-root) .sg-ex-files .btn.sq .sg-icon { width:13px; height:13px; }
:is(#signingRoot,.sg-root) .sg-ex-empty { padding:0 8px 8px; color:var(--n500); font-size:10.5px; line-height:1.4; }
.sg-ex-dialog .sg-ex-preview { display:flex; flex-direction:column; gap:8px; }
.sg-ex-dialog .sg-ex-pv-bar { display:flex; align-items:center; gap:6px; min-height:25px; }
.sg-ex-dialog .sg-ex-pv-where { min-width:0; color:var(--n200); font-size:11.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums; }
.sg-ex-dialog .sg-ex-pv-sp { flex:1 1 auto; }
.sg-ex-dialog .sg-ex-pv-stage {
  position:relative; height:440px; display:grid; place-items:center; overflow:hidden; box-sizing:border-box;
  background:var(--sg-stage-lift),var(--sg-stage); box-shadow:var(--sg-stage-shade); border:1px solid var(--line); border-radius:2px;
}
.sg-ex-dialog .sg-ex-pv-stage canvas { display:block; background:#fff; box-shadow:var(--sg-page-shadow); }
.sg-ex-dialog .sg-ex-pv-wait { color:var(--n500); font-size:11px; }
.sg-ex-dialog .sg-ex-pv-meta { color:var(--n500); font-size:10.5px; line-height:1.4; font-variant-numeric:tabular-nums; word-break:break-all; }
.sg-ex-dialog .sg-ex-pv-meta b { color:var(--n300); font-weight:600; }
.sg-ex-dialog.sg-ex-form-dialog .sg-dlg-body { padding:8px 0 0; }
`;
  function ensureStyle(d) {
    if (!d || d.querySelector('style[data-sg-ex-style]')) return;
    const s = d.createElement('style');
    s.setAttribute('data-sg-ex-style', '');
    s.textContent = CSS;
    (d.head || d.documentElement).append(s);
  }

  /* ---- the form (the Inspector section and the fallback Export dialog share it) ---- */
  function makeForm(body, o) {
    o = o || {};
    readPrefs();
    const ui = ctx.ui, el = ui.el, d = body.ownerDocument || doc0;
    ensureStyle(d);
    const f = { body, dialog: !!o.dialog, doc: d };
    f.format = ui.seg({ ariaLabel: 'Format', className: 'sg-ex-fill is-equal', value: format(), onChange: v => setPref({ format: v }), options: [
      { value: 'pdf', label: 'PDF', title: 'One PDF, every page at its exact size in millimetres' },
      { value: 'png', label: 'PNG', title: 'One PNG per page, with its print dpi' },
      { value: 'zip', label: 'ZIP', title: 'Pages as PNG, the PDF and the signing record in one ZIP' }] });
    f.pages = ui.seg({ ariaLabel: 'Pages', className: 'sg-ex-fill', value: prefs.pages, onChange: v => setPref({ pages: v }), options: [
      { value: 'signed', label: 'Signed', title: 'Every page with at least one signature' },
      { value: 'current', label: 'This page', title: 'The page open in the Document area' },
      { value: 'all', label: 'All', title: 'Every page of the document' },
      { value: 'range', label: 'Range', title: 'Pages you choose, for example 1-3, 5' }] });
    f.range = ui.text({ value: prefs.range, placeholder: '1-3, 5', ariaLabel: 'Page range', onInput: v => setPref({ range: v }), onCommit: v => setPref({ range: v }) });
    f.rangeHint = el('div', 'sg-row-hint sg-ex-range-hint');
    f.rangeRow = el('div', '', null, [ui.row('Range', f.range), f.rangeHint]);
    f.per = ui.toggle({ checked: prefs.perSigner, label: 'One per signatory', title: 'Each signatory gets a file of their own page, named after them', onChange: v => setPref({ perSigner: v }) });
    f.paper = ui.select({ ariaLabel: 'Paper', options: [], onChange: v => setPref({ paper: v }) });
    f.pw = ui.number({ value: prefs.paperW, unit: 'mm', min: LIMITS_MM.min, max: LIMITS_MM.max, step: 1, ariaLabel: 'Paper width', onCommit: v => setPref({ paperW: v }) });
    f.ph = ui.number({ value: prefs.paperH, unit: 'mm', min: LIMITS_MM.min, max: LIMITS_MM.max, step: 1, ariaLabel: 'Paper height', onCommit: v => setPref({ paperH: v }) });
    f.sizeRow = ui.row('W × H', el('span', 'sg-ex-size', null, [f.pw, el('span', 'sg-ex-x', { text: '×', 'aria-hidden': 'true' }), f.ph]));
    f.paperNote = ui.note('', 'info'); f.paperNote.classList.add('sg-ex-note');
    f.dpiHost = el('span', 'sg-ex-dpi-host');
    f.dpiKey = '';
    f.readout = el('div', 'sg-ex-readout');
    f.dpiNote = ui.note('', 'warn'); f.dpiNote.classList.add('sg-ex-note');
    f.unsigned = ui.seg({ ariaLabel: 'Unsigned fields', className: 'sg-ex-fill', value: prefs.unsigned, onChange: v => setPref({ unsigned: v }), options: [
      { value: 'line', label: 'Show the line', title: 'Unsigned fields keep their signing line and caption' },
      { value: 'blank', label: 'Leave blank', title: 'Unsigned fields leave no trace on the page' }] });
    f.zPng = ui.toggle({ checked: prefs.zipPng, label: 'Pages as PNG', onChange: v => setPref({ zipPng: v }) });
    f.zPdf = ui.toggle({ checked: prefs.zipPdf, label: 'PDF', onChange: v => setPref({ zipPdf: v }) });
    f.zRec = ui.toggle({ checked: prefs.zipRecord, label: 'Project record', title: 'signing-record.json: signatories, field positions and the original handwriting', onChange: v => setPref({ zipRecord: v }) });
    f.zipRow = ui.row('ZIP contents', el('div', 'sg-ex-checks', null, [f.zPng, f.zPdf, f.zRec]));
    f.name = el('div', 'sg-ex-name', { 'aria-live': 'off' });
    f.error = ui.note('', 'warn'); f.error.classList.add('sg-ex-note');
    f.previewBtn = ui.button({ label: 'Preview…', title: 'See the pages exactly as they will export', onClick: () => openPreview() });
    f.exportBtn = ui.button({ label: 'Export', icon: 'export', primary: true, title: 'Export the chosen pages, keep a copy in the project and download it', onClick: () => exportNow() });
    f.actions = el('div', 'sg-actions sg-ex-actions', null, [f.previewBtn, f.exportBtn]);
    f.runText = el('div', 'sg-ex-run-text', { role: 'status' });
    f.runBar = ui.progress(0, { label: 'Export progress' });
    f.cancel = ui.button({ label: 'Cancel', small: true, title: 'Stop this export. Nothing is saved.', onClick: () => {
      if (!runState || runState.cancelling) return;
      runState.cancelling = true; runState.text = 'Cancelling… (finishing the current page)';
      runState.controller.abort(); paintRuns();
    } });
    f.run = el('div', 'sg-ex-run', { hidden: true }, [f.runText, f.runBar, f.cancel]);
    f.recentCount = el('span', 'sg-ex-recent-count');
    f.recentBody = el('div', 'sg-ex-recent-body');
    f.recent = el('div', 'sg-ex-recent', null, [el('div', 'sg-ex-recent-head', null, [el('span', '', { text: 'Recent exports' }), f.recentCount]), f.recentBody]);
    f.wrap = el('div', 'sg-ex' + (o.dialog ? ' is-dialog' : ''), null, [
      ui.row('Format', f.format),
      ui.row('Pages', f.pages),
      f.rangeRow,
      ui.row('Files', f.per),
      ui.row('Paper', f.paper),
      f.sizeRow,
      f.paperNote,
      ui.row('DPI', f.dpiHost),
      ui.row('', f.readout),
      f.dpiNote,
      f.unsignedRow = ui.row('Unsigned fields', f.unsigned),
      f.zipRow,
      ui.row('File name', f.name, { className: 'sg-ex-name-row' }),
      f.error,
      f.actions,
      f.run,
      o.dialog ? null : f.recent
    ]);
    body.append(f.wrap);
    forms.add(f);
    paintForm(f);
    paintRecent(f);
    refreshRecent(false);
    return f;
  }
  function disposeForm(f) { forms.delete(f); if (f.wrap) f.wrap.remove(); }
  function paperOptions(st) {
    const doc = st.doc, landscape = doc.w > doc.h;
    return X.PAPERS.map(p => {
      if (p.id === 'doc') return ['doc', st.content.pages.some(pg => SS.model.pageSize && SS.model.pageSize(pg)) ? 'Page size (each page its own)' : 'Document size (' + X.dims(doc.w, doc.h) + ')'];   // sign-page-sizes
      if (!p.w) return [p.id, p.label];
      const a = Math.min(p.w, p.h), b = Math.max(p.w, p.h);
      return [p.id, p.label + ' (' + X.dims(landscape ? b : a, landscape ? a : b) + ')'];
    });
  }
  function rebuildDpi(f, st, plan) {
    const list = X.dpiOptions(st), key = list.join(',');
    if (f.dpiKey !== key) {
      f.dpiKey = key;
      f.dpi = ctx.ui.seg({ ariaLabel: 'DPI', className: 'sg-ex-fill is-equal', value: plan.dpi.value, onChange: v => setPref({ dpi: +v }),
        options: list.map(v => ({ value: v, label: String(v) })) });
      f.dpiHost.replaceChildren(f.dpi);
    }
    list.forEach(v => {
      const px = X.paperPx(plan.paper, v), why = X.sizeReason(px);
      f.dpi.setOptionDisabled(v, why || false);
      const b = f.dpi.querySelector('[data-value="' + v + '"]');
      if (b && !why) b.title = v + ' dpi: ' + px.w + ' × ' + px.h + ' px per page' + (v === st.doc.dpi ? ' (the document dpi)' : '');
    });
    f.dpi.setValue(plan.dpi.value || plan.dpi.requested);
  }
  function paintForm(f) {
    const st = ctx.state;
    if (!st) { f.wrap.hidden = true; return; }
    f.wrap.hidden = false;
    const plan = currentPlan(), fmt = format(), M = SS.model;
    f.format.setValue(fmt);
    f.pages.setValue(prefs.pages);
    f.rangeRow.hidden = prefs.pages !== 'range';
    f.range.setValue(prefs.range);
    if (prefs.pages === 'range') {
      const r = parseRange(prefs.range, st.content.pages.length);
      f.rangeHint.textContent = r.error ? 'This document has ' + st.content.pages.length + (st.content.pages.length === 1 ? ' page.' : ' pages.')
        : r.pages.length + (r.pages.length === 1 ? ' page: ' : ' pages: ') + compactRange(r.pages);
    }
    const anySigner = M.list(st).some(s => s.marker);
    f.per.setDisabled(anySigner ? false : 'Add signatories first.');
    f.per.setValue(!!prefs.perSigner && anySigner);
    const popts = paperOptions(st), pkey = popts.map(x => x.join('=')).join('|');
    if (f.paperKey !== pkey) { f.paperKey = pkey; f.paper.setOptions(popts, prefs.paper); }
    else if (f.paper.getValue() !== prefs.paper) f.paper.setValue(prefs.paper);
    f.sizeRow.hidden = prefs.paper !== 'custom';
    f.pw.setValue(plan.paper.id === 'custom' ? plan.paper.w : prefs.paperW || st.doc.w);
    f.ph.setValue(plan.paper.id === 'custom' ? plan.paper.h : prefs.paperH || st.doc.h);
    f.paperNote.hidden = !plan.paper.differs;
    if (plan.paper.differs) f.paperNote.textContent = 'Fits inside ' + X.dims(plan.paper.w, plan.paper.h) + ' on white.';
    rebuildDpi(f, st, plan);
    const px = plan.dpi.px;
    f.readout.textContent = px ? px.w + ' × ' + px.h + (plan.mixed ? ' px, the largest page · ' : ' px per page · ') + (px.w * px.h / 1e6).toFixed(1) + ' MP' : '—';
    f.readout.title = X.dims(plan.paper.w, plan.paper.h) + ' at ' + (plan.dpi.value || plan.dpi.requested) + ' dpi';
    f.dpiNote.hidden = !plan.dpi.stepped && !plan.dpi.reason;
    f.dpiNote.textContent = plan.dpi.reason || '';
    f.unsigned.setValue(prefs.unsigned);
    f.unsigned.setDisabled(st.settings.fieldStyle === 'line' ? false : 'Fields use the Floating style, so unsigned fields print blank.');
    f.zipRow.hidden = fmt !== 'zip';
    f.zPng.setValue(prefs.zipPng); f.zPdf.setValue(prefs.zipPdf); f.zRec.setValue(prefs.zipRecord);
    if (plan.error || !plan.deliver) { f.name.textContent = '—'; f.name.title = ''; }
    else {
      const extra = plan.deliver.bundle ? plan.deliver.count + ' files, downloaded as one ZIP: ' : '';
      f.name.replaceChildren(f.doc.createTextNode(extra), breakable(f.doc, plan.deliver.name));
      f.name.title = plan.files.map(x => x.name).join('\n');
    }
    f.error.hidden = !plan.error || plan.error === 'Open or create a project first.';
    f.error.textContent = plan.error || '';
    const why = exportReason(plan);
    f.exportBtn.setDisabled(why === true ? false : why);
    f.previewBtn.setDisabled(st.content.pages.length ? false : 'This project has no pages.');
    paintRun(f);
    scheduleProbe(plan);
  }
  // A long file name in bold that wraps only after an underscore (a part too long for a line may still wrap).
  function breakable(d, name) {
    const b = d.createElement('b');
    String(name).split('_').forEach((part, i, all) => {
      const s = d.createElement('span');
      s.textContent = part + (i < all.length - 1 ? '_' : '');
      if (part.length <= 28) s.style.whiteSpace = 'nowrap';
      b.append(s);
      if (i < all.length - 1) b.append(d.createElement('wbr'));
    });
    return b;
  }
  function paintRun(f) {
    f.run.hidden = !runState;
    if (!runState) return;
    f.runText.textContent = runState.text || '';
    f.runBar.setValue(runState.frac || 0);
    f.cancel.setDisabled(runState.cancelling ? 'Cancelling…' : false);
  }
  function paintAll() { forms.forEach(f => { if (f.wrap.isConnected || f.dialog) paintForm(f); }); }
  function paintRuns() { forms.forEach(paintRun); }
  // Next frame, or within 250 ms when frames are paused (a hidden workspace still gets its disabled states right).
  function schedule() {
    if (frame) return;
    let done = false, timer = 0;
    const run = () => { if (done) return; done = true; clearTimeout(timer); frame = 0; paintAll(); };
    frame = 1;
    if (global.requestAnimationFrame) global.requestAnimationFrame(run);
    timer = setTimeout(run, 250);
  }
  // Probe the dpi options a visible form offers, highest first, until one allocates (the rest then fit too).
  function scheduleProbe(plan) {
    clearTimeout(probeTimer);
    if (!plan || !plan.paper) return;
    probeTimer = setTimeout(() => {
      const visible = [...forms].some(f => f.wrap.isConnected && f.wrap.offsetParent !== null);
      if (!visible || runState || !ctx.state) return;
      const list = X.dpiOptions(ctx.state).slice().reverse();
      let changed = false;
      for (let i = 0; i < list.length; i++) {
        const px = X.paperPx(plan.paper, list[i]);
        if (px.w > X.LIMITS.side || px.h > X.LIMITS.side || px.w * px.h > X.LIMITS.area) continue;
        if (X.probed(px.w, px.h) === undefined) { const ok = X.probeCanvas(px.w, px.h); if (!ok) changed = true; if (ok) break; }
        else if (X.probed(px.w, px.h)) break;
      }
      if (changed) schedule();
    }, 400);
  }

  /* ---- recent exports (the channel's exports folder) and their Published switch ---- */
  function storeKey() { const s = ctx && ctx.store; return s ? s.project + '/' + s.channel : ''; }
  function refreshRecent(force) {
    const store = ctx && ctx.store, key = storeKey();
    if (!store || !store.state) return Promise.resolve();
    if (!force && recent.key === key && (recent.loading || Date.now() - recent.at < 15000)) return Promise.resolve();
    if (recent.key !== key) { recent.files = []; recent.published = []; recent.fresh = {}; }
    recent.key = key; recent.loading = true; recent.error = '';
    return Promise.all([X.list(store), X.shareInfo(store).catch(() => ({ published: [] }))]).then(r => {
      if (storeKey() !== key) return;
      recent.files = r[0]; recent.published = r[1].published || []; recent.at = Date.now();
    }, e => { if (storeKey() === key) recent.error = e.message; }).then(() => {
      if (storeKey() === key) recent.loading = false;
      forms.forEach(paintRecent);
    });
  }
  function fmtTime(ms) {
    const d = new Date(ms), now = new Date();
    return d.toDateString() === now.toDateString() ? pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1);
  }
  function paintRecent(f) {
    if (!f.recentBody || f.dialog) return;
    const ui = ctx.ui, el = ui.el, files = recent.files;
    f.recentCount.textContent = files.length ? String(files.length) : '';
    if (!ctx.store || !ctx.store.state) { f.recentBody.replaceChildren(); return; }
    if (recent.error) { f.recentBody.replaceChildren(el('div', 'sg-ex-empty', { text: 'Could not list the exports: ' + recent.error })); return; }
    if (!files.length) { f.recentBody.replaceChildren(el('div', 'sg-ex-empty', { text: recent.loading ? 'Loading…' : 'No exports yet. Each export keeps a copy in this project.' })); return; }
    const pub = new Set(recent.published);
    const online = ctx.store.status.ok;
    // Rebuild only when something changed, so a poll never steals focus from a switch.
    const key = JSON.stringify([files.slice(0, 100).map(x => [x.name, x.bytes, x.time]), recent.published, Object.keys(recent.fresh), online]);
    if (f.recentKey === key && f.recentBody.querySelector('table')) return;
    f.recentKey = key;
    const rows = files.slice(0, 100).map(file => {
      // A project backup (.json) holds the whole record, so it is never offered to guests (matches the Share list).
      const backup = /\.json$/i.test(file.name);
      const tog = el('input', '', { type: 'checkbox', 'aria-label': 'Publish ' + file.name + ' on the share page',
        title: backup ? 'A project backup is never shared with guests.' : online ? 'Guests can download it from the share page' : 'The Signing service is not connected.' });
      tog.checked = pub.has(file.name) && !backup;
      tog.disabled = !online || backup;
      tog.addEventListener('change', () => setPublished(file.name, tog.checked, tog));
      const dl = ui.button({ sq: true, icon: 'import', label: 'Download ' + file.name, title: 'Download a copy', onClick: () => X.download({ name: file.name, url: file.url }).catch(e => ctx.toast(e.message, { kind: 'error' })) });
      const t = new Date(file.time), nm = shortName(file.name);
      return el('tr', recent.fresh[file.name] ? 'is-new' : '', { dataset: { name: file.name } }, [
        el('td', 'is-name', { title: file.name }, el('span', 'sg-ex-fname', null, [el('span', 'sg-ex-fname-a', { text: nm[0] }), el('span', 'sg-ex-fname-b', { text: nm[1] })])),
        el('td', 'num', { text: U().bytes(file.bytes) }),
        el('td', 'num', { text: fmtTime(file.time), title: t.toLocaleString() }),
        el('td', 'is-c', null, tog),
        el('td', 'is-c', null, dl)]);
    });
    const table = el('table', 'datatable sg-ex-files', null, [
      el('colgroup', '', null, [el('col'), el('col', '', { style: { width: '48px' } }), el('col', '', { style: { width: '38px' } }), el('col', '', { style: { width: '26px' } }), el('col', '', { style: { width: '26px' } })]),
      el('thead', '', null, el('tr', '', null, [el('th', '', { text: 'File' }), el('th', 'num', { text: 'Size' }), el('th', 'num', { text: 'Saved' }),
        el('th', 'is-c', { 'aria-label': 'Published', title: 'Published: guests can download it from the share page' }, ui.icon('link')), el('th', 'is-c', { 'aria-label': 'Download', title: 'Download' })])),
      el('tbody', '', null, rows)]);
    const list = el('div', 'sg-ex-list', null, table);
    f.recentBody.replaceChildren(list);
  }
  /* Every export of a project starts with the same project name and usually today's date, so the list shows what
     differs: [label, rest] = ['Signed-pages', '_PARTIAL-2of3.pdf']. The rest never truncates; the row's title has the
     full name. */
  function shortName(name) {
    const st = ctx && ctx.state, proj = st ? X.slug(st.event && st.event.title, 'Project') + '_' : '';
    let s = String(name);
    if (proj && s.indexOf(proj) === 0 && s.length > proj.length) s = s.slice(proj.length);
    s = s.replace('_' + X.today(), '');
    const dot = s.lastIndexOf('.'), base = dot > 0 ? s.slice(0, dot) : s, ext = dot > 0 ? s.slice(dot) : '';
    const us = base.indexOf('_');
    return us > 0 ? [base.slice(0, us), base.slice(us) + ext] : [base, ext];
  }
  function setPublished(name, on, input) {
    const store = ctx.store;
    if (!store) return;
    const set = new Set(recent.published);
    if (on) set.add(name); else set.delete(name);
    const want = [...set];
    input.disabled = true;
    X.publish(store, want).then(m => {
      recent.published = m.published || want;
      ctx.toast(on ? 'Published ' + name + ' on the share page.' : name + ' is no longer on the share page.');
      ctx.emit('exports', { files: recent.files, published: recent.published, source: 'export' });
    }, e => { ctx.toast(e.message, { kind: 'error' }); input.checked = !on; }).then(() => { input.disabled = !store.status.ok; forms.forEach(paintRecent); });
  }

  /* ---- export run ---- */
  async function exportNow() {
    const store = ctx.store;
    const plan = currentPlan(), why = exportReason(plan);
    if (why !== true) { ctx.toast(why, { kind: 'warn' }); return false; }
    const controller = new AbortController(), signal = controller.signal;
    runState = { controller, text: 'Preparing…', frac: 0 };
    paintAll();
    const progress = (text, frac) => { if (!runState || runState.cancelling) return; runState.text = text; runState.frac = frac; paintRuns(); };
    const mb = n => (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + ' MB';
    try {
      const files = await X.build(store, Object.assign(buildOpts(), {
        signal,
        onProgress: p => progress(p.text, (p.frac || 0) * 0.8),
        onWarn: t => ctx.toast(t, { kind: 'warn' })
      }));
      const meta = files.meta;
      let deliver = files[0];
      const toSave = files.slice();
      if (files.length > 1) {
        progress('Packing ' + meta.bundleName, 0.8);
        await tick();
        deliver = { name: meta.bundleName, type: 'application/zip', bytes: X.zip(files.map(x => ({ name: x.name, bytes: x.bytes }))) };
        toSave.push(deliver);
      }
      const total = toSave.reduce((a, x) => a + x.bytes.length, 0);
      let sent = 0;
      for (let i = 0; i < toSave.length; i++) {
        const x = toSave[i];
        const label = toSave.length === 1 ? 'Saving to the project' : 'Saving ' + (i + 1) + ' of ' + toSave.length;
        progress(label + ' · ' + mb(0) + ' of ' + mb(x.bytes.length), 0.8 + 0.18 * sent / total);
        await X.save(store, x, { signal, onProgress: e => progress(label + ' · ' + mb(e.loaded) + ' of ' + mb(e.total), 0.8 + 0.18 * (sent + e.loaded) / total) });
        sent += x.bytes.length;
      }
      progress('Starting the download', 1);
      await X.download(deliver);
      const name = deliver.savedAs || deliver.name;
      ctx.toast(files.length > 1 ? 'Exported ' + files.length + ' files · ' + mb(total - deliver.bytes.length) + '. Downloading ' + name + '.' : 'Exported ' + name + ' · ' + mb(deliver.bytes.length));
      ctx.studio.announce('Exported ' + name);
      recent.fresh = {};
      toSave.forEach(x => { recent.fresh[x.savedAs || x.name] = true; });
      setTimeout(() => { recent.fresh = {}; forms.forEach(paintRecent); }, 6000);
      ctx.emit('exports', { files: toSave.map(x => ({ name: x.savedAs || x.name, url: x.url, bytes: x.bytes.length })), source: 'export' });
      if (storeKey() === store.project + '/' + store.channel) refreshRecent(true);
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') ctx.toast('Export cancelled.');
      else { console.error('[Signing] export failed', e); ctx.toast((e && e.message) || String(e), { kind: 'error' }); }
      return false;
    } finally {
      runState = null;
      paintAll();
    }
  }

  /* ---- preview dialog ---- */
  function openPreview() {
    const store = ctx.store, st = ctx.state;
    if (!st) return null;
    const ui = ctx.ui, el = ui.el, plan = currentPlan();
    const pages = plan && !plan.error && plan.pages.length ? plan.pages.slice() : [ctx.studio.page || st.content.pages[0].id];
    let i = Math.max(0, pages.indexOf(ctx.studio.page)), placeholders = false, token = 0;
    const stage = el('div', 'sg-ex-pv-stage', { 'data-preserve-typography': '' }, el('span', 'sg-ex-pv-wait', { text: 'Rendering…' }));
    const where = el('span', 'sg-ex-pv-where');
    const prev = ui.button({ sq: true, icon: 'previous', label: 'Previous page', onClick: () => step(-1) });
    const next = ui.button({ sq: true, icon: 'next', label: 'Next page', onClick: () => step(1) });
    const ph = ui.toggle({ checked: false, label: 'Show empty fields', title: 'Preview only. Exports never include these boxes.', onChange: v => { placeholders = v; draw(); } });
    const meta = el('div', 'sg-ex-pv-meta');
    const body = el('div', 'sg-ex-preview', null, [el('div', 'sg-ex-pv-bar', null, [prev, where, next, el('span', 'sg-ex-pv-sp'), ph]), stage, meta]);
    const dlg = ui.dialog({ title: 'Export preview', width: 760, body, className: 'sg-ex-dialog', buttons: [
      { label: 'Close', value: null },
      // The run's progress shows in the Export section (or the Export dialog when no Inspector is loaded).
      { label: 'Export', primary: true, default: true, run: () => { if (![...forms].some(f => f.wrap.isConnected && f.wrap.offsetParent !== null)) reveal(); exportNow(); } }] });
    ensureStyle(dlg.el.ownerDocument);
    const exp = dlg.button('Export');
    const why = exportReason(plan);
    if (exp && why !== true) exp.setDisabled(why);
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', 'Page preview. Left and Right arrows change the page.');
    dlg.el.addEventListener('keydown', e => {
      if (e.target.closest && e.target.closest('input,select,textarea')) return;
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); step(1); }
    });
    function step(dir) {
      const n = Math.max(0, Math.min(pages.length - 1, i + dir));
      if (n === i) return;
      i = n;
      // A step button that is about to disable keeps focus inside the dialog (on the stage).
      const a = body.ownerDocument.activeElement;
      if ((a === prev && i <= 0) || (a === next && i >= pages.length - 1)) stage.focus({ preventScroll: true });
      draw();
    }
    function draw() {
      const my = ++token, pid = pages[i], state = ctx.state;
      if (!state || !SS.model.page(state, pid)) { dlg.close(null); return; }
      const page = SS.model.page(state, pid), idx = SS.model.pageIndex(state, pid);
      where.textContent = 'Page ' + (idx + 1) + ' of ' + state.content.pages.length + ' · ' + (page.name || 'Page') + (pages.length > 1 ? '  (' + (i + 1) + ' of ' + pages.length + ' to export)' : '');
      prev.setDisabled(i <= 0 ? 'This is the first page to export' : false);
      next.setDisabled(i >= pages.length - 1 ? 'This is the last page to export' : false);
      const paper = plan ? (plan.papers && plan.papers[pid]) || plan.paper : X.paperFor(state, buildOpts(), pid);   // its own paper (sign-page-sizes)
      const box = { w: stage.clientWidth - 48, h: stage.clientHeight - 48 };
      const k = Math.min(box.w / paper.w, box.h / paper.h);
      const cssW = Math.max(1, Math.floor(paper.w * k)), cssH = Math.max(1, Math.floor(paper.h * k));
      const dpr = (stage.ownerDocument.defaultView || global).devicePixelRatio || 1;
      X.previewCanvas(store, pid, { paper, unsigned: prefs.unsigned, placeholders, maxSide: Math.round(Math.max(cssW, cssH) * dpr) }).then(c => {
        if (my !== token) return;
        c.style.width = cssW + 'px'; c.style.height = cssH + 'px';
        c.setAttribute('role', 'img');
        c.setAttribute('aria-label', 'Preview of page ' + (idx + 1) + (placeholders ? ' with empty fields marked' : ''));
        stage.replaceChildren(c);
      }, e => { if (my === token) stage.replaceChildren(el('span', 'sg-ex-pv-wait', { text: e.message })); });
      const counts = fieldCounts(state, [pid]);
      const fileName = plan && plan.deliver ? plan.deliver.name : '—';
      const dpi = plan && plan.dpi.value || state.doc.dpi, px = X.paperPx(paper, dpi);
      meta.replaceChildren(el('b', '', { text: fileName }), meta.ownerDocument.createTextNode('  ·  ' + X.dims(paper.w, paper.h) + ' · ' + px.w + ' × ' + px.h + ' px at ' + dpi + ' dpi · ' +
        (counts.total ? counts.signed + ' of ' + counts.total + ' fields signed on this page' : 'No signature fields on this page')));
    }
    setTimeout(draw, 0);
    return dlg;
  }

  /* ---- fallback Export dialog (when no Inspector is loaded) ---- */
  function openExportDialog() {
    const ui = ctx.ui;
    const holder = ui.el('div', 'sg-ex-dialog-body');
    let form = null;
    const dlg = ui.dialog({ title: 'Export', width: 400, body: holder, className: 'sg-ex-dialog sg-ex-form-dialog', buttons: [{ label: 'Close', value: null }],
      onClose: () => { if (form) disposeForm(form); } });
    form = makeForm(holder, { dialog: true });
    return dlg;
  }
  function reveal() {
    if (ctx.studio.has('inspector.reveal')) {
      const r = ctx.studio.run('inspector.reveal', { tab: 'deliver', section: 'export', flash: true });
      if (r !== false) { refreshRecent(false); return r; }
    }
    return openExportDialog();
  }

  /* ---- Print… (sign-polish-2026-11-30, E1) ----
     The pages the export settings choose (Pages: Signed, This page, All or a range), drawn as the export draws them, each
     on its own paper at up to 200 dpi, in a frame that only prints. Ctrl+P is Sign's (studio.js), so the browser never
     prints Sign's window instead. */
  let printing = false;
  async function printNow() {
    if (!ctx) return false;
    const store = ctx.store, st = ctx.state;
    if (!store || !st) { ctx.toast('Open or create a project first.', { kind: 'warn' }); return false; }
    if (printing) { ctx.toast('The pages are being prepared for printing.'); return false; }
    readPrefs();
    const opts = Object.assign(buildOpts(), { format: 'pdf' });
    let plan = null;
    try { plan = X.plan(st, opts, { channel: ctx.channel, pageId: ctx.studio.page }); } catch (e) { plan = { error: (e && e.message) || 'The pages could not be planned.' }; }
    if (!plan || plan.error || !plan.pages || !plan.pages.length) { ctx.toast((plan && plan.error) || 'Nothing to print.', { kind: 'warn' }); return false; }
    printing = true;
    const n = plan.pages.length, doc = global.document, frame = doc.createElement('iframe');
    ctx.toast('Preparing ' + n + (n === 1 ? ' page' : ' pages') + ' to print…');
    try {
      const dpi = n > 12 ? 150 : 200, sheets = [];
      for (const id of plan.pages) {
        const paper = (plan.papers && plan.papers[id]) || plan.paper;
        const canvas = await X.previewCanvas(store, id, { paper, dpi, unsigned: opts.unsigned, state: st });
        sheets.push({ url: canvas.toDataURL('image/jpeg', 0.92), w: Math.round(paper.w * 10) / 10, h: Math.round(paper.h * 10) / 10 });
      }
      frame.title = 'Print'; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true'); frame.dataset.sgPrint = String(n);
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      doc.body.append(frame);
      const d = frame.contentDocument, title = String((st.event && st.event.title) || 'SHOWAVE Sign').replace(/[<>&"]/g, '');
      const css = sheets.map((s, i) => '@page p' + i + '{size:' + s.w + 'mm ' + s.h + 'mm;margin:0}.p' + i + '{page:p' + i + ';width:' + s.w + 'mm;height:' + s.h + 'mm}').join('');
      d.open();
      d.write('<!doctype html><html><head><meta charset="utf-8"><title>' + title + '</title><style>html,body{margin:0;padding:0;background:#fff}.sheet{overflow:hidden;break-after:page}.sheet:last-child{break-after:auto}.sheet img{display:block;width:100%;height:100%;object-fit:contain}' + css + '</style></head><body>' +
        sheets.map((s, i) => '<div class="sheet p' + i + '"><img alt="" src="' + s.url + '"></div>').join('') + '</body></html>');
      d.close();
      await Promise.all([...d.images].map(img => (img.decode ? img.decode() : Promise.resolve()).catch(() => null)));
      frame.contentWindow.focus();
      frame.contentWindow.print();
      return true;
    } catch (e) {
      ctx.toast('Printing did not start: ' + ((e && e.message) || 'the pages could not be drawn') + '.', { kind: 'warn' });
      return false;
    } finally {
      printing = false;
      setTimeout(() => frame.remove(), 60000);
    }
  }

  /* ---- registration ---- */
  const moduleDef = {
    mount(c) {
      ctx = c;
      ensureStyle(doc0);
      c.command('file.export', { label: 'Export…', run: () => reveal() });
      c.command('file.print', { label: 'Print…', run: () => printNow() });          // sign-polish-2026-11-30 (E1)
      c.contribute('inspector.section', {
        id: 'export', tab: 'deliver', title: 'Export', order: 10,
        build(body) {
          forms.forEach(f => { if (!f.dialog && !f.wrap.isConnected) disposeForm(f); });
          return makeForm(body);
        },
        update() { schedule(); },
        select() { },
        dispose() { forms.forEach(f => { if (!f.dialog) disposeForm(f); }); }
      });
      c.on('page', () => schedule());
      c.on('status', () => { schedule(); forms.forEach(paintRecent); });
      c.on('project', () => { recent.key = ''; recent.files = []; recent.published = []; schedule(); refreshRecent(true); });
      c.on('channel', () => { recent.key = ''; recent.files = []; recent.published = []; schedule(); refreshRecent(true); });
      c.on('exports', m => { if (!m || m.source !== 'export') refreshRecent(true); });
      c.on('resize', () => schedule());
      // Recent exports follow other screens and the Share section's Published checklist while the section shows.
      pollTimer = setInterval(() => {
        if (!ctx || !ctx.studio.active || doc0.hidden || runState) return;
        if ([...forms].some(f => !f.dialog && f.wrap.isConnected && f.wrap.offsetParent !== null)) refreshRecent(true);
      }, 10000);
    },
    update(state, meta) {
      if (!state) { forms.forEach(f => { f.wrap.hidden = true; }); return; }
      readPrefs();
      if (meta && !meta.full && meta.ops && meta.ops.length && meta.ops.every(op => op.path && op.path.length && (op.path[0] === 'session' || op.path[0] === 'celebration' || op.path[0] === 'cue'))) return;
      schedule();
      if (meta && meta.full) refreshRecent(false);
    },
    select() { },
    dispose() {
      clearTimeout(probeTimer);
      clearInterval(pollTimer);
      if (runState) runState.controller.abort();
      forms.forEach(disposeForm);
      ctx = null;
    }
  };
  // Exposed for the integrator and tests (not part of the engine contract).
  X.studio = { open: () => ctx && reveal(), preview: () => ctx && openPreview(), exportNow: () => ctx && exportNow(), prefs: () => Object.assign({}, prefs), forms: () => forms.size,
    // sign-polish-2026-11-30 (E1): the bar's Export menu (PDF…, PNG…, ZIP…: the export settings with that format) and Print….
    openAs: f => { if (!ctx) return false; readPrefs(); if (f === 'pdf' || f === 'png' || f === 'zip') setPref({ format: f }); return reveal(); },
    print: () => ctx ? printNow() : false };

  let registered = false;
  function register() {
    const Studio = global.ShowaveSigningStudio;
    if (registered || !Studio || Studio.failed || typeof Studio.register !== 'function') return;
    registered = true;
    Studio.register('export', moduleDef);
  }
  // signing.html loads this file before the studio core: register on DOMContentLoaded (before the core boots), or
  // at once when the core is already there.
  if (global.ShowaveSigningStudio) register();
  else if (doc0.readyState === 'loading') doc0.addEventListener('DOMContentLoaded', register, { once: true });
  else setTimeout(register, 0);
})(typeof window !== 'undefined' ? window : globalThis);
