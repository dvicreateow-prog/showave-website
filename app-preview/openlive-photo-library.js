/* Real images and videos for SHOWAVE canvas elements. Commons API responses are
   metadata, never markup to execute. Downloaded media become validated local Files.
   https://www.mediawiki.org/wiki/API:Imageinfo
   https://www.mediawiki.org/wiki/API:Cross-site_requests
   https://www.mediawiki.org/wiki/Extension:TimedMediaHandler
   https://commons.wikimedia.org/wiki/Commons:Machine-readable_data */
(function (global) {
  'use strict';
  const API = 'https://commons.wikimedia.org/w/api.php', AGENT = 'SHOWAVE-Elements/1.0 (https://showave.afrounity.club/)';
  const MAX_FILE_BYTES = 16 * 1024 * 1024, MAX_IMAGES = 60, MAX_TOTAL_BYTES = 128 * 1024 * 1024, MAX_VIDEO_BYTES = 150 * 1024 * 1024;
  // CirrusSearch refuses offsets past 10000; the panel stops paging well before that.
  const MAX_RESULTS = 200, SEARCH_WINDOW = 10000, PAGE_SIZE = 20;
  const TYPES = Object.freeze({'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'}), VIDEO_TYPES = Object.freeze(['video/webm', 'application/ogg']);
  const pngPath = value => { try { return new global.URL(value).pathname.toLowerCase().endsWith('.png'); } catch (_) { return false; } };
  const MODES = Object.freeze({
    photos: Object.freeze({filter: ' filetype:bitmap', category: 'Photos', kind: 'photo', accepts: info => Object.hasOwn(TYPES, info.mime)}),
    // Commons rasterises SVG on its servers; only that PNG is ever downloaded.
    illustrations: Object.freeze({filter: ' filetype:drawing -hastemplate:Trademarked -hastemplate:Insignia', category: 'Illustrations', kind: 'photo',
      accepts: info => info.mime === 'image/svg+xml' && info.thumbmime === 'image/png' && pngPath(info.thumburl)}),
    videos: Object.freeze({filter: ' filetype:video', category: 'Videos', kind: 'video',
      accepts: info => VIDEO_TYPES.includes(info.mime) && info.thumbmime === 'image/jpeg' && !!info.thumburl && Number(info.duration) > 0})
  });
  const RESTRICTIONS = new Map([['personality', 'Personality rights apply']]);
  // Most logos, crests and seals carry neither {{Trademarked}} nor {{Insignia}}; their categories still name them.
  const LOGOS = /\blogos?\b|textlogo|\bwordmarks?\b|coats? of arms|\bemblems?\b|\bcrests?\b|\bbadges?\b|\bseals? of\b|insignia|trademark/i;
  // {{Art Photo}} pages report only the depicted work's licence. The photographer of a
  // 3D work, or of an old work they photographed themselves, keeps rights extmetadata leaves out.
  const photographedWork = (categories, credit) => /\b3D work\b/i.test(categories) ||
    /\bPD[ -]old\b/i.test(categories) && (/\bown work\b|\bself[- ](?:photographed|made)\b/i.test(credit) || /\bSelf-published work\b/i.test(categories));
  const trustedPhotos = new WeakSet(), trustedImages = typeof global.OpenLiveSessionPolicy?.shared === 'function'
    ? global.OpenLiveSessionPolicy.shared('showave-canvas-image-trust-v1', () => new WeakSet()) : new WeakSet();
  const cancelled = () => Object.assign(Error('Image request cancelled.'), {name: 'AbortError'});
  function check(signal) { if (signal?.aborted) throw cancelled(); }
  function text(value, doc = global.document) {
    const raw = String(value ?? '').slice(0, 8000);
    if (!raw.trim()) return '';
    if (global.DOMParser) {
      const parsed = new global.DOMParser().parseFromString('<html><body>' + raw + '</body></html>', 'text/html');
      parsed.querySelectorAll?.('script,style').forEach(node => node.remove());
      return String(parsed.body?.textContent || parsed.documentElement?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    }
    return raw.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
  }
  function uploadURL(value) {
    let url; try { url = new global.URL(value); } catch (_) { throw Error('The photo has an invalid download address.'); }
    if (url.protocol !== 'https:' || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname) || url.port || url.username || url.password || !url.pathname.startsWith('/wikipedia/commons/'))
      throw Error('Photos must come from Wikimedia Commons image storage.');
    return url.href;
  }
  function thumbnailURL(value) {
    let url; try { url = new global.URL(value); } catch (_) { throw Error('The photo has an invalid thumbnail address.'); }
    if (url.protocol !== 'https:' || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname) || url.port || url.username || url.password || !url.pathname.startsWith('/wikipedia/commons/'))
      throw Error('Photo previews must come from Wikimedia Commons image storage.');
    return url.href;
  }
  function licenseURL(value) {
    try {
      const url = new global.URL(String(value));
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port || !['creativecommons.org', 'commons.wikimedia.org'].includes(url.hostname)) return '';
      url.protocol = 'https:'; return url.href;
    } catch (_) { return ''; }
  }
  // Called only for titles the acceptance pattern admitted.
  function licenseTerms(title) {
    const [, kind = '', version = ''] = /^(CC BY-SA|CC BY|CC0)(?: (\d(?:\.\d)?))?$/i.exec(title) || [], name = kind.toUpperCase();
    if (name === 'CC0') return {spdx: 'CC0-1.0', credit: false, shareAlike: false};
    if (!name) return {spdx: 'LicenseRef-PD', credit: false, shareAlike: false};
    const id = name.replace(/ /g, '-'), exact = version && (version.includes('.') ? version : version + '.0');
    return {spdx: exact ? id + '-' + exact : 'LicenseRef-' + id, credit: true, shareAlike: name === 'CC BY-SA'};
  }
  const restrictionText = value => value.split('|').map(item => item.trim()).filter(Boolean)
    .map(item => RESTRICTIONS.get(item.toLowerCase()) || item).join('. ').slice(0, 160);
  const fileName = (record, fallback) => record.name.replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').trim().slice(0, 100) || fallback;
  async function request(url, {signal, fetch: fetcher = global.fetch, timeout = 12000, headers, video = false} = {}, consume) {
    check(signal);
    const controller = new global.AbortController(), abort = () => controller.abort();
    signal?.addEventListener('abort', abort, {once: true});
    let timer = global.setTimeout(abort, timeout);
    // Long video downloads stay alive while bytes arrive; a stalled one still times out.
    const touch = () => { global.clearTimeout(timer); timer = global.setTimeout(abort, timeout); };
    try {
      const init = {signal: controller.signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error'};
      const response = await fetcher(url, headers ? {...init, headers} : init);
      if (!response.ok) throw Error(video ? 'The video service is unavailable (' + response.status + '). Try again.' : 'The photo service is unavailable (' + response.status + '). Try again or use My Images.');
      const result = await consume(response, controller.signal, touch); check(signal); return result;
    } catch (error) {
      if (signal?.aborted) throw cancelled();
      if (controller.signal.aborted || error?.name === 'AbortError') throw Error(video ? 'The video service stopped responding. Try again.' : 'The photo service took too long. Try again or use My Images.');
      throw error;
    } finally { global.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  async function bytes(response, limit, signal, {progress, parts = false} = {}) {
    const advertised = Number(response.headers?.get?.('content-length')), total = advertised > 0 ? advertised : 0, video = limit === MAX_VIDEO_BYTES;
    if (advertised > limit) throw Error(video ? 'This video is too large. Choose a video under 150 MB.' : 'This image is too large. Choose a picture under 16 MB.');
    const excess = () => Error(video ? 'The video service returned too much data.' : 'The image service returned too much data.');
    if (!response.body?.getReader) {
      const buffer = await response.arrayBuffer(); check(signal);
      if (buffer.byteLength > limit) throw excess();
      progress?.(buffer.byteLength, total); return parts ? [new Uint8Array(buffer)] : new Uint8Array(buffer);
    }
    const reader = response.body.getReader(), chunks = []; let size = 0;
    try {
      while (true) {
        check(signal); const next = await reader.read(); if (next.done) break;
        size += next.value.byteLength;
        if (size > limit) throw excess();
        chunks.push(next.value); progress?.(size, total);
      }
      if (parts) return chunks;
      const result = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
      return result;
    } catch (error) { try { await reader.cancel(); } catch (_) {} throw error; }
    finally { reader.releaseLock?.(); }
  }
  // Only api.php carries the identifying header: Commons answers its CORS
  // preflight there, while the media storage hosts were not verified to.
  function api(params, {signal, fetch: fetcher, video}, limit) {
    const query = new global.URLSearchParams({action: 'query', format: 'json', formatversion: '2', origin: '*', ...params});
    return request(API + '?' + query, {signal, fetch: fetcher, video, headers: {'Api-User-Agent': AGENT}}, async (response, ownSignal) =>
      JSON.parse(new global.TextDecoder().decode(await bytes(response, limit, ownSignal))));
  }
  function mediaRecord(page, mode) {
    const rules = MODES[mode], info = page?.imageinfo?.[0], title = String(page?.title || ''), metadata = info?.extmetadata;
    if (!title.startsWith('File:') || title.length > 300 || !info || !rules.accepts(info) || !metadata) return null;
    const get = key => text(metadata[key]?.value), license = get('LicenseShortName') || get('UsageTerms'), restrictions = get('Restrictions');
    // Categories are only matched, never shown, and often run past text()'s 500 characters.
    const categories = String(metadata.Categories?.value ?? '').slice(0, 8000);
    // Unsupported or incomplete rights metadata is not guessed. Public-domain
    // and CC BY/BY-SA/CC0 records retain their own source page and conditions.
    if (!/^(?:CC BY(?:-SA)?(?: \d(?:\.\d)?)?|CC0(?: \d(?:\.\d)?)?|Public domain|PDM|PD)$/i.test(license)) return null;
    // A file licence does not clear a logo or insignia for broadcast.
    if (/trademark|insignia/i.test(restrictions) || LOGOS.test(categories) || /\blogos?\b/i.test(title)) return null;
    const rights = licenseURL(metadata.LicenseUrl?.value);
    if (/^CC BY/i.test(license) && !rights) return null;
    const author = get('Artist') || get('Credit'); if (!author) return null;
    const terms = licenseTerms(license);
    if (!terms.credit && photographedWork(categories, get('Credit'))) return null;
    let thumb, download;
    try { thumb = thumbnailURL(info.thumburl || info.url); download = uploadURL(rules.kind === 'video' ? info.url : info.thumburl || info.url); } catch (_) { return null; }
    // Commons thumbwidth/thumbheight only give a provisional aspect ratio; the
    // inserted size comes from the decoded file or the chosen video rendition.
    const width = Number(info.thumbwidth || info.width), height = Number(info.thumbheight || info.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 32000000) return null;
    const sourceUrl = 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(title);
    const record = Object.freeze({id: 'commons:' + String(page.pageid || title), kind: rules.kind, mode, commonsTitle: title,
      name: title.slice(5).replace(/\.(?:jpe?g|png|webp|svg|webm|ogv|ogg)$/i, '').replace(/_/g, ' '),
      category: rules.category, source: 'Wikimedia Commons', author, sourceUrl, thumbnail: thumb, downloadUrl: download,
      width, height, mime: mode === 'illustrations' ? 'image/png' : info.mime, originalMime: info.mime, restrictions: restrictionText(restrictions),
      ...(rules.kind === 'video' ? {duration: Number(info.duration)} : {}),
      license: Object.freeze({title: license, url: rights || sourceUrl, ...terms,
        notice: [title.slice(5), author, license, sourceUrl, rights, restrictions].filter(Boolean).join('\n')})});
    trustedPhotos.add(record); return record;
  }
  async function search(query, {mode = 'photos', signal, fetch: fetcher, offset = 0, limit = PAGE_SIZE} = {}) {
    if (!Object.hasOwn(MODES, mode)) throw Error('Unknown Commons search mode.');
    const term = String(query || '').trim().slice(0, 80); if (term.length < 2) return {records: [], more: false, offset: 0};
    const cap = Math.min(MAX_RESULTS, SEARCH_WINDOW), start = Math.max(0, Math.min(cap, Math.floor(Number(offset) || 0)));
    if (start >= cap) return {records: [], more: false, offset: start};
    const count = Math.max(1, Math.min(PAGE_SIZE, cap - start, Number(limit) || PAGE_SIZE));
    const data = await api({generator: 'search', gsrsearch: term + MODES[mode].filter, gsrnamespace: '6', gsrlimit: String(count), gsroffset: String(start),
      prop: 'imageinfo', iiprop: 'url|size|mime|thumbmime|extmetadata', iiurlwidth: '320', iiurlheight: '320',
      iiextmetadatafilter: 'Artist|Credit|LicenseShortName|LicenseUrl|UsageTerms|AttributionRequired|Restrictions|Categories'}, {signal, fetch: fetcher, video: mode === 'videos'}, 2 * 1024 * 1024);
    // Paging past the CirrusSearch window is the end of the results, not a failure.
    if (data.error?.code === 'cirrussearch-offset-too-large') return {records: [], more: false, offset: start};
    if (data.error) throw Error(text(data.error.info) || (mode === 'videos' ? 'The video search could not be completed.' : 'The photo search could not be completed.'));
    if (data.query && !Array.isArray(data.query.pages)) throw Error(mode === 'videos' ? 'The video service returned an invalid result.' : 'The photo service returned an invalid result.');
    // Generator pages arrive in page-id order; index is the search rank.
    const pages = (data.query?.pages || []).slice().sort((a, b) => (Number(a?.index) || 0) - (Number(b?.index) || 0));
    const records = pages.slice(0, count).map(page => mediaRecord(page, mode)).filter(Boolean);
    const next = Number(data.continue?.gsroffset);
    return {records, more: Number.isFinite(next) && next > start && next < cap, offset: Number.isFinite(next) ? next : start + count};
  }
  async function decodeFile(file, {signal, document: doc = global.document} = {}) {
    check(signal);
    if (!file || typeof file.arrayBuffer !== 'function' || !Object.hasOwn(TYPES, file.type) || file.size < 1 || file.size > MAX_FILE_BYTES)
      throw Error('Choose a PNG, JPEG or WebP image under 16 MB. Transparent PNG and WebP are supported.');
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer()); check(signal);
    const match = file.type === 'image/png' ? head.length >= 8 && [137,80,78,71,13,10,26,10].every((v, i) => head[i] === v) :
      file.type === 'image/jpeg' ? head.length >= 3 && head[0] === 255 && head[1] === 216 && head[2] === 255 :
      head.length >= 12 && String.fromCharCode(...head.slice(0,4)) === 'RIFF' && String.fromCharCode(...head.slice(8,12)) === 'WEBP';
    if (!match) throw Error('The image contents do not match its PNG, JPEG or WebP format.');
    if (!doc?.createElement) throw Error('The local image decoder is unavailable.');
    const image = doc.createElement('img'), url = global.URL.createObjectURL(file);
    try {
      return await new Promise((resolve, reject) => {
        let settled = false;
        const finish = error => {
          if (settled) return; settled = true; global.clearTimeout(timer); image.onload = null; image.onerror = null; signal?.removeEventListener('abort', abort);
          if (error) { reject(error); return; }
          const width = image.naturalWidth, height = image.naturalHeight;
          if (!(width > 0 && height > 0) || width > 8192 || height > 8192 || width * height > 32000000) reject(Error('Use an image up to 8192 pixels per side and 32 megapixels.'));
          else resolve({width, height});
        };
        const abort = () => finish(cancelled()), timer = global.setTimeout(() => finish(Error('This image did not decode within 10 seconds. Try another file.')), 10000);
        image.onload = () => finish(); image.onerror = () => finish(Error('This image could not be decoded. Try another PNG, JPEG or WebP.'));
        signal?.addEventListener('abort', abort, {once: true});
        if (signal?.aborted) abort(); else image.src = url;
      });
    } finally { image.removeAttribute('src'); image.remove?.(); global.URL.revokeObjectURL(url); }
  }
  // Only WebM transcodes are candidates: the original is listed among the
  // derivatives too, and ogg/mp4/HLS renditions are never used.
  function videoSource(info, duration) {
    const seconds = Number(duration), sources = [];
    for (const item of Array.isArray(info.derivatives) ? info.derivatives : []) {
      let url; try { url = uploadURL(item?.src); } catch (_) { continue; }
      const path = new global.URL(url).pathname, type = String(item.type || '').toLowerCase(), width = Number(item.width), height = Number(item.height), bandwidth = Number(item.bandwidth);
      if (!path.startsWith('/wikipedia/commons/transcoded/') || !path.toLowerCase().endsWith('.webm') || !type.startsWith('video/webm')) continue;
      if (!(width > 0 && height > 0 && width <= 8192 && height <= 8192)) continue;
      sources.push({url, width, height, vp9: /vp9/.test(type), bytes: bandwidth > 0 && seconds > 0 ? bandwidth / 8 * seconds : Infinity});
    }
    const fitting = sources.filter(item => item.height <= 1080 && item.bytes <= MAX_VIDEO_BYTES).sort((a, b) => b.vp9 - a.vp9 || b.height - a.height || b.bytes - a.bytes)[0];
    if (fitting) return fitting;
    const width = Number(info.width), height = Number(info.height);
    if (info.mime === 'video/webm' && Number(info.size) > 0 && Number(info.size) <= MAX_VIDEO_BYTES && width > 0 && height > 0 && width <= 8192 && height <= 8192)
      try { return {url: uploadURL(info.url), width, height}; } catch (_) {}
    // Nothing is known to fit; the smallest still has to pass the download cap.
    return sources.sort((a, b) => a.bytes - b.bytes || a.height - b.height)[0] || null;
  }
  async function createVideo(record, {signal, fetcher, progress}) {
    const data = await api({titles: record.commonsTitle, prop: 'videoinfo', viprop: 'derivatives|size|mime|url'}, {signal, fetch: fetcher, video: true}, 512 * 1024);
    const page = data.query?.pages?.find(page => page.title === record.commonsTitle), info = page?.videoinfo?.[0];
    if (!info || !VIDEO_TYPES.includes(info.mime)) throw Error('This Commons video is no longer available. Search again.');
    const duration = Number(info.duration) > 0 ? Number(info.duration) : record.duration, source = videoSource(info, duration);
    if (!source) throw Error(info.mime === 'video/webm' && Number(info.size) > MAX_VIDEO_BYTES ? 'This video is too large. Choose a video under 150 MB.' : 'This Commons video has no WebM version SHOWAVE can play.');
    const file = await request(source.url, {signal, fetch: fetcher, timeout: 30000, video: true}, async (response, ownSignal, touch) => {
      if (response.url && uploadURL(response.url) !== source.url) throw Error('The video download address changed. Search again.');
      const mime = String(response.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
      if (mime !== 'video/webm') throw Error('The video service did not return a WebM video.');
      const parts = await bytes(response, MAX_VIDEO_BYTES, ownSignal, {parts: true, progress: (loaded, total) => { touch(); progress?.(loaded, total); }});
      const file = new global.File(parts, fileName(record, 'Commons video') + '.webm', {type: 'video/webm'});
      // Every WebM file opens with the EBML header 1A 45 DF A3.
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      if (![0x1a, 0x45, 0xdf, 0xa3].every((v, i) => head[i] === v)) throw Error('The video contents are not a WebM file.');
      return file;
    });
    check(signal); return {...record, width: source.width, height: source.height, duration, mime: 'video/webm', downloadUrl: source.url, file};
  }
  async function createAsset(record, {signal, fetch: fetcher, document: doc, onProgress} = {}) {
    check(signal);
    if (trustedImages.has(record)) { const dimensions = await decodeFile(record.file, {signal, document: doc}); return {...record, ...dimensions}; }
    if (!trustedPhotos.has(record)) throw Error('Choose a photo or image from the library.');
    const progress = typeof onProgress === 'function' ? (loaded, total) => { try { onProgress({loaded, total}); } catch (_) {} } : null;
    if (record.mode === 'videos') return createVideo(record, {signal, fetcher, progress});
    const illustration = record.mode === 'illustrations';
    // Ask the API for the insertion rendition. Thumbnail sizes are returned by
    // Commons, never manufactured by rewriting a storage URL.
    const data = await api({titles: record.commonsTitle, prop: 'imageinfo', iiprop: illustration ? 'url|size|mime|thumbmime' : 'url|size|mime',
      iiurlwidth: '1600', iiurlheight: '1600'}, {signal, fetch: fetcher}, 512 * 1024);
    const page = data.query?.pages?.find(page => page.title === record.commonsTitle), rendition = page?.imageinfo?.[0];
    if (illustration ? !(rendition?.mime === 'image/svg+xml' && rendition.thumbmime === 'image/png' && pngPath(rendition.thumburl)) : !rendition || !Object.hasOwn(TYPES, rendition.mime))
      throw Error(illustration ? 'This Commons illustration is no longer available. Search again.' : 'This Commons photo is no longer available. Search again.');
    // An illustration is only fetched as the PNG Commons rendered from it; the
    // SVG original is never downloaded, so there is no fallback to its url.
    const url = uploadURL(illustration ? rendition.thumburl : rendition.thumburl || rendition.url);
    const file = await request(url, {signal, fetch: fetcher, timeout: 20000}, async (response, ownSignal) => {
      if (response.url && uploadURL(response.url) !== url) throw Error('The photo download address changed. Search again.');
      const mime = String(response.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
      if (illustration ? mime !== 'image/png' : !Object.hasOwn(TYPES, mime))
        throw Error(illustration ? 'The illustration service did not return a PNG image.' : 'The photo service did not return a PNG, JPEG or WebP image.');
      const data = await bytes(response, MAX_FILE_BYTES, ownSignal, {progress});
      return new global.File([data], fileName(record, illustration ? 'Commons illustration' : 'Commons photo') + '.' + TYPES[mime], {type: mime});
    });
    const dimensions = await decodeFile(file, {signal, document: doc}); check(signal); return {...record, ...dimensions, downloadUrl: url, file};
  }
  function createSearchSession() {
    let revision = 0, controller = null;
    return {cancel() { revision++; controller?.abort(); controller = null; }, async run(query, options = {}) {
      const own = ++revision; controller?.abort(); controller = new global.AbortController();
      try { const result = await search(query, {...options, signal: controller.signal}); return own === revision ? {...result, stale: false} : {stale: true}; }
      catch (error) { if (own !== revision) return {stale: true}; throw error; }
    }};
  }
  function createCatalogue({indexedDB = global.indexedDB, document: doc = global.document,
    sessionOnly = false} = {}) {
    const items = new Map(), subscribers = new Set(); let db = null, closed = false, persistent = false, reason = '', serial = Promise.resolve();
    const status = () => ({persistent, sessionOnly: !persistent, reason, count: items.size, bytes: [...items.values()].reduce((n, r) => n + r.file.size, 0)});
    const notify = () => { for (const fn of subscribers) try { fn(status()); } catch (_) {} };
    const fallback = message => { persistent = false; reason = message; try { db?.close(); } catch (_) {} db = null; notify(); };
    const record = data => {
      if (!data || !/^user:[a-z0-9-]{8,80}$/i.test(data.id) || !data.blob || !Object.hasOwn(TYPES, data.mime) || data.blob.size > MAX_FILE_BYTES || !data.blob.size) return null;
      const name = String(data.name || data.fileName || 'My image').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
      const file = new global.File([data.blob], String(data.fileName || name).slice(0, 160), {type: data.mime, lastModified: Number(data.lastModified) || Date.now()});
      const item = Object.freeze({id: data.id, kind: 'image', category: 'My Images', name, file, width: Number(data.width), height: Number(data.height),
        tags: String(data.tags || '').slice(0, 300), source: 'My Images', author: 'Your image', sourceUrl: '', license: Object.freeze({title: 'User supplied', url: '', notice: 'User supplied image. Its original rights apply.'})});
      trustedImages.add(item); return item;
    };
    function transaction(mode, operation, signal) {
      return new Promise((resolve, reject) => {
        if (!db || closed) { reject(Error('Image storage is unavailable.')); return; }
        let tx, result, settled = false;
        const abort = () => { try { tx?.abort(); } catch (_) {} finish(cancelled()); };
        const finish = error => { if (settled) return; settled = true; global.clearTimeout(timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(result); };
        const timer = global.setTimeout(() => { try { tx?.abort(); } catch (_) {} finish(Error('Image storage timed out.')); }, 5000);
        try {
          signal?.addEventListener('abort', abort, {once: true}); if (signal?.aborted) { abort(); return; }
          tx = db.transaction('images', mode); tx.oncomplete = () => finish(); tx.onerror = () => finish(tx.error || Error('Image storage failed.')); tx.onabort = () => finish(tx.error || Error('Image storage was cancelled.'));
          const request = operation(tx.objectStore('images')); request.onsuccess = () => { result = request.result; }; request.onerror = () => finish(request.error || Error('Image storage failed.'));
        } catch (error) { finish(error); }
      });
    }
    const ready = (async () => {
      if (sessionOnly || !indexedDB) { reason = sessionOnly ? 'Images stay in this session.' : 'Device storage is unavailable; images stay in this session.'; return status(); }
      try {
        db = await new Promise((resolve, reject) => {
          let settled = false; const finish = (error, value) => { if (settled) { value?.close(); return; } settled = true; global.clearTimeout(timer); error ? reject(error) : resolve(value); };
          const timer = global.setTimeout(() => finish(Error('Device image storage could not open.')), 5000), request = indexedDB.open('showave-canvas-assets', 1);
          request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('images')) request.result.createObjectStore('images', {keyPath: 'id'}); };
          request.onsuccess = () => finish(null, request.result); request.onerror = () => finish(request.error); request.onblocked = () => finish(Error('Device image storage is in use by another window.'));
        });
        if (closed) { db.close(); db = null; return status(); }
        db.onversionchange = () => fallback('Device storage changed; new images stay in this session.');
        const stored = await transaction('readonly', store => store.getAll(null, MAX_IMAGES)); let total = 0;
        for (const data of stored || []) { const item = record(data); if (item && total + item.file.size <= MAX_TOTAL_BYTES) { items.set(item.id, item); total += item.file.size; } }
        persistent = true;
      } catch (_) { fallback('Device storage is unavailable; images stay in this session.'); }
      notify(); return status();
    })();
    const enqueue = job => { const pending = serial.then(job); serial = pending.catch(() => {}); return pending; };
    return {ready, status, list(query = '') { const words = String(query).toLowerCase().trim().split(/\s+/).filter(Boolean); return [...items.values()].filter(item => words.every(word => (item.name + ' ' + item.tags).toLowerCase().includes(word))); },
      importFile(file, {signal} = {}) { return enqueue(async () => {
        await ready; check(signal); if (closed) throw Error('The image catalogue has closed.');
        const dimensions = await decodeFile(file, {signal, document: doc}); check(signal);
        if (items.size >= MAX_IMAGES || status().bytes + file.size > MAX_TOTAL_BYTES) throw Error('My Images holds up to 60 images or 128 MB. Remove an image before adding more.');
        const uuid = global.crypto?.randomUUID?.() || (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
        const data = {id: 'user:' + uuid, name: String(file.name || 'My image').replace(/\.(?:jpe?g|png|webp)$/i, ''), fileName: file.name, mime: file.type,
          lastModified: file.lastModified, blob: file, ...dimensions};
        if (closed) throw Error('The image catalogue has closed.');
        if (persistent) try { await transaction('readwrite', store => store.put(data), signal); } catch (error) { if (signal?.aborted) throw cancelled(); fallback('Image storage is full or unavailable; new images stay in this session.'); }
        check(signal); if (closed) throw Error('The image catalogue has closed.');
        const item = record(data); items.set(item.id, item); notify(); return item;
      }); },
      remove(id) { return enqueue(async () => { await ready; if (closed || !items.has(id)) return false;
        if (persistent) try { await transaction('readwrite', store => store.delete(id)); } catch (_) { fallback('Device storage could not update. This removal applies to the current session.'); }
        items.delete(id); notify(); return true;
      }); },
      subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
      dispose() { closed = true; subscribers.clear(); try { db?.close(); } catch (_) {} db = null; }
    };
  }
  let catalogue;
  global.OpenLivePhotoLibrary = Object.freeze({search, createAsset, createSearchSession, createCatalogue,
    getCatalogue() { return catalogue || (catalogue = typeof global.OpenLiveSessionPolicy?.shared === 'function'
      ? global.OpenLiveSessionPolicy.shared('showave-canvas-image-catalogue-v1', () => createCatalogue()) : createCatalogue()); }, decodeFile, validateUploadURL: uploadURL,
    limits: Object.freeze({fileBytes: MAX_FILE_BYTES, images: MAX_IMAGES, totalBytes: MAX_TOTAL_BYTES, videoBytes: MAX_VIDEO_BYTES})});
})(typeof window !== 'undefined' ? window : globalThis);
